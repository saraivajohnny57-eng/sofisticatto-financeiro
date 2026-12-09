'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const tr=require('../lib/integracoes/gnre-producao-real-51185').transporte;
const h=require('../lib/integracoes/gnre-producao-se')._test;
test('consulta por documento usa número atual e não recepção de emissão',()=>{const s=tr.corpoConsultaGuia('iniciar',null,'PA','51309');assert.match(s,/<docOrigem tipo="10">51309<\/docOrigem>/);assert.match(s,/GnreLoteRecepcaoConsulta/);assert.doesNotMatch(s,/>51185</);assert.throws(()=>tr.corpoConsultaGuia('iniciar',null,'PA','<xml>'))});
test('diagnóstico de transporte não expõe mensagem bruta',()=>{assert.equal(h.codigoTransporte({code:'ETIMEDOUT'}),'ETIMEDOUT');assert.equal(h.codigoTransporte({code:'secret'}),'TRANSPORTE_INCERTO')});
test('resultado sem ambiente válido é inconclusivo',()=>assert.equal(h.resultadoDocumentalV567('<TResultLote_GNRE><ambiente>2</ambiente></TResultLote_GNRE>',{},'1234567890').ok,false));
