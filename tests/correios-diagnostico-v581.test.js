'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {podeDiagnosticar,copiaDiagnostico}=require('../lib/integracoes/correios-diagnostico-v581');
function montar(src,{respostas=[],aceita=true}={}){
 const chamadas=[],elementos=[],avisos=[],confirmacoes=[],status=[];
 const document={createElement(tag){const el={tag,style:{},children:[],append(...c){this.children.push(...c)},appendChild(c){this.children.push(c)},remove(){this.removido=true},click(){this.onclick?.()},contentWindow:{focus(){},print(){}}};elementos.push(el);return el},body:{appendChild(){}},addEventListener(){},removeEventListener(){}};
 const win={};
 class QS{constructor(data){this.data={...data}}set(k,v){this.data[k]=v}toString(){return Object.entries(this.data).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&")}}
 const bytes=Uint8Array.from([37,80,68,70,45,49,46,55]);
 const fetch=async(url,opts)=>{chamadas.push({url,opts});const tipo=respostas.shift()||"ok";const div=tipo==="divergente"||tipo==="diagnosticavel";return {ok:!div,status:div?409:200,headers:{get(k){return k.toLowerCase()==="content-type"?(div?"application/json":"application/pdf"):k.toLowerCase()==="x-correios-aereo-status"?(tipo==="pendente"?"SEM_095_INFORMADO":tipo==="copia"?"DIVERGENTE_DIAGNOSTICO":null):null}},arrayBuffer:async()=>bytes,blob:async()=>({type:"application/pdf"}),json:async()=>({erro:"Divergência oficial 095",codigo:"CORREIOS_AEREO_V577",diagnosticoDisponivel:tipo==="diagnosticavel"}),text:async()=>"Divergência oficial 095"}};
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

async function testarDiagnostico(src,assert){
 const x=montar(src,{respostas:["diagnosticavel","copia"]});
 await x.win.abrirDocumentoCorreiosOficial("rotulo");
 assert(x.chamadas.length===2&&x.chamadas[1].url.includes("modo=rotulo-diagnostico"));
 assert(x.confirmacoes.length===1&&x.elementos.some(e=>e.tag==="iframe"&&e.src.includes("#toolbar=0")));
 const barra=x.elementos.find(e=>e.tag==="header");
 assert(barra&&barra.children.some(e=>String(e.textContent).includes("NÃO POSTAR")));
 assert(!barra.children.some(e=>["Imprimir","Baixar arquivo","Imprimir 100×150 (nítido)"].includes(e.textContent)));
 const y=montar(src,{respostas:["diagnosticavel"],aceita:false});await y.win.abrirDocumentoCorreiosOficial("rotulo");assert(y.chamadas.length===1&&!y.elementos.some(e=>e.tag==="iframe"));
 const z=montar(src,{respostas:["diagnosticavel","ok"]});await z.win.abrirDocumentoCorreiosOficial("rotulo");assert(z.chamadas.length===2&&!z.elementos.some(e=>e.tag==="iframe")&&z.avisos.length===1);
 const q=montar(src,{respostas:["ok","diagnosticavel","copia"]});await q.win.abrirDocumentoCorreiosOficial("rotulo");await q.elementos.find(e=>e.textContent==="Imprimir 100×150 (nítido)").onclick();assert(q.chamadas.length===3&&q.elementos.some(e=>e.tag==="iframe"&&e.src.includes("#toolbar=0"))&&q.elementos.some(e=>e.removido));
 return 7;
}
test('somente um objeto localizado com divergência admite diagnóstico',()=>{assert.equal(podeDiagnosticar([{estado:'DIVERGENTE',registroLocalizado:true}]),true);for(const arr of [[],[{estado:'DIVERGENTE',registroLocalizado:false}],[{estado:'CONFIRMADA',registroLocalizado:true}],[{estado:'PARCIAL',registroLocalizado:true}],[{estado:'DIVERGENTE',registroLocalizado:true},{estado:'DIVERGENTE',registroLocalizado:true}]])assert.equal(podeDiagnosticar(arr),false)});
test('cópia A4 de diagnóstico sem alterar os bytes do original',async()=>{const {PDFDocument}=require('pdf-lib');const o=await PDFDocument.create();o.addPage([283.46,425.20]).drawText('ROTULO OFICIAL');const buf=Buffer.from(await o.save());const antes=Buffer.from(buf);const copy=await copiaDiagnostico(buf);assert.deepEqual(buf,antes);assert.notDeepEqual(copy,buf);const pdf=await PDFDocument.load(copy);assert.equal(pdf.getPageCount(),1);assert.equal(pdf.getTitle(),'Correios - cópia de diagnóstico - NÃO POSTAR');assert.ok(pdf.getPage(0).getWidth()>590)});
test('visualizador diagnóstico e regressão de fluxo anterior',async()=>{const src=fs.readFileSync('correios-preview-interno.js','utf8');assert.equal(await testarDiagnostico(src,assert.ok),7);assert.equal((await executarTestes(src,assert.ok)).length,6)});
test('ramo de diagnóstico separado e bloqueio normal preservado',()=>{const s=fs.readFileSync('lib/integracoes/documentos-correios.js','utf8');assert.match(s,/if\(!diagnosticoDisponivel\)return res.status\(409\)/);assert.match(s,/diagnosticoV581.copiaDiagnostico\(original.buffer\)/);assert.match(s,/if\(impedimentos.length\)return res.status\(409\)/)});
