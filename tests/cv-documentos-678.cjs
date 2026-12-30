'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const code=read('central-vendas/central.js'),parts=code.slice(code.indexOf('function orderParts('),code.indexOf('function detail(o,fresh=false)')),pick=code.slice(code.indexOf('function separation('),code.indexOf('function staff()'));
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const order={id:1234,parent:1000,client:'a',doc:'000.000.000-00',name:'Empresa Exemplo',seller:'Vendedora Exemplo',code:'0122',date:'2026-12-30',payment:'Boleto',cond:'82',obs:'COMPLEMENTO 1000 <conferir>',total:2500,support:['2'],lines:[['1',2,'Produto A',10,2000],['2',1,'Apoio A',5,500]],flow:[{status:'confirmado'}]};
function run(){
 let html='',warnings=[];
 const ctx=vm.createContext({pending:{...order},modal:(t,b)=>html=b,esc,br:s=>s.split('-').reverse().join('/'),dec:(n,d)=>n.toFixed(d),money:n=>'R$ '+(n/100).toFixed(2),clients:()=>[{id:'a',doc:'00000000000',address:'Rua Exemplo',city:'Cidade',uf:'GO',cep:'00000-000',number:'10',district:'Bairro',phone:'(62) 00000-0000'},{id:'b',doc:order.doc,address:'OUTRO ENDEREÇO'}],alert:x=>warnings.push(x)});
 vm.runInContext(parts+pick,ctx);return {ctx,get html(){return html},warnings,call:s=>vm.runInContext(s,ctx)};
}
test('orçamento uses clean official logo, correct saved totals, escaped observations and matching client address',()=>{
 const r=run();r.call('printBudget()');const h=r.html;
 assert.match(h,/src="\/assets\/sofisticatto-logo.jpeg"/);assert.doesNotMatch(h,/data:image|header img|OUTRO ENDEREÇO/);
 assert.match(h,/Orçamento comercial/);assert.match(h,/Complemento de 1000/);assert.match(h,/Rua Exemplo/);assert.match(h,/COMPLEMENTO 1000 &lt;conferir&gt;/);
 assert.match(h,/Material de apoio · sem desconto/);assert.match(h,/Total do orçamento<\/td><td>R\$ 25.00/);assert.match(h,/A confirmar · não inclusos/);assert.match(h,/Documento sem valor fiscal/);
});
test('picking and customer checklists are separate; pending release is still blocked; no prices or fictitious lots',()=>{
 const r=run();r.call("separation('produtos')");assert.match(r.html,/Lote __________/);assert.match(r.html,/Peso bruto/);assert.match(r.html,/Separado por/);assert.match(r.html,/Produto A/);assert.doesNotMatch(r.html,/Apoio A|R\$|Unitário/);
 r.call("separation('apoio',true)");assert.match(r.html,/Qtd. recebida/);assert.match(r.html,/Apoio A/);assert.doesNotMatch(r.html,/Produto A|COMPLEMENTO 1000 &lt;|Peso bruto|R\$/);
 r.ctx.pending={...order,flow:[{status:'orcamento'}]};r.call("separation('produtos')");r.call("printCash('produtos')");assert.equal(r.warnings.length,2);
});
test('print stylesheet preserves A4, repeated headers, row groups and clean logo; track prints only requested group',async()=>{
 const css=read('central-vendas/documentos.css'),page=read('central-vendas/pedido.html'),central=read('central-vendas/central.html');
 assert.match(css,/@page\{size:A4 portrait/);assert.match(css,/display:table-header-group/);assert.match(css,/page-break-inside:avoid/);assert.match(css,/border-radius:0!important/);
 assert.match(page,/documentos.css\?v=678/);assert.match(central,/documentos.css\?v=678/);assert.match(central,/central.js\?v=678/);
 let printed=0;const area={innerHTML:'',querySelector:()=>({decode:async()=>{}})},ctx=vm.createContext({state:{root:{...order,status:'confirmado',lines:[{code:'1',qty:2,name:'PROD A',support:false},{code:'2',qty:1,name:'APOIO B',support:true}]},complements:[],seller:'Vendedora',protocol:'TESTE'},esc,$:()=>area,window:{print:()=>printed++}});
 vm.runInContext(page.slice(page.indexOf('async function printList('),page.indexOf("\n$('orders').")),ctx);await vm.runInContext("printList(-1,'apoio')",ctx);assert.equal(printed,1);assert.match(area.innerHTML,/APOIO B/);assert.doesNotMatch(area.innerHTML,/PROD A/);assert.match(area.innerHTML,/Conferência de recebimento/);assert.match(area.innerHTML,/TESTE/);
 ctx.state.root.status='orcamento';await vm.runInContext("printList(-1,'apoio')",ctx);assert.equal(printed,1);
});
test('address is included only in authenticated internal directory; public client lookup retains existing field projection',()=>{
 const api=read('lib/portal/central-vendas.js');assert.match(api,/const printDirectoryRoute=route\+',endereco,numero,complemento,bairro'/);assert.match(api,/auth.db\(printDirectoryRoute\+scope/);assert.match(api,/async function customerById[\s\S]*?auth.db\(route\+/);assert.match(api,/async function customerByDoc[\s\S]*?auth.db\(route\+/);
});
