'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const code=read('central-vendas/central.js'),parts=code.slice(code.indexOf('function orderParts('),code.indexOf('function detail(o,fresh=false)')),pick=code.slice(code.indexOf('function separation('),code.indexOf('function staff()'));
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const order={id:1234,parent:1000,client:'a',doc:'000.000.000-00',name:'Empresa Exemplo',seller:'Vendedora Exemplo',code:'0122',date:'2026-12-30',payment:'Boleto',cond:'82',obs:'COMPLEMENTO 1000 <conferir>',total:2500,support:['2'],lines:[['1',2,'Produto A',10,2000],['2',1,'Apoio A',5,500]],flow:[{status:'confirmado'}]};
function run(){
 let html='',warnings=[];
 const ctx=vm.createContext({pending:{...order},modal:(t,b)=>html=b,esc,br:s=>s.split('-').reverse().join('/'),dec:(n,d)=>n.toFixed(d),money:n=>'R$ '+(n/100).toFixed(2),clients:()=>[{id:'a',doc:'00000000000',address:'Rua Exemplo',city:'Cidade',uf:'GO',cep:'12345678',number:'10',district:'Bairro',phone:'62900000000'},{id:'b',doc:order.doc,address:'OUTRO ENDEREÇO'}],alert:x=>warnings.push(x)});
 vm.runInContext(parts+pick,ctx);return {ctx,get html(){return html},warnings,call:s=>vm.runInContext(s,ctx)};
}
test('orçamento uses clean official logo, correct saved totals, escaped observations and matching client address',()=>{
 const r=run();r.call('printBudget()');const h=r.html;
 assert.match(h,/src="\/assets\/sofisticatto-logo.jpeg"/);assert.doesNotMatch(h,/data:image|header img|OUTRO ENDEREÇO/);
 assert.match(h,/Orçamento comercial/);assert.match(h,/Complemento de 1000/);assert.match(h,/Rua Exemplo/);assert.match(h,/COMPLEMENTO 1000 &lt;conferir&gt;/);
 assert.match(h,/Material de apoio · sem desconto/);assert.match(h,/Total do orçamento<\/td><td>R\$ 25.00/);assert.match(h,/A confirmar · não inclusos/);assert.match(h,/Documento sem valor fiscal/);assert.match(h,/\(62\) 90000-0000/);assert.match(h,/CEP 12345-678/);assert.match(h,/Condição de pagamento: Boleto/);assert.match(h,/Código da vendedora/);assert.doesNotMatch(h,/C&S|C&amp;S|Condição[^<]*82/);
});
test('picking and customer checklists are separate; pending release is still blocked; no prices or fictitious lots',()=>{
 const r=run();r.call("separation('produtos')");assert.doesNotMatch(r.html,/Lote __________|Validade|Qtd. separada|Local de estoque|Peso líquido/);assert.match(r.html,/Peso bruto/);assert.match(r.html,/Separado por/);assert.match(r.html,/Produto A/);assert.match(r.html,/<td>1<\/td><td class="num">2 UN<\/td><td>1<\/td><td class="desc">Produto A<\/td><td class="check">/);assert.doesNotMatch(r.html,/Apoio A|R\$|Unitário/);
 r.call("separation('apoio',true)");assert.match(r.html,/Qtd. recebida/);assert.match(r.html,/Apoio A/);assert.doesNotMatch(r.html,/Produto A|COMPLEMENTO 1000 &lt;|Peso bruto|R\$/);
 r.ctx.pending={...order,flow:[{status:'orcamento'}]};r.call("separation('produtos')");r.call("printCash('produtos')");assert.equal(r.warnings.length,2);
});
test('print stylesheet preserves A4, repeated headers, row groups and clean logo; track prints only requested group',async()=>{
 const css=read('central-vendas/documentos.css'),page=read('central-vendas/pedido.html'),central=read('central-vendas/central.html');
 assert.match(css,/@page\{size:A4 portrait/);assert.match(css,/display:table-header-group/);assert.match(css,/page-break-inside:avoid/);assert.match(css,/border-radius:0!important/);
 assert.match(page,/documentos.css\?v=682/);assert.match(central,/documentos.css\?v=682/);assert.match(central,/central.js\?v=680/);
 let printed=0;const area={innerHTML:'',querySelector:()=>({decode:async()=>{}})},ctx=vm.createContext({state:{root:{...order,status:'confirmado',lines:[{code:'1',qty:2,name:'PROD A',support:false},{code:'2',qty:1,name:'APOIO B',support:true}]},complements:[],seller:'Vendedora',protocol:'TESTE'},esc,$:()=>area,window:{print:()=>printed++}});
 vm.runInContext(page.slice(page.indexOf('async function printList('),page.indexOf("\n$('orders').")),ctx);await vm.runInContext("printList(-1,'apoio')",ctx);assert.equal(printed,1);assert.match(area.innerHTML,/APOIO B/);assert.doesNotMatch(area.innerHTML,/PROD A/);assert.match(area.innerHTML,/Conferência de recebimento/);assert.match(area.innerHTML,/TESTE/);assert.match(area.innerHTML,/<td>1<\/td><td class="num">1 UN<\/td><td>2<\/td><td class="desc">APOIO B<\/td><td class="check">/);
 ctx.state.root.status='orcamento';await vm.runInContext("printList(-1,'apoio')",ctx);assert.equal(printed,1);
});
test('address is included only in authenticated internal directory; public client lookup retains existing field projection',()=>{
 const api=read('lib/portal/central-vendas.js');assert.match(api,/const printDirectoryRoute=route\+',endereco,numero,complemento,bairro'/);assert.match(api,/auth.db\(printDirectoryRoute\+scope/);assert.match(api,/async function customerById[\s\S]*?auth.db\(route\+/);assert.match(api,/async function customerByDoc[\s\S]*?auth.db\(route\+/);
});

test('printed masks preserve complete Brazilian values, leading zeroes, international phones and incomplete values',()=>{
 const r=run(),f=(kind,value)=>r.call('cvDocFormat('+JSON.stringify(kind)+','+JSON.stringify(value)+')');
 assert.equal(f('doc','01234567890'),'012.345.678-90');
 assert.equal(f('doc','01234567000189'),'01.234.567/0001-89');
 assert.equal(f('doc','01.234.567/0001-89'),'01.234.567/0001-89');
 assert.equal(f('cep','01234567'),'01234-567');
 assert.equal(f('cep','01234-567'),'01234-567');
 assert.equal(f('phone','6232507700'),'(62) 3250-7700');
 assert.equal(f('phone','62912345678'),'(62) 91234-5678');
 assert.equal(f('phone','5562912345678'),'+55 (62) 91234-5678');
 assert.equal(f('phone','+55 (62) 91234-5678'),'+55 (62) 91234-5678');
 assert.equal(f('phone','+591 12345678'),'+591 12345678');
 assert.equal(f('doc','1234'),'1234');assert.equal(f('cep','1234'),'1234');assert.equal(f('cep',null),'');
 const h=r.call("printCash('produtos')");assert.doesNotMatch(r.html,/C&S|C&amp;S/);
});

test('continuous picking prints rows once, repeated order header, and one signature block after the last product, including complements',()=>{
 const r=run(),lines=Array.from({length:143},(_,i)=>[String(i+10),i+1,'Produto '+(i+1),1,100*(i+1)]);
 r.ctx.pending={...order,id:1235,parent:1000,support:[],lines};
 r.call("separation('produtos')");const h=r.html;
 assert.match(h,/cvdoc cvdoc-continuous/);assert.match(h,/onclick="cvPrintContinuous\(\)"/);
 assert.equal((h.match(/class="cvdoc-pickline"/g)||[]).length,143);
 assert.equal((h.match(/Conferido por:/g)||[]).length,1);assert.equal((h.match(/Separado por:/g)||[]).length,1);
 assert.equal((h.match(/Data: ___\/___\/_____/g)||[]).length,2);
 const final=h.slice(h.indexOf('<tbody class="cvdoc-final-group">'));
 assert.match(final,/Produto 143[\s\S]*?Conferido por:[\s\S]*?Separado por:[\s\S]*?<\/tbody>/);
 assert.match(h,/<thead><tr class="cvdoc-repeat"><th colspan="5">Pedido 1235 · Complemento de 1000 · Produtos/);
 assert.doesNotMatch(h,/<tfoot|Peso líquido|Lote __________|Validade|Local de estoque/);
 r.call("separation('produtos',true)");assert.doesNotMatch(r.html,/cvdoc-continuous|cvdoc-final-group/);assert.match(r.html,/Qtd. recebida/);
 const css=read('central-vendas/documentos.css');assert.match(css,/@page cvcontinuous\{size:auto/);assert.match(css,/body.cv-print-continuous>:not\(#cv-continuous-print\)\{display:none!important\}/);assert.match(css,/cvdoc-final-group,.cvdoc .cvdoc-lastrow\{break-inside:avoid/);
});
test('continuous print uses independent body flow and restores preview on afterprint',async()=>{
 const r=run();let listener,printed=0,removed=0,cloned=0,active=false;
 const root={append(){},remove(){removed++},querySelector:()=>({decode:async()=>{}})};
 r.ctx.document={querySelector:()=>({cloneNode:()=>{cloned++;return {}}}),createElement:()=>root,body:{append(){},classList:{contains:()=>active,add(){active=true},remove(){active=false}}}};
 r.ctx.window={addEventListener:(name,f)=>{assert.equal(name,'afterprint');listener=f},removeEventListener(){},print(){printed++}};
 await r.call('cvPrintContinuous()');assert.equal(printed,1);assert.equal(cloned,1);assert.equal(active,true);assert.equal(root.id,'cv-continuous-print');
 await r.call('cvPrintContinuous()');assert.equal(printed,1);listener();assert.equal(removed,1);assert.equal(active,false);
});

test('FX-890 continuous print uses black high contrast bold type without changing A4 documents',()=>{
 const css=read('central-vendas/documentos.css');
 const rules=css.slice(css.indexOf('@page cvcontinuous'));
 assert.match(rules,/font:700 11pt\/1.25 "Courier New",Courier,monospace/);
 assert.match(rules,/\.cvdoc-continuous \*\{color:#000!important;font-family:inherit!important;font-weight:700!important\}/);
 assert.match(rules,/print-color-adjust:exact/);
 assert.doesNotMatch(rules,/print-color-adjust:economy|#(?:444|555|aaa)\b/);
 assert.match(rules,/filter:grayscale\(1\) contrast\(5\)/);
 assert.match(rules,/\.cvdoc-continuous \.cvdoc-table th\{background:#fff;border-color:#000/);
 assert.match(rules,/\.cvdoc-continuous \.cvdoc-table,\.cvdoc-continuous \.cvdoc-sub\{font-size:11pt\}/);
 assert.match(css,/@page\{size:A4 portrait/);
});
