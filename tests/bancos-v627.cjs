'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const v=require('../lib/portal/conferencia-v627'),plano=require('../lib/portal/plano-bancario-v625');
const ler=p=>fs.readFileSync(__dirname+'/../'+p,'utf8');
const js=ler('financeiro.js'),br=ler('api/banco-bradesco.js'),bb=ler('api/banco-bb.js');
function trecho(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)}
const front=trecho(js,'function alertaEncargosV627','async function emitirCobrancaBancaria');
const f={};vm.runInNewContext(front,f);
const parse=trecho(br,'function nossoNumeroConsultaBradesco','function compararDocumentoSacadoBradescoV487');
const id='12345678-1234-1234-1234-123456789abc';
const reg={id,nosso_numero:'12345678901',status:'vencido',valor:1200,vencimento:'2024-06-18',bradesco_descontado:true,bradesco_status_detalhe:'TRANSFERIDO PARA DES',bradesco_valor_pago:0,j627:'0',m627:'0',c627:'0',cm627:'0',dj627:'0',dm627:'0'};
const titulo={codStatus:65,status:'TRANSFERIDO PARA DES',dataVencto:'18/06/2024',vlrPagto:0,dtPagto:0,valPerm:200,valMulta:200,codComisPerm:1,codValMul:2,diasJuros:1,diasMulta:1,qtdeCasMul:2,qtdeCas:2};
test('datas numéricas, barras, bissextos e sentinelas',()=>{
 for(const [a,b] of [[6102026,'2026-10-06'],[2102026,'2026-10-02'],[9102026,'2026-10-09'],[1102026,'2026-10-01'],[20261202,'2026-12-02'],['29/02/2024','2024-02-29'],[23112026,'2026-11-23'],[0,null],[31022026,null],['00000000',null],[29022023,null]])assert.equal(v.dataBradesco(a),b);
});
test('consulta usa sequência numérica e preserva zeros no Nosso Número',()=>{
 const ctx={conferenciaV627:v};vm.runInNewContext(parse,ctx);
 const q=ctx.montarConsultaTituloBradesco({cnpj:'12345678000199',agencia:'1234',conta:'1234567',carteira:'09'},{nosso_numero:'00001234567'});
 assert.equal(q.sequencia,0);assert.equal(q.nossoNumero,'00001234567');
 const t={...titulo,dtPagto:6102024};
 assert.equal(ctx.interpretarConsultaBradesco({titulo:t},reg).pago,false);
 const pago=ctx.interpretarConsultaBradesco({titulo:{...t,codStatus:13,status:'PAGO',vlrPagto:1200}},reg);
 assert.equal(pago.statusNovo,'pago');assert.equal(pago.dataPagamento,'2024-10-06');
});
test('plano inteligente recupera data sem ocultar parcial ou impedir consulta completa',async()=>{
 const agora=Date.parse('2026-12-17T16:00:00Z');
 const r={...reg,status:'pago',pagamento_original:6102026,bradesco_ultima_consulta:'2026-11-29',bradesco_valor_pago:1200,bradesco_status_detalhe:'PAGO'};
 const rest=async()=>[r,{...r,id:'outro',bradesco_valor_pago:1}];
 assert.deepEqual((await plano.planejar('bradesco',{},rest,agora)).ids,['outro']);
 assert.equal((await plano.planejar('bradesco',{forcar:true},rest,agora)).ids.length,2);
 assert.equal(f.pagamentoSalvoV627({...r,banco:'bradesco',banco_resposta:{titulo:{dtPagto:6102026}}}),'2026-10-06');
});
test('interface e servidor bloqueiam taxa inválida sem substituir condições personalizadas',()=>{
 for(const banco of ['bb','bradesco']){
  for(const n of [0,'',null,-1,'erro','0.0000']){
   for(const p of [{juros_percentual:n,multa_percentual:2},{juros_percentual:5,multa_percentual:n}]){
    assert(f.alertaEncargosV627(p,banco));assert.throws(()=>v.validarEmissao(p,banco));
   }
  }
  const p={juros_percentual:'4,50',multa_percentual:'1.5000'};
  assert.equal(f.alertaEncargosV627(p,banco),'');v.validarEmissao(p,banco);
 }
 assert.throws(()=>v.validarEmissao({jurosPercentual:0},'bb'));
 assert.throws(()=>v.validarEmissao({juros_percentual:5.123},'bradesco'));
 assert.match(bb,/async function emitirBoletoPiloto[^]*?conferenciaV627.validarEmissao[^]*?const preparoInicial/);
 assert.match(br,/function montarPayloadRegistroReal\(body,banco\)\{\s*conferenciaV627.validarEmissao/);
});
test('lote com segunda parcela inválida para antes de qualquer envio ou gravação',async()=>{
 let aviso;
 const ctx={alert:t=>aviso=t,usuarioEhBancoV562:()=>false,negarOperacaoCobrancaV293:()=>false,ordemCobrancaMassa:x=>x,codigoBancoCobranca:x=>x,gruposSelecionadosCobrancaMassa:()=>[{rel:{banco:'bb'},parcelas:[{juros_percentual:5,multa_percentual:2},{juros_percentual:0,multa_percentual:2}]}]};
 const i=js.indexOf('async function emitirBoletosEmMassa()');
 vm.runInNewContext(front+js.slice(i,js.indexOf('\n}',i)+2),ctx);
 await ctx.emitirBoletosEmMassa();assert.match(aviso,/lote não foi iniciado/);
});
test('confirmação BB depende do retorno, sem converter ausente em zero',()=>{
 assert.equal(v.evidenciaBB({}),null);
 assert.deepEqual(v.evidenciaBB({percentualMulta:0}),{juros:null,multa:0});
 assert.deepEqual(v.evidenciaBB({jurosMora:{porcentagem:5},multa:{porcentagem:2}}),{juros:5,multa:2});
});
test('distingue juros diários, código ambíguo, ausência e valores zerados',()=>{
 const verificar=t=>f.resumoEncargosV627({...reg,banco:'bradesco',juros_percentual:5,multa_percentual:2,banco_resposta:{titulo:t}})[0];
 assert.equal(verificar(titulo),4);assert.equal(verificar({...titulo,codComisPerm:2}),2);
 assert.equal(verificar({...titulo,valPerm:0}),1);assert.equal(verificar({}),3);
});
test('sync Bradesco preserva rejeições e grava alteração isolada de encargos uma única vez',async()=>{
 const escritas=[];let resposta;
 const ctx={conferenciaV627:v,obter:async()=>({}),idRegistro:()=>'',descriptografar:()=>({}),validarParMtls:()=>{},solicitarTokenMtls:async()=>({}),endpointToken:()=>'',consultarTituloBradescoComRetentativaV473:async()=>resposta,detalheRespostaBradesco:d=>d.codigo,
 supabaseRest:async(_,o)=>{if(o.method){assert.equal(o.method,'PATCH');escritas.push(o.body);return [{id}]}return [{...reg}]}};
 vm.runInNewContext(parse+trecho(br,'function idsSincronizacaoV472','function criarPfxTemporario'),ctx);
 const sync=()=>ctx.sincronizarStatusBoletosBradesco('teste',{modo:'lote',ids:[id]});
 for(const codigo of ['CBTT0929','CBTT0552']){
  resposta={http_status:400,data:{codigo}};assert.equal((await sync()).erros[0].erro,codigo);
 }
 assert.equal(escritas.length,0);
 resposta={http_status:200,data:{titulo}};const r=await sync();assert.equal(r.atualizados,1,JSON.stringify(r));assert.equal(escritas[0].status,'vencido');
 Object.assign(reg,{j627:'200',m627:'200',c627:'1',cm627:'2',dj627:'1',dm627:'1'});
 assert.equal((await sync()).sem_alteracao,1);assert.equal(escritas.length,1);
});
