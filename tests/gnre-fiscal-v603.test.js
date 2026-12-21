'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const m=require('../gnre-fiscal-v603');
const n={chave:'1'.repeat(44),chaveProtocolo:'1'.repeat(44),statusAutorizacao:'100',ambienteNfe:'1',ambienteProtocolo:'1',tipoOperacao:'1',destinoOperacao:'2',finalidade:'1',ufOrigem:'GO',ufDestino:'MG',consumidorFinal:'0',indIeDest:'1',valorDifal:'0.00',valorFcp:'0.00',difalAusente:true,fcpAusente:true,valorSt:'0.00',valorFcpSt:'0.00'};
test('NF 51352 não vira DIFAL ou zero confirmado',()=>{let r=m.classificar(n);assert.equal(r.total,null);assert.equal(r.receitas.length,0);assert.equal(r.pendente,true);assert.ok(r.avisos[0].includes('Não aplicar DIFAL'));r=m.classificar({...n,valorSt:'30.00'});assert.equal(r.receitas[0].receita,'100099');assert.equal(r.receitas[0].habilitada,false)});
test('DIFAL e FCP separados, limites por UF e XML',()=>{const a={...n,consumidorFinal:'1',indIeDest:'9',valorDifal:'60.00',valorFcp:'20.00',difalAusente:false,fcpAusente:false};let r=m.classificar(a);assert.equal(r.total,8000);assert.equal(r.receitas[0].habilitada,true);assert.equal(r.receitas[1].habilitada,false);r=m.classificar({...a,ufDestino:'SE'});assert.ok(r.receitas.every(x=>x.habilitada));assert.ok(m.classificar({...a,ufDestino:'PA'}).receitas.every(x=>!x.habilitada));assert.equal(m.classificar({...a,fcpAusente:true}).total,null);assert.equal(m.classificar({...a,statusAutorizacao:'101'}).receitas.length,0)});
test('estimativa não repete valor antigo nem presume ST/FCP',()=>{const a={aliquota_interna:.18,aliquota_interestadual:.12,fcp:.02};assert.equal(m.estimar(980.55,a,['100102']),5883);assert.equal(m.estimar(980.55,a,['100102','100129']),7844);assert.equal(m.estimar(980.55,a,['100099']),null);assert.equal(m.estimar(980.55,{...a,fcp:null},['100102']),null)});
test('histórico só de guias emitidas da última NF',()=>{const a={chave_nfe:'1'.repeat(44),ambiente:'producao',situacao:'emitida',numero_guia:'1',numero_nfe:'10',criado_em:'2026-12-10',receita:'100102'};const r=m.agruparHistorico([a,{...a,receita:'100129'},{...a,chave_nfe:'2'.repeat(44),criado_em:'2026-12-14',situacao:'rejeitada'}]);assert.deepEqual(r.receitas,['100102','100129']);assert.equal(r.nf,'10')});
test('lote duplo para após falha e nunca repete',async()=>{const a=['100102','100129'].map(receita=>({nfe:{ufDestino:'SE',chave:'1'.repeat(44)},receita,hash:'h'}));let calls=0;let r=await m.transmitirDuas(a,async()=>{calls++;return {ok:false,estado:'resultado_incerto'}});assert.equal(calls,1);assert.equal(r.length,1);calls=0;r=await m.transmitirDuas(a,async()=>{calls++;return {ok:true,estado:'lote_recebido'}});assert.equal(calls,2);assert.ok(r.every(x=>x.ok))});

