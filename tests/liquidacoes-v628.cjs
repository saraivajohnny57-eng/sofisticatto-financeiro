'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {conciliar,periodo,montar,listar,conferir}=require('../lib/portal/liquidacoes-bradesco-v628');
const {preservar}=require('../lib/portal/plano-bancario-v625');
const agora=Date.parse('2026-12-17T16:00:00Z'),janela=periodo(agora);
const banco={agencia:'0123',conta:'0004567',cnpj:'12345678000190',carteira:'09'};
const reg={id:'00000000-0000-4000-8000-000000000001',numero_nf:'55985',parcela_numero:3,parcela_total:3,nosso_numero:'62710000009',valor:2368.83,status:'vencido',bradesco_descontado:true,emitido_em:'2026-09-28T16:00:00Z',vencimento:'2026-12-02',atualizado_em:'2026-12-03T16:00:00Z'};
// Data de pagamento fictícia. Não constitui evidência financeira.
const item={tipoRegistro:'1',nossoNumero:62710000009,seuNumero:'55985-03',dataVencimento:2122026,dataPagamento:5122026,valorTitulo:236883,valorPagamento:236883};
const pagina=(titulos,mais='N',total=titulos.length)=>({http_status:200,data:{status:200,qtdeTitulos:total,qtdeOcorr:titulos.length,pagina:1,indMaisPagina:mais,titulos}});
test('janela brasileira até ontem e paginação completa sem repetição',async()=>{
 const q=montar(banco,janela);assert.equal(q.dataPagamentoAte,16122026);assert.equal(q.dataPagamentoDe,18102026);
 assert.deepEqual(periodo(Date.parse('2026-12-18T01:00Z')),janela);
 let n=0;
 const rows=await listar(q,async(url,b)=>{
  assert.equal(url,'https://openapi.bradesco.com.br/boleto/cobranca-lista/v1/listar');
  assert.equal(b.paginaAnterior,n++);return n===1?pagina([item],'S',2):pagina([{...item,nossoNumero:22}],'N',2);
 });
 assert.equal(rows.length,2);assert.equal(n,2);
});
test('paginação incompleta, repetida ou sem autorização não gera conciliação',async()=>{
 for(const r of [pagina([item],'S',2),pagina([item],'N',2),pagina([item],'?'),{http_status:403,data:{}}])
  await assert.rejects(listar({},async()=>r));
});
test('cruzamento exato de parcela, nosso número, vencimento, valor e período',()=>{
 assert.deepEqual(conferir(reg,item,janela),{valor:2368.83,data:'2026-12-05'});
 for(const diff of [{seuNumero:'55985-02'},{seuNumero:'55985'},{nossoNumero:123},{valorTitulo:236884},{valorPagamento:236882},{valorPagamento:null},{dataPagamento:17122026},{dataPagamento:0},{dataVencimento:3122026},{tipoRegistro:7}])
  assert.equal(typeof conferir(reg,{...item,...diff},janela),'string');
 assert.equal(typeof conferir({...reg,status:'cancelado'},item,janela),'string');
 assert.equal(conferir(reg,{...item,valorPagamento:241234},janela).valor,2412.34);
});
test('grava uma vez, guarda resposta anterior, preserva desconto e reutiliza lista',async()=>{
 let chamadas=0,gravacoes=0,atual={...reg,banco_resposta:{titulo:{codStatus:65}}};
 const post=async()=>{chamadas++;return pagina([item])};
 const rest=async(t,o)=>{
  assert.equal(t,'cobrancas_bancarias');
  if(!o.method)return [atual];
  assert.equal(o.method,'PATCH');assert.match(o.query,/status=eq.vencido&nosso_numero=eq.62710000009&atualizado_em=eq./);
  gravacoes++;atual={...atual,...o.body};return [{id:reg.id}];
 };
 const executar=()=>conciliar({banco,agora,rest,post});
 assert.equal((await executar()).conciliados.length,1);
 assert.equal(atual.status,'pago');assert.equal(atual.bradesco_descontado,true);
 assert.equal(atual.banco_resposta.retornoAnterior.titulo.codStatus,65);
 assert.equal(preservar('bradesco',atual,agora),'conciliados');
 assert.equal((await executar()).conferidos,1);assert.equal(gravacoes,1);assert.equal(chamadas,1);
});
test('duplicidades locais e bancárias, filtro de ID e cadastro concorrente',async()=>{
 let n=0;
 for(const [itens,rows,id] of [[[item,item],[reg]],[[item],[reg,reg]],[[item],[reg],'outro'],[[item],[reg]]]){
  const r=await conciliar({banco:{...banco,conta:String(++n)},id,agora,post:async()=>pagina(itens),rest:async(t,o)=>{
   if(o.method){assert.equal(n,4);return []}return rows;
  }});
  assert.equal(r.conciliados.length,0);assert.equal(r.divergencias.length>0,!id);
 }
});
test('pagamento anterior não retrocede mesmo se o banco retornar situação aberta',()=>{
 const src=fs.readFileSync(__dirname+'/../api/banco-bradesco.js','utf8');
 const ctx={};vm.runInNewContext(src.slice(src.indexOf('function protegerHistoricoV628'),src.indexOf('async function sincronizarStatusBoletosBradesco')),ctx);
 const p={...reg,status:'pago',bradesco_data_pagamento:'2026-12-05',bradesco_valor_pago:2368.83};
 assert.throws(()=>ctx.protegerHistoricoV628(p,{pago:false,statusNovo:'vencido'}));
 assert.throws(()=>ctx.protegerHistoricoV628(p,{pago:true,valorPago:0}));
 assert.doesNotThrow(()=>ctx.protegerHistoricoV628(p,{pago:true,dataPagamento:'2026-12-05',valorPago:2368.83}));
});
test('a tela resolve CBTT0929 pela lista tanto na consulta individual quanto no lote',async()=>{
 const src=fs.readFileSync(__dirname+'/../financeiro.js','utf8');
 const pegar=nome=>{const i=src.search(new RegExp('(?:async )?function '+nome+'\\('));assert(i>=0);return src.slice(i,src.indexOf('\n}',i)+2)};
 const hist={...reg,banco:'bradesco'},pedidos=[];
 const bancoPortal={from:()=>bancoPortal,select:()=>bancoPortal,order:()=>bancoPortal,limit:async()=>({data:[{...hist,status:'pago'}]})};
 const ctx={banco:bancoPortal,bancoGlobalSyncV472:()=>bancoPortal,cobrancasBancarias:[hist],syncCarteiraEstadoV472:{},syncCarteiraCancelarV472:{},travaSyncBancoV472:()=>null,
  document:{getElementById:()=>null,querySelectorAll:()=>[]},renderHistoricoCobrancas(){},cobMoeda:String,cobStatus:String,referenciaParcelaCobrancaV470:()=>'55985-03',mensagemBancariaSeguraV469:String,
  mostrarResultadoConsultaBancariaV469:(b,t,l,e)=>pedidos.push({t,l,e}),
  bradescoReqProducao:async (a,b)=>{
   if(a==='consultar-status-titulo')throw Error('CBTT0929');
   if(b.modo==='planejar')return {resumo:{ids:[reg.id],total_registros:1,sem_identificador:0}};
   if(b.modo==='lote')return {resumo:{consultados:1,erros:[{id:reg.id,status_anterior:'vencido',erro:'CBTT0929'}]}};
   if(b.modo==='liquidacoes')return {resumo:{...janela,conciliados:[{...reg,valor:2368.83,data:'2026-12-05'}],conferidos:0,recebidos:1,divergencias:[]}};
   throw Error('Ação inesperada');
  }};
 vm.runInNewContext(['solicitarLiquidacoesV628','linhasLiquidacoesV628','verificarStatusBradescoV277','executarSincronizacaoCompletaV472'].map(pegar).join('\n'),ctx);
 await ctx.verificarStatusBradescoV277(reg.id);
 assert.match(pedidos[0].l.join(' '),/Pagamento confirmado pela lista/);
 await ctx.executarSincronizacaoCompletaV472('bradesco');
 assert.match(pedidos[1].l.join(' '),/Novas confirmações de pagamento: 1/);
 assert.equal(pedidos[1].e.length,0);
});
test('lista exige sessão, origem do portal e operação limitada ao Bradesco',()=>{
 process.env.PORTAL_SESSION_SECRET='somente-teste-628-nenhuma-credencial-de-producao';
 const auth=require('../lib/portal/secure'),{podeOperarEmissaoCobranca}=require('../lib/portal/permitir-emissao-cobranca');
 for(const tipo of ['banco','cobranca']){
  const valid={method:'POST',query:{ambiente:'producao'},headers:{host:'sofisticatto-financeiro.vercel.app',origin:'https://sofisticatto-financeiro.vercel.app',cookie:'sf02_session='+auth.issue({id:'1',tipo,login:'teste'})},body:{modo:'liquidacoes',ambiente:'producao'}};
  const ok=(mudanca={},b='bradesco')=>podeOperarEmissaoCobranca({...valid,...mudanca},b,'sincronizar-status','producao');
  assert(ok());assert(ok({body:{...valid.body,id:reg.id}}));assert(!ok({},'bb'));
  assert(!ok({method:'GET'}));assert(!ok({headers:{...valid.headers,cookie:''}}));
  assert(!ok({headers:{...valid.headers,origin:'https://externo.invalid'}}));
  assert(!ok({body:{...valid.body,valor:1}}));
 }
});
test('V629: referências geradas na emissão e histórico com pontuação',async()=>{
 const js=fs.readFileSync('financeiro.js','utf8');
 const gerar=vm.runInNewContext('('+js.match(/function seuNumeroBradescoOperacional\([^]*?\n\}/)[0]+')');
 for(const [nf,total] of [['605,84',4],['AB/123',1],['x-ab',2],['55985',3]]){
  for(let n=1;n<=total;n++){
   const x={...reg,numero_nf:nf,parcela_numero:n,parcela_total:total};
   const t={...item,seuNumero:gerar(nf,n,total)};
   assert.deepEqual(conferir(x,t,janela),{data:'2026-12-05',valor:2368.83});
   assert.equal(conferir({...x,status:'pago'},t,janela),null);
   assert.equal(x.numero_nf,nf);
  }
 }
 const x={...reg,numero_nf:'605,84',parcela_total:4,status:'pago'};
 const t={...item,seuNumero:'60584-03'};
 for(const diff of [{seuNumero:'60584-04'},{seuNumero:'6058403'},{seuNumero:'60584'},{nossoNumero:1},{valorTitulo:1},{valorPagamento:1},{dataVencimento:3122026}])
  assert.equal(typeof conferir(x,{...t,...diff},janela),'string');
 for(const nf of ['60584-02','60584-3','605840009','...',null])
  assert.equal(typeof conferir({...x,numero_nf:nf},t,janela),'string');
 assert.equal(conferir({...x,numero_nf:'ABC-5'},{...t,seuNumero:'ABC-5-03'},janela),null);
 const result=await conciliar({banco,agora,post:async()=>pagina([t]),rest:async(_,o)=>{assert.ok(!o.method);return [x]}});
 assert.equal(result.conferidos,1);
 assert.equal(result.divergencias.length,0);
 assert.equal(result.conciliados.length,0);
});
test('V629: sufixo numérico ambíguo e base truncada exigem revisão',()=>{
 for(const [numero_nf,seuNumero] of [['X-5','X5-03'],['12345678','1234567-03']])
  assert.equal(typeof conferir({...reg,numero_nf},{...item,seuNumero},janela),'string');
});
test('V629: confirmação individual mostra o documento só para Bradesco',()=>{
 const js=fs.readFileSync('financeiro.js','utf8');
 const fn=js.match(/function seuNumeroBradescoOperacional\([^]*?\n\}/)[0];
 const resumo=js.slice(js.indexOf('const resumo=conf.parcelas.map(p=>p.numero'),js.indexOf("if(!confirm('EMISSÃO BANCÁRIA REAL"));
 for(const banco of ['bb','bradesco']){
  const out=vm.runInNewContext(fn+'\n'+resumo+'\nresumo',{d:{banco},numeroNf:'605,84',conf:{parcelas:[{numero:3,total:4}]},cobMoeda:String});
  assert.equal(out.includes('Seu Nº Bradesco: 60584-03'),banco==='bradesco');
 }
});
