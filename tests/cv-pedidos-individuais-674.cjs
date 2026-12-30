'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('central-vendas/vitrine.html'),model=html.slice(html.indexOf('function createCompanyCart('),html.indexOf('function storefront(){'));
const build=vm.runInNewContext(model+';createCompanyCart'),json=x=>JSON.parse(JSON.stringify(x));
test('copies independent orders, supports adding and removing items, selection, totals and revocation',()=>{
 const list=[{id:'a',primary:true},{id:'b'},{id:'c'}],c=build(list,{1:2,2:1});
 c.select('b');c.select('c');assert.deepEqual(json(c.groups()),[{id:'a',items:{1:2,2:1}},{id:'b',items:{1:2,2:1}},{id:'c',items:{1:2,2:1}}]);
 c.switchTo('b');c.setQty('b','1',5);c.setQty('b','3',4);c.setQty('b','2',0);assert.deepEqual(json(c.itemsFor('b')),{1:5,3:4});assert.deepEqual(json(c.itemsFor('a')),{1:2,2:1});assert.deepEqual(json(c.itemsFor('c')),{1:2,2:1});
 // catalog basket is the active company's object, not the shared template
 c.itemsFor(c.active)['7']=2;assert.equal(c.itemsFor('a')['7'],undefined);assert.equal(c.itemsFor('b')['7'],2);
 c.deselect('a');assert.deepEqual(json(c.groups().map(g=>g.id)),['b','c']);c.select('a');assert.deepEqual(json(c.itemsFor('a')),{1:2,2:1});assert.equal(c.select('unknown'),false);
 c.sync([list[0],list[2]]);assert(!c.selected.has('b'));assert.equal(c.active,'a');assert.deepEqual(json(c.itemsFor('b')),{});c.reset();assert.deepEqual(json(c.groups()),[{id:'a',items:{}}]);
});
test('cash and picking documents use only the individual saved order and selected product/support part',()=>{
 const code=read('central-vendas/central.js');const parts=code.slice(code.indexOf('function orderParts('),code.indexOf('function printBudget('));const cash=code.slice(code.indexOf('function printCash('),code.indexOf('function detail(o,fresh=false)'));const pick=code.slice(code.indexOf('function separation('),code.indexOf('function staff()'));
 let out='',pending={id:10,doc:'11222333000181',name:'Empresa A',seller:'Vendedora',code:'0122',date:'2026-12-30',payment:'Boleto',cond:'82',obs:'',total:1500,support:['2'],lines:[['1',2,'PRODUTO A',5,1000],['2',1,'APOIO A',5,500]],flow:[{status:'confirmado'}]};
 const context=vm.createContext({pending,modal:(t,b)=>out=b,document:{querySelector:()=>({src:'logo'})},esc:String,br:String,dec:String,money:x=>'R$ '+x,clients:()=>[],alert:()=>{throw Error('unexpected alert')}});
 vm.runInContext(parts+cash+pick,context);
 vm.runInContext("printCash('produtos')",context);assert.match(out,/Empresa A/);assert.match(out,/11\.222\.333\/0001-81/);assert.match(out,/PRODUTO A/);assert.doesNotMatch(out,/APOIO A/);assert.match(out,/Total deste pedido \/ grupo<\/td><td>R\$ 1000/);
 vm.runInContext("separation('apoio')",context);assert.match(out,/Empresa A/);assert.match(out,/APOIO A/);assert.doesNotMatch(out,/PRODUTO A/);
 context.pending={...pending,id:11,name:'Empresa B',doc:'12345678000199',lines:[['3',4,'PRODUTO B',2,800]],support:[],total:800};
 vm.runInContext("printCash('produtos')",context);assert.match(out,/Empresa B/);assert.match(out,/PRODUTO B/);assert.doesNotMatch(out,/Empresa A|PRODUTO A|11\.222\.333\/0001-81/);
 vm.runInContext("separation('produtos')",context);assert.match(out,/Empresa B/);assert.match(out,/PRODUTO B/);assert.doesNotMatch(out,/Empresa A|PRODUTO A/);
});
