'use strict';
const dia=86400000;
function dataBR(valor){
 if(!valor)return '';
 const s=String(valor);
 if(!/^20\d\d-\d\d-\d\d/.test(s)||!Number.isFinite(Date.parse(s)))return '';
 return s.length===10?s:new Date(Date.parse(s)-3*3600000).toISOString().slice(0,10);
}
function preservar(banco,x,agora=Date.now()){
 const bb=banco==='bb',det=String(x[banco+'_status_detalhe']||'').trim().toUpperCase();
 const consulta=dataBR(x[banco+'_ultima_consulta']);
 if(!consulta||consulta>dataBR(new Date(agora).toISOString()))return '';
 if(x.status==='cancelado'&&(bb?Number(x.bb_codigo_estado)===7&&det.startsWith('BAIXADO'):det==='CONFORME SEU PEDIDO'))return 'cancelados';
 if(x.status!=='pago'||!(Number(x.valor)>0))return '';
 if(!(Number(x[banco+'_valor_pago'])>=Number(x.valor))){
  if(bb||String(x.cod)!=='61'||det!=='PAGO')return '';
  const original=require('./conferencia-v627').dataBradesco(x.pagamento_original);
  const cents=v=>/^\d+(\.\d{1,2})?$/.test(String(v))?Math.round(Number(v)*100):0;
  const pago=cents(x.liquidado);
  if(!original||original>consulta||x.bradesco_data_pagamento&&original!==x.bradesco_data_pagamento||
     !pago||pago!==cents(x.bradesco_valor_pago)||!/^\d+$/.test(String(x.abat))||!(+x.abat>0)||
     pago+Number(x.abat)!==cents(x.valor)||Number(x.nominal)!==cents(x.valor))return '';
 }
 if(bb?Number(x.bb_codigo_estado)!==6||!det.startsWith('LIQUIDADO')||det.includes('PARCIAL'):!['PAGO','PAGO NO DIA','PAGO • LISTA DE LIQUIDAÇÕES'].includes(det))return '';
 const data=bb?x.bb_data_credito:x.bradesco_data_pagamento||require('./conferencia-v627').dataBradesco(x.pagamento_original);
 if(!bb&&data&&data>consulta)return '';
 if(!bb&&det==='PAGO • LISTA DE LIQUIDAÇÕES'&&dataBR(data))return 'conciliados';
 if(consulta===dataBR(new Date(agora).toISOString())&&dataBR(data)&&dataBR(data)<=consulta&&
    (bb||det==='PAGO'&&String(x.cod)==='61'))return 'hoje';
 const referencia=data?dataBR(data):consulta;
 return referencia&&referencia<dataBR(new Date(agora-30*dia).toISOString())?'pagos':'';
}
async function planejar(banco,entrada,rest,agora=Date.now()){
 const bb=banco==='bb',completa=entrada.forcar===true;
 let campos='id,nosso_numero,status,valor,vencimento,'+(bb?'bb_codigo_estado,bb_status_detalhe,bb_data_credito,bb_valor_pago,bb_ultima_consulta':'linha_digitavel,codigo_barras,bradesco_status_detalhe,bradesco_data_pagamento,bradesco_valor_pago,bradesco_ultima_consulta,pagamento_original:banco_resposta->titulo->>dtPagto,abat:banco_resposta->titulo->>valAbat,nominal:banco_resposta->titulo->>valMoeda,liquidado:banco_resposta->titulo->>vlrPagto,cod:banco_resposta->titulo->>codStatus');
 const fila=[],preservados={pagos:0,cancelados:0};
 let offset=0,ignorados=0,arquivados=0;
 const semId={cancelados:0,pagos:0,verificar:0};
 const hoje=dataBR(new Date(agora).toISOString());
 for(;;){
  const ler=()=>rest('cobrancas_bancarias',{query:'?banco=eq.'+banco+'&select='+campos+'&order=created_at.asc,id.asc&limit=500&offset='+offset});
  let rows;
  try{rows=await ler()}catch(e){
   if(!campos.includes(',pagamento_original:')||!/json|select|operator|column|schema|parse/i.test(String(e.message)))throw e;
   campos=campos.split(',pagamento_original:')[0];
   rows=await ler();
  }
  if(!Array.isArray(rows))throw new Error('Supabase não retornou a lista de títulos.');
  for(const x of rows){
   if(!String(x.nosso_numero||'').trim()&&(bb||!(x.linha_digitavel||x.codigo_barras))){
    ignorados++;
    semId[x.status==='cancelado'?'cancelados':x.status==='pago'?'pagos':'verificar']++;
    continue;
   }
   const prova=preservar(banco,x,agora);
   const consulta=dataBR(x[banco+'_ultima_consulta']);
   const data=prova==='cancelados'?consulta:dataBR(bb?x.bb_data_credito:x.bradesco_data_pagamento||require('./conferencia-v627').dataBradesco(x.pagamento_original));
   const antigo=prova&&data&&data<=consulta&&data<dataBR(new Date(agora-30*dia).toISOString());
   if(antigo)arquivados++;
   if(entrada.arquivados===true&&!antigo)continue;
   const motivo=!completa&&entrada.arquivados!==true&&prova;
   if(motivo){preservados[motivo]=(preservados[motivo]||0)+1;continue;}
   const venc=x.vencimento||'9999-12-31';
   const prioridade=x.status==='vencido'||(x.status==='aberto'&&venc<hoje)?0:['pago','cancelado'].includes(x.status)?2:1;
   fila.push({id:String(x.id),prioridade,venc});
  }
  offset+=rows.length;
  if(rows.length<500)break;
  if(offset>=20000)throw new Error('Carteira acima do limite de segurança para um único plano.');
 }
 fila.sort((a,b)=>a.prioridade-b.prioridade||a.venc.localeCompare(b.venc));
 const ids=fila.map(x=>x.id);
 return {modo:'planejar',somente_leitura:true,completa,arquivados,ids,quantidade:ids.length,sem_identificador:ignorados,sem_id_por_status:semId,total_registros:offset,preservados};
}
module.exports={preservar,planejar};