const {historico,combinar}=require('../lib/integracoes/gnre-fiscal-v603');
const {PDFDocument}=require('pdf-lib');
test('histórico filtra documento e UF, legado é apenas sugestão',async()=>{
 const row={id:1,chave_nfe:'1'.repeat(44),ambiente:'producao',situacao:'emitida',numero_guia:'123',numero_nfe:'10',criado_em:'2026-12-14',receita:'100102',uf_favorecida:'MG'};
 let calls=[];const s=async(t,o)=>{calls.push([t,decodeURIComponent(o.query)]);return [row]};
 let h=await historico('12345678901','MG',s);assert.equal(h.origem,'arquivo_confirmado');assert.equal(calls.length,1);assert.ok(calls[0][1].includes('eq.12345678901'));assert.ok(calls[0][1].includes('eq.MG'));
 calls=[];h=await historico('12345678901','MG',async(t,o)=>{calls.push(t);return calls.length===1?[]:calls.length===2?[{numero_nf:'10',cpf_cnpj_destino:'12345678901',uf_destino:'MG'}]:[row]});assert.equal(h.origem,'vinculo_indireto_cotacao');assert.equal(calls.length,3);
});
test('PDF duplo preserva páginas e exige duas guias distintas emitidas',async()=>{
 const key='1'.repeat(44),docs=[];
 for(const size of [[595,842],[600,840]]){const d=await PDFDocument.create();d.addPage(size);docs.push(Buffer.from(await d.save()).toString('base64'))}
 const rows=['100102','100129'].map((receita,i)=>({id:i+1,chave_nfe:key,uf_favorecida:'SE',ambiente:'producao',situacao:'emitida',numero_guia:String(i+1),receita}));
 let calls=0;const pdf=await combinar(key,'SE',async()=>{calls++;return calls===1?rows:[{pdf_base64:docs[calls-2]}]});
 const d=await PDFDocument.load(pdf);assert.equal(d.getPageCount(),2);assert.deepEqual(d.getPages().map(x=>[x.getWidth(),x.getHeight()]),[[595,842],[600,840]]);
 await assert.rejects(combinar(key,'SE',async()=>[rows[0]]),/duas guias/);
 await assert.rejects(combinar(key,'SE',async()=>[rows[0],{...rows[1],chave_nfe:'2'.repeat(44)}]),/duas guias/);
});

// V604: cenário sintético de revenda MG, sem dados de cliente.
test('MG revenda: triagem por item não libera ST, FEM nem DIFAL',()=>{const itens=['33049910','33049910','33049910','33049910','33049910','33049910','34013000','33069000','33072090'].map((ncm,i)=>({item:String(i+1),ncm,cest:'',descricao:i===4?'FILTRO SOLAR':'COSMETICO',cfop:'6101'}));const r=m.classificar({...n,dataEmissao:'2026-12-15',itens});assert.equal(r.total,null);assert.equal(r.pendente,true);assert.equal(r.receitas.length,0);assert.ok(r.avisos.some(x=>x.includes('9 de 9')));assert.ok(r.avisos.some(x=>x.includes('preparação solar')));assert.ok(r.avisos.some(x=>x.includes('destinatário mineiro')));assert.ok(r.avisos.some(x=>x.includes('Não aplicar 2%')));assert.ok(!m.classificar({...n,ufDestino:'PA',itens}).avisos.some(x=>x.includes('destinatário mineiro')));});

test('cotação aproveita DIFAL com FCP omitido sem liberar emissão ou confirmar o total',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const ctx=vm.createContext({document:{addEventListener(){}}});
 ctx.window=ctx;
 vm.runInContext(fs.readFileSync(require.resolve('../cotacoes.js'),'utf8'),ctx);
 const resultado=m.classificar({...n,ufDestino:'RJ',consumidorFinal:'1',indIeDest:'9',valorDifal:'42.04',difalAusente:false});
 const total=campos=>({getElementsByTagName(tag){return tag in campos?[{textContent:campos[tag]}]:[]}});
 const dados={vICMSUFDest:'42.04',vST:'0.00'};
 const estimar=ctx.freteEstimativaParcialXml;
 assert.equal(estimar(resultado,total(dados)),4204);
 assert.equal(resultado.total,null);
 assert.equal(resultado.pendente,true);
 assert.equal(resultado.receitas[0].habilitada,false);
 for(const extra of [{vFCPUFDest:'inválido'},{vST:'3.00'},{vFCPST:'1.00'}]){
   assert.equal(estimar(resultado,total({...dados,...extra})),null);
 }
 assert.equal(estimar({...resultado,total:4300},total(dados)),null);
 assert.equal(estimar({...resultado,receitas:[]},total(dados)),null);
});
