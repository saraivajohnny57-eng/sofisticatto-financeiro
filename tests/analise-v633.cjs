const test=require('node:test'),assert=require('node:assert/strict');
const {calcular,permitido}=require('../analise-boletos-v633');
const {planejar}=require('../lib/portal/plano-bancario-v625');
const {conciliar}=require('../lib/portal/liquidacoes-bradesco-v628');
const agora=Date.parse('2026-12-21T12:00Z');
test('somente quatro perfis',()=>{
 for(const x of ['admin','financeiro','cobranca','banco'])assert.ok(permitido(x));
 for(const x of ['gerente','vendedora',null,undefined])assert.ok(!permitido(x));
});
test('centavos, vencidos, semana entre anos, banco e emissão local',()=>{
 const x={banco:'bb',status:'aberto',vencimento:'2026-12-31',valor:'1.10',emitido_em:'2026-12-01T01:00:00Z'};
 const rows=[x,{...x,status:'pago',valor:0.2},{...x,banco:'bradesco',vencimento:'2027-01-01'},{...x,status:'cancelado'}];
 const r=calcular(rows,{modo:'semana',agora:'2027-01-01'});
 assert.deepEqual(r.geral.valor,[20,110,0,110,0]);assert.equal(r.geral.total,240);
 assert.equal(r.grupos.length,1);assert.equal(r.grupos[0][0],'2026-12-28');
 assert.equal(calcular(rows,{modo:'ano'}).grupos.length,2);
 assert.equal(calcular(rows,{banco:'bb'}).geral.n,2);
 assert.equal(calcular(rows,{base:'emitido_em',de:'2026-12-01'}).geral.n,0);
 assert.equal(calcular(rows,{de:'2027-01-01',ate:'2027-01-01'}).geral.n,1);
});
test('arquivo exige comprovação e mais de 30 dias',async()=>{
 const x={id:'1',status:'pago',valor:10,nosso_numero:'0001',bb_valor_pago:10,bb_codigo_estado:6,bb_status_detalhe:'LIQUIDADO',bb_data_credito:'2026-11-20',bb_ultima_consulta:'2026-11-21'};
 const rest=async()=>[x,{...x,id:'2',bb_data_credito:'2026-11-21'},{...x,id:'3',bb_valor_pago:0},{...x,id:'4',status:'aberto'},{...x,id:'5',status:'cancelado',bb_codigo_estado:7,bb_status_detalhe:'BAIXADO',bb_ultima_consulta:'2026-11-20'}];
 assert.deepEqual((await planejar('bb',{arquivados:true,forcar:true},rest,agora)).ids,['1','5']);
});
test('liquidações antigas sem gravação, intervalo validado antes da chamada',async()=>{
 let n=0;
 const params={agora,banco:{agencia:'123',conta:'123',carteira:'09',cnpj:'12345678000190'},post:async(_,q)=>{
 n++;assert.equal(q.dataPagamentoDe,1092026);
 return {http_status:200,data:{status:200,qtdeTitulos:1,indMaisPagina:'N',titulos:[{nossoNumero:'123',valorPagamento:201,dataPagamento:3092026}]}}}};
 for(const de of ['2026-02-30','2026-01-01','2026-12-21'])await assert.rejects(conciliar({...params,consulta:{de,ate:'2026-09-30'}}));
 assert.equal(n,0);
 const r=await conciliar({...params,consulta:{de:'2026-09-01',ate:'2026-09-30'}});
 assert.ok(r.somente_leitura);assert.equal(r.itens[0].valor,201);
});
test('navegação, acesso direto, paginação, ano completo e seleção do mês',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const js=fs.readFileSync('financeiro.js','utf8');
 const html=fs.readFileSync('index.html','utf8');
 const elements={};
 const el=id=>elements[id]??={id,style:{},value:id==='base633'?'vencimento':'',classList:{toggle(){}},replaceChildren(){},querySelectorAll(){return []}};
 const ctx={document:{getElementById:el},usuarioLogado:{},cobrancaJaEmitidaV293:x=>!!x.nosso_numero,
 usuarioEhBancoV562:()=>ctx.usuarioLogado.tipo==='banco',usuarioEhCobrancaV293:()=>ctx.usuarioLogado.tipo==='cobranca',
 banco:{from(){return this},select(){return this},order(){return this},range(i){return {data:Array.from({length:i?1:500},(_,j)=>({id:i+j,banco:'bb',valor:1.25,status:'pago',nosso_numero:'123',vencimento:j%2?'2026-12-01':'2025-12-01'}))}}}};
 vm.runInNewContext(fs.readFileSync('analise-boletos-v633.js','utf8')+'\n'+js.slice(js.indexOf('function mostrarAbaIntegracaoBancaria('),js.indexOf('// V419 — filtro único'))+'\nthis.api=Analise633;',ctx);
 for(const tipo of ['admin','banco','financeiro','cobranca','gerente']){
  ctx.usuarioLogado={tipo};ctx.api.configurar();ctx.mostrarAbaIntegracaoBancaria('analise');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(el('cobAbaAnalise').style.display,tipo==='gerente'?'none':'block');
  if(tipo==='gerente')continue;
  el('ano633').value='';el('ano633').onchange();
  assert.match(el('graf633').innerHTML,/501 boletos/);
  el('ano633').value='2026';el('ano633').onchange();
  assert.match(el('graf633').innerHTML,/250 boletos/);
  let relatorio='';
  ctx.imagemUrlParaDataUrlRelatorio=async()=> 'data:image/jpeg;base64,AAAA';
  ctx.RELATORIO_LOGO_OFICIAL_V478='/assets/sofisticatto-logo.jpeg';
  ctx.visualizarRelatorioNoBalaoSofisticatto=(_,html,salvar)=>{assert.equal(typeof salvar,'function');relatorio=html};
  el('css635').sheet={cssRules:[]};
  for(const id of ['base633','bank633','modo633'])el(id).selectedOptions=[{textContent:el(id).value||'Todos os bancos'}];
  await el('print635').onclick();
  assert.match(relatorio,/01\/01\/2026 até 31\/12\/2026/);
  assert.match(relatorio,/250 boletos/);
  assert.match(relatorio,/data:image\/jpeg/);
  assert.match(relatorio,/A4 landscape/);
  assert.match(relatorio,/Banco do Brasil/);
  assert.match(relatorio,/Abertos descontados/);
  assert.equal(relatorio.split("<th>Vencidos descontados</th>").length,3);
  el('m633').value='02';el('m633').onchange();
  assert.equal(el('ate633').value,'2026-02-28');
  assert.equal(el('modo633').value,'semana');
  assert.match(el('graf633').textContent,/Nenhum boleto/);
 }
 for(const id of Object.keys(elements))assert.ok((html+el('cobAbaAnalise').innerHTML).includes('id="'+id+'"'),id);
});
test('status salvo vale no período e cancelados ficam fora dos valores',()=>{
 const x={valor:100,vencimento:'2026-10-15',status:'pago',erro:'4678420.1'};
 const rows=[x,{...x,status:'cancelado'},{...x,erro:'CBTT0552'}];
 const out=calcular(rows);
 assert.equal(out.cancelados,1);
 assert.equal(out.geral.total,20000);
 assert.deepEqual(out.geral.qtd,[2,0,0,0,0]);
 assert.equal(calcular(rows,{de:'2026-12-01'}).geral.n,0);
});
test('consulta BB separa confirmações novas, pagos preservados e cancelados',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),s=fs.readFileSync('financeiro.js','utf8');
 const inicio=s.indexOf('async function executarSincronizacaoCompletaV472(');
 let linhas;
 const ctx={document:{getElementById:()=>null},syncCarteiraEstadoV472:{},syncCarteiraCancelarV472:{},travaSyncBancoV472:()=>null,
 bbReq:async(_,o)=>({resumo:o.body.modo==='planejar'?{ids:['1','2','3','4'],total_registros:4,sem_identificador:0}:{consultados:4,concluidos:1,pagos:1,erros:[{status_anterior:'pago'},{status_anterior:'cancelado'},{status_anterior:'aberto'}]}}),
 mostrarResultadoConsultaBancariaV469:(_,t,l)=>{linhas=l}};
 vm.runInNewContext(s.slice(inicio,s.indexOf('\n}',inicio)+2),ctx);
 await ctx.executarSincronizacaoCompletaV472('bb',true);
 assert.ok(linhas.some(x=>x.includes('2 • Confirmação atual: 1 • Histórico: 1')));
 assert.ok(linhas.includes('Novas confirmações de pagamento: 0'));
 assert.ok(linhas.includes('Consultas confirmadas pelo banco: 1'));
});
test('abertos descontados por banco sem duplicar pagos, vencidos ou cancelados',()=>{
 const bb={banco:'bb',valor:12.34,bb_descontado:true,status:'aberto',vencimento:'2026-12-21'};
 const br={...bb,banco:'bradesco',bradesco_descontado:true,valor:10};
 const rows=[bb,br,{...br,bradesco_descontado:false},{...bb,status:'pago'},{...br,vencimento:'2026-12-20'},{...bb,status:'cancelado'}];
 const r=calcular(rows,{agora:'2026-12-21'});
 assert.deepEqual(r.geral.valor,[1234,1000,2234,0,1000]);
 assert.equal(r.geral.total,5468);
 assert.equal(r.bancos.get('bb').total,2468);
 assert.equal(r.bancos.get('bradesco').total,3000);
 assert.deepEqual(calcular(rows,{banco:'bradesco',agora:'2026-12-21'}).geral.valor,[0,1000,1000,0,1000]);
});
test('carteira anual em cinco grupos exclusivos, por período e banco',()=>{
 const rows=[['pago',true,341,61034372],['aberto',false,4,797866],['aberto',true,67,9608102],['vencido',false,14,5824877],['vencido',true,26,5127366]].flatMap(([status,desc,n,soma])=>Array.from({length:n},(_,i)=>({
  status,banco:i%2?'bb':'bradesco',bb_descontado:desc,bradesco_descontado:desc,
  vencimento:status==='aberto'?'2026-12-21':'2026-11-01',
  valor:(Math.floor(soma/n)+Number(i<soma%n))/100
 })));
 const r=calcular(rows,{agora:'2026-12-21'});
 assert.deepEqual(r.geral.qtd,[341,4,67,14,26]);
 assert.deepEqual(r.geral.valor,[61034372,797866,9608102,5824877,5127366]);
 assert.equal(r.geral.total,82392583);
 for(const partes of [r.grupos,[...r.bancos]]) for(let i=0;i<5;i++)assert.equal(partes.reduce((s,[,v])=>s+v.valor[i],0),r.geral.valor[i]);
});
