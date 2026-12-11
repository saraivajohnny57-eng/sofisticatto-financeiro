'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function montar(src,{respostas=[],aceita=true}={}){
 const chamadas=[],elementos=[],avisos=[],confirmacoes=[],status=[];
 const document={createElement(tag){const el={tag,style:{},children:[],append(...c){this.children.push(...c)},appendChild(c){this.children.push(c)},remove(){this.removido=true},click(){this.onclick?.()},contentWindow:{focus(){},print(){}}};elementos.push(el);return el},body:{appendChild(){}},addEventListener(){},removeEventListener(){}};
 const win={};
 class QS{constructor(data){this.data={...data}}set(k,v){this.data[k]=v}toString(){return Object.entries(this.data).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&")}}
 const bytes=Uint8Array.from([37,80,68,70,45,49,46,55]);
 const fetch=async(url,opts)=>{chamadas.push({url,opts});const tipo=respostas.shift()||"ok";return {ok:tipo!=="divergente",status:tipo==="divergente"?409:200,headers:{get(k){return k.toLowerCase()==="content-type"?"application/pdf":k.toLowerCase()==="x-correios-aereo-status"&&tipo==="pendente"?"SEM_095_INFORMADO":null}},arrayBuffer:async()=>bytes,blob:async()=>({type:"application/pdf"}),json:async()=>({erro:"Divergência oficial 095"}),text:async()=>"Divergência oficial 095"}};
 const env={window:win,document,URLSearchParams:QS,fetch,URL:{createObjectURL(){return "blob:pdf"},revokeObjectURL(){}},TextDecoder:class{decode(a){return String.fromCharCode(...a)}},Blob:class{constructor(bytes,op){this.type=op.type}},confirm(msg){confirmacoes.push(msg);return aceita},alert(msg){avisos.push(msg)},console:{error(){},warn(){}},setTimeout(){},confirmarColetaAntesDocumentoCorreios:async()=>true,parametrosCorreiosOficiais:()=>({}),valorCampoCorreios:()=>"PR3uIHsTIxScuckoCQC6PvKg",statusCorreiosOficial:(msg)=>status.push(msg)};
 new Function(...Object.keys(env),src)(...Object.values(env));
 return {win,chamadas,elementos,avisos,confirmacoes,status};
}
async function executarTestes(src,assert){
 const casos=[
 ["rótulo normal e botão 100x150 usam mesmo parâmetro de conferência",async()=>{const x=montar(src);await x.win.abrirDocumentoCorreiosOficial("rotulo");assert(x.chamadas.length===1&&x.chamadas[0].url.includes("conferirPdf=1")&&x.chamadas[0].opts.cache==="no-store");const btn=x.elementos.find(e=>e.textContent==="Imprimir 100×150 (nítido)");assert(!!btn);await btn.onclick();assert(x.chamadas.length===2&&x.chamadas[1].url.includes("modo=rotulo-l42")&&x.chamadas[1].url.includes("conferirPdf=1"));assert(x.elementos.some(e=>e.tag==="iframe"&&e.src==="blob:pdf"));}],
 ["campo omitido abre prévia com aviso após confirmação",async()=>{const x=montar(src,{respostas:["pendente","pendente"]});await x.win.abrirDocumentoCorreiosOficial("rotulo-l42");assert(x.confirmacoes.length===1&&x.elementos.some(e=>e.tag==="iframe"));assert(x.elementos.some(e=>e.tag==="small"&&e.hidden===false&&e.textContent.includes("não comprova")));await x.elementos.find(e=>e.textContent==="Imprimir 100×150 (nítido)").onclick();assert(x.chamadas.length===2&&x.confirmacoes.length===1);}],
 ["cancelamento não abre PDF",async()=>{const x=montar(src,{respostas:["pendente"],aceita:false});await x.win.abrirDocumentoCorreiosOficial("rotulo");assert(x.confirmacoes.length===1&&!x.elementos.some(e=>e.tag==="iframe"));}],
 ["divergência oficial continua bloqueada",async()=>{const x=montar(src,{respostas:["divergente"]});await x.win.abrirDocumentoCorreiosOficial("rotulo");assert(x.chamadas.length===1&&x.avisos.some(e=>e.includes("Divergência"))&&!x.elementos.some(e=>e.tag==="iframe"));}],
 ["divergência ao redimensionar mantém PDF anterior",async()=>{const x=montar(src,{respostas:["ok","divergente"]});await x.win.abrirDocumentoCorreiosOficial("rotulo");await x.elementos.find(e=>e.textContent==="Imprimir 100×150 (nítido)").onclick();assert(x.chamadas.length===2&&x.avisos.some(e=>e.includes("Divergência")));}],
 ["DACE não recebe parâmetro aéreo",async()=>{const x=montar(src);await x.win.abrirDocumentoCorreiosOficial("dace");assert(x.chamadas.length===1&&!x.chamadas[0].url.includes("conferirPdf")&&x.elementos.some(e=>e.tag==="iframe"));}]
 ];
 const resultados=[];for(const [nome,fn] of casos){await fn();resultados.push(nome)}return resultados;
}
test('V579 — funções efetivamente carregadas pelo visualizador',async()=>{const src=fs.readFileSync('correios-preview-interno.js','utf8');const results=await executarTestes(src,assert.ok);assert.equal(results.length,6);assert.match(fs.readFileSync('index.html','utf8'),/correios-preview-interno\.js\?v=584-rotulo-terrestre/)});
