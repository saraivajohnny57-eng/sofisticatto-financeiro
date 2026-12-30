'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{build}=require('../lib/portal/cliente-vinculos'),fs=require('node:fs'),path=require('node:path');
const A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',O='cccccccc-cccc-4ccc-accc-cccccccccccc',X='dddddddd-dddd-4ddd-addd-dddddddddddd',Z='eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee';
test('link request is private, only authorized seller can review, only approved current entities are selectable; revoke and transfers enforced',async()=>{
 let data=new Map(),clients=[{id:A,ref:O,name:'PRINCIPAL',doc:'52998224725'},{id:B,ref:O,name:'EMPRESA B',doc:'11222333000181'},{id:Z,ref:X,name:'OUTRA CARTEIRA',doc:'98765432000198'}],byId=id=>clients.find(c=>c.id===id),byDoc=doc=>clients.find(c=>c.doc===doc),reads=0;
 const links=build({get:async k=>data.has(k)?structuredClone(data.get(k)):null,banco:async(_,body)=>{assert(!data.has(body.chave));data.set(body.chave,{...structuredClone(body),versao:0})},write:async(row,b,u,patch)=>{assert.equal(data.get(row.chave).versao,b.version);data.set(row.chave,{...row,...structuredClone(patch),versao:row.versao+1})},clientByDoc:async doc=>{reads++;return byDoc(doc)},clientById:async id=>byId(id),docOk:d=>/^\d{14}$/.test(d),idsForOwner:async(owner,ids)=>ids.filter(id=>byId(id)?.ref===owner)});
 let list=await links.view(clients[0]);assert.equal(list.entities.length,1);assert.equal(list.entities[0].document,'••••4725');
 list=await links.request(clients[0],clients[1].doc);assert.equal(reads,0);assert.equal(list.entities.length,1);assert.equal(list.pending.length,1);assert(!JSON.stringify(list).includes('EMPRESA B'));
 await links.request(clients[0],clients[1].doc);assert.equal((await links.staffList(O)).length,1);assert.equal((await links.staffList(X)).length,0);
 let r=(await links.staffList(O))[0];await assert.rejects(links.review(X,'staff',{link:r.id,decision:'approve',verified:true}));await assert.rejects(links.review(O,'staff',{link:r.id,decision:'approve',verified:false}));await assert.rejects(links.orderTargets(clients[0],[B]));
 await links.review(O,'staff',{link:r.id,decision:'approve',verified:true});list=await links.view(clients[0]);assert.equal(list.entities.length,2);assert.equal(list.entities[1].name,'EMPRESA B');assert.equal(list.entities[1].document,'11.222.333/0001-81');assert.equal(list.pending.length,0);assert.deepEqual((await links.orderTargets(clients[0],[B,A])).map(c=>c.id),[B,A]);
 await assert.rejects(links.orderTargets(clients[0],[B,B]));await assert.rejects(links.orderTargets(clients[0],[Z]));
 clients[1].ref=X;assert.equal((await links.view(clients[0])).entities.length,1);await assert.rejects(links.orderTargets(clients[0],[B]));clients[1].ref=O;
 clients[1].doc='12345678000199';await assert.rejects(links.orderTargets(clients[0],[B]));clients[1].doc='11222333000181';
 await links.review(O,'staff',{link:r.id,decision:'revoke'});await assert.rejects(links.orderTargets(clients[0],[B]));
 await links.request(clients[0],clients[2].doc);r=(await links.staffList(O))[0];await assert.rejects(links.review(O,'staff',{link:r.id,decision:'approve',verified:true}));await links.review(O,'staff',{link:r.id,decision:'reject'});assert.equal((await links.view(clients[0])).pending.length,0);
});
test('storefront includes separate checkbox labels, exact selected entity IDs and per-company estimate',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../central-vendas/vitrine.html'),'utf8');
 assert.match(html,/type="checkbox" data-entity=/);assert.match(html,/safe\(c.name\).*safe\(c.document\)/);assert.match(html,/request,groups/);assert.match(html,/groups.reduce\(\(t,g\)=>t\+estimate\(g\),0\)/);assert.match(html,/Vincular outro CNPJ/);assert.match(html,/data-selectall=1/);
});
