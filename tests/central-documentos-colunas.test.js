'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../central-documentos.js'),'utf8');
const f=new Function(source.slice(source.indexOf('function colName('),source.indexOf('function sheetView('))+';return {interval:cdColumnInterval,ref:cdColumnRef}')();
test('exclusão da coluna C conserva referências de títulos e desloca D/E',()=>{assert.equal(f.ref('A1:E1',3,false),'A1:D1');assert.equal(f.ref('D3',3,false),'C3');assert.equal(f.ref('E3',3,false),'D3');assert.equal(f.ref('C139',3,false),null);assert.equal(f.ref('A187:E187',3,false),'A187:D187');assert.equal(f.ref('F1:G1',3,false),'E1:F1')});
test('inserção de coluna desloca referências sem perder mesclagens',()=>{assert.equal(f.ref('A1:D1',3,true),'A1:E1');assert.equal(f.ref('C1',3,true),'D1');assert.equal(f.ref('B1',3,true),'B1');assert.equal(f.ref('C1:C2',3,false),null);assert.throws(()=>f.interval(16384,16384,3,true))});
