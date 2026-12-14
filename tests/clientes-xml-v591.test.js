const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const s=fs.readFileSync(require.resolve('../clientes.js'),'utf8');
const trecho=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const h=new Function('let emailClientes=[];'+trecho('function clienteFretePorId','function textoPesquisaClienteFrete')+trecho('function nomeComparacaoCliente','function similaridadeNomesCliente')+s.slice(s.indexOf('/* V591 —'))+';return {freteDocV591,freteNomeSemCodigoV591,freteCandidatosV591,freteClienteSeguroV591,set:a=>emailClientes=a}')();
test('mesmo documento com nome e máscara diferentes; matriz e filial distintas',()=>{
 const a={id:1,nome:'SOGAMAX',cpf_cnpj:'00.857.492/0001-36'},b={id:2,nome:'SOGAMAX',cpf_cnpj:'00857492000217'};
 h.set([a,b]);assert.equal(h.freteCandidatosV591([a,b],'00857492000136','123 SOGAMAX').exact[0].id,1);
 assert.equal(h.freteClienteSeguroV591(2,'SOGAMAX','00857492000136').id,1);
 assert.equal(h.freteClienteSeguroV591(1,'SOGAMAX','00000000000000'),null);
 assert.equal(h.freteCandidatosV591([a,b,{...a,id:3}],'00857492000136','SOGAMAX').exact.length,2);
});
test('nome sem documento exige revisão; remoção opcional de código',()=>{
 const a={id:1,nome:'SOGAMAX'},b={id:2,nome:'SOGAMAX',cpf_cnpj:'12345678000199'};
 assert.deepEqual(h.freteCandidatosV591([a,b],'00857492000136','123 SOGAMAX').semDoc,[a]);
 assert.equal(h.freteNomeSemCodigoV591('SOGAMAX 123'),'SOGAMAX');
 assert.equal(h.freteNomeSemCodigoV591('3M DO BRASIL'),'3M DO BRASIL');
});
