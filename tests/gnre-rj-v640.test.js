'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fiscal=require('../gnre-fiscal-v603');
const {guiaSimples}=require('../lib/integracoes/gnre-guia-simples-offline');
const chave='1'.repeat(44);
const item={baseFecp:'65.67',difal:'5.25',fcp:'0.00',aliqFcp:'0.0000'};
const n={ufOrigem:'GO',ufDestino:'RJ',chave,chaveProtocolo:chave,ambienteNfe:'1',ambienteProtocolo:'1',statusAutorizacao:'100',
 tipoOperacao:'1',destinoOperacao:'2',finalidade:'1',consumidorFinal:'1',indIeDest:'9',valorDifal:'10.50',valorFcp:'0.00',
 fcpAusente:true,valorSt:'0.00',valorFcpSt:'0.00',itens:[{},{}],itensRJ:[item,item]};
test('RJ requer conferência por item para prévia, sem inferir o total fiscal omitido',()=>{
 const c=fiscal.classificar(n);
 assert.equal(c.total,null);
 assert.deepEqual(c.receitas,[{receita:'100102',centavos:1050,habilitada:true}]);
});
test('RJ não libera DIFAL isolado com FECP, divergência, ST ou item incompleto',()=>{
 for(const delta of [{itensRJ:[item]},{itensRJ:[item,null]},{valorDifal:'10.51'},{valorFcp:'1.00',fcpAusente:false},
   {valorSt:'0.01'},{itensRJ:[item,{...item,fcp:''}]},{itensRJ:[item,{...item,aliqFcp:'2.00'}]},{statusAutorizacao:'101'}])
   assert.equal(fiscal.classificar({...n,...delta}).receitas.some(r=>r.habilitada),false);
});
test('RJ envia chave no documento 24 e emissão no campo 117',()=>{
 const dados={ufFavorecida:'RJ',receita:'100102',valorPrincipal:'10.50',dataVencimento:'2026-12-21',dataPagamento:'2026-12-22',
 contribuinte:{cnpj:'11222333000181',razaoSocial:'TESTE',municipio:'08707',cep:'74000000',uf:'GO',endereco:'RUA TESTE'},
 documentoOrigem:chave,tipoDocumentoOrigem:'24',camposExtras:[{codigo:'117',valor:'2026-12-21'}]};
 const xml=guiaSimples({...dados,valorFecp:'2.63'});
 assert(xml.includes('<valor tipo="11">10.50</valor><valor tipo="12">2.63</valor>'));
 assert(xml.includes('<valorGNRE>13.13</valorGNRE>'));
 const {principalRJ}=require('../lib/integracoes/gnre-interpretar-resultado');
 assert.equal(principalRJ(xml,'11'),'10.50');
 assert.equal(principalRJ(xml,'12'),'2.63');
 assert.equal(principalRJ(xml+xml,'12'),null);
 assert.throws(()=>guiaSimples({...dados,valorFecp:'0.00'}));
 assert(xml.includes('<documentoOrigem tipo="24">'+chave+'</documentoOrigem>'));
 assert(xml.includes('<codigo>117</codigo><valor>2026-12-21</valor>'));
 assert.throws(()=>guiaSimples({...dados,tipoDocumentoOrigem:'10'}));
 assert.throws(()=>guiaSimples({...dados,camposExtras:[{codigo:'117',valor:'2026-02-31'}]}));
});

test('RJ usa as bases de FECP dos itens e arredonda uma vez, sem alterar o XML',()=>{
 const nf={...n,itensRJ:[{...item,baseFecp:'359.88'},{...item,baseFecp:'165.52'}]};
 assert.deepEqual(fiscal.propostaRJ(nf),{base:'525.40',difal:'10.50',fecp:'10.51',total:'21.01'});
 assert.equal(nf.valorFcp,'0.00');
 assert.equal(fiscal.propostaRJ({...n,itensRJ:[item,{...item,baseFecp:''}]}),null);
});
