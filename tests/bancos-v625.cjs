const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {planejar,preservar}=require('../lib/portal/plano-bancario-v625');
const agora=Date.parse('2026-12-17T14:00:00Z');
for(const b of ['bb','bradesco']){
 const data=b==='bb'?'bb_data_credito':'bradesco_data_pagamento';
 const pago={id:'p',status:'pago',valor:100,nosso_numero:'123',[b+'_valor_pago']:100,[b+'_ultima_consulta']:'2026-11-01T12:00:00Z',[data]:'2026-10-02',bb_codigo_estado:6,[b+'_status_detalhe']:b==='bb'?'Liquidado • Descontado':'PAGO'};
 const cancelado={...pago,id:'c',status:'cancelado',bb_codigo_estado:7,[b+'_status_detalhe']:b==='bb'?'Baixado':'CONFORME SEU PEDIDO'};
 test(b+' critérios conservadores',()=>{
  assert.equal(preservar(b,pago,agora),'pagos');
  assert.equal(preservar(b,{...pago,[data]:null},agora),'pagos');
  for(const diff of [{[data]:'2026-11-17'},{[data]:'0001-01-01'},{[b+'_valor_pago']:90},{[b+'_ultima_consulta']:null},{[b+'_status_detalhe']:'PARCIAL'},{status:'aberto'},{status:'vencido'}])assert.equal(preservar(b,{...pago,...diff},agora),'');
 });
 test(b+' prioridade, exclusões e consulta completa',async()=>{
  const rest=async()=>[pago,cancelado,{...pago,id:'a',status:'aberto',[b+'_descontado']:true,vencimento:'2027-01-01'},{...pago,id:'v',status:'vencido'},{id:'?'}];
  const plano=await planejar(b,{},rest,agora);
  assert.deepEqual(plano.ids,['v','a']);
  assert.equal(plano.sem_identificador,1);
  assert.deepEqual(plano.preservados,{pagos:1,cancelados:1});
  assert.deepEqual((await planejar(b,{forcar:true},rest,agora)).ids,['v','a','p','c']);
 });
}
const js=fs.readFileSync(__dirname+'/../financeiro.js','utf8');
const extrair=nome=>{const i=js.indexOf('function '+nome+'(');assert(i>=0);return js.slice(i,js.indexOf('\n}',i)+2)};
test('referência de documento e parcela',()=>{
 const ctx={};
 vm.runInNewContext(extrair('referenciaParcelaCobrancaV470')+'\n'+extrair('documentoBoletoBradescoV536'),ctx);
 const r={referencia:'REL-interno',numero_nf:'55985',parcela_numero:3,parcela_total:3};
 assert.equal(ctx.documentoBoletoBradescoV536(r),'55985-03');
 assert.equal(ctx.documentoBoletoBradescoV536({...r,banco_resposta:{titulo:{snumero:'55985/03'}}}),'55985/03');
 assert.equal(ctx.documentoBoletoBradescoV536({...r,numero_nf:'55992',parcela_numero:1,parcela_total:1}),'55992');
});
test('tela transmite modo, mostra pagamentos novos e libera botões',async()=>{
 for(const banco of ['bb','bradesco'])for(const forcar of [true,false]){
  const btn={},extra={};let titulo,linhas;
  const req=async body=>{
   if(body.modo==='planejar'){assert.equal(body.forcar,forcar);return {resumo:{ids:['1'],total_registros:1,sem_identificador:0}};}
   return {resumo:{consultados:1,concluidos:1,novos_pagos:1,pagos:1}};
  };
  const ctx={syncCarteiraEstadoV472:{},syncCarteiraCancelarV472:{},travaSyncBancoV472:()=>null,document:{getElementById:id=>id.includes('Completa')?extra:id.includes('Info')?null:btn},bbReq:(_,o)=>req(o.body),bradescoReqProducao:(_,body)=>req(body),mostrarResultadoConsultaBancariaV469:(_,t,l)=>{titulo=t;linhas=l}};
  vm.runInNewContext('async '+extrair('executarSincronizacaoCompletaV472'),ctx);
  await ctx.executarSincronizacaoCompletaV472(banco,forcar);
  assert.equal(titulo,forcar?'consulta completa':'consulta inteligente');
  assert(linhas.includes('Novas confirmações de pagamento: 1'));
  assert.equal(btn.disabled,false);assert.equal(extra.disabled,false);
 }
});
