const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=p=>fs.readFileSync(p,'utf8');
const get=(file,n,utils={})=>vm.runInNewContext(src('lib/integracoes/'+file+'.js')+'\n;'+n,{require:()=>utils,module:{},console,process:{env:{}}});
const ss=require('../lib/integracoes/_ssw-validacao').statusSSW;
const ui=src('coletas.js');
const cliente=vm.runInNewContext(ui.slice(ui.indexOf('function normalizarStatusOcorrenciaSSWCliente'),ui.indexOf('async function consultarRastreioSSWDiretoRegistro'))+';normalizarStatusOcorrenciaSSWCliente');
for(const fn of [ss,cliente]){
 for(const [titulo,esperado] of [['SAIDA PARA ENTREGA (85)','saiu_entrega'],['MERCADORIA ENTREGUE (01)','entregue'],['MERCADORIA NÃO ENTREGUE','ocorrencia'],['DOCUMENTO DE TRANSPORTE EMITIDO (71)','aguardando_coleta'],['CHEGADA EM UNIDADE','na_filial'],['SAÍDA DE UNIDADE','em_transito']])assert.equal(fn(titulo,titulo.startsWith('MERC')?'':'Previsão de entrega: 17/12/26'),esperado,titulo);
}
const correios=get('consultar-rastreio-correios','normalizar');
const post=(...eventos)=>correios({objetos:[{eventos}]}).status;
const fim={codigo:'BDE',tipo:'01',descricao:'Objeto entregue ao destinatário',dtHrCriado:'2026-12-10'};
const falha={codigo:'BDE',tipo:'20',descricao:'Objeto não entregue - carteiro não atendido',dtHrCriado:'2026-12-09'};
assert.equal(post(falha),'ocorrencia');
assert.equal(post(falha,fim),'entregue');
assert.equal(post(fim,{codigo:'EST',descricao:'Favor desconsiderar a informação anterior',dtHrCriado:'2026-12-11'}),'ocorrencia');
assert.equal(post({...falha,codigo:'FC',tipo:'04'}),'ocorrencia');
assert.equal(post({descricao:'Etiqueta cancelada pelo emissor'}),'cancelado');
const rod=get('_rodonaves-tracking','mapearStatusRastreio');
assert.equal(rod('Entrega finalizada(Recebedor: teste)'),'entregue');
assert.equal(rod('Em trânsito para a unidade de destino'),'em_transito');
const bp=get('consultar-rastreio-braspress','statusInterno');
assert.equal(bp('EM ROTA DE ENTREGA'),'saiu_entrega');
assert.equal(bp('MERCADORIA NÃO ENTREGUE'),'ocorrencia');
(async()=>{
 for(const status of ['entregue','recebido','cancelado','na_filial','saiu_entrega','ocorrencia','aguardando_coleta']){
 const writes=[];
 const fn=get('atualizar-status','garantirRastreiosDasColetasRodonaves',{supabaseRest:async(table,opt)=>{
 if(table==='coleta_agendamentos')return [{id:1,numero_nf:'123',status:'coletado',transportadora_id:1}];
 if(!opt.method)return [{id:2,status}];
 writes.push(opt);return [];
 }});
 await fn({transportadoraIds:[1]});
 assert.equal(writes.length,status==='aguardando_coleta'?1:0);
 if(writes.length){assert.match(writes[0].query,/status=eq.aguardando_coleta/);assert.equal(writes[0].body.status,'em_transito')}
 }
 console.log('Rastreios V623 OK');
})().catch(e=>{console.error(e);process.exitCode=1});
const pre=get('atualizar-rastreios-geral','statusPrepost');
assert.equal(pre({statusAtual:3,descStatusAtual:'Postado'}),'POSTADO');
const preferir=vm.runInNewContext(ui.slice(ui.indexOf('function preferirRastroCorreiosV624'),ui.indexOf('async function carregarRastreamentosEntregues(){'))+';preferirRastroCorreiosV624',{rastreioEhCorreios:()=>true});
const registros=[{protocolo_rastreio:'AB123456789BR'},{protocolo_rastreio:'AB123456789BR',metodo_consulta:'Correios API Rastro'},{protocolo_rastreio:'SSW'},{protocolo_rastreio:'SSW'}];
assert.equal(preferir(registros).length,3);
assert.equal(preferir(registros)[0],registros[1]);
const ciclo=get('atualizar-rastreios-geral','selecionarRastreiosParaCicloV475');
assert.equal(ciclo(registros.map(x=>({...x,frete_transportadoras:{nome:'COREIOS PAC'}})),[]).length,3);
