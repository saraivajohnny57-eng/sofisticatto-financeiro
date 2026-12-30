'use strict';
const conditions=require('./condicoes-cs.json');
const auth=require('./secure');
const customerAccess=require('./cliente-acesso');
const customerLinks=require('./cliente-vinculos');
const {randomUUID}=require('node:crypto');
function check(ok,msg='Dados inválidos.',status=400){
 if(!ok)throw Object.assign(Error(msg),{safe:true,status});
}
function str(x,n=160){return typeof x==='string'&&x.length<=n&&!/[\x00-\x1f|]/.test(x)}
const id=x=>Number.isSafeInteger(x)&&x>0;
async function banco(q,body,method='PATCH'){
 const url=process.env.FISCAL_SUPABASE_URL?.replace(/\/$/,''),key=process.env.FISCAL_SUPABASE_SERVICE_ROLE_KEY;
 check(url==='https://wlsfdjcrruupcixqaqgz.supabase.co'&&key,'Conexão de vendas indisponível.',503);
 const r=await fetch(url+'/rest/v1/cv_state?'+q,{method:body?method:'GET',headers:{apikey:key,...(key.startsWith('sb_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Prefer:'return=representation'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000),cache:'no-store'});
 if(!r.ok)throw Error('cv '+r.status);return r.json();
}
async function get(key){return (await banco('chave=eq.'+key))[0]}
async function write(row,b,user,patch){
 check(row&&b.version===row.versao,'Outra sessão alterou os dados. Atualize a página antes de continuar.',409);
 const [out]=await banco('chave=eq.'+row.chave+'&versao=eq.'+row.versao+'&select=versao,vitrine',{...patch,versao:row.versao+1,autor:String(user.id),alterado:new Date().toISOString()});
 check(out,'Alteração simultânea. Atualize e confira.',409);return out
}
function validateCatalog(c,refs){
 check(Array.isArray(c.team)&&c.team.length<=150&&c.team.some(a=>a.role==='Vendas'));
 for(const a of c.team){
 check(str(a.name,90)&&a.name.trim()&&typeof a.code==='string'&&/^\d{1,12}$/.test(a.code)&&['Vendas','Gerência','Pendente'].includes(a.role)&&str(a.phone||'',40)&&str(a.email||'')&&str(a.area||'',240)&&(!a.ref||refs.has(a.ref)));
 }
 for(const field of ['code','ref']){const v=c.team.map(a=>a[field]).filter(Boolean);check(v.length===new Set(v).size,'Código ou vínculo duplicado.')}
 for(const [k,p] of Object.entries(c.products)){
 check(/^\d{1,14}$/.test(k)&&Array.isArray(p)&&str(p[0],300)&&p[0].trim()&&Number.isFinite(p[1])&&Number.isFinite(p[2])&&p[1]>=p[2]&&p[2]>=.0001&&p[1]<1e6&&str(p[3],200)&&Array.isArray(p[4])&&p[4].every(i=>id(i)&&i<=65)&&/^\d{0,18}$/.test(p[5]||''),'Confira o produto '+k)
 }
 for(const [k,img] of Object.entries(c.custom))check(c.products[k]&&typeof img==='string'&&img.length<500000&&/^\/9j\/[a-zA-Z0-9+/=]+$/.test(img));
 check(JSON.stringify(c).length<3000000,'Limite de fotos personalizadas atingido. Reduza o tamanho das imagens.')
}
const supportLine=line=>/^MATERIAL DE APOIO(?:\s|$)/.test(String(line||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase())
function validFreight(v){return typeof v==='string'&&['0','1','2','3','4','9'].includes(v)}
function validCommercial(cond,freight){
 check(typeof cond==='string'&&cond!=='1'&&Object.hasOwn(conditions,cond)&&conditions[cond][0]!=='INATIVA','Selecione uma condição válida de pagamento. O código 1 não foi reconhecido na importação.');
 check(validFreight(freight),'Selecione a modalidade do frete na Central atualizada.');
}
function order(o,products,rep,clients,sid){
 const c=clients.find(a=>a.id===o.client),pct=o.pct;
 validCommercial(o.cond,o.freight);
 check(typeof o.cond==='string'&&Object.hasOwn(conditions,o.cond)&&conditions[o.cond][0]!=='INATIVA'&&o.payment===conditions[o.cond][0],'Selecione novamente a condição de pagamento na Central atualizada.');
 check(c&&id(o.id)&&/^\d{4}-\d\d-\d\d$/.test(o.date)&&/^\d{1,8}$/.test(o.cond)&&str(o.obs,120)&&Array.isArray(o.lines)&&o.lines.length&&o.lines.length<=500);
 check(pct==null||Number.isFinite(pct)&&pct>=0&&pct<=70,'Desconto fora do limite.');
 const used=new Set(),lines=o.lines.map(([k,q])=>{
 const p=products[k];check(typeof k==='string'&&/^\d+$/.test(k)&&p&&!used.has(k)&&id(q)&&q<=99999);used.add(k);
 const u=supportLine(p[3])?Math.round(p[1]*10000):pct==null||Math.abs(p[2]-Math.round(p[1]*3000)/10000)>.00005?Math.round(p[2]*10000):Math.round(p[1]*10000*(10000-Math.round(pct*100))/10000);
 check(Number.isSafeInteger(u*q)&&u>0);
 return [k,q,p[0],u/10000,Math.floor((u*q+50)/100)]
 });
 const total=lines.reduce((s,l)=>s+l[4],0);
 check(Number.isSafeInteger(total)&&o.total===total&&JSON.stringify(lines)===JSON.stringify(o.lines),'A tabela mudou. Atualize o pedido.',409);
 return {ticket:o.ticket||null,id:o.id,sid,client:c.id,name:c.name,doc:c.doc,code:rep.code,seller:rep.name,date:o.date,cond:String(o.cond),payment:o.payment.trim(),freight:o.freight,obs:o.obs,total,lines,pct,support:lines.filter(l=>supportLine(products[l[0]][3])).map(l=>l[0])}
}
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x)
const digits=x=>String(x||'').replace(/\D/g,'')
function docOk(s){
 if(!/^([0-9]{11}|[0-9]{14})$/.test(s)||/^(\d)\1+$/.test(s))return false
 for(let i=s.length-2;i<s.length;i++){
 let n=0
 for(let j=0;j<i;j++)n+=Number(s[j])*(s.length===11?i-j+1:(i-j-1)%8+2)
 if(Number(s[i])!==(n%11<2?0:11-n%11))return false
 }
 return true
}
function asClient(r,sid){
 return {id:r.id,sid,name:r.nome,doc:r.cpf_cnpj||'',phone:r.whatsapp||'',next:r.cv_retorno||'',note:r.cv_assunto||'',ref:r.vendedora_id,stamp:r.atualizado_em,uf:r.uf||'',cep:r.cep||'',active:r.ativo!==false,city:r.cidade||'',alias:r.nome_fantasia||''}
}
const route='/rest/v1/email_clientes?select=id,nome,cpf_cnpj,whatsapp,cv_retorno,cv_assunto,vendedora_id,atualizado_em,cidade,nome_fantasia,uf,cep,ativo'
const printDirectoryRoute=route+',endereco,numero,complemento,bairro'
function printClient(r,sid){return {...asClient(r,sid),address:r.endereco||'',number:r.numero||'',complement:r.complemento||'',district:r.bairro||''}}
async function directory(rep,sid,all=false,key=''){
 if(!all&&!uuid(rep.ref))return []
 const scope=all?'':'&ativo=not.is.false&vendedora_id=eq.'+rep.ref
 const list=[]
 do{
 const page=await(await auth.db(printDirectoryRoute+scope+(key?'&id=eq.'+key:'')+'&order=nome,id&limit=500&offset='+list.length)).json()
 list.push(...page.map(r=>printClient(r,sid)))
 if(page.length<500)break
 }while(list.length<50000)
 return list
}
async function saveClient(x,rep,admin,refs,sid){
 const update=uuid(x?.id)
 check(x&&(update||!x.id)&&str(x.name,250)&&x.name.trim()&&str(x.phone,60)&&str(x.next,10)&&(!x.next||/^\d{4}-\d\d-\d\d$/.test(x.next))&&str(x.note,500)&&str(x.doc,40))
 const ref=admin?x.ref||null:rep.ref
 check(admin||uuid(rep.ref),'Vincule a vendedora ao portal.')
 check(!ref||uuid(ref)&&(await refs()).some(r=>r.id===ref))
 const before=update?(await directory(rep,sid,admin,x.id))[0]:null
 check(!update||before&&before.stamp===x.stamp,'Cadastro alterado ou indisponível. Atualize a página.',409)
 if(!update||x.doc!==before.doc){
 const d=digits(x.doc)
 check((update&&!x.doc)||/^[\d.\/-]+$/.test(x.doc)&&[11,14].includes(d.length),'Confira o documento.')
 if(d){
 const mask=d.length===14?d.replace(/^(..)(...)(...)(....)(..)$/,'$1.$2.$3/$4-$5'):d.replace(/^(...)(...)(...)(..)$/,'$1.$2.$3-$4')
 const dup=await(await auth.db('/rest/v1/email_clientes?select=id&cpf_cnpj=in.('+d+','+mask+')'+(update?'&id=neq.'+x.id:'')+'&limit=1')).json()
 check(!dup.length,'Documento já cadastrado. Consulte a gerência.',409)
 }
 }
 const body={nome:x.name,cpf_cnpj:x.doc||null,whatsapp:x.phone||null,cv_retorno:x.next||null,cv_assunto:x.note||null,vendedora_id:ref,atualizado_em:new Date().toISOString()}
 if(x.city!==undefined&&(!before||before.city!==x.city)){check(str(x.city,120));body.cidade=x.city||null}
 if(x.uf!==undefined&&(!before||before.uf!==x.uf)){check(!x.uf||/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO|EX)$/.test(x.uf),'Confira a UF.');body.uf=x.uf||null}
 if(x.cep!==undefined&&(!before||before.cep!==x.cep)){check(!x.cep||/^\d{5}-?\d{3}$/.test(x.cep),'Confira o CEP.');body.cep=x.cep||null}
 const filter=update?'&id=eq.'+x.id+'&atualizado_em=eq.'+encodeURIComponent(before.stamp)+(!admin?'&vendedora_id=eq.'+rep.ref+'&ativo=not.is.false':''):''
 const result=await auth.db(printDirectoryRoute+filter,{method:update?'PATCH':'POST',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body)})
 const [r]=await result.json()
 check(r,'Atualize o cadastro e tente novamente.',409)
 return printClient(r,sid)
}
async function receive(b,row,products,rep,verifiedLinks=new Map()){
 const {contact,phone,companies,request}=b
 check(uuid(request)&&str(contact,100)&&contact.trim()&&typeof phone==='string'&&/^(55)?\d{10,11}$/.test(phone)&&Array.isArray(companies)&&companies.length>=1&&companies.length<=10,'Informe contato e WhatsApp com DDD.')
 const prefix='sol-'+row.chave+'-',key=prefix+request
 const seen=new Set()
 const groups=companies.map(c=>{
 check(c&&typeof c.doc==='string'&&docOk(c.doc)&&!seen.has(c.doc)&&str(c.name,180)&&c.name.trim(),'Confira os CPFs ou CNPJs e os nomes.')
 seen.add(c.doc)
 const lines=Object.entries(c.items||{}).map(([k,q])=>{
 check(/^\d+$/.test(k)&&products[k]&&id(q)&&q<=99999,'Confira produtos e quantidades.')
 return [k,q,products[k][0],Math.round(products[k][supportLine(products[k][3])?1:2]*10000)]
 })
 check(lines.length&&lines.length<=500,'Inclua produtos para cada CPF ou CNPJ.')
 return {doc:c.doc,name:c.name.trim(),lines,access:randomUUID(),...(verifiedLinks.get(c.doc)||{})}
 })
 const dados={contact,phone,groups,owner:rep.ref}
 check(JSON.stringify(dados).length<120000,'Divida a solicitação em pedidos menores.')
 const receipt=x=>({request,links:x.groups.map(g=>({name:g.name,access:g.access?row.chave.split('-')[1]+'.'+request+'.'+g.access:null}))});
 const previous=await get(key)
 if(previous){check((!previous.dados.owner||previous.dados.owner===rep.ref)&&JSON.stringify(normalize(previous.dados))===JSON.stringify(normalize(dados)),'Solicitação já recebida com outros itens.',409);return receipt(previous.dados)}
 const recent=await banco('select=chave&chave=like.'+prefix+'*&alterado=gte.'+encodeURIComponent(new Date(Date.now()-60000).toISOString())+'&limit=15')
 check(recent.length<15,'Aguarde um minuto e tente de novo.',429)
 try{await banco('select=chave',{chave:key,dados},'POST')}catch(e){const old=await get(key);if(!old||old.dados.owner!==rep.ref||JSON.stringify(normalize(old.dados))!==JSON.stringify(normalize(dados)))throw e;return receipt(old.dados)}
 return receipt(dados)
}
function normalize(x){return [x.contact,x.phone,x.groups.map(c=>[c.doc,c.link?[c.link,c.source]:c.name,c.lines])]}


const flowLabels={aguardando:'Aguardando liberação do orçamento',orcamento:'Orçamento liberado · aguardando confirmação',confirmado:'Pedido confirmado',separacao:'Em separação',pronto:'Pronto para coleta',coletado:'Pedido coletado, por favor aguarde',transporte:'Em transporte',entregue:'Entregue',cancelado:'Cancelado'};
const flowNext={orcamento:['confirmado','cancelado'],confirmado:['separacao','cancelado'],separacao:['pronto','cancelado'],pronto:['coletado','cancelado'],coletado:['transporte','entregue'],transporte:['entregue'],entregue:[],cancelado:[]};
const now=()=>new Date().toISOString();
const stateOf=o=>o?.flow?.at(-1)?.status||'aguardando';
const closed=o=>['coletado','transporte','entregue','cancelado'].includes(stateOf(o));
function addFlow(o,status,actor){o.flow??=[];o.flow.push({status,at:now(),actor});}
function publicOrder(o,shipment){
 let status=stateOf(o),timeline=(o.flow||[]).map(({status,at})=>({status,at}));const order=['aguardando','orcamento','confirmado','separacao','pronto','coletado','transporte','entregue'],live=shipmentStage(shipment);if(status!=='cancelado'&&live&&order.indexOf(live)>order.indexOf(status)){status=live;timeline.push({status,at:(live==='entregue'?shipment.finalizado_em:live==='coletado'?shipment.coletado:shipment.ultima_ocorrencia_em)||shipment.atualizado_em})}
 const tracking=shipment?{nf:shipment.numero_nfe,carrier:shipment.carrier,status:SHIP_LABELS[shipment.status]||'Em acompanhamento',forecast:shipment.previsao_entrega,protocol:shipment.protocolo_rastreio,updated:shipment.atualizado_em}:null;
 return {id:o.id,parent:o.parent||null,status,timeline,tracking,lines:o.lines.map(([k,q,n,u,c])=>({code:k,qty:q,name:n,unit:u,total:c,support:o.support?.includes(k)===true})),total:o.total,payment:o.payment,freight:validFreight(o.freight)?o.freight:null,date:o.date}
}

const SHIP_FIELDS='id,sentido,cliente_id,vendedora_id,numero_nfe,status,previsao_entrega,protocolo_rastreio,transportadora_id,ultima_ocorrencia_em,finalizado_em,atualizado_em,coleta_agendamento_id,created_at';
const SHIP_LABELS={aguardando_coleta:'Aguardando coleta',em_transito:'Em trânsito',na_filial:'Na filial',saiu_entrega:'Saiu para entrega',entregue:'Entregue',ocorrencia:'Ocorrência no transporte',cancelado:'Rastreio cancelado'};
function shipmentStage(r){if(!r)return null;if(r.status==='entregue')return 'entregue';if(['em_transito','na_filial','saiu_entrega'].includes(r.status))return 'transporte';if(r.coletado)return 'coletado';return null}
function effectiveClosed(o,r){return closed(o)||!!o?.shipment&&(!r||!!shipmentStage(r))}
async function shipmentRows(orders,rep){
 const linked=orders.filter(o=>uuid(o?.shipment));
 if(!linked.length)return new Map();
 const ids=[...new Set(linked.map(o=>o.shipment))];
 const rows=await (await auth.db('/rest/v1/logistica_rastreamentos?select='+SHIP_FIELDS+'&sentido=eq.saida&id=in.('+ids.join(',')+')&vendedora_id=eq.'+rep.ref)).json();
 const collectIds=[...new Set(rows.map(r=>r.coleta_agendamento_id).filter(uuid))];
 const collected=collectIds.length?await(await auth.db('/rest/v1/coleta_agendamentos?select=id,status,coletado_em&id=in.('+collectIds.join(',')+')&status=eq.coletado')).json():[];
 const carriers=[...new Set(rows.map(r=>r.transportadora_id).filter(uuid))];
 const names=carriers.length?await(await auth.db('/rest/v1/frete_transportadoras?select=id,nome&id=in.('+carriers.join(',')+')')).json():[];
 return new Map(linked.map(o=>{const r=rows.find(x=>x.id===o.shipment&&x.cliente_id===o.client&&x.vendedora_id===rep.ref);if(!r)return [o.id,null];const c=collected.find(x=>x.id===r.coleta_agendamento_id);return [o.id,{...r,coletado:c?(c.coletado_em||r.atualizado_em):null,carrier:names.find(x=>x.id===r.transportadora_id)?.nome||null}]}))
}
async function linkShipment(row,b,rep){
 const o=row.dados.orders.find(o=>o.id===b.id);
 check(o?.flow&&!o.shipment&&['confirmado','separacao','pronto','coletado','transporte'].includes(stateOf(o))&&uuid(o.client)&&uuid(rep.ref),'Pedido indisponível para vincular rastreio.',409);
 check(typeof b.nf==='string'&&/^\d{1,15}$/.test(b.nf)&&b.verified===true,'Confirme o número exato da NF.');
 const rows=await(await auth.db('/rest/v1/logistica_rastreamentos?select='+SHIP_FIELDS+'&sentido=eq.saida&cliente_id=eq.'+o.client+'&vendedora_id=eq.'+rep.ref+'&numero_nfe=eq.'+b.nf+'&limit=2')).json();
 check(rows.length===1&&uuid(rows[0].id)&&rows[0].cliente_id===o.client&&rows[0].vendedora_id===rep.ref&&rows[0].sentido==='saida'&&rows[0].numero_nfe===b.nf&&rows[0].status!=='cancelado','Não foi localizado um rastreio único e ativo para essa NF e cliente da carteira.',409);
 check(String(rows[0].created_at||'').slice(0,10)>=o.date,'Rastreio anterior ao pedido. Confira a NF.',409);
 check(!row.dados.orders.some(x=>x.shipment===rows[0].id&&(x.parent||x.id)!==(o.parent||o.id)),'NF já vinculada a outro pedido.',409);
 o.shipment=rows[0].id;return o
}

function pendingComp(x){return {request:x.request,parent:x.parent,status:x.rejected?'cancelado':'aguardando',timeline:[{status:'aguardando',at:x.at},...(x.rejected?[{status:'cancelado',at:x.rejected}]:[])],lines:x.groups[0].lines.map(([code,qty,name])=>({code,qty,name}))}}
function identifyAccess(access){
 check(typeof access==='string'&&access.length<100,'Link privado inválido.',404);
 const [s,t,k,...rest]=access.split('.');
 check(!rest.length&&/^(0|[1-9]\d{0,2})$/.test(s)&&uuid(t)&&uuid(k),'Link privado inválido.',404);
 return {sid:Number(s),ticket:t,key:k}
}
async function trackingContext(access,withProducts=false){
 const a=identifyAccess(access),[catalog]=await banco('select=team:dados->team'+(withProducts?',products:dados->products':'')+'&chave=eq.catalogo'),rep=catalog?.team?.[a.sid];
 check(rep?.role==='Vendas'&&uuid(rep.ref),'Link privado indisponível.',404);
 const request=await get('sol-carteira-'+a.sid+'-'+a.ticket);
 const group=request?.dados?.groups?.find(g=>g.access===a.key);
 check(group&&request.dados.owner===rep.ref,'Link privado indisponível.',404);
 const row=await get('carteira-'+a.sid);check(row,'Pedido indisponível.',404);
 const root=(row.dados.orders||[]).find(o=>o.ticket===a.ticket&&digits(o.doc)===group.doc&&!o.parent);
 const family=root?[root,...row.dados.orders.filter(o=>o.parent===root.id&&digits(o.doc)===group.doc)]:[];const shipments=await shipmentRows(family,rep);
 return {...a,catalog:{dados:catalog},rep,request,group,row,root,shipments}
}
function trackResult(ctx){
 const {root,row,request,group,ticket,rep}=ctx;
 const comps=(row.dados.complements||[]).filter(x=>root&&x.parent===root.id&&x.groups[0].doc===group.doc);
 const children=comps.map(x=>{const o=row.dados.orders.find(o=>o.ticket===x.request&&o.parent===root.id&&digits(o.doc)===group.doc);return o?publicOrder(o,ctx.shipments.get(o.id)):pendingComp(x)});
 return {protocol:ticket.slice(0,8).toUpperCase(),seller:rep.name,vitrine:row.vitrine||null,root:root?publicOrder(root,ctx.shipments.get(root.id)):{status:'aguardando',timeline:[{status:'aguardando',at:request.alterado}],lines:group.lines.map(([code,qty,name])=>({code,qty,name}))},complements:children,canComplement:!!root&&!!root.flow&&!effectiveClosed(root,ctx.shipments.get(root.id)),labels:flowLabels}
}
async function trackOperation(b){
 const ctx=await trackingContext(b.access,['trackCatalog','trackComplement'].includes(b.op)),{row,root,group,request,catalog}=ctx;
 if(b.op==='track')return trackResult(ctx);
 if(b.op==='trackCatalog'){
 check(root?.flow&&!effectiveClosed(root,ctx.shipments.get(root.id)),'Pedido já coletado ou indisponível para complemento. Faça um novo pedido.',409);
 return {products:Object.entries(catalog.dados.products).map(([k,p])=>[k,p[0],Math.round(p[supportLine(p[3])?1:2]*10000),p[3],supportLine(p[3])])}
 }
 if(b.op==='trackConfirm'){
 const o=[root,...row.dados.orders.filter(o=>root&&o.parent===root.id&&digits(o.doc)===group.doc)].find(o=>o&&o.id===b.id);
 check(o?.flow,'Orçamento indisponível.',404);
 if(stateOf(o)==='confirmado')return trackResult(ctx)
 check(stateOf(o)==='orcamento'&&(!o.parent||!effectiveClosed(root,ctx.shipments.get(root.id))),'Orçamento não está disponível para confirmação.',409);
 addFlow(o,'confirmado','cliente');
 await write(row,{version:row.versao},{id:'cliente-vitrine'},{dados:row.dados});
 return trackResult(ctx)
 }
 check(b.op==='trackComplement'&&uuid(b.request)&&b.request!==ctx.ticket&&root?.flow,'Pedido indisponível.',409);
 const quantities=b.items;check(quantities&&typeof quantities==='object'&&!Array.isArray(quantities),'Confira os itens.');
 const entries=Object.entries(quantities);check(entries.length>0&&entries.length<=500,'Inclua produtos.');
 for(const [k,q] of entries)check(/^\d{1,14}$/.test(k)&&id(q)&&q<=99999,'Confira produtos e quantidades.')
 const comps=row.dados.complements??=[];
 const previous=comps.find(x=>x.request===b.request);
 if(previous){check(previous.parent===root.id&&previous.groups[0].doc===group.doc&&JSON.stringify(previous.groups[0].lines.map(l=>l.slice(0,2)))===JSON.stringify(entries),'Solicitação já registrada com outros itens.',409);return {request:b.request,...trackResult(ctx)}}
 check(!effectiveClosed(root,ctx.shipments.get(root.id)),'O pedido já foi coletado ou finalizado. Faça um novo pedido.',409);
 check(comps.filter(x=>x.parent===root.id&&!x.rejected&&!row.dados.orders.some(o=>o.ticket===x.request)).length<5,'Já existem complementos aguardando análise. Consulte a vendedora.',409);
 check(!comps.some(x=>x.parent===root.id&&Date.now()-Date.parse(x.at)<3000),'Aguarde alguns segundos.',429);
 const lines=entries.map(([k,q])=>{const p=catalog.dados.products[k];check(p,'Produto não está disponível. Atualize a lista.');return [k,q,p[0],Math.round(p[supportLine(p[3])?1:2]*10000)]});
 const item={request:b.request,parent:root.id,at:now(),contact:request.dados.contact,phone:request.dados.phone,groups:[{doc:group.doc,name:group.name,lines}]};
 check(JSON.stringify(item).length<120000,'Divida o complemento em pedidos menores.');
 comps.push(item);
 await write(row,{version:row.versao},{id:'cliente-vitrine'},{dados:row.dados});
 return {request:b.request,...trackResult(ctx)}
}
function complementInbox(sid,row){
 return (row?.dados?.complements||[]).map(x=>({chave:'sup-carteira-'+sid+'-'+x.request,alterado:x.at,dados:{contact:x.contact,phone:x.phone,groups:x.groups,parent:x.parent,rejected:x.rejected||null}}))
}
async function salesInbox(sid,row){
 const normal=await banco('select=dados,chave,alterado&chave=like.sol-carteira-'+sid+'-*&order=alterado.desc&limit=100');
 if(normal.some(r=>r.dados.groups.some(g=>g.link))){
 const owners=[...new Set(normal.filter(r=>r.dados.groups.some(g=>g.link)).map(r=>r.dados.owner).filter(uuid))],states=new Map(await Promise.all(owners.map(async owner=>[owner,await links.statuses(owner)])));
 for(const r of normal)for(const g of r.dados.groups)if(g.link)g.linkStatus=states.get(r.dados.owner)?.[g.link]||'unavailable';
 }
 return [...normal,...complementInbox(sid,row)].sort((a,b)=>b.alterado.localeCompare(a.alterado)).slice(0,100)
}
function flowUpdate(row,b,u){
 const o=row.dados.orders.find(o=>o.id===b.id);
 check(o?.flow&&stateOf(o)===b.expected&&flowNext[b.expected]?.includes(b.status),'Etapa alterada ou inválida. Atualize.',409);
 if(b.status==='coletado'){
 check(b.verified===true,'Confirme a coleta efetiva antes de avançar.');
 const comps=(row.dados.complements||[]).filter(x=>x.parent===o.id&&!x.rejected);
 check(comps.every(x=>row.dados.orders.some(c=>c.ticket===x.request&&c.parent===o.id&&['pronto','coletado','transporte','entregue','cancelado'].includes(stateOf(c)))),'Há complementos pendentes de análise ou separação. Confira-os antes da coleta.',409);
 }
 if(['transporte','entregue'].includes(b.status))check(b.verified===true,'Confirme o andamento com a transportadora.');
 if(b.status==='cancelado'&&!o.parent){const comps=(row.dados.complements||[]).filter(x=>x.parent===o.id&&!x.rejected);check(comps.every(x=>row.dados.orders.some(c=>c.ticket===x.request&&stateOf(c)==='cancelado')),'Recuse ou cancele os complementos antes de cancelar o pedido principal.',409)}
 if(o.parent&&['confirmado','separacao','pronto'].includes(b.status)){const root=row.dados.orders.find(x=>x.id===o.parent);check(root&&!closed(root),'Pedido principal finalizado.',409);}
 addFlow(o,b.status,'equipe');
 return o
}

const FRETE_SERVICOS_CORREIOS_V566=Object.freeze({'03298':'PAC','04000':'PAC PC','03220':'SEDEX','04090':'SEDEX PC','03158':'SEDEX 10','03140':'SEDEX 12','03204':'SEDEX Hoje','03662':'SEDEX Hoje','04227':'Mini Envios','03301':'PAC Reverso','03247':'SEDEX Reverso','03310':'PAC — pagamento na entrega','03271':'SEDEX — pagamento na entrega','03328':'PAC — grandes formatos','03212':'SEDEX — grandes formatos','04286':'PAC Locker','04260':'SEDEX Locker'});
function cleanMedia(x,products){
 check(x&&Array.isArray(x.banners)&&x.banners.length<=8&&Array.isArray(x.videos)&&x.videos.length<=8&&x.photos&&typeof x.photos==='object')
 function jpg(img){
 check(typeof img==='string'&&img.length<=600000&&/^\/9j\/[a-zA-Z0-9+/=]+$/.test(img),'Imagem inválida ou muito grande.')
 return img
 }
 const photos={}
 for(const [k,img] of Object.entries(x.photos)){
 check(/^\d{1,14}$/.test(k)&&products[k],'Confira o código do produto.')
 photos[k]=jpg(img)
 }
 function title(v){check(str(v,90)&&v.trim(),'Informe um título.');return v.trim()}
 const banners=x.banners.map(a=>({title:title(a.title),image:jpg(a.image)}))
 const videos=x.videos.map(a=>{
 check(str(a.url,1000)&&/^https:\/\//i.test(a.url),'Use um link HTTPS público.')
 let u
 try{u=new URL(a.url)}catch{check(false,'Link inválido.')}
 check(!u.username&&!u.password&&u.protocol==='https:')
 const host=u.hostname.replace(/^(www\.|m\.)/,'')
 let url,kind
 if(host==='youtube.com'||host==='youtu.be'){
 const id=host==='youtu.be'?u.pathname.slice(1):u.pathname.startsWith('/shorts/')?u.pathname.split('/')[2]:u.searchParams.get('v')
 check(/^[\w-]{11}$/.test(id||''),'Confira o link do YouTube.')
 kind='youtube';url='https://www.youtube.com/watch?v='+id
 }else if(host==='instagram.com'&&/^\/(reel|p)\/[\w-]+\/?$/.test(u.pathname)){
 kind='instagram';url='https://www.instagram.com'+u.pathname
 }else{
 check(/\.(mp4|webm)$/i.test(u.pathname),'Use YouTube, Instagram (reel ou publicação), MP4 ou WebM.')
 kind='file';url=u.href
 }
 return {kind,url,title:title(a.title),cover:a.cover?jpg(a.cover):''}
 })
 const data={photos,banners,videos}
 check(JSON.stringify(data).length<=1900000,'Limite da vitrine atingido. Remova uma imagem ou use fotos menores.')
 return data
}
const mediaKey=(sid,a)=>'midia-'+sid+'-'+(uuid(a.ref)?a.ref:'sem-vinculo')
async function mediaFor(sid,a){
 const m=await get(mediaKey(sid,a))
 return {media:m?.dados?.banners?m.dados:{photos:{},banners:[],videos:[]},mv:m?.versao??null}
}
async function quotesFor(a,history=false,all=false,page=0){
 if(!all&&!uuid(a.ref))return []
 const path='/rest/v1/frete_cotacoes?select=id,numero,cliente_id,cliente_nome,vendedora_id,cidade_destino,uf_destino,status,atualizado_em,total_solicitacoes,tipo_frete,autorizado_por,autorizado_em,transportadora_autorizada_id,frete_transportadoras!frete_cotacoes_transportadora_autorizada_id_fkey(nome),frete_cotacao_respostas(id,transportadora_id,tipo_frete,numero_cotacao,valor_frete,prazo,status,autorizada,atualizado_em,frete_transportadoras(nome))'+(all?'':'&vendedora_id=eq.'+a.ref)+(history?'&order=numero.desc,id&limit=100&offset='+page*100:'&status=not.in.(autorizada,cancelada)&transportadora_autorizada_id=is.null&order=atualizado_em.desc.nullslast&limit=1000')
 const rows=await (await auth.db(path)).json()
 return rows.filter(c=>(all||String(c.vendedora_id)===a.ref)&&(history||!['autorizada','cancelada'].includes(c.status)&&!c.transportadora_autorizada_id)).map(c=>{
 const authorized=c.status==='autorizada'
 const options=(c.frete_cotacao_respostas||[]).filter(r=>Number(r.valor_frete)>0&&!['cancelada','nao_autorizada'].includes(r.status)&&(!authorized||r.autorizada||r.status==='autorizada')).map(r=>{
 let carrier=r.frete_transportadoras?.nome||''
 if(/cor+eios/i.test(carrier)){
 const code=String(r.numero_cotacao||'').match(/(\d{5})$/)?.[1]
 if(code)carrier+=' · '+(FRETE_SERVICOS_CORREIOS_V566[code]||code)
 }
 return {carrier,id:r.id,carrierId:r.transportadora_id,protocol:r.numero_cotacao||'',type:r.tipo_frete,price:Math.round(Number(r.valor_frete)*100),term:String(r.prazo||'').trim(),stamp:r.atualizado_em}
 })
 return {owner:c.vendedora_id,mode:c.tipo_frete,by:c.autorizado_por,when:c.autorizado_em,selected:c.frete_transportadoras?.nome,canceled:c.status==='cancelada',id:c.id,number:c.numero,client:c.cliente_id,name:c.cliente_nome,place:[c.cidade_destino,c.uf_destino].filter(Boolean).join('/'),stamp:c.atualizado_em,authorized,partial:options.length<Number(c.total_solicitacoes),draft:c.status==='rascunho',options}
 })
}


const PDF_BUCKET='cv-catalogos-pdf',PDF_STATE='catalogo-pdf',PDF_MAX=40000000;
const pdfPath=x=>typeof x==='string'&&/^[a-f0-9-]{36}\.pdf$/.test(x);
async function pdfStorage(path,method='GET',body,headers={}){
 const base=process.env.FISCAL_SUPABASE_URL?.replace(/\/$/,''),key=process.env.FISCAL_SUPABASE_SERVICE_ROLE_KEY;
 check(base==='https://wlsfdjcrruupcixqaqgz.supabase.co'&&key,'Armazenamento indisponível.',503);
 return fetch(base+'/storage/v1'+path,{method,headers:{apikey:key,...(key.startsWith('sb_')?{}:{Authorization:'Bearer '+key}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(15000)})
}
function signedPdf(value){
 const base='https://wlsfdjcrruupcixqaqgz.supabase.co';
 check(typeof value==='string'&&value.length<5000,'Link de armazenamento inválido.',503);
 const url=new URL(value.startsWith('/object/')?'/storage/v1'+value:value,base);
 check(url.origin===base&&url.pathname.startsWith('/storage/v1/object/')&&url.searchParams.has('token'),'Link de armazenamento inválido.',503);
 return url.href;
}
async function pdfOperation(op,b,u,admin){
 const row=await get(PDF_STATE);
 if(op==='pdfView'){
  if(!pdfPath(row?.dados?.path))return {};
  const r=await pdfStorage('/object/sign/'+PDF_BUCKET+'/'+row.dados.path,'POST',{expiresIn:900});
  check(r.ok,'Não foi possível abrir o PDF atualizado.',503);
  const data=await r.json();return {url:signedPdf(data.signedURL||data.signedUrl||data.url),name:row.dados.name};
 }
 check(admin,'Somente a gerência pode importar o catálogo.',403);
 check(str(b.name,180)&&/\.pdf$/i.test(b.name)&&Number.isSafeInteger(b.size)&&b.size>=5&&b.size<=PDF_MAX,'Informe um PDF válido de até 40 MB.');
 if(op==='pdfPrepare'){
  let bucket=await pdfStorage('/bucket/'+PDF_BUCKET);
  if(bucket.status===404||bucket.status===400){
   const created=await pdfStorage('/bucket','POST',{id:PDF_BUCKET,name:PDF_BUCKET,public:false,file_size_limit:PDF_MAX,allowed_mime_types:['application/pdf']});
   if(!created.ok&&created.status!==409)check(false,'Não foi possível preparar o armazenamento do catálogo.',503);
   bucket=await pdfStorage('/bucket/'+PDF_BUCKET);
  }
  check(bucket.ok,'Armazenamento do catálogo indisponível.',503);
  const config=await bucket.json();check(config.public===false,'Armazenamento do catálogo não está protegido.',503);
  const path=randomUUID()+'.pdf';
  const r=await pdfStorage('/object/upload/sign/'+PDF_BUCKET+'/'+path,'POST',{}, {'x-upsert':'false'});
  check(r.ok,'Não foi possível iniciar o envio do PDF.',503);const data=await r.json();
  return {path,upload:signedPdf(data.url||data.signedURL||data.signedUrl),revision:row?.versao??null};
 }
 check(pdfPath(b.path)&&b.revision===(row?.versao??null),'O catálogo mudou durante o envio. Reabra e tente novamente.',409);
 const r=await pdfStorage('/object/authenticated/'+PDF_BUCKET+'/'+b.path,'GET',undefined,{Range:'bytes=0-4'});
 check(r.ok,'Arquivo PDF não localizado.',400);
 const size=Number(r.headers.get('content-range')?.split('/').pop()||r.headers.get('content-length'));
 const reader=r.body.getReader();let prefix=Buffer.alloc(0);
 try{while(prefix.length<5){const part=await reader.read();if(part.done)break;prefix=Buffer.concat([prefix,Buffer.from(part.value).subarray(0,5-prefix.length)])}}finally{await reader.cancel().catch(()=>{})}
 check(prefix.toString()==='%PDF-'&&size===b.size&&size<=PDF_MAX,'O arquivo não corresponde ao PDF enviado.');
 const dados={path:b.path,name:b.name,size,at:new Date().toISOString()};
 if(row)await write(row,{version:b.revision},u,{dados});
 else await banco('',{chave:PDF_STATE,dados,autor:String(u.id)},'POST');
 if(pdfPath(row?.dados?.path)&&row.dados.path!==b.path)await pdfStorage('/object/'+PDF_BUCKET,'DELETE',{prefixes:[row.dados.path]}).catch(()=>{});
 return {ok:true};
}

async function customerById(key){
 if(!uuid(key))return null;
 const [r]=await(await auth.db(route+'&id=eq.'+key+'&ativo=not.is.false&limit=1')).json();
 return r?asClient(r,null):null
}
async function customerByDoc(doc){
 if(!docOk(doc))return null;
 const mask=doc.length===14?doc.replace(/^(..)(...)(...)(....)(..)$/,'$1.$2.$3/$4-$5'):doc.replace(/^(...)(...)(...)(..)$/,'$1.$2.$3-$4');
 const rows=await(await auth.db(route+'&ativo=not.is.false&cpf_cnpj=in.('+doc+','+mask+')&limit=2')).json();
 return rows.length===1&&uuid(rows[0].vendedora_id)?asClient(rows[0],null):null;
}
async function customerStore(ref,withProducts=false){
 const data=withProducts?(await get('catalogo')).dados:(await banco('select=team:dados->team&chave=eq.catalogo'))[0];
 const sid=data.team.findIndex(a=>a?.role==='Vendas'&&a.ref===ref);
 if(sid<0)return null;
 const [row]=await banco('select=chave,vitrine&chave=eq.carteira-'+sid);
 return row?{token:row.vitrine||null,row,sid,rep:data.team[sid],products:data.products,custom:data.custom,hide:data.hide}:null
}
async function customerIdsForOwner(owner,ids){if(!uuid(owner)||!ids.length||!ids.every(uuid))return [];return (await(await auth.db('/rest/v1/email_clientes?select=id&ativo=not.is.false&vendedora_id=eq.'+owner+'&id=in.('+ids.join(',')+')')).json()).map(x=>x.id)}
// O link público e a área privada são independentes. A carteira privada é
// resolvida exclusivamente pela sessão e pelo vínculo atual do cadastro.
async function publicCatalog(sid,a,products,custom,hide){
 const r=(!a.phone||!a.email)&&uuid(a.ref)?(await(await auth.db('/rest/v1/email_vendedoras?select=email,whatsapp&id=eq.'+a.ref)).json())[0]:null
 return {...(await mediaFor(sid,a)),rep:{name:a.name,email:a.email??r?.email,phone:a.phone??r?.whatsapp},products:Object.fromEntries(Object.entries(products).map(([k,p])=>[k,[p[0],null,p[supportLine(p[3])?1:2],p[3],[],p[5]]])),custom,hide}
}
const links=customerLinks.build({get,banco,write,clientByDoc:customerByDoc,clientById:customerById,docOk,idsForOwner:customerIdsForOwner});
const customerCtx={clientById:customerById,clientByDoc:customerByDoc,docOk,storeFor:customerStore,idsForOwner:customerIdsForOwner}
// Listing is scoped by authenticated account and current seller; requests are
// filtered on the database before returning only the matching group's link.
async function customerOrderHistory(a,page){
 check(Number.isSafeInteger(page)&&page>=0&&page<500,'Página inválida.');
 const store=await customerStore(a.ref,false);
 if(!store)return {orders:[],hasMore:false};
 const targets=await links.historyTargets(a),limit=20;
 const batches=await Promise.all(targets.map(async t=>{
  const doc=digits(t.doc);
  if(!docOk(doc))return {orders:[],hasMore:false};
  const filter=encodeURIComponent(JSON.stringify([{doc}]));
  const records=await banco('select=chave,alterado,groups:dados->groups,owner:dados->>owner&chave=like.sol-carteira-'+store.sid+'-*&dados->>owner=eq.'+a.ref+'&dados->groups=cs.'+filter+'&order=alterado.desc,chave.desc&limit='+(limit+1)+'&offset='+(page*limit));
  const orders=[];
  for(const row of records.slice(0,limit)){
   const prefix='sol-carteira-'+store.sid+'-',ticket=String(row.chave||'').slice(prefix.length);
   if(row.owner!==a.ref||!String(row.chave||'').startsWith(prefix)||!uuid(ticket)||!Array.isArray(row.groups))continue;
   // Primary document: direct submissions only. Linked/provisional requests must
   // have the exact link and source from this authenticated account.
   const g=row.groups.find(x=>x.doc===doc&&uuid(x.access)&&(t.link?x.link===t.link&&x.source===a.id:!x.link&&!x.source));
   if(!g)continue;
   orders.push({protocol:ticket.slice(0,8).toUpperCase(),name:t.name,at:row.alterado,access:store.sid+'.'+ticket+'.'+g.access});
  }
  return {orders,hasMore:records.length>limit};
 }));
 return {orders:batches.flatMap(b=>b.orders).sort((x,y)=>String(y.at).localeCompare(String(x.at))),hasMore:batches.some(b=>b.hasMore)};
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 try{
 check(req.method==='POST'&&auth.sameOrigin(req),'Acesso inválido.',403)
 const b=req.body||{},op=b.op;
 if(['customerLogin','customerRedeem','customerRequestReset','customerProfile','customerLogout'].includes(op))return res.json(await customerAccess.publicOp(req,res,b,customerCtx));
 if(['customerCatalog','customerReceive','customerLinks','customerLinkRequest','customerOrderHistory'].includes(op)){
 const a=await customerAccess.session(req,customerById);check(a,'Entre novamente na sua área de cliente.',401);
 if(op==='customerOrderHistory')return res.json(await customerOrderHistory(a.client,b.page??0));
 if(op==='customerLinks')return res.json(await links.view(a.client));
 if(op==='customerLinkRequest')return res.json(await links.request(a.client,b.doc,b.registration));
 const store=await customerStore(a.client.ref,true);check(store,'Vitrine indisponível para esta conta.',403);
 if(op==='customerCatalog'){
 const catalog=await publicCatalog(store.sid,store.rep,store.products,store.custom,store.hide);
 return res.json({...catalog,account:{authenticated:true,name:a.client.name,document:'••••'+digits(a.client.doc).slice(-4),phonePending:!!a.row.pending_phone,...await links.view(a.client)}});
 }
 // Compatibilidade com vitrine pública antiga; nunca usar token para escolher carteira autenticada.
 check(!b.token||b.token===store.token,'Vitrine indisponível para esta conta.',403);
 const c=a.client,phone=customerAccess.phone(c.phone)||customerAccess.phone(a.row.pending_phone);
 check(phone,'Peça à vendedora que confirme seu WhatsApp cadastrado.',409);
 // V674: cada empresa recebe seus próprios itens. IDs, cadastro e preços são
 // conferidos no servidor; clientes antigos continuam com o formato único.
 const itemMap=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length>0&&Object.keys(x).length<=500;
 let targets,quantities;
 if(Object.hasOwn(b,'groups')){
 check(!Object.hasOwn(b,'entities')&&!Object.hasOwn(b,'items')&&Array.isArray(b.groups)&&b.groups.length>0&&b.groups.length<=10&&b.groups.every(g=>g&&typeof g==='object'&&uuid(g.id)&&itemMap(g.items)),'Confira os pedidos de cada cadastro.');
 targets=await links.orderSelections(c,b.groups.map(g=>g.id));quantities=new Map(b.groups.map(g=>[g.id,g.items]));
 }else{
 check(itemMap(b.items),'Confira os produtos.');
 targets=Object.hasOwn(b,'entities')?await links.orderTargets(c,b.entities):[c];quantities=new Map(targets.map(t=>[t.id,b.items]));
 }
 return res.json(await receive({request:b.request,contact:c.name.slice(0,100),phone,companies:targets.map(t=>({doc:digits(t.doc),name:t.name.slice(0,180),items:quantities.get(t.id)}))},store.row,store.products,store.rep,new Map(targets.filter(t=>t.link).map(t=>[digits(t.doc),{link:t.link,source:t.source}]))))
 }
 if(['track','trackCatalog','trackConfirm','trackComplement'].includes(op))return res.json(await trackOperation(b));
 if(op==='public'||op==='receive'){
 check(/^[a-f0-9-]{36}$/.test(b.token),'Link inválido.',404);
 const [row]=await banco('select=chave&vitrine=eq.'+b.token);
 check(row,'Vitrine indisponível.',404);
 const {products,custom,hide,team}=(await get('catalogo')).dados,a=team[Number(row.chave.split('-')[1])];
 check(a?.role==='Vendas','Vitrine indisponível.',404)
 if(op==='receive'){check(uuid(a.ref),'Vínculo da vendedora indisponível.',403);return res.json(await receive(b,row,products,a))}
 return res.json(await publicCatalog(Number(row.chave.split('-')[1]),a,products,custom,hide))
 }
 const u=await auth.activeUser(req);check(u,'Entre novamente no portal.',401);
 const admin=['admin','gerente_rastreio'].includes(u.tipo),seller=['vendedora','vendedora_rastreio'].includes(u.tipo);
 async function comm(p){
 try{return await (await auth.db('/rest/v1/rpc/'+(['list','send','read'].includes(p.action)?'cv_mensagens_656':'cv_comercial_655'),{method:'POST',body:JSON.stringify({p_user:u.id,p})})).json()}
 catch(e){
 const m=String(e.message)
 check(false,m.includes('inativa')?'Transportadora inativa. Consulte o financeiro.':m.includes('resposta')?'Já existe uma resposta ou os valores mudaram. Atualize e escolha a opção da lista.':m.includes('alterada')?'Cotação alterada, liberada ou com coleta. Atualize o painel.':'Não foi possível confirmar a operação. Confira a carteira, a cotação e os avisos antes de tentar novamente.',409)
 }
 }
 if(op==='messages'){
 const p=b.payload,finance=u.tipo==='financeiro'||u.tipo==='admin'&&p?.finance===true
 check((finance||seller||admin)&&p&&['list','read','send','ask','release'].includes(p.action)&&(!finance||['list','read','send'].includes(p.action)),'Sem acesso.',403)
 if(['ask','release'].includes(p.action))check(admin&&uuid(p.ref)||seller&&uuid(u.vendedora_id)&&p.ref===u.vendedora_id,'Confira o vínculo da carteira.',403)
 if(p.action==='send')check((uuid(p.to)||uuid(p.reply))&&uuid(p.request),'Atualize a página e confira o destinatário.',403)
 const result=await comm({...p,finance})
 return res.json(result)
 }
 if(op==='quoteHistory'){
 check(admin||seller&&uuid(u.vendedora_id),'Sem acesso.',403)
 const page=Number(b.page||0);check(Number.isSafeInteger(page)&&page>=0&&page<100000)
 const people=admin?await (await auth.db('/rest/v1/email_vendedoras?select=id,nome')).json():[]
 return res.json({people,rows:await quotesFor({ref:u.vendedora_id},true,admin,page)})
 }
 if(op==='carriers'){
 check(admin||seller&&uuid(u.vendedora_id),'Sem acesso.',403)
 return res.json({rows:await (await auth.db('/rest/v1/frete_transportadoras?select=id,nome,ativa&order=nome&limit=1000')).json()})
 }
 if(op==='badge'){
 check(seller&&uuid(u.vendedora_id),'Sem acesso.',403)
 const [team]=await banco('select=team:dados->team&chave=eq.catalogo')
 const i=team.team.findIndex(t=>t.ref===u.vendedora_id&&t.role==='Vendas')
 check(i>=0,'Sem carteira.',403)
 const [notes,active,inbox,orders]=await Promise.all([comm({action:'list'}),auth.db('/rest/v1/frete_cotacoes?select=id&status=not.in.(cancelada,autorizada)&transportadora_autorizada_id=is.null&vendedora_id=eq.'+u.vendedora_id).then(r=>r.json()),banco('select=chave,groups:dados->groups&chave=like.sol-carteira-'+i+'-*&order=alterado.desc&limit=100'),banco('select=orders:dados->orders,complements:dados->complements&chave=eq.carteira-'+i)])
 const tickets=new Set((orders[0]?.orders||[]).filter(o=>o.ticket).map(o=>o.ticket+':'+digits(o.doc)))
 const accessNoticeCount=await customerAccess.staffOp({op:'customerNotices'},{...customerCtx,rep:team.team[i]}).then(x=>x.rows.length).catch(()=>0);
 const linkNoticeCount=await links.staffList(u.vendedora_id).then(x=>x.length).catch(()=>0);
 return res.json({count:linkNoticeCount+accessNoticeCount+notes.unread+active.length+inbox.reduce((s,x)=>s+x.groups.filter(g=>!tickets.has(x.chave.slice(-36)+':'+g.doc)).length,0)+(orders[0]?.complements||[]).filter(x=>!x.rejected&&!tickets.has(x.request+':'+x.groups[0].doc)).length})
 }

 check(admin||seller&&u.vendedora_id,'Perfil sem acesso à central.',403);
 if(['pdfView','pdfPrepare','pdfPublish'].includes(op))return res.json(await pdfOperation(op,b,u,admin));
 const catalog=op==='feed'?(await banco('select=team:dados->team&chave=eq.catalogo'))[0]:await get('catalogo'),data=op==='feed'?catalog:catalog.dados;
 const refs=async()=>await (await auth.db('/rest/v1/email_vendedoras?select=id,nome,email,whatsapp')).json();
 if(op==='catalog'){
 check(admin,'Somente a gerência pode alterar o catálogo.',403);
 check(b.version===catalog.versao,'Atualize o catálogo antes de salvar.',409);
 const c=b.data;validateCatalog(c,new Set((await refs()).map(a=>String(a.id))));
 check(c.team.length>=data.team.length);
 for(let i=0;i<c.team.length;i++){
 const key='carteira-'+i;
 if(!data.team[i]&&!await get(key))await banco('',{chave:key,dados:{clients:[],orders:[]}},'POST');
 if(data.team[i]&&(c.team[i].ref!==data.team[i].ref||c.team[i].role!==data.team[i].role))await banco('chave=eq.'+key,{vitrine:null})
 }
 return res.json(await write(catalog,b,u,{dados:c}))
 }
 const sid=admin?(b.sid??data.team.findIndex(a=>a.role==='Vendas')):data.team.findIndex(a=>a.ref===String(u.vendedora_id));
 const rep=data.team[sid];check(Number.isInteger(sid)&&sid>=0&&rep?.role==='Vendas','Vínculo de vendedora pendente. Consulte a gerência.',403)
 check(b.sid==null||b.sid===sid,'Carteira indisponível.',403)
 if(op==='customerLinksStaff'){check(uuid(b.client),'Cadastro inválido.');const c=await customerById(b.client);check(c&&c.ref===rep.ref,'Cliente indisponível nesta carteira.',403);return res.json({rows:await links.staffList(rep.ref,c.id)})}
 if(op==='customerLinkReview')return res.json(await links.review(rep.ref,String(u.id),b,x=>saveClient({...x,next:'',note:''},rep,false,refs,sid)));
 if(['customerNotices','customerStatus','customerInvite','customerPhoneReviewed'].includes(op))return res.json(await customerAccess.staffOp(b,{...customerCtx,rep}));
 if(op==='feed'){
 const q='&chave=like.sol-carteira-'+sid+'-*&order=alterado.desc'
 const [messages,quotes,last,meta]=await Promise.all([comm({action:'list'}).catch(()=>null),quotesFor(rep).catch(()=>null),banco('select=chave'+q+'&limit=1'),banco('select=versao&chave=eq.carteira-'+sid)])
 const linkMeta=await banco('select=versao&chave=eq.vinculos-cliente-'+rep.ref);
 const stamp=String(meta[0]?.versao)+':'+(last[0]?.chave||'')+':'+String(linkMeta[0]?.versao??'');
 const flowRow=stamp!==b.flowStamp?await get('carteira-'+sid):null;
 const inbox=flowRow?await salesInbox(sid,flowRow):null;
 const flows=flowRow?(flowRow.dados.orders||[]).filter(o=>o.flow).map(o=>({id:o.id,flow:o.flow,parent:o.parent||null})):null;
 const customerNotices=await customerAccess.staffOp({op:'customerNotices'},{...customerCtx,rep}).then(x=>x.rows).catch(()=>null);
 const customerLinkNotices=await links.staffList(rep.ref).catch(()=>null);
 return res.json({quotes,inbox,messages,flows,flowStamp:stamp,customerNotices,customerLinkNotices})
 }
 if(op==='media'){
 check(b.cv===catalog.versao,'Atualize o catálogo.',409)
 const key=mediaKey(sid,rep),old=await get(key)
 check((old?.versao??null)===b.mv,'A vitrine mudou. Atualize a página.',409)
 const media=cleanMedia(b.media,data.products)
 const result=old?await write(old,{version:b.mv},u,{dados:media}):(await banco('select=versao',{chave:key,dados:media,autor:String(u.id)},'POST'))[0]
 return res.json({media,mv:result.versao})
 }

 const row=await get('carteira-'+sid);
 if(op==='regional'||op==='assign'){
 check(admin,'Acesso exclusivo da gerência.',403)
 if(op==='regional'){
 const [list,reports]=await Promise.all([directory(rep,sid,true),auth.db('/rest/v1/cv_revisao?select=*&order=doc&limit=1000').then(r=>r.json())])
 check(reports.length===694,'Conferência incompleta. Atualize a central.',503)
 return res.json({list,reports})
 }
 check(b.cv===catalog.versao,'Equipe alterada. Reabra a central.',409)
 check(uuid(b.target)&&data.team.some(t=>t.role==='Vendas'&&t.ref===b.target),'Vincule a vendedora na equipe.')
 check(Array.isArray(b.rows)&&b.rows.length>0&&b.rows.length<=500&&new Set(b.rows.map(x=>x.id)).size===b.rows.length)
 for(const x of b.rows)check(uuid(x.id)&&(!x.ref||uuid(x.ref))&&typeof x.stamp==='string'&&typeof x.doc==='string'&&docOk(x.doc),'Confira o documento antes de atribuir.')
 try{
 const result=await auth.db('/rest/v1/rpc/cv_distribuir',{method:'POST',body:JSON.stringify({p_rows:b.rows,p_target:b.target,p_actor:String(u.id),p_transfer:b.transfer===true,p_review:b.review===true})})
 return res.json({count:await result.json()})
 }catch(e){check(false,'Atualize a lista e confira os vínculos e documentos antes de repetir a operação.',409)}
 }
 if(op==='directory'){
 check(admin,'Acesso restrito.',403)
 return res.json({list:await directory(rep,sid,true)})
 }
 if(op==='load'){
 const people=await refs();
 const clients=await directory(rep,sid),discounts={}
 for(const c of clients){
 const d=row.dados.discounts?.[c.id]
 if(d&&d.ref===rep.ref&&d.doc===digits(c.doc))discounts[c.id]=d
 }
 const team=data.team.map((a,i)=>{if(!admin&&i!==sid)return null;const r=people.find(t=>String(t.id)===a.ref);return {...a,email:a.email??r?.email??'',phone:a.phone??r?.whatsapp??''}})
 return res.json({...(await mediaFor(sid,rep)),admin,sid,team,conditions,refs:admin?people.map(({id,nome})=>({id,nome})):[],products:data.products,custom:data.custom,hide:data.hide,cv:catalog.versao,version:row.versao,token:row.vitrine,...row.dados,clients,discounts,inbox:await salesInbox(sid,row)})
 }
 check(b.cv===catalog.versao,'O catálogo mudou. Reabra a central.',409)
 if(op==='link'){
 if(b.active){
 const r=(await refs()).find(v=>String(v.id)===rep.ref);
 check((rep.email??r?.email)&&/^(55)?\d{10,11}$/.test(String(rep.phone??r?.whatsapp??'').replace(/\D/g,'')),'Cadastre os contatos.')
 }
 return res.json(await write(row,b,u,{vitrine:b.active?randomUUID():null}))
 }
 const v=row.dados
 if(op==='clientDiscount'){
 check(uuid(b.client))
 const [c]=await directory(rep,sid,false,b.client)
 check(c&&digits(c.doc)===b.doc&&[11,14].includes(b.doc.length),'Confira a carteira e o documento do cliente.',409)
 const pct=b.pct
 check(pct===null||Number.isFinite(pct)&&pct>=0&&pct<=70&&Math.abs(pct*100-Math.round(pct*100))<1e-7,'Informe de 0 a 70% com até duas casas decimais.')
 v.discounts??={}
 if(pct===null)delete v.discounts[c.id]
 else v.discounts[c.id]={doc:b.doc,ref:rep.ref,pct}
 return res.json(await write(row,b,u,{dados:v}))
 }
 if(op==='client')return res.json({client:await saveClient(b.client,rep,admin,refs,sid)})
 if(op==='linkTracking'){const o=await linkShipment(row,b,rep);const result=await write(row,{version:row.versao},u,{dados:v});return res.json({...result,order:o})}
 if(op==='flowUpdate'){const target=v.orders.find(o=>o.id===b.id);if(target?.parent&&['confirmado','separacao','pronto'].includes(b.status)){const root=v.orders.find(o=>o.id===target.parent);check(root&&!effectiveClosed(root,(await shipmentRows([root],rep)).get(root.id)),'Pedido principal já coletado ou indisponível.',409)}if(b.status==='cancelado'){const target=v.orders.find(o=>o.id===b.id);check(!target?.shipment||!effectiveClosed(target,(await shipmentRows([target],rep)).get(target.id)),'A logística já indica movimentação ou o rastreio não está disponível para conferência.',409)}const o=flowUpdate(row,b,u);const result=await write(row,{version:row.versao},u,{dados:v});return res.json({...result,order:o})}
 if(op==='rejectComplement'){const x=(v.complements||[]).find(x=>x.request===b.request);check(x&&!x.rejected&&!v.orders.some(o=>o.ticket===x.request),'Complemento já tratado.',409);x.rejected=now();return res.json(await write(row,{version:row.versao},u,{dados:v}))}
 if(op==='commercialUpdate'){
 const o=(v.orders||[]).find(x=>x.id===b.id);
 check(o&&!o.shipment&&(!o.flow?.length||['orcamento','confirmado'].includes(stateOf(o))),'Pedido indisponível para alteração comercial.',409);
 const [c]=await directory(rep,sid,false,o.client);
 check(c&&digits(c.doc)===digits(o.doc),'Confira o vínculo atual do cliente.',409);
 validCommercial(b.cond,b.freight);
 o.commercialHistory??=[];check(o.commercialHistory.length<100,'Limite de alterações atingido.',409);
 o.commercialHistory.push({at:now(),actor:String(u.id),cond:o.cond,freight:o.freight??null});
 o.cond=b.cond;o.payment=conditions[b.cond][0];o.freight=b.freight;
 const result=await write(row,b,u,{dados:v});return res.json({...result,order:o})
 }
 if(op==='order'){
 check(uuid(b.order?.client))
 const cartera=await directory(rep,sid,false,b.order.client), c=cartera[0]
 check(c&&c.name===b.order.name&&c.doc===b.order.doc&&[11,14].includes(digits(c.doc).length),'Atualize o cliente e confira a carteira e o documento.',409)
 if(b.order.ticket){
 check(uuid(b.order.ticket))
 const comp=b.order.parent?(v.complements||[]).find(x=>x.request===b.order.ticket):null;
 const req=comp?{dados:comp}:await get('sol-carteira-'+sid+'-'+b.order.ticket)
 check(req?.dados.groups.some(g=>g.doc===digits(c.doc))&&(!req.dados.owner||req.dados.owner===rep.ref)&&!v.orders.some(a=>a.ticket===b.order.ticket&&digits(a.doc)===digits(c.doc)),'Solicitação já convertida ou documento incorreto.',409)
 const group=req.dados.groups.find(g=>g.doc===digits(c.doc));check(await links.processable(rep.ref,group,c.id),'Cadastro ou vínculo ainda não autorizado pela vendedora.',409);
 if(comp){const root=v.orders.find(o=>o.id===comp.parent&&digits(o.doc)===digits(c.doc));check(!comp.rejected&&root?.flow&&!effectiveClosed(root,(await shipmentRows([root],rep)).get(root.id))&&b.order.parent===root.id,'Complemento encerrado ou vínculo incorreto.',409);check(typeof b.order.obs==='string'&&(b.order.obs.startsWith('COMPLEMENTO '+root.id+' ' )||b.order.obs==='COMPLEMENTO '+root.id),'Inclua a referência do complemento no início da observação.');}else check(!b.order.parent,'Vínculo inválido.')
 }
 check(!v.orders.some(a=>a.id===b.order.id),'Pedido já salvo.');
 const saved=order(b.order,data.products,rep,cartera,sid);if(b.order.ticket){saved.parent=b.order.parent||null;addFlow(saved,'orcamento','equipe')}else check(!b.order.parent,'Vínculo inválido.');v.orders.unshift(saved);
 const result=await write(row,b,u,{dados:v});return res.json({...result,order:saved})
 }else check(false)
 return res.json(await write(row,b,u,{dados:v}))
 }catch(e){if(!e.safe)console.error('central-vendas',e.status||e.name);return res.status(e.safe?e.status:500).json({error:e.safe?e.message:'Não foi possível sincronizar a central. Tente novamente.'})}
}
