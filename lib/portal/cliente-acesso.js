'use strict';
const {randomBytes,createHash,createHmac,scrypt,timingSafeEqual}=require('node:crypto');
const {promisify}=require('node:util');
const derive=promisify(scrypt), HEX=/^[a-f0-9]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COOKIE='__Host-cvcliente', DAY=86400000;
const digits=x=>String(x||'').replace(/\D/g,'');
const phone=x=>{let n=digits(x);if(n.length===12||n.length===13)n=n.slice(0,2)==='55'?n.slice(2):'';return /^[1-9]\d(?:9\d{8}|[2-5]\d{7})$/.test(n)?n:''};
const hash=x=>createHash('sha256').update(x).digest('hex');
const random=()=>randomBytes(32).toString('hex');
const safe=(ok,msg='Não foi possível confirmar o acesso. Confira os dados ou peça ajuda à vendedora.',status=400)=>{if(!ok)throw Object.assign(Error(msg),{safe:true,status})};
function config(){const url=process.env.FISCAL_SUPABASE_URL?.replace(/\/$/,''),key=process.env.FISCAL_SUPABASE_SERVICE_ROLE_KEY;safe(url==='https://wlsfdjcrruupcixqaqgz.supabase.co'&&key,'Acesso temporariamente indisponível.',503);return {url,key}}
const keyed=x=>createHmac('sha256',config().key).update('cv-cliente-668:'+x).digest('hex');
function passOk(p,doc){if(typeof p!=='string'||p.length<6||Buffer.byteLength(p)>200||/^\s|\s$/.test(p)||p.includes(doc)||/^(.)\1+$/.test(p)||/^(..)\1+$/.test(p))return false;const low=p.toLowerCase();if(/^(senha|password|admin|qwerty|abc|teste)(\d*)$/.test(low)||['12345678901234567890','98765432109876543210','01234567890123456789','abcdefghijklmnopqrstuvwxyz','zyxwvutsrqponmlkjihgfedcba'].some(s=>s.includes(low)))return false;return true}
async function passwordHash(p,salt=randomBytes(16).toString('hex')){const out=await derive(p,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});return 's1$'+salt+'$'+out.toString('hex')}
async function verify(p,stored){const m=/^s1\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(stored||'');const got=await passwordHash(p,m?.[1]||'00000000000000000000000000000000');return !!m&&timingSafeEqual(Buffer.from(got.split('$')[2],'hex'),Buffer.from(m[2],'hex'))}
async function rest(path,method='GET',body){const {url,key}=config();const r=await fetch(url+'/rest/v1/'+path,{method,headers:{apikey:key,...(key.startsWith('sb_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000),cache:'no-store'});if(!r.ok)throw Object.assign(Error('cv-access '+r.status),{status:r.status});return r.json()}
const TABLE='cv_cliente_acesso';
async function one(field,val){return (await rest(TABLE+'?'+field+'=eq.'+encodeURIComponent(val)+'&limit=1'))[0]}
async function update(row,patch){let r=await rest(TABLE+'?client_id=eq.'+row.client_id+'&version=eq.'+row.version,'PATCH',{...patch,version:row.version+1,updated_at:new Date().toISOString()});safe(r.length===1,'O acesso mudou. Tente novamente.',409);return r[0]}
async function limit(key,n,seconds){const ok=await rest('rpc/cv_cliente_limite_668','POST',{p_key:keyed(key),p_limit:n,p_seconds:seconds});safe(ok===true,'Muitas tentativas. Aguarde e tente novamente.',429)}
function ip(req){return String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].slice(0,100)}
function cookie(req){const m=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));const t=m?.slice(COOKIE.length+1);return HEX.test(t||'')?t:null}
function setCookie(res,t){res.setHeader('Set-Cookie',COOKIE+'='+(t||'')+'; Path=/; Max-Age='+(t?30*86400:0)+'; HttpOnly; Secure; SameSite=Strict')}
async function newSession(row,patch,res){let t=random();await update(row,{...patch,session_hash:hash(t),session_expires:new Date(Date.now()+30*DAY).toISOString()});setCookie(res,t)}
async function session(req,clientById){const t=cookie(req);if(!t)return null;const row=await one('session_hash',hash(t));if(!row||Date.parse(row.session_expires)<=Date.now()||!row.password_hash)return null;const client=await clientById(row.client_id);if(!client||client.ref!==row.owner_id||keyed('doc:'+digits(client.doc))!==row.doc_key)return null;return {row,client}}
async function publicOp(req,res,b,ctx){
 const {clientById,storeFor}=ctx,op=b.op;
 if(op==='customerLogout'){const t=cookie(req);if(t){const row=await one('session_hash',hash(t));if(row)await update(row,{session_hash:null,session_expires:null})}setCookie(res,null);return {ok:true}}
 if(op==='customerProfile'){const a=await session(req,clientById);if(!a)return {authenticated:false};const store=await storeFor(a.client.ref);return {authenticated:true,name:a.client.name,document:'••••'+digits(a.client.doc).slice(-4),store:store?.token||null,storeReady:!!store,phonePending:!!a.row.pending_phone}}
 const doc=digits(b.doc);safe([11,14].includes(doc.length)&&ctx.docOk(doc),'Confira o CPF ou CNPJ.');
 await limit('ip:'+ip(req),25,900);
 const key=keyed('doc:'+doc);await limit('doc:'+doc,8,900);
 if(op==='customerRequestReset'){
 const started=Date.now();let row=await one('doc_key',key);
 // Request only; possession of a document never grants access or replaces a verified contact.
 const c=row?await clientById(row.client_id):await ctx.clientByDoc(doc);
 if(c&&UUID.test(c.ref)&&digits(c.doc)===doc&&(!row||c.ref===row.owner_id)){
 const now=new Date().toISOString();
 if(!row){
 try{await rest(TABLE,'POST',{client_id:c.id,owner_id:c.ref,doc_key:key,reset_requested_at:now})}
 catch(e){if(e.status!==409)throw e;row=await one('doc_key',key)}
 }
 if(row&&row.client_id===c.id&&row.owner_id===c.ref&&!row.reset_requested_at)await update(row,{reset_requested_at:now}).catch(e=>{if(e.status!==409)throw e});
 }
 await new Promise(r=>setTimeout(r,Math.max(0,900+Math.floor(Math.random()*250)-(Date.now()-started))));return {ok:true}
 }
 if(op==='customerLogin'){
 safe(typeof b.password==='string'&&Buffer.byteLength(b.password)<=200);
 const row=await one('doc_key',key),valid=await verify(b.password,row?.password_hash);
 const c=valid?await clientById(row.client_id):null;
 safe(valid&&c&&c.ref===row.owner_id&&keyed('doc:'+digits(c.doc))===key,'Documento ou senha inválidos. Se precisar, solicite uma nova senha.',401);
 await newSession(row,{},res);return {ok:true}
 }
 safe(op==='customerRedeem'&&HEX.test(b.invite||'')&&passOk(b.password,doc),'Confira o documento e escolha uma senha de pelo menos 6 caracteres, sem sequências ou senhas óbvias.');
 const row=await one('invite_hash',hash(b.invite)),p=phone(b.phone);
 safe(row&&row.doc_key===key&&Date.parse(row.invite_expires)>Date.now()&&['create','reset'].includes(row.invite_kind),'Convite inválido, expirado ou já utilizado. Peça outro à vendedora.',401);
 const c=await clientById(row.client_id);safe(c&&c.ref===row.owner_id&&digits(c.doc)===doc,'Convite indisponível. Consulte a vendedora.',409);
 safe(row.invite_kind==='reset'?!!row.password_hash:!row.password_hash);
 safe(row.invite_kind==='reset'||p,'Informe o WhatsApp com DDD.');
 const pending=p&&p!==phone(c.phone)?p:row.pending_phone;
 await newSession(row,{password_hash:await passwordHash(b.password),invite_hash:null,invite_kind:null,invite_expires:null,reset_requested_at:null,pending_phone:pending||null},res);
 return {ok:true}
}
async function staffOp(b,ctx){
 const {rep,clientById}=ctx;
 safe(UUID.test(rep.ref),'Carteira indisponível.',403);
 if(b.op==='customerNotices'){const rows=await rest(TABLE+'?owner_id=eq.'+rep.ref+'&or=(reset_requested_at.not.is.null,pending_phone.not.is.null)&select=client_id,password_hash,reset_requested_at,pending_phone&limit=250');const allowed=new Set(await ctx.idsForOwner(rep.ref,rows.map(r=>r.client_id)));return {rows:rows.filter(r=>allowed.has(r.client_id)).map(r=>({id:r.client_id,first:!!r.reset_requested_at&&!r.password_hash,reset:!!r.reset_requested_at&&!!r.password_hash,phone:r.pending_phone||null}))}}
 safe(UUID.test(b.client||''));const c=await clientById(b.client);safe(c&&c.ref===rep.ref&&ctx.docOk(digits(c.doc)),'Cliente indisponível nesta carteira.',403);
 const key=keyed('doc:'+digits(c.doc)),row=await one('client_id',c.id);
 if(b.op==='customerStatus')return {active:!!row?.password_hash,first:!!row?.reset_requested_at&&!row?.password_hash,reset:!!row?.reset_requested_at&&!!row?.password_hash,pendingPhone:row?.pending_phone||null,hasPhone:!!phone(c.phone)};
 if(b.op==='customerPhoneReviewed'){
 safe(row&&row.owner_id===rep.ref&&row.pending_phone,'Nenhum WhatsApp pendente.');
 // A equipe altera o cadastro existente após confirmação; esta ação não substitui o telefone.
 await update(row,{pending_phone:null});return {ok:true};
 }
 safe(b.op==='customerInvite'&&phone(c.phone),'Cadastre e confira o WhatsApp do cliente antes de enviar um acesso.');
 safe(!row||row.doc_key===key,'Documento alterado. Consulte a gerência.',409);
 safe(!row||row.owner_id===rep.ref||!row.password_hash,'Cliente transferido. A gerência precisa revisar o acesso.',409);
 const t=random(),kind=row?.password_hash?'reset':'create';
 safe(b.kind===kind,'A situação do acesso mudou. Atualize e confira.',409);
 const patch={owner_id:rep.ref,invite_hash:hash(t),invite_kind:kind,invite_expires:new Date(Date.now()+(kind==='reset'?1:7)*DAY).toISOString()};
 if(row)await update(row,patch);else await rest(TABLE,'POST',{client_id:c.id,doc_key:key,...patch});
 return {invite:t,kind,phone:'55'+phone(c.phone)};
}
module.exports={publicOp,staffOp,session,phone,passwordHash,verify,passOk};
