'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const s=fs.readFileSync(path.join(__dirname,'../etiquetas-lote-v569.js'),'utf8');
const v=fs.readFileSync(path.join(__dirname,'../etiquetas-visualizador-pdf.js'),'utf8');
const h=deps=>new Function('deps',`
let busy=false;
const MAX_PAGINAS=500,rows=new Map(deps.items.map((r,i)=>[i,r])),window=deps.window;
const ordem=x=>x,atualizar=()=>deps.updates.push(busy),aviso=t=>deps.messages.push(t),avisoImpressaoV610=t=>deps.errors.push(t);
const planoV569=items=>({notas:items.filter(r=>r.selected).length,total:items.filter(r=>r.selected).reduce((a,r)=>a+r.data.quantidade_volumes,0),pendentes:items.filter(r=>r.selected&&r.errors.length).length});
const pendenciasLinhaV572=r=>r.errors,dadosEtiquetaFormulario=deps.model,formatarCepEtiqueta=x=>x,dadosLoteV571=(r,m)=>({...m,...r.data});
`+s.slice(s.indexOf('function conferirImpressaoV610('),s.indexOf('function atualizar()',s.indexOf('function conferirImpressaoV610(')))+s.slice(s.indexOf('async function gerar(){'),s.indexOf('function init(){'))+';return gerar')(deps);
function deps(){const d={items:[{selected:true,data:{numero_nf:'1',quantidade_volumes:15},errors:[]},{selected:true,data:{numero_nf:'2',quantidade_volumes:2},errors:[]},{selected:false,data:{numero_nf:'3',quantidade_volumes:5},errors:[]}],updates:[],messages:[],errors:[],calls:[],model:()=>({modelo:true})};d.window={visualizarLoteEtiquetasV569:async x=>d.calls.push(x)};return d}
test('lote de 17 volumes abre visualizador diretamente, sem confirm',async()=>{const d=deps();await h(d)();assert.equal(d.calls.length,1);assert.equal(d.calls[0].reduce((a,r)=>a+r.quantidade_volumes,0),17);assert.equal(d.errors.length,0);assert.deepEqual(d.updates,[true,false])});
test('pendência mostra NF e campo e não imprime',async()=>{const d=deps();d.items[1].errors=['CEP'];await h(d)();assert.match(d.errors[0],/NF 2: CEP/);assert.equal(d.calls.length,0);assert.deepEqual(d.updates,[true,false])});
test('falha na preparação do modelo deixa botão disponível',async()=>{const d=deps();d.model=()=>{throw Error('modelo inválido')};await h(d)();assert.match(d.errors[0],/modelo inválido/);assert.deepEqual(d.updates,[true,false])});
test('visualizador ausente ou rejeitado apresenta erro',async()=>{const d=deps();d.window={};await h(d)();assert.match(d.errors[0],/Visualizador/);d.window.visualizarLoteEtiquetasV569=async()=>{throw Error('PDF falhou')};await h(d)();assert.match(d.errors[1],/PDF falhou/);assert.equal(d.updates.at(-1),false)});
test('visualizador monta balão antes de gerar PDF e tem limite de carregamento',()=>{assert.ok(v.indexOf('document.body.appendChild(modal)')<v.indexOf('const result=await pdfEtiquetas'));assert.match(v,/Promise\.race/);assert.match(v,/if\(lote\)throw err/);assert.match(v,/if\(busy\)\{if\(lote\)throw Error/)});
