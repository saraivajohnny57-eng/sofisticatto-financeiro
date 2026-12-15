'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),m=require('../gnre-fiscal-v603');
const n={chave:'1'.repeat(44),chaveProtocolo:'1'.repeat(44),statusAutorizacao:'100',ambienteNfe:'1',ambienteProtocolo:'1',tipoOperacao:'1',destinoOperacao:'2',finalidade:'1',ufOrigem:'GO',ufDestino:'MG',consumidorFinal:'0',indIeDest:'1',dataEmissao:'2026-12-15',itens:[{item:'1',ncm:'33049910',descricao:'CREME',valor:'100.00',icmsProprio:'12.00'}]};
const row={item:'1',modo:'mva',base:'100.00',icms:'12.00',interna:'25',fem:'2',mva:'59.60',inter:'12',carga:'25',semPmpf:true,ajuste:true};
test('MVA ajustada e FEM separados, sem habilitar emissão',()=>{const r=m.simularMg(n,[row],true);assert.equal(r.itens[0].mvaAjustada,87.26);assert.equal(r.itens[0].base,18726);assert.equal(r.st,3482);assert.equal(r.fem,375);assert.equal(r.habilitada,false)});
test('PMPF prioritário utiliza base informada',()=>{const r=m.simularMg(n,[{...row,modo:'pmpf',base:'150.00',fem:'0'}],true);assert.equal(r.st,2550);assert.equal(r.fem,0)});
test('recusa sem confirmação, ausência de PMPF ou FEM',()=>{assert.throws(()=>m.simularMg(n,[row],false));assert.throws(()=>m.simularMg(n,[{...row,semPmpf:false}],true));assert.throws(()=>m.simularMg(n,[{...row,fem:''}],true))});
test('solar divergente, autorização e vigência',()=>{assert.throws(()=>m.simularMg({...n,itens:[{...n.itens[0],descricao:'FILTRO SOLAR'}]},[row],true),/NCM/);assert.equal(m.perfilMg({...n,statusAutorizacao:'101'}),null);assert.equal(m.perfilMg({...n,dataEmissao:'2027-01-01'}),null)});
test('FEM e ST não entram no emissor de DIFAL',()=>{const r=m.classificar({...n,difalAusente:true,fcpAusente:true,valorSt:'0.00',valorFcpSt:'0.00'});assert.equal(r.total,null);assert.equal(r.receitas.length,0)});
