'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function montar(src,{respostas=[],aceita=true}={}){
 const chamadas=[],elementos=[],avisos=[],confirmacoes=[],status=[];
 const document={createElement(tag){const el={tag,style:{},children:[],append(...c){this.children.push(...c)},appendChild(c){this.children.push(c)},remove(){this.removido=true},click(){this.onclick?.()},contentWindow:{focus(){},print(){}}};elementos.push(el);return el},body:{appendChild(){}},addEventListener(){},removeEventListener(){}};
 const win={};
 class QS{constructor(data){this.data={...data}}set(k,v){this.data[k]=v}toString(){return Object.entries(this.data).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&")}}
 const bytes=Uint8Array.from([37,80,68,70,45,49,46,55]);
 const fetch=async(url,opts)=>{chamadas.push({url,opts});const tipo=respostas.shift()||"ok";const div=tipo==="divergente"||tipo==="diagnosticavel"||tipo==="terrestre";return {ok:!div,status:div?409:200,headers:{get(k){return k.toLowerCase()==="x-correios-formato"&&tipo==="oficialTerrestre"?"100x150":k.toLowerCase()==="content-type"?(div?"application/json":"application/pdf"):k.toLowerCase()==="x-correios-aereo-status"?(tipo==="pendente"?"SEM_095_INFORMADO":tipo==="copia"?"DIVERGENTE_DIAGNOSTICO":tipo==="oficialTerrestre"?"RESTRICAO_TERRESTRE_OFICIAL":null):null}},arrayBuffer:async()=>bytes,blob:async()=>({type:"application/pdf"}),json:async()=>({erro:"Divergência oficial 095",codigo:"CORREIOS_AEREO_V577",diagnosticoDisponivel:tipo==="diagnosticavel",terrestreDisponivelV584:tipo==="terrestre"}),text:async()=>"Divergência oficial 095"}};
 const env={window:win,document,URLSearchParams:QS,fetch,URL:{createObjectURL(){return "blob:pdf"},revokeObjectURL(){}},TextDecoder:class{decode(a){return String.fromCharCode(...a)}},Blob:class{constructor(bytes,op){this.type=op.type}},confirm(msg){confirmacoes.push(msg);return aceita},alert(msg){avisos.push(msg)},console:{error(){},warn(){}},setTimeout(){},confirmarColetaAntesDocumentoCorreios:async()=>true,parametrosCorreiosOficiais:()=>({}),valorCampoCorreios:()=>"PR3uIHsTIxScuckoCQC6PvKg",statusCorreiosOficial:(msg)=>status.push(msg)};
 new Function(...Object.keys(env),src)(...Object.values(env));
 return {win,chamadas,elementos,avisos,confirmacoes,status};
}

function politicaV584(h,assert){
 const x={estado:'DIVERGENTE',codigo095Enviado:false,codigo095Gravado:true,registroLocalizado:true,registroAtivoV584:true,identidadeDuplaV584:true};
 assert(h.podeRotuloTerrestreV584([x]));
 for(const v of [{codigo095Enviado:true},{codigo095Gravado:false},{codigo095Gravado:null},{registroLocalizado:false},{registroAtivoV584:false},{identidadeDuplaV584:false},{estado:'PARCIAL'},{estado:'PENDENTE'},{estado:'CONFIRMADA'}])assert(!h.podeRotuloTerrestreV584([{...x,...v}]));
 assert(!h.podeRotuloTerrestreV584([]));assert(!h.podeRotuloTerrestreV584([x,x]));return 12;
}
async function interfaceV584(src,assert){
 const x=montar(src,{respostas:["terrestre","oficialTerrestre"]});
 await x.win.abrirDocumentoCorreiosOficial("rotulo");
 assert(x.chamadas.length===2&&x.chamadas[1].url.includes("aceitarRestricaoTerrestre=1")&&x.chamadas[1].url.includes("modo=rotulo-l42"));
 assert(x.confirmacoes.length===1&&x.confirmacoes[0].includes("terrestre"));
 const bar=x.elementos.find(e=>e.tag==="header");
 assert(bar.children.some(e=>e.textContent==="Imprimir")&&bar.children.some(e=>e.textContent==="Baixar arquivo"));
 assert(bar.children.some(e=>e.tag==="small"&&e.hidden===false&&e.textContent.includes("RESTRIÇÃO AÉREA OFICIAL")));
 assert(bar.children.some(e=>e.textContent==="Imprimir 100×150 (nítido)"));
 assert(x.elementos.some(e=>e.tag==="iframe"&&e.src==="blob:pdf"));
 const y=montar(src,{respostas:["terrestre"],aceita:false});
 await y.win.abrirDocumentoCorreiosOficial("rotulo");assert(y.chamadas.length===1&&!y.elementos.some(e=>e.tag==="iframe"));
 const z=montar(src,{respostas:["terrestre","ok"]});
 await z.win.abrirDocumentoCorreiosOficial("rotulo");assert(!z.elementos.some(e=>e.tag==="iframe")&&z.avisos.length===1);
 const q=montar(src,{respostas:["oficialTerrestre"]});
 assert(await q.win.abrirRotuloTerrestreV584("PR1",{codigo:"CORREIOS_AEREO_V577",terrestreDisponivelV584:true}));assert(q.chamadas[0].url.includes("aceitarRestricaoTerrestre=1"));
 return 10;
}
test('V584: somente restrição mais conservadora, atual, ativa e identificada',()=>assert.equal(politicaV584(require('../lib/integracoes/correios-aereo-v577'),assert.ok),12));
test('V584: aviso, PDF oficial, impressão e cancelamento nos dois caminhos',async()=>assert.equal(await interfaceV584(fs.readFileSync('correios-preview-interno.js','utf8'),assert.ok),10));
test('V584: ramo de confirmação não recorta nem altera PDF oficial',()=>{const s=fs.readFileSync('lib/integracoes/documentos-correios.js','utf8');const i=s.indexOf("if(terrestreDisponivelV584&&p.aceitarRestricaoTerrestre");const z=s.indexOf("if(impedimentos.length)",i);const ramo=s.slice(i,z);assert.ok(i>=0&&z>i);assert.match(ramo,/send\(original.buffer\)/);assert.match(ramo,/ajustarRotuloTerrestre\(original.buffer\)/);assert.ok(!ramo.includes('converterRotuloL42'));assert.match(fs.readFileSync('coletas.js','utf8'),/await window.abrirRotuloTerrestreV584\(id,j\)/)});
