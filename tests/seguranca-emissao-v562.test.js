'use strict';
const test=require('node:test'),a=require('node:assert/strict'),r=require('../seguranca-emissao-v562');
test('valor e referências de teste, com validação de parcelas',()=>{a.ok(r.motivo(0.01,['POC2911A']));a.ok(r.motivo(500,['BRADESCO-POC2911A']));a.equal(r.motivo(1500,['51380'],[{valor:500,vencimento:'2026-12-09'},{valor:1000,vencimento:'2027-01-09'}]),'');a.ok(r.motivo(100,['123'],[{valor:99,vencimento:'2026-12-09'}]));a.ok(r.motivo(100,['123'],[{valor:100,vencimento:'2026-02-30'}]));});
test('mesma regra BB e Bradesco, inclusive piloto',()=>{a.ok(r.motivoBanco('bb',{valorOriginal:0.01,numeroTituloBeneficiario:'123',dataVencimento:'2026-12-09'},'emitir-boleto'));a.ok(r.motivoBanco('bradesco',{valor:100,seuNumero:'POC1',vencimento:'2026-12-09'},'emitir-cobranca-producao-v248'));a.equal(r.motivoBanco('bb',{valorOriginal:100,numeroTituloBeneficiario:'123',dataVencimento:'2026-12-09'},'emitir-boleto'),'');a.ok(r.motivoBanco('bb',{valorOriginal:100,numeroTituloBeneficiario:'123',dataVencimento:'2026-12-09'},'emitir-piloto'));a.equal(r.restrito('banco'),true);a.equal(r.restrito('financeiro'),false);});

test('auditoria não confia em identidade enviada pelo navegador e falha fechada',async()=>{
 const fs=require('node:fs'),source=fs.readFileSync(require('node:path').join(__dirname,'../lib/portal/auditoria-bancaria-v562.js'),'utf8');
 let session=null,active=true,failWrite=false,calls=[];
 const auth={sameOrigin:()=>true,session:()=>session,db:async(path,opt)=>{if(path.includes('/usuarios?'))return{json:async()=>[{id:'U1',login:'Andrea',tipo:'banco',ativo:active}]};if(failWrite)throw Error('db indisponivel');calls.push({path,...opt});return{};}};
 const m={exports:{}};new Function('require','module',source)(p=>p==='./secure'?auth:p==='../../seguranca-emissao-v562'?r:require(p),m);
 const h=m.exports,req={method:'POST',body:{valorOriginal:123,numeroTituloBeneficiario:'51380',dataVencimento:'2026-12-09',usuario_login:'OUTRO'}};
 await a.rejects(()=>h.iniciar(req,'bb','emitir-boleto','producao'),e=>e.publicStatus===403);session={id:'U1',login:'Andrea',tipo:'banco'};active=false;await a.rejects(()=>h.iniciar(req,'bb','emitir-boleto','producao'),e=>e.publicStatus===403);active=true;failWrite=true;await a.rejects(()=>h.iniciar(req,'bb','emitir-boleto','producao'),e=>e.publicStatus===503);failWrite=false;
 const ok=await h.iniciar(req,'bb','emitir-boleto','producao');a.equal(JSON.parse(calls[0].body).usuario_login,'Andrea');a.equal(await h.finalizar(ok,'aceito',200,'123456'),true);
 req.body.valorOriginal=.01;await a.rejects(()=>h.iniciar(req,'bb','emitir-boleto','producao'),e=>e.publicStatus===422);a.equal(JSON.parse(calls[2].body).estado,'bloqueado');
});
