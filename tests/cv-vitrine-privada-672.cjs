'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{test}=require('node:test');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const REF='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',OTHER='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',ID='cccccccc-cccc-4ccc-accc-cccccccccccc',REQ='dddddddd-dddd-4ddd-addd-dddddddddddd',TOKEN='eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee';
test('API: private catalog and request always use verified session; public activation independent',async()=>{
 const team=[{name:'Outra',role:'Vendas',ref:OTHER,phone:'62911111111',email:'other@example.test'},{name:'Thais',role:'Vendas',ref:REF,phone:'62911111111',email:'thais@example.test'}],products={'1':['Produto',10,3,'Linha',[],'123'],'2':['Apoio',5,2,'MATERIAL DE APOIO',[],'456']};
 const LINKED='ffffffff-ffff-4fff-afff-ffffffffffff';let approved=false,provisional=false;
 let session={client:{id:ID,ref:REF,name:'TESTE',doc:'52998224725',phone:''},row:{pending_phone:'62912345678'}},token=null,posts=[],lookups=[];
 const auth={sameOrigin:()=>true,db:async q=>{if(q.includes('id=eq.'+LINKED))return Response.json([{id:LINKED,nome:'EMPRESA VINCULADA',cpf_cnpj:'11222333000181',vendedora_id:REF,ativo:true}]);throw Error('unexpected auth query')}};
 const customerAccess={session:async()=>session,phone:x=>/^\d{11}$/.test(x||'')?x:'',publicOp:async()=>({})};
 const fetch=async(url,opt)=>{
 const u=new URL(url),q=u.searchParams;lookups.push(u.search);
 if(opt.method==='POST'){posts.push(JSON.parse(opt.body));return Response.json([{}])}
 if(q.has('vitrine'))return Response.json(token&&q.get('vitrine')==='eq.'+token?[{chave:'carteira-1'}]:[]);
 if(q.get('chave')==='eq.catalogo')return Response.json([{dados:{team,products,hide:{},custom:{}}}]);
 if(q.get('chave')==='eq.vinculos-cliente-'+REF&&provisional)return Response.json([{dados:{entries:[{id:LINKED,source:ID,sourceDoc:'52998224725',doc:'11222333000181',registration:{name:'INFORMADA',phone:'62912345678'},status:'pending'}]}}]);
 if(q.get('chave')==='eq.vinculos-cliente-'+REF&&approved)return Response.json([{dados:{entries:[{source:ID,sourceDoc:'52998224725',doc:'11222333000181',target:LINKED,status:'approved'}]}}]);
 if(q.get('chave')==='eq.carteira-1')return Response.json([{chave:'carteira-1',vitrine:token}]);
 return Response.json([]);
 };
 const mod={exports:{}};
 vm.runInNewContext(read('lib/portal/central-vendas.js'),{module:mod,require:n=>n==='./secure'?auth:n==='./cliente-acesso'?customerAccess:n==='./cliente-vinculos'?require('../lib/portal/cliente-vinculos'):n==='./condicoes-cs.json'?{}:require(n),fetch,process:{env:{FISCAL_SUPABASE_URL:'https://wlsfdjcrruupcixqaqgz.supabase.co',FISCAL_SUPABASE_SERVICE_ROLE_KEY:'mock'}},AbortSignal,console,URL,Date});
 async function call(op,b={}){let response;const res={setHeader(){},status(n){this.code=n;return this},json(data){response={status:this.code||200,data};return response}};await mod.exports({method:'POST',body:{op,...b}},res);return response}
 let r=await call('customerCatalog',{sid:0,token:TOKEN});assert.equal(r.status,200);assert.equal(r.data.rep.name,'Thais');assert.equal(r.data.account.document,'••••4725');assert.equal(r.data.account.entities[0].id,ID);assert(!JSON.stringify(r.data).includes(session.client.doc));assert.equal(r.data.products['1'][2],3);
 assert.equal((await call('public',{token:TOKEN})).status,404);
 r=await call('customerReceive',{request:REQ,items:{1:2},sid:0});assert.equal(r.status,200);assert.equal(posts[0].chave,'sol-carteira-1-'+REQ);assert.equal(posts[0].dados.owner,REF);assert.equal(posts[0].dados.phone,'62912345678');
 assert.equal((await call('customerReceive',{request:REQ,items:{1:2},token:TOKEN})).status,403);
 token=TOKEN;assert.equal((await call('public',{token:TOKEN})).status,200);assert.equal((await call('customerCatalog')).status,200);
 assert.equal((await call('customerReceive',{request:REQ,items:{1:2},entities:[LINKED]})).status,403);
 approved=true;r=await call('customerReceive',{request:REQ,items:{1:2},entities:[ID,LINKED]});assert.equal(r.status,200);assert.equal(posts[1].dados.groups.length,2);assert.deepEqual(posts[1].dados.groups.map(g=>g.doc),['52998224725','11222333000181']);assert.deepEqual(posts[1].dados.groups[0].lines,posts[1].dados.groups[1].lines);
 r=await call('customerReceive',{request:REQ,items:{1:2},entities:[LINKED]});assert.equal(r.status,200);assert.equal(posts[2].dados.groups.length,1);assert.equal(posts[2].dados.groups[0].doc,'11222333000181');
 r=await call('customerReceive',{request:REQ,groups:[{id:ID,items:{1:2}},{id:LINKED,items:{1:5,2:1}}]});assert.equal(r.status,200);assert.equal(posts[3].dados.groups.length,2);assert.deepEqual(posts[3].dados.groups[0].lines, [['1',2,'Produto',30000]]);assert.deepEqual(posts[3].dados.groups[1].lines,[['1',5,'Produto',30000],['2',1,'Apoio',50000]]);
 assert.notEqual(r.data.links[0].access,r.data.links[1].access);
 assert.equal((await call('customerReceive',{request:REQ,groups:[{id:ID,items:{1:2}},{id:ID,items:{1:5}}]})).status,400);
 assert.equal((await call('customerReceive',{request:REQ,groups:[{id:ID,items:{}}]})).status,400);
 assert.equal((await call('customerReceive',{request:REQ,groups:[{id:ID,items:{999:1}}]})).status,400);
 approved=false;assert.equal((await call('customerReceive',{request:REQ,groups:[{id:LINKED,items:{1:1}}]})).status,403);
 provisional=true;r=await call('customerCatalog');assert.equal(r.data.account.entities[1].pending,true);r=await call('customerReceive',{request:REQ,groups:[{id:LINKED,items:{1:3}}]});assert.equal(r.status,200);assert.equal(posts[4].dados.groups[0].link,LINKED);assert.equal(posts[4].dados.groups[0].source,ID);assert.equal(posts[4].dados.groups[0].name,'INFORMADA');provisional=false;session=null;assert.equal((await call('customerCatalog')).status,401);assert.equal((await call('customerReceive',{request:REQ,items:{1:2}})).status,401);assert.equal(posts.length,5);
});
test('UI: login redirects into private route; account screen can be opened without loop',async()=>{
 const html=read('central-vendas/cliente.html'),script=html.match(/<script>\s*([\s\S]+?)<\/script>/)[1];
 async function page(search,hash=''){
  const els=new Map(),getElementById=id=>{if(!els.has(id))els.set(id,{value:'',classList:{toggle(){}},reset(){}});return els.get(id)};
  let redirects=[];const location={search,hash,pathname:'/central-vendas/cliente.html',replace:u=>redirects.push(u)};
  vm.runInNewContext(script,{document:{getElementById},location,history:{replaceState(){}},URLSearchParams,fetch:async()=>({ok:true,json:async()=>({authenticated:true,name:'TESTE',document:'••••0000',store:null,storeReady:true,phonePending:true})})});
  await new Promise(r=>setImmediate(r));return {redirects,getElementById};
 }
 let p=await page('');assert.deepEqual(p.redirects,['vitrine.html?conta=1']);assert.equal(p.getElementById('store').href,'vitrine.html?conta=1');
 p=await page('?conta=1');assert.equal(p.redirects.length,0);assert.equal(p.getElementById('pending').hidden,false);
 p=await page('','#'+'a'.repeat(64));p.getElementById('doc').value='52998224725';p.getElementById('pass').value='abcde7';p.getElementById('confirm').value='abcde7';p.getElementById('phone').value='62912345678';await p.getElementById('form').onsubmit({preventDefault(){}});assert.deepEqual(p.redirects,['vitrine.html?conta=1']);
});
