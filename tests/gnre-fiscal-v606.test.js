'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),m=require('../gnre-fiscal-v603');
const item={item:'1',ncm:'33049910',descricao:'CREME',valor:'100.00',icmsProprio:'12.00',aliquotaInter:'12.00',frete:'5.00',desconto:'10.00',ipi:'2.00'};
const n={chave:'1'.repeat(44),chaveProtocolo:'1'.repeat(44),statusAutorizacao:'100',ambienteNfe:'1',ambienteProtocolo:'1',tipoOperacao:'1',destinoOperacao:'2',finalidade:'1',ufOrigem:'GO',ufDestino:'MG',consumidorFinal:'0',indIeDest:'1',dataEmissao:'2026-12-15',itens:[item,{...item,item:'2',descricao:'FILTRO SOLAR'}]};
test('rascunho automático usa valor bruto e encargos e não confirma MVA',()=>{const s=m.sugerirMg(n);assert.equal(s[0].base,'107.00');assert.equal(s[0].modo,'mva');assert.equal(s[0].semPmpf,false);assert.equal(s[1].modo,'');assert.ok(s[1].pendencia)});
test('subtotal parcial nunca libera emissão e não omite solar',()=>{const s=m.sugerirMg(n);s[0].semPmpf=true;const r=m.simularParcialMg(n,s,true);assert.equal(r.itens.length,1);assert.equal(r.pendencias.length,1);assert.equal(r.completo,false);assert.equal(r.habilitada,false);assert.ok(r.st>0)});
test('sem confirmação não simula',()=>{assert.throws(()=>m.simularParcialMg(n,m.sugerirMg(n),false))});
test('ausência de dados e validade bloqueiam sugestão',()=>{assert.equal(m.sugerirMg({...n,itens:[{...item,icmsProprio:''} ]})[0].modo,'');assert.equal(m.sugerirMg({...n,dataEmissao:'2027-01-01'}).length,0)});
