'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const ui=read('central-vendas/central.js'),api=read('lib/portal/central-vendas.js'),conditions=require('../lib/portal/condicoes-cs.json');
const slice=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const code=slice(ui,'function txt(','let pending')+slice(ui,'function orderParts(','function cvDocQty(')+slice(ui,'function lastSale(','function start(')+slice(ui,'function condition(k)','function conditionDetail(');
const modes=['0','1','2','3','4','9'];
const customer={id:'a',doc:'00000000000'},example={client:'a',doc:'00000000000',id:10,date:'2026-12-30',code:'0122',cond:'59',payment:conditions['59'][0],obs:'',support:['2'],lines:[['1',1,'Produto',3,300],['2',1,'Apoio',5,500]],total:800};
function browser(rows=[]){let draft={};return vm.createContext({o:{...example},c:customer,rows,conditions,esc:String,br:d=>d.split('-').reverse().join('/'),dec:(n,d)=>n.toFixed(d).replace('.',','),cleanDoc:s=>String(s||'').replace(/\D/g,''),orders:()=>rows,draft:()=>draft,clientRate:()=>null,console})}
test('C&S TXT: six exact freight codes in header field 14; condition field 11, observation and lines preserved for every independent group and complement',()=>{
 const ctx=browser();vm.runInContext(code,ctx);
 for(const frete of modes)for(const parent of [null,1])for(const cond of ['59','109']){
  Object.assign(ctx.o,{freight:frete,parent,cond,obs:parent?'COMPLEMENTO 1':''});
  const result=vm.runInContext('orderParts(o).map(p=>txt(partOrder(o,p)))',ctx);
  assert.equal(result.length,2);
  for(const [i,out] of result.entries()){const [h,second,line]=out.split('\r\n'),f=h.split('|');assert.equal(f.length,20);assert.equal(f[10],cond);assert.equal(f[11],ctx.o.obs);assert.equal(f[13],frete);assert.deepEqual(f.slice(14),['0,00','0,00','0,00','S','0','']);assert.equal(second,'2|||');assert.match(line,new RegExp('^3\\|'+(i+1)+'\\|'))}
 }
 assert.equal(vm.runInContext('validFreight(0)',ctx),false);assert.equal(vm.runInContext('validFreight("5")',ctx),false);
});
test('last confirmed freight is scoped to same customer AND document; draft and canceled not suggested; parent preferred; switching clears choice',()=>{
 const ctx=browser([{...example,freight:'9',flow:[{status:'cancelado'}]},{...example,client:'other',freight:'3'},{...example,doc:'99999999999',freight:'4'},{...example,freight:'2',flow:[{status:'orcamento'}]},{...example,id:5,freight:'0',flow:[{status:'confirmado'}]},{...example,id:4,freight:'1',flow:[{status:'coletado'}]}]);vm.runInContext(code,ctx);
 assert.equal(vm.runInContext('lastFreight(c)',ctx),'0');assert.equal(vm.runInContext('lastFreight(c,4)',ctx),'1');assert.equal(vm.runInContext('lastFreight({id:"x",doc:c.doc})',ctx),'');
 assert.equal(vm.runInContext('draft().freight="0";prepareSale(c);draft().freight',ctx),'');
 assert.equal(vm.runInContext('sameCondition({cond:"1",payment:conditions["1"][0]})',ctx),false);
 assert.equal(vm.runInContext('sameCondition({cond:"59",payment:conditions["59"][0]})',ctx),true);
 assert.match(vm.runInContext('freightOptions("0")',ctx),/value="0" selected/);
});
test('server validates official conditions, blocks code 1, persists freight without mutating product prices',()=>{
 const ctx=vm.createContext({conditions,check:(ok,m)=>{if(!ok)throw Error(m)},str:()=>true,id:Number.isSafeInteger,example,products:{'1':['Produto',10,3,'Linha'],'2':['Apoio',5,2,'MATERIAL DE APOIO']},rep:{code:'0122',name:'Vendedora'},clients:[{...customer,name:'Teste'}]});
 vm.runInContext(slice(api,'const supportLine=','const uuid='),ctx);
 for(const freight of modes){ctx.example.freight=freight;const order=vm.runInContext('order(example,products,rep,clients,1)',ctx);assert.equal(order.freight,freight);assert.equal(order.total,800);assert.equal(order.cond,'59')}
 for(const freight of [null,'',0,'5','01','__proto__'])assert.throws(()=>vm.runInContext('validCommercial("59",'+JSON.stringify(freight)+')',ctx));
 assert.throws(()=>vm.runInContext('validCommercial("1","0")',ctx));
 assert.throws(()=>vm.runInContext('validCommercial("256","0")',ctx));
 assert.doesNotThrow(()=>vm.runInContext('validCommercial("109","0")',ctx));
 assert.match(api,/if\(op==='commercialUpdate'\)[\s\S]*?directory\(rep,sid,false,o.client\)[\s\S]*?validCommercial\(b.cond,b.freight\)[\s\S]*?commercialHistory.push[\s\S]*?o.freight=b.freight/);
});
test('freight visible in seller dialog, printed summary, and client order; cache version updated',()=>{
 assert.match(ui,/id=payFreight required/);assert.match(ui,/Modalidade do frete<\/td><td>/);assert.match(ui,/freightLabel\(o.freight\)/);
 assert.match(read('central-vendas/pedido.html'),/Frete:.*o.freight/);assert.match(read('central-vendas/central.html'),/central.js\?v=683/);
 assert.match(api,/freight:validFreight\(o.freight\)\?o.freight:null/);
});
