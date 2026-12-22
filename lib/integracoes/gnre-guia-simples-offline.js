'use strict';
// Geração OFFLINE de TDadosGNRE 2.00. A aceitação pela SEFAZ exige
// validação XSD e regras tributárias estaduais adicionais.
const { cnpjValido, cpfValido } = require('./gnre-documento-fiscal');
function texto(v, nome, re) {
  const s = String(v == null ? '' : v);
  if (!re.test(s)) throw new TypeError('Campo GNRE inválido: ' + nome);
  return s;
}
function validarData(valor,nome) {
  const s=texto(valor,nome,/^\d{4}-\d{2}-\d{2}$/);
  const d=new Date(s+'T00:00:00Z');
  if(Number.isNaN(d.valueOf())||d.toISOString().slice(0,10)!==s)throw new TypeError('Data GNRE invalida: '+nome);
  return s;
}
function xmlSeguro(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
function cnpjDoContribuinte(valor) {
  const s = texto(valor, 'CNPJ', /^[0-9]{14}$/);
  if (!cnpjValido(s)) throw new TypeError('CNPJ do contribuinte com dígito verificador inválido');
  return s;
}

function cpfDoContribuinte(valor) {
  const s = texto(valor, 'CPF', /^[0-9]{11}$/);
  if (!cpfValido(s)) throw new TypeError('CPF do contribuinte com dígito verificador inválido');
  return s;
}

function guiaSimples({ ufFavorecida, receita, detalhamentoReceita = null, valorPrincipal, dataVencimento,
  dataPagamento = null, convenio = null, valorFecp = null, tipoValor = null, tipoGnre = '0',
  contribuinte, documentoOrigem, tipoDocumentoOrigem, referencia = null,
  contribuinteDestinatario = null, camposExtras = null }) {
  const uf = texto(ufFavorecida, 'ufFavorecida', /^(AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO)$/);
  const tipo = texto(tipoGnre, 'tipoGnre', /^0$/);
  const cod = texto(receita, 'receita', /^[0-9]{6}$/);
  // O detalhe e opcional no XSD, mas pode ser obrigatorio pela configuracao da receita/UF.
  // Nao inferir o codigo: deve vir da consulta ConfigUF fiscal validada.
  const detalheXml = detalhamentoReceita == null ? '' :
    '<detalhamentoReceita>' + texto(detalhamentoReceita, 'detalhamentoReceita', /^[0-9]{6}$/) + '</detalhamentoReceita>';
  const valor = texto(valorPrincipal, 'valorPrincipal', /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/);
  const data = validarData(dataVencimento,'dataVencimento');
  const pagamento = dataPagamento==null?null:validarData(dataPagamento,'dataPagamento');
  // ConfigUF exigeConvenio: N=nao exigido, S=opcional, O=obrigatorio.
  // ConfigUF MG 24/11/2026: 100102=S (opcional); 100129=O (obrigatorio).
  const conv=convenio==null||String(convenio).trim()===''?null:
    texto(convenio,'convenio',/^[^\x00-\x1f]{1,30}$/u).trim();
  // Codigo de valor do XSD v2.00: 11=principal ICMS; 12=principal FCP.
  const tipoPadrao=['100129','100137'].includes(cod)?'12':'11';
  const tipoValorFinal=tipoValor==null?tipoPadrao:texto(tipoValor,'tipoValor',/^(11|12)$/);
  // MG/100102 e MG/100129: ConfigUF consultada em producao em 24/11/2026.
  // Regras especificas prevalecem sobre conjecturas de homologacoes anteriores.
  if(uf==='MG'&&(cod==='100102'||cod==='100129')){
    const context='MG/'+cod;
    if(detalhamentoReceita!=null)
      throw new TypeError(context+' nao exige detalhamento de receita. Omitir campo.');
    if(!contribuinte||typeof contribuinte!=='object'||Array.isArray(contribuinte))
      throw new TypeError(context+' exige contribuinteEmitente');
    if(!pagamento)throw new TypeError(context+' exige dataPagamento');
    const esperado=cod==='100129'?'12':'11';
    if(tipoValorFinal!==esperado)throw new TypeError(context+' exige valor principal tipo '+esperado);
    if(cod==='100102'){
      if(tipoDocumentoOrigem!=='10'||!documentoOrigem)
        throw new TypeError(context+' exige documentoOrigem tipo 10 (nota fiscal)');
      if(referencia!=null)
        throw new TypeError(context+' nao exige referencia: omita o campo.');
    } else {
      if(documentoOrigem!=null||tipoDocumentoOrigem!=null)
        throw new TypeError(context+' nao exige documentoOrigem: omita o campo');
      if(!referencia||!referencia.periodo||!referencia.mes||!referencia.ano)
        throw new TypeError(context+' exige periodo de referencia validado');
      if(!conv)throw new TypeError(context+' exige convenio/protocolo confirmado, nao inventar');
    }
    for(const campo of ['endereco','municipio','uf','cep'])
      if(!contribuinte[campo])throw new TypeError(context+' exige endereco do contribuinte: '+campo);
  }
  let xmlContribuinte = '';
  if (contribuinte != null) {
    if (typeof contribuinte !== 'object' || Array.isArray(contribuinte)) throw new TypeError('Contribuinte inválido');
    const temCnpj = contribuinte.cnpj != null;
    const temCpf = contribuinte.cpf != null;
    if (temCnpj === temCpf) throw new TypeError('Informe CPF ou CNPJ do contribuinte, não ambos');
    const id = temCnpj
      ? '<CNPJ>' + cnpjDoContribuinte(contribuinte.cnpj) + '</CNPJ>'
      : '<CPF>' + cpfDoContribuinte(contribuinte.cpf) + '</CPF>';
    let razao = '';
    if (contribuinte.razaoSocial != null) {
      const nome = texto(contribuinte.razaoSocial, 'razaoSocial', /^.{1,60}$/u);
      razao = '<razaoSocial>' + xmlSeguro(nome) + '</razaoSocial>';
    }
    const camposEndereco=[
      ['endereco', /^.{1,60}$/u, true],
      ['municipio', /^[0-9]{5}$/, false],
      ['uf', /^(AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO)$/, false],
      ['cep', /^[0-9]{8}$/, false],
      ['telefone', /^[0-9]{6,11}$/, false]
    ];
    let enderecoXml='';
    for(const [campo, formato, escape] of camposEndereco){
      if(contribuinte[campo]!=null){
        const value=texto(contribuinte[campo],campo,formato);
        enderecoXml+='<'+campo+'>'+(escape?xmlSeguro(value):value)+'</'+campo+'>';
      }
    }
    xmlContribuinte = '<contribuinteEmitente><identificacao>' + id + '</identificacao>' + razao + enderecoXml + '</contribuinteEmitente>';
  }
  let xmlDocumento = '';
  if (documentoOrigem != null || tipoDocumentoOrigem != null) {
    const numero = texto(documentoOrigem, 'documentoOrigem', /^(?:[0-9]{1,18}|[0-9]{2}BR[0-9]{11}|[0-9]{6}[A-Z0-9]{12}[0-9]{26})$/);
    const tipoDoc = texto(tipoDocumentoOrigem, 'tipoDocumentoOrigem', /^[0-9]{2}$/);
    xmlDocumento = '<documentoOrigem tipo="' + tipoDoc + '">' + numero + '</documentoOrigem>';
  }

  let referenciaXml='';
  if(referencia!=null){
    if(typeof referencia!=='object'||Array.isArray(referencia))throw new TypeError('Referencia GNRE invalida');
    const periodo=texto(referencia.periodo,'referencia.periodo',/^[0-5]$/);
    const mes=texto(referencia.mes,'referencia.mes',/^(0[1-9]|1[0-2])$/);
    const ano=texto(referencia.ano,'referencia.ano',/^(19|20)[0-9]{2}$/);
    referenciaXml='<referencia><periodo>'+periodo+'</periodo><mes>'+mes+'</mes><ano>'+ano+'</ano></referencia>';
  }
  let destinatarioXml='';
  if(contribuinteDestinatario!=null){
    const d=contribuinteDestinatario;
    if(typeof d!=='object'||Array.isArray(d))throw new TypeError('Destinatario GNRE invalido');
    const temCpf=d.cpf!=null,temCnpj=d.cnpj!=null;
    if(temCpf===temCnpj)throw new TypeError('Informe apenas CPF ou CNPJ do destinatario GNRE');
    const id=temCpf?'<CPF>'+cpfDoContribuinte(d.cpf)+'</CPF>':'<CNPJ>'+cnpjDoContribuinte(d.cnpj)+'</CNPJ>';
    const nome=texto(d.razaoSocial,'razaoSocial destinatario',/^.{1,60}$/u);
    const municipio=texto(d.municipio,'municipio destinatario',/^[0-9]{5}$/);
    destinatarioXml='<contribuinteDestinatario><identificacao>'+id+'</identificacao><razaoSocial>'
     +xmlSeguro(nome)+'</razaoSocial><municipio>'+municipio+'</municipio></contribuinteDestinatario>';
  }
  let extrasXml='';
  if(camposExtras!=null){
    if(!Array.isArray(camposExtras)||camposExtras.length>5)throw new TypeError('Campos GNRE adicionais invalidos');
    const entries=camposExtras.map(x=>{
      if(uf==='RJ'&&cod==='100102'){
        if(x?.codigo!=='117'||camposExtras.length!==1||tipoDocumentoOrigem!=='24'||!/^\d{44}$/.test(documentoOrigem))throw new TypeError('RJ exige chave NF-e e data de emissão');
        return '<campoExtra><codigo>117</codigo><valor>'+validarData(x.valor,'emissao')+'</valor></campoExtra>';
      }
      const esperado=uf==='SE'&&['100102','100129'].includes(cod)?'77':'101';
      if(x?.codigo!==esperado)throw new TypeError('Campo adicional nao autorizado para esta UF/receita');
      const chave=texto(x.valor,'chaveNfe',/^[0-9]{44}$/);
      return '<campoExtra><codigo>'+esperado+'</codigo><valor>'+chave+'</valor></campoExtra>';
    }).join('');
    extrasXml=entries?'<camposExtras>'+entries+'</camposExtras>':'';
  }
  let totalGuia=valor, xmlFecp='';
  if(valorFecp!=null){
    if(uf!=='RJ'||cod!=='100102'||tipoValorFinal!=='11'||!camposExtras?.length||
       !/^(0|[1-9][0-9]{0,9})\.\d{2}$/.test(valorFecp)||Number(valorFecp)<=0)
      throw new TypeError('FECP combinado inválido');
    totalGuia=((Math.round(Number(valor)*100)+Math.round(Number(valorFecp)*100))/100).toFixed(2);
    xmlFecp='<valor tipo="12">'+valorFecp+'</valor>';
  }
  return '<TDadosGNRE versao="2.00"><ufFavorecida>' + uf
    + '</ufFavorecida><tipoGnre>' + tipo
    + '</tipoGnre>' + xmlContribuinte + '<itensGNRE><item><receita>' + cod
    + '</receita>' + detalheXml + xmlDocumento + referenciaXml + '<dataVencimento>' + data
    + '</dataVencimento><valor tipo="' + tipoValorFinal + '">' + valor
    + '</valor>' + xmlFecp + (conv?'<convenio>'+xmlSeguro(conv)+'</convenio>':'') + destinatarioXml + extrasXml
    + '</item></itensGNRE><valorGNRE>' + totalGuia + '</valorGNRE>'
    + (pagamento?'<dataPagamento>'+pagamento+'</dataPagamento>':'') + '</TDadosGNRE>';
}
module.exports = { guiaSimples };
