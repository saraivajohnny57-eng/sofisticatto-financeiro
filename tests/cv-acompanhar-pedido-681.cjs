'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const REF='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',OTHER='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',ID='cccccccc-cccc-4ccc-accc-cccccccccccc',LINK='dddddddd-dddd-4ddd-addd-dddddddddddd',ACCESS='eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee',SECRET='ffffffff-ffff-4fff-afff-ffffffffffff';
const request=i=>'11111111-1111-4111-a111-'+String(i).padStart(12,'0');
test('authenticated history is limited to current seller, primary document and exact owned current links; no sibling tokens',async()=>{
 const a={id:ID,ref:REF,doc:'52998224725',name:'Principal'},target={doc:'11222333000181',name:'Vinculado',link:LINK,source:ID},foreign={doc:'12345678000199',name:'Outra',access:SECRET};
 let session={client:a},targets=[a,target],queries=[],rows=[];
 const record=(i,groups,owner=REF,sid=1)=>({chave:'sol-carteira-'+sid+'-'+request(i),owner,alterado:'2026-12-30T12:00:00Z',groups});
 const group={doc:a.doc,name:'Nome informado',access:ACCESS};
 const linked={doc:target.doc,name:'Nome informado',access:ACCESS,link:LINK,source:ID};
 rows=[record(1,[group,foreign,linked]),record(2,[group],OTHER),record(3,[group],REF,0),record(4,[{...linked,source:OTHER,access:SECRET}]),record(5,[{...linked,link:OTHER,access:SECRET}]),record(6,[{...group,link:LINK,source:OTHER,access:SECRET}])];
 const fetch=async(url,opt)=>{const q=new URL(url).searchParams;queries.push(q);
  if(q.get('chave')==='eq.catalogo')return Response.json([{team:[{name:'Outra',role:'Vendas',ref:OTHER},{name:'Thais',role:'Vendas',ref:REF}]}]);
  if(q.get('chave')==='eq.carteira-1')return Response.json([{chave:'carteira-1',vitrine:null}]);
  if(q.get('chave')==='like.sol-carteira-1-*'){
   assert.equal(q.get('dados->>owner'),'eq.'+REF);assert.match(q.get('select'),/groups:dados->groups/);
   const [{doc}]=JSON.parse(q.get('dados->groups').slice(3));assert([a.doc,target.doc].includes(doc));return Response.json(rows.filter(x=>x.groups.some(g=>g.doc===doc)));
  }throw Error('Unexpected lookup');
 };
 const mod={exports:{}};
 vm.runInNewContext(read('lib/portal/central-vendas.js'),{module:mod,require:n=>n==='./secure'?{sameOrigin:()=>true}:n==='./cliente-acesso'?{session:async()=>session}:n==='./cliente-vinculos'?{build:()=>({historyTargets:async()=>targets})}:n==='./condicoes-cs.json'?{}:require(n),fetch,process:{env:{FISCAL_SUPABASE_URL:'https://wlsfdjcrruupcixqaqgz.supabase.co',FISCAL_SUPABASE_SERVICE_ROLE_KEY:'mock'}},AbortSignal,console,URL,Date});
 async function call(body){let response;const res={setHeader(k,v){if(k==='Cache-Control')assert.equal(v,'private, no-store')},status(n){this.code=n;return this},json(data){response={status:this.code||200,data};return response}};await mod.exports({method:'POST',body:{op:'customerOrderHistory',...body}},res);return response}
 let r=await call({sid:0,doc:foreign.doc});assert.equal(r.status,200);assert.equal(r.data.orders.length,2);assert.deepEqual(Array.from(r.data.orders,x=>x.name),['Principal','Vinculado']);assert(!JSON.stringify(r.data).includes(SECRET));assert(!JSON.stringify(r.data).includes(a.doc));assert(!JSON.stringify(r.data).includes(target.doc));
 targets=[a];r=await call({});assert.equal(r.data.orders.length,1);assert.equal(r.data.orders[0].name,'Principal');
 assert.equal((await call({page:-1})).status,400);
 session=null;const count=queries.length;assert.equal((await call({})).status,401);assert.equal(queries.length,count);
});
test('button in account and authenticated storefront, login preserves intended order history and cards use safe DOM text',async()=>{
 const html=read('central-vendas/cliente.html'),store=read('central-vendas/vitrine.html');
 assert.match(html,/id="trackOrders"[^>]*>Acompanhar pedido/);assert.match(store,/class="tracklink" href="cliente.html\?conta=1&amp;pedidos=1">Acompanhar pedido/);
 const src=html.match(/<script>\s*([\s\S]+?)<\/script>/)[1];const elements=new Map(),redirects=[];
 function el(){return {value:'',children:[],classList:{toggle(){}},reset(){},replaceChildren(){this.children=[]},append(...x){this.children.push(...x)}}}
 const document={getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},createElement:el};
 const calls=[];const fetch=async(url,opts)=>{const b=JSON.parse(opts.body);calls.push(b);return {ok:true,json:async()=>b.op==='customerProfile'?{authenticated:true,name:'TESTE',document:'••••0000',storeReady:true}:b.op==='customerOrderHistory'?{orders:[{name:'<script>not markup</script>',at:'2026-12-30T12:00:00Z',protocol:'TEST1234',access:'1.'+request(1)+'.'+ACCESS}],hasMore:false}:{}}};
 vm.runInNewContext(src,{document,location:{search:'?conta=1&pedidos=1',hash:'',pathname:'/central-vendas/cliente.html',replace:u=>redirects.push(u)},history:{replaceState(){}},URLSearchParams,fetch});
 await new Promise(r=>setImmediate(r));assert.equal(redirects.length,0);assert.equal(elements.get('orderHistory').hidden,false);assert.equal(calls[1].op,'customerOrderHistory');const card=elements.get('orderList').children[0];assert.equal(card.children[0].textContent,'<script>not markup</script>');assert.equal(card.children[2].href,'pedido.html#1.'+request(1)+'.'+ACCESS);
});
