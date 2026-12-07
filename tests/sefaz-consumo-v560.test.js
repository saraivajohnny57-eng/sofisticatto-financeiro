'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{budget,inGap,nextAfterSuccess,WINDOW}=require('../lib/integracoes/sefaz-consumo-v560');
const now=Date.parse('2026-12-07T18:00:00Z'),iso=n=>new Date(n).toISOString();
test('teto compartilhado e expiração deslizante',()=>{const h=Array.from({length:10},(_,i)=>iso(now-i*1000));assert.equal(budget(h,now).remaining,0);assert.equal(budget(h,now+WINDOW).remaining,10);assert.equal(budget(h.slice(0,9),now).remaining,1)});
test('falha fechada se histórico inválido',()=>{assert.throws(()=>budget(null,now));assert.throws(()=>budget(['x'],now));assert.throws(()=>budget([iso(now+100000)],now))});
test('somente lacuna real de NSU',()=>{const c={ultimo_nsu:'000000000107327',sincronizacao_nsu:{nsu:'000000000107358'}};assert.equal(inGap(c,'000000000107329'),true);assert.equal(inGap(c,c.ultimo_nsu),false);assert.equal(inGap(c,'000000000107359'),false);assert.equal(inGap({},'000000000107329'),false)});
test('intervalo breve apenas enquanto há saldo',()=>{assert.equal(nextAfterSuccess([iso(now)],now),iso(now+5000));assert.equal(nextAfterSuccess(Array(10).fill(iso(now)),now),iso(now+WINDOW))});
