const test=require('node:test'),assert=require('node:assert/strict');
const h=require('../lib/integracoes/cancelar-prepostagem-correios')._test;
const id='PR12345678901234',codigo='AP901599877BR',alvo={id,codigo};
test('alvos exatos, remessa única e status fechado',()=>{
 assert.deepEqual(h.alvos({idPrePostagem:id,codigoObjeto:codigo}),alvo);
 assert.throws(()=>h.alvos({idPrePostagem:id+',PR2'}));
 assert.throws(()=>h.preUnica({dados:{prepostagem_correios:{idPrePostagem:id,codigoObjeto:codigo,quantidadeVolumes:2}}},alvo));
 assert.throws(()=>h.preUnica({coletado_em:'2026-12-14',dados:{prepostagem_correios:{idPrePostagem:id,codigoObjeto:codigo}}},alvo));
});
test('DELETE único e confirmação oficial; nunca repetir objeto cancelado',async()=>{
 let estado='PREPOSTADO',deletes=0;
 const io={apiComToken:async(url,opts)=>{if(opts.method==='DELETE'){deletes++;estado='CANCELADO';return {}}return {items:[{id,codigoObjeto:codigo,status:estado}]}},listarPrepostagens:async()=>({items:[]})};
 const r=await h.executarCancelamento(alvo,io);assert.equal(r.status,'CANCELADO');assert.equal(deletes,1);
 await h.executarCancelamento(alvo,io);assert.equal(deletes,1);
 estado='POSTADO';await assert.rejects(()=>h.executarCancelamento(alvo,io));assert.equal(deletes,1);
});
