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
   const c=await clientById(e.target);return c&&c.ref===a.ref&&digits(c.doc)===e.doc&&c.id!==a.id?c:null
  }));
  return [a,...linked.filter(Boolean)].filter((c,i,all)=>all.findIndex(x=>x.id===c.id||digits(x.doc)===digits(c.doc))===i);
 }
 async function view(a){const {entries}=await load(a.ref);return {entities:(await authorized(a,entries)).map((c,i)=>entity(c,i===0)),pending:entries.filter(e=>own(a,e)&&e.status==='pending').map(e=>({doc:e.doc,at:e.at})),rejected:entries.filter(e=>own(a,e)&&e.status==='rejected').slice(-5).map(e=>({doc:e.doc,at:e.at}))}}
 async function request(a,raw){
  const doc=digits(raw);check(doc.length===14&&docOk(doc)&&doc!==digits(a.doc),'Informe outro CNPJ válido.');
  const {row,entries}=await load(a.ref),mine=entries.filter(e=>own(a,e));
  if(mine.some(e=>e.doc===doc&&['approved','pending'].includes(e.status)))return view(a);
  check(mine.filter(e=>['approved','pending'].includes(e.status)).length<9,'Você pode ter até 10 cadastros, contando o principal.',409);
  check(mine.filter(e=>Date.now()-Date.parse(e.at)<86400000).length<10,'Muitas solicitações. Tente novamente amanhã.',429);
  // Não pesquisar nem retornar dados do CNPJ solicitado antes da análise da equipe.
  entries.push({id:randomUUID(),source:a.id,sourceDoc:digits(a.doc),doc,status:'pending',at:stamp()});
  await save(a.ref,row,entries,'cliente-vinculo');return view(a);
 }
 async function staffList(owner,source){
  const {entries}=await load(owner);
  const matches=entries.filter(e=>['pending','approved'].includes(e.status)&&(!source?e.status==='pending':e.source===source));
  const ids=[...new Set(matches.map(e=>e.source))],allowed=new Set();
  for(let i=0;i<ids.length;i+=100)for(const id of await idsForOwner(owner,ids.slice(i,i+100)))allowed.add(id);
  return matches.filter(e=>allowed.has(e.source)).map(({id,source,doc,status,at,target})=>({id,source,doc,status,at,target:target||null}));
 }
 async function review(owner,actor,b){
  check(uuid(b.link)&&['approve','reject','revoke'].includes(b.decision),'Confira a solicitação.');
  const {row,entries}=await load(owner),e=entries.find(x=>x.id===b.link);
  check(e&&(b.decision==='revoke'?e.status==='approved':e.status==='pending'),'Solicitação já alterada. Atualize.',409);
  if(b.decision==='approve'){
   check(b.verified===true,'Confirme a autorização do responsável pela empresa.');
   const a=await clientById(e.source),target=await clientByDoc(e.doc);
   check(a&&a.ref===owner&&digits(a.doc)===e.sourceDoc&&target&&target.ref===owner&&target.id!==a.id&&digits(target.doc)===e.doc,'CNPJ não localizado de forma única nesta carteira. Confira o cadastro antes de liberar.',409);
   check(!entries.some(x=>own(a,x)&&x.status==='approved'&&x.doc===e.doc),'CNPJ já vinculado.',409);
   e.target=target.id;e.status='approved';
  }else e.status=b.decision==='revoke'?'revoked':'rejected';
  e.reviewedAt=stamp();e.actor=actor;await save(owner,row,entries,actor);return {ok:true};
 }
 async function orderTargets(a,ids){check(Array.isArray(ids)&&ids.length>0&&ids.length<=10&&ids.every(uuid)&&new Set(ids).size===ids.length,'Selecione os cadastros do pedido.');const {entries}=await load(a.ref),all=await authorized(a,entries);const selected=ids.map(id=>all.find(c=>c.id===id));check(selected.every(Boolean),'Um vínculo não está mais autorizado. Atualize a lista.',403);return selected;}
 return {view,request,staffList,review,orderTargets};
}
module.exports={build};
