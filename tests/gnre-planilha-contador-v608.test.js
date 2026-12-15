'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),m=require('../gnre-fiscal-v603');
test('NF 51353: reproduz planilha MG separando centavos por guia',()=>{const r=m.calcularPlanilhaContador(980.58,'MG','nacional');assert.equal(r.difal,5883);assert.equal(r.fcp,1961);assert.equal(r.total,7844);assert.equal(r.habilitada,false)});
test('aba Nacional BA usa D29 e não anotação F29',()=>{const r=m.calcularPlanilhaContador(410.41,'BA','nacional');assert.equal(r.interna,19);assert.equal(r.total,3694)});
test('aba Nacionalizado BA usa D29 20,5%; MT reproduz células',()=>{assert.equal(m.calcularPlanilhaContador(100,'BA','nacionalizado').interna,20.5);assert.equal(m.calcularPlanilhaContador(194.65,'MT','nacionalizado').total,1362)});
test('dados inválidos não viram zero ou obrigação',()=>{assert.equal(m.calcularPlanilhaContador(null,'MG','nacional'),null);assert.equal(m.calcularPlanilhaContador(100,'XX','nacional'),null);assert.equal(m.calcularPlanilhaContador(100,'MG',''),null)});
