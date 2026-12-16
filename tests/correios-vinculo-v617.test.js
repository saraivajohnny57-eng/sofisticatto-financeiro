'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const portal=require('../lib/portal/secure'),api=require('../lib/integracoes/_correios');
const chave='0'.repeat(20)+'55001'+'000000123'+'0'.repeat(10);
const alvo={nf:'123',nome:'JOSE TESTE',cep:'12345678',chave,volumes:1};
const obj={id:'obj1',codigoObjeto:'AA123456789BR',chaveNFe:chave,numeroNotaFiscal:'00123',destinatario:{nome:'José Teste',endereco:{cep:'12345-678'}}};
const lista=async({status})=>({itens:status==='PREPOSTADO'?[obj]:[]});
api.listarPrepostagens=lista;
const {buscar,comparar,executar}=require('../lib/integracoes/correios-vinculo-v617');
test('chave e dados normalizados sem usar remetente',()=>{
 const c=comparar({...obj,remetente:{nome:'Outro'}},alvo,'PREPOSTADO');
 assert.ok(c.chaveOk&&c.cepOk&&c.nfOk&&c.nomeOk&&!c.motivo);
 assert.equal(comparar({...obj,chaveNFe:'9'+chave.slice(1)},alvo),null);
 assert.ok(comparar({...obj,destinatario:{cep:'00000000'}},alvo).motivo);
});
test('nome e CEP sozinhos não autorizam vínculo, código confirmado permite conferir',()=>{
 const x={...obj,chaveNFe:null,numeroNotaFiscal:null};
 assert.ok(comparar(x,alvo).motivo);
 assert.equal(comparar(x,{...alvo,codigo:x.codigoObjeto}).motivo,'');
 assert.ok(comparar({...x,destinatario:{nome:'José Teste'}},alvo).motivo);
});
test('consulta paginada, objetos distintos, cancelados e repetidos',async()=>{
 const r=await buscar(alvo,async({page})=>({content:page?[{...obj,id:'2',codigoObjeto:'AB123456789BR'}]:[obj,{...obj,id:'3',status:'CANCELADO'}],totalPages:2}));
 assert.deepEqual(r.map(c=>c.id),['obj1','2']);
});
test('não tratar falha ou formato desconhecido como lista vazia',async()=>{
 await assert.rejects(buscar(alvo,async()=>({})));
 await assert.rejects(buscar(alvo,async()=>{throw Error('offline')}));
 assert.deepEqual(await buscar(alvo,async()=>({itens:[]})),[]);
});
test('somente seleção explícita, autenticada, vigente e exclusiva grava uma vez',async()=>{
 const a={id:'1',cliente_nome:'José Teste',dados:{transportadora_nome:'Correios',chave_nfe:chave,cep_destino:'12345678',itens_nfe_v580:{original:true}}};
 let patch,duplicado=false;
 portal.activeUser=async()=>({tipo:'financeiro',id:1});
 portal.db=async(url,opts)=>({json:async()=>{
   if(opts){assert.match(decodeURIComponent(url),/idPrePostagem=is.null/);patch=JSON.parse(opts.body);return [{id:'1'}];}
   return url.includes('neq.')?(duplicado?[{id:'2'}]:[]):[a];
 }});
 const req={method:'POST',headers:{},body:{coletaId:'1'}};
 assert.equal((await executar(req)).candidatos.length,1);
 req.body.selecao=[{id:'2',codigoObjeto:obj.codigoObjeto}];
 await assert.rejects(executar(req));
 req.body.selecao[0].id=obj.id;duplicado=true;
 await assert.rejects(executar(req));duplicado=false;
 a.volumes=2;await assert.rejects(executar(req));a.volumes=1;
 assert.equal(patch,undefined);
 const {pre}=await executar(req);
 assert.equal(pre.origem,'correios_externa');assert.equal(pre.restricaoAereaConfirmada,undefined);
 assert.equal(patch.protocolo_rastreio,obj.codigoObjeto);
 assert.deepEqual(patch.dados.itens_nfe_v580,a.dados.itens_nfe_v580);
 a.dados=patch.dados;await assert.rejects(executar(req));
 portal.activeUser=async()=>null;await assert.rejects(executar(req),/administrador/);
});
