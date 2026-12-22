'use strict';
// Leitura conservadora do retorno do lote GNRE. Recepcao 100 e processamento
// 402 NAO comprovam por si so a existencia de uma guia individual autorizada.
// O diagnostico exposto ao administrador NAO contem recibo, XML, PDF ou chave NF-e.
const {validarRecibo}=require('./gnre-contrato');
const MAX_BYTES=6*1024*1024;
function textoTag(xml,nome){
 const re=new RegExp('<(?:[A-Za-z_][\\w.-]*:)?'+nome+'(?:\\s[^>]*)?>\\s*([\\s\\S]*?)\\s*<\\/(?:[A-Za-z_][\\w.-]*:)?'+nome+'\\s*>','i');
 const m=String(xml||'').match(re);return m?m[1].trim():null;
}
function blocos(xml,nome){
 const re=new RegExp('<(?:[A-Za-z_][\\w.-]*:)?'+nome+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?'+nome+'\\s*>','gi');
 return [...String(xml||'').matchAll(re)].map(m=>m[1]);
}
function tipoResultado(texto,guias){
 if(guias.length)return 'xml_guias';
 if(texto===null)return 'ausente';
 if(!texto.trim())return 'vazio';
 if(/&lt;(?:[A-Za-z_][\w.-]*:)?guia(?:\s|&gt;)/i.test(texto))return 'xml_escapado';
 if(/<(?:[A-Za-z_][\w.-]*:)?guia(?:\s|>)/i.test(texto))return 'xml_guia_nao_extraida';
 if(/^[A-Za-z0-9+/=\s]{256,}$/.test(texto)&&/[+/=]/.test(texto))return 'possivel_base64';
 return 'texto_ou_formato_legado';
}
function normalizarResultadoLote(conteudo){
 if(conteudo===null)return {texto:null,formato:'ausente'};
 const original=String(conteudo).trim();
 if(!original)return {texto:'',formato:'vazio'};
 let s=original,formato='xml';
 if(s.startsWith('<![CDATA[')&&s.endsWith(']]>')){
  s=s.slice(9,-3).trim();formato='cdata';
 }
 if(/&lt;(?:\?xml|[A-Za-z_])/i.test(s)){
  s=s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
   .replace(/&apos;/g,"'").replace(/&amp;/g,'&');
  formato='xml_escapado';
 }
 if(!/<(?:[A-Za-z_][\w.-]*:)?(?:guia|pdfGuias)(?:\s|>)/i.test(s) &&
   /^[A-Za-z0-9+/\s]+={0,2}$/.test(s)&&s.replace(/\s+/g,'').length>=128&&s.length<4200000){
  const decoded=Buffer.from(s.replace(/\s+/g,''),'base64').toString('utf8');
  if(/^\s*(?:<\?xml[^>]*>\s*)?<[A-Za-z_]/.test(decoded)){
   s=decoded;formato='xml_base64';
  }
 }
 if(Buffer.byteLength(s,'utf8')>MAX_BYTES||/<!DOCTYPE|<!ENTITY/i.test(s)){
  return {texto:null,formato:'conteudo_inseguro_ou_excessivo'};
 }
 return {texto:s,formato};
}

function extrairCorpoResultado(xml){
 let corpo=textoTag(xml,'TResultLote_GNRE');
 if(corpo!==null)return corpo;
 const dados=textoTag(xml,'gnreDadosMsg');
 if(dados===null)return null;
 const normalizado=normalizarResultadoLote(dados);
 return normalizado.texto?textoTag(normalizado.texto,'TResultLote_GNRE'):null;
}

function principalRJ(xml,tipo){
 const valores=[...xml.matchAll(/<(?:[\w.-]+:)?valor\b[^>]*\btipo=["'](11|12)["'][^>]*>\s*([0-9]+(?:\.\d{1,2})?)\s*<\/(?:[\w.-]+:)?valor>/gi)].filter(m=>m[1]===tipo);
 return valores.length===1?Number(valores[0][2]).toFixed(2):null;
}
function valorPrincipalGuia(xml){
 const v1=textoTag(xml,'c06_valorPrincipal');
 if(v1!==null)return v1;
 const receita=textoTag(xml,'c02_receita')||textoTag(xml,'receita');
 // FCP tem tipo 12. DIFAL usa tipo 11. Nunca atribuir ao FCP um valor de ICMS.
 const tipo=['100129','100137'].includes(receita)?'12':'11';
 const re=new RegExp('<(?:[A-Za-z_][\\w.-]*:)?valor\\b[^>]*\\btipo=["\\x27]'+tipo+
  '["\\x27][^>]*>\\s*([0-9]+(?:\\.[0-9]{2})?)\\s*<\\/(?:[A-Za-z_][\\w.-]*:)?valor>','i');
 const m=String(xml||'').match(re);
 return m?m[1]:null;
}

function interpretarRetorno(xml,reciboEsperado,opcoes={}){
 // A consulta antiga continua restrita a homologacao por padrao.
 // Produção exige selecao explicita do ambiente esperado, nunca autodeteccao.
 const ambienteEsperado=String(opcoes?.ambienteEsperado??'2');
 if(!['1','2'].includes(ambienteEsperado))throw new TypeError('Ambiente GNRE invalido');
 if(typeof xml!=='string'||Buffer.byteLength(xml,'utf8')>MAX_BYTES||/<!DOCTYPE|<!ENTITY/i.test(xml))
  throw new TypeError('XML GNRE inseguro ou muito grande');
 const corpo=extrairCorpoResultado(xml);
 if(corpo===null)return {ok:false,estado:'retorno_nao_reconhecido',guias:[],guia_confirmada:false};
 if(textoTag(corpo,'ambiente')!==ambienteEsperado)
  return {ok:false,estado:ambienteEsperado==='1'?'ambiente_producao_nao_confirmado':'ambiente_homologacao_nao_confirmado',guias:[],guia_confirmada:false};
 const recibo=textoTag(corpo,'numeroRecibo');
 if(recibo && validarRecibo(recibo)!==validarRecibo(reciboEsperado))
  return {ok:false,estado:'recibo_divergente',guias:[],guia_confirmada:false};
 const processo=textoTag(corpo,'situacaoProcess');
 const codigo=processo?textoTag(processo,'codigo'):null;
 const descricao=processo?textoTag(processo,'descricao'):null;
 if(!/^\d{3}$/.test(String(codigo||'')))
  return {ok:false,estado:'situacao_processamento_nao_confirmada',codigo:null,guias:[],guia_confirmada:false};
 const resultado=textoTag(corpo,'resultado');
 const conteudo=normalizarResultadoLote(resultado);
 const blocosGuia=conteudo.texto!==null?blocos(conteudo.texto,'guia'):[];
 // GNRE v2.17 (lote_gnre_result_v2.00.xsd): PDF unico do lote fica em resultado/pdfGuias,
 // distinto dos dados de cada guia. Para evitar associacao indevida, somente uma guia por PDF.
 const pdfRaw=conteudo.texto!==null?textoTag(conteudo.texto,'pdfGuias'):null;
 const pdfLote=typeof pdfRaw==='string'?pdfRaw.replace(/[\r\n\t ]+/g,''):null;
 const pdfUnico=blocosGuia.length===1&&typeof pdfLote==='string'&&
  /^[A-Za-z0-9+/]+={0,2}$/.test(pdfLote)&&pdfLote.length<=3000000&&pdfLote.length>=28?
  pdfLote:null;
 const pdfBuffer=pdfUnico?Buffer.from(pdfUnico,'base64'):null;
 const pdfLoteValido=Boolean(pdfBuffer&&pdfBuffer.length>20&&pdfBuffer.length<=2200000&&
  pdfBuffer.subarray(0,5).toString('ascii')==='%PDF-');
 const guias=blocosGuia.slice(0,200).map(g=>{
  const situacao=textoTag(g,'situacaoGuia');
  const pdf=pdfLoteValido&&situacao==='0'?pdfUnico:null;
  return {
   situacao,
   documento_origem:textoTag(g,'documentoOrigem')||textoTag(g,'c04_docOrigem'),
   numero_controle:textoTag(g,'c38_numeroControle')||textoTag(g,'numeroControle')||textoTag(g,'nossoNumero'),
   receita:textoTag(g,'c02_receita')||textoTag(g,'receita'),
   uf:textoTag(g,'c01_UfFavorecida')||textoTag(g,'ufFavorecida'),
   valor:valorPrincipalGuia(g),
   ...((textoTag(g,'ufFavorecida')||textoTag(g,'c01_UfFavorecida'))==='RJ'?{difal_rj:principalRJ(g,'11'),fecp_rj:principalRJ(g,'12')} : {}),
   linha_digitavel:textoTag(g,'linhaDigitavel'),
   codigo_barras:textoTag(g,'codigoBarras'),
   pdf_base64:pdf,
   rejeicoes:blocos(g,'motivo').slice(0,10).map(m=>({
     codigo:textoTag(m,'codigo'),descricao:textoTag(m,'descricao'),campo:textoTag(m,'campo')
   }))
  };
 });
 const codigoProcessado=codigo==='402';
 const guiaConfirmada=codigoProcessado&&guias.length===1&&guias[0].situacao==='0';
 const loteCompletoConfirmado=codigoProcessado&&guias.length>0&&guias.every(g=>g.situacao==='0');
 const diagnostico={
  formato_resultado:conteudo.formato,
  formato_original:tipoResultado(resultado,blocosGuia),
  resultado_presente:resultado!==null,
  resultado_bytes:resultado===null?0:Buffer.byteLength(resultado,'utf8'),
  guias_identificadas:guias.length,
  pdf_guias_presente:Boolean(pdfLote),pdf_unico_validado:pdfLoteValido,
  arquivo_pagamento_presente:Boolean(textoTag(corpo,'arquivoPagamento')),
  codigo_processamento:codigo
 };
 let estado;
 if(codigo==='400'||codigo==='401')estado='lote_aguardando_processamento';
 else if(codigo==='403')estado='lote_com_pendencias';
 else if(codigoProcessado&&!guias.length)estado='lote_processado_sem_guias_identificadas';
 else if(codigoProcessado&&guiaConfirmada)estado='guia_individual_processada';
 else if(codigoProcessado&&guias.length)estado='guias_com_situacoes_a_conferir';
 else estado='consulta_rejeitada_ou_erro';
 return {
  ok:['400','401','402','403'].includes(codigo),
  ambiente_confirmado:ambienteEsperado==='1'?'producao':'homologacao',
  estado,codigo,descricao,guias,guia_confirmada:guiaConfirmada,
  lote_completo_confirmado:loteCompletoConfirmado,
  diagnostico,
  aviso:codigoProcessado&&!guias.length?
   'O lote foi processado (402), mas nenhuma guia individual foi identificada no retorno. NAO retransmitir; verificar formato do resultado e comprovante oficial.':
   'Recepcao/processamento do lote nao comprova pagamento ou emissao em producao.'
 };
}
module.exports={principalRJ,interpretarRetorno,textoTag,blocos,valorPrincipalGuia,tipoResultado,normalizarResultadoLote};
