'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {decidirRotulo}=require('../lib/integracoes/correios-aereo-v577');
test('registro localizado sem campo 095: permite conferir PDF sem afirmar classificação',()=>{const d=decidirRotulo(false,{id:'PR3uIHsTIxScuckoCQC6PvKg'});assert.equal(d.estado,'SEM_095_INFORMADO');assert.equal(d.codigo095Gravado,null);assert.equal(d.rotuloParaConferencia,true)});
test('divergência anterior não é apagada pela omissão',()=>{assert.equal(decidirRotulo(false,{},true).estado,'DIVERGENTE');assert.equal(decidirRotulo(false,{listaServicoAdicional:[]},true).rotuloParaConferencia,false)});
test('095 efetivamente gravado continua bloqueado se não declarado',()=>assert.equal(decidirRotulo(false,{listaServicoAdicional:[{codigoServicoAdicional:'095'}]}).estado,'DIVERGENTE'));
test('risco declarado com lista ausente e registro inexistente permanecem pendentes',()=>{assert.equal(decidirRotulo(true,{}).estado,'PENDENTE');assert.equal(decidirRotulo(false,null).estado,'PENDENTE');assert.equal(decidirRotulo(null,{}).estado,'PENDENTE')});
test('listas explícitas coerentes são confirmadas nas duas direções',()=>{assert.equal(decidirRotulo(false,{listaServicoAdicional:[]}).estado,'CONFIRMADA');assert.equal(decidirRotulo(true,{listaServicoAdicional:[{codigoServicoAdicional:95}]}).estado,'CONFIRMADA')});
test('servidor exige modo de conferência e preserva bloqueio de divergência antes do PDF',()=>{const s=fs.readFileSync('lib/integracoes/documentos-correios.js','utf8');assert.ok(s.indexOf("if(impedimentos.length)return res.status(409)")<s.lastIndexOf('await emitirRotulo(ids,p.tipoRotulo)'));assert.match(s,/revisao&&p.conferirPdf!==/);assert.match(s,/X-Correios-Aereo-Status/)});
