'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const s=fs.readFileSync(require('node:path').join(__dirname,'../central-documentos.js'),'utf8');
const h=new Function(s.slice(s.indexOf('function colName('),s.indexOf('function sheetView('))+';return {bounds:cdMergeBounds,addr:cdMergeAddress,clip:cdMergeClip,header:cdMergeHeaderRows,at:cdMergeAt,intersects:cdMergeIntersects}')();
test('mesclagem normaliza seleção e recorta a área visível',()=>{const m=h.bounds('D1:A1');assert.equal(h.addr(m),'A1:D1');assert.deepEqual(h.clip(m,1,30,2,4),[[1,2],[1,4]]);assert.equal(h.clip(m,2,30,1,4),null);assert.equal(h.at([m],1,4),m);assert.equal(h.at([m],2,4),undefined);assert.equal(h.intersects(m,h.bounds('D1:D2')),true);assert.equal(h.intersects(m,h.bounds('A2:D2')),false)});
test('impressão mantém cabeçalho completo e não corta mesclagem vertical entre grupos',()=>{assert.equal(h.header([h.bounds('A1:D1')],1,303,1,4,2),2);assert.equal(h.header([h.bounds('A2:A4')],1,303,1,4,2),4);assert.equal(h.header([h.bounds('A1:A303')],1,303,1,4,1),0)});
