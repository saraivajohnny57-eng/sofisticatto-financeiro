'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function verificar(h,assert){
 const item={id:'PR1',codigoObjeto:'AP889633502BR',listaServicoAdicional:[{codigoServicoAdicional:'095'}]};
 assert(h.registroExato(item,'PR1','AP889633502BR'));
 assert(!h.registroExato(item,'PR2','AP889633502BR'));
 assert(!h.registroExato(item,'PR1','AP889541908BR'));
 assert(!h.registroExato({id:'PR1'},'PR1','AP889633502BR'));
 assert(h.registroExato({idPrePostagem:'PR1',objeto:{codigo:'AP889633502BR'}},'PR1','AP889633502BR'));
 assert(!h.registroExato({remetente:{id:'PR1'},codigoObjeto:'AP889633502BR'},'PR1','AP889633502BR'));
 assert(h.registroExato(item,'PR1',''));
 assert(h.expectativa({idPrePostagem:'PR1',codigoObjeto:'AP889633502BR'},'PR1').codigoObjeto==='AP889633502BR');
 assert(h.expectativa({idPrePostagem:'PR1',codigoObjeto:'AP889633502BR',prepostagens:[{idPrePostagem:'PR2',codigoObjeto:'AP889541908BR'}]},'PR2').codigoObjeto==='AP889541908BR');
 assert(h.decidirRotulo(false,item).estado==='DIVERGENTE');
 assert(h.decidirRotulo(false,{id:'PR1'},true).estado==='DIVERGENTE');
 assert(h.decidirRotulo(false,{id:'PR1',listaServicoAdicional:[]},true).estado==='DIVERGENTE');
 assert(h.decidirRotulo(true,item).estado==='CONFIRMADA');
 assert(h.decidirRotulo(false,{id:'PR1'}).estado==='SEM_095_INFORMADO');
 assert(h.codigo095(undefined)===null);
 return 15;
}
test('V582: identidade do objeto e preservação da restrição',()=>assert.equal(verificar(require('../lib/integracoes/correios-aereo-v577'),assert.ok),15));
test('consultas de criação e impressão usam identidade exata',()=>{assert.match(fs.readFileSync('lib/integracoes/criar-prepostagem-correios.js','utf8'),/registroExato\(x,alvoId,alvoCodigo\)/);assert.match(fs.readFileSync('lib/integracoes/documentos-correios.js','utf8'),/registroExato\(x,id,local.codigoObjeto\)/)});
