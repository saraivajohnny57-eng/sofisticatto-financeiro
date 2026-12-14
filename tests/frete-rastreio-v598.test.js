const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const c=fs.readFileSync(require.resolve('../cotacoes.js'),'utf8'),i=fs.readFileSync(require.resolve('../index.html'),'utf8');
const h=new Function('document',c+';return {freteVincularCodigosV598,freteCarregarCodigosV598,freteTextoRastreioV598,freteFiltrarRelacaoV597}')({addEventListener(){}});
test('vínculo exato, vários volumes, cancelados, duplicados e códigos inválidos',()=>{
 const rows=[{id:'q1',transportadoraId:'t1',transportadora:'Correios'},{id:'q2',transportadoraId:'t1',transportadora:'Correios'},{id:'q3',transportadoraId:'t2',transportadora:'Rodonaves'}];
 const a=(id,cotacao_id,extra={})=>({id,cotacao_id,transportadora_id:'t1',status:'coletado',...extra});
 const coletas=[a('a1','q1',{pre:{prepostagens:[{codigoObjeto:'AP123456789BR'},{codigoObjeto:'AP123456780BR'},{codigoObjeto:'AP123456781BR',statusCorreios:'CANCELADO'}]},protocolo_rastreio:'AP123456789BR',canceladas:[{codigoObjeto:'AP123456782BR'}]}),a('a2','q1',{protocolo_rastreio:'AP123456783BR',status:'cancelado'}),a('a3','q1',{transportadora_id:'t2',protocolo_rastreio:'AP123456784BR'}),a('a4','q2',{protocolo_rastreio:'04000'}),a('a5','q3',{transportadora_id:'t2',protocolo_rastreio:'AP123456785BR'})];
 const t=(coleta,code,extra={})=>({coleta_agendamento_id:coleta,transportadora_id:'t1',sentido:'saida',status:'em_transito',protocolo_rastreio:code,...extra});
 h.freteVincularCodigosV598(rows,coletas,[t('a1','AP123456789BR'),t('a1','AP123456782BR'),t('a1','AP123456786BR'),t('a1','AP123456787BR',{status:'cancelado'}),t('a4','AP123456788BR',{sentido:'entrada'}),t('a1','AP123456788BR',{transportadora_id:'t2'}),t('outro','AP123456788BR')]);
 assert.deepEqual(rows[0].rastreios,['AP123456789BR','AP123456780BR','AP123456786BR']);assert.deepEqual(rows[1].rastreios,[]);assert.deepEqual(rows[2].rastreios,[]);assert.equal(h.freteTextoRastreioV598(rows[1]),'—');assert.equal(h.freteTextoRastreioV598({rastreiosIndisponiveis:true}),'Não consultado');assert.equal(h.freteFiltrarRelacaoV597(rows,'','AP123456786BR').length,1);
});
test('somente leitura em lotes e nenhuma consulta quando não há Correios',async()=>{
 let calls=[];const db={from(table){calls.push(table);const q={select(){return q},in(field,ids){calls.push([field,ids]);return q},order(){return q},range:async()=>({data:table==='coleta_agendamentos'?[{id:'a',cotacao_id:'q',transportadora_id:'t',protocolo_rastreio:'AP123456789BR'}]:[]})};return q}};
 await h.freteCarregarCodigosV598(db,[{id:'x',transportadora:'Rodonaves'}]);assert.equal(calls.length,0);
 const rows=[{id:'q',transportadora:'Correios',transportadoraId:'t'}];await h.freteCarregarCodigosV598(db,rows);assert.deepEqual(rows[0].rastreios,['AP123456789BR']);assert.equal(calls[0],'coleta_agendamentos');assert.equal(calls[2],'logistica_rastreamentos');assert.deepEqual(calls[3],['coleta_agendamento_id',['a']]);assert.ok(i.includes('<th>Rastreio Correios</th>'));assert.ok(c.includes("'Rastreio Correios','Valor'"));
});
