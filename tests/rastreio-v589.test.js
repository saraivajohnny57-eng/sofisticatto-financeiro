const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function checks(h,r,assert){
 const base={sentido:'saida',coleta_agendamento_id:'a',transportadora_id:'t',frete_transportadoras:{nome:'Rodonaves'}},a={id:'a',cliente_id:'c',transportadora_id:'t'},clientes=[{id:'c',vendedora_id:'v'}];
 assert(h.rastVinculoColetaV589(base,a,clientes).vendedora_id==='v');
 assert(h.rastVinculoColetaV589({...base,vendedora_id:'manual'},a,clientes).vendedora_id===undefined);
 assert(h.rastVinculoColetaV589({...base,cliente_id:'outro'},a,clientes)===null);
 assert(h.rastVinculoColetaV589(base,{...a,transportadora_id:'outra'},clientes)===null);
 assert(h.rastVinculoColetaV589({...base,sentido:'entrada'},a,clientes)===null);
 assert(h.rastPrevisaoListaV589({...base,consulta_api:{retorno:{ExpectedDeliveryDays:4,NewDateSchedule:'0001-01-01T00:00:00'}}}).texto.startsWith('4 dia'));
 assert(h.rastPrevisaoListaV589({...base,previsao_entrega:'2026-12-24'}).dia==='2026-12-24');
 assert(h.rastDataOficialV589('2026-02-31')==='');
 assert(r.previsaoRodonavesV589({NewDateSchedule:'0001-01-01T00:00:00',DeliveryForecast:'2026-12-24'})==='2026-12-24');
 assert(r.previsaoRodonavesV589({ExpectedDeliveryDays:3,NewDateSchedule:'0001-01-01T00:00:00'})===null);
 assert(r.prazoRodonavesV589({ExpectedDeliveryDays:3})===3);
 assert(r.prazoRodonavesV589({ExpectedDeliveryDays:-1})===null);
}
test('V589: vínculo por coleta, prazo oficial e datas válidas',()=>{
 const c=fs.readFileSync(require.resolve('../coletas.js'),'utf8'),r=fs.readFileSync(require.resolve('../lib/integracoes/_rodonaves-tracking.js'),'utf8');
 const h=new Function(c.slice(c.indexOf('/* V589 — dados oficiais'))+';return {rastDataOficialV589,rastPrevisaoListaV589,rastVinculoColetaV589}')();
 const m=new Function(r.slice(r.indexOf('function previsaoRodonavesV589'),r.indexOf('function interpretarRastreio'))+';return {previsaoRodonavesV589,prazoRodonavesV589}')();
 checks(h,m,assert.ok);
});