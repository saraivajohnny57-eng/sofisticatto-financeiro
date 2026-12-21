'use strict';
const {dataBradesco}=require('./conferencia-v627');
const URL_LISTA='https://openapi.bradesco.com.br/boleto/cobranca-lista/v1/listar';
const DIA=86400000;
const local=ms=>new Date(ms-3*3600000).toISOString().slice(0,10);
const numeroData=iso=>Number(iso.split('-').reverse().join(''));
const nn=v=>/^\d{1,11}$/.test(String(v))&&Number(v)>0?String(v).padStart(11,'0'):'';
const inteiro=v=>/^\d+$/.test(String(v))&&Number.isSafeInteger(+v)?Number(v):null;
const cents=v=>/^\d+(\.\d{1,2})?$/.test(String(v))?Math.round(Number(v)*100):null;
function periodo(agora){return {de:local(agora-60*DIA),ate:local(agora-DIA)}}
function montar(b,janela){
 const dig=v=>String(v||'').replace(/\D/g,'');
 const c=dig(b.cnpj),ag=dig(b.agencia),ct=dig(b.conta),produto=Number(dig(b.carteira||b.produto));
 if(c.length!==14||!produto||!ag||ag.length>4||!ct||ct.length>7)throw Error('Revise os dados do contrato Bradesco para consultar liquidações.');
 return {cpfCnpj:{cpfCnpj:+c.slice(0,8),filial:+c.slice(8,12),controle:+c.slice(12)},produto,
  negociacao:Number(ag.padStart(4,'0')+ct.padStart(7,'0')),dataMovimentoDe:0,dataMovimentoAte:0,
  dataPagamentoDe:numeroData(janela.de),dataPagamentoAte:numeroData(janela.ate),
  origemPagamento:0,valorTituloDe:0,valorTituloAte:0,paginaAnterior:0};
}
// Uma lista por contrato, compartilhada apenas no processo atual. Sem credenciais ou nomes em cache.
let cache=null;
async function listar(body,post){
 const itens=[],paginas=new Set();
 let pagina=0,total=null,recebidos=0;
 for(let i=0;i<50;i++){
  if(paginas.has(pagina))throw Error('Página repetida na lista de pagamentos.');
  paginas.add(pagina);
  const r=await post(URL_LISTA,{...body,paginaAnterior:pagina}),d=r.data||{};
  if(r.http_status!==200||Number(d.status)!==200){
   const codigo=JSON.stringify(d).match(/CBTT\d{4}/)?.[0];
   throw Error('Lista de liquidações indisponível (HTTP '+Number(r.http_status)+(codigo?' • '+codigo:'')+'). Verifique a habilitação no Bradesco.');
  }
  const rows=d.titulos??d.Titulos,mais=String(d.indMaisPagina??d.indicadorMaisPaginas??d.IndicadorMaisPaginas??'').trim().toUpperCase();
  const qtd=inteiro(d.qtdeTitulos);
  if(!Array.isArray(rows)||!['S','N'].includes(mais)||qtd===null||total!==null&&total!==qtd||
     d.qtdeOcorr!=null&&inteiro(d.qtdeOcorr)!==rows.length)throw Error('Resposta incompleta na consulta de liquidações.');
  total=qtd;recebidos+=rows.length;
  for(const x of rows){
   if(!nn(x?.nossoNumero)){
    if(x&&['2','7'].includes(String(x.tipoRegistro)))continue;
    throw Error('Registro sem identificação na lista. Histórico preservado.');
   }
   const {nossoNumero,seuNumero,dataVencimento,dataPagamento,valorTitulo,valorPagamento,tipoRegistro,numeroSequenciaTitulo,numeroSequenciaPagamento}=x;
   itens.push({nossoNumero,seuNumero,dataVencimento,dataPagamento,valorTitulo,valorPagamento,tipoRegistro,numeroSequenciaTitulo,numeroSequenciaPagamento});
  }
  if(mais==='N'){
   if(total!==recebidos)throw Error('Total de liquidações divergente. Histórico preservado.');
   return itens;
  }
  pagina=inteiro(d.pagina??d.Pagina);
  if(!pagina||!rows.length)throw Error('Paginação bancária incompleta.');
 }
 throw Error('Limite de páginas atingido. Histórico preservado.');
}
async function obterLista(body,post){
 const chave=JSON.stringify(body);
 if(cache?.chave===chave&&cache.ate>Date.now())return cache.resultado;
 const resultado=listar(body,post);
 cache={chave,ate:Date.now()+300000,resultado};
 try{
  const itens=await resultado;
  if(cache?.resultado===resultado)cache={chave,ate:cache.ate,resultado:itens};
  return itens;
 }catch(e){if(cache?.resultado===resultado)cache=null;throw e}
}
function documento(x){
 const nf=String(x.numero_nf||'').trim().toUpperCase(),n=inteiro(x.parcela_numero),total=inteiro(x.parcela_total);
 if(!nf||!n||!total||n>total||n>99)return '';
 const suf='-'+String(n).padStart(2,'0');
 const ref=total===1||nf.endsWith(suf)?nf:nf+suf;
 return /^[A-Z0-9-]{1,10}$/.test(ref)?ref:'';
}
// Aceita também o formato gerado por seuNumeroBradescoOperacional.
// Nunca normalizar o retorno bancário nem adivinhar uma parcela ou uma base truncada.
function correspondeDocumento(x,recebido){
 const ref=String(recebido||'').trim().toUpperCase();
 if(!ref)return false;
 if(documento(x)===ref)return true;
 const nf=String(x.numero_nf||'').trim(),n=inteiro(x.parcela_numero),total=inteiro(x.parcela_total);
 if(!n||!total||n>total||total>99||!/[A-Za-z0-9]/.test(nf))return false;
 if(total>1&&/-\d{1,3}$/.test(nf))return false;
 const base=nf.replace(/[^A-Za-z0-9]/g,'').toUpperCase();
 const suf=total===1?'':'-'+String(n).padStart(2,'0');
 return base.length+suf.length<=10&&base+suf===ref;
}
// Exceções históricas só confirmam registros já pagos. Nunca autorizam um PATCH.
function antigo(x,t){
 const base=String(x.numero_nf||'').trim().toUpperCase(),n=inteiro(x.parcela_numero),total=inteiro(x.parcela_total);
 return total>1&&total<=99&&n>0&&n<=total&&/^[A-Z0-9]{1,8}$/.test(base)&&
  base+String(n).padStart(2,'0')===String(t.seuNumero||'').trim().toUpperCase();
}
async function verificarHistorico(x,t,rest){
 const pago=inteiro(t.valorPagamento),valor=inteiro(t.valorTitulo),data=dataBradesco(t.dataPagamento);
 if(!x.atualizado_em||!pago||pago!==cents(x.bradesco_valor_pago)||!data)return null;
 const campos=['snumero','codStatus','valMoeda','vlrPagto','valAbat','dtPagto','dataVencto']
  .map(k=>k.toLowerCase()+':banco_resposta->titulo->>'+k).join(',');
 const query='?banco=eq.bradesco&status=eq.pago&id=eq.'+encodeURIComponent(x.id)+
  '&atualizado_em=eq.'+encodeURIComponent(x.atualizado_em)+'&select=id,nosso_numero,'+campos;
 const rows=await rest('cobrancas_bancarias',{query});
 const h=rows?.[0];
 if(rows?.length!==1||!h||h.id!==x.id||nn(h.nosso_numero)!==nn(t.nossoNumero)||
    String(h.codstatus)!=='61'||String(h.snumero||'').trim().toUpperCase()!==String(t.seuNumero).trim().toUpperCase()||
    inteiro(h.valmoeda)!==valor||cents(h.vlrpagto)!==pago||dataBradesco(h.dtpagto)!==data||
    dataBradesco(h.datavencto)!==x.vencimento)return null;
 const abat=inteiro(h.valabat);
 if(abat===null||pago+abat!==valor)return null;
 return {data,original:valor/100,abatimento:abat/100,valor:pago/100,documento:String(h.snumero).trim()};
}
function conferir(x,t,janela,detalhe=null){
 const historico=x.status==='pago'&&detalhe;
 if(!(correspondeDocumento(x,t.seuNumero)||historico&&antigo(x,t))||
    !nn(x.nosso_numero)||nn(x.nosso_numero)!==nn(t.nossoNumero))return 'Documento ou parcela divergente.';
 if(dataBradesco(t.dataVencimento)!==x.vencimento||!x.vencimento)return 'Vencimento divergente.';
 const valor=inteiro(t.valorTitulo),pago=inteiro(t.valorPagamento),data=dataBradesco(t.dataPagamento);
 if(!valor||valor!==cents(x.valor))return 'Valor nominal divergente.';
 if(!pago)return 'Lista sem valor de pagamento válido. Histórico preservado.';
 if(pago<valor&&!(historico&&pago+cents(detalhe.abatimento)===valor))
  return 'Lista com valor inferior ao nominal. Diferença de R$ '+((valor-pago)/100).toFixed(2).replace('.',',')+'. Verifique abatimento, desconto ou pagamento parcial.';
 if(!data||data<janela.de||data>janela.ate||!Number.isFinite(Date.parse(x.emitido_em))||data<local(Date.parse(x.emitido_em)))return 'Data de pagamento incompatível.';
 if(String(t.tipoRegistro)!=='1')return 'Origem de liquidação para revisão.';
 if(x.status==='cancelado')return 'Liquidação em título cancelado.';
 if(x.status==='pago'){
  if(x.bradesco_data_pagamento&&data!==x.bradesco_data_pagamento||Number(x.bradesco_valor_pago)>0&&pago!==cents(x.bradesco_valor_pago))return 'Pagamento diferente do histórico.';
  return null;
 }
 if(!['aberto','vencido'].includes(x.status)||Number(x.bradesco_valor_pago)>0||x.bradesco_data_pagamento)return 'Situação anterior exige revisão.';
 return {data,valor:pago/100};
}
async function conciliar({banco,post,rest,id,consulta,agora=Date.now()}){
 if(consulta!==undefined){
  const {de,ate}=consulta||{};
  const valida=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  if(!valida(de)||!valida(ate)||ate<de||ate>=local(agora)||Date.parse(ate)-Date.parse(de)>=60*DIA)throw Error('Informe até 60 dias de pagamentos, com término até ontem.');
  const rows=await obterLista(montar(banco,{de,ate}),post);
  const itens=rows.map(t=>({nosso:nn(t.nossoNumero),documento:String(t.seuNumero??'').slice(0,60),data:dataBradesco(t.dataPagamento),valor:inteiro(t.valorPagamento)})).filter(x=>x.data>=de&&x.data<=ate);
  return {somente_leitura:true,de,ate,itens,fora:rows.length-itens.length};
 }
 const janela=periodo(agora);
 const itens=await obterLista(montar(banco,janela),post);
 const saida={...janela,recebidos:itens.length,conciliados:[],divergencias:[],conferidos:0};
 const carteira=[];
 for(let off=0;;off+=500){
  const rows=await rest('cobrancas_bancarias',{query:'?banco=eq.bradesco&nosso_numero=not.is.null&select=id,numero_nf,parcela_numero,parcela_total,nosso_numero,valor,vencimento,status,emitido_em,bradesco_data_pagamento,bradesco_valor_pago,atualizado_em&order=id.asc&limit=500&offset='+off});
  if(!Array.isArray(rows)||off>=20000)throw Error('Carteira local incompleta.');
  carteira.push(...rows);
  if(rows.length<500)break;
 }
 const agrupar=lista=>{
  const map=new Map();
  for(const x of lista){const k=nn(x.nosso_numero??x.nossoNumero);if(!k)continue;if(!map.has(k))map.set(k,[]);map.get(k).push(x)}
  return map;
 };
 const pagos=agrupar(itens),locais=agrupar(carteira);
 for(const x of carteira){
  if(id&&x.id!==id)continue;
  const k=nn(x.nosso_numero),ts=pagos.get(k);
  if(!ts)continue;
  const ref={id:x.id,numero_nf:x.numero_nf,parcela_numero:x.parcela_numero,parcela_total:x.parcela_total,nosso_numero:x.nosso_numero,status_anterior:x.status};
  const alerta=erro=>saida.divergencias.push({...ref,erro});
  if(ts.length!==1||locais.get(k).length!==1){alerta('Mais de um registro para o Nosso Número.');continue}
  const t=ts[0];
  let res=conferir(x,t,janela);
  if(x.status==='pago'&&typeof res==='string'&&
     (antigo(x,t)||correspondeDocumento(x,t.seuNumero)&&inteiro(t.valorPagamento)<inteiro(t.valorTitulo))){
   try{
    const detalhe=await verificarHistorico(x,t,rest);
    if(detalhe){
     // Reaplicar todas as regras de identidade, datas, histórico e origem, com
     // equivalência documental e abatimento comprovados pelo detalhe salvo.
     const validado=conferir(x,t,janela,detalhe);
     if(validado===null){
      (saida.detalhes??=[]).push({...ref,...detalhe});
      res=null;
     }else res=validado;
    }
   }catch{res='Não foi possível conferir o detalhe bancário salvo. Histórico preservado.'}
  }
  if(typeof res==='string'){alerta(res);continue}
  if(!res){
   saida.conferidos++;
   if(x.status==='pago')(saida.idsConfirmados??=[]).push(x.id);
   continue;
  }
  if(!x.atualizado_em){alerta('Registro sem versão para conferência.');continue}
  const hoje=new Date(agora).toISOString();
  // Atualização local condicional. Mantém o indicador de desconto e os campos de crédito.
  try{
   const query='?banco=eq.bradesco&id=eq.'+encodeURIComponent(x.id)+'&status=eq.'+x.status+'&nosso_numero=eq.'+encodeURIComponent(x.nosso_numero)+'&atualizado_em=eq.'+encodeURIComponent(x.atualizado_em)+'&select=id';
   const anterior=await rest('cobrancas_bancarias',{query:query.replace('&select=id','&select=id,banco_resposta')});
   if(anterior?.length!==1||anterior[0].id!==x.id){alerta('Registro modificado. Recarregue o histórico.');continue}
   const rows=await rest('cobrancas_bancarias',{method:'PATCH',query,body:{status:'pago',bradesco_status_detalhe:'PAGO • LISTA DE LIQUIDAÇÕES',
    bradesco_data_pagamento:res.data,bradesco_valor_pago:res.valor,bradesco_ultima_consulta:hoje,atualizado_em:hoje,
    banco_resposta:{retornoAnterior:anterior[0].banco_resposta??null,liquidacaoV628:t,consultado_em:hoje,origem:'cobranca-lista'}}});
   if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==x.id){alerta('Cadastro mudou. Recarregue o histórico.');continue}
   saida.conciliados.push({...ref,...res});
  }catch{alerta('Gravação local não confirmada. Recarregue o histórico.')}
 }
 return saida;
}
module.exports={conciliar,conferir,montar,periodo,listar};
