const assert=require('node:assert/strict');
process.env.FISCAL_SUPABASE_URL='https://wlsfdjcrruupcixqaqgz.supabase.co';process.env.FISCAL_SUPABASE_SERVICE_ROLE_KEY='dummy-test-key-only';
const mod=require('../lib/portal/cliente-acesso');
const C='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', R='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb', X='cccccccc-cccc-4ccc-accc-cccccccccccc', DOC='52998224725';
let rec=null, rate=new Map(),failLimit=false;
global.fetch=async (url,opt)=>{
 const u=new URL(url),params=u.searchParams,body=opt.body?JSON.parse(opt.body):null;
 if(u.pathname.endsWith('/rpc/cv_cliente_limite_668')){const n=(rate.get(body.p_key)||0)+1;rate.set(body.p_key,n);return Response.json(!failLimit&&n<=body.p_limit)}
 assert(u.pathname.endsWith('/cv_cliente_acesso'));
 if(opt.method==='POST'){assert(!rec);rec={...body,version:0};return Response.json([rec])}
 if(opt.method==='PATCH'){if(!rec||params.get('version')!=='eq.'+rec.version)return Response.json([]);rec={...rec,...body};return Response.json([rec])}
 if(params.has('or'))return Response.json(rec&&(rec.reset_requested_at||rec.pending_phone)&&params.get('owner_id')==='eq.'+rec.owner_id?[rec]:[]);
 for(const [k,v] of params){if(k==='limit')continue;if(!rec||'eq.'+rec[k]!==v)return Response.json([])}
 return Response.json(rec?[rec]:[])
};
let client={id:C,ref:R,doc:DOC,name:'CLIENTE TESTE',phone:'62999999999'};
const ctx={clientById:async key=>key===C?client:null,clientByDoc:async doc=>doc===DOC?client:null,idsForOwner:async(owner,ids)=>owner===client.ref?ids:[],docOk:d=>d===DOC,storeFor:async()=>({token:'store-demo'}),rep:{ref:R}};
let headers={};const res={setHeader:(k,v)=>headers[k]=v},req={headers:{'x-vercel-forwarded-for':'127.0.0.1'},socket:{}};
const pub=(op,b={})=>mod.publicOp(req,res,{op,...b},ctx),staff=(op,b={})=>mod.staffOp({op,client:C,...b},ctx);
(async()=>{
 assert.equal((await pub('customerProfile')).authenticated,false);
 assert.equal((await staff('customerStatus')).active,false);
 await assert.rejects(mod.staffOp({op:'customerInvite',client:C,kind:'create'},{...ctx,rep:{ref:X}}));
 await pub('customerRequestReset',{doc:DOC});assert(rec.reset_requested_at);assert(!rec.password_hash);assert(!rec.invite_hash);assert((await staff('customerNotices')).rows[0].first);assert(!(await staff('customerNotices')).rows[0].reset);assert.equal((await mod.staffOp({op:'customerNotices'},{...ctx,rep:{ref:X}})).rows.length,0);const stamp=rec.reset_requested_at;await pub('customerRequestReset',{doc:DOC});assert.equal(rec.reset_requested_at,stamp);let {invite}=await staff('customerInvite',{kind:'create'});assert.equal(invite.length,64);assert.notEqual(rec.invite_hash,invite);
 const pw='1020adm'; assert(mod.passOk('az6u7x',DOC));assert(!mod.passOk('abc12',DOC));assert(!mod.passOk('123456',DOC));assert(!mod.passOk('senha123',DOC));
 await assert.rejects(pub('customerRedeem',{doc:DOC,invite,password:'123456',phone:'62999999999'}));
 await pub('customerRedeem',{doc:DOC,invite,password:pw,phone:'62988888888'});assert.equal(rec.reset_requested_at,null);assert(!(await staff('customerNotices')).rows[0].first);
 assert(!rec.password_hash.includes(pw));assert.equal(rec.invite_hash,null);assert.equal(rec.pending_phone,'62988888888');
 assert.match(headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);req.headers.cookie=headers['Set-Cookie'].split(';')[0];
 const old=req.headers.cookie;let profile=await pub('customerProfile');assert.equal(profile.authenticated,true);assert.equal(profile.name,client.name);assert.equal(profile.storeReady,true);const privateProfile=await mod.publicOp(req,res,{op:'customerProfile'},{...ctx,storeFor:async()=>({token:null})});assert.equal(privateProfile.storeReady,true);assert.equal(privateProfile.store,null);assert(!JSON.stringify(profile).includes(DOC));
 await assert.rejects(pub('customerRedeem',{doc:DOC,invite,password:pw,phone:'62999999999'}));
 rate.clear();await pub('customerRequestReset',{doc:DOC});assert(rec.reset_requested_at);assert((await staff('customerNotices')).rows[0].reset);
 let reset=await staff('customerInvite',{kind:'reset'});assert.equal(reset.kind,'reset');
 // reset permits same password, revokes earlier session & invitation
 await pub('customerRedeem',{doc:DOC,invite:reset.invite,password:pw,phone:'62999999999'});assert(!rec.reset_requested_at);const current=headers['Set-Cookie'].split(';')[0];
 req.headers.cookie=old;assert.equal((await pub('customerProfile')).authenticated,false);req.headers.cookie=current;assert.equal((await pub('customerProfile')).authenticated,true);
 client.ref=X;assert.equal((await pub('customerProfile')).authenticated,false);assert.equal((await staff('customerNotices')).rows.length,0);client.ref=R;
 await pub('customerLogout');assert.equal((await pub('customerProfile')).authenticated,false);
 rate.clear();await assert.rejects(pub('customerLogin',{doc:DOC,password:'wrong'}));await pub('customerLogin',{doc:DOC,password:pw});req.headers.cookie=headers['Set-Cookie'].split(';')[0];assert.equal((await pub('customerProfile')).authenticated,true);
 failLimit=true;await assert.rejects(pub('customerLogin',{doc:DOC,password:pw}),e=>e.status===429);
 console.log('OK: invite, scope, password hash, reuse denial, pending phone, reset notice, same password, revoked cookie, transfer block, logout, login and throttle');
})().catch(e=>{console.error(e.message);process.exit(1)})
