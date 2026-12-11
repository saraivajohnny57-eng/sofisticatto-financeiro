'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function verificarV583(h,assert){
 const base={cienteObjetoNaoProibido:'1'};
 const a=h.adicionaisDeclaradosV583;
 const v=h.validarEnvioV583;
 function falha(fn){try{fn();return false}catch(e){return e.httpStatus===422}}
 const checks=[
 a(undefined,false).length===0,
 a([],false).length===0,
 a(undefined,true)[0].codigoServicoAdicional==='095',
 a([{codigoServicoAdicional:95},{codigoServicoAdicional:'095'}],true).length===1,
 a([{codigoServicoAdicional:'001'}],false)[0].codigoServicoAdicional==='001',
 falha(()=>a([{codigoServicoAdicional:95}],false)),
 falha(()=>a('095',false)),
 falha(()=>a([],null)),
 falha(()=>a([{codigoServicoAdicional:'abc095'}],true)),
 v(base,false).codigo095Enviado===false,
 v({...base,listaServicoAdicional:[{codigoServicoAdicional:'095'}]},true).codigo095Enviado===true,
 falha(()=>v({...base,listaServicoAdicional:[{codigoServicoAdicional:'095'}]},false)),
 falha(()=>v(base,true)),
 falha(()=>v({...base,listaServicoAdicional:[]},false)),
 falha(()=>v({...base,cienteObjetoNaoProibido:'0'},false)),
 falha(()=>v({...base,listaServicoAdicional:[{codigoServicoAdicional:'095'},{codigoServicoAdicional:'095'}]},true)),
 h.decidirRotulo(false,{listaServicoAdicional:[{codigoServicoAdicional:'095'}]}).estado==='DIVERGENTE',
 h.decidirRotulo(true,{listaServicoAdicional:[{codigoServicoAdicional:'095'}]}).estado==='CONFIRMADA'
 ];checks.forEach(assert);return checks.length;
}
test('V583: declaração transmitida sem alteração e divergência oficial preservada',()=>assert.equal(verificarV583(require('../lib/integracoes/correios-aereo-v577'),assert.ok),18));
test('cada envio valida o corpo efetivo e a escolha ocorre depois dos itens',()=>{const s=fs.readFileSync('lib/integracoes/criar-prepostagem-correios.js','utf8');assert.match(s,/validarEnvioV583\(JSON.parse\(corpo\),riscoConfirmado\)/);assert.match(s,/body:corpo/);for(const p of ['p','pSemTelefone','p2'])assert.ok(s.includes('await postPre('+p+',restricaoAereaConfirmada)'));const c=fs.readFileSync('coletas.js','utf8');assert.ok(c.indexOf('const escolha=await perguntarRestricaoAereaCorreios(resumoV583)')>c.indexOf('itensPorVolumeV580.push(itens)'));});
