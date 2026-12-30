'use strict';
const {randomUUID}=require('node:crypto');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const digits=x=>String(x||'').replace(/\D/g,'');
const check=(ok,msg='Confira os dados.',status=400)=>{if(!ok)throw Object.assign(Error(msg),{safe:true,status})};
const key=owner=>'vinculos-cliente-'+owner;
const stamp=()=>new Date().toISOString();
function build({get,banco,write,clientByDoc,clientById,docOk,idsForOwner}){
 async function load(owner){check(uuid(owner),'Carteira indisponível.',403);const row=await get(key(owner));return {row,entries:row?.dados?.entries||[]}}
 async function save(owner,row,entries,actor){
  check(entries.length<=2000,'Limite de vínculos da carteira atingido. Consulte a gerência.',409);
  if(row)await write(row,{version:row.versao},{id:actor},{dados:{entries}});
  else await banco('',{chave:key(owner),dados:{entries},autor:actor},'POST').catch(()=>check(false,'Outra solicitação foi registrada. Atualize e tente novamente.',409));
 }
 function own(a,e){return e.source===a.id&&e.sourceDoc===digits(a.doc)}
 function entity(c,primary=false){return {id:c.id,name:c.name,document:digits(c.doc).length===14?digits(c.doc).replace(/^(..)(...)(...)(....)(..)$/,'$1.$2.$3/$4-$5'):'••••'+digits(c.doc).slice(-4),primary}}
 async function authorized(a,entries){
  const linked=await Promise.all(entries.filter(e=>own(a,e)&&e.status==='approved').map(async e=>{
   const c=await clientById(e.target);return c&&c.ref===a.ref&&digits(c.doc)===e.doc&&c.id!==a.id?{...c,...(e.registration?{id:e.id,actualId:c.id}:{}),link:e.id,source:a.id}:null
  }));
  return [a,...linked.filter(Boolean)].filter((c,i,all)=>all.findIndex(x=>x.id===c.id||digits(x.doc)===digits(c.doc))===i);
 }
 function provisional(a,entries){return entries.filter(e=>own(a,e)&&e.status==='pending'&&e.registration).map(e=>({id:e.id,name:e.registration.name,doc:e.doc,link:e.id,source:a.id,pending:true}))}
 async function view(a){const {entries}=await load(a.ref);return {entities:[...(await authorized(a,entries)).map((c,i)=>entity(c,i===0)),...provisional(a,entries).map(c=>({...entity(c),pending:true}))],pending:entries.filter(e=>own(a,e)&&e.status==='pending').map(e=>({doc:e.doc,at:e.at})),rejected:entries.filter(e=>own(a,e)&&e.status==='rejected').slice(-5).map(e=>({doc:e.doc,at:e.at}))}}
 async function request(a,raw,registration){
  const doc=digits(raw);check(doc.length===14&&docOk(doc)&&doc!==digits(a.doc),'Informe outro CNPJ válido.');
  const {row,entries}=await load(a.ref),mine=entries.filter(e=>own(a,e));
  let reg=null;
  if(registration!==undefined){
   check(registration&&typeof registration.name==='string'&&registration.name.trim().length>=2&&registration.name.trim().length<=180,'Informe a razão social.');
   const phone=digits(registration.phone),cep=digits(registration.cep),city=String(registration.city||'').trim(),uf=String(registration.uf||'').trim().toUpperCase();
   check(/^(55)?\d{10,11}$/.test(phone)&&(!cep||cep.length===8)&&city.length<=120&&(!uf||/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf)),'Confira WhatsApp, CEP e UF.');
   reg={name:registration.name.trim(),phone,cep,city,uf};
  }
  const existing=mine.find(e=>e.doc===doc&&['approved','pending'].includes(e.status));
  if(existing){if(existing.status==='pending'&&!existing.registration&&reg){existing.registration=reg;await save(a.ref,row,entries,'cliente-vinculo')}return view(a)}
  check(mine.filter(e=>['approved','pending'].includes(e.status)).length<9,'Você pode ter até 10 cadastros, contando o principal.',409);
  check(mine.filter(e=>Date.now()-Date.parse(e.at)<86400000).length<10,'Muitas solicitações. Tente novamente amanhã.',429);
  // Não pesquisar nem retornar dados do CNPJ solicitado antes da análise da equipe.
  entries.push({id:randomUUID(),source:a.id,sourceDoc:digits(a.doc),doc,status:'pending',at:stamp(),...(reg?{registration:reg}:{})});
  await save(a.ref,row,entries,'cliente-vinculo');return view(a);
 }
 async function staffList(owner,source){
  const {entries}=await load(owner);
  const matches=entries.filter(e=>['pending','approved'].includes(e.status)&&(!source?e.status==='pending':e.source===source));
  const ids=[...new Set(matches.map(e=>e.source))],allowed=new Set();
  for(let i=0;i<ids.length;i+=100)for(const id of await idsForOwner(owner,ids.slice(i,i+100)))allowed.add(id);
  return matches.filter(e=>allowed.has(e.source)).map(({id,source,doc,status,at,target,registration})=>({id,source,doc,status,at,target:target||null,registration:registration||null}));
 }
 async function review(owner,actor,b,createClient){
  check(uuid(b.link)&&['approve','reject','revoke'].includes(b.decision),'Confira a solicitação.');
  const {row,entries}=await load(owner),e=entries.find(x=>x.id===b.link);
  check(e&&(b.decision==='revoke'?e.status==='approved':e.status==='pending'),'Solicitação já alterada. Atualize.',409);
  if(b.decision==='approve'){
   check(b.verified===true,'Confirme a autorização do responsável pela empresa.');
   const a=await clientById(e.source);check(a&&a.ref===owner&&digits(a.doc)===e.sourceDoc,'Cadastro de origem mudou. Confira a carteira.',409);
   let target=await clientByDoc(e.doc);
   if(!target&&e.registration&&createClient)target=await createClient({...e.registration,doc:e.doc});
   check(a&&a.ref===owner&&digits(a.doc)===e.sourceDoc&&target&&target.ref===owner&&target.id!==a.id&&digits(target.doc)===e.doc,'CNPJ não localizado de forma única nesta carteira. Confira o cadastro antes de liberar.',409);
   check(!entries.some(x=>own(a,x)&&x.status==='approved'&&x.doc===e.doc),'CNPJ já vinculado.',409);
   e.target=target.id;e.status='approved';
  }else e.status=b.decision==='revoke'?'revoked':'rejected';
  e.reviewedAt=stamp();e.actor=actor;await save(owner,row,entries,actor);return {ok:true};
 }
 async function orderTargets(a,ids){check(Array.isArray(ids)&&ids.length>0&&ids.length<=10&&ids.every(uuid)&&new Set(ids).size===ids.length,'Selecione os cadastros do pedido.');const {entries}=await load(a.ref),all=await authorized(a,entries);const selected=ids.map(id=>all.find(c=>c.id===id));check(selected.every(Boolean),'Um vínculo não está mais autorizado. Atualize a lista.',403);return selected;}
 async function orderSelections(a,ids){
  check(Array.isArray(ids)&&ids.length>0&&ids.length<=10&&ids.every(uuid)&&new Set(ids).size===ids.length,'Selecione os cadastros do pedido.');
  const {entries}=await load(a.ref),all=[...await authorized(a,entries),...provisional(a,entries)];
  const selected=ids.map(id=>all.find(c=>c.id===id));check(selected.every(Boolean)&&new Set(selected.map(c=>digits(c.doc))).size===selected.length,'Um vínculo não está disponível. Atualize a lista.',403);return selected;
 }
 async function processable(owner,g,target){
  if(!g.link)return true;
  const {entries}=await load(owner),e=entries.find(e=>e.id===g.link&&e.source===g.source&&e.doc===g.doc&&e.status==='approved');
  if(!e||target&&e.target!==target)return false;
  const [a,c]=await Promise.all([clientById(e.source),clientById(e.target)]);
  return !!(a&&c&&a.ref===owner&&c.ref===owner&&digits(a.doc)===e.sourceDoc&&digits(c.doc)===e.doc);
 }
 // The account's own active and provisional entities, never IDs supplied by the browser.
 async function historyTargets(a){const {entries}=await load(a.ref);return [...await authorized(a,entries),...provisional(a,entries)]}
 async function statuses(owner){const {entries}=await load(owner);return Object.fromEntries(entries.map(e=>[e.id,e.status]))}
 return {view,request,staffList,review,orderTargets,orderSelections,processable,statuses,historyTargets};
}
module.exports={build};
