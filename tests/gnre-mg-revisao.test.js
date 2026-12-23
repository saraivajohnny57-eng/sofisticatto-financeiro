const test=require('node:test');
const assert=require('node:assert/strict');
const fiscal=require('../gnre-fiscal-v603');
test('Triagem MG e vigência de classificação separada do XML',()=>{
 const i={codigo:'10',ncm:'34013000',item:'1',descricao:'Sabonete líquido',unidade:'UN',quantidade:'3',origem:'0',valor:'15.00',icmsProprio:'1.90',aliquotaInter:'12.00',cest:''};
 const chave='1'.repeat(44);
 const n={chave,chaveProtocolo:chave,ufOrigem:'GO',ufDestino:'MG',statusAutorizacao:'100',ambienteNfe:'1',ambienteProtocolo:'1',tipoOperacao:'1',destinoOperacao:'2',finalidade:'1',consumidorFinal:'0',indIeDest:'1',dataEmissao:'2026-12-23',itens:[i]};
 const p={...i,cest:'2003700',marca:'Teste',fonte:'Exemplo fictício',inicio:'2026-12-01',fim:'2026-12-31',modo:'pmpf',precoUnidade:20,interna:18,carga:18,fem:0,mva:45.61};
 const sim=()=>fiscal.previaDestinatarioMg(n,fiscal.aplicarCatalogoMg(n,{versao:1,uf:'MG',produtos:[p]}));
 assert.equal(sim().st,null);
 p.revisaoManual=true;
 assert.equal(sim().st,890);assert.equal(sim().habilitada,false);assert.equal(i.cest,'');
 p.fim='2026-12-22';assert.equal(sim().st,null);
 p.fim='2026-12-31';p.cest='2002700';assert.equal(sim().st,null);
 p.cest='2003700';i.cest='2002700';assert.equal(sim().st,null);
});
test('Consulta de documentos públicos sem dados da nota, com cache e falha parcial',async t=>{
 let chamadas=0;
 t.mock.method(global,'fetch',async url=>{
  chamadas++;
  assert.equal(new URL(url).hostname,'www.fazenda.mg.gov.br');
  if(url.endsWith('.pdf'))throw Error('offline');
  return new Response(url.includes('tabela')?'<tr><td>ST</td><td>ST no Momento da Entrada/Saída</td><td>313-7</td></tr>':'Portaria SAIF nº 101 de 2026 altera Portaria SAIF nº 91 de 2026 PMPF');
 });
 const atender=require('../lib/integracoes/gnre-mg-fontes');
 const res={setHeader(){},status(s){this.codigo=s;return this},json(x){return x}};
 const a=await atender({method:'GET'},res);
 assert.equal(a.fontes[0].codigo,'313-7');assert.ok(a.fontes[1].versao);assert.ok(a.fontes[2].versao);assert.equal(a.fontes[3].versao,null);
 await atender({method:'GET'},res);assert.equal(chamadas,5);
 await atender({method:'POST'},res);assert.equal(res.codigo,405);
});
