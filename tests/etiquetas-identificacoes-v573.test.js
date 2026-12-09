'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const s=fs.readFileSync(path.join(__dirname,'../etiquetas-lote-v569.js'),'utf8');
const h=new Function(s.slice(s.indexOf('function finalCnpjV573('),s.indexOf('function somaVolumesV569('))+';return {finalCnpjV573,faixaValidaV573,faixasImpressaoV573}')();
test('final é do CNPJ, preserva zero e não usa CPF',()=>{assert.equal(h.finalCnpjV573('12.345.678/0001-50'),'50');assert.equal(h.finalCnpjV573('12345678000105'),'05');assert.equal(h.finalCnpjV573('12345678901'),'')});
test('final e identificação por faixa, com páginas sem nome',()=>{assert.deepEqual(h.faixasImpressaoV573([{nome:'DENISE',inicio:1,fim:2,fonte:'32'}],3,'50',true),[{nome:'FINAL:50\nDENISE',fonte:'32',inicio:1,fim:2},{nome:'FINAL:50',fonte:'18',inicio:3,fim:3}]);assert.equal(h.faixasImpressaoV573([],3,'',true).length,0)});
test('bloqueia faixas sobrepostas e fora dos volumes',()=>{assert.match(h.faixaValidaV573([{inicio:1,fim:2}],'A',2,3,4,'auto'),/coincide/);assert.match(h.faixaValidaV573([],'A',1,5,4,'auto'),/dentro/);assert.equal(h.faixaValidaV573([],'A',1,4,4,'72'),'')});

test('FINAL usa 18 por padrão e respeita redução sem alterar fonte de pedidos',()=>{assert.deepEqual(h.faixasImpressaoV573([],2,'05',true,14),[{nome:'FINAL:05',fonte:'14',inicio:1,fim:2}]);assert.equal(h.faixasImpressaoV573([],1,'50',true)[0].fonte,'18');assert.equal(h.faixasImpressaoV573([],1,'50',true,0)[0].fonte,'18');assert.equal(h.faixasImpressaoV573([{nome:'IVO',inicio:1,fim:1,fonte:'32'}],1,'50',false,12)[0].fonte,'32')});
