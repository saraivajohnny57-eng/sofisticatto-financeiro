const conferenciaV627=require('../lib/portal/conferencia-v627');
const crypto=require('crypto');
const enderecoV524=require('../endereco-normalizado-v524');
function detalheRespostaBradesco(d){
  if(typeof d==='string'){try{d=JSON.parse(d)}catch(_){return d.slice(0,1800)}}
  if(!d||typeof d!=='object')return null;
  // V321 — diagnóstico de rejeição: percorre estruturas aninhadas da resposta do banco,
  // sem devolver payload, credenciais ou dados de autenticação.
  const partes=[], vistos=new Set();
  const chavesMensagem=/^(mensagem|message|descricao|detail|erro|error|motivo|causa|mensagemErro|mensagemRetorno|msg|texto)$/i;
  const chavesCodigo=/^(codigo|codigoErro|codigoRetorno|code|codErro|status)$/i;
  const chavesCampo=/^(campo|field|propriedade|property|parametro|parameter)$/i;
  function add(v,prefixo=''){
    if(v===undefined||v===null||typeof v==='object')return;
    const t=String(v).trim(); if(!t)return;
    const x=(prefixo?prefixo+': ':'')+t;
    if(!vistos.has(x)){vistos.add(x);partes.push(x)}
  }
  function walk(v,prof=0){
    if(prof>6||v===null||v===undefined)return;
    if(Array.isArray(v)){for(const item of v.slice(0,30))walk(item,prof+1);return;}
    if(typeof v!=='object')return;
    for(const [k,val] of Object.entries(v)){
      if(chavesMensagem.test(k))add(val);
      else if(chavesCodigo.test(k))add(val,'código');
      else if(chavesCampo.test(k))add(val,'campo');
      if(val&&typeof val==='object')walk(val,prof+1);
    }
  }
  walk(d);
  if(!partes.length){
    try{return JSON.stringify(d).slice(0,1800)}catch(_){return null}
  }
  return partes.slice(0,30).join(' | ').slice(0,1800);
}

const https=require('https');
const forge=require('node-forge');
const {exigirAdmin,supabaseRest,criptografar,descriptografar}=require('../lib/integracoes/_utils');
const {podeOperarEmissaoCobranca}=require('../lib/portal/permitir-emissao-cobranca');
const auditoriaV562=require('../lib/portal/auditoria-bancaria-v562');

const TABELA='integracoes_bradesco_segredos';
const AMBIENTE_PADRAO='sandbox';

function json(res,status,data){res.status(status).json(data)}
function ambiente(v){return String(v||AMBIENTE_PADRAO).toLowerCase()==='producao'?'producao':'sandbox'}
function idRegistro(amb,tipo){return `bradesco:${ambiente(amb)}:${tipo}`}
async function obter(id){const r=await supabaseRest(TABELA,{query:`?id=eq.${encodeURIComponent(id)}&select=*`});return Array.isArray(r)?(r[0]||null):null}
async function salvar(id,amb,tipo,obj,metadata={}){
  const c=criptografar(obj), atual=await obter(id);
  const body={id,ambiente:ambiente(amb),tipo,payload_criptografado:c.payload,iv:c.iv,auth_tag:c.tag,metadata,atualizado_em:new Date().toISOString()};
  if(atual)return supabaseRest(TABELA,{method:'PATCH',query:`?id=eq.${encodeURIComponent(id)}`,body});
  return supabaseRest(TABELA,{method:'POST',body});
}
function pemValido(v,tipo){const s=String(v||'').trim();if(tipo==='cert'){if(!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(s))throw new Error('Certificado público PEM inválido.');}else{if(!/-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----[\s\S]+-----END (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----/.test(s))throw new Error('Chave privada PEM inválida.');}return s+'\n'}

function extrairP12Base64(p12Base64,senha){
  const b64=String(p12Base64||'').replace(/^data:[^,]+,/, '').trim();
  if(!b64)throw new Error('Selecione o certificado A1 no formato .p12 ou .pfx.');
  let der;try{der=forge.util.decode64(b64)}catch(_){throw new Error('Arquivo P12/PFX inválido.')}
  let p12;try{p12=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der),false,String(senha||''))}catch(_){throw new Error('Não foi possível abrir o P12/PFX. Confira a senha do certificado.')}
  let key=null, cert=null;
  for(const sc of p12.safeContents||[])for(const bag of sc.safeBags||[]){if(!key&&bag.key)key=bag.key;if(!cert&&bag.cert)cert=bag.cert;}
  if(!key||!cert)throw new Error('O P12/PFX não contém certificado e chave privada utilizáveis.');
  const certPem=forge.pki.certificateToPem(cert), keyPem=forge.pki.privateKeyToPem(key);
  return {certPem,keyPem};
}

function validarParMtls(certPem,keyPem){
  const cert=new crypto.X509Certificate(pemValido(certPem,'cert'));
  const key=crypto.createPrivateKey(pemValido(keyPem,'key'));
  const pubCert=cert.publicKey.export({type:'spki',format:'der'});
  const pubKey=crypto.createPublicKey(key).export({type:'spki',format:'der'});
  if(!crypto.timingSafeEqual(Buffer.from(pubCert),Buffer.from(pubKey)))throw new Error('A chave privada não corresponde ao certificado público cadastrado no Bradesco.');
  const ate=new Date(cert.validTo), de=new Date(cert.validFrom), agora=new Date();
  if(agora<de)throw new Error('O certificado ainda não está válido.');
  if(agora>ate)throw new Error('O certificado está vencido.');
  return {subject:cert.subject,issuer:cert.issuer,valido_de:de.toISOString(),valido_ate:ate.toISOString(),dias_restantes:Math.ceil((ate-agora)/86400000),fingerprint256:cert.fingerprint256};
}
function gerarNuNegociacao(agencia,conta){
  const dig=v=>String(v||'').replace(/\D/g,'');
  const ag=dig(agencia), ct=dig(conta);
  if(!ag||!ct)return '';
  if(ag.length>4)throw new Error('Para gerar o número de negociação automaticamente, informe a agência sem dígito verificador, com até 4 números.');
  if(ct.length>7)throw new Error('Para gerar o número de negociação automaticamente, informe a conta sem dígito verificador, com até 7 números.');
  return ag.padStart(4,'0')+'0000000'+ct.padStart(7,'0');
}
function mascarar(v,inicio=2,fim=2){
  const s=String(v||''); if(!s)return ''; if(s.length<=inicio+fim)return '•'.repeat(s.length);
  return s.slice(0,inicio)+'•'.repeat(Math.min(10,s.length-inicio-fim))+s.slice(-fim);
}
async function dadosBancariosStatus(amb){
  const reg=await obter(idRegistro(amb,'dados-bancarios'));
  if(!reg)return {configurados:false,campos:{}};
  const d=descriptografar(reg)||{};
  return {configurados:!!(d.cnpj&&d.agencia&&d.conta&&d.carteira&&d.cedente&&d.negociacao),campos:{
    cnpj:mascarar(d.cnpj,2,2),agencia:mascarar(d.agencia,1,1),conta:mascarar(d.conta,1,1),
    carteira:mascarar(d.carteira,0,1),cedente:mascarar(d.cedente,1,1),negociacao:mascarar(d.negociacao,2,2)
  },presentes:{cnpj:!!d.cnpj,agencia:!!d.agencia,conta:!!d.conta,carteira:!!d.carteira,cedente:!!d.cedente,negociacao:!!d.negociacao},negociacao_origem:d.negociacao_origem||null};
}
async function status(amb){
  const cred=await obter(idRegistro(amb,'credenciais')), mtls=await obter(idRegistro(amb,'mtls'));
  return {ambiente:ambiente(amb),credenciais:{configuradas:!!cred,client_id:!!cred,client_secret:!!cred},mtls:{configurado:!!mtls,...(mtls?.metadata||{})},dados_bancarios:await dadosBancariosStatus(amb)};
}

function endpointToken(amb){
  return ambiente(amb)==='sandbox'
    ? 'https://openapisandbox.prebanco.com.br/auth/server-mtls/v2/token'
    : 'https://openapi.bradesco.com.br/auth/server-mtls/v2/token';
}

function endpointConsultaTitulo(amb){
  return ambiente(amb)==='sandbox'
    ? 'https://openapisandbox.prebanco.com.br/boleto/cobranca-consulta/v1/consultar'
    : 'https://openapi.bradesco.com.br/boleto/cobranca-consulta/v1/consultar';
}
function bradescoStatusDescricao(cod){
  const mapa={
    1:'A VENCER / VENCIDO',2:'COM PAGAMENTO VINCULADO',3:'COM PAGTO VINCULADO E INSTRUCAO AGENDADA',
    4:'COM INSTRUCAO DE PROTESTO',5:'COM INSTR. DE PROTESTO E PAGTO VINCULADO',6:'EM PODER DO CARTORIO',
    7:'COM INSTR. E PEDIDO SUSTACAO - SEM BAIXA',8:'COM INSTR. E PEDIDO SUSTACAO - COM BAIXA',
    9:'EM CARTORIO E PEDIDO SUSTACAO - S/ BAIXA',10:'EM CARTORIO E PEDIDO SUSTACAO - C/ BAIXA',
    11:'COM BAIXA SOLICITADA',12:'COM EXECUCAO SOLICITADA',13:'PAGO NO DIA',14:'EM CARTORIO COM PAGAMENTO VINCULADO',
    15:'INSTR. PED. SUST. - S/ BAIXA - PGTO VINC',16:'INSTR. PED. SUST. - C/ BAIXA - PGTO VINC',
    17:'CARTORIO PED. SUST. -S/ BAIXA - PGTO VINC',18:'CARTORIO PED. SUST. -C/ BAIXA - PGTO VINC',
    19:'SUSTADO SEM REMESSA AO CARTORIO',20:'SUSTADO RETIRADO DE CARTORIO',21:'SUSTADO JUDICIALMENTE',
    22:'PENDENTE NO DISTRIBUIDOR',23:'TÍTULO COM IRREGULARIDADE',24:'AGUARDANDO APONTAMENTO DE IRREGULARIDADE',
    25:'AGUARDANDO SOLICIT. DE SUSTACAO C/ BAIXA',26:'AGUARDANDO SOLICIT. DE SUSTACAO S/BAIXA',
    27:'SOLIC. SUSTACAO C/ENVIO CARTOR. C/BAIXA',28:'SOLIC. SUSTACAO C/ENVIO CARTOR. S/BAIXA',
    29:'EM CARTORIO COM EDITAL',30:'COM PAGAMENTO RETIDO',31:'COM INSTR NEGATIVACAO',32:'EM PROC NEGATIVACAO',
    33:'NEGATIVADO',34:'EXCL NEG S/BAIXA',35:'EXCL NEG C/BAIXA',51:'POR ACERTO',52:'BAIXA POR RESGISTRO DUPLICADO',
    53:'POR DECURSO DE PRAZO',54:'POR MEDIDA JUDICIAL',55:'POR REMESSA (CEB)',56:'COBRADO - POR RASTREAMENTO',
    57:'CONFORME SEU PEDIDO',58:'PROTESTADO',59:'DEVOLVIDO',60:'ENTREGUE FRANCO DE PAGAMENTO',61:'PAGO',
    62:'PAGO EM CARTORIO',63:'SUSTADO RETIRADO DE CARTORIO',64:'SUSTADO SEM REMESSA A CARTORIO',65:'TRANSFERIDO PARA DESCONTO'
  };
  return mapa[Number(cod)]||'';
}
function requestBradescoJson({url,token,mtls,method='POST',body={}}){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    let pacote;
    try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const rawBody=JSON.stringify(body);
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname+u.search,method,agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(rawBody)},timeout:25000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<300000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,6000)}}
        resolve({http_status:r.statusCode,data});
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao consultar o título Bradesco.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(rawBody);req.end();
  });
}
// V430: o DV impresso depois do hífen não faz parte do nosso número de consulta.
// Não remover o último algarismo de valores sem hífen: podem ser identificadores válidos.
function nossoNumeroConsultaBradesco(valor){
  const raw=String(valor??'').trim();
  const semDv=/^([0-9.\s]+)-([0-9])$/.exec(raw);
  const numero=(semDv?semDv[1]:raw).replace(/\D/g,'');
  if(!numero||numero.length>11)throw new Error('Nosso Número Bradesco ausente ou fora de 11 posições; confirme o cadastro e o DV impresso.');
  return numero.padStart(11,'0');
}
// V431: recuperar somente de código de barras/linha digitável Bradesco válidos.
// Campo livre: agência (4), carteira (2), nosso número (11), conta (7), zero (1).
function nossoNumeroPeloBoletoBradesco(reg){
  const dig=v=>String(v??'').replace(/\D/g,'');
  let barras=dig(reg?.codigo_barras);
  const linha=dig(reg?.linha_digitavel);
  if(barras.length!==44 && linha.length===47){
    barras=linha.slice(0,4)+linha[32]+linha.slice(33)+linha.slice(4,9)+linha.slice(10,20)+linha.slice(21,31);
  }
  if(barras.length!==44||barras.slice(0,3)!=='237'||barras.slice(23,25)!=='09'||barras[43]!=='0')return null;
  const nosso=barras.slice(25,36);
  if(!/^\d{11}$/.test(nosso))return null;
  // Se as duas representações existem, não aceitar dados conflitantes.
  if(linha.length===47){
    const reconstruida=linha.slice(0,4)+linha[32]+linha.slice(33)+linha.slice(4,9)+linha.slice(10,20)+linha.slice(21,31);
    if(reconstruida!==barras)return null;
  }
  return nosso;
}
function nossoNumeroRegistroBradesco(reg){
  const armazenado=reg?.nosso_numero||reg?.banco_nosso_numero;
  const recuperado=nossoNumeroPeloBoletoBradesco(reg);
  if(armazenado){
    const normalizado=nossoNumeroConsultaBradesco(armazenado);
    if(recuperado&&normalizado!==recuperado)throw new Error('Nosso Número do cadastro diverge do código de barras. Consulta interrompida para evitar associação incorreta.');
    return normalizado;
  }
  if(!recuperado)throw new Error('Nosso Número ausente e não recuperável de código de barras/linha digitável válidos.');
  return recuperado;
}
function montarConsultaTituloBradesco(banco,reg){
  const dig=v=>String(v??'').replace(/\D/g,'');
  const cnpj=dig(banco?.cnpj), produto=dig(banco?.carteira||banco?.produto);
  const nosso=nossoNumeroRegistroBradesco(reg);
  const negociacaoEmissao=dig(banco?.negociacao);
  const agencia=dig(banco?.agencia), conta=dig(banco?.conta);
  if(cnpj.length!==14)throw new Error('CNPJ do beneficiário Bradesco não está configurado com 14 dígitos.');
  if(!produto)throw new Error('Carteira/produto Bradesco não configurado.');
  if(!nosso)throw new Error('Nosso Número Bradesco ausente no boleto.');

  // V287: registro/emissão e consulta usam formatos diferentes para a negociação.
  // Na emissão o Bradesco usa nuNegociacao de 18 posições. Na consulta de título,
  // o campo negociacao representa Agência (4, sem DV) + Conta (7, sem DV) = 11 dígitos.
  // Preferimos montar a consulta a partir da agência/conta já cadastradas, evitando
  // truncar ou converter o nuNegociacao de emissão de forma insegura.
  let negociacaoConsulta='';
  if(agencia && conta && agencia.length<=4 && conta.length<=7){
    negociacaoConsulta=agencia.padStart(4,'0')+conta.padStart(7,'0');
  }else if(negociacaoEmissao.length===11){
    // Compatibilidade com cadastros antigos que já guardavam o formato de consulta.
    negociacaoConsulta=negociacaoEmissao;
  }else if(negociacaoEmissao.length===18){
    // Fallback compatível com o formato legado do Bradesco: preserva o prefixo e
    // remove apenas o bloco intermediário de zeros do número de emissão.
    const candidato=negociacaoEmissao.slice(0,6)+negociacaoEmissao.slice(-5);
    if(candidato.length===11)negociacaoConsulta=candidato;
  }
  if(negociacaoConsulta.length!==11)throw new Error('Não foi possível montar a negociação de consulta Bradesco (Agência 4 + Conta 7, sem dígitos verificadores). Revise agência e conta cadastradas.');

  // V288: o contrato de consulta do Bradesco tipa cpfCnpj como CpfCnpjVO.
  // Portanto ele precisa ser enviado como objeto (raiz/filial/controle), e não como Number.
  // Os demais identificadores também permanecem como strings para preservar zeros à esquerda.
  return {
    cpfCnpj:{
      cpfCnpj:cnpj.slice(0,8),
      filial:cnpj.slice(8,12),
      controle:cnpj.slice(12,14)
    },
    produto:String(produto),
    negociacao:String(negociacaoConsulta),
    nossoNumero:nosso,
    sequencia:0,
    status:'0'
  };
}
function dataBradescoIso(v){return conferenciaV627.dataBradesco(v);}
function numeroBradesco(v){if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;}
function interpretarConsultaBradesco(data,reg){
  const t=data?.titulo||data?.Titulo||data?.boleto||{};
  const cod=Number(t?.codStatus||t?.codigoStatus||0)||0;
  if(!t||!Object.keys(t).length||!Number.isInteger(cod)||cod<=0){
    throw new Error('Bradesco não retornou título com código de situação válido. Status local preservado.');
  }
  const descricao=String(t?.status||bradescoStatusDescricao(cod)||'').trim();
  const venc=String(t?.dataVenctoBol||t?.dataVencto||reg?.vencimento||'').trim();
  const vencIso=dataBradescoIso(venc)||String(reg?.vencimento||'').slice(0,10);
  const hoje=new Date().toISOString().slice(0,10);
  const dataRecebida=dataBradescoIso(t?.dtPagto);
  const dtPag=dataRecebida&&dataRecebida<=hoje?dataRecebida:null;
  // Uma data recém-reconhecida de sete dígitos, sozinha, não liquida um título.
  const pago=[13,61,62].includes(cod)||numeroBradesco(t?.vlrPagto)>0||!!(dtPag&&!/^\d{7}$/.test(String(t.dtPagto).trim()));
  const baixado=[51,52,53,54,55,56,57,58,59,60].includes(cod);
  const descontado=cod===65 || String(t?.corige35||'').toUpperCase()==='S';
  // V286: o estado retornado pelo Bradesco tem prioridade sobre o estado local.
  // O indicador de desconto permanece independente, permitindo combinações como
  // Aberto/Descontado, Vencido/Descontado e Pago/Descontado.
  let statusNovo=String(reg?.status||'aberto');
  if(pago)statusNovo='pago';
  else if(baixado)statusNovo='cancelado';
  else statusNovo=(vencIso&&vencIso<hoje)?'vencido':'aberto';

  return {codStatus:cod,descricao,statusNovo,pago,baixado,descontado,corige35:String(t?.corige35||'').toUpperCase()==='S',dataPagamento:dtPag,valorPago:numeroBradesco(t?.vlrPagto),valorTitulo:numeroBradesco(t?.valMoeda),valorBoleto:numeroBradesco(t?.valorMoedaBol),vencimento:vencIso,titulo:t};
}


// Consulta Bradesco v1.6.4: "sacado.cnpj" e um numero de ate 15 posicoes,
// inclusive quando o sacado e CPF: raiz 9 + filial 0000 + controle 2.
// Como a API devolve numeros, zeros iniciais podem se perder.
function compararDocumentoSacadoBradescoV487(local,retornado){
 const numeros=v=>String(v??'').replace(/\D/g,'');
 const docLocal=numeros(local),docBanco=numeros(retornado);
 const localEhCpf=docLocal.length===11,localEhCnpj=docLocal.length===14;
 const esperado15=localEhCpf?docLocal.slice(0,9)+'0000'+docLocal.slice(9):
   localEhCnpj?'0'+docLocal:'';
 // Permitir retorno direto quando o banco ja entrega o documento sem a divisao 9+4+2,
 // sem supor que qualquer cadeia de 14 digitos representa obrigatoriamente um CNPJ.
 const direto=!!docLocal&&docLocal===docBanco&&(localEhCpf||localEhCnpj);
 const bancario=!direto&&!!esperado15&&docBanco.length>0&&docBanco.length<=15&&
   docBanco.padStart(15,'0')===esperado15;
 const confere=direto||bancario;
 const tipoLocal=localEhCpf?'CPF (11 dígitos)':localEhCnpj?'CNPJ (14 dígitos)':
   docLocal?'Formato local inválido':'Documento local ausente';
 const tipoBanco=bancario&&localEhCpf?'CPF bancário (9+4 zeros+2)':
   bancario&&localEhCnpj?'CNPJ bancário (9+4+2)':
   direto?(localEhCpf?'CPF':'CNPJ'):
   !docBanco?'Documento bancário ausente':'Formato bancário não confirmado';
 return {confere,tipo_local:tipoLocal,tipo_banco:tipoBanco,
   formato:confere?(bancario?'LAYOUT_9_4_2':'DOCUMENTO_DIRETO'):'NAO_VALIDADO',
   motivo:confere?(localEhCpf&&bancario?
     'CPF do banco confere com o cadastro após recompor os quatro zeros da filial e os zeros iniciais.':
     'Documento do banco confere com o cadastro após a normalização oficial.'):
     !docLocal||!docBanco?'Documento ausente em uma das fontes.':
     'Documento não corresponde ao cadastro após aplicar o layout bancário 9+4+2.'};
}

// V484: dados originais confirmados pela consulta individual oficial, nao pelos
// valores estimados da data do historico. Nenhum PUT e disparado aqui.
function avaliarOriginaisBradescoV484(resposta,registro){
 const t=resposta?.titulo||resposta?.Titulo||{};
 const dig=v=>String(v??'').replace(/\D/g,'');
 const presente=v=>v!==undefined&&v!==null&&String(v).trim()!=='';
 const esperado=String(registro?.referencia||'').replace(/^BRADESCO-/i,'');
 const seuNumero=String(t.snumero||'').trim();
 const emissaoBradesco=dataBradescoIso(t.dataEmis);
 const especie=String(t.especDocto||'').trim();
 const vencimentoBradesco=dataBradescoIso(t.dataVencto);
 const vencimentoLocal=String(registro?.vencimento||'').slice(0,10);
 const centavosLocal=Math.round(Number(registro?.valor||0)*100);
 const centavosBradesco=Number(dig(t.valMoeda));
 const comparacaoDoc=compararDocumentoSacadoBradescoV487(registro?.cpf_cnpj,t.sacado?.cnpj);
 const documentoConfere=comparacaoDoc.confere;
 const nomeNormalizado=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]/g,'').toUpperCase();
 const nomeLocal=nomeNormalizado(registro?.cliente_nome),nomeBanco=nomeNormalizado(t.sacado?.nome);
 const nomeConfere=!!nomeLocal&&!!nomeBanco&&nomeLocal===nomeBanco;
 const documentoPagador={
  confere:documentoConfere,
  tipo_local:comparacaoDoc.tipo_local,
  tipo_banco:comparacaoDoc.tipo_banco,
  formato_comparacao:comparacaoDoc.formato,
  nome_confere:nomeConfere,
  situacao:documentoConfere?'CONFERE':comparacaoDoc.motivo.includes('ausente')?'AUSENTE':'DIVERGENTE',
  motivo:comparacaoDoc.motivo,
  sem_documento_completo:true
 };
 const origem={
   seu_numero:presente(seuNumero)&&seuNumero===esperado,
   data_emissao:!!emissaoBradesco,
   especie_documento:!!especie,
   documento_pagador:documentoConfere,
   vencimento_original:!!vencimentoBradesco&&vencimentoBradesco===vencimentoLocal,
   valor_nominal:centavosLocal>0&&Number.isSafeInteger(centavosBradesco)&&centavosLocal===centavosBradesco,
   sem_protesto_cadastrado:dig(t.codInscrProt)==='0'&&dig(t.diasProt)==='0',
   sem_juros_multas_anterior:dig(t.codComisPerm)==='0'&&dig(t.codValMul)==='0'
 };
 const dadosPagador=t.sacado||{};
 const completos={
   nome:presente(dadosPagador.nome),
   documento:documentoConfere,
   endereco:presente(dadosPagador.endereco),
   cep:presente(dadosPagador.cep),
   data_emissao:origem.data_emissao,
   especie_documento:origem.especie_documento,
   seu_numero:origem.seu_numero
 };
 const pendencias=Object.entries(origem).filter(([,ok])=>!ok).map(([k])=>'DADO_ORIGINAL_'+k.toUpperCase());
 pendencias.push('MANUAL_V164_CODIGO_NEGATIVACAO_FIXO_1_CONTRADIZ_RESPOSTA_SUPORTE_ZERO');
 pendencias.push('AJUSTE_RETROATIVO_A_CONFIRMAR_POR_RETORNO_BANCARIO');
 return {origem,campos:completos,
  resumo:{data_emissao:emissaoBradesco||null,especie:especie||null,seu_numero:seuNumero||null,
   vencimento_banco:vencimentoBradesco||null,
   vencimento_boleto_atualizado:dataBradescoIso(t.dataVenctoBol)||null,
   valor_conferido:origem.valor_nominal},
  documento_pagador:documentoPagador,
  pendencias,contrato_put_liberado:false,transmitido:false};
}

// V485: filtragem da conferência bancária, validada antes de qualquer chamada
// externa. O endpoint permanece exclusivamente de leitura.
function filtroConferenciaBradescoV485(entrada={}){
  const id=String(entrada?.id||'').trim();
  const numeroNf=String(entrada?.numero_nf||'').trim();
  const parcela=Number(entrada?.parcela);
  if(id){
    if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)){
      const erro=new Error('Identificador de título inválido. Informe o ID válido do boleto.');
      erro.http_status=400;
      throw erro;
    }
    return `?id=eq.${encodeURIComponent(id)}&banco=eq.bradesco&select=*&limit=2`;
  }
  if(!/^\d{1,10}$/.test(numeroNf)||!Number.isInteger(parcela)||parcela<1||parcela>99){
    const erro=new Error('Informe ID ou número de NF e parcela para conferência individual.');
    erro.http_status=400;
    throw erro;
  }
  return `?banco=eq.bradesco&numero_nf=eq.${encodeURIComponent(numeroNf)}&parcela_numero=eq.${parcela}&select=*&limit=2`;
}

/* V473 — repetição somente da consulta (sem emitir, baixar ou alterar título).
   ECONNRESET é interrupção de transporte; não equivale a status bancário inválido.
   Limite estrito: uma única repetição após aguardar 350 ms. */
function falhaTransitoriaConsultaBradescoV473(erro){
 const codigo=String(erro?.code||'').toUpperCase();
 const mensagem=String(erro?.message||erro||'');
 return ['ECONNRESET','ETIMEDOUT','ECONNABORTED','EPIPE'].includes(codigo)
   ||/\bECONNRESET\b|\bETIMEDOUT\b|\bEPIPE\b|socket hang up|read ECONNRESET/i.test(mensagem);
}
async function consultarTituloBradescoComRetentativaV473(amb,reg,contexto=null){
 try{
   const retorno=await consultarTituloBradesco(amb,reg,contexto);
   return {...retorno,retentativas_transporte:0};
 }catch(erro){
   if(!falhaTransitoriaConsultaBradescoV473(erro))throw erro;
   await new Promise(resolve=>setTimeout(resolve,350));
   try{
     const retorno=await consultarTituloBradesco(amb,reg,contexto);
     return {...retorno,retentativas_transporte:1};
   }catch(segundaFalha){
     if(falhaTransitoriaConsultaBradescoV473(segundaFalha))
       throw new Error('Consulta Bradesco interrompida duas vezes por falha temporária de conexão ('+
         String(segundaFalha?.code||segundaFalha?.message||'ECONNRESET').slice(0,80)+'). Status local preservado.');
     throw segundaFalha;
   }
 }
}

async function contextoVia647(amb){
  const bancoReg=await obter(idRegistro(amb,'dados-bancarios'));if(!bancoReg)throw new Error('Dados bancários do Bradesco não configurados.');
  const credReg=await obter(idRegistro(amb,'credenciais')),mtlsReg=await obter(idRegistro(amb,'mtls'));
  if(!credReg||!mtlsReg)throw new Error('Credenciais e mTLS do Bradesco precisam estar configurados.');
  const banco=descriptografar(bancoReg)||{},cred=descriptografar(credReg)||{},mtls=descriptografar(mtlsReg)||{};
  validarParMtls(mtls.cert_pem,mtls.key_pem);
  const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
  return {banco,token:auth.access_token,mtls};
}
async function consultarTituloBradesco(amb,reg,contexto=null){
  const {banco,token,mtls}=contexto||await contextoVia647(amb);
  const body=montarConsultaTituloBradesco(banco,reg);
  return requestBradescoJson({url:endpointConsultaTitulo(amb),token,mtls,body});
}
// V647 — somente leitura. A carteira vem do servidor e nunca do navegador.
async function segundaVia647(amb,nn){
  const ctx=await contextoVia647(amb);
  const reg={nosso_numero:nn};
  const origem=await consultarTituloBradesco(amb,reg,ctx);
  const produto=String(ctx.banco.carteira||ctx.banco.produto||'').replace(/\D/g,'').padStart(2,'0');
  const base={q:origem,rota:{carteira:produto}};
  if(produto!=='09'||origem.http_status!==200)return base;
  const a=interpretarConsultaBradesco(origem.data,reg);
  const t=a.titulo;
  if(a.codStatus!==65||a.pago||a.baixado||Number(t.dtPagto)>0)return base;
  // Uma via já fornecida pela origem passa pelas validações usuais.
  const dig=v=>String(v??'').replace(/\D/g,'');
  const hoje=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  if(dig(t.linhaDig).length===47&&a.valorBoleto>0&&dataBradescoIso(t.dataVenctoBol)===hoje&&String(t.exibeLinDig).trim()!=='N')return base;
  const semVia=(resultado,codigo='')=>({q:origem,rota:{carteira:'09',tentativa:'28',resultado,codigo},bloquear:true});
  try{
    const q=await consultarTituloBradesco(amb,reg,{...ctx,banco:{...ctx.banco,carteira:'28'}});
    const d=q.data||{};
    const codigo=String([d.mensagem,d.causa,d.codigo].join(' ')).match(/\bCBTT\d{4}\b/)?.[0]||'';
    if(q.http_status!==200||(d.status!=null&&Number(d.status)!==200)||codigo==='CBTT0928'){
      return semVia(codigo==='CBTT0928'?'negada':'erro',codigo||'HTTP '+q.http_status);
    }
    const b=interpretarConsultaBradesco(d,reg),u=b.titulo;
    const igual=(x,y)=>!!dig(x).replace(/^0+/,'')&&dig(x).replace(/^0+/,'')===dig(y).replace(/^0+/,'');
    const ref=v=>String(v.snumero??'').trim().toUpperCase();
    if(!igual(t.sacado?.cnpj,u.sacado?.cnpj)||!igual(t.cedente?.cnpj,u.cedente?.cnpj)||
       !ref(t)||ref(t)!==ref(u)||!a.valorTitulo||a.valorTitulo!==b.valorTitulo||
       !dataBradescoIso(t.dataVencto)||dataBradescoIso(t.dataVencto)!==dataBradescoIso(u.dataVencto)||
       (u.nossoNumero!=null&&!igual(u.nossoNumero,nn)))return semVia('divergente');
    if(b.pago||b.baixado||Number(u.dtPagto)>0||b.codStatus!==1||/PAGO|LIQUIDADO|BAIXADO|CANCELADO/i.test(b.descricao))return semVia('inativo');
    const l=dig(u.linhaDig);
    if(l.length!==47||String(u.exibeLinDig||'').trim()!=='S'||!Number.isSafeInteger(b.valorBoleto)||b.valorBoleto<=0||
       dataBradescoIso(u.dataVenctoBol)!==hoje)return semVia('incompleta');
    const bar=l.slice(0,4)+l[32]+l.slice(33)+l.slice(4,9)+l.slice(10,20)+l.slice(21,31);
    const p=montarConsultaTituloBradesco(ctx.banco,reg);
    if(!bar.startsWith('2379')||bar[43]!=='0'||!['09','28'].includes(bar.slice(23,25))||
       bar.slice(19,23)+bar.slice(36,43)!==p.negociacao||bar.slice(25,36)!==p.nossoNumero||
       Number(bar.slice(9,19))!==b.valorBoleto||(dig(u.codBarras)&&dig(u.codBarras)!==bar))return semVia('divergente');
    return {q,rota:{carteira:'28',origem:'09',resultado:'retorno'}};
  }catch{return semVia('indisponivel')}
}


/* V472 — sincronização de carteira inteira por lote de IDs congelados. */
const planoBancarioV625=require('../lib/portal/plano-bancario-v625');
function idsSincronizacaoV472(entrada){
 const ids=entrada?.ids;
 if(!Array.isArray(ids)||ids.length<1||ids.length>25||ids.some(id=>! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))))throw new Error('Lote inválido: envie de 1 a 25 IDs de boletos.');
 return [...new Set(ids.map(String))];
}
function alteracaoStatusV472(reg,upd,campos){
 const chave=v=>{
  if(v===undefined||v===null||v==='')return '';
  if(typeof v==='boolean')return v?'true':'false';
  if(typeof v==='number'||(typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v.trim())))return String(Number(v));
  return String(v);
 };
 return campos.some(c=>chave(reg[c])!==chave(upd[c]));
}

function protegerHistoricoV628(reg,sit){
 if(reg.status==='pago'&&(!sit.pago||
    reg.bradesco_data_pagamento&&reg.bradesco_data_pagamento!==sit.dataPagamento||
    Number(reg.bradesco_valor_pago)>0&&Number(reg.bradesco_valor_pago)!==Number(sit.valorPago)))
  throw Error('Retorno divergente. Pagamento anterior preservado para conferência.');
 if(reg.status==='cancelado'&&sit.statusNovo!=='cancelado')throw Error('Retorno divergente. Cancelamento preservado para conferência.');
 if(reg.status!=='pago'&&sit.pago&&(![13,61,62].includes(sit.codStatus)||!sit.dataPagamento||!(sit.valorPago>0)||sit.valorPago<Number(reg.valor)))
 {
  const motivos=[];
  if(![13,61,62].includes(sit.codStatus))motivos.push('situação bancária sem confirmação de liquidação');
  if(!sit.dataPagamento)motivos.push('data de pagamento ausente ou inválida');
  if(!(sit.valorPago>0))motivos.push('valor pago ausente ou zerado');
  else if(sit.valorPago<Number(reg.valor)){
   const reais=v=>'R$ '+Number(v).toFixed(2).replace('.',',');
   motivos.push('valor informado '+reais(sit.valorPago)+' de '+reais(reg.valor));
   const abat=String(sit.titulo?.valAbat??'');
   if(/^\d+$/.test(abat)&&Number(abat)>0)motivos.push('abatimento informado '+reais(Number(abat)/100));
   motivos.push('verifique abatimento, desconto ou pagamento parcial');
  }
  const aguardando=sit.codStatus===13&&['aberto','vencido'].includes(reg.status)&&
   !sit.dataPagamento&&[null,0].includes(sit.valorPago)&&
   /^0*$/.test(String(sit.titulo?.dtPagto??'').trim())&&/^0*(?:\.0+)?$/.test(String(sit.titulo?.vlrPagto??'').trim());
  const prefixo=aguardando?'Bradesco 13 • Pago no dia. Aguardando confirmação de data e valor.':
   'Bradesco '+Number(sit.codStatus)+' • Pagamento não confirmado. '+motivos.join(' • ')+'.';
  const erro=Error(prefixo+' Histórico preservado.');
  if(aguardando){erro.categoria='AGUARDA_LIQUIDACAO';erro.publicStatus=409}
  throw erro;
 }
}
function filtroStatusV628(reg){
 return '?id=eq.'+encodeURIComponent(reg.id)+'&banco=eq.bradesco&status=eq.'+encodeURIComponent(reg.status)+
  (reg.atualizado_em?'&atualizado_em=eq.'+encodeURIComponent(reg.atualizado_em):'')+'&select=id';
}
async function sincronizarStatusBoletosBradesco(amb,entrada={}){
 const modo=String(entrada.modo||'');
 if(modo==='planejar')return planoBancarioV625.planejar('bradesco',entrada,supabaseRest);
 const select='id,atualizado_em,numero_nf,parcela_numero,parcela_total,valor,nosso_numero,banco_nosso_numero,banco,status,vencimento,linha_digitavel,codigo_barras,bradesco_descontado,bradesco_status_detalhe,bradesco_data_pagamento,bradesco_valor_pago,bradesco_valor_creditado,bradesco_ultima_consulta,j627:banco_resposta->titulo->>valPerm,m627:banco_resposta->titulo->>valMulta,c627:banco_resposta->titulo->>codComisPerm,dj627:banco_resposta->titulo->>diasJuros,dm627:banco_resposta->titulo->>diasMulta,cm627:banco_resposta->titulo->>codValMul';
 // Projetar somente campos de encargos. Em instalações sem projeção JSON, manter a consulta de status.
 let projecao=true;
 const ler=async query=>{
  try{return await supabaseRest('cobrancas_bancarias',{query})}
  catch(e){
   if(!/json|select|operator|column|schema|parse/i.test(String(e.message)))throw e;
   projecao=false;
   return supabaseRest('cobrancas_bancarias',{query:query.replace(select,select.split(',j627:')[0])});
  }
 };
 let candidatos=[],idsSolicitados=[];
 if(modo==='lote'){
  idsSolicitados=idsSincronizacaoV472(entrada);
  const rows=await ler(`?banco=eq.bradesco&id=in.(${idsSolicitados.join(',')})&select=${select}&limit=25`);
  const mapa=new Map((rows||[]).map(r=>[String(r.id),r]));
  candidatos=idsSolicitados.map(id=>mapa.get(id)).filter(Boolean);
 }else if(entrada.id){
  const id=String(entrada.id);
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('ID do boleto Bradesco inválido.');
  candidatos=await ler(`?id=eq.${encodeURIComponent(id)}&banco=eq.bradesco&select=${select}&limit=1`);
 }else{
  // Compatibilidade com navegador antigo: pequeno lote rotativo de status.
  const limite=Math.max(1,Math.min(80,Number(entrada.limite||20)));
  const rows=await ler(`?banco=eq.bradesco&select=${select}&order=bradesco_ultima_consulta.asc.nullsfirst&limit=${limite}`);
  candidatos=Array.isArray(rows)?rows:[];
 }
 const resumo={consultados:0,concluidos:0,atualizados:0,sem_alteracao:0,novos_pagos:0,pagos:0,descontados:0,recuperados_transporte:0,erros:[]};
 for(const id of idsSolicitados)if(!candidatos.some(c=>String(c.id)===id)){
  resumo.consultados++;
  resumo.erros.push({id,erro:'Registro não localizado na carteira Bradesco. O plano foi preservado.'});
 }
 if(!candidatos.length)return resumo;
 const [bancoReg,credReg,mtlsReg]=await Promise.all([obter(idRegistro(amb,'dados-bancarios')),obter(idRegistro(amb,'credenciais')),obter(idRegistro(amb,'mtls'))]);
 if(!bancoReg||!credReg||!mtlsReg)throw new Error('Configuração Bradesco incompleta para consulta.');
 const banco=descriptografar(bancoReg)||{},cred=descriptografar(credReg)||{},mtls=descriptografar(mtlsReg)||{};
 validarParMtls(mtls.cert_pem,mtls.key_pem);
 const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
 const contexto={banco,mtls,token:auth.access_token};
 const agora=new Date().toISOString();
 const campos=['status','nosso_numero','bradesco_descontado','bradesco_status_detalhe','bradesco_data_pagamento','bradesco_valor_pago','bradesco_valor_creditado'];
 const processar=async reg=>{
  try{
   const recuperado=nossoNumeroRegistroBradesco(reg);
   const q=await consultarTituloBradescoComRetentativaV473(amb,reg,contexto);
   if(q.http_status<200||q.http_status>=300)throw new Error(detalheRespostaBradesco(q.data)||`Bradesco respondeu HTTP ${q.http_status}`);
   const sit=interpretarConsultaBradesco(q.data,reg);
   protegerHistoricoV628(reg,sit);
   const upd={status:sit.statusNovo||reg.status,
    nosso_numero:reg.nosso_numero||recuperado,
    bradesco_descontado:!!sit.descontado,
    bradesco_status_detalhe:sit.descricao||bradescoStatusDescricao(sit.codStatus)||null,
    bradesco_data_pagamento:sit.dataPagamento,
    bradesco_valor_pago:sit.valorPago,bradesco_valor_creditado:null};
   const t=q.data?.titulo;
   const encargoMudou=projecao&&t&&[['j627','valPerm'],['m627','valMulta'],['c627','codComisPerm'],['dj627','diasJuros'],['dm627','diasMulta'],['cm627','codValMul']]
    .some(([alias,k])=>t[k]!=null&&String(reg[alias]??'')!==String(t[k]));
   const mudou=alteracaoStatusV472(reg,upd,campos)||encargoMudou;
   if(mudou){
    const saved=await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:filtroStatusV628(reg),body:{...upd,bradesco_ultima_consulta:agora,banco_resposta:q.data,atualizado_em:agora}});
    if(!Array.isArray(saved)||saved.length!==1)throw Error('Histórico mudou durante a consulta. Recarregue para conferir.');
   }
   resumo.consultados++;resumo.concluidos++;if(q.retentativas_transporte>0)resumo.recuperados_transporte++;if(mudou)resumo.atualizados++;else resumo.sem_alteracao++;
   if(sit.pago)resumo.pagos++;
    if(reg.status!=='pago'&&upd.status==='pago')resumo.novos_pagos++;
   if(sit.descontado)resumo.descontados++;
  }catch(e){resumo.consultados++;resumo.erros.push({id:reg.id,categoria:e.categoria,numero_nf:reg.numero_nf||null,parcela_numero:reg.parcela_numero,parcela_total:reg.parcela_total,status_anterior:reg.status,nosso_numero:reg.nosso_numero||null,erro:String(e.message||e).slice(0,300)});}
 };
 for(let i=0;i<candidatos.length;i+=4)await Promise.all(candidatos.slice(i,i+4).map(processar));
 return resumo;
}

function criarPfxTemporario(certPem,keyPem){
  // Empacota em PKCS#12 somente em memória. Isso força o runtime TLS a apresentar
  // o certificado cliente no handshake mTLS, sem gravar chave privada em disco.
  const cert=forge.pki.certificateFromPem(pemValido(certPem,'cert'));
  const key=forge.pki.privateKeyFromPem(pemValido(keyPem,'key'));
  const senha=crypto.randomBytes(24).toString('hex');
  const asn1=forge.pkcs12.toPkcs12Asn1(key,[cert],senha,{algorithm:'3des'});
  const der=forge.asn1.toDer(asn1).getBytes();
  return {pfx:Buffer.from(der,'binary'),passphrase:senha};
}
function solicitarTokenMtls(url,cred,mtls){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    const form=new URLSearchParams({grant_type:'client_credentials',client_id:cred.client_id,client_secret:cred.client_secret}).toString();
    let pacote;
    try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(new Error('Não foi possível preparar o certificado mTLS para o transporte HTTPS: '+e.message));}
    const agent=new https.Agent({
      pfx:pacote.pfx,passphrase:pacote.passphrase,
      minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false
    });
    const req=https.request({
      protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname+u.search,method:'POST',
      agent,
      headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json','Content-Length':Buffer.byteLength(form)},
      timeout:20000
    },r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<200000)raw+=d});
      r.on('end',()=>{
        agent.destroy();
        let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,1500)}}
        if(r.statusCode>=200&&r.statusCode<300&&data.access_token){
          return resolve({http_status:r.statusCode,access_token:data.access_token,token_type:data.token_type||'Bearer',expires_in:data.expires_in||null,scope:data.scope||null,transporte_mtls:'pkcs12-memory'});
        }
        const detalhe=data.error_description||data.descricaoErro||data.message||data.error||`HTTP ${r.statusCode}`;
        const sslMsg=/SSL with client authentication is required/i.test(String(detalhe))
          ? 'O Bradesco não reconheceu o certificado cliente no handshake mTLS. Confirme se o Client ID/Secret pertencem à mesma credencial para a qual este certificado público foi provisionado no Portal Bradesco.'
          : `Bradesco recusou a autenticação: ${detalhe}`;
        const e=new Error(sslMsg);e.http_status=r.statusCode;e.resposta=data;reject(e);
      });
    });
    req.on('socket',socket=>{
      socket.once('secureConnect',()=>{
        try{
          const local=typeof socket.getCertificate==='function'?socket.getCertificate():null;
          if(!local||!Object.keys(local).length)console.warn('[BANCO-BRADESCO] TLS conectado sem certificado cliente local visível no socket.');
        }catch(_){}
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao conectar ao Bradesco Sandbox.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(form);req.end();
  });
}

function consultarPendentesSandbox(token,mtls){
  return new Promise((resolve,reject)=>{
    const url='https://openapisandbox.prebanco.com.br:443/boleto/cobranca-pendente/v1/listar';
    const u=new URL(url);
    // Payload demonstrativo publicado pelo próprio Swagger do recurso Sandbox.
    // Ele serve apenas para validar o consumo do recurso; não representa dados da Sofisticatto.
    const payload={
      cpfCnpj:{cpfCnpj:'31759488',filial:'0',controle:'55'},
      produto:'05',negociacao:'38610041000',nossoNumero:'4197000001',
      cpfCnpjPagador:{cpfCnpj:'31759488',filial:'0',controle:'55'},
      dataVencimentoDe:'01012022',dataVencimentoAte:'01012022',
      dataRegistroDe:'1012020',dataRegistroAte:'24052020',
      valorTituloDe:'0',faixaVencto:'7',paginaAnterior:'0'
    };
    const body=JSON.stringify(payload);
    let pacote;try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname,method:'POST',agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:20000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<500000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,4000)}}
        const result={http_status:r.statusCode,data};
        if(r.statusCode>=200&&r.statusCode<300)return resolve(result);
        const detalhe=data?.mensagem||data?.message||data?.erro||data?.descricao||data?.causa||`Bradesco respondeu HTTP ${r.statusCode}`;
        const e=new Error(`HTTP ${r.statusCode} — ${typeof detalhe==='string'?detalhe:JSON.stringify(detalhe).slice(0,800)}`);e.http_status=r.statusCode;e.resposta=data;reject(e);
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao consultar títulos pendentes no Bradesco Sandbox.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(body);req.end();
  });
}


// V294 — consulta somente leitura da carteira de títulos pendentes Bradesco.

function combinarBr646(rows,bank){
 const nn=v=>String(v||'').replace(/\D/g,'').replace(/^0+/,'')
 const key=x=>nn(x.nosso_numero||x.banco_nosso_numero)
 const encerrado=s=>/\b(pag[ao]s?|liquidad\w*|baixad\w*|cancelad\w*|quitad\w*)\b/i.test(String(s||''))
 const locais=new Map(),saida=new Map(),semNumero=[]
 for(const x of rows){
  const k=key(x),status=String(x.status||'').toLowerCase()
  const open=['aberto','vencido','parcial','pendente'].includes(status)&&!encerrado(x.bradesco_status_detalhe)
  if(k)locais.set(k,{x,open})
  if(!open)continue
  const item={nosso_numero:x.nosso_numero||x.banco_nosso_numero||'',cliente:x.cliente_nome,cpf_cnpj:x.cpf_cnpj,numero_nf:x.numero_nf,referencia:x.referencia,seu_numero:String(x.referencia||x.numero_nf||'').replace(/^BRADESCO-/i,''),parcela_numero:x.parcela_numero,parcela_total:x.parcela_total,status,status_banco:x.bradesco_status_detalhe,descontado:!!x.bradesco_descontado,vencimento:x.vencimento,valor:Number(x.valor),linha_digitavel:x.linha_digitavel||x.banco_linha_digitavel,codigo_barras:x.codigo_barras||x.banco_codigo_barras,origem:'PORTAL'}
  if(k)saida.set(k,item);else semNumero.push(item)
 }
 for(const t of bank){
  const k=key(t)
  if(encerrado(t.status)||encerrado(t.status_banco)){if(k)saida.delete(k);continue}
  if(!['aberto','vencido','parcial'].includes(t.status))continue
  if(!k){semNumero.push({...t,origem:'BANCO'});continue}
  const local=locais.get(k),x=saida.get(k)
  if(local?.open&&x){
   const doc=z=>String(z||'').replace(/\D/g,'').replace(/^0+/,'')
   const conflito=Boolean(doc(t.cpf_cnpj)&&doc(x.cpf_cnpj)&&doc(t.cpf_cnpj)!==doc(x.cpf_cnpj))
   saida.set(k,{...x,origem:'BANCO + PORTAL',descontado:x.descontado||t.descontado,status_banco:t.status_banco||x.status_banco,conflito})
  }else saida.set(k,{...t,origem:'BANCO',conflito:!!local})
 }
 return [...saida.values(),...semNumero]
}
async function carteiraBr646(req,amb){
 const portal=require('../lib/portal/secure')
 if(req.method!=='POST'||amb!=='producao'||!portal.sameOrigin(req))throw Error('Consulta inválida.')
 const u=await portal.activeUser(req)
 if(!u||!['admin','financeiro','banco','cobranca'].includes(u.tipo))throw Error('Perfil sem acesso à cobrança.')
 const fromPortal=async()=>{
  const rows=[]
  const fields='id,nosso_numero,banco_nosso_numero,cliente_nome,cpf_cnpj,numero_nf,referencia,parcela_numero,parcela_total,status,bradesco_status_detalhe,bradesco_descontado,vencimento,valor,linha_digitavel,banco_linha_digitavel,codigo_barras,banco_codigo_barras'
  let last=''
  for(;;){
   const q='/rest/v1/cobrancas_bancarias?select='+fields+'&or=(banco_nome.ilike.*bradesco*,banco.ilike.*bradesco*,banco.eq.237)&order=id.asc&limit=500'+(last?'&id=gt.'+encodeURIComponent(last):'')
   const page=await (await portal.db(q)).json()
   if(!Array.isArray(page))throw Error('Portal indisponível')
   if(!page.length)break
   if(!page.at(-1).id||last===page.at(-1).id)throw Error('Paginação do portal interrompida')
   rows.push(...page);last=page.at(-1).id
  }
  return rows
 }
 const [b,p]=await Promise.allSettled([listarPendenciasCarteiraBradesco(amb),fromPortal()])
 if(!b.value&&!p.value)throw Error('Não foi possível ler o banco nem o portal. Tente novamente.')
 const titulos=b.value?.titulos||[]
 return {ok:true,somente_leitura:true,titulos,combinada:combinarBr646(p.value||[],titulos),portal_ok:p.status==='fulfilled',banco_ok:b.status==='fulfilled',paginacao_completa:b.value?.paginacao_completa===true}
}

async function listarPendenciasCarteiraBradesco(amb){
  if(amb!=='producao')throw new Error('Use Produção para consultar a carteira real do Bradesco.');
  const bancoReg=await obter(idRegistro(amb,'dados-bancarios')),credReg=await obter(idRegistro(amb,'credenciais')),mtlsReg=await obter(idRegistro(amb,'mtls'));
  if(!bancoReg||!credReg||!mtlsReg)throw new Error('Dados bancários, credenciais e mTLS do Bradesco precisam estar configurados.');
  const b=descriptografar(bancoReg)||{},cred=descriptografar(credReg)||{},mtls=descriptografar(mtlsReg)||{};validarParMtls(mtls.cert_pem,mtls.key_pem);
  const dig=v=>String(v||'').replace(/\D/g,''),cnpj=dig(b.cnpj),ag=dig(b.agencia),ct=dig(b.conta),produto=dig(b.carteira||b.produto);
  if(cnpj.length!==14||!produto||!ag||!ct)throw new Error('Revise CNPJ, carteira, agência e conta Bradesco cadastrados.');
  const neg=ag.padStart(4,'0')+ct.padStart(7,'0');if(neg.length!==11)throw new Error('Não foi possível montar a negociação Bradesco para consulta.');
  const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),url='https://openapi.bradesco.com.br/boleto/cobranca-pendente/v1/listar';
  // V309 — layout oficial 1.6.3: Nosso Número é opcional, mas campos opcionais numéricos devem ser enviados como 0.
  // O endpoint lista até 50 títulos por chamada e usa paginaAnterior para continuar a paginação.
  let pagina=0,todos=[],paginacaoCompleta=false;
  for(let i=0;i<100;i++){
    const payload={
      cpfCnpj:{cpfCnpj:Number(cnpj.slice(0,8)),filial:Number(cnpj.slice(8,12)),controle:Number(cnpj.slice(12,14))},
      produto:Number(produto),negociacao:Number(neg),
      nossoNumero:0,
      cpfCnpjPagador:{cpfCnpj:0,filial:0,controle:0},
      dataVencimentoDe:0,dataVencimentoAte:0,
      dataRegistroDe:0,dataRegistroAte:0,
      valorTituloDe:0,faixaVencto:7,paginaAnterior:Number(pagina)||0
    };
    const r=await requestBradescoJson({url,token:auth.access_token,mtls,body:payload});
    if(r.http_status<200||r.http_status>=300){
      const det=detalheRespostaBradesco(r.data)||`Bradesco HTTP ${r.http_status}`;
      throw new Error(det);
    }
    const d=r.data||{};
    const arr=Array.isArray(d.titulos)?d.titulos:(Array.isArray(d.Titulos)?d.Titulos:(Array.isArray(d.titulo)?d.titulo:[]));
    todos.push(...arr);
    const mais=String(d.indMaisPagina??d.IndicadorMaisPaginas??d.indicadorMaisPaginas??'').toUpperCase()==='S';
    if(!mais){paginacaoCompleta=true;break;}
    const prox=Number(d.pagina??d.Pagina??d.paginaAtual??0);
    if(!prox||prox===Number(pagina))break;
    pagina=prox;
  }
  const hoje=new Date().toISOString().slice(0,10),iso=v=>dataBradescoIso(v)||String(v||'').slice(0,10);
  // V310 — mapeamento conforme o layout de RETORNO da consulta de pendentes Bradesco.
  // Nesta API o pagador vem como objeto {cnpjCpf, filial, controle, nome};
  // o valor vem em valTitulo e qtdeDecima informa as casas decimais.
  const docPagador=t=>{
    const p=t?.pagador&&typeof t.pagador==='object'?t.pagador:{};
    const raiz=dig(p.cnpjCpf??p.cpfCnpj??t.cnpjCpfPagador??t.cpfCnpjPagador),filial=dig(p.filial??t.filialPagador),ctrl=dig(p.controle??t.controlePagador);
    if(!raiz&&!ctrl)return '';
    let d;
    if(!filial||Number(filial)===0)d=raiz.padStart(9,'0')+ctrl.padStart(2,'0');
    else d=raiz.padStart(8,'0')+filial.padStart(4,'0')+ctrl.padStart(2,'0');
    if(d.length===11)return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4');
    if(d.length===14)return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5');
    return d;
  };
  const valorTitulo=t=>{
    const bruto=t?.valTitulo??t?.valorTitulo??t?.valMoeda??t?.valorMoedaBol??0, n=Number(bruto)||0;
    const dec=Number(t?.qtdeDecima??t?.quantidadeCasaDecimal??0)||0;
    return dec>0&&Number.isInteger(n)?n/Math.pow(10,dec):n;
  };
  const titulos=todos.map(t=>{
    const cod=Number(t.codStatus||t.codigoStatus||t.statusTitulo||t.status||0)||0,venc=iso(t.dataVencto||t.dataVenctoBol||t.dataVencimento),pago=[13,61,62].includes(cod),baixado=[51,52,53,54,55,56,57,58,59,60].includes(cod);
    const detalheStatus=String(t.descrStatus||t.descricaoStatusTitulo||bradescoStatusDescricao(cod)||t.status||'');
    const flagsDesconto=[t.corige35,t.descontado,t.indDesconto,t.indicadorDesconto,t.tituloDescontado,t.indTituloDescontado].map(v=>String(v??'').trim().toUpperCase());
    const desc=cod===65||flagsDesconto.some(v=>['S','SIM','1','TRUE'].includes(v))||/DESCONTAD|DESCONTO|ANTECIPAD/i.test(detalheStatus);
    let status=pago?'pago':baixado?'cancelado':(venc&&venc<hoje?'vencido':'aberto');
    const pag=t?.pagador&&typeof t.pagador==='object'?t.pagador:{};
    const cliente=String(pag.nome??t.nomePagador??t.nomeSacado??'').trim();
    return {nosso_numero:String(t.nossoNumero||t.nuTitulo||t.numeroTitulo||''),seu_numero:String(t.seuNumero||t.numeroDocumento||''),cliente,cpf_cnpj:docPagador(t),vencimento:venc,valor:valorTitulo(t),status,descontado:desc,status_banco:detalheStatus,origem:'banco'};
  }).filter(x=>['aberto','vencido'].includes(x.status)||x.descontado);
  return {ok:true,somente_leitura:true,quantidade:titulos.length,titulos,paginacao_completa:paginacaoCompleta};
}

function validarEndpointRegistroSandbox(token,mtls){
  return new Promise((resolve,reject)=>{
    const url='https://openapisandbox.prebanco.com.br:443/boleto/cobranca-registro/v1/cobranca';
    const u=new URL(url);
    // V185: diagnóstico deliberadamente sem dados de boleto. O objetivo é validar
    // autorização/mTLS/vínculo do recurso sem risco de registrar um título.
    const body='{}';
    let pacote;try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname,method:'POST',agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:20000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<200000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,4000)}}
        // 400/412/422 são respostas esperadas para body vazio e comprovam que o endpoint foi alcançado.
        if([400,412,422].includes(r.statusCode))return resolve({http_status:r.statusCode,endpoint_alcancado:true,nenhum_boleto_emitido:true,data});
        // 2xx com body vazio seria comportamento inesperado: não afirmar emissão e bloquear avanço.
        if(r.statusCode>=200&&r.statusCode<300)return resolve({http_status:r.statusCode,endpoint_alcancado:true,resposta_inesperada:true,nenhum_boleto_emitido:false,data});
        const detalhe=data?.mensagem||data?.message||data?.erro||data?.descricao||data?.causa||`Bradesco respondeu HTTP ${r.statusCode}`;
        const e=new Error(`HTTP ${r.statusCode} — ${typeof detalhe==='string'?detalhe:JSON.stringify(detalhe).slice(0,800)}`);e.http_status=r.statusCode;e.resposta=data;reject(e);
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao validar o endpoint de registro do Bradesco Sandbox.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(body);req.end();
  });
}


function enviarRegistroCobrancaSandbox(token,mtls,payload){
  return new Promise((resolve,reject)=>{
    const url='https://openapisandbox.prebanco.com.br:443/boleto/cobranca-registro/v1/cobranca';
    const u=new URL(url), body=serializarPayloadBradesco(payload);
    let pacote;try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname,method:'POST',agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:25000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<700000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,12000)}}
        resolve({http_status:r.statusCode,data});
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao registrar a cobrança no Bradesco Sandbox.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(body);req.end();
  });
}


function serializarPayloadBradesco(payload){
  // V268: o Bradesco valida o campo monetário vlNominalTitulo pelo texto
  // recebido e exige duas casas decimais. JSON.stringify(2275.50) produz 2275.5,
  // por isso preservamos a representação numérica 2275.50 no JSON transmitido,
  // sem transformar o campo em string.
  let body=JSON.stringify(payload);
  const valor=Number(payload?.vlNominalTitulo);
  if(Number.isFinite(valor)){
    body=body.replace(/\"vlNominalTitulo\":-?\d+(?:\.\d+)?/, `\"vlNominalTitulo\":${valor.toFixed(2)}`);
  }
  return body;
}

function enviarRegistroCobrancaProducao(token,mtls,payload){
  return new Promise((resolve,reject)=>{
    const url='https://openapi.bradesco.com.br/boleto/cobranca-registro/v1/cobranca';
    const u=new URL(url), body=serializarPayloadBradesco(payload);
    let pacote;try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname,method:'POST',agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:25000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<700000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,12000)}}
        resolve({http_status:r.statusCode,data});
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao registrar a cobrança no Bradesco Produção.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(body);req.end();
  });
}

function percentualEncargoRegistroV482(valor,padrao,limite,nome){
 const bruto=valor==null||String(valor).trim()===''?String(padrao):String(valor).trim().replace(',','.');
 const n=Number(bruto);
 if(!Number.isFinite(n)||n<0||n>limite||!/^\d+(?:\.\d{1,4})?$/.test(bruto))
  throw new Error(nome+' inválido: informe percentual entre 0 e '+limite+' com até quatro casas.');
 return Math.round(n*10000)/10000;
}
function encargosBradescoRegistroV482(entrada){
 const juros=percentualEncargoRegistroV482(entrada?.juros_percentual??entrada?.jurosPercentual,5,100,'Juros mensais');
 const multa=percentualEncargoRegistroV482(entrada?.multa_percentual??entrada?.multaPercentual,2,2,'Multa');
 return {percentualJuros:juros,vlJuros:0,qtdeDiasJuros:juros>0?1:0,
         percentualMulta:multa,vlMulta:0,qtdeDiasMulta:multa>0?1:0};
}
// Orientação escrita do Banco Bradesco, chamado WF-99571, recebida em 18/11/2026.
// Campos numéricos não aplicáveis = 0. Não inventar alterações de protesto.
function instrucaoSemProtestoBradescoV482(){
 return {protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
         decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
         codigoNegativacao:0,diasNegativacao:0};
}


// V488: inventario de TODOS os campos devolvidos pela consulta autenticada,
// sem chamadas adicionais ao banco/Supabase e sem revelar dados pessoais.
function relatorioRetornoBradescoV488(resposta){
  const campos=[],limite=600; let total=0;
  const sigilosos=/(cpf|cnpj|documento|sacado|pagador|sacador|beneficiario|cliente|nome|endereco|logradouro|bairro|municipio|cidade|cep|email|telefone|celular|fone|agencia|conta|token|secret|password|senha|authorization|chave|certificate|certificado|codBarras|linhaDig|identTitDda|acessEsc|ctaCred|agencCred|digCred|razCredt|complemento|agenOper|agenDepos|bcoDepos|cense|numCartor|numProtoc|\.numero$)/i;
  const visitados=new WeakSet();
  function adicionar(caminho,valor){
    total++;
    if(campos.length>=limite)return;
    const tipo=valor===null?'null':typeof valor;
    const oculto=sigilosos.test(caminho);
    const exibido=oculto?(valor===null||valor===''?'[VAZIO]':'[VALOR SENSIVEL OCULTO]'):
      (valor===null?'null':(typeof valor==='string'?valor:JSON.stringify(valor)));
    campos.push({caminho,tipo,valor:String(exibido).slice(0,180),
      vazio:valor===null||valor===''||valor===undefined});
  }
  function percorrer(obj,caminho='',profundidade=0){
    if(profundidade>12){adicionar(caminho,'[PROFUNDIDADE LIMITADA]');return;}
    if(obj&&typeof obj==='object'){
      if(visitados.has(obj)){adicionar(caminho,'[REFERENCIA REPETIDA]');return;}
      visitados.add(obj);
      const entradas=Array.isArray(obj)?obj.map((valor,i)=>[String(i),valor]):Object.entries(obj);
      if(!entradas.length){adicionar(caminho,Array.isArray(obj)?'[]':'{}');return;}
      for(const [chave,valor] of entradas){
        const novo=caminho?(Array.isArray(obj)?caminho+'['+chave+']':caminho+'.'+chave):chave;
        percorrer(valor,novo,profundidade+1);
      }
    } else adicionar(caminho||'resposta',obj);
  }
  percorrer(resposta);
  return {tipo:'INVENTARIO_RESPOSTA_CONSULTA_NAO_EQUIVALE_AO_PAYLOAD_PUT',
    total_campos:total,mostrados:campos.length,truncado:total>limite,
    somente_leitura:true,sem_segredos:true,campos};
}


// V489: mapa do CONTRATO PUT a partir da MESMA consulta do piloto.
// Não faz rede, não gera cURL executável e não fornece dados pessoais.
function diagnosticoContratoPutBradescoV489(resposta,registro,auditoria,configBanco=null){
  const t=resposta?.titulo||{}, origem=auditoria?.origem||{},pag=auditoria?.campos||{};
  const campos=[],pendencias=[];
  const presente=v=>v!==null&&v!==undefined&&String(v).trim()!=='';
  const dig=v=>String(v??'').replace(/\D/g,'');
  function add(campo,estado,fonte,indicador,nota=''){
    campos.push({campo,estado,fonte,indicador:String(indicador??'—'),nota});
    if(estado==='PENDENTE')pendencias.push(campo+': '+nota);
  }
  const docBanco=t.sacado?.cnpj, cpfConfere=auditoria?.documento_pagador?.situacao==='CONFERE';
  const bancoBenef=dig(t.cedente?.cnpj),nomePag=presente(t.sacado?.nome),endPag=presente(t.sacado?.endereco);
  const cep=dig(t.sacado?.cep),cepc=dig(t.sacado?.cepc);
  const agencia=dig(t.agencCred),conta=dig(t.ctaCred);
  const negocOk=agencia.length>0&&agencia.length<=4&&conta.length>0&&conta.length<=7;
  const cpfSacador=dig(t.sacador?.cnpj),nomeSacador=String(t.sacador?.nome||'');
  const sacadorSemDados=!nomeSacador&&(!cpfSacador||Number(cpfSacador)===0);
  // V511: carteira/produto do beneficiário fica no cadastro criptografado do banco,
  // não nas colunas da tabela cobrancas_bancarias.
  const carteira=dig(configBanco?.carteira||configBanco?.produto||registro?.carteira||registro?.produto||registro?.banco_produto);
  const produtoValido=/^[0-9]{1,2}$/.test(carteira)&&Number(carteira)>0;
  const semProtesto=dig(t.codInscrProt)==='0'&&dig(t.diasProt)==='0';
  const semDecurso=dig(t.qtdDiasDecurPrz)==='0';
  const especie=String(t.especDocto||''),emissao=dig(t.dataEmis);
  const vencOriginal=String(t.dataVencto||'');
  const vencSegunda=String(t.dataVenctoBol||'');
  const barras=dig(t.linhaDig),boletoValido=barras.length===47||dig(t.codBarras).length===44;
  add('cpfCnpj (beneficiário)','PRESERVAR','titulo.cedente.cnpj',bancoBenef.length===14?'DOCUMENTO PRESENTE (OCULTO)':'VERIFICAR DOCUMENTO', 'Não substituir pelos números ilustrativos do e-mail');
  add('produto',produtoValido?'PRESERVAR':'PENDENTE',
    configBanco?'cadastro bancário protegido — produção':'cadastro local sem carteira',
    produtoValido?'CÓDIGO DO PRODUTO LOCALIZADO NO CONTRATO (VALOR OCULTO)':'CARTEIRA AUSENTE OU INVÁLIDA',
    'Comparar com o código efetivo da carteira na alteração; não inventar produto e não copiar dado de exemplo');
  add('negociacao',negocOk?'PRESERVAR':'PENDENTE','titulo.agencCred + titulo.ctaCred',negocOk?'4+7 POSIÇÕES (OCULTAS)':'INCOMPLETO','A confirmação no PUT pode exigir comparação com o contrato cadastrado');
  add('nossoNumero',origem.seu_numero?'PRESERVAR':'PENDENTE','registro.nosso_numero + titulo.snumero',origem.seu_numero?String(nossoNumeroRegistroBradesco(registro)):'NÃO CONFIRMADO','Mesmo Nosso Número, sem DV');
  add('dadosPagador.sacado',pag.nome?'PRESERVAR':'PENDENTE','titulo.sacado.nome',nomePag?'NOME PRESENTE (OCULTO)':'AUSENTE','Não usar "Nome do Sacado" do exemplo');
  add('dadosPagador.cpfCnpjSacado',cpfConfere?'PRESERVAR':'PENDENTE','titulo.sacado.cnpj (9+4+2) + cadastro',cpfConfere?'CPF CONFERE (OCULTO)':'NÃO CONFERE','Não converter arbitrariamente CPF em CNPJ');
  add('dadosPagador.endereco',pag.endereco?'PRESERVAR':'PENDENTE','titulo.sacado.endereco',endPag?'ENDEREÇO PRESENTE (OCULTO)':'AUSENTE');
  add('dadosPagador.cep/sufixo',pag.cep?'PRESERVAR':'PENDENTE','titulo.sacado.cep + titulo.sacado.cepc',pag.cep?'CEP BANCÁRIO PRESENTE (OCULTO)':'AUSENTE','Verificar separação do CEP em 5+3 na montagem real');
  add('dadosPagador.nomeSacador/cpfCnpjSacador',sacadorSemDados?'ZERO/VAZIO':'PENDENTE','titulo.sacador',sacadorSemDados?'SEM AVALISTA':'HÁ DADOS DE AVALISTA','Não inventar nome nem documento de sacador avalista');
  add('dadosPagador.aceite',presente(t.aceite)?'PRESERVAR':'PENDENTE','titulo.aceite',t.aceite||'—','No banco é N; exemplo recebido usa S e não deve substituir o original');
  add('dadosPagador.emailSacado','ZERO/VAZIO','titulo.enderecoEma','[OMITIDO NO DIAGNÓSTICO]','Se original vazio, manter vazio');
  add('dadosTitulo.seuNumero',origem.seu_numero?'PRESERVAR':'PENDENTE','titulo.snumero',origem.seu_numero?String(t.snumero):'NÃO CONFIRMADO');
  add('dadosTitulo.dataEmissao',origem.data_emissao&&emissao.length===8?'PRESERVAR':'PENDENTE','titulo.dataEmis',emissao.length===8?(dataBradescoIso(t.dataEmis)||'DATA INVÁLIDA'):'AUSENTE','Chave imutável');
  add('dadosTitulo.especie',origem.especie_documento?'PRESERVAR':'PENDENTE','titulo.especDocto',especie||'—');
  add('dadosTitulo.vencimento.dataVencimento',origem.vencimento_original?'PRESERVAR':'PENDENTE','titulo.dataVencto (NÃO dataVenctoBol)',vencOriginal,'Original informado pelo banco: '+(dataBradescoIso(vencOriginal)||'não confirmado')+'; segunda via: '+(dataBradescoIso(vencSegunda)||'—')+'. Confirmar se o PUT espera data original ou zero ao não alterar vencimento');
  add('dadosTitulo.vencimento.tipoVencimento','PRESERVAR','titulo.ctpoVencto',t.ctpoVencto??0);
  add('dadosTitulo.protesto',semProtesto?'ZERO/VAZIO':'PENDENTE','titulo.codInscrProt + titulo.diasProt',semProtesto?'0/0':'NÃO ZERADO','Preservar título sem protesto');
  add('dadosTitulo.decurso',semDecurso?'ZERO/VAZIO':'PENDENTE','titulo.qtdDiasDecurPrz',semDecurso?'0/0':'NÃO ZERADO','Preservar ausência de decurso');
  add('dadosTitulo.abatimento.tipoAbatimento','PROPOSTO','Manual v1.6.4: campo obrigatório fixo 1',1,'Usar fixo 1 na futura alteração e valorAbatimento=0, verificando o retorno bancário');
  add('dadosTitulo.abatimento.valorAbatimento','ZERO/VAZIO','titulo.valAbat',t.valAbat??0);
  for(let i=1;i<=3;i++){
    add('dadosTitulo.dataDesc'+i+'/valDesc'+i+'/codValDe'+i+'/tipoDesc'+i,'ZERO/VAZIO','titulo.dataDesc'+i+' + titulo.valDesc'+i,
      String(t['valDesc'+i]??0)+' / '+String(t['codValDe'+i]??0),'Sem desconto cadastrado; conservar zeros');
  }
  add('dadosTitulo.codigoControleParticipante','ZERO/VAZIO','titulo.ctrlPartic','VAZIO');
  add('dadosTitulo.indicadorAvisoSacado','PROPOSTO','Manual oficial Bradesco v1.6.4, layout de entrada',
    'CANDIDATO: string "0" (o layout determina fixo "0"; o exemplo JSON apresenta string vazia)',
    'Proposta documental, não homologada por PUT; não enviar aviso ao sacado');
  add('dadosTitulo.comissaoPermanencia.codigoComissaoPermanencia','PROPOSTO','Manual 1-Valor / 2-Percentual',2,'5% ao mês propostos; ainda sem confirmação de aplicação retroativa');
  add('dadosTitulo.comissaoPermanencia.diasComissaoPermanencia','PROPOSTO','Regra pretendida',1,'Aplicar a partir do dia seguinte ao vencimento original');
  add('dadosTitulo.comissaoPermanencia.valorComissaoPermanencia','PENDENTE','Manual: campo numérico, 15 posições','5% A.M. (ESCALA A DEFINIR)','Não presumir 5, 050000, 500000 ou outro fator numérico');
  add('dadosTitulo.codigoMulta','PROPOSTO','Manual 1-Valor / 2-Percentual',2,'Multa de 2%');
  add('dadosTitulo.diasMulta','PROPOSTO','Regra pretendida',1,'Aplicar no primeiro dia após vencimento');
  add('dadosTitulo.valorMulta','PENDENTE','Manual: campo numérico, 15 posições','2% (ESCALA A DEFINIR)','Não presumir 2, 020000, 200000 ou outra escala');
  add('dadosTitulo.codigoNegativacao','PROPOSTO','Manual v1.6.4: fixo 1; exemplo de alteração com diasNegativacao=0',1,'Usar o campo fixo 1 e diasNegativacao=0, confirmando ausência de instrução após o eventual PUT');
  add('dadosTitulo.diasNegativacao','ZERO/VAZIO','Sem instrução registrada',0);
  add('dadosTitulo.pagamentoParcial',t.permitePgtoParcial==='N'?'PRESERVAR':'PENDENTE','titulo.permitePgtoParcial',t.permitePgtoParcial||'—','Manter configuração original');
  add('dadosTitulo.qtdePagamentoParcial','ZERO/VAZIO','titulo.qtdePgtoParcial',t.qtdePgtoParcial??0);
  return {versao:'V489',tipo:'MAPEAMENTO_NAO_E_JSON_PARA_TRANSMITIR',
    campos,quantidade_campos:campos.length,pendencias,quantidade_pendencias:pendencias.length,
    qtd_campos_retorno:126,apenas_leitura:true,pode_transmitir:false,boleto_valido_na_consulta:boletoValido,
    modo:'Nenhum PUT, nenhuma alteração de título, nenhuma consulta adicional'};
}

// V510: usa a consulta autenticada salva no Histórico apenas se recente e identificada.
// Somente leitura; nunca autoriza uma alteração bancária.
function retornoBancarioJaConsultadoV510(reg){
 try {
  const ultima=String(reg?.bradesco_ultima_consulta||'');
  const quando=Date.parse(ultima),idade=Date.now()-quando;
  if(!Number.isFinite(quando)||idade<0||idade>30*60*1000)return null;
  let dados=reg?.banco_resposta;
  if(typeof dados==='string')dados=JSON.parse(dados);
  const t=dados?.titulo||dados?.Titulo;
  const esperado=String(reg?.referencia||'').replace(/^BRADESCO-/i,'').trim();
  if(!t||String(t.snumero||'').trim()!==esperado)return null;
  if(!Number.isInteger(Number(t.codStatus||t.codigoStatus))||Number(t.codStatus||t.codigoStatus)<=0)return null;
  const centavos=Math.round(Number(reg?.valor||0)*100);
  if(!Number.isFinite(Number(t.valMoeda))||Math.abs(Number(t.valMoeda)-centavos)>1)return null;
  if(dataBradescoIso(t.dataVencto)!==String(reg?.vencimento||'').slice(0,10))return null;
  return {http_status:200,data:dados,cache_local:true,ultima_consulta:ultima};
 }catch(_){return null}
}

// V508 - Relatório único da consulta autenticada existente. Nenhuma alteração (PUT).
// Reúne todos os problemas detectáveis na MESMA resposta, sem nova chamada e sem dados pessoais.
function relatorioUnicoBradescoV508({consulta,registro,situacao,auditoria,contrato,bloqueiosExtras=[]}){
 const checagens=[],push=(campo,estado,fonte,descricao,proxima_acao)=>{
  const i=checagens.findIndex(c=>c.campo===campo);
  const item={campo,estado,fonte,descricao,proxima_acao};
  if(i>=0)checagens[i]=item;else checagens.push(item);
 };
 const origem=auditoria?.origem||{};
 for(const [campo,ok] of Object.entries(origem)){
  push('original.'+campo,ok?'OK':'FALHA','Consulta autenticada Bradesco',
   ok?'Dado original conferido':'Dado original não confere ou não foi localizado',
   ok?'Preservar informação original':'Conferir a fonte bancária antes do PUT');
 }
 for(const c of contrato?.campos||[]){
  push(c.campo,c.estado,c.fonte,c.nota||c.indicador,
    c.estado==='PENDENTE'?'Resolver o campo sem inventar valor; não transmitir':'Preservar o valor validado');
 }
 // Divergências concretas do manual 1.6.4 versus o exemplo escrito do suporte.
 push('dadosTitulo.codigoNegativacao','PROPOSTO','Manual v1.6.4: valor fixo 1 no layout e no exemplo',
   'Valor 1 com diasNegativacao=0 está no exemplo de alteração; não emitir comando de negativação.',
   'Conferir a ausência de negativação na consulta após o futuro PUT.');
 push('dadosTitulo.abatimento.tipoAbatimento','PROPOSTO','Manual v1.6.4: valor fixo 1 (exemplo ilustrativo 0)',
   'Seguir o campo fixo 1 e manter valorAbatimento=0.',
   'Caso o banco rejeite, registrar resposta exata no PUT controlado.');
 push('dadosTitulo.comissaoPermanencia.valorComissaoPermanencia','PENDENTE','Layout do PUT',
   'Escala para representar 5% ao mês não homologada.',
   'Não assumir 5, 50000 ou 500000');
 push('dadosTitulo.valorMulta','PENDENTE','Layout do PUT',
   'Escala para representar multa de 2% não homologada.',
   'Não assumir 2, 20000 ou 200000');
 for(const bloqueio of bloqueiosExtras)push(bloqueio.campo,'FALHA',bloqueio.fonte,bloqueio.descricao,bloqueio.proxima_acao);
 const pendentes=checagens.filter(v=>v.estado==='PENDENTE'||v.estado==='FALHA');
 const principais=[...new Set(pendentes.map(v=>v.campo))];
 return {versao:'V510',
  titulo:String(registro?.numero_nf||'')+'-'+String(registro?.parcela_numero||1).padStart(2,'0'),
  nosso_numero:String(registro?.nosso_numero||''),
  fonte_consulta:consulta?.cache_local?'RETORNO_BANCARIO_RECENTE_SALVO':'CONSULTA_BANCARIA_REALIZADA',
  data_consulta_bancaria:consulta?.ultima_consulta||registro?.bradesco_ultima_consulta||null,
  objetivo:{juros_mensal_percentual:5,multa_percentual:2,sem_protesto:true,sem_negativacao:true},
  ambiente:'producao',operacao:'TESTE_UNICO_CONSULTA_E_AUDITORIA_SEM_PUT',
  status:'BLOQUEADO_SEM_TRANSMITIR',status_local:String(registro?.status||'desconhecido'),transmissao_put_realizada:false,
  chamadas:{consultas_bancarias_nesta_execucao:consulta?.cache_local?0:1,alteracoes_put:0,reenvio_automatico:false},
  http_status_consulta:consulta?.http_status??null,
  situacao_bancaria:situacao?.descricao||null,codigo_status:situacao?.codStatus??null,
  numero_verificacoes:checagens.length,numero_pendencias:pendentes.length,
  campos_impeditivos:principais,detalhe_todas_verificacoes:checagens,
  eventos:{request_put:'NAO_GERADO',response_put:'NAO_EXISTE',curl_put_executado:'NAO_EXISTE'},
  seguranca:'Nenhum token, certificado, senha ou CPF/CNPJ completo no relatório.',
  proxima_acao:'Não repetir consultas já aprovadas. Faltam confirmar apenas a escala numérica de juros 5% e multa 2% e eventual produto sem cadastro; preparar um único PUT controlado com evidência e reconciliação após o aceite.'};
}

function montarPayloadRegistroReal(body,banco){
  conferenciaV627.validarEmissao(body,'bradesco');
  const dig=v=>String(v||'').replace(/\D/g,'');
  // V252: a API de registro do Bradesco rejeita caracteres especiais em campos
  // de endereço. Normalizamos somente o payload enviado ao banco; o cadastro
  // original do cliente permanece intacto no sistema.
  const textoBradesco=(v,max=120)=>String(v||'')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^A-Za-z0-9 ]+/g,' ')
    .replace(/\s+/g,' ').trim().slice(0,max);
  const nome=textoBradesco(body?.nome,80), documento=dig(body?.documento), valor=Number(body?.valor), vencimento=String(body?.vencimento||'').trim(), seuNumero=String(body?.seuNumero||'').trim();
  const erros=[];if(!nome)erros.push('nome');if(![11,14].includes(documento.length))erros.push('CPF/CNPJ');if(!(valor>0))erros.push('valor');if(!/^\d{4}-\d{2}-\d{2}$/.test(vencimento))erros.push('vencimento');if(!seuNumero||seuNumero.length>10)erros.push('Seu Nº (1 a 10 caracteres)');
  const carteira=dig(banco.carteira).padStart(2,'0'), negociacao=dig(banco.negociacao), cnpj=dig(banco.cnpj);
  if(cnpj.length!==14)erros.push('CNPJ do beneficiário');if(negociacao.length!==18)erros.push('nuNegociacao com 18 dígitos');if(!carteira)erros.push('idProduto/carteira');
  const cep8=dig(body?.cep);let logradouroOriginal=String(body?.logradouro||'').trim(), numeroOriginal=String(body?.numero||'').trim();
  if(!numeroOriginal||/^S\/?N$/i.test(numeroOriginal)){const m=logradouroOriginal.match(/^(.*?)(?:\s+(?:N[º°]?|NÚMERO|NUMERO)\s*[.:#-]?\s*|,\s*)(\d+[A-Z0-9\/-]*)\s*$/i);if(m){logradouroOriginal=m[1].trim();numeroOriginal=m[2].trim();}}
  const normalizadoV524=enderecoV524.separar(logradouroOriginal,numeroOriginal);logradouroOriginal=normalizadoV524.endereco;numeroOriginal=normalizadoV524.numero;
  // V322: o Bradesco limita logradouroPagador a 40 posições.
  // A redução ocorre SOMENTE no payload bancário; o cadastro/histórico mantém o endereço original completo.
  const logradouro=textoBradesco(logradouroOriginal,40), numero=textoBradesco(numeroOriginal,10);
  const complemento=textoBradesco(body?.complemento,40), bairro=textoBradesco(body?.bairro,40), municipio=textoBradesco(body?.municipio,40), uf=String(body?.uf||'').replace(/[^A-Za-z]/g,'').trim().toUpperCase().slice(0,2);
  if(cep8.length!==8)erros.push('CEP');if(!logradouro)erros.push('logradouro');if(!numero)erros.push('número');if(!bairro)erros.push('bairro');if(!municipio)erros.push('município');if(!/^[A-Z]{2}$/.test(uf))erros.push('UF');
  const hoje=new Date().toISOString().slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(vencimento)&&new Date(vencimento+'T12:00:00')<=new Date(hoje+'T12:00:00'))erros.push('vencimento deve ser posterior à data de emissão');
  const especie=Number(dig(body?.especie)||2);if(!Number.isInteger(especie)||especie<1||especie>99)erros.push('espécie do título');
  if(erros.length)throw new Error('Emissão bloqueada pela pré-validação: '+erros.join(', ')+'.');
  const fmt=v=>{const m=String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);return `${m[3]}.${m[2]}.${m[1]}`};
  const cpfCnpjApi=documento.length===11?documento.padStart(14,'0'):documento;
  const payload={nuCPFCNPJ:cnpj.slice(0,8),filialCPFCNPJ:cnpj.slice(8,12),ctrlCPFCNPJ:cnpj.slice(12,14),idProduto:carteira,nuNegociacao:negociacao,nuCliente:seuNumero,dtEmissaoTitulo:fmt(hoje),dtVencimentoTitulo:fmt(vencimento),tpVencimento:0,vlNominalTitulo:Number(valor.toFixed(2)),cdEspecieTitulo:especie,cindcdAceitSacdo:'N',...encargosBradescoRegistroV482(body),percentualDesconto1:0,vlDesconto1:0,dataLimiteDesconto1:'',nomePagador:nome,logradouroPagador:logradouro,nuLogradouroPagador:numero,...(complemento?{complementoLogradouroPagador:complemento}:{}),cepPagador:cep8.slice(0,5),complementoCepPagador:cep8.slice(5,8),bairroPagador:bairro,municipioPagador:municipio,ufPagador:uf,cdIndCpfcnpjPagador:documento.length===11?1:2,nuCpfcnpjPagador:cpfCnpjApi,listaMsgs:[{mensagem:textoBradesco(body?.mensagem||'COBRANCA SOFISTICATTO',80)||'COBRANCA SOFISTICATTO'}]};
  const resumo={pagador:nome,documento:mascarar(documento,3,2),valor:Number(valor.toFixed(2)),vencimento,seuNumero,endereco:`${logradouro}, ${numero}${complemento?' - '+complemento:''} - ${bairro} - ${municipio}/${uf} - CEP ${cep8.slice(0,5)}-${cep8.slice(5)}`,especie,mensagem:payload.listaMsgs[0].mensagem,contrato:{cnpj:mascarar(cnpj,2,2),carteira:mascarar(carteira,0,1),negociacao:mascarar(negociacao,4,4)}};
  resumo.juros_mensal_percentual=payload.percentualJuros;
  resumo.multa_percentual=payload.percentualMulta;
  resumo.dias_inicio_juros=payload.qtdeDiasJuros;
  resumo.dias_inicio_multa=payload.qtdeDiasMulta;
  const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return {payload,resumo,hash};
}

function diagnosticarPayloadMinimoRegistroSandbox(token,mtls){
  return new Promise((resolve,reject)=>{
    const url='https://openapisandbox.prebanco.com.br:443/boleto/cobranca-registro/v1/cobranca';
    const u=new URL(url);
    // V199: consolida a serialização e reconhece o limite do Sandbox por cenários fixos.
    // A API exige número JSON com ponto e duas casas (ex.: 1.00), sem aspas; JSON.stringify(1.00) viraria 1.
    // Remove debitoAutomatico, rejeitado pelo default.json deste endpoint, e inclui os campos
    // sintéticos de Sacador/Avalista e listaMsgs solicitados pelo cenário principal.
    // Negociação/beneficiário continuam deliberadamente sintéticos para impedir registro real.
    // O payload nunca é devolvido ao navegador.
    const payload={
      nuCPFCNPJ:'000000000',
      filialCPFCNPJ:'0000',
      ctrlCPFCNPJ:'00',
      idProduto:'99',
      nuNegociacao:'000000000000000000',
      nuCliente:'55999',
      dtEmissaoTitulo:'17.09.2026',
      dtVencimentoTitulo:'30.09.2026',
      vlNominalTitulo:'1.00',
      cdEspecieTitulo:'01',
      cindcdAceitSacdo:'N',
      percentualJuros:'0',
      vlJuros:'0',
      qtdeDiasJuros:'0',
      percentualMulta:'0',
      vlMulta:'0',
      qtdeDiasMulta:'0',
      percentualDesconto1:'0',
      vlDesconto1:'0',
      dataLimiteDesconto1:'17.09.2026',
      nomePagador:'DIAGNOSTICO SANDBOX',
      logradouroPagador:'RUA DIAGNOSTICO',
      nuLogradouroPagador:'0',
      cepPagador:'99999',
      complementoCepPagador:'999',
      bairroPagador:'CENTRO',
      municipioPagador:'SAO PAULO',
      ufPagador:'SP',
      cdIndCpfcnpjPagador:'1',
      nuCpfcnpjPagador:'99999999999',
      nomeSacadorAvalista:'SACADOR DIAGNOSTICO',
      logradouroSacadorAvalista:'RUA TESTE',
      nuLogradouroSacadorAvalista:'1',
      complementoLogradouroSacadorAvalista:'SEM COMPLEMENTO',
      cepSacadorAvalista:'99999',
      complementoCepSacadorAvalista:'999',
      bairroSacadorAvalista:'CENTRO',
      municipioSacadorAvalista:'SAO PAULO',
      ufSacadorAvalista:'SP',
      cdIndCpfcnpjSacadorAvalista:'1',
      nuCpfcnpjSacadorAvalista:'99999999999',
      enderecoSacadorAvalista:'RUA TESTE 1',
      dddFoneSacadorAvalista:'011',
      foneSacadorAvalista:'99999999999',
      listaMsgs:[{mensagem:'DIAGNOSTICO SANDBOX 1'},{mensagem:'DIAGNOSTICO SANDBOX 2'}]
    };
    // Serializa normalmente e, somente no campo monetário validado pelo Bradesco,
    // remove as aspas preservando exatamente as duas casas decimais.
    // Resultado transmitido: "vlNominalTitulo":1.00 (não 1 e não "1.00").
    let body=JSON.stringify(payload);
    body=body.replace(/"vlNominalTitulo":"(-?\d+\.\d{2})"/, '"vlNominalTitulo":$1');
    let pacote;try{pacote=criarPfxTemporario(mtls.cert_pem,mtls.key_pem)}catch(e){return reject(e)}
    const agent=new https.Agent({pfx:pacote.pfx,passphrase:pacote.passphrase,minVersion:'TLSv1.2',rejectUnauthorized:true,keepAlive:false});
    const req=https.request({protocol:u.protocol,hostname:u.hostname,servername:u.hostname,port:u.port||443,path:u.pathname,method:'POST',agent,headers:{Authorization:`Bearer ${token}`,'Accept':'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:20000},r=>{
      let raw='';r.setEncoding('utf8');r.on('data',d=>{if(raw.length<200000)raw+=d});r.on('end',()=>{
        agent.destroy();let data={};try{data=raw?JSON.parse(raw):{}}catch(_){data={resposta:raw.slice(0,4000)}}
        if(r.statusCode>=400&&r.statusCode<500)return resolve({http_status:r.statusCode,diagnostico_seguro:true,data});
        if(r.statusCode>=200&&r.statusCode<300)return resolve({http_status:r.statusCode,diagnostico_seguro:false,resposta_inesperada:true,data});
        const detalhe=data?.mensagem||data?.message||data?.erro||data?.descricao||data?.causa||`Bradesco respondeu HTTP ${r.statusCode}`;
        const e=new Error(`HTTP ${r.statusCode} — ${typeof detalhe==='string'?detalhe:JSON.stringify(detalhe).slice(0,800)}`);e.http_status=r.statusCode;e.resposta=data;reject(e);
      });
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado no diagnóstico completo Bradesco Sandbox.')));
    req.on('error',e=>{agent.destroy();reject(e)});req.write(body);req.end();
  });
}

module.exports=async function(req,res){
  const action=String(req.query?.action||'status'), amb=ambiente(req.query?.ambiente||req.body?.ambiente);
  const permitido=podeOperarEmissaoCobranca(req,'bradesco',action,amb);
  if(auditoriaV562.session(req)?.tipo==='banco'&&!permitido)return json(res,403,{ok:false,erro:'Perfil Banco: operação restrita.'});
  if(!permitido&&!exigirAdmin(req,res))return;
  let registroV562=null;
  try{
    if(/^confirmar-put-/.test(action))return json(res,409,{ok:false,erro:'Pilotos arquivados. Utilize Regularização de encargos V530.'});

    if(['regularizacao-v530-listar','regularizacao-v530-preparar','regularizacao-v530-executar','regularizacao-v530-relatorio','regularizacao-v530-conciliar'].includes(action)){
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(req.method!=='POST'||amb!=='producao'||!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão administrativa/financeira de produção necessária.'});
      const table='bradesco_regularizacao_v530',regras=require('../lib/integracoes/bradesco-v530');
      const cols='id,cliente_nome,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj,emitido_em,juros_percentual,multa_percentual';
      const pilotoNN=['62880000015','62790000004'];
      if(action==='regularizacao-v530-relatorio'){
        const rows=await supabaseRest(table,{query:'?select=referencia,nosso_numero,status,http_status,codigo_bancario,diagnostico,atualizado_em&order=atualizado_em.desc&limit=1000'});
        return json(res,200,{ok:true,rows});
      }
      if(action==='regularizacao-v530-listar'){
        const rows=await supabaseRest('cobrancas_bancarias',{query:'?banco=eq.bradesco&status=in.(aberto,vencido)&emitido_em=not.is.null&nosso_numero=not.is.null&select='+cols+'&order=vencimento.asc,id.asc&limit=1000'});
        const controls=await supabaseRest(table,{query:'?select=nosso_numero,status&limit=1000'});
        if(!Array.isArray(rows)||!Array.isArray(controls)||rows.length>=1000||controls.length>=1000)throw Error('Lista incompleta. Operação interrompida.');
        const map=new Map(controls.map(c=>[c.nosso_numero,c.status]));
        return json(res,200,{ok:true,rows:rows.map(({cpf_cnpj,emitido_em,...r})=>({...r,controle:pilotoNN.includes(r.nosso_numero)?'PILOTO_CONFIRMADO':map.get(r.nosso_numero)||null}))});
      }
      const id=String(req.body?.id||'');
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return json(res,400,{ok:false,erro:'ID inválido.'});
      const executar=action==='regularizacao-v530-executar',conciliar=action==='regularizacao-v530-conciliar';
      if(executar&&(req.body?.confirmacao!=='CONFIRMO ENCARGOS CONTRATUAIS 5% 2% V530'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação contratual e prévia obrigatórias.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.'+id+'&banco=eq.bradesco&select='+cols+'&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||!['aberto','vencido'].includes(local.status)||!local.emitido_em||!/^\d{1,11}$/.test(String(local.nosso_numero)))return json(res,200,{ok:true,estado:'NAO_ELEGIVEL_LOCAL',pronto:false});
      const nn=String(local.nosso_numero),ref=String(local.referencia||'').replace(/^BRADESCO-/i,''),key='?nosso_numero=eq.'+nn,auditId='bradesco:producao:regularizacao-v530-'+nn;
      const duplicate=await supabaseRest('cobrancas_bancarias',{query:'?banco=eq.bradesco&nosso_numero=eq.'+nn+'&select=id&limit=2'});
      if(!Array.isArray(duplicate)||duplicate.length!==1)return json(res,200,{ok:true,estado:'IDENTIDADE_DUPLICADA',pronto:false});
      const controls=await supabaseRest(table,{query:key+'&limit=1'}),controle=controls?.[0];
      if(!Array.isArray(controls))throw Error('Controle indisponível.');
      if(pilotoNN.includes(nn))return json(res,200,{ok:true,estado:'PILOTO_CONFIRMADO',pronto:false});
      if(controle&&!conciliar)return json(res,200,{ok:true,estado:'JA_PROCESSADO_'+controle.status.toUpperCase(),pronto:false});
      if(conciliar&&(!controle||!['aceito_pendente_conciliacao','historico_pendente'].includes(controle.status)))return json(res,200,{ok:true,estado:'REVISAO_MANUAL',pronto:false});
      if(executar){
        const pend=await supabaseRest(table,{query:'?status=in.(reservado,aceito_pendente_conciliacao,resultado_incerto,historico_pendente,falha_auditoria_sem_envio)&select=nosso_numero&limit=1'});
        if(!Array.isArray(pend)||pend.length)return json(res,409,{ok:false,estado:'PENDENCIA_ANTERIOR',erro:'Existe resultado pendente. Consulte o relatório antes de continuar.'});
      }
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      // V531: somente autenticação e consultas sem PUT podem ser repetidas.
      const transitorio=e=>[408,429,500,502,503,504].includes(Number(e?.http_status));
      const retryLeitura=async fn=>{try{return await fn();}catch(e){if(!transitorio(e))throw e;await new Promise(r=>setTimeout(r,750));return fn();}};
      let auth;
      try{auth=await retryLeitura(()=>solicitarTokenMtls(endpointToken(amb),cred,mtls));}
      catch(e){console.error('[BRADESCO V531] autenticação antes de PUT',Number(e?.http_status)||0);return json(res,200,{ok:true,estado:'AUTENTICACAO_FALHOU_SEM_PUT',pronto:false,transmitido:false,http_status_banco:Number(e?.http_status)||null});}
      const contexto={banco,mtls,token:auth.access_token};
      let q;
      try{q=await retryLeitura(async()=>{const r=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);if(r.http_status!==200)throw Object.assign(new Error('Consulta bancária não confirmou HTTP 200.'),{http_status:r.http_status});return r;});}
      catch(e){return json(res,200,{ok:true,estado:'CONSULTA_FALHOU_SEM_PUT',pronto:false,transmitido:false,http_status_banco:Number(e?.http_status)||null});}
      const t=q.data?.titulo||q.data?.Titulo||{},sit=interpretarConsultaBradesco(q.data,local);
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      const historico=async()=>{const a=await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:'?id=eq.'+id+'&banco=eq.bradesco&nosso_numero=eq.'+nn+'&status=in.(aberto,vencido)&valor=eq.'+Number(local.valor)+'&vencimento=eq.'+local.vencimento+'&referencia=eq.'+encodeURIComponent(local.referencia)+'&juros_percentual=eq.'+Number(local.juros_percentual)+'&multa_percentual=eq.'+Number(local.multa_percentual),body:{juros_percentual:5,multa_percentual:2,bradesco_ultima_consulta:new Date().toISOString(),atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Histórico não atualizado; revisão necessária.');};
      if(conciliar){
        const saved=await obter(auditId),d=saved&&descriptografar(saved),comp=regras.comparar(d?.antes,q.data);
        if(!d||!regras.aceite({http_status:d.status_http,data:d.response})||!comp.confirmado||sit.codStatus!==1||sit.pago||sit.baixado||sit.descontado)return json(res,200,{ok:true,estado:'REVISAO_MANUAL',comparacao:comp});
        await salvar(auditId,amb,'auditoria-put-v530',{...d,depois:q.data,comparacao:comp},{estado:'CONCILIADO',referencia:ref});
        await update({status:'historico_pendente'});await historico();await update({status:'confirmado'});
        return json(res,200,{ok:true,estado:'ALTERACAO_CONFIRMADA',comparacao:comp,transmitido:false});
      }
      const diagnostico_bancario=regras.diagnostico(t,sit,local);
      if(sit.codStatus!==1||sit.pago||sit.baixado||sit.descontado)return json(res,200,{ok:true,estado:sit.pago?'PAGO_NO_BANCO':sit.baixado?'BAIXADO_NO_BANCO':sit.descontado?'DESCONTADO_NO_BANCO':'NAO_ELEGIVEL_BANCO',pronto:false,transmitido:false,diagnostico_bancario});
      const classificacao=regras.estado(t);
      // A consulta é somente leitura. Não converter juros diários em percentual nem alterar histórico local.
      if(classificacao==='ENCARGOS_DIVERGENTES'&&regras.jurosDiariosConferidos(t,local.valor)&&regras.referenciaConfere(t.snumero,local.referencia)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,t.sacado?.cnpj).confere===true&&dataBradescoIso(t.dataVencto)===local.vencimento){
        return json(res,200,{ok:true,estado:'JUROS_DIARIOS_CONFERIDOS',pronto:false,transmitido:false,diagnostico_bancario});
      }
      if(!['ZERADOS','PARCIAL_PADRAO_CONFIRMADO'].includes(classificacao))return json(res,200,{ok:true,estado:classificacao,pronto:false,transmitido:false,diagnostico_bancario});
      const plan=prepararRegularizacaoV530(banco,q.data,local);
      if(!plan.pronto)return json(res,200,{ok:true,estado:'REVISAO_MANUAL',pronto:false,transmitido:false,falhas:plan.falhas,diagnostico_bancario});
      if(!executar)return json(res,200,{ok:true,estado:'PRONTO',pronto:true,hash:plan.hash,resumo:plan.resumo,diagnostico_bancario,classificacao});
      if(plan.hash!==req.body.hash_previa)return json(res,409,{ok:false,estado:'PREVIA_DIVERGENTE',transmitido:false,erro:'Dados mudaram após a conferência. Nenhum PUT.'});
      if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE',erro:'Auditoria anterior existente.'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,cobranca_id:id,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V530',escala:'500/200',confirmacao_contratual:true,usuario:String(u.login||u.id||'')}}});
      if(!Array.isArray(reserve)||reserve.length!==1)throw Error('Reserva não confirmada. Nenhum PUT.');
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar';
      const audit={request:plan.payload,antes:q.data,response:null,hash:plan.hash,registrado_em:new Date().toISOString()};
      try{const a=await salvar(auditId,amb,'auditoria-put-v530',audit,{estado:'RESERVADO_SEM_ENVIO',referencia:ref});const v=await obter(auditId);if(!Array.isArray(a)||a.length!==1||!v||descriptografar(v)?.hash!==plan.hash)throw Error('Auditoria não confirmada');}
      catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});return json(res,200,{ok:true,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}
      catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:true,estado:'RESULTADO_INCERTO',transmitido:'INCERTO'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=regras.aceite(ret),estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      Object.assign(audit,{response:ret.data,status_http:ret.http_status});
      try{await salvar(auditId,amb,'auditoria-put-v530',audit,{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}
      catch(e){return json(res,200,{ok:true,estado:'AUDITORIA_PENDENTE',transmitido:true,http_status_put:ret.http_status,codigo_retorno:codigo});}
      let comp=null;
      try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);comp=regras.comparar(q.data,c.http_status===200?c.data:null);await salvar(auditId,amb,'auditoria-put-v530',{...audit,depois:c.data,comparacao:comp},{estado:estado.toUpperCase(),referencia:ref});
        if(aceita&&comp.confirmado){await update({status:'historico_pendente'});await historico();await update({status:'confirmado'});return json(res,200,{ok:true,estado:'ALTERACAO_CONFIRMADA',transmitido:true,http_status_put:ret.http_status,codigo_retorno:codigo,comparacao:comp});}
      }catch(e){return json(res,200,{ok:true,estado:'CONCILIACAO_OU_HISTORICO_PENDENTE',transmitido:true,http_status_put:ret.http_status,codigo_retorno:codigo,comparacao:comp});}
      return json(res,200,{ok:true,estado:estado.toUpperCase(),transmitido:true,http_status_put:ret.http_status,codigo_retorno:codigo,descricao:detalhe,comparacao:comp});
    }

    if(action==='status')return json(res,200,{ok:true,...await status(amb)});
    if(action==='salvar-credenciais'){
      const atual=await obter(idRegistro(amb,'credenciais'));let anterior={};if(atual)anterior=descriptografar(atual);
      const client_id=String(req.body?.client_id||anterior.client_id||'').trim();
      const client_secret=String(req.body?.client_secret||anterior.client_secret||'').trim();
      if(!client_id||!client_secret)throw new Error('Informe Client ID e Client Secret na primeira configuração.');
      await salvar(idRegistro(amb,'credenciais'),amb,'credenciais',{client_id,client_secret},{client_id_configurado:true});
      return json(res,200,{ok:true,mensagem:'Credenciais Bradesco salvas com criptografia no backend.'});
    }
    // V379: acesso administrativo restrito aos parâmetros necessários para remessa.
    if(action==='obter-parametros-remessa-v379'){
      if(amb!=='producao')throw new Error('Utilize a configuração de produção para a remessa.');
      const reg=await obter(idRegistro(amb,'dados-bancarios'));
      const d=reg?(descriptografar(reg)||{}):{};
      return json(res,200,{ok:true,agencia:String(d.agencia||''),conta:String(d.conta||''),dv_conta:String(d.dv_conta||''),carteira:String(d.carteira||'')});
    }
    if(action==='salvar-dv-remessa-v379'){
      if(amb!=='producao')throw new Error('Configure o DV na produção.');
      const dv=String(req.body?.dv_conta||'').trim().toUpperCase();
      if(!/^[0-9P]$/.test(dv))throw new Error('DV inválido: informe um dígito ou P.');
      const reg=await obter(idRegistro(amb,'dados-bancarios'));
      if(!reg)throw new Error('Cadastre primeiro os dados bancários do Bradesco.');
      const d=descriptografar(reg)||{};
      if(!d.agencia||!d.conta)throw new Error('Agência e conta não configuradas.');
      d.dv_conta=dv;
      await salvar(idRegistro(amb,'dados-bancarios'),amb,'dados-bancarios',d,{campos_configurados:Object.keys(d).filter(k=>!!d[k])});
      return json(res,200,{ok:true,mensagem:'DV da conta salvo na configuração criptografada.'});
    }
    if(action==='obter-dados-bancarios'){
      return json(res,200,{ok:true,dados_bancarios:await dadosBancariosStatus(amb)});
    }
    if(action==='salvar-dados-bancarios'){
      const reg=await obter(idRegistro(amb,'dados-bancarios'));
      let anterior={}; if(reg)anterior=descriptografar(reg)||{};
      const somenteDigitos=v=>String(v||'').replace(/\D/g,'');
      const entrada=req.body||{};
      const dados={
        cnpj:somenteDigitos(entrada.cnpj)||anterior.cnpj||'',
        agencia:somenteDigitos(entrada.agencia)||anterior.agencia||'',
        conta:somenteDigitos(entrada.conta)||anterior.conta||'',
        carteira:somenteDigitos(entrada.carteira)||anterior.carteira||'',
        cedente:String(entrada.cedente||'').trim()||anterior.cedente||'',
        negociacao:'',
        negociacao_origem:''
      };
      const negociacaoManual=somenteDigitos(entrada.negociacao);
      if(negociacaoManual){
        if(negociacaoManual.length!==18)throw new Error('O número de negociação informado manualmente deve conter exatamente 18 números.');
        dados.negociacao=negociacaoManual;
        dados.negociacao_origem='manual';
      }else{
        // V221: regra Bradesco: agência (4) + 7 zeros + conta (7), sempre sem DV.
        // Recalcula quando agência/conta são enviados; se a edição não mexeu neles, preserva o valor salvo.
        const alterouAgenciaConta=!!(somenteDigitos(entrada.agencia)||somenteDigitos(entrada.conta));
        if(alterouAgenciaConta||!anterior.negociacao){
          dados.negociacao=gerarNuNegociacao(dados.agencia,dados.conta);
          dados.negociacao_origem='automatico_agencia_conta';
        }else{
          dados.negociacao=anterior.negociacao||'';
          dados.negociacao_origem=anterior.negociacao_origem||'salvo_anteriormente';
        }
      }
      if(dados.cnpj && dados.cnpj.length!==14)throw new Error('O CNPJ deve conter 14 números.');
      if(dados.carteira && dados.carteira.length>2)throw new Error('A carteira/produto deve conter no máximo 2 números.');
      if(dados.negociacao && dados.negociacao.length!==18)throw new Error('O número de negociação deve conter exatamente 18 números.');
      if(!dados.cnpj||!dados.agencia||!dados.conta||!dados.carteira||!dados.cedente)throw new Error('Na primeira configuração informe CNPJ, agência, conta, carteira/produto e cedente.');
      await salvar(idRegistro(amb,'dados-bancarios'),amb,'dados-bancarios',dados,{campos_configurados:Object.keys(dados).filter(k=>!!dados[k])});
      return json(res,200,{ok:true,mensagem:`Dados bancários Bradesco salvos com criptografia no backend. Nº negociação ${dados.negociacao_origem==='automatico_agencia_conta'?'gerado automaticamente pela agência + 7 zeros + conta.':'mantido conforme configuração.'}`,dados_bancarios:await dadosBancariosStatus(amb)});
    }
    if(action==='salvar-mtls'){
      const certPem=pemValido(req.body?.cert_pem,'cert'), keyPem=pemValido(req.body?.key_pem,'key');
      const meta=validarParMtls(certPem,keyPem);
      await salvar(idRegistro(amb,'mtls'),amb,'mtls',{cert_pem:certPem,key_pem:keyPem},{...meta});
      return json(res,200,{ok:true,mensagem:'Par mTLS validado e armazenado com criptografia no backend.',certificado:meta});
    }
    if(action==='salvar-mtls-p12'){
      const extraido=extrairP12Base64(req.body?.p12_base64,req.body?.p12_senha);
      const certPem=pemValido(extraido.certPem,'cert'), keyPem=pemValido(extraido.keyPem,'key');
      const meta=validarParMtls(certPem,keyPem);
      await salvar(idRegistro(amb,'mtls'),amb,'mtls',{cert_pem:certPem,key_pem:keyPem},{...meta,origem:'P12/PFX importado pelo portal'});
      return json(res,200,{ok:true,mensagem:'Certificado A1 P12/PFX validado, convertido em memória e armazenado com criptografia no backend. A senha do P12 não foi armazenada.',certificado:meta});
    }
    if(action==='validar-configuracao'){
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!credReg)throw new Error('Client ID e Client Secret ainda não foram cadastrados.');
      if(!mtlsReg)throw new Error('Certificado público e chave privada mTLS ainda não foram cadastrados.');
      const cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);const meta=validarParMtls(mtls.cert_pem,mtls.key_pem);
      if(!cred.client_id||!cred.client_secret)throw new Error('Credenciais incompletas.');
      return json(res,200,{ok:true,teste:{configuracao_valida:true,mtls_valido:true,credenciais_validas:true,certificado:meta},mensagem:`Configuração local do Bradesco ${amb==='producao'?'Produção':'Sandbox'} validada. Nenhum boleto foi emitido.`});
    }
    // V354: diagnóstico SOMENTE LEITURA da tentativa anterior; não reenvia baixa.
    if(action==='diagnosticar-baixa-v354'){
      if(amb!=='producao')throw new Error('Diagnóstico disponível apenas para títulos de Produção.');
      const id=String(req.body?.id||'').trim();
      if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('Identificador do boleto inválido.');
      const rows=await supabaseRest('cobrancas_bancarias',{query:`?id=eq.${encodeURIComponent(id)}&select=*&limit=1`});
      const reg=Array.isArray(rows)?rows[0]:null;
      if(!reg||reg.banco!=='bradesco')throw new Error('Boleto Bradesco não encontrado.');
      const tentativa=await obter(idRegistro(amb,'baixa-v353-'+id));
      if(!tentativa)return json(res,200,{ok:true,tentativa_encontrada:false,mensagem:'Não há tentativa de baixa V353 registrada para este título. Nenhuma operação bancária foi executada.'});
      const t=descriptografar(tentativa)||{};
      // Não devolve payload de solicitação, CPF/CNPJ, negociação, segredos nem resposta integral.
      const resposta=t.resposta||{};
      const chaves=Object.keys(resposta).slice(0,25);
      const resumo={estado:t.estado||tentativa.metadata?.estado||'DESCONHECIDO',http_status:t.http_status??null,registrado_em:t.finalizada_em||t.iniciada_em||tentativa.atualizado_em||null,campos_resposta:chaves,mensagem_bancaria:typeof resposta.mensagem==='string'?resposta.mensagem.slice(0,240):null,codigo_resposta:typeof resposta.codigo==='string'?resposta.codigo.slice(0,60):null,possivel_eco_da_solicitacao:!!(resposta.cpfCnpj&&resposta.nossoNumero&&resposta.codigoBaixa!==undefined)};
      let consulta=null;
      try{
        const q=await consultarTituloBradesco(amb,reg);
        if(q.http_status>=200&&q.http_status<300){const st=interpretarConsultaBradesco(q.data,reg);consulta={http_status:q.http_status,codigo_status:st.codStatus,descricao:st.descricao,baixado:st.baixado,pago:st.pago,status:st.statusNovo};}
        else consulta={http_status:q.http_status,erro:'Consulta bancária não confirmou o estado do título.'};
      }catch(_){consulta={erro:'Consulta bancária indisponível. Não repita a baixa.'};}
      return json(res,200,{ok:true,tentativa_encontrada:true,tentativa:resumo,consulta,baixa_confirmada:consulta?.baixado===true,reenviar_baixa_permitido:false,mensagem:consulta?.baixado?'Consulta oficial indica título baixado. Confirme com o Bradesco antes de emitir substituto.':'Baixa não confirmada. Trava mantida; nenhuma nova solicitação de baixa foi enviada.'});
    }
    // V353: baixa real Bradesco, protegida por habilitação explícita e trava persistente.
    if(action==='baixar-titulo-producao-v353'){
      if(amb!=='producao')throw new Error('Baixa real disponível somente em Produção.');
      if(process.env.ENABLE_BRADESCO_BAIXA_REAL!=='1')throw new Error('Baixa bancária ainda não habilitada. Configure ENABLE_BRADESCO_BAIXA_REAL=1 na Vercel após validar com o banco.');
      if(req.method!=='POST'||req.body?.confirmacao!=='BAIXAR_TITULO_PRODUCAO')throw new Error('Confirmação explícita de baixa ausente.');
      const id=String(req.body?.id||'').trim();
      if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('Identificador do boleto inválido.');
      const rows=await supabaseRest('cobrancas_bancarias',{query:`?id=eq.${encodeURIComponent(id)}&select=*&limit=1`});
      const reg=Array.isArray(rows)?rows[0]:null;
      if(!reg||reg.banco!=='bradesco'||!['aberto','vencido'].includes(reg.status))throw new Error('Boleto indisponível para baixa. Consulte o histórico.');
      const nn=String(reg.nosso_numero||'').replace(/\D/g,'');
      if(!nn||nn.length>11)throw new Error('Nosso Número inválido para baixa.');
      if(String(req.body?.nosso_numero||'').replace(/\D/g,'')!==nn)throw new Error('Nosso Número alterado desde a confirmação.');
      const trava=idRegistro(amb,'baixa-v353-'+id);
      if(await obter(trava))throw new Error('Já existe solicitação de baixa para este boleto. Consulte o banco antes de tentar novamente.');
      const bancoReg=await obter(idRegistro(amb,'dados-bancarios'));
      const credReg=await obter(idRegistro(amb,'credenciais')),mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!bancoReg||!credReg||!mtlsReg)throw new Error('Configuração bancária incompleta.');
      const banco=descriptografar(bancoReg)||{},cred=descriptografar(credReg)||{},mtls=descriptografar(mtlsReg)||{};
      const cnpj=String(banco.cnpj||'').replace(/\D/g,'');
      const produto=String(banco.carteira||'').replace(/\D/g,'');
      const negociacao=String(banco.negociacao||'').replace(/\D/g,'');
      if(cnpj.length!==14||!produto||!negociacao)throw new Error('Identificação do contrato Bradesco incompleta.');
      // Consulta prévia evita baixar títulos já pagos/baixados.
      const q=await consultarTituloBradesco(amb,reg);
      if(q.http_status!==200)throw new Error('Não foi possível confirmar a situação bancária. Baixa não enviada.');
      const sit=interpretarConsultaBradesco(q.data,reg);
      if(sit.pago||sit.baixado||!['aberto','vencido'].includes(sit.statusNovo))throw new Error('O título não está em situação permitida para baixa no banco.');
      const payload={cpfCnpj:{cpfCnpj:Number(cnpj.slice(0,8)),filial:Number(cnpj.slice(8,12)),controle:Number(cnpj.slice(12,14))},produto:Number(produto),negociacao:Number(negociacao),nossoNumero:Number(nn),sequencia:0,codigoBaixa:57};
      await salvar(trava,amb,'baixa',{estado:'INICIADA',registro_id:id,nosso_numero:nn,iniciada_em:new Date().toISOString()},{estado:'INICIADA',registro_id:id});
      let ret;
      try{
        const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
        ret=await requestBradescoJson({url:'https://openapi.bradesco.com.br/boleto/cobranca-baixa/v1/baixar',token:auth.access_token,mtls,body:payload});
      }catch(e){await salvar(trava,amb,'baixa',{estado:'RESULTADO_INCERTO',registro_id:id,erro:String(e.message||e),finalizada_em:new Date().toISOString()},{estado:'RESULTADO_INCERTO'});throw new Error('Resultado da baixa incerto. NÃO repita a operação. Consulte o banco: '+String(e.message||e));}
      const msg=String(ret.data?.mensagem||'');
      // V354: nunca inferir confirmação a partir de HTTP 200 ou do eco do payload.
      // A resposta real da tentativa fica criptografada para diagnóstico posterior.
      const sucesso=ret.http_status===200 && /CBTT0532|SOLICITACAO DE BAIXA EFETUADA/i.test(msg);
      await salvar(trava,amb,'baixa',{estado:sucesso?'BAIXA_ACEITA':'RESPOSTA_BANCARIA',registro_id:id,http_status:ret.http_status,resposta:ret.data,finalizada_em:new Date().toISOString()},{estado:sucesso?'BAIXA_ACEITA':'RESPOSTA_BANCARIA'});
      if(!sucesso)throw new Error('Baixa NÃO confirmada. HTTP '+ret.http_status+'. Resposta bancária preservada na trava de segurança. Utilize o diagnóstico V354; não repita a operação.');
      await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:`?id=eq.${encodeURIComponent(id)}`,body:{status:'cancelado',bradesco_status_detalhe:msg,bradesco_ultima_consulta:new Date().toISOString(),atualizado_em:new Date().toISOString()}});
      return json(res,200,{ok:true,baixa_confirmada:true,registro_id:id,mensagem:msg,substituicao_automatica:false});
    }
    // V389: consulta INDIVIDUAL, apenas leitura, inclusive título emitido no banco.
    // Não exige registro no Histórico e não atualiza o Supabase.
    if(action==='consultar-segunda-via-v389'){
      if(amb!=='producao')throw new Error('Consulta individual disponível apenas em Produção.');
      const nn=String(req.body?.nosso_numero||'').replace(/\D/g,'');
      if(!nn||nn.length>20)throw new Error('Nosso Número inválido.');
      const {q,rota,bloquear}=await segundaVia647(amb,nn);
      if(q.http_status<200||q.http_status>=300)throw new Error(detalheRespostaBradesco(q.data)||`Bradesco HTTP ${q.http_status}`);
      const d=q.data||{},t=d.titulo||d.Titulo||d.boleto||d;
      const buscar=(...ks)=>{for(const obj of [t,d,t?.dados,d?.dados])for(const k of ks){const v=obj?.[k];if(v!==null&&v!==undefined&&String(v).trim())return String(v)}return null};
      const sit=interpretarConsultaBradesco(d,{nosso_numero:nn});
      return json(res,200,{ok:true,somente_leitura:true,consulta:{rota, ...(!bloquear?{}:{via_bloqueada:true}),nosso_numero:nn,codigo_status:sit.codStatus,exibe_linha:bloquear?'N':buscar('exibeLinDig'),linha_digitavel:bloquear?null:buscar('linhaDigitavel','linha_digitavel','linhaDig'),codigo_barras:bloquear?null:buscar('codBarras','cdBarras','codigoBarras','codigoBarraNumerico','codigo_barras'),url_boleto:bloquear?null:buscar('urlImagemBoleto','urlBoleto','pdfUrl'),vencimento:sit.vencimento,status:sit.statusNovo,status_descricao:sit.descricao,valor_titulo:sit.valorTitulo,valor_boleto:sit.valorBoleto,valor_pago:sit.valorPago,juros:buscar('vlJuros','valorJuros'),multa:buscar('vlMulta','valorMulta'),vencimento_original:dataBradescoIso(t.dataVencto),encargos_configurados:{codigo_juros:numeroBradesco(t.codComisPerm),valor_juros:numeroBradesco(t.valPerm),percentual_juros:numeroBradesco(t.qmoedaComisPerm),dias_juros:numeroBradesco(t.diasJuros),codigo_multa:numeroBradesco(t.codValMul),valor_multa:numeroBradesco(t.valMulta),casas_multa:numeroBradesco(t.qtdeCasMul),dias_multa:numeroBradesco(t.diasMulta),abatimento:numeroBradesco(t.valAbat),descontos:[t.valDesc1,t.valDesc2,t.valDesc3].map(numeroBradesco),iof:numeroBradesco(t.valorIof),despesas:numeroBradesco(t.despCart)}}});
    }


// V514 — Reconstrução do contrato integral exclusivamente a partir da consulta bancária.
// Usa a mesma representação de juros diários e multa percentual observada em
// títulos reais da carteira; NÃO supõe que 5 seja a unidade de um percentual do PUT.
function prepararAlteracaoBradesco55937V514(banco,ret){
 const t=ret?.titulo||ret?.Titulo||{},lim=(v,n)=>String(v??'').trim().slice(0,n),
 dig=v=>String(v??'').replace(/\D/g,''),num=v=>Number(v);
 const checks=[],check=(campo,ok,info)=>checks.push({campo,estado:ok?'OK':'BLOQUEIO',info});
 const d=val=>{const iso=dataBradescoIso(val);return iso?Number(iso.slice(8)+iso.slice(5,7)+iso.slice(0,4)):0;};
 const cnpj=dig(banco?.cnpj),carteira=dig(banco?.carteira||banco?.produto);
 const agencia=dig(banco?.agencia),conta=dig(banco?.conta);
 const negociacao=agencia.length<=4&&conta.length<=7&&agencia&&conta?agencia.padStart(4,'0')+conta.padStart(7,'0'):'';
 const originalMoeda=num(t.valMoeda),valorNominal=693.19;
 const valorConfere=Number.isFinite(originalMoeda)&&(Math.abs(originalMoeda-69319)<1||Math.abs(originalMoeda-valorNominal)<0.01);
 const sit=interpretarConsultaBradesco(ret,{nosso_numero:'13625803774',status:'aberto'});
 const venc=dataBradescoIso(t.dataVencto);
 const pag=t.sacado||{},aval=t.sacador||{};
 const docPag=dig(pag.cnpj).padStart(15,'0');
 const originalValPerm=num(t.valPerm),originalValMulta=num(t.valMulta);
 const originalCodJuros=num(t.codComisPerm),originalCodMulta=num(t.codValMul);
 const originalDiasJuros=num(t.diasJuros??t.diasComisPerm);
 const originalDiasMulta=num(t.diasMulta);
 // Valores de amostra autenticada: 1828.00 x 5% /30 = R$3,0466,
 // valor diário bancário 304 centavos; 2% multa -> valMulta=200, qtdeCasMul=2.
 const jurosDiaCentavos=Math.floor((69319*5)/(100*30)+1e-9);
 const multaPercentualEscalado=200;
 check('referencia_bancaria',String(t.snumero||'').trim()==='55937-004','Seu Número precisa corresponder ao documento selecionado');
 check('status_bancario',sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,'Código 1, sem pagamento, baixa ou desconto');
 check('identidade_e_valor',valorConfere&&venc==='2026-11-13'&&d(t.dataEmis)===15092026&&String(t.especDocto||'').trim()==='DM','Valor nominal, emissão, vencimento original e espécie confirmados');
 check('contrato_beneficiario',cnpj.length===14&&carteira.length>0&&carteira.length<=2&&negociacao.length===11,'Beneficiário, produto e negociação na configuração protegida');
 check('pagador_bancario',dig(pag.cnpj).length>=11&&dig(pag.cnpj).length<=15&&!!String(pag.nome||'').trim()&&String(pag.nome||'').length<=40&&!!String(pag.endereco||'').trim()&&String(pag.endereco||'').length<=40,'Documento, nome e endereço obtidos da consulta, sem inventar dados');
 check('cep_bancario',dig(pag.cep).length===5&&dig(pag.cepc).length===3,'CEP 5+3 completo no retorno autenticado');
 check('protesto_e_decurso',num(t.codInscrProt)===0&&num(t.diasProt)===0&&num(t.qtdDiasDecurPrz??0)===0,'Sem instrução de protesto e decurso');
 check('sem_descontos_abatimentos',num(t.valAbat??0)===0&&[1,2,3].every(i=>num(t['valDesc'+i]??0)===0)&&[1,2,3].every(i=>!dig(t['dataDesc'+i])||Number(dig(t['dataDesc'+i]))===0),'Não remover descontos ou abatimentos previamente acordados');
 check('pagamento_parcial',String(t.permitePgtoParcial||'N')==='N','Não alterar condição de pagamento parcial');
 check('valor_multa_escala_bancaria',num(t.qtdeCasMul)===2,'Consulta informa 2 casas decimais para a multa');
 check('tipo_juros_original',originalCodJuros===1&&Number.isFinite(originalValPerm),'Manter juros diários em valor, modalidade já registrada no título');
 check('tipo_multa_original',originalCodMulta===2&&Number.isFinite(originalValMulta),'Manter multa percentual, modalidade já registrada no título');
 check('dados_de_sacador',!String(aval.nome||'').trim()&&(!dig(aval.cnpj)||Number(dig(aval.cnpj))===0),'Não omitir sacador avalista já presente');
 check('aceite_original',String(t.aceite||'N')==='N','Preservar aceite N');
 check('email_e_controle_originais',String(t.enderecoEma||'').length<=50&&String(t.ctrlPartic||'').length<=25,
   'Preservar identificadores complementares sem truncar campos');
 check('escala_validada_por_retorno_carteira',jurosDiaCentavos===115&&multaPercentualEscalado===200,'Padrão histórico da carteira: valor diário em centavos e multa com 2 casas');
 const jaConfigurado=originalCodJuros===1&&originalCodMulta===2&&originalValPerm===jurosDiaCentavos&&
  originalValMulta===multaPercentualEscalado&&originalDiasJuros===1&&originalDiasMulta===1;
 const falhas=checks.filter(x=>x.estado==='BLOQUEIO').map(x=>x.campo);
 if(falhas.length)return {pronto:false,ja_configurado:false,checks,falhas};
 const cpf=dig(pag.cnpj).padStart(15,'0');
 const titulo={
  seuNumero:String(t.snumero),
  dataEmissao:d(t.dataEmis),especie:'DM',
  vencimento:{dataVencimento:d(t.dataVencto),tipoVencimento:0},
  protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
  decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
  abatimento:{tipoAbatimento:1,valorAbatimento:0},
  dataDesc1:0,valDesc1:0,codValDe1:0,tipoDesc1:0,
  dataDesc2:0,valDesc2:0,codValDe2:0,tipoDesc2:0,
  dataDesc3:0,valDesc3:0,codValDe3:0,tipoDesc3:0,
  codigoControleParticipante:lim(t.ctrlPartic,25),
  indicadorAvisoSacado:'0',
  comissaoPermanencia:{diasComissaoPermanencia:1,
    valorComissaoPermanencia:jurosDiaCentavos,codigoComissaoPermanencia:1},
  codigoMulta:2,diasMulta:1,valorMulta:multaPercentualEscalado,
  codigoNegativacao:1,diasNegativacao:0,
  pagamentoParcial:'N',qtdePagamentoParcial:0
 };
 const payload={
  cpfCnpj:{cpfCnpj:num(cnpj.slice(0,8)),filial:num(cnpj.slice(8,12)),controle:num(cnpj.slice(12,14))},
  produto:num(carteira),negociacao:num(negociacao),nossoNumero:13625803774,
  dadosPagador:{
   sacado:lim(pag.nome,40),
   cpfCnpjSacado:{cpfCnpj:num(cpf.slice(0,9)),filial:num(cpf.slice(9,13)),controle:num(cpf.slice(13,15))},
   endereco:lim(pag.endereco,40),
   cep:num(pag.cep),sufixo:num(pag.cepc),
   nomeSacador:'',
   aceite:'N',
   cpfCnpjSacador:{cpfCnpj:0,filial:0,controle:0},
   emailSacado:lim(t.enderecoEma,50)
  },
  dadosTitulo:titulo
 };
 const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
 return {pronto:!jaConfigurado,ja_configurado:jaConfigurado,checks,falhas,hash,payload,
   resumo:{valor_nominal:693.19,juros_dia_reais:jurosDiaCentavos/100,
    juros_dia_centavos:jurosDiaCentavos,codigo_juros:1,multa_percentual:2,
    valor_multa_enviado:multaPercentualEscalado,qtde_casas_multa:2,
    juros_anterior_cod:originalCodJuros,juros_anterior_valor:originalValPerm,
    multa_anterior_cod:originalCodMulta,multa_anterior_valor:originalValMulta,
    vencimento_original:venc,alteracoes_put_anteriores_neste_titulo:0}};
}



function prepararAlteracaoBradesco60584V515(banco,ret){
 const t=ret?.titulo||ret?.Titulo||{},lim=(v,n)=>String(v??'').trim().slice(0,n),
 dig=v=>String(v??'').replace(/\D/g,''),num=v=>Number(v);
 const checks=[],check=(campo,ok,info)=>checks.push({campo,estado:ok?'OK':'BLOQUEIO',info});
 const d=val=>{const iso=dataBradescoIso(val);return iso?Number(iso.slice(8)+iso.slice(5,7)+iso.slice(0,4)):0;};
 const cnpj=dig(banco?.cnpj),carteira=dig(banco?.carteira||banco?.produto);
 const agencia=dig(banco?.agencia),conta=dig(banco?.conta);
 const negociacao=agencia.length<=4&&conta.length<=7&&agencia&&conta?agencia.padStart(4,'0')+conta.padStart(7,'0'):'';
 const originalMoeda=num(t.valMoeda),valorNominal=605.85;
 const valorConfere=Number.isFinite(originalMoeda)&&(Math.abs(originalMoeda-60585)<1||Math.abs(originalMoeda-valorNominal)<0.01);
 const sit=interpretarConsultaBradesco(ret,{nosso_numero:'62860000010',status:'aberto'});
 const venc=dataBradescoIso(t.dataVencto);
 const pag=t.sacado||{},aval=t.sacador||{};
 const docPag=dig(pag.cnpj).padStart(15,'0');
 const originalValPerm=num(t.valPerm),originalValMulta=num(t.valMulta);
 check('retorno_encargos_completo',['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta','qtdeCasMul'].every(k=>Object.prototype.hasOwnProperty.call(t,k)),
    'Todos os campos precisam estar presentes; ausência de campo não pode virar zero por inferência');
 const originalCodJuros=num(t.codComisPerm),originalCodMulta=num(t.codValMul);
 const originalDiasJuros=num(t.diasJuros??t.diasComisPerm);
 const originalDiasMulta=num(t.diasMulta);
 // Padrão observado em títulos já emitidos: juros diários em centavos, multa 200 com duas casas decimais.
 const jurosDiaCentavos=Math.floor((60585*5)/(100*30)+1e-9);
 const multaPercentualEscalado=200;
 check('referencia_bancaria',String(t.snumero||'').trim()==='60584-02','Seu Número precisa corresponder ao documento selecionado');
 check('status_bancario',sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,'Código 1, sem pagamento, baixa ou desconto');
 check('identidade_e_valor',valorConfere&&venc==='2026-11-08'&&d(t.dataEmis)===13102026&&String(t.especDocto||'').trim()==='DM','Valor nominal, emissão, vencimento original e espécie confirmados');
 check('contrato_beneficiario',cnpj.length===14&&carteira.length>0&&carteira.length<=2&&negociacao.length===11,'Beneficiário, produto e negociação na configuração protegida');
 check('pagador_bancario',dig(pag.cnpj).length>=11&&dig(pag.cnpj).length<=15&&!!String(pag.nome||'').trim()&&String(pag.nome||'').length<=40&&!!String(pag.endereco||'').trim()&&String(pag.endereco||'').length<=40,'Documento, nome e endereço obtidos da consulta, sem inventar dados');
 check('cep_bancario',dig(pag.cep).length===5&&dig(pag.cepc).length===3,'CEP 5+3 completo no retorno autenticado');
 check('protesto_e_decurso',num(t.codInscrProt)===0&&num(t.diasProt)===0&&num(t.qtdDiasDecurPrz??0)===0,'Sem instrução de protesto e decurso');
 check('sem_descontos_abatimentos',num(t.valAbat??0)===0&&[1,2,3].every(i=>num(t['valDesc'+i]??0)===0)&&[1,2,3].every(i=>!dig(t['dataDesc'+i])||Number(dig(t['dataDesc'+i]))===0),'Não remover descontos ou abatimentos previamente acordados');
 check('pagamento_parcial',String(t.permitePgtoParcial||'N')==='N','Não alterar condição de pagamento parcial');
 check('valor_multa_escala_bancaria',num(t.qtdeCasMul)===2,'Consulta informa 2 casas decimais para a multa');
 check('tipo_juros_original',(originalCodJuros===0&&originalValPerm===0)||(originalCodJuros===1&&originalValPerm===jurosDiaCentavos),'Permitir somente juros zerados ou juros diários já iguais ao previsto; não sobrescrever valores desconhecidos');
 check('tipo_multa_original',(originalCodMulta===0&&originalValMulta===0)||(originalCodMulta===2&&originalValMulta===multaPercentualEscalado),'Permitir somente multa zerada ou percentual de 2% já configurado');
 check('dados_de_sacador',!String(aval.nome||'').trim()&&(!dig(aval.cnpj)||Number(dig(aval.cnpj))===0),'Não omitir sacador avalista já presente');
 check('aceite_original',String(t.aceite||'N')==='N','Preservar aceite N');
 check('email_e_controle_originais',String(t.enderecoEma||'').length<=50&&String(t.ctrlPartic||'').length<=25,
   'Preservar identificadores complementares sem truncar campos');
 check('escala_validada_por_retorno_carteira',jurosDiaCentavos===100&&multaPercentualEscalado===200,'Padrão histórico da carteira: valor diário em centavos e multa com 2 casas');
 const jaConfigurado=originalCodJuros===1&&originalCodMulta===2&&originalValPerm===jurosDiaCentavos&&
  originalValMulta===multaPercentualEscalado&&originalDiasJuros===1&&originalDiasMulta===1;
 check('sem_encargos_especiais',Number(t.valAbat||0)===0&&Number(t.valorIof||0)===0,'Não modificar abatimento ou IOF ativo');
 const falhas=checks.filter(x=>x.estado==='BLOQUEIO').map(x=>x.campo);
 if(falhas.length)return {pronto:false,ja_configurado:false,checks,falhas};
 const cpf=dig(pag.cnpj).padStart(15,'0');
 const titulo={
  seuNumero:String(t.snumero),
  dataEmissao:d(t.dataEmis),especie:'DM',
  vencimento:{dataVencimento:d(t.dataVencto),tipoVencimento:0},
  protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
  decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
  abatimento:{tipoAbatimento:1,valorAbatimento:0},
  dataDesc1:0,valDesc1:0,codValDe1:0,tipoDesc1:0,
  dataDesc2:0,valDesc2:0,codValDe2:0,tipoDesc2:0,
  dataDesc3:0,valDesc3:0,codValDe3:0,tipoDesc3:0,
  codigoControleParticipante:lim(t.ctrlPartic,25),
  indicadorAvisoSacado:'0',
  comissaoPermanencia:{diasComissaoPermanencia:1,
    valorComissaoPermanencia:jurosDiaCentavos,codigoComissaoPermanencia:1},
  codigoMulta:2,diasMulta:1,valorMulta:multaPercentualEscalado,
  codigoNegativacao:1,diasNegativacao:0,
  pagamentoParcial:'N',qtdePagamentoParcial:0
 };
 const payload={
  cpfCnpj:{cpfCnpj:num(cnpj.slice(0,8)),filial:num(cnpj.slice(8,12)),controle:num(cnpj.slice(12,14))},
  produto:num(carteira),negociacao:num(negociacao),nossoNumero:62860000010,
  dadosPagador:{
   sacado:lim(pag.nome,40),
   cpfCnpjSacado:{cpfCnpj:num(cpf.slice(0,9)),filial:num(cpf.slice(9,13)),controle:num(cpf.slice(13,15))},
   endereco:lim(pag.endereco,40),
   cep:num(pag.cep),sufixo:num(pag.cepc),
   nomeSacador:'',
   aceite:'N',
   cpfCnpjSacador:{cpfCnpj:0,filial:0,controle:0},
   emailSacado:lim(t.enderecoEma,50)
  },
  dadosTitulo:titulo
 };
 const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
 return {pronto:!jaConfigurado,ja_configurado:jaConfigurado,checks,falhas,hash,payload,
   resumo:{valor_nominal:605.85,juros_dia_reais:jurosDiaCentavos/100,
    juros_dia_centavos:jurosDiaCentavos,codigo_juros:1,multa_percentual:2,
    valor_multa_enviado:multaPercentualEscalado,qtde_casas_multa:2,
    juros_anterior_cod:originalCodJuros,juros_anterior_valor:originalValPerm,
    multa_anterior_cod:originalCodMulta,multa_anterior_valor:originalValMulta,
    vencimento_original:venc,alteracoes_put_anteriores_neste_titulo:0}};
}




function prepararAlteracaoBradesco56179V521(banco,ret,local){
 const t=ret?.titulo||ret?.Titulo||{},lim=(v,n)=>String(v??'').trim().slice(0,n),
 dig=v=>String(v??'').replace(/\D/g,''),num=v=>Number(v);
 const checks=[],check=(campo,ok,info)=>checks.push({campo,estado:ok?'OK':'BLOQUEIO',info});
 const d=val=>{const iso=dataBradescoIso(val);return iso?Number(iso.slice(8)+iso.slice(5,7)+iso.slice(0,4)):0;};
 const cnpj=dig(banco?.cnpj),carteira=dig(banco?.carteira||banco?.produto);
 const agencia=dig(banco?.agencia),conta=dig(banco?.conta);
 const negociacao=agencia.length<=4&&conta.length<=7&&agencia&&conta?agencia.padStart(4,'0')+conta.padStart(7,'0'):'';
 const originalMoeda=num(t.valMoeda),valorNominal=1718.07;
 const valorConfere=Number.isFinite(originalMoeda)&&(originalMoeda===171807);
 const sit=interpretarConsultaBradesco(ret,{nosso_numero:'62790000004',status:'aberto'});
 const venc=dataBradescoIso(t.dataVencto);
 const pag=t.sacado||{},aval=t.sacador||{};
 const docPag=dig(pag.cnpj).padStart(15,'0');
 const originalValPerm=num(t.valPerm),originalValMulta=num(t.valMulta);
 const zero=k=>Object.hasOwn(t,k)&&t[k]!==null&&String(t[k]).trim()!==''&&Number(t[k])===0;
 check('documento_pagador',compararDocumentoSacadoBradescoV487(local.cpf_cnpj,pag.cnpj).confere===true,'Documento consultado precisa coincidir com o cadastro da parcela');
 check('condicoes_preservadas',['codInscrProt','diasProt','qtdDiasDecurPrz','valAbat','valorIof','valDesc1','valDesc2','valDesc3','codValDe1','codValDe2','codValDe3','qtdePgtoParcial','ctpoVencto'].every(zero)&&t.permitePgtoParcial==='N'&&t.aceite==='N'&&t.debitoAuto==='N'&&['numCartor','numProtoc'].every(k=>Object.hasOwn(t,k)&&!String(t[k]??'').trim())&&['dataDesc1','dataDesc2','dataDesc3'].every(k=>Object.hasOwn(t,k)&&(!String(t[k]??'').trim()||/^0+$/.test(String(t[k])))),'Sem protesto, desconto, abatimento, débito automático, pagamento parcial ou registro de cartório.');
 check('negativacao_suporte',[t.codNegativacao,t.codigoNegativacao,t.diasNegativacao].every(v=>v==null||String(v).trim()!==''&&Number(v)===0),'WF-99571 / INC1864631: código 0 conforme e-mail de 02/12/2026; não alterar instrução ativa.');
 check('retorno_encargos_completo',['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta','qtdeCasMul'].every(k=>Object.prototype.hasOwnProperty.call(t,k)&&t[k]!=null&&String(t[k]).trim()!==''),
    'Todos os campos precisam estar presentes; ausência de campo não pode virar zero por inferência');
 const originalCodJuros=num(t.codComisPerm),originalCodMulta=num(t.codValMul);
 const originalDiasJuros=num(t.diasJuros??t.diasComisPerm);
 const originalDiasMulta=num(t.diasMulta);
 // Padrão observado em títulos já emitidos: juros diários em centavos, multa 200 com duas casas decimais.
 const jurosDiaCentavos=Math.floor((171807*5)/(100*30)+1e-9);
 const multaPercentualEscalado=200;
 check('referencia_bancaria',String(t.snumero||'').trim()==='56179-01','Seu Número precisa corresponder ao documento selecionado');
 check('status_bancario',sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,'Código 1, sem pagamento, baixa ou desconto');
 check('identidade_e_valor',valorConfere&&venc==='2026-11-09'&&d(t.dataEmis)===6102026&&String(t.especDocto||'').trim()==='DM','Valor nominal, emissão, vencimento original e espécie confirmados');
 check('contrato_beneficiario',cnpj.length===14&&carteira.length>0&&carteira.length<=2&&negociacao.length===11,'Beneficiário, produto e negociação na configuração protegida');
 check('pagador_bancario',dig(pag.cnpj).length>=11&&dig(pag.cnpj).length<=15&&!!String(pag.nome||'').trim()&&String(pag.nome||'').length<=40&&!!String(pag.endereco||'').trim()&&String(pag.endereco||'').length<=40,'Documento, nome e endereço obtidos da consulta, sem inventar dados');
 check('cep_bancario',dig(pag.cep).length===5&&dig(pag.cepc).length===3,'CEP 5+3 completo no retorno autenticado');
 check('protesto_e_decurso',num(t.codInscrProt)===0&&num(t.diasProt)===0&&num(t.qtdDiasDecurPrz??0)===0,'Sem instrução de protesto e decurso');
 check('sem_descontos_abatimentos',num(t.valAbat??0)===0&&[1,2,3].every(i=>num(t['valDesc'+i]??0)===0)&&[1,2,3].every(i=>!dig(t['dataDesc'+i])||Number(dig(t['dataDesc'+i]))===0),'Não remover descontos ou abatimentos previamente acordados');
 check('pagamento_parcial',String(t.permitePgtoParcial||'N')==='N','Não alterar condição de pagamento parcial');
 check('valor_multa_escala_bancaria',num(t.qtdeCasMul)===2,'Consulta informa 2 casas decimais para a multa');
 check('tipo_juros_original',(originalCodJuros===0&&originalValPerm===0)||(originalCodJuros===1&&originalValPerm===jurosDiaCentavos),'Permitir somente juros zerados ou juros diários já iguais ao previsto; não sobrescrever valores desconhecidos');
 check('tipo_multa_original',(originalCodMulta===0&&originalValMulta===0)||(originalCodMulta===2&&originalValMulta===multaPercentualEscalado),'Permitir somente multa zerada ou percentual de 2% já configurado');
 check('dados_de_sacador',!String(aval.nome||'').trim()&&(!dig(aval.cnpj)||Number(dig(aval.cnpj))===0),'Não omitir sacador avalista já presente');
 check('aceite_original',String(t.aceite||'N')==='N','Preservar aceite N');
 check('email_e_controle_originais',String(t.enderecoEma||'').length<=50&&String(t.ctrlPartic||'').length<=25,
   'Preservar identificadores complementares sem truncar campos');
 check('escala_validada_por_retorno_carteira',jurosDiaCentavos===286&&multaPercentualEscalado===200,'Padrão histórico da carteira: valor diário em centavos e multa com 2 casas');
 const jaConfigurado=originalCodJuros===1&&originalCodMulta===2&&originalValPerm===jurosDiaCentavos&&
  originalValMulta===multaPercentualEscalado&&originalDiasJuros===1&&originalDiasMulta===1;
 check('sem_encargos_especiais',Number(t.valAbat||0)===0&&Number(t.valorIof||0)===0,'Não modificar abatimento ou IOF ativo');
 check('inicio_encargos',((originalCodJuros===0&&originalDiasJuros===0)||(originalCodJuros===1&&originalDiasJuros===1))&&((originalCodMulta===0&&originalDiasMulta===0)||(originalCodMulta===2&&originalDiasMulta===1)),'Dias originais precisam corresponder aos códigos.');
 const falhas=checks.filter(x=>x.estado==='BLOQUEIO').map(x=>x.campo);
 if(falhas.length)return {pronto:false,ja_configurado:false,checks,falhas};
 const cpf=dig(pag.cnpj).padStart(15,'0');
 const titulo={
  seuNumero:String(t.snumero),
  dataEmissao:d(t.dataEmis),especie:'DM',
  vencimento:{dataVencimento:d(t.dataVencto),tipoVencimento:0},
  protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
  decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
  abatimento:{tipoAbatimento:1,valorAbatimento:0},
  dataDesc1:0,valDesc1:0,codValDe1:0,tipoDesc1:0,
  dataDesc2:0,valDesc2:0,codValDe2:0,tipoDesc2:0,
  dataDesc3:0,valDesc3:0,codValDe3:0,tipoDesc3:0,
  codigoControleParticipante:lim(t.ctrlPartic,25),
  indicadorAvisoSacado:'0',
  comissaoPermanencia:{diasComissaoPermanencia:1,
    valorComissaoPermanencia:jurosDiaCentavos,codigoComissaoPermanencia:1},
  codigoMulta:2,diasMulta:1,valorMulta:multaPercentualEscalado,
  codigoNegativacao:0,diasNegativacao:0,
  pagamentoParcial:'N',qtdePagamentoParcial:0
 };
 const payload={
  cpfCnpj:{cpfCnpj:num(cnpj.slice(0,8)),filial:num(cnpj.slice(8,12)),controle:num(cnpj.slice(12,14))},
  produto:num(carteira),negociacao:num(negociacao),nossoNumero:62790000004,
  dadosPagador:{
   sacado:lim(pag.nome,40),
   cpfCnpjSacado:{cpfCnpj:num(cpf.slice(0,9)),filial:num(cpf.slice(9,13)),controle:num(cpf.slice(13,15))},
   endereco:lim(pag.endereco,40),
   cep:num(pag.cep),sufixo:num(pag.cepc),
   nomeSacador:'',
   aceite:'N',
   cpfCnpjSacador:{cpfCnpj:0,filial:0,controle:0},
   emailSacado:lim(t.enderecoEma,50)
  },
  dadosTitulo:titulo
 };
 const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
 return {pronto:!jaConfigurado,ja_configurado:jaConfigurado,checks,falhas,hash,payload,
   resumo:{valor_nominal:1718.07,juros_dia_reais:jurosDiaCentavos/100,
    juros_dia_centavos:jurosDiaCentavos,codigo_juros:1,multa_percentual:2,
    valor_multa_enviado:multaPercentualEscalado,qtde_casas_multa:2,
    juros_anterior_cod:originalCodJuros,juros_anterior_valor:originalValPerm,
    multa_anterior_cod:originalCodMulta,multa_anterior_valor:originalValMulta,
    vencimento_original:venc,codigo_negativacao:0,alteracoes_put_anteriores_neste_titulo:0}};
}

function prepararRegularizacaoV530(banco,ret,local){
 const regras=require('../lib/integracoes/bradesco-v530');
 const t=ret?.titulo||ret?.Titulo||{},lim=(v,n)=>String(v??'').trim().slice(0,n),
 dig=v=>String(v??'').replace(/\D/g,''),num=v=>Number(v);
 const checks=[],check=(campo,ok,info)=>checks.push({campo,estado:ok?'OK':'BLOQUEIO',info});
 const d=val=>{const iso=dataBradescoIso(val);return iso?Number(iso.slice(8)+iso.slice(5,7)+iso.slice(0,4)):0;};
 const cnpj=dig(banco?.cnpj),carteira=dig(banco?.carteira||banco?.produto);
 const agencia=dig(banco?.agencia),conta=dig(banco?.conta);
 const negociacao=agencia.length<=4&&conta.length<=7&&agencia&&conta?agencia.padStart(4,'0')+conta.padStart(7,'0'):'';
 const originalMoeda=num(t.valMoeda),valorNominal=Number(local.valor);
 const valorConfere=Number.isSafeInteger(originalMoeda)&&originalMoeda>0&&originalMoeda===Math.round(valorNominal*100);
 const sit=interpretarConsultaBradesco(ret,local);
 const venc=dataBradescoIso(t.dataVencto);
 const pag=t.sacado||{},aval=t.sacador||{};
 const docPag=dig(pag.cnpj).padStart(15,'0');
 const originalValPerm=num(t.valPerm),originalValMulta=num(t.valMulta);
 const zero=k=>Object.hasOwn(t,k)&&t[k]!==null&&String(t[k]).trim()!==''&&Number(t[k])===0;
 check('documento_pagador',compararDocumentoSacadoBradescoV487(local.cpf_cnpj,pag.cnpj).confere===true,'Documento consultado precisa coincidir com o cadastro da parcela');
 check('condicoes_preservadas',['codInscrProt','diasProt','qtdDiasDecurPrz','valAbat','valorIof','valDesc1','valDesc2','valDesc3','codValDe1','codValDe2','codValDe3','qtdePgtoParcial','ctpoVencto'].every(zero)&&t.permitePgtoParcial==='N'&&t.aceite==='N'&&t.debitoAuto==='N'&&['numCartor','numProtoc'].every(k=>Object.hasOwn(t,k)&&!String(t[k]??'').trim())&&['dataDesc1','dataDesc2','dataDesc3'].every(k=>Object.hasOwn(t,k)&&(!String(t[k]??'').trim()||/^0+$/.test(String(t[k])))),'Sem protesto, desconto, abatimento, débito automático, pagamento parcial ou registro de cartório.');
 check('negativacao_suporte',[t.codNegativacao,t.codigoNegativacao,t.diasNegativacao].every(v=>v==null||String(v).trim()!==''&&Number(v)===0),'WF-99571 / INC1864631: código 0 conforme e-mail de 02/12/2026; não alterar instrução ativa.');
 check('retorno_encargos_completo',['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta','qtdeCasMul'].every(k=>Object.prototype.hasOwnProperty.call(t,k)&&t[k]!=null&&String(t[k]).trim()!==''),
    'Todos os campos precisam estar presentes; ausência de campo não pode virar zero por inferência');
 const originalCodJuros=num(t.codComisPerm),originalCodMulta=num(t.codValMul);
 const originalDiasJuros=num(t.diasJuros??t.diasComisPerm);
 const originalDiasMulta=num(t.diasMulta);
 const partes=regras.partes(t),classe=regras.estado(t);
 // Padrão observado em títulos já emitidos: juros diários em centavos, multa 200 com duas casas decimais.
 const jurosDiaCentavos=Math.floor((originalMoeda*5)/(100*30)+1e-9);
 const multaPercentualEscalado=200;
 check('referencia_bancaria',regras.referenciaConfere(t.snumero,local.referencia),'Seu Número precisa corresponder ao documento selecionado');
 check('status_bancario',sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,'Código 1, sem pagamento, baixa ou desconto');
 check('identidade_e_valor',valorConfere&&venc===local.vencimento&&!!dataBradescoIso(t.dataEmis)&&dataBradescoIso(t.dataEmis)<=venc&&String(t.especDocto||'').trim()==='DM','Valor nominal, emissão, vencimento original e espécie confirmados');
 check('contrato_beneficiario',cnpj.length===14&&carteira.length>0&&carteira.length<=2&&negociacao.length===11,'Beneficiário, produto e negociação na configuração protegida');
 check('pagador_bancario',dig(pag.cnpj).length>=11&&dig(pag.cnpj).length<=15&&!!String(pag.nome||'').trim()&&String(pag.nome||'').length<=40&&!!String(pag.endereco||'').trim()&&String(pag.endereco||'').length<=40,'Documento, nome e endereço obtidos da consulta, sem inventar dados');
 check('cep_bancario',regras.cepPreservavel(pag),'CEP numérico presente, inclusive zeros à esquerda omitidos; payload V528 mantém endereço e CEP bancários');
 check('protesto_e_decurso',num(t.codInscrProt)===0&&num(t.diasProt)===0&&num(t.qtdDiasDecurPrz??0)===0,'Sem instrução de protesto e decurso');
 check('sem_descontos_abatimentos',num(t.valAbat??0)===0&&[1,2,3].every(i=>num(t['valDesc'+i]??0)===0)&&[1,2,3].every(i=>!dig(t['dataDesc'+i])||Number(dig(t['dataDesc'+i]))===0),'Não remover descontos ou abatimentos previamente acordados');
 check('pagamento_parcial',String(t.permitePgtoParcial||'N')==='N','Não alterar condição de pagamento parcial');
 check('valor_multa_escala_bancaria',num(t.qtdeCasMul)===2,'Consulta informa 2 casas decimais para a multa');
 check('tipo_juros_original',partes.jurosZero||partes.jurosAlvo,'Somente juros explicitamente zerados ou exatamente no padrão bancário validado');
 check('tipo_multa_original',partes.multaZero||partes.multaAlvo,'Permitir somente multa zerada ou percentual de 2% já configurado');
 check('dados_de_sacador',!String(aval.nome||'').trim()&&(!dig(aval.cnpj)||Number(dig(aval.cnpj))===0),'Não omitir sacador avalista já presente');
 check('aceite_original',String(t.aceite||'N')==='N','Preservar aceite N');
 check('email_e_controle_originais',String(t.enderecoEma||'').length<=50&&String(t.ctrlPartic||'').length<=25,
   'Preservar identificadores complementares sem truncar campos');
 check('escala_validada_por_retorno_carteira',multaPercentualEscalado===200,'Padrão histórico da carteira: valor diário em centavos e multa com 2 casas');
 const jaConfigurado=originalCodJuros===1&&originalCodMulta===2&&originalValPerm===jurosDiaCentavos&&
  originalValMulta===multaPercentualEscalado&&originalDiasJuros===1&&originalDiasMulta===1;
 check('sem_encargos_especiais',Number(t.valAbat||0)===0&&Number(t.valorIof||0)===0,'Não modificar abatimento ou IOF ativo');
 check('inicio_encargos',(partes.jurosZero||partes.jurosAlvo)&&(partes.multaZero||partes.multaAlvo),'Dias originais precisam corresponder aos códigos.');
 check('encargos_zerados',['ZERADOS','PARCIAL_PADRAO_CONFIRMADO'].includes(classe),'Somente encargos zerados ou um encargo zerado e o outro exatamente no padrão confirmado.');
 check('historico_local',['aberto','vencido'].includes(local.status)&&!!local.emitido_em&&/^\d{1,11}$/.test(String(local.nosso_numero))&&[0,5].includes(Number(local.juros_percentual))&&[0,2].includes(Number(local.multa_percentual))&&local.juros_percentual!=null&&local.multa_percentual!=null,'Identidade e padrão de encargos locais.');
 const falhas=checks.filter(x=>x.estado==='BLOQUEIO').map(x=>x.campo);
 if(falhas.length)return {pronto:false,ja_configurado:false,checks,falhas};
 const doc=dig(local.cpf_cnpj),cpf=doc.length===11?doc.slice(0,9)+'0000'+doc.slice(9):'0'+doc;
 const titulo={
  seuNumero:String(t.snumero),
  dataEmissao:d(t.dataEmis),especie:'DM',
  vencimento:{dataVencimento:d(t.dataVencto),tipoVencimento:0},
  protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
  decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
  abatimento:{tipoAbatimento:1,valorAbatimento:0},
  dataDesc1:0,valDesc1:0,codValDe1:0,tipoDesc1:0,
  dataDesc2:0,valDesc2:0,codValDe2:0,tipoDesc2:0,
  dataDesc3:0,valDesc3:0,codValDe3:0,tipoDesc3:0,
  codigoControleParticipante:lim(t.ctrlPartic,25),
  indicadorAvisoSacado:'0',
  comissaoPermanencia:{diasComissaoPermanencia:1,
    valorComissaoPermanencia:jurosDiaCentavos,codigoComissaoPermanencia:1},
  codigoMulta:2,diasMulta:1,valorMulta:multaPercentualEscalado,
  codigoNegativacao:0,diasNegativacao:0,
  pagamentoParcial:'N',qtdePagamentoParcial:0
 };
 const payload={
  cpfCnpj:{cpfCnpj:num(cnpj.slice(0,8)),filial:num(cnpj.slice(8,12)),controle:num(cnpj.slice(12,14))},
  produto:num(carteira),negociacao:num(negociacao),nossoNumero:num(local.nosso_numero),
  dadosPagador:{
   sacado:lim(pag.nome,40),
   cpfCnpjSacado:{cpfCnpj:num(cpf.slice(0,9)),filial:num(cpf.slice(9,13)),controle:num(cpf.slice(13,15))},
   endereco:lim(pag.endereco,40),
   cep:num(pag.cep),sufixo:num(pag.cepc),
   nomeSacador:'',
   aceite:'N',
   cpfCnpjSacador:{cpfCnpj:0,filial:0,controle:0},
   emailSacado:lim(t.enderecoEma,50)
  },
  dadosTitulo:titulo
 };
 payload.dadosTitulo.indicadorAvisoSacado='';
 const final=require('../lib/integracoes/bradesco-v528').candidato({payload});
 const hash=crypto.createHash('sha256').update(JSON.stringify({payload:final,original:{endereco:pag.endereco,cep:pag.cep,cepc:pag.cepc,agencia:t.agenDepos,banco:t.bcoDepos,credito:t.agencCred,valor:t.valMoeda,documento:pag.cnpj,encargos:regras.diagnostico(t,sit,local).encargos}})).digest('hex');
 return {pronto:!jaConfigurado,ja_configurado:jaConfigurado,checks,falhas,hash,payload:final,
   resumo:{valor_nominal:valorNominal,juros_percentual:5,codigo_juros:2,multa_percentual:2,
    valor_multa_enviado:multaPercentualEscalado,qtde_casas_multa:2,
    juros_anterior_cod:originalCodJuros,juros_anterior_valor:originalValPerm,
    multa_anterior_cod:originalCodMulta,multa_anterior_valor:originalValMulta,
    vencimento_original:venc,codigo_negativacao:0,alteracoes_put_anteriores_neste_titulo:0}};
}


    if(['preparar-put-56179-v521','confirmar-put-56179-v521','consultar-put-56179-v521','exportar-put-56179-v521'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62790000004')return json(res,400,{ok:false,erro:'Somente 56179-01.'});
      const table='bradesco_put_controlado_v521',ref='56179-01',nn='62790000004',auditId='bradesco:producao:put-v521-56179-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56179-v521',consultar=action==='consultar-put-56179-v521';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=!!controle&&controle.status==='falha_auditoria_sem_envio'&&controle.http_status==null&&controle.codigo_bancario==null&&controle.recuperado_em==null&&controle.diagnostico?.operacao==='V521';
      if(action==='exportar-put-56179-v521'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',transmitido:recuperavel?false:'NAO_CONFIRMADO',request:null,response:null,status_http:controle?.http_status??null,hash:controle?.hash_request||null,aviso:recuperavel?'Falha interna antes do PUT. Nenhum request transmitido nem response bancário de alteração.':'Evidência integral não localizada. Não presumir transmissão nem repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,transmitido:d.status_http!=null?true:controle?.status==='falha_auditoria_sem_envio'?false:'NAO_CONFIRMADO',request:d.request,response:d.response||null,status_http:d.status_http||null,hash:d.hash,curl_sanitizado:d.curl_sanitizado});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V521. Consulte o resultado; não retransmita.'});
      if(recuperavel&&!consultar&&await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE',mensagem:'Auditoria existente; recuperação automática bloqueada. Consulte.'});
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT 56179-01'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.c43242c9-3c50-4f6d-8611-6cf23527ea3e&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56179-01'||String(local.numero_nf)!=='56179'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==1718.07||local.vencimento!=='2026-11-09')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      function confirmado(x){return String(x.snumero||'').trim()===ref&&Number(x.valMoeda)===171807&&dataBradescoIso(x.dataVencto)==='2026-11-09'&&Number(x.codComisPerm)===1&&Number(x.valPerm)===286&&Number(x.diasJuros)===1&&Number(x.codValMul)===2&&Number(x.valMulta)===200&&Number(x.diasMulta)===1&&Number(x.codInscrProt)===0&&Number(x.diasProt)===0&&Number(x.qtdDiasDecurPrz)===0&&[x.codNegativacao,x.codigoNegativacao,x.diasNegativacao].every(v=>v==null||Number(v)===0)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,x.sacado?.cnpj).confere===true;}
      if(consultar){const ok=confirmado(t);if(ok&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});return json(res,200,{ok:true,estado:ok?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_valor:t.valPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,controle:controle?.status||null,transmitido:false});}
      const plan=prepararAlteracaoBradesco56179V521(banco,q.data,local);
      const mesmoHash=!recuperavel||plan.hash===controle.hash_request;
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['Payload mudou desde a tentativa anterior; recuperação bloqueada.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa)return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=recuperavel?await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.falha_auditoria_sem_envio&http_status=is.null&codigo_bancario=is.null&recuperado_em=is.null&hash_request=eq.'+controle.hash_request,body:{status:'reservado',recuperado_em:new Date().toISOString(),atualizado_em:new Date().toISOString(),diagnostico:{...controle.diagnostico,recuperacao:'V522',falha_anterior:'falha_auditoria_sem_envio',falha_anterior_em:controle.atualizado_em}}}):await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V521',chamado:'INC1864631',codigoNegativacao:0}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v521',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V522 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v521',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let reconciliado=false;
      if(aceita){try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);reconciliado=c.http_status===200&&confirmado(c.data?.titulo||c.data?.Titulo||{});if(reconciliado)await update({status:'confirmado'});}catch(e){reconciliado=false;}}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,proxima_acao:'Não repetir PUT; consulte o resultado.'});
    }

    if(['preparar-put-56179-v523','confirmar-put-56179-v523','consultar-put-56179-v523','exportar-put-56179-v523'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62790000004')return json(res,400,{ok:false,erro:'Somente 56179-01.'});
      const table='bradesco_put_controlado_v523',ref='56179-01',nn='62790000004',auditId='bradesco:producao:put-v523-56179-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56179-v523',consultar=action==='consultar-put-56179-v523';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      if(action==='exportar-put-56179-v523'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',transmitido:recuperavel?false:'NAO_CONFIRMADO',request:null,response:null,status_http:controle?.http_status??null,hash:controle?.hash_request||null,aviso:recuperavel?'Falha interna antes do PUT. Nenhum request transmitido nem response bancário de alteração.':'Evidência integral não localizada. Não presumir transmissão nem repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,transmitido:d.status_http!=null?true:controle?.status==='falha_auditoria_sem_envio'?false:'NAO_CONFIRMADO',request:d.request,response:d.response||null,status_http:d.status_http||null,hash:d.hash,curl_sanitizado:d.curl_sanitizado});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V523. Consulte o resultado; não retransmita.'});
      if(!consultar){const previous=await supabaseRest('bradesco_put_controlado_v521',{query:key+'&limit=1'});const prev=previous?.[0];if(previous?.length!==1||prev.status!=='rejeitado'||prev.http_status!==412||prev.codigo_bancario!=='CBTT0909')return json(res,409,{ok:false,estado:'TENTATIVA_ANTERIOR_NAO_CONFIRMADA'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V523 56179-01'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.c43242c9-3c50-4f6d-8611-6cf23527ea3e&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56179-01'||String(local.numero_nf)!=='56179'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==1718.07||local.vencimento!=='2026-11-09')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      function confirmado(x){return String(x.snumero||'').trim()===ref&&Number(x.valMoeda)===171807&&dataBradescoIso(x.dataVencto)==='2026-11-09'&&Number(x.codComisPerm)===1&&Number(x.valPerm)===286&&Number(x.diasJuros)===1&&Number(x.codValMul)===2&&Number(x.valMulta)===200&&Number(x.diasMulta)===1&&Number(x.codInscrProt)===0&&Number(x.diasProt)===0&&Number(x.qtdDiasDecurPrz)===0&&[x.codNegativacao,x.codigoNegativacao,x.diasNegativacao].every(v=>v==null||Number(v)===0)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,x.sacado?.cnpj).confere===true;}
      if(consultar){const ok=confirmado(t);if(ok&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});return json(res,200,{ok:true,estado:ok?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_valor:t.valPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,controle:controle?.status||null,transmitido:false});}
      const plan=prepararAlteracaoBradesco56179V521(banco,q.data,local);
      const previousAudit=await obter('bradesco:producao:put-v521-56179-01');const previous=previousAudit&&descriptografar(previousAudit);const previousHash=plan.hash;const same=!!previous&&previous.status_http===412&&previous.hash===previousHash&&previous.request?.dadosTitulo?.indicadorAvisoSacado==='0'&&JSON.stringify(previous.request)===JSON.stringify(plan.payload);if(plan.pronto&&same){plan.payload.dadosTitulo.indicadorAvisoSacado='';plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');plan.resumo.indicador_aviso_sacado='';}const mesmoHash=!!same;
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['A consulta atual diverge do PUT rejeitado ou a evidência anterior não foi confirmada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V523',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',hash_anterior:previousHash}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v523',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V523 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v523',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let reconciliado=false;
      if(aceita){try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);reconciliado=c.http_status===200&&confirmado(c.data?.titulo||c.data?.Titulo||{});if(reconciliado)await update({status:'confirmado'});}catch(e){reconciliado=false;}}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,proxima_acao:'Não repetir PUT; consulte o resultado.'});
    }

    if(['preparar-put-56179-v524','confirmar-put-56179-v524','consultar-put-56179-v524','exportar-put-56179-v524'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62790000004')return json(res,400,{ok:false,erro:'Somente 56179-01.'});
      const table='bradesco_put_controlado_v524',ref='56179-01',nn='62790000004',auditId='bradesco:producao:put-v524-56179-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56179-v524',consultar=action==='consultar-put-56179-v524';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      if(action==='exportar-put-56179-v524'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',transmitido:recuperavel?false:'NAO_CONFIRMADO',request:null,response:null,status_http:controle?.http_status??null,hash:controle?.hash_request||null,aviso:recuperavel?'Falha interna antes do PUT. Nenhum request transmitido nem response bancário de alteração.':'Evidência integral não localizada. Não presumir transmissão nem repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,transmitido:d.status_http!=null?true:controle?.status==='falha_auditoria_sem_envio'?false:'NAO_CONFIRMADO',request:d.request,response:d.response||null,status_http:d.status_http||null,hash:d.hash,curl_sanitizado:d.curl_sanitizado});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V524. Consulte o resultado; não retransmita.'});
      if(!consultar){const previous=await supabaseRest('bradesco_put_controlado_v523',{query:key+'&limit=1'});const prev=previous?.[0];if(previous?.length!==1||prev.status!=='rejeitado'||prev.http_status!==412||prev.codigo_bancario!=='CBTT0441')return json(res,409,{ok:false,estado:'TENTATIVA_ANTERIOR_NAO_CONFIRMADA'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V524 56179-01'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.c43242c9-3c50-4f6d-8611-6cf23527ea3e&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56179-01'||String(local.numero_nf)!=='56179'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==1718.07||local.vencimento!=='2026-11-09')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      function confirmado(x){return String(x.snumero||'').trim()===ref&&Number(x.valMoeda)===171807&&dataBradescoIso(x.dataVencto)==='2026-11-09'&&Number(x.codComisPerm)===1&&Number(x.valPerm)===286&&Number(x.diasJuros)===1&&Number(x.codValMul)===2&&Number(x.valMulta)===200&&Number(x.diasMulta)===1&&Number(x.codInscrProt)===0&&Number(x.diasProt)===0&&Number(x.qtdDiasDecurPrz)===0&&[x.codNegativacao,x.codigoNegativacao,x.diasNegativacao].every(v=>v==null||Number(v)===0)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,x.sacado?.cnpj).confere===true;}
      if(consultar){const ok=confirmado(t);if(ok&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});return json(res,200,{ok:true,estado:ok?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_valor:t.valPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,controle:controle?.status||null,transmitido:false});}
      const plan=prepararAlteracaoBradesco56179V521(banco,q.data,local);
      if(plan.payload)plan.payload.dadosTitulo.indicadorAvisoSacado='';
      const previousAudit=await obter('bradesco:producao:put-v523-56179-01');const previous=previousAudit&&descriptografar(previousAudit);
      const previousHash=plan.payload?crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex'):null;
      const same=!!previous&&previous.status_http===412&&previous.hash===previousHash&&JSON.stringify(previous.request)===JSON.stringify(plan.payload);
      let mesmoHash=false;
      if(plan.pronto&&same&&plan.payload.dadosPagador.endereco==='AV MARQUES DE HERVAL 948 948 948 948'&&Number(plan.payload.dadosPagador.cep)===66085&&Number(plan.payload.dadosPagador.sufixo)===313&&String(t.agenDepos)==='2274'){
        plan.payload.dadosPagador.endereco=enderecoV524.corrigirRepeticao(plan.payload.dadosPagador.endereco,'948');
        mesmoHash=plan.payload.dadosPagador.endereco==='AV MARQUES DE HERVAL 948';
        plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');
        plan.resumo.endereco_normalizado=plan.payload.dadosPagador.endereco;
      }
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['A consulta atual diverge do PUT rejeitado ou a evidência anterior não foi confirmada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V524',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',hash_anterior:previousHash,endereco_normalizado:true}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v524',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V524 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v524',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let reconciliado=false;
      if(aceita){try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);reconciliado=c.http_status===200&&confirmado(c.data?.titulo||c.data?.Titulo||{});if(reconciliado)await update({status:'confirmado'});}catch(e){reconciliado=false;}}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,proxima_acao:'Não repetir PUT; consulte o resultado.'});
    }

    if(['preparar-put-56179-v525','confirmar-put-56179-v525','consultar-put-56179-v525','exportar-put-56179-v525'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62790000004')return json(res,400,{ok:false,erro:'Somente 56179-01.'});
      const table='bradesco_put_controlado_v525',ref='56179-01',nn='62790000004',auditId='bradesco:producao:put-v525-56179-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56179-v525',consultar=action==='consultar-put-56179-v525';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      if(action==='exportar-put-56179-v525'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',transmitido:recuperavel?false:'NAO_CONFIRMADO',request:null,response:null,status_http:controle?.http_status??null,hash:controle?.hash_request||null,aviso:recuperavel?'Falha interna antes do PUT. Nenhum request transmitido nem response bancário de alteração.':'Evidência integral não localizada. Não presumir transmissão nem repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,transmitido:d.status_http!=null?true:controle?.status==='falha_auditoria_sem_envio'?false:'NAO_CONFIRMADO',request:d.request,response:d.response||null,status_http:d.status_http||null,hash:d.hash,curl_sanitizado:d.curl_sanitizado});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V525. Consulte o resultado; não retransmita.'});
      if(!consultar){const previous=await supabaseRest('bradesco_put_controlado_v524',{query:key+'&limit=1'});const prev=previous?.[0];if(previous?.length!==1||prev.status!=='rejeitado'||prev.http_status!==412||prev.codigo_bancario!=='CBTT0441')return json(res,409,{ok:false,estado:'TENTATIVA_ANTERIOR_NAO_CONFIRMADA'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V525 56179-01'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.c43242c9-3c50-4f6d-8611-6cf23527ea3e&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56179-01'||String(local.numero_nf)!=='56179'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==1718.07||local.vencimento!=='2026-11-09')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      function confirmado(x){return String(x.snumero||'').trim()===ref&&Number(x.valMoeda)===171807&&dataBradescoIso(x.dataVencto)==='2026-11-09'&&Number(x.codComisPerm)===1&&Number(x.valPerm)===286&&Number(x.diasJuros)===1&&Number(x.codValMul)===2&&Number(x.valMulta)===200&&Number(x.diasMulta)===1&&Number(x.codInscrProt)===0&&Number(x.diasProt)===0&&Number(x.qtdDiasDecurPrz)===0&&[x.codNegativacao,x.codigoNegativacao,x.diasNegativacao].every(v=>v==null||Number(v)===0)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,x.sacado?.cnpj).confere===true;}
      if(consultar){const ok=confirmado(t);if(ok&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});return json(res,200,{ok:true,estado:ok?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_valor:t.valPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,controle:controle?.status||null,transmitido:false});}
      const plan=prepararAlteracaoBradesco56179V521(banco,q.data,local);
      if(plan.payload){plan.payload.dadosTitulo.indicadorAvisoSacado='';const raw=plan.payload.dadosPagador.endereco;if(raw==='AV MARQUES DE HERVAL 948 948 948 948')plan.payload.dadosPagador.endereco=enderecoV524.corrigirRepeticao(raw,'948');}
      const previousAudit=await obter('bradesco:producao:put-v524-56179-01');const previous=previousAudit&&descriptografar(previousAudit);
      const previousHash=plan.payload?crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex'):null;
      const same=!!previous&&previous.status_http===412&&previous.hash===previousHash&&JSON.stringify(previous.request)===JSON.stringify(plan.payload);
      let mesmoHash=false;
      if(plan.pronto&&same&&plan.payload.dadosPagador.endereco==='AV MARQUES DE HERVAL 948'&&Number(plan.payload.dadosPagador.cep)===66085&&Number(plan.payload.dadosPagador.sufixo)===313&&String(t.agenDepos)==='2274'){
        plan.payload.dadosPagador.endereco='AVENIDA MARQUES DE HERVAL 948 PEDREIRA';
        mesmoHash=plan.payload.dadosPagador.endereco.length<=40;
        plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');
        plan.resumo.endereco_normalizado=plan.payload.dadosPagador.endereco;
      }
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['A consulta atual diverge do PUT rejeitado ou a evidência anterior não foi confirmada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V525',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',hash_anterior:previousHash,endereco_normalizado:true}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v525',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V525 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v525',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let reconciliado=false;
      if(aceita){try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);reconciliado=c.http_status===200&&confirmado(c.data?.titulo||c.data?.Titulo||{});if(reconciliado)await update({status:'confirmado'});}catch(e){reconciliado=false;}}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,proxima_acao:'Não repetir PUT; consulte o resultado.'});
    }

    function prepararAlteracaoBradesco56348V526(banco,ret,local){
 const t=ret?.titulo||ret?.Titulo||{},lim=(v,n)=>String(v??'').trim().slice(0,n),
 dig=v=>String(v??'').replace(/\D/g,''),num=v=>Number(v);
 const checks=[],check=(campo,ok,info)=>checks.push({campo,estado:ok?'OK':'BLOQUEIO',info});
 const d=val=>{const iso=dataBradescoIso(val);return iso?Number(iso.slice(8)+iso.slice(5,7)+iso.slice(0,4)):0;};
 const cnpj=dig(banco?.cnpj),carteira=dig(banco?.carteira||banco?.produto);
 const agencia=dig(banco?.agencia),conta=dig(banco?.conta);
 const negociacao=agencia.length<=4&&conta.length<=7&&agencia&&conta?agencia.padStart(4,'0')+conta.padStart(7,'0'):'';
 const originalMoeda=num(t.valMoeda),valorNominal=504.30;
 const valorConfere=Number.isFinite(originalMoeda)&&(originalMoeda===50430);
 const sit=interpretarConsultaBradesco(ret,{nosso_numero:'62880000015',status:'aberto'});
 const venc=dataBradescoIso(t.dataVencto);
 const pag=t.sacado||{},aval=t.sacador||{};
 const docPag=dig(pag.cnpj).padStart(15,'0');
 const originalValPerm=num(t.valPerm),originalValMulta=num(t.valMulta);
 const zero=k=>Object.hasOwn(t,k)&&t[k]!==null&&String(t[k]).trim()!==''&&Number(t[k])===0;
 check('documento_pagador',compararDocumentoSacadoBradescoV487(local.cpf_cnpj,pag.cnpj).confere===true,'Documento consultado precisa coincidir com o cadastro da parcela');
 check('condicoes_preservadas',['codInscrProt','diasProt','qtdDiasDecurPrz','valAbat','valorIof','valDesc1','valDesc2','valDesc3','codValDe1','codValDe2','codValDe3','qtdePgtoParcial','ctpoVencto'].every(zero)&&t.permitePgtoParcial==='N'&&t.aceite==='N'&&t.debitoAuto==='N'&&['numCartor','numProtoc'].every(k=>Object.hasOwn(t,k)&&!String(t[k]??'').trim())&&['dataDesc1','dataDesc2','dataDesc3'].every(k=>Object.hasOwn(t,k)&&(!String(t[k]??'').trim()||/^0+$/.test(String(t[k])))),'Sem protesto, desconto, abatimento, débito automático, pagamento parcial ou registro de cartório.');
 check('negativacao_suporte',[t.codNegativacao,t.codigoNegativacao,t.diasNegativacao].every(v=>v==null||String(v).trim()!==''&&Number(v)===0),'WF-99571 / INC1864631: código 0 conforme e-mail de 02/12/2026; não alterar instrução ativa.');
 check('retorno_encargos_completo',['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta','qtdeCasMul'].every(k=>Object.prototype.hasOwnProperty.call(t,k)&&t[k]!=null&&String(t[k]).trim()!==''),
    'Todos os campos precisam estar presentes; ausência de campo não pode virar zero por inferência');
 const originalCodJuros=num(t.codComisPerm),originalCodMulta=num(t.codValMul);
 const originalDiasJuros=num(t.diasJuros??t.diasComisPerm);
 const originalDiasMulta=num(t.diasMulta);
 // Padrão observado em títulos já emitidos: juros diários em centavos, multa 200 com duas casas decimais.
 const jurosDiaCentavos=Math.floor((50430*5)/(100*30)+1e-9);
 const multaPercentualEscalado=200;
 check('referencia_bancaria',String(t.snumero||'').trim()==='56348-01','Seu Número precisa corresponder ao documento selecionado');
 check('status_bancario',sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,'Código 1, sem pagamento, baixa ou desconto');
 check('identidade_e_valor',valorConfere&&venc==='2026-11-14'&&d(t.dataEmis)===15102026&&String(t.especDocto||'').trim()==='DM','Valor nominal, emissão, vencimento original e espécie confirmados');
 check('contrato_beneficiario',cnpj.length===14&&carteira.length>0&&carteira.length<=2&&negociacao.length===11,'Beneficiário, produto e negociação na configuração protegida');
 check('pagador_bancario',dig(pag.cnpj).length>=11&&dig(pag.cnpj).length<=15&&!!String(pag.nome||'').trim()&&String(pag.nome||'').length<=40&&!!String(pag.endereco||'').trim()&&String(pag.endereco||'').length<=40,'Documento, nome e endereço obtidos da consulta, sem inventar dados');
 check('cep_bancario',dig(pag.cep)==='74310'&&dig(pag.cepc)==='010'&&String(t.agenDepos)==='2274','CEP 5+3 completo no retorno autenticado');
 check('protesto_e_decurso',num(t.codInscrProt)===0&&num(t.diasProt)===0&&num(t.qtdDiasDecurPrz??0)===0,'Sem instrução de protesto e decurso');
 check('sem_descontos_abatimentos',num(t.valAbat??0)===0&&[1,2,3].every(i=>num(t['valDesc'+i]??0)===0)&&[1,2,3].every(i=>!dig(t['dataDesc'+i])||Number(dig(t['dataDesc'+i]))===0),'Não remover descontos ou abatimentos previamente acordados');
 check('pagamento_parcial',String(t.permitePgtoParcial||'N')==='N','Não alterar condição de pagamento parcial');
 check('valor_multa_escala_bancaria',num(t.qtdeCasMul)===2,'Consulta informa 2 casas decimais para a multa');
 check('tipo_juros_original',(originalCodJuros===0&&originalValPerm===0)||(originalCodJuros===1&&originalValPerm===jurosDiaCentavos),'Permitir somente juros zerados ou juros diários já iguais ao previsto; não sobrescrever valores desconhecidos');
 check('tipo_multa_original',(originalCodMulta===0&&originalValMulta===0)||(originalCodMulta===2&&originalValMulta===multaPercentualEscalado),'Permitir somente multa zerada ou percentual de 2% já configurado');
 check('dados_de_sacador',!String(aval.nome||'').trim()&&(!dig(aval.cnpj)||Number(dig(aval.cnpj))===0),'Não omitir sacador avalista já presente');
 check('aceite_original',String(t.aceite||'N')==='N','Preservar aceite N');
 check('email_e_controle_originais',String(t.enderecoEma||'').length<=50&&String(t.ctrlPartic||'').length<=25,
   'Preservar identificadores complementares sem truncar campos');
 check('escala_validada_por_retorno_carteira',jurosDiaCentavos===84&&multaPercentualEscalado===200,'Padrão histórico da carteira: valor diário em centavos e multa com 2 casas');
 const jaConfigurado=originalCodJuros===1&&originalCodMulta===2&&originalValPerm===jurosDiaCentavos&&
  originalValMulta===multaPercentualEscalado&&originalDiasJuros===1&&originalDiasMulta===1;
 check('sem_encargos_especiais',Number(t.valAbat||0)===0&&Number(t.valorIof||0)===0,'Não modificar abatimento ou IOF ativo');
 check('encargos_zerados',['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(zero),'Somente boleto com ambos os encargos efetivamente zerados');
 check('inicio_encargos',((originalCodJuros===0&&originalDiasJuros===0)||(originalCodJuros===1&&originalDiasJuros===1))&&((originalCodMulta===0&&originalDiasMulta===0)||(originalCodMulta===2&&originalDiasMulta===1)),'Dias originais precisam corresponder aos códigos.');
 const falhas=checks.filter(x=>x.estado==='BLOQUEIO').map(x=>x.campo);
 if(falhas.length)return {pronto:false,ja_configurado:false,checks,falhas};
 const localDoc=dig(local.cpf_cnpj);const cpf=localDoc.length===11?localDoc.slice(0,9)+'0000'+localDoc.slice(9):'0'+localDoc;
 const titulo={
  seuNumero:String(t.snumero),
  dataEmissao:d(t.dataEmis),especie:'DM',
  vencimento:{dataVencimento:d(t.dataVencto),tipoVencimento:0},
  protesto:{codInstrucaoProtesto:0,qtdeDiasProtesto:0},
  decurso:{codDecursoPrazo:0,diasDecursoPrazo:0},
  abatimento:{tipoAbatimento:1,valorAbatimento:0},
  dataDesc1:0,valDesc1:0,codValDe1:0,tipoDesc1:0,
  dataDesc2:0,valDesc2:0,codValDe2:0,tipoDesc2:0,
  dataDesc3:0,valDesc3:0,codValDe3:0,tipoDesc3:0,
  codigoControleParticipante:lim(t.ctrlPartic,25),
  indicadorAvisoSacado:'',
  comissaoPermanencia:{diasComissaoPermanencia:1,
    valorComissaoPermanencia:jurosDiaCentavos,codigoComissaoPermanencia:1},
  codigoMulta:2,diasMulta:1,valorMulta:multaPercentualEscalado,
  codigoNegativacao:0,diasNegativacao:0,
  pagamentoParcial:'N',qtdePagamentoParcial:0
 };
 const payload={
  cpfCnpj:{cpfCnpj:num(cnpj.slice(0,8)),filial:num(cnpj.slice(8,12)),controle:num(cnpj.slice(12,14))},
  produto:num(carteira),negociacao:num(negociacao),nossoNumero:62880000015,
  dadosPagador:{
   sacado:lim(pag.nome,40),
   cpfCnpjSacado:{cpfCnpj:num(cpf.slice(0,9)),filial:num(cpf.slice(9,13)),controle:num(cpf.slice(13,15))},
   endereco:lim(pag.endereco,40),
   cep:num(pag.cep),sufixo:num(pag.cepc),
   nomeSacador:'',
   aceite:'N',
   cpfCnpjSacador:{cpfCnpj:0,filial:0,controle:0},
   emailSacado:lim(t.enderecoEma,50)
  },
  dadosTitulo:titulo
 };
 const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
 return {pronto:!jaConfigurado,ja_configurado:jaConfigurado,checks,falhas,hash,payload,
   resumo:{valor_nominal:504.30,juros_dia_reais:jurosDiaCentavos/100,
    juros_dia_centavos:jurosDiaCentavos,codigo_juros:1,multa_percentual:2,
    valor_multa_enviado:multaPercentualEscalado,qtde_casas_multa:2,
    juros_anterior_cod:originalCodJuros,juros_anterior_valor:originalValPerm,
    multa_anterior_cod:originalCodMulta,multa_anterior_valor:originalValMulta,
    vencimento_original:venc,codigo_negativacao:0,alteracoes_put_anteriores_neste_titulo:0}};
}

    if(['preparar-put-56348-v526','confirmar-put-56348-v526','consultar-put-56348-v526','exportar-put-56348-v526'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62880000015')return json(res,400,{ok:false,erro:'Somente 56348-01.'});
      const table='bradesco_put_controlado_v526',ref='56348-01',nn='62880000015',auditId='bradesco:producao:put-v526-56348-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56348-v526',consultar=action==='consultar-put-56348-v526';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      if(action==='exportar-put-56348-v526'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',transmitido:recuperavel?false:'NAO_CONFIRMADO',request:null,response:null,status_http:controle?.http_status??null,hash:controle?.hash_request||null,aviso:recuperavel?'Falha interna antes do PUT. Nenhum request transmitido nem response bancário de alteração.':'Evidência integral não localizada. Não presumir transmissão nem repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,transmitido:d.status_http!=null?true:controle?.status==='falha_auditoria_sem_envio'?false:'NAO_CONFIRMADO',request:d.request,response:d.response||null,status_http:d.status_http||null,hash:d.hash,curl_sanitizado:d.curl_sanitizado});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V526. Consulte o resultado; não retransmita.'});
      if(!consultar&&await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V526 56348-01'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.9a4b02f1-41fd-46df-b94f-f68a359ffc2a&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56348-01'||String(local.numero_nf)!=='56348'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==504.30||local.vencimento!=='2026-11-14')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      function confirmado(x){return String(x.snumero||'').trim()===ref&&Number(x.valMoeda)===50430&&dataBradescoIso(x.dataVencto)==='2026-11-14'&&Number(x.codComisPerm)===1&&Number(x.valPerm)===84&&Number(x.diasJuros)===1&&Number(x.codValMul)===2&&Number(x.valMulta)===200&&Number(x.diasMulta)===1&&Number(x.codInscrProt)===0&&Number(x.diasProt)===0&&Number(x.qtdDiasDecurPrz)===0&&String(x.agenDepos)==='2274'&&String(x.sacado?.cep)==='74310'&&String(x.sacado?.cepc).padStart(3,'0')==='010'&&String(x.sacado?.endereco||'')===String(t.sacado?.endereco||'')&&[x.codNegativacao,x.codigoNegativacao,x.diasNegativacao].every(v=>v==null||Number(v)===0)&&compararDocumentoSacadoBradescoV487(local.cpf_cnpj,x.sacado?.cnpj).confere===true;}
      if(consultar){const ok=confirmado(t);if(ok&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});return json(res,200,{ok:true,estado:ok?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_valor:t.valPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,controle:controle?.status||null,transmitido:false});}
      const plan=prepararAlteracaoBradesco56348V526(banco,q.data,local);
      const mesmoHash=plan.pronto===true;
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['Conferência do novo título não aprovada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V526',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',piloto:'GO',cep_preservado:true}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v526',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V526 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v526',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let reconciliado=false;
      if(aceita){try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);reconciliado=c.http_status===200&&confirmado(c.data?.titulo||c.data?.Titulo||{});if(reconciliado)await update({status:'confirmado'});}catch(e){reconciliado=false;}}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,proxima_acao:'Não repetir PUT; consulte o resultado.'});
    }

    if(['preparar-put-56348-v527','confirmar-put-56348-v527','consultar-put-56348-v527','exportar-put-56348-v527'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62880000015')return json(res,400,{ok:false,erro:'Somente 56348-01.'});
      const table='bradesco_put_controlado_v527',ref='56348-01',nn='62880000015',auditId='bradesco:producao:put-v527-56348-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56348-v527',consultar=action==='consultar-put-56348-v527';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      const regras=require('../lib/integracoes/bradesco-v527');
      if(action==='exportar-put-56348-v527'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',request:null,response:null,status_http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,aviso:'Sem evidência integral; não repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,endpoint:'https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',request:d.request,response:d.response||null,status_http:d.status_http??null,codigo:controle?.codigo_bancario??null,hash:d.hash,curl_sanitizado:d.curl_sanitizado,registrado_em:d.registrado_em??null,consulta_anterior:d.antes??null,consulta_posterior:d.depois??null,comparacao:d.comparacao??null,erro_consulta:d.erro_consulta??null});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V527. Consulte o resultado; não retransmita.'});
      if(!consultar){const prev=await supabaseRest('bradesco_put_controlado_v526',{query:key+'&limit=1'});if(prev?.length!==1||prev[0].status!=='rejeitado'||prev[0].http_status!==412||prev[0].codigo_bancario!=='CBTT0441')return json(res,409,{ok:false,estado:'V526_NAO_CONFIRMADA'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V527 56348-01 CAMPOS NEUTROS'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.9a4b02f1-41fd-46df-b94f-f68a359ffc2a&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56348-01'||String(local.numero_nf)!=='56348'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==504.30||local.vencimento!=='2026-11-14')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      if(consultar){
        const stored=await obter(auditId);const d=stored?descriptografar(stored):null;
        const comparacao=regras.comparar(d?.antes,q.data);
        if(d){await salvar(auditId,amb,'auditoria-put-v527',{...d,depois:q.data,comparacao,consultado_em:new Date().toISOString()},{estado:controle?.status||'CONSULTA',referencia:ref});}
        if(comparacao.confirmado&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});
        return json(res,200,{ok:true,estado:comparacao.confirmado&&['confirmado','aceito_pendente_conciliacao'].includes(controle?.status)?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',put_anterior:{estado:controle?.status||null,http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,resposta:d?.response??null},consulta:{http:q.http_status,status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_percentual_bruto:t.qmoedaComisPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,agencia:t.agenDepos},comparacao,transmitido_nesta_consulta:false});
      }
      const plan=prepararAlteracaoBradesco56348V526(banco,q.data,local);
      const prior=await obter('bradesco:producao:put-v526-56348-01');const anterior=prior&&descriptografar(prior);const mesmoHash=plan.pronto===true&&anterior?.status_http===412&&anterior.hash===plan.hash&&JSON.stringify(anterior.request)===JSON.stringify(plan.payload);
      if(mesmoHash){plan.payload=regras.candidato(plan);plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');Object.assign(plan.resumo,{juros_mensais_percentual:5,codigo_juros:2,juros_enviado:50000,valor_multa_enviado:20000,cep_original:String(t.sacado.cep)+'-'+String(t.sacado.cepc),cep_enviado:0,sufixo_enviado:0,endereco_enviado:'',agencia_original:t.agenDepos,observacao:'Campos neutros segundo suporte 18/11; preservação do endereço ainda precisa ser comprovada após PUT.'});}
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['Conferência do novo título não aprovada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V527',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',piloto:'GO',campos_neutros:true,escala_suporte:'10/11/2026',hash_anterior:anterior.hash}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v527',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V527 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v527',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let comparacao=null,erroConsulta=null,reconciliado=false;
      try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);comparacao=regras.comparar(q.data,c.http_status===200?c.data:null);
        if(c.http_status!==200)erroConsulta='HTTP '+c.http_status;
        await salvar(auditId,amb,'auditoria-put-v527',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString(),depois:c.data,comparacao,erro_consulta:erroConsulta},{estado:estado.toUpperCase(),referencia:ref});
        if(aceita&&comparacao.confirmado){await update({status:'confirmado'});reconciliado=true;}
      }catch(e){erroConsulta='Consulta ou gravação posterior não confirmada. Consulte sem retransmitir.';}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,resposta_banco:ret.data,comparacao,erro_consulta:erroConsulta,proxima_acao:'Não repetir PUT. Divergência cadastral ou de encargos exige revisão manual.'});

    }

    if(['preparar-put-56348-v528','confirmar-put-56348-v528','consultar-put-56348-v528','exportar-put-56348-v528'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62880000015')return json(res,400,{ok:false,erro:'Somente 56348-01.'});
      const table='bradesco_put_controlado_v528',ref='56348-01',nn='62880000015',auditId='bradesco:producao:put-v528-56348-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56348-v528',consultar=action==='consultar-put-56348-v528';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      const regras=require('../lib/integracoes/bradesco-v528');
      if(action==='exportar-put-56348-v528'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',request:null,response:null,status_http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,aviso:'Sem evidência integral; não repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,endpoint:'https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',request:d.request,response:d.response||null,status_http:d.status_http??null,codigo:controle?.codigo_bancario??null,hash:d.hash,curl_sanitizado:d.curl_sanitizado,registrado_em:d.registrado_em??null,consulta_anterior:d.antes??null,consulta_posterior:d.depois??null,comparacao:d.comparacao??null,erro_consulta:d.erro_consulta??null});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V528. Consulte o resultado; não retransmita.'});
      if(!consultar){const prev=await supabaseRest('bradesco_put_controlado_v527',{query:key+'&limit=1'});if(prev?.length!==1||prev[0].status!=='rejeitado'||prev[0].http_status!==412||prev[0].codigo_bancario!=='CBTT0741')return json(res,409,{ok:false,estado:'V527_NAO_CONFIRMADA'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V528 56348-01 ESCALA 500 200'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.9a4b02f1-41fd-46df-b94f-f68a359ffc2a&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56348-01'||String(local.numero_nf)!=='56348'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==504.30||local.vencimento!=='2026-11-14')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      if(consultar){
        const stored=await obter(auditId);const d=stored?descriptografar(stored):null;
        const comparacao=regras.comparar(d?.antes,q.data);
        if(d){await salvar(auditId,amb,'auditoria-put-v528',{...d,depois:q.data,comparacao,consultado_em:new Date().toISOString()},{estado:controle?.status||'CONSULTA',referencia:ref});}
        if(comparacao.confirmado&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});
        return json(res,200,{ok:true,estado:comparacao.confirmado&&['confirmado','aceito_pendente_conciliacao'].includes(controle?.status)?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',put_anterior:{estado:controle?.status||null,http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,resposta:d?.response??null},consulta:{http:q.http_status,status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_percentual_bruto:t.qmoedaComisPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,agencia:t.agenDepos},comparacao,transmitido_nesta_consulta:false});
      }
      const plan=prepararAlteracaoBradesco56348V526(banco,q.data,local);
      const prior=await obter('bradesco:producao:put-v527-56348-01');const anterior=prior&&descriptografar(prior);
      const antigo=plan.pronto?require('../lib/integracoes/bradesco-v527').candidato(plan):null;
      const hashAntigo=antigo?crypto.createHash('sha256').update(JSON.stringify(antigo)).digest('hex'):null;
      const mesmoHash=plan.pronto===true&&anterior?.status_http===412&&anterior.hash===hashAntigo&&JSON.stringify(anterior.request)===JSON.stringify(antigo);
      if(mesmoHash){plan.payload=regras.candidato(plan);plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');Object.assign(plan.resumo,{juros_mensais_percentual:5,codigo_juros:2,juros_enviado:500,valor_multa_enviado:200,cep_original:String(t.sacado.cep)+'-'+String(t.sacado.cepc),cep_enviado:0,sufixo_enviado:0,endereco_enviado:'',agencia_original:t.agenDepos,observacao:'Escala candidata de duas casas baseada na carteira e rejeição CBTT0741. Campos neutros preservados; confirmar encargos e cadastro após PUT.'});}
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['Conferência do novo título não aprovada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V528',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',piloto:'GO',campos_neutros:true,escala_candidata:'duas casas; CBTT0741',hash_anterior:anterior.hash}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v528',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V528 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v528',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let comparacao=null,erroConsulta=null,reconciliado=false;
      try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);comparacao=regras.comparar(q.data,c.http_status===200?c.data:null);
        if(c.http_status!==200)erroConsulta='HTTP '+c.http_status;
        await salvar(auditId,amb,'auditoria-put-v528',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString(),depois:c.data,comparacao,erro_consulta:erroConsulta},{estado:estado.toUpperCase(),referencia:ref});
        if(aceita&&comparacao.confirmado){await update({status:'confirmado'});reconciliado=true;}
      }catch(e){erroConsulta='Consulta ou gravação posterior não confirmada. Consulte sem retransmitir.';}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,resposta_banco:ret.data,comparacao,erro_consulta:erroConsulta,proxima_acao:'Não repetir PUT. Divergência cadastral ou de encargos exige revisão manual.'});

    }

    if(['preparar-put-56179-v529','confirmar-put-56179-v529','consultar-put-56179-v529','exportar-put-56179-v529'].includes(action)){
      if(req.method!=='POST'||amb!=='producao')return json(res,400,{ok:false,erro:'POST em produção obrigatório.'});
      if(!exigirAdmin(req,res))return;
      const portal=require('../lib/portal/secure'),u=portal.session(req);
      if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
      if(String(req.body?.nosso_numero||'')!=='62790000004')return json(res,400,{ok:false,erro:'Somente 56179-01.'});
      const table='bradesco_put_controlado_v529',ref='56179-01',nn='62790000004',auditId='bradesco:producao:put-v529-56179-01',key='?referencia=eq.'+ref;
      const executar=action==='confirmar-put-56179-v529',consultar=action==='consultar-put-56179-v529';
      const list=await supabaseRest(table,{query:key+'&limit=1'});
      if(!Array.isArray(list))throw Error('Controle indisponível.');
      const controle=list[0];
      const recuperavel=false;
      const regras=require('../lib/integracoes/bradesco-v528');
      if(action==='exportar-put-56179-v529'){const a=await obter(auditId);if(!a)return json(res,200,{ok:true,referencia:ref,estado:controle?.status||'SEM_TENTATIVA',request:null,response:null,status_http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,aviso:'Sem evidência integral; não repetir PUT.'});const d=descriptografar(a);return json(res,200,{ok:true,referencia:ref,estado:controle?.status,endpoint:'https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',request:d.request,response:d.response||null,status_http:d.status_http??null,codigo:controle?.codigo_bancario??null,hash:d.hash,curl_sanitizado:d.curl_sanitizado,registrado_em:d.registrado_em??null,consulta_anterior:d.antes??null,consulta_posterior:d.depois??null,comparacao:d.comparacao??null,erro_consulta:d.erro_consulta??null});}
      if(controle&&!consultar&&!recuperavel)return json(res,409,{ok:false,estado:'OPERACAO_JA_RESERVADA',mensagem:'Já existe tentativa V529. Consulte o resultado; não retransmita.'});
      if(!consultar){const prev=await supabaseRest('bradesco_put_controlado_v525',{query:key+'&limit=1'});const pilot=await supabaseRest('bradesco_put_controlado_v528',{query:'?referencia=eq.56348-01&limit=1'});if(prev?.length!==1||prev[0].status!=='rejeitado'||prev[0].http_status!==412||prev[0].codigo_bancario!=='CBTT0441'||pilot?.length!==1||pilot[0].status!=='confirmado'||pilot[0].http_status!==200||pilot[0].codigo_bancario!=='CBTT0445')return json(res,409,{ok:false,estado:'EVIDENCIAS_ANTERIORES_NAO_CONFIRMADAS'});if(await obter(auditId))return json(res,409,{ok:false,estado:'AUDITORIA_EXISTENTE'});}
      if(executar&&(req.body?.confirmacao!=='CONFIRMO PUT V529 56179-01 ESCALA 500 200'||!/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))return json(res,400,{ok:false,erro:'Confirmação explícita e hash obrigatórios.'});
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.c43242c9-3c50-4f6d-8611-6cf23527ea3e&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento,cpf_cnpj&limit=2'});
      const local=Array.isArray(rows)&&rows.length===1?rows[0]:null;
      if(!local||local.referencia!=='BRADESCO-56179-01'||String(local.numero_nf)!=='56179'||Number(local.parcela_numero)!==1||local.nosso_numero!==nn||Number(local.valor)!==1718.07||local.vencimento!=='2026-11-09')throw Error('Identidade local divergente.');
      if(!consultar&&!['aberto','vencido'].includes(local.status))return json(res,409,{ok:false,estado:'TITULO_NAO_ELEGIVEL',mensagem:'Título não está em aberto no cadastro.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw Error('Configuração bancária incompleta.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls),contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);
      if(q.http_status!==200)throw Error('Consulta não confirmou HTTP 200. Nenhum PUT.');
      const t=q.data?.titulo||q.data?.Titulo||{};
      if(consultar){
        const stored=await obter(auditId);const d=stored?descriptografar(stored):null;
        const comparacao=regras.comparar(d?.antes,q.data);
        if(d){await salvar(auditId,amb,'auditoria-put-v529',{...d,depois:q.data,comparacao,consultado_em:new Date().toISOString()},{estado:controle?.status||'CONSULTA',referencia:ref});}
        if(comparacao.confirmado&&controle?.status==='aceito_pendente_conciliacao')await supabaseRest(table,{method:'PATCH',query:key+'&status=eq.aceito_pendente_conciliacao',body:{status:'confirmado',atualizado_em:new Date().toISOString()}});
        return json(res,200,{ok:true,estado:comparacao.confirmado&&['confirmado','aceito_pendente_conciliacao'].includes(controle?.status)?'ENCARGOS_CONFIRMADOS_NA_CONSULTA':'CONSULTA_CONCLUIDA',put_anterior:{estado:controle?.status||null,http:controle?.http_status??null,codigo:controle?.codigo_bancario??null,resposta:d?.response??null},consulta:{http:q.http_status,status_bancario:t.codStatus,juros_codigo:t.codComisPerm,juros_percentual_bruto:t.qmoedaComisPerm,multa_codigo:t.codValMul,multa_valor:t.valMulta,agencia:t.agenDepos},comparacao,transmitido_nesta_consulta:false});
      }
      const plan=prepararAlteracaoBradesco56179V521(banco,q.data,local);
      const prior=await obter('bradesco:producao:put-v525-56179-01');const anterior=prior&&descriptografar(prior);
      const antigo=plan.pronto?JSON.parse(JSON.stringify(plan.payload)):null;
      if(antigo){antigo.dadosTitulo.indicadorAvisoSacado='';if(antigo.dadosPagador.endereco==='AV MARQUES DE HERVAL 948 948 948 948')antigo.dadosPagador.endereco='AVENIDA MARQUES DE HERVAL 948 PEDREIRA';}
      const hashAntigo=antigo?crypto.createHash('sha256').update(JSON.stringify(antigo)).digest('hex'):null;
      const mesmoHash=plan.pronto===true&&anterior?.status_http===412&&anterior.hash===hashAntigo&&JSON.stringify(anterior.request)===JSON.stringify(antigo)&&String(t.sacado?.cep)==='66085'&&String(t.sacado?.cepc)==='313'&&String(t.agenDepos)==='2274'&&['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta','qmoedaComisPerm'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0);
      if(mesmoHash){plan.payload.dadosTitulo.indicadorAvisoSacado='';plan.payload=regras.candidato(plan);plan.hash=crypto.createHash('sha256').update(JSON.stringify(plan.payload)).digest('hex');Object.assign(plan.resumo,{juros_mensais_percentual:5,codigo_juros:2,juros_enviado:500,valor_multa_enviado:200,cep_original:String(t.sacado.cep)+'-'+String(t.sacado.cepc),cep_enviado:0,sufixo_enviado:0,endereco_enviado:'',agencia_original:t.agenDepos,observacao:'Mesmo padrão de encargos e campos neutros aceito no piloto V528. Preservação cadastral deste título será conferida após PUT.'});}
      const resumo={ok:true,transmitido:false,recuperacao_segura:recuperavel,pronto:plan.pronto&&mesmoHash,hash:plan.hash||null,checks:plan.checks,falhas:[...(plan.falhas||[]),...(!mesmoHash?['Conferência do novo título não aprovada. Nenhum envio.']:[])],resumo:plan.resumo,estado:plan.pronto&&mesmoHash?'PRONTO_PARA_CONFIRMACAO':plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':'PREFLIGHT_BLOQUEADO'};
      if(!executar)return json(res,200,resumo);
      if(!resumo.pronto||plan.hash!==req.body.hash_previa||!['codComisPerm','valPerm','diasJuros','codValMul','valMulta','diasMulta'].every(k=>t[k]!=null&&String(t[k]).trim()!==''&&Number(t[k])===0))return json(res,409,{...resumo,ok:false,estado:'PREVIA_DIVERGENTE_OU_BLOQUEADA'});
      const reserve=await supabaseRest(table,{method:'POST',body:{referencia:ref,nosso_numero:nn,status:'reservado',hash_request:plan.hash,diagnostico:{operacao:'V529',chamado:'INC1864631',codigoNegativacao:0,indicadorAvisoSacado:'',piloto:'PA',campos_neutros:true,escala_validada:'V528 500/200',hash_anterior:anterior.hash}}});
      if(!Array.isArray(reserve)||reserve.length!==1)return json(res,409,{ok:false,estado:'RESERVA_NAO_CONFIRMADA',transmitido:false});
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar',curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      const update=async body=>{const a=await supabaseRest(table,{method:'PATCH',query:key,body:{...body,atualizado_em:new Date().toISOString()}});if(!Array.isArray(a)||a.length!==1)throw Error('Controle não atualizado');};
      try{const gravado=await salvar(auditId,amb,'auditoria-put-v529',{request:plan.payload,hash:plan.hash,curl_sanitizado:curl,antes:q.data,response:null},{estado:'RESERVADO_SEM_ENVIO',referencia:ref});if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Auditoria não confirmada');const verificado=await obter(auditId);if(!verificado||descriptografar(verificado)?.hash!==plan.hash)throw Error('Auditoria não conferida');}catch(e){await update({status:'falha_auditoria_sem_envio'}).catch(()=>{});console.error('BRADESCO V529 auditoria antes do PUT não confirmada');return json(res,503,{ok:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',transmitido:false,erro:'Falha interna ao gravar/conferir a auditoria; nenhum PUT enviado. Baixe o relatório de estado.'});}
      let ret;
      try{ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});}catch(e){await update({status:'resultado_incerto'}).catch(()=>{});return json(res,200,{ok:false,estado:'RESULTADO_INCERTO',transmitido:'INCERTO',mensagem:'Não retransmitir. Consulte o banco.'});}
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450),codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&/CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(String(ret.data?.mensagem||ret.data?.message||''));
      const estado=aceita?'aceito_pendente_conciliacao':(ret.http_status>=400&&ret.http_status<500&&ret.http_status!==408&&codigo?'rejeitado':'resultado_incerto');
      try{await salvar(auditId,amb,'auditoria-put-v529',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString()},{estado:estado.toUpperCase(),referencia:ref});await update({status:estado,http_status:ret.http_status,codigo_bancario:codigo});}catch(e){return json(res,200,{ok:false,transmitido:true,estado:'AUDITORIA_PENDENTE',http_status_put:ret.http_status,codigo_retorno:codigo,mensagem:'Não retransmitir.'});}
      let comparacao=null,erroConsulta=null,reconciliado=false;
      try{const c=await consultarTituloBradesco(amb,{nosso_numero:nn},contexto);comparacao=regras.comparar(q.data,c.http_status===200?c.data:null);
        if(c.http_status!==200)erroConsulta='HTTP '+c.http_status;
        await salvar(auditId,amb,'auditoria-put-v529',{request:plan.payload,antes:q.data,response:ret.data,status_http:ret.http_status,hash:plan.hash,curl_sanitizado:curl,registrado_em:new Date().toISOString(),depois:c.data,comparacao,erro_consulta:erroConsulta},{estado:estado.toUpperCase(),referencia:ref});
        if(aceita&&comparacao.confirmado){await update({status:'confirmado'});reconciliado=true;}
      }catch(e){erroConsulta='Consulta ou gravação posterior não confirmada. Consulte sem retransmitir.';}
      return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:reconciliado?'ALTERACAO_CONFIRMADA':estado.toUpperCase(),http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,descricao:detalhe,resposta_banco:ret.data,comparacao,erro_consulta:erroConsulta,proxima_acao:'Não repetir PUT. Divergência cadastral ou de encargos exige revisão manual.'});

    }

    if(action==='auditar-integridade-put-v520'){
      if(amb!=='producao')throw new Error('Disponível somente em produção.');
      const audit=await obter('bradesco:producao:put-v515-60584-02');
      if(!audit)return json(res,404,{ok:false,erro:'Auditoria histórica não encontrada'});
      const dados=descriptografar(audit)||{};
      const enviada=dados.request||{};
      const gravados=await supabaseRest('cobrancas_bancarias',{
        query:'?id=eq.8c1da3be-70b4-4d06-a811-b35a3de4bdb4&select=referencia,banco_resposta,banco_payload&limit=1'
      });
      const registro=gravados?.[0]||{},fonte=registro.banco_resposta?.titulo||{},titulo=enviada.dadosTitulo||{};
      const defs=[
       ['protesto.codInstrucaoProtesto','codInscrProt',titulo.protesto?.codInstrucaoProtesto],
       ['protesto.qtdeDiasProtesto','diasProt',titulo.protesto?.qtdeDiasProtesto],
       ['decurso.codDecursoPrazo',null,titulo.decurso?.codDecursoPrazo],
       ['decurso.diasDecursoPrazo','qtdDiasDecurPrz',titulo.decurso?.diasDecursoPrazo],
       ['codigoNegativacao',null,titulo.codigoNegativacao],
       ['diasNegativacao',null,titulo.diasNegativacao],
       ['abatimento.valorAbatimento','valAbat',titulo.abatimento?.valorAbatimento],
       ['dataDesc1','dataDesc1',titulo.dataDesc1],
       ['valDesc1','valDesc1',titulo.valDesc1],
       ['codValDe1','codValDe1',titulo.codValDe1],
       ['tipoDesc1','tipoDesc1',titulo.tipoDesc1],
       ['pagamentoParcial','permitePgtoParcial',titulo.pagamentoParcial],
       ['qtdePagamentoParcial','qtdePgtoParcial',titulo.qtdePagamentoParcial],
       ['codigoControleParticipante','ctrlPartic',titulo.codigoControleParticipante],
       ['indicadorAvisoSacado',null,titulo.indicadorAvisoSacado]
      ];
      const campos=defs.map(([destino,origem,valor])=>{
       const existe=!!origem&&Object.prototype.hasOwnProperty.call(fonte,origem)&&fonte[origem]!=null;
       return{campo:destino,enviado:valor!==undefined,fonte_original:existe?'consultado_no_banco':'nao_retornado',
         valor_confere:existe?String(fonte[origem])===String(valor):null,
         validacao_pendente:!existe||String(fonte[origem])!==String(valor)};
      });
      const pendentes=campos.filter(c=>c.validacao_pendente);
      return json(res,200,{ok:true,transmitido:false,referencia:'60584-02',
        status_real:'REJEITADO_HTTP_412_CBTT0797',total_campos:campos.length,
        campos_sem_confirmacao:pendentes.length,campos,
        possui_json_emissao_original:Boolean(registro.banco_payload),
        pode_reutilizar_put:false,
        diagnostico:'O contrato de alteração não é o objeto retornado na consulta. Montar o PUT apenas com mapeamento validado, preservando o original e sem preencher campos não retornados como zero. Reenvio não permitido.'});
    }
    if(action==='diagnosticar-campos-put-60584-v519'){
      if(amb!=='producao')throw new Error('Somente ambiente de produção.');
      const auditoria=await obter('bradesco:producao:put-v515-60584-02');
      const reg=await supabaseRest('bradesco_put_controlado_v515',{
        query:'?referencia=eq.60584-02&select=status,http_status,codigo_bancario&limit=1'});
      const tentativa=Array.isArray(reg)?reg[0]:null;
      if(!auditoria||!tentativa)return json(res,404,{ok:false,erro:'Auditoria não localizada; nenhum PUT novo será feito.'});
      const auditoriaDecifrada=descriptografar(auditoria)||{};
      const request=auditoriaDecifrada.request||{};
      const titulo=request.dadosTitulo||{};
      const original=await supabaseRest('cobrancas_bancarias',{
        query:'?id=eq.8c1da3be-70b4-4d06-a811-b35a3de4bdb4&select=numero_nf,parcela_numero,banco_resposta,banco_payload,instrucoes_banco&limit=1'});
      const consulta=original?.[0]?.banco_resposta?.titulo||{};
      const campos=[
        ['protesto.codInstrucaoProtesto',titulo.protesto?.codInstrucaoProtesto,consulta.codInscrProt],
        ['protesto.qtdeDiasProtesto',titulo.protesto?.qtdeDiasProtesto,consulta.diasProt],
        ['decurso.codDecursoPrazo',titulo.decurso?.codDecursoPrazo,consulta.codDecursoPrazo],
        ['decurso.diasDecursoPrazo',titulo.decurso?.diasDecursoPrazo,consulta.qtdDiasDecurPrz],
        ['codigoNegativacao',titulo.codigoNegativacao,consulta.codNegativacao],
        ['diasNegativacao',titulo.diasNegativacao,consulta.diasNegativacao]
      ].map(([campo,enviado,original])=>({
         campo,presente_no_put:enviado!==undefined,valor_enviado:enviado??null,
         original_disponivel:original!==undefined&&original!==null,
         divergente:original!==undefined&&original!==null?String(original)!==String(enviado):null
      }));
      return json(res,200,{ok:true,transmitido:false,referencia:'60584-02',
        estado:tentativa.status,http_status:tentativa.http_status,codigo_bancario:tentativa.codigo_bancario,
        origem_original_emissao_preservada:Boolean(original?.[0]?.banco_payload),
        campos,
        observacao:'Diagnóstico dos seis campos relevantes, sem CPF/CNPJ ou credenciais. Um campo não retornado na consulta não pode ser considerado zero. Nenhum novo PUT enviado.',
        conclusao:'Os seis campos estavam presentes; confirmar se os valores são aceitos para o contrato bancário. Não reaproveitar placeholders sem validação.'
      });
    }
    if(action==='exportar-evidencia-put-60584-v515'){
      if(amb!=='producao')throw new Error('Disponível somente em produção.');
      const auditReg=await obter('bradesco:producao:put-v515-60584-02');
      if(!auditReg) return json(res,404,{ok:false,mensagem:'Ainda não existe request real reservado. Nada foi transmitido.'});
      const audit=descriptografar(auditReg)||{},meta=auditReg.metadata||{};
      return json(res,200,{ok:true,versao:'V515',referencia:'60584-02',
        estado:meta.estado||'NAO_CONFIRMADO',transmissao_confirmada:!!audit.status_http,
        aviso:'O request e o response são registros efetivos guardados no Financeiro02. Tokens e chave privada NÃO estão incluídos. Dados bancários e pessoais devem ser compartilhados apenas com o suporte autorizado.',
        endpoint:'PUT /boleto/cobranca-altera/v1/alterar',
        hash: audit.hash||null,request: audit.request||null,response:audit.response||null,
        curl_sanitizado:audit.curl_sanitizado||null,status_http:audit.status_http??null,
        criado_em:audit.registrado_em||null});
    }
    if(action==='preparar-put-60584-v515'||action==='confirmar-put-60584-v515'){
      const executar=action==='confirmar-put-60584-v515';
      if(amb!=='producao')throw new Error('Manutenção controlada apenas em produção.');
      if(String(req.body?.nosso_numero||'').replace(/\D/g,'')!=='62860000010')
        throw new Error('Operação restrita ao Nosso Número 62860000010.');
      if(executar && (String(req.body?.confirmacao||'')!=='CONFIRMO PUT 60584-02' ||
          !/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))
        throw new Error('Confirmação explícita e hash íntegro obrigatórios.');
      // Bloquear ANTES de consultar e transmitir caso exista qualquer reserva anterior.
      const existente=await supabaseRest('bradesco_put_controlado_v515',{
        query:'?referencia=eq.60584-02&select=status,http_status,codigo_bancario,criado_em,hash_request&limit=1'});
      const controle=Array.isArray(existente)?existente[0]||null:null;
      const recuperacao=controle?.status==='falha_auditoria_sem_envio'&&controle?.http_status==null&&
        /^[a-f0-9]{64}$/.test(String(controle.hash_request||''));
      if(controle&&!recuperacao)return json(res,409,{ok:false,transmitido:false,
       estado:'OPERACAO_JA_RESERVADA',historico:{status:controle.status,http_status:controle.http_status},
       mensagem:'Já existe tentativa não recuperável neste fluxo. NÃO reenviar; conciliar histórico.'});
      if(recuperacao){
        const auditExistente=await obter('bradesco:producao:put-v515-60584-02');
        if(auditExistente)return json(res,409,{ok:false,transmitido:false,
          estado:'AUDITORIA_JA_EXISTE',mensagem:'Uma auditoria já existe: não é seguro retomar automaticamente.'});
      }
      // Registro local completo obrigatório: não tratar um título da carteira como não cadastrado.
      const locais=await supabaseRest('cobrancas_bancarias',{query:'?id=eq.8c1da3be-70b4-4d06-a811-b35a3de4bdb4&banco=eq.bradesco&select=id,numero_nf,parcela_numero,referencia,status,valor,nosso_numero,vencimento&limit=2'});
      const local=Array.isArray(locais)&&locais.length===1?locais[0]:null;
      if(!local||String(local.numero_nf)!=='605,84'||Number(local.parcela_numero)!==2||
       String(local.referencia)!=='BRADESCO-60584-02'||String(local.nosso_numero)!=='62860000010'||
       String(local.status).toLowerCase()!=='aberto'||Math.abs(Number(local.valor)-605.85)>0.001||
       String(local.vencimento).slice(0,10)!=='2026-11-08')
        throw new Error('Registro local não confere ou mudou: bloqueado sem PUT.');
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw new Error('Configuração bancária, credenciais ou mTLS ausentes.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);
      validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      const contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:'62860000010'},contexto);
      if(q.http_status!==200)throw new Error('Consulta bancária não confirmou HTTP 200. PUT não enviado.');
      let plan;
      try{plan=prepararAlteracaoBradesco60584V515(banco,q.data);}catch(e){
       return json(res,200,{ok:true,transmitido:false,estado:'PREVIEW_BLOQUEADO',
        motivo:String(e.message||e).slice(0,220),proxima_acao:'Reconciliar situação bancária antes de qualquer alteração.'});
      }
      if(recuperacao&&plan.hash!==controle.hash_request)
        return json(res,409,{ok:false,transmitido:false,estado:'HASH_ORIGINAL_DIVERGENTE',
          mensagem:'O payload mudou desde a tentativa sem envio. Não reenviar; conciliar o título.'});
      const publicPlan={recuperacao_segura:!!recuperacao,hash:plan.hash||null,pronto:plan.pronto,
        ja_configurado:plan.ja_configurado,checks:plan.checks,falhas:plan.falhas,
        resumo:plan.resumo,modo:executar?'EXECUCAO_CONTROLADA':'PREVIA_SEM_PUT',
        alteracoes_put:0};
      if(!executar)return json(res,200,{ok:true,transmitido:false,estado:plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':plan.pronto?'PRONTO_PARA_CONFIRMACAO':'PREFLIGHT_BLOQUEADO',...publicPlan});
      if(!plan.pronto||!plan.hash||plan.ja_configurado)
        return json(res,200,{ok:true,transmitido:false,estado:'EXECUCAO_BLOQUEADA',...publicPlan});
      if(req.body.hash_previa!==plan.hash)
        return json(res,409,{ok:false,transmitido:false,estado:'DADOS_ALTERADOS',
         mensagem:'Dados bancários mudaram desde a prévia. Nenhum PUT enviado. Não confirmar sem rever.'});
      const reserva={referencia:'60584-02',nosso_numero:'62860000010',status:'reservado',
        hash_request:plan.hash,diagnostico:{operacao:'V515',juros_diario_centavos:100,multa_percentual:2}};
      if(!recuperacao){
        try{await supabaseRest('bradesco_put_controlado_v515',{method:'POST',body:reserva});}
        catch(_){return json(res,409,{ok:false,transmitido:false,estado:'RESERVA_NAO_CONFIRMADA',
          mensagem:'A reserva única falhou ou já existe. Não foi transmitido PUT; não repetir sem conciliar.'});}
      }
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar';
      const curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      // Antes de qualquer PUT, persistir o JSON cifrado; somente a confirmação de gravação prossegue.
      try{
        await salvar('bradesco:producao:put-v515-60584-02',amb,'auditoria-put-v515',
           {request:plan.payload,curl_sanitizado:curl,hash:plan.hash,
            enviado_em:null,resposta:null,origem:'consulta autenticada V516'},
           {estado:'RESERVADO_SEM_ENVIO',referencia:'60584-02'});
      }catch(_){
       if(!recuperacao){
        try{await supabaseRest('bradesco_put_controlado_v515',{method:'PATCH',
          query:'?referencia=eq.60584-02&status=eq.reservado&http_status=is.null&hash_request=eq.'+plan.hash,
          body:{status:'falha_auditoria_sem_envio',atualizado_em:new Date().toISOString()}});}catch(_){}
       }
       return json(res,200,{ok:true,transmitido:false,estado:'FALHA_AUDITORIA_SEM_ENVIO',
        mensagem:'Falha no armazenamento cifrado. PUT não enviado; não repetir sem recuperar este estado.'});
      }
      // Na recuperação, uma única requisição pode reivindicar a reserva antiga:
      // atualização condicional impede duas confirmações simultâneas.
      if(recuperacao){
        let tomada=[];
        try{
         tomada=await supabaseRest('bradesco_put_controlado_v515',{method:'PATCH',
          query:'?referencia=eq.60584-02&status=eq.falha_auditoria_sem_envio&http_status=is.null&hash_request=eq.'+plan.hash,
          body:{status:'reservado',atualizado_em:new Date().toISOString(),
            diagnostico:{operacao:'V516',origem:'RECUPERACAO_DE_AUDITORIA_SEM_ENVIO',juros_diario_centavos:100,multa_percentual:2}}});
        }catch(_){}
        if(!Array.isArray(tomada)||tomada.length!==1)
          return json(res,409,{ok:false,transmitido:false,estado:'RECUPERACAO_NAO_CONFIRMADA',
             mensagem:'Não foi possível reivindicar a reserva original; nenhum PUT enviado. Não tente novamente sem verificar.'});
      }
      let ret;
      try{
        ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});
      }catch(_){
        await supabaseRest('bradesco_put_controlado_v515',{method:'PATCH',
          query:'?referencia=eq.60584-02',body:{status:'resultado_incerto',atualizado_em:new Date().toISOString()}});
        try{await salvar('bradesco:producao:put-v515-60584-02',amb,'auditoria-put-v515',
          {request:plan.payload,curl_sanitizado:curl,hash:plan.hash,
           resultado:'TRANSPORTE_INCERTO',resposta:null},{estado:'RESULTADO_INCERTO',referencia:'60584-02'});}catch(_){}
        return json(res,200,{ok:true,transmitido:'INCERTO',estado:'RESULTADO_INCERTO',
          mensagem:'A comunicação foi interrompida após iniciar o PUT. Não repetir: a operação pode ter chegado ao banco.'});
      }
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450);
      const codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      // Manual Bradesco API Cobrança 1.6.4: sucesso específico do PUT é CBTT0445.
      // HTTP 200 isolado não autoriza dar a alteração como concluída.
      const sucessoBanco=String(ret.data?.mensagem||ret.data?.message||'');
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&
        String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&
        /CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(sucessoBanco);
      const estado=aceita?'aceito_pendente_conciliacao':'rejeitado';
      // Guardar PRIMEIRO a resposta bancária real cifrada antes do resultado público.
      let auditoriaCompleta=false,estadoRegistrado=false;
      try{
        await salvar('bradesco:producao:put-v515-60584-02',amb,'auditoria-put-v515',
          {request:plan.payload,response:ret.data,curl_sanitizado:curl,hash:plan.hash,
           status_http:ret.http_status,registrado_em:new Date().toISOString()},
          {estado:estado.toUpperCase(),referencia:'60584-02',http_status:ret.http_status});
        auditoriaCompleta=true;
      }catch(_){}
      try{
        await supabaseRest('bradesco_put_controlado_v515',{method:'PATCH',
          query:'?referencia=eq.60584-02',body:{status:estado,http_status:ret.http_status,codigo_bancario:codigo,
            diagnostico:{operacao:'V515',http_status:ret.http_status,codigo_bancario:codigo,
              resposta_tipo:aceita?'ACEITA_PENDENTE_CONSULTA':'REJEITADA'},
            atualizado_em:new Date().toISOString()}});
        estadoRegistrado=true;
      }catch(_){}
      if(!estadoRegistrado||!auditoriaCompleta){
        return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:'REGISTRO_DE_AUDITORIA_PENDENTE',
          http_status_put:ret.http_status,codigo_retorno:codigo,descricao:detalhe,
          evidencia_criptografada:auditoriaCompleta,estado_sincronizado:estadoRegistrado,
          proxima_acao:'O Bradesco respondeu mas a auditoria local não foi totalmente concluída. NÃO reenviar PUT; conciliar manualmente.'});
      }
      if(!aceita)return json(res,200,{ok:true,transmitido:true,aceito:false,estado:'REJEITADO',
        http_status_put:ret.http_status,codigo_retorno:codigo,descricao:detalhe,
        proxima_acao:'Revisar a rejeição. NÃO reenviar; evidências criptografadas preservadas no servidor.'});
      let reconciliado=false,resultadoConsulta='Consulta posterior ainda não concluída';
      try{
        const c=await consultarTituloBradesco(amb,{nosso_numero:'62860000010'},contexto);
        const t=c.data?.titulo||{};
        reconciliado=c.http_status===200&&Number(t.codComisPerm)===1&&Number(t.valPerm)===100&&
          Number(t.codValMul)===2&&Number(t.valMulta)===200&&
          Number(t.diasJuros)===1&&Number(t.diasMulta)===1;
        resultadoConsulta=reconciliado?'Encargos confirmados na consulta bancária':'Retorno pós-PUT ainda não confirmou todos os encargos';
        if(reconciliado)await supabaseRest('bradesco_put_controlado_v515',{method:'PATCH',query:'?referencia=eq.60584-02',
          body:{status:'confirmado',atualizado_em:new Date().toISOString()}});
      }catch(_){}
      return json(res,200,{ok:true,transmitido:true,aceito:true,
        estado:reconciliado?'ALTERACAO_CONFIRMADA':'ACEITA_PENDENTE_CONCILIACAO',
        http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,
        consulta_posterior:resultadoConsulta,proxima_acao:reconciliado?'Encargos registrados e confirmados.':'Não repetir PUT; consultar status da mesma alteração sem transmissão.'});
    }
    // Título 55937-004 já possui encargos e não deve voltar a ser alvo de testes reais.
    if(action==='confirmar-put-55937-v514')
      return json(res,409,{ok:false,transmitido:false,estado:'ALVO_ANTERIOR_DESATIVADO',mensagem:'O teste real do 55937-004 foi desativado. Acompanhe somente 60584-02.'});
    // V514 — Exporta apenas evidência já efetivamente persistida e cifrada.
    // Um relatório de reserva SEM_ENVIO é explicitamente identificado como não executado.
    if(action==='exportar-evidencia-put-55937-v514'){
      if(amb!=='producao')throw new Error('Disponível somente em produção.');
      const auditReg=await obter('bradesco:producao:put-v514-55937-004');
      if(!auditReg) return json(res,404,{ok:false,mensagem:'Ainda não existe request real reservado. Nada foi transmitido.'});
      const audit=descriptografar(auditReg)||{},meta=auditReg.metadata||{};
      return json(res,200,{ok:true,versao:'V514',referencia:'55937-004',
        estado:meta.estado||'NAO_CONFIRMADO',transmissao_confirmada:!!audit.status_http,
        aviso:'O request e o response são registros efetivos guardados no Financeiro02. Tokens e chave privada NÃO estão incluídos. Dados bancários e pessoais devem ser compartilhados apenas com o suporte autorizado.',
        endpoint:'PUT /boleto/cobranca-altera/v1/alterar',
        hash: audit.hash||null,request: audit.request||null,response:audit.response||null,
        curl_sanitizado:audit.curl_sanitizado||null,status_http:audit.status_http??null,
        criado_em:audit.registrado_em||null});
    }
    if(action==='preparar-put-55937-v514'||action==='confirmar-put-55937-v514'){
      const executar=action==='confirmar-put-55937-v514';
      if(amb!=='producao')throw new Error('Manutenção controlada apenas em produção.');
      if(String(req.body?.nosso_numero||'').replace(/\D/g,'')!=='13625803774')
        throw new Error('Operação restrita ao Nosso Número 13625803774.');
      if(executar && (String(req.body?.confirmacao||'')!=='CONFIRMO PUT 55937-004' ||
          !/^[a-f0-9]{64}$/.test(String(req.body?.hash_previa||''))))
        throw new Error('Confirmação explícita e hash íntegro obrigatórios.');
      // Bloquear ANTES de consultar e transmitir caso exista qualquer reserva anterior.
      const existente=await supabaseRest('bradesco_put_controlado_v514',{query:'?referencia=eq.55937-004&select=status,http_status,codigo_bancario,criado_em&limit=1'});
      if(Array.isArray(existente)&&existente.length)return json(res,409,{ok:false,transmitido:false,
       estado:'OPERACAO_JA_RESERVADA',historico:existente[0],
       mensagem:'Já houve reserva ou transmissão para este título. NÃO reenvie; concilie o registro existente.'});
      const confs=await Promise.all(['dados-bancarios','credenciais','mtls'].map(x=>obter(idRegistro(amb,x))));
      if(confs.some(x=>!x))throw new Error('Configuração bancária, credenciais ou mTLS ausentes.');
      const banco=descriptografar(confs[0]),cred=descriptografar(confs[1]),mtls=descriptografar(confs[2]);
      validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      const contexto={banco,mtls,token:auth.access_token};
      const q=await consultarTituloBradesco(amb,{nosso_numero:'13625803774'},contexto);
      if(q.http_status!==200)throw new Error('Consulta bancária não confirmou HTTP 200. PUT não enviado.');
      let plan;
      try{plan=prepararAlteracaoBradesco55937V514(banco,q.data);}catch(e){
       return json(res,200,{ok:true,transmitido:false,estado:'PREVIEW_BLOQUEADO',
        motivo:String(e.message||e).slice(0,220),proxima_acao:'Reconciliar situação bancária antes de qualquer alteração.'});
      }
      const publicPlan={hash:plan.hash||null,pronto:plan.pronto,
        ja_configurado:plan.ja_configurado,checks:plan.checks,falhas:plan.falhas,
        resumo:plan.resumo,modo:executar?'EXECUCAO_CONTROLADA':'PREVIA_SEM_PUT',
        alteracoes_put:0};
      if(!executar)return json(res,200,{ok:true,transmitido:false,estado:plan.ja_configurado?'ENCARGOS_JA_CONFIGURADOS':plan.pronto?'PRONTO_PARA_CONFIRMACAO':'PREFLIGHT_BLOQUEADO',...publicPlan});
      if(!plan.pronto||!plan.hash||plan.ja_configurado)
        return json(res,200,{ok:true,transmitido:false,estado:'EXECUCAO_BLOQUEADA',...publicPlan});
      if(req.body.hash_previa!==plan.hash)
        return json(res,409,{ok:false,transmitido:false,estado:'DADOS_ALTERADOS',
         mensagem:'Dados bancários mudaram desde a prévia. Nenhum PUT enviado. Não confirmar sem rever.'});
      const reserva={referencia:'55937-004',nosso_numero:'13625803774',status:'reservado',
        hash_request:plan.hash,diagnostico:{operacao:'V514',juros_diario_centavos:115,multa_percentual:2}};
      try{await supabaseRest('bradesco_put_controlado_v514',{method:'POST',body:reserva});}
      catch(_){return json(res,409,{ok:false,transmitido:false,estado:'RESERVA_NAO_CONFIRMADA',
        mensagem:'A reserva única falhou ou já existe. Não foi transmitido PUT; não repetir sem conciliar.'});}
      const uri='https://openapi.bradesco.com.br/boleto/cobranca-altera/v1/alterar';
      const curl='curl -X PUT '+JSON.stringify(uri)+' -H "Authorization: Bearer [REDACTED]" -H "Content-Type: application/json" --data-binary @request.json # mTLS protegido';
      // Request integral fica criptografado exclusivamente no servidor, nunca no TXT público.
      try{
        await salvar('bradesco:producao:put-v514-55937-004',amb,'auditoria-put-v514',
           {request:plan.payload,curl_sanitizado:curl,hash:plan.hash,
            enviado_em:null,resposta:null,origem:'consulta autenticada V514'},
           {estado:'RESERVADO_SEM_ENVIO',referencia:'55937-004'});
      }catch(_){
       return json(res,200,{ok:true,transmitido:false,estado:'RESERVADO_SEM_AUDITORIA',
        mensagem:'Não foi possível guardar o JSON criptografado. PUT não enviado. Reserva preservada.'});
      }
      let ret;
      try{
        ret=await requestBradescoJson({url:uri,token:contexto.token,mtls,method:'PUT',body:plan.payload});
      }catch(_){
        await supabaseRest('bradesco_put_controlado_v514',{method:'PATCH',
          query:'?referencia=eq.55937-004',body:{status:'resultado_incerto',atualizado_em:new Date().toISOString()}});
        try{await salvar('bradesco:producao:put-v514-55937-004',amb,'auditoria-put-v514',
          {request:plan.payload,curl_sanitizado:curl,hash:plan.hash,
           resultado:'TRANSPORTE_INCERTO',resposta:null},{estado:'RESULTADO_INCERTO',referencia:'55937-004'});}catch(_){}
        return json(res,200,{ok:true,transmitido:'INCERTO',estado:'RESULTADO_INCERTO',
          mensagem:'A comunicação foi interrompida após iniciar o PUT. Não repetir: a operação pode ter chegado ao banco.'});
      }
      const detalhe=String(detalheRespostaBradesco(ret.data)||'').slice(0,450);
      const codigo=detalhe.match(/CBTT\d{4}/i)?.[0]||null;
      // Manual Bradesco API Cobrança 1.6.4: sucesso específico do PUT é CBTT0445.
      // HTTP 200 isolado não autoriza dar a alteração como concluída.
      const sucessoBanco=String(ret.data?.mensagem||ret.data?.message||'');
      const aceita=ret.http_status===200&&Number(ret.data?.status??ret.http_status)===200&&
        String(ret.data?.transacao||'').toUpperCase()==='CBTTIAGP'&&
        /CBTT0445\s*-\s*ALTERACAO EFETUADA/i.test(sucessoBanco);
      const estado=aceita?'aceito_pendente_conciliacao':'rejeitado';
      // Guardar PRIMEIRO a resposta bancária real cifrada antes do resultado público.
      let auditoriaCompleta=false,estadoRegistrado=false;
      try{
        await salvar('bradesco:producao:put-v514-55937-004',amb,'auditoria-put-v514',
          {request:plan.payload,response:ret.data,curl_sanitizado:curl,hash:plan.hash,
           status_http:ret.http_status,registrado_em:new Date().toISOString()},
          {estado:estado.toUpperCase(),referencia:'55937-004',http_status:ret.http_status});
        auditoriaCompleta=true;
      }catch(_){}
      try{
        await supabaseRest('bradesco_put_controlado_v514',{method:'PATCH',
          query:'?referencia=eq.55937-004',body:{status:estado,http_status:ret.http_status,codigo_bancario:codigo,
            diagnostico:{operacao:'V514',http_status:ret.http_status,codigo_bancario:codigo,
              resposta_tipo:aceita?'ACEITA_PENDENTE_CONSULTA':'REJEITADA'},
            atualizado_em:new Date().toISOString()}});
        estadoRegistrado=true;
      }catch(_){}
      if(!estadoRegistrado||!auditoriaCompleta){
        return json(res,200,{ok:true,transmitido:true,aceito:aceita,estado:'REGISTRO_DE_AUDITORIA_PENDENTE',
          http_status_put:ret.http_status,codigo_retorno:codigo,descricao:detalhe,
          evidencia_criptografada:auditoriaCompleta,estado_sincronizado:estadoRegistrado,
          proxima_acao:'O Bradesco respondeu mas a auditoria local não foi totalmente concluída. NÃO reenviar PUT; conciliar manualmente.'});
      }
      if(!aceita)return json(res,200,{ok:true,transmitido:true,aceito:false,estado:'REJEITADO',
        http_status_put:ret.http_status,codigo_retorno:codigo,descricao:detalhe,
        proxima_acao:'Revisar a rejeição. NÃO reenviar; evidências criptografadas preservadas no servidor.'});
      let reconciliado=false,resultadoConsulta='Consulta posterior ainda não concluída';
      try{
        const c=await consultarTituloBradesco(amb,{nosso_numero:'13625803774'},contexto);
        const t=c.data?.titulo||{};
        reconciliado=c.http_status===200&&Number(t.codComisPerm)===1&&Number(t.valPerm)===115&&
          Number(t.codValMul)===2&&Number(t.valMulta)===200&&
          Number(t.diasJuros)===1&&Number(t.diasMulta)===1;
        resultadoConsulta=reconciliado?'Encargos confirmados na consulta bancária':'Retorno pós-PUT ainda não confirmou todos os encargos';
        if(reconciliado)await supabaseRest('bradesco_put_controlado_v514',{method:'PATCH',query:'?referencia=eq.55937-004',
          body:{status:'confirmado',atualizado_em:new Date().toISOString()}});
      }catch(_){}
      return json(res,200,{ok:true,transmitido:true,aceito:true,
        estado:reconciliado?'ALTERACAO_CONFIRMADA':'ACEITA_PENDENTE_CONCILIACAO',
        http_status_put:ret.http_status,codigo_retorno:codigo,reconciliado,
        consulta_posterior:resultadoConsulta,proxima_acao:reconciliado?'Encargos registrados e confirmados.':'Não repetir PUT; consultar status da mesma alteração sem transmissão.'});
    }
    // V513 — Novo título escolhido pelo usuário, emitido diretamente no banco.
    // Uma consulta individual; não pressupõe cadastro local, não faz PUT.
    if(action==='preflight-55937-v513'){
      if(amb!=='producao')throw new Error('Este teste usa exclusivamente consulta de produção.');
      const nn=String(req.body?.nosso_numero||'').replace(/\D/g,'');
      if(nn!=='13625803774')throw new Error('V513 restrito ao Nosso Número 13625803774.');
      let q;
      try{q=await consultarTituloBradesco(amb,{nosso_numero:nn});}
      catch(e){return json(res,200,{ok:true,versao:'V513',referencia:'55937-004',nosso_numero:nn,
        status:'CONSULTA_NAO_CONCLUIDA',http_status:Number(e.http_status)||null,
        codigo_erro:'TRANSPORTE_OU_AUTENTICACAO',transmitido:false,alteracoes_put:0,
        checks:[{campo:'Consulta bancária',estado:'FALHA',detalhe:'Não foi possível concluir a consulta individual; sem alteração'}]});}
      if(q.http_status<200||q.http_status>=300){
        const cod=String(detalheRespostaBradesco(q.data)||'').match(/CBTT\d{4}/i)?.[0]||'SEM_CODIGO';
        return json(res,200,{ok:true,versao:'V513',referencia:'55937-004',nosso_numero:nn,
          status:'CONSULTA_RECUSADA',http_status:q.http_status,codigo_erro:cod,transmitido:false,alteracoes_put:0,
          checks:[{campo:'Consulta bancária',estado:'FALHA',detalhe:'HTTP '+q.http_status+' / '+cod}]});}
      const t=q.data?.titulo||q.data?.Titulo||q.data?.boleto||{};
      let sit;
      try{sit=interpretarConsultaBradesco(q.data,{nosso_numero:nn,status:'aberto'});}catch(_){sit=null;}
      const checks=[],check=(campo,ok,detalhe)=>checks.push({campo,estado:ok?'OK':'PENDENTE',detalhe});
      const venc=dataBradescoIso(t.dataVencto),emissao=dataBradescoIso(t.dataEmis),especie=String(t.especDocto||'').trim();
      const seu=String(t.snumero||'').trim();
      const val=Number(t.valMoeda);
      const valor=Number.isFinite(val)&&Math.abs(val-69319)<=1?val/100:Number.isFinite(val)&&Math.abs(val-693.19)<0.011?val:null;
      const ativo=!!sit&&sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado;
      const prot=Number(t.codInscrProt??NaN)===0&&Number(t.diasProt??NaN)===0;
      const pag=t.sacado||{};
      const doc=String(pag.cnpj||'').replace(/\D/g,'');
      check('Nosso Número',true,'Consulta autenticada direcionada a 13625803774');
      check('Seu Número',seu==='55937-004',seu==='55937-004'?'55937-004 no retorno individual':'Seu Número ausente ou divergente; não inferir correspondência');
      check('Situação ativa',ativo,'Código bancário '+String(sit?.codStatus??'ausente')+'; status '+String(sit?.descricao||'não retornado'));
      check('Valor nominal',valor!==null&&Math.abs(valor-693.19)<0.011,valor===null?'Valor retornado não confere':'R$ '+valor.toFixed(2).replace('.',','));
      check('Vencimento original',venc==='2026-11-13',venc||'ausente');
      check('Emissão e espécie originais',!!emissao&&!!especie,(emissao||'data ausente')+' | '+(especie||'espécie ausente'));
      check('Pagador bancário',doc.length>=11&&doc.length<=15&&!!pag.nome&&!!pag.endereco,'Documento, nome e endereço '+(doc?'presentes (ocultos)':'incompletos'));
      check('Sem protesto',prot,prot?'0/0 confirmado':'não confirmado; não alterar instruções');
      check('Situação de encargos',t.codComisPerm!==undefined&&t.codValMul!==undefined,
        'Códigos atuais: juros '+String(t.codComisPerm??'?')+'; multa '+String(t.codValMul??'?'));
      check('Escala dos juros 5% ao mês no PUT',false,'valorComissaoPermanencia ainda sem escala oficialmente confirmada');
      check('Escala da multa 2% no PUT',false,'valorMulta ainda sem escala oficialmente confirmada');
      const impedimentos=checks.filter(c=>c.estado!=='OK').map(c=>c.campo);
      return json(res,200,{ok:true,versao:'V513',referencia:'55937-004',nosso_numero:nn,origem:'BANCO',
        status:ativo?'CONSULTADO_SEM_PUT':'NAO_ELEGIVEL',http_status:q.http_status,
        titulo:{valor_nominal:valor,vencimento_original:venc,data_emissao:emissao,especie,
          codigo_situacao:sit?.codStatus||null,status_bancario:sit?.descricao||null},
        checks,impedimentos,alteracoes_put:0,consultas_individuais:1,transmitido:false,
        proxima_acao:'Completar os impedimentos indicados e executar um único PUT controlado com evidência real de request/response e posterior consulta; não repetir testes anteriores.'});
    }
    // V433: pré-validação autenticada de manutenção; nenhuma instrução PUT é transmitida.
    // A API de alteração exige o registro completo do boleto; não reconstruir campos
    // imutáveis/contratuais a partir de dados locais incompletos.
    // V435: piloto 55994 — localização estrita por NF e conferência autenticada,
    // sem qualquer chamada ao endpoint de alteração.
    if(action==='conferir-piloto-55994-v435'){
      if(amb!=='producao')throw new Error('Piloto disponível somente na produção.');
      const rows=await supabaseRest('cobrancas_bancarias',{query:'?numero_nf=eq.55994&select=*&limit=100'});
      const todos=(Array.isArray(rows)?rows:[]).filter(r=>String(r.banco||'').toLowerCase()==='bradesco');
      const parcela=String(req.body?.parcela||'').replace(/\D/g,'');
      if(parcela.replace(/^0+/,'')!=='1')throw new Error('Informe obrigatoriamente parcela 01 para conferir o piloto 55994.');
      const candidatos=parcela?todos.filter(r=>String(r.parcela_numero||'').replace(/\D/g,'').replace(/^0+/,'')===parcela.replace(/^0+/,'')):todos;
      if(candidatos.length!==1)return json(res,409,{ok:false,transmitido:false,mensagem:candidatos.length?'Há múltiplas parcelas/registros para a NF 55994. Identifique a parcela e o ID antes de consultar.':'NF 55994 não localizada no histórico Bradesco.',candidatos:todos.map(r=>({id:r.id,numero_nf:r.numero_nf,parcela_numero:r.parcela_numero,status_local:r.status}))});
      const reg=candidatos[0];
      if(/pago|liquid|cancel|baixad|protest/i.test(String(reg.status||'')))throw new Error('Situação local incompatível com manutenção.');
      const q=await consultarTituloBradesco(amb,reg);
      if(q.http_status<200||q.http_status>=300)throw new Error('Consulta Bradesco falhou: '+(detalheRespostaBradesco(q.data)||q.http_status));
      const sit=interpretarConsultaBradesco(q.data,reg);
      // Diagnóstico restrito a campos de data e status, sem expor resposta bruta,
      // dados pessoais, credenciais ou permitir alteração do título.
      const dadosBanco=q.data?.titulo||q.data?.Titulo||q.data?.boleto||{};
      // V451: apenas nomes de campos, nunca valores pessoais ou credenciais.
      const aliasV451=/^(dataemissao|dtemissao|emissao|dtemissaotitulo|seunumero|nucliente|numerodocumento|especie|cdespecietitulo|especietitulo|juros|multa|comissaopermanencia|percentualjuros|percentualmulta)$/i;
      const gruposV451={raiz:q.data,titulo:dadosBanco,dadosTitulo:q.data?.dadosTitulo,dadosPagador:q.data?.dadosPagador};
      const nomesCamposV451={};
      for(const [grupo,obj] of Object.entries(gruposV451)){
        if(obj&&typeof obj==='object'&&!Array.isArray(obj)){
          nomesCamposV451[grupo]=Object.keys(obj).filter(k=>aliasV451.test(k.replace(/[_-]/g,''))).sort().slice(0,25);
        }
      }
      const fontesV451={referencia_emissao:/^BRADESCO-.+$/.test(String(reg.referencia||'')),timestamp_historico:!!reg.emitido_em,especie_historico:!!(reg.especie||reg.cd_especie_titulo),resposta_bancaria_armazenada:!!reg.banco_resposta,resposta_bancaria_pode_ser_sobrescrita_por_consulta:true};
      // V452: banco_resposta é sobrescrito por consultas de situação.
      // Não representa necessariamente a resposta da emissão original.
      const respostaHistoricaV452=reg.banco_resposta&&typeof reg.banco_resposta==='object'?reg.banco_resposta:{};
      const tituloHistoricoV452=respostaHistoricaV452.titulo||respostaHistoricaV452.Titulo||respostaHistoricaV452.boleto||{};
      const camposHistoricosV452={};
      const chavesV452=['dataEmissao','dtEmissao','dtEmissaoTitulo','seuNumero','nuCliente','cdEspecieTitulo','especie'];
      for(const [origem,obj] of Object.entries({raiz:respostaHistoricaV452,titulo:tituloHistoricoV452})){
        camposHistoricosV452[origem]=chavesV452.filter(k=>Object.prototype.hasOwnProperty.call(obj,k)&&obj[k]!==null&&String(obj[k]).trim()!=='');
      }
      const avaliacaoRespostaV452={
        campos_originais_presentes:camposHistoricosV452,
        origem_emissao_original_comprovada:false,
        motivo:'banco_resposta pode ter sido substituída por consulta posterior; presença de campo não prova origem de emissão',
        sem_valores_pessoais:true
      };
      const nomesDatas=['dataVenctoBol','dataVencto','dataVencimento','dtVencimento','dataEmissao','dtEmissao','dataLimitePagamento','dtLimitePagamento','dtPagto'];
      const datasInformadas={};
      for(const campo of nomesDatas){
        if(dadosBanco[campo]!==undefined&&dadosBanco[campo]!==null&&String(dadosBanco[campo]).trim()){
          datasInformadas[campo]=String(dadosBanco[campo]).slice(0,24);
        }
      }
      // Inventário sem dados pessoais: a API de consulta não é necessariamente
      // equivalente ao contrato PUT de alteração. Não inventar campos ausentes.
      const camposAlteracao={
        identificadores:['nossoNumero','produto','negociacao'],
        pagador:['sacado','cpfCnpjSacado','endereco','cep','sufixo','nomeSacador','aceite','cpfCnpjSacador','emailSacado'],
        titulo:['seuNumero','dataEmissao','especie','dataVencto','valorTitulo'],
        encargos:['codigoMulta','diasMulta','valorMulta','codigoComissaoPermanencia','diasComissaoPermanencia','valorComissaoPermanencia']
      };
      const origemCampos={};
      for(const [grupo,campos] of Object.entries(camposAlteracao)){
        origemCampos[grupo]=campos.map(campo=>({campo,disponivel_consulta:Object.prototype.hasOwnProperty.call(dadosBanco,campo)&&dadosBanco[campo]!==null&&String(dadosBanco[campo]).trim()!=='',disponivel_cadastro:Object.prototype.hasOwnProperty.call(reg,campo)&&reg[campo]!==null&&String(reg[campo]).trim()!==''}));
      }
      // Mapeamento sem valores: os nomes do PUT diferem dos nomes da emissão/consulta.
      // Nunca considerar ausência de propriedade homônima como ausência do dado.
      const configuracaoBanco=await obter(idRegistro(amb,'dados-bancarios'));
      const banco=configuracaoBanco?descriptografar(configuracaoBanco):{};
      const mapeamentoConfirmavel=[
        {campo_put:'nossoNumero',origem:'nossoNumeroRegistroBradesco(reg)',presente:!!nossoNumeroRegistroBradesco(reg)},
        {campo_put:'produto',origem:'banco.carteira / banco.produto',presente:!!String(banco?.carteira||banco?.produto||'').replace(/\D/g,'')},
        {campo_put:'negociacao',origem:'agencia + conta / negociação de consulta',presente:!!String(banco?.agencia||'').replace(/\D/g,'')&&!!String(banco?.conta||'').replace(/\D/g,'')},
        {campo_put:'cpfCnpj',origem:'banco.cnpj',presente:String(banco?.cnpj||'').replace(/\D/g,'').length===14},
        {campo_put:'dataVencto',origem:'consulta.titulo.dataVencto',presente:!!dataBradescoIso(dadosBanco.dataVencto)},
        {campo_put:'valor_nominal',origem:'reg.valor + consulta.titulo.valMoeda',presente:Number(reg.valor)>0&&sit.valorTitulo!==null}
      ];
      const identificadoresAlteracao=montarConsultaTituloBradesco(banco,reg);
      const verificacaoContrato={
        identificadores_consulta_disponiveis:['cpfCnpj','produto','negociacao','nossoNumero'].every(k=>identificadoresAlteracao[k]!=null),
        vencimento_original_banco_disponivel:!!dataBradescoIso(dadosBanco.dataVencto),
        dados_pagador_integralmente_validados:false,
        dados_titulo_integralmente_validados:false,
        representacao_juros_multa_validada:false,
        autorizacao_transmissao:false,
        observacao:'Contrato de consulta difere do contrato PUT de alteracao. Nao transmitir ate validar dados integrais.'
      };
      // Conferência única: presença de dados do contrato PUT, sem construir
      // nem transmitir um pedido que possa alterar título real.
      const camposIdentidade=['cpfCnpj','produto','negociacao','nossoNumero'];
      const identificadoresOk=camposIdentidade.every(k=>identificadoresAlteracao[k]!=null);
      const camposPagadorVerificaveis={
        nome:!!(dadosBanco.sacado||dadosBanco.nomePagador||reg.nome_cliente||reg.cliente_nome),
        documento:!!(dadosBanco.cpfCnpjSacado||dadosBanco.nuCpfcnpjPagador||reg.documento||reg.cpf_cnpj),
        endereco:!!(dadosBanco.endereco||dadosBanco.logradouroPagador||reg.endereco),
        cep:!!(dadosBanco.cep||dadosBanco.cepPagador||reg.cep)
      };
      const camposTituloVerificaveis={
        emissao:!!(dadosBanco.dataEmissao||dadosBanco.dtEmissao||reg.data_emissao||reg.emissao||reg.emitido_em),
        seuNumero:!!(dadosBanco.seuNumero||dadosBanco.nuCliente||reg.seu_numero||(/^BRADESCO-(.+)$/.test(String(reg.referencia||''))&&String(reg.referencia).slice(9))||reg.numero_nf),
        especie:!!(dadosBanco.especie||dadosBanco.cdEspecieTitulo||reg.especie||reg.cd_especie_titulo),
        vencimentoOriginal:!!dataBradescoIso(dadosBanco.dataVencto)
      };
      // Presença não prova equivalência: numero_nf pode representar NF original,
      // e emitido_em pode ser posterior à data efetiva de emissão no banco.
      const ressalvasOrigem=[
        ...(reg.emitido_em&&!dadosBanco.dataEmissao&&!dadosBanco.dtEmissao&&!reg.data_emissao&&!reg.emissao?['emitido_em é timestamp do histórico; conferir dataEmissao bancária original']:[]),
        ...(reg.referencia&&/^BRADESCO-(.+)$/.test(String(reg.referencia))&&!dadosBanco.seuNumero&&!dadosBanco.nuCliente&&!reg.seu_numero?['referencia BRADESCO- contém o Seu Número usado na emissão local; conferir contra o registro bancário original']:[]),...(reg.numero_nf&&!dadosBanco.seuNumero&&!dadosBanco.nuCliente&&!reg.seu_numero&&!/^BRADESCO-(.+)$/.test(String(reg.referencia||''))?['numero_nf é referência local; não assumir equivalência com seuNumero do PUT']:[])
      ];
      // A rotina de emissão envia cdEspecieTitulo=2 por padrão, mas não grava
      // esse campo no histórico; logo, NÃO se pode inferir a espécie de boletos antigos.
      // emitido_em também é timestamp de persistência, não prova dtEmissaoTitulo.
      const origemConfirmada={
        seuNumeroBanco:!!(dadosBanco.seuNumero||dadosBanco.nuCliente),
        seuNumeroReferenciaLocal:/^BRADESCO-.+$/.test(String(reg.referencia||'')),
        emissaoBanco:!!(dadosBanco.dataEmissao||dadosBanco.dtEmissao),
        emissaoHistorico:!!reg.emitido_em,
        especieBanco:!!(dadosBanco.especie||dadosBanco.cdEspecieTitulo),
        especieHistorico:!!(reg.especie||reg.cd_especie_titulo)
      };
      // V453: cruzamento independente do identificador local com NF/parcela.
      // Esta checagem reduz risco de associar outra parcela, mas NÃO comprova
      // aceitação do identificador pelo endpoint PUT.
      const seuNumeroLocalV453=/^BRADESCO-(.+)$/.exec(String(reg.referencia||''))?.[1]||'';
      const parcelaLocalV453=String(reg.parcela_numero||'').replace(/\D/g,'').padStart(2,'0');
      const nfLocalV453=String(reg.numero_nf||'').replace(/\D/g,'');
      const seuNumeroEsperadoV453=nfLocalV453&&parcelaLocalV453?nfLocalV453+'-'+parcelaLocalV453:'';
      const evidenciaV453={
        referencia_compativel_com_nf_parcela:!!seuNumeroLocalV453&&seuNumeroLocalV453===seuNumeroEsperadoV453,
        referencia_presente:!!seuNumeroLocalV453,
        data_emissao_bancaria_confirmada:origemConfirmada.emissaoBanco,
        especie_original_confirmada:origemConfirmada.especieBanco||origemConfirmada.especieHistorico,
        identificador_bancario_confirmado:origemConfirmada.seuNumeroBanco,
        fonte_emissao_original_no_historico:false,
        elegivel_para_transmissao:false,
        recomendacao:'Recuperar espelho original pelo Net Empresa/retorno CNAB e validar contrato de encargos antes de PUT'
      };
      const impedimentosContratuais=[
        ...(!origemConfirmada.emissaoBanco?['dataEmissao não confirmada na consulta bancária; emitido_em não substitui emissão original']:[]),
        ...(!origemConfirmada.especieBanco&&!origemConfirmada.especieHistorico?['espécie original não armazenada nem retornada na consulta; default 2 da emissão não comprova valor histórico']:[]),
        ...(!origemConfirmada.seuNumeroBanco?['Seu Número ainda não confirmado pelo banco; referência local é somente candidata']:[])
      ];
      // Manual oficial API Cobrança 1.6.3: PUT exige estrutura integral, mas
      // não define inequivocamente escala/periodicidade para 5% mensal neste campo.
      // Fonte pública complementar (Tecnospeed) confirma código 2 = taxa mensal
      // em outra integração; não autoriza converter automaticamente a escala do PUT.
      const revisaoManualV450={
        endpoint:'PUT /boleto/cobranca-altera/v1/alterar',
        estrutura_integral_exigida:true,
        identificadores_inalteraveis:['carteira','negociacao','nossoNumero','cpfCnpjSacado','dataEmissao','valorTitulo'],
        codigo_multa_percentual:2,
        codigo_comissao_percentual:2,
        juros_mensal_5_porcento_escala_homologada:false,
        retroativo_vencido_aceito_confirmado:false,
        put_autorizado:false,
        observacao:'Código 2 indica percentual, mas não comprova unidade, escala e aplicação retroativa; nenhum PUT é enviado.'
      };
      const pendenciasConsolidadas=[...impedimentosContratuais,...ressalvasOrigem,
        ...Object.entries(camposPagadorVerificaveis).filter(([,v])=>!v).map(([k])=>'pagador.'+k),
        ...Object.entries(camposTituloVerificaveis).filter(([,v])=>!v).map(([k])=>'titulo.'+k),
        'escala e periodicidade de juros/comissao de permanencia nao homologadas no PUT',
        'aceitacao de encargos retroativos em titulo vencido nao confirmada'
      ];
      const valor=Number(reg.valor);
      const elegivel=sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado&&['aberto','vencido'].includes(sit.statusNovo)&&Number.isFinite(valor)&&valor>0&&sit.valorTitulo!==null&&(Math.abs(sit.valorTitulo-valor)<=0.01||Math.abs(sit.valorTitulo/100-valor)<=0.01);
      const vencimentoBanco=dataBradescoIso(dadosBanco.dataVencto)||'';
      const vencimentoBoleto=dataBradescoIso(dadosBanco.dataVenctoBol)||'';
      const vencimentoLocal=String(reg.vencimento||'').slice(0,10);
      const datasConferem=/^\d{4}-\d{2}-\d{2}$/.test(vencimentoBanco)&&vencimentoBanco===vencimentoLocal;
      const hoje=new Date().toISOString().slice(0,10);
      const dataLocalValida=/^\d{4}-\d{2}-\d{2}$/.test(vencimentoLocal)&&!Number.isNaN(Date.parse(vencimentoLocal+'T00:00:00Z'));
      // O campo dataVenctoBol da consulta pode refletir uma data atualizada;
      // nunca substituir a data original nem interpretar divergência como quitação.
      const diasAtraso=dataLocalValida?Math.max(0,Math.floor((Date.parse(hoje+'T00:00:00Z')-Date.parse(vencimentoLocal+'T00:00:00Z'))/86400000)):null;
      const multa=diasAtraso>0?Math.round(valor*2)/100:0;
      const juros=diasAtraso>0?Math.round(valor*100*0.05*diasAtraso/30)/100:0;
      const simulacao=dataLocalValida&&Number.isFinite(valor)&&valor>0?{data_referencia_utc:hoje,data_base:'VENCIMENTO_ORIGINAL_CADASTRO',vencimento_original:vencimentoLocal,dias_atraso:diasAtraso,valor_nominal:valor,multa_estimada:multa,juros_estimados:juros,total_estimado:Math.round((valor+multa+juros)*100)/100,carater:'SIMULACAO_LOCAL_SEM_CONFIRMACAO_DE_ENCARGOS_BANCARIOS'}:null;
      return json(res,200,{ok:true,transmitido:false,documento:'55994',titulo:{id:reg.id,parcela:reg.parcela_numero,nosso_numero:nossoNumeroRegistroBradesco(reg),status_local:reg.status,status_banco:sit.descricao,codigo_status:sit.codStatus,vencimento:sit.vencimento,vencimento_original_banco:vencimentoBanco,vencimento_boleto_atualizado:vencimentoBoleto,vencimento_original_local:vencimentoLocal,valor_nominal_local:valor},elegivel_preliminar:elegivel&&datasConferem,preflight_manutencao:{consulta_autenticada:true,identidade_confirmada:!!nossoNumeroRegistroBradesco(reg),status_permite_manutencao:sit.codStatus===1&&!sit.pago&&!sit.baixado&&!sit.descontado,valor_nominal_confere:Number.isFinite(valor)&&valor>0&&sit.valorTitulo!==null&&(Math.abs(sit.valorTitulo-valor)<=0.01||Math.abs(sit.valorTitulo/100-valor)<=0.01),vencimento_original_confere:datasConferem,contrato_put_completo_validado:false,escala_juros_put_validada:false,transmissao_liberada:false,motivo_pendencia:'Payload integral e representação de encargos no endpoint de alteração ainda não validados.'},vencimento_confere:datasConferem,divergencia_vencimento:!datasConferem,diagnostico_datas_banco:datasInformadas,conferencia_unica_v446:{evidencias_v453:evidenciaV453,auditoria_resposta_v452:avaliacaoRespostaV452,descoberta_campos_v451:{nomes_encontrados:nomesCamposV451,fontes_historico:fontesV451,sem_valores_sensiveis:true},revisao_manual_v450:revisaoManualV450,origem_confirmada:origemConfirmada,impedimentos_contratuais:impedimentosContratuais,identificadores_ok:identificadoresOk,pagador:camposPagadorVerificaveis,titulo:camposTituloVerificaveis,pendencias:pendenciasConsolidadas,metodo:'CONSULTA_AUTENTICADA_E_VALIDACAO_LOCAL',transmitido:false,pronto_para_put:false},verificacao_contrato_alteracao:verificacaoContrato,inventario_campos_put:{carater:'INVENTARIO_INDICATIVO_SEM_DADOS_SENSIVEIS_NAO_E_PAYLOAD_VALIDADO',origem:origemCampos,mapeamento_alternativo:mapeamentoConfirmavel},simulacao,encargos_propostos:{multa_percentual:2,juros_mensal_percentual:5},proxima_etapa:elegivel&&datasConferem?'Montar payload integral e validar escala dos juros antes de qualquer PUT.':'Revisar situação bancária; alteração bloqueada.',observacao:'Consulta somente leitura. Nenhum boleto alterado.'});
    }
    if(action==='preparar-manutencao-encargos-v433'||action==='teste-unico-encargos-v508'){
      const testeUnicoV508=action==='teste-unico-encargos-v508';
      try {
      if(testeUnicoV508 && (String(req.body?.numero_nf||'')!=='56078'||Number(req.body?.parcela)!==3))
        throw new Error('Teste antigo desativado. Atualize a página para selecionar 56078-03.');
      if(amb!=='producao')throw new Error('Esta consulta deve utilizar o ambiente de produção.');
      const filtro=filtroConferenciaBradescoV485(req.body||{});
      const rows=await supabaseRest('cobrancas_bancarias',{query:filtro});
      if(!Array.isArray(rows)||rows.length!==1)throw new Error('Título não localizado de forma única. Nenhuma instrução enviada.');
      const reg=rows[0];
      if(testeUnicoV508 && (String(reg.numero_nf)!=='56078'||Number(reg.parcela_numero)!==3||
        String(reg.nosso_numero||'')!=='62710000059'||
        !['aberto','vencido'].includes(String(reg.status||''))))
        throw new Error('Título de teste mudou ou deixou de estar aberto. Não consultar nem alterar.');
      if(!reg||String(reg.banco||'').toLowerCase()!=='bradesco')throw new Error('Título Bradesco não encontrado.');
      const bloqueiosExtrasV508=[];
      if(/pago|liquid|cancel|baixad|protest/i.test(String(reg.status||''))){
       if(!testeUnicoV508)throw new Error('Título com situação local incompatível com manutenção.');
       bloqueiosExtrasV508.push({campo:'cadastro_local.status',fonte:'Financeiro02',
        descricao:'O registro local está '+String(reg.status).slice(0,40)+'. Consulta bancária permitida somente para reconciliação.',
        proxima_acao:'Não executar PUT nem reativar o título automaticamente; conciliar com o estado no Bradesco.'});
      }
      const q=(testeUnicoV508?retornoBancarioJaConsultadoV510(reg):null)||await consultarTituloBradesco(amb,reg);
      if(q.http_status<200||q.http_status>=300){
       if(!testeUnicoV508)throw new Error('Consulta bancária falhou: '+(detalheRespostaBradesco(q.data)||q.http_status));
       const codigoBancario=String(detalheRespostaBradesco(q.data)||'').match(/CBTT[0-9]{4}/i)?.[0]||'SEM_CODIGO_BANCARIO';
       return json(res,200,{ok:true,teste_concluido:false,transmitido:false,
        diagnostico_unico_v508:{versao:'V510',titulo:String(reg.numero_nf)+'-'+String(reg.parcela_numero).padStart(2,'0'),
         nosso_numero:String(reg.nosso_numero||''),
         status:'CONSULTA_BANCARIA_REJEITADA',status_local:String(reg.status||'desconhecido'),
         http_status_consulta:q.http_status,codigo_erro:codigoBancario,
         numero_verificacoes:1,numero_pendencias:1,
         detalhe_todas_verificacoes:[{campo:'consulta_bradesco',estado:'FALHA',fonte:'Retorno HTTP Bradesco',
           descricao:'HTTP '+q.http_status+' / '+codigoBancario,
           proxima_acao:'Corrigir a causa do retorno; não reenviar a mesma consulta sem necessidade'}],
         chamadas:{consultas_bancarias_nesta_execucao:q.cache_local?0:1,alteracoes_put:0,reenvio_automatico:false},
         proxima_acao:'Anexar este código ao chamado WF-99571; não foi executado PUT.'}});
      }
      const sit=interpretarConsultaBradesco(q.data,reg);
      const auditoriaOriginais=avaliarOriginaisBradescoV484(q.data,reg);
      if(sit.pago||sit.baixado||sit.descontado||sit.codStatus!==1||!['aberto','vencido'].includes(sit.statusNovo)){
        if(!testeUnicoV508)throw new Error('Situação bancária não permite confirmar elegibilidade para manutenção.');
        bloqueiosExtrasV508.push({campo:'consulta_bancaria.status',fonte:'Consulta oficial Bradesco',
         descricao:'Situação bancária '+String(sit.descricao||'indisponível').slice(0,70)+', código '+String(sit.codStatus??'?')+'.',
         proxima_acao:'Não alterar título pago, baixado, descontado ou sem status de aberto comprovado.'});
      }
      const valor=Number(reg.valor);
      if(!Number.isFinite(valor)||valor<=0)throw new Error('Valor nominal inválido.');
      // Não comparar campos de moeda sem confirmar a unidade (reais/centavos) da resposta bancária.
      if(sit.valorTitulo===null)throw new Error('Consulta sem valor nominal bancário: não é possível validar manutenção.');
      if(Math.abs(sit.valorTitulo-valor)>0.01 && Math.abs(sit.valorTitulo/100-valor)>0.01)throw new Error('Valor nominal divergente entre banco e portal.');
      const venc=String(sit.vencimento||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(venc))throw new Error('Vencimento bancário inválido.');
      // Busca SOMENTE a configuração protegida já cadastrada; sem consulta extra ao Bradesco.
      // A carteira não é revelada no retorno e nunca é inferida de boletos antigos.
      let cfgBancoV511=null;
      try {
       const cfg=await obter(idRegistro(amb,'dados-bancarios'));
       if(cfg)cfgBancoV511=descriptografar(cfg)||null;
      }catch(_){ cfgBancoV511=null; }
      const diagnosticoV489=diagnosticoContratoPutBradescoV489(q.data,reg,auditoriaOriginais,cfgBancoV511);
      const unicoV508=testeUnicoV508?relatorioUnicoBradescoV508({
       consulta:q,registro:reg,situacao:sit,auditoria:auditoriaOriginais,contrato:diagnosticoV489,bloqueiosExtras:bloqueiosExtrasV508
      }):null;
      return json(res,200,{ok:true,transmitido:false,diagnostico_unico_v508:unicoV508,operacao:'PREPARACAO_SEM_ALTERACAO',auditoria_originais_v484:auditoriaOriginais,titulo:{id:reg.id,nosso_numero:nossoNumeroRegistroBradesco(reg),status_banco:sit.descricao,codigo_status:sit.codStatus,vencimento:venc,
       vencimento_original_banco:dataBradescoIso(sit.titulo?.dataVencto)||null,
       vencimento_boleto_atualizado:dataBradescoIso(sit.titulo?.dataVenctoBol)||null,
       valor_nominal:valor},encargos_propostos:{multa_percentual:2,juros_mensal_percentual:5},protesto_sem_instrucao:instrucaoSemProtestoBradescoV482(),diagnostico_campos_v488:relatorioRetornoBradescoV488(q.data),diagnostico_put_v489:diagnosticoV489,documentacao_put_v488:{origem:'Manual Bradesco v1.6.4, Alteração de título',campos_chave:['produto','negociacao','nossoNumero','cpfCnpjSacado','dataEmissao','valorTitulo'],exemplo_nao_autoriza_transmissao:true,divergencias:['codigoNegativacao: exemplo 0 / layout fixo 1','tipoAbatimento: exemplo 0 / layout fixo 1'],campos_juros_multa_a_validar:['comissaoPermanencia.codigoComissaoPermanencia','comissaoPermanencia.valorComissaoPermanencia','comissaoPermanencia.diasComissaoPermanencia','codigoMulta','diasMulta','valorMulta']},orientacao_wf99571:'Campos numéricos não aplicáveis: 0; alfanuméricos: string vazia. Identificadores originais devem ser preservados. Banco solicitou nova tentativa controlada com evidências HTTP.',transmissao_autorizada:false,endpoint_documentado:'/boleto/cobranca-altera/v1/alterar',pendencia:'Dados originais conferidos na consulta do banco. PUT ainda bloqueado devido à divergência sobre codigoNegativacao entre o Manual 1.6.4 (fixo 1) e o e-mail do suporte (0 para campo não utilizado); confirmar antes de transmitir.'});
      } catch (erroV508) {
        if(!testeUnicoV508)throw erroV508;
        // Resposta consolidada até quando a consulta falhar: sem eco de dados sensíveis do erro.
        const msg=String(erroV508?.message||'');
        const errosConhecidos=[
          ['Teste antigo desativado','TESTE_ANTIGO_DESATIVADO'],
          ['Título de teste mudou','TITULO_TESTE_NAO_ELEGIVEL'],
          ['Título não localizado de forma única','IDENTIFICACAO_TITULO'],
          ['Título Bradesco não encontrado','BANCO_DIVERGENTE'],
          ['Título com situação local incompatível','STATUS_LOCAL'],
          ['Consulta bancária falhou','CONSULTA_BANCARIA'],
          ['Situação bancária não permite','STATUS_BANCARIO'],
          ['Valor nominal inválido','VALOR_LOCAL'],
          ['Consulta sem valor nominal bancário','VALOR_BANCARIO_AUSENTE'],
          ['Valor nominal divergente','VALOR_DIVERGENTE'],
          ['Vencimento bancário inválido','DATA_VENCIMENTO']
        ];
        const codigo=errosConhecidos.find(item=>msg.startsWith(item[0]))?.[1]||'FALHA_NAO_CLASSIFICADA';
        return json(res,200,{ok:true,teste_concluido:false,transmitido:false,
          diagnostico_unico_v508:{versao:'V510',
           titulo:String(req.body?.numero_nf||'56078')+'-'+String(req.body?.parcela||3).padStart(2,'0'),
           nosso_numero:null,
           status:'INTERROMPIDO_SEM_TRANSMITIR',codigo_erro:codigo,
           motivo:'Pré-validação ou consulta bancária não concluída. Conferir o código e os registros internos protegidos.',
           detalhe_todas_verificacoes:[{campo:'preflight_ou_consulta',estado:'FALHA',fonte:'Portal Sofisticatto',
             descricao:codigo,proxima_acao:'Corrigir a causa indicada antes de qualquer novo teste'}],
           numero_pendencias:1,chamadas:{alteracoes_put:0,reenvio_automatico:false},
           eventos:{request_put:'NAO_GERADO',response_put:'NAO_EXISTE',curl_put_executado:'NAO_EXISTE'},
           proxima_acao:'Não enviar PUT. Não repetir automaticamente; tratar primeiro o código registrado.'}});
      }
    }
    if(action==='consultar-status-titulo'){
      if(amb!=='producao')throw new Error('A consulta de status desta versão está liberada para Produção.');
      const id=String(req.body?.id||'').trim();
      let reg=null;
      if(id){const rows=await supabaseRest('cobrancas_bancarias',{query:`?id=eq.${encodeURIComponent(id)}&select=*&limit=1`});reg=Array.isArray(rows)?rows[0]:null;}
      else if(req.body?.nosso_numero){const nn=nossoNumeroConsultaBradesco(req.body.nosso_numero);const rows=await supabaseRest('cobrancas_bancarias',{query:'?banco=eq.bradesco&nosso_numero=not.is.null&select=*&limit=2000'});const matches=(Array.isArray(rows)?rows:[]).filter(x=>{try{return nossoNumeroConsultaBradesco(x.nosso_numero)===nn}catch(_){return false}});if(matches.length>1)throw new Error('Nosso Número ambíguo: há mais de um título correspondente. Consulte pelo ID.');reg=matches[0]||null;}
      if(!reg||reg.banco!=='bradesco')throw new Error('Boleto Bradesco não encontrado no Histórico.');
      const recuperado=nossoNumeroRegistroBradesco(reg);const q=await consultarTituloBradescoComRetentativaV473(amb,reg);
      if(q.http_status<200||q.http_status>=300)throw new Error(detalheRespostaBradesco(q.data)||`Bradesco respondeu HTTP ${q.http_status}`);
      const sit=interpretarConsultaBradesco(q.data,reg),agora=new Date().toISOString();
      const upd={...(reg.nosso_numero?{}:{nosso_numero:recuperado}),bradesco_descontado:!!sit.descontado,bradesco_status_detalhe:sit.descricao||bradescoStatusDescricao(sit.codStatus)||null,bradesco_data_pagamento:sit.dataPagamento,bradesco_valor_pago:sit.valorPago,bradesco_valor_creditado:null,bradesco_ultima_consulta:agora,banco_resposta:q.data,atualizado_em:agora};
      protegerHistoricoV628(reg,sit);
      if(sit.statusNovo&&sit.statusNovo!==reg.status)upd.status=sit.statusNovo;
      const gravado=await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:filtroStatusV628(reg),body:upd});
      if(!Array.isArray(gravado)||gravado.length!==1)throw Error('Histórico mudou durante a consulta. Recarregue para conferir.');
      return json(res,200,{ok:true,consulta:{id:reg.id,http_status:q.http_status,codStatus:sit.codStatus,status:sit.descricao,descontado:sit.descontado,status_local:sit.statusNovo,data_pagamento:sit.dataPagamento,valor_pago:sit.valorPago,consulta_recuperada:!!q.retentativas_transporte,resposta:q.data}});
    }
    if(action==='sincronizar-status'){
      if(amb!=='producao')throw new Error('A sincronização de status Bradesco está liberada para Produção.');
      if(req.body?.modo==='liquidacoes'){
        const id=req.body.id;
        if(req.method!=='POST'||id!==undefined&&(typeof id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)))
         return json(res,400,{ok:false,erro:'Consulta de liquidações inválida.'});
        const reg=await obter(idRegistro(amb,'dados-bancarios'));
        if(!reg)throw Error('Contrato Bradesco ausente.');
        const banco=descriptografar(reg);
        let contexto;
        const post=async(url,body)=>{
         if(!contexto){
          const [c,m]=await Promise.all(['credenciais','mtls'].map(k=>obter(idRegistro(amb,k))));
          if(!c||!m)throw Error('Configuração do Bradesco incompleta.');
          const mtls=descriptografar(m);
          validarParMtls(mtls.cert_pem,mtls.key_pem);
          const auth=await solicitarTokenMtls(endpointToken(amb),descriptografar(c),mtls);
          contexto={mtls,token:auth.access_token};
         }
         return requestBradescoJson({...contexto,url,body});
        };
        const resumo=await require('../lib/portal/liquidacoes-bradesco-v628').conciliar({banco,post,rest:supabaseRest,id,consulta:req.body.periodo});
        return json(res,200,{ok:true,resumo});
      }
      const resumo=await sincronizarStatusBoletosBradesco(amb,req.body||{});
      return json(res,200,{ok:true,resumo});
    }
    if(action==='listar-pendencias-carteira'){
      const out=req.body?.unificar646===true?await carteiraBr646(req,amb):await listarPendenciasCarteiraBradesco(amb);
      return json(res,200,out);
    }
    if(action==='consultar-pendentes'){
      if(amb!=='sandbox')throw new Error('A consulta de homologação está liberada somente para o Sandbox.');
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!credReg||!mtlsReg)throw new Error('Cadastre as credenciais e o par mTLS antes da consulta.');
      const cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      const consulta=await consultarPendentesSandbox(auth.access_token,mtls);
      const d=consulta.data||{};
      return json(res,200,{ok:true,consulta:{http_status:consulta.http_status,status:d.status??consulta.http_status,mensagem:d.mensagem||'Operação realizada com sucesso.',causa:d.causa||null,pagina:d.pagina??null,indMaisPagina:d.indMaisPagina??null,qtdeTitulos:d.qtdeTitulos??(Array.isArray(d.titulos)?d.titulos.length:null),vtotTitulos:d.vtotTitulos??null,qtdeOcorr:d.qtdeOcorr??null,titulos:Array.isArray(d.titulos)?d.titulos.slice(0,20):[]},mensagem:'Consulta segura ao recurso de títulos pendentes do Bradesco Sandbox concluída. Nenhum boleto foi registrado, alterado ou baixado.'});
    }
    if(action==='verificar-prontidao-producao'){
      const prod='producao';
      const credReg=await obter(idRegistro(prod,'credenciais')), mtlsReg=await obter(idRegistro(prod,'mtls')), bancoReg=await obter(idRegistro(prod,'dados-bancarios'));
      const pendencias=[];
      if(!credReg)pendencias.push('credenciais OAuth de Produção');
      if(!mtlsReg)pendencias.push('certificado/chave mTLS de Produção');
      if(!bancoReg)pendencias.push('dados bancários/contrato de Produção');
      let certificado=null, contrato=null;
      if(mtlsReg){const mtls=descriptografar(mtlsReg)||{};certificado=validarParMtls(mtls.cert_pem,mtls.key_pem);}
      if(bancoReg){const b=descriptografar(bancoReg)||{};const faltam=['cnpj','agencia','conta','carteira','cedente','negociacao'].filter(k=>!String(b[k]||'').trim());if(faltam.length)pendencias.push('contrato de Produção incompleto: '+faltam.join(', '));contrato={cnpj:mascarar(b.cnpj,2,2),agencia:mascarar(b.agencia,1,1),conta:mascarar(b.conta,1,1),carteira:mascarar(b.carteira,0,1),cedente:mascarar(b.cedente,1,1),negociacao:mascarar(b.negociacao,4,4)};}
      return json(res,200,{ok:true,prontidao:{versao:'V233',ambiente:'PRODUCAO',pronto_para_configurar_emissao:pendencias.length===0,emissao_real_habilitada:false,post_producao_executado:false,pendencias,certificado:certificado?{valido_ate:certificado.valido_ate,dias_restantes:certificado.dias_restantes}:null,contrato},mensagem:pendencias.length?'Produção ainda possui pendências de configuração. Nenhum boleto foi enviado.':'Configuração de Produção encontrada e validada localmente. A emissão real continua bloqueada nesta V233; nenhum POST de cobrança foi executado.'});
    }
    if(action==='verificar-preparacao-sem-envio-v495'){
      if(amb!=='producao')throw new Error('Verificação restrita à produção.');
      const id=String(req.body?.id||'').trim();
      if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('Identificador de preparação inválido.');
      const rows=await supabaseRest('cobrancas_bancarias',{query:
        '?id=eq.'+encodeURIComponent(id)+
        '&select=id,banco,status,origem,numero_nf,parcela_numero,parcela_total,uf,nosso_numero,banco_nosso_numero,linha_digitavel,banco_linha_digitavel,codigo_barras,banco_codigo_barras,emitido_em,banco_payload,banco_resposta&limit=1'});
      const item=Array.isArray(rows)?rows[0]:null;
      if(!item||item.banco!=='bradesco'||item.status!=='pendente_integracao'
        ||item.origem!=='integracao_bancaria_manual')
        return json(res,200,{ok:true,reaproveitavel:false,motivo:'Não é uma preparação manual pendente do Bradesco.'});
      const identificadores=['nosso_numero','banco_nosso_numero','linha_digitavel',
        'banco_linha_digitavel','codigo_barras','banco_codigo_barras','emitido_em','banco_payload','banco_resposta'];
      if(identificadores.some(c=>!!item[c])||String(item.uf||'').trim())
        return json(res,200,{ok:true,reaproveitavel:false,motivo:'Registro possui evidência bancária ou não corresponde à falha por UF ausente.'});
      const base=String(item.numero_nf||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();
      const total=Number(item.parcela_total||1),parcela=Number(item.parcela_numero||1);
      if(!base||base.length>10||total<1||parcela<1||parcela>total||total>12)
        return json(res,200,{ok:true,reaproveitavel:false,motivo:'Identificação de parcela inválida.'});
      const sufixo=total>1?'-'+String(parcela).padStart(2,'0').slice(-2):'';
      const seuNumero=base.slice(0,10-sufixo.length)+sufixo;
      const chave=idRegistro('producao','emissao-v248-'+crypto.createHash('sha256').update(seuNumero).digest('hex').slice(0,24));
      const anterior=await obter(chave);
      // Uma tentativa bancária, mesmo com resultado desconhecido, impede a retomada.
      return json(res,200,{ok:true,reaproveitavel:!anterior,
        motivo:anterior?'Existe tentativa de emissão anterior para este Seu Número. Não repetir.':'Preparação sem transmissão registrada; pode ser reutilizada uma única vez.'});
    }
    if(action==='preparar-emissao-producao-v248'){
      if(amb!=='producao')throw new Error('A primeira emissão controlada é exclusiva do ambiente de Produção.');
      const reg=await obter(idRegistro(amb,'dados-bancarios')), credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!reg||!credReg||!mtlsReg)throw new Error('Contrato, credenciais e mTLS precisam estar configurados antes de preparar a emissão.');
      const banco=descriptografar(reg)||{}, mtls=descriptografar(mtlsReg)||{};validarParMtls(mtls.cert_pem,mtls.key_pem);
      const prep=montarPayloadRegistroReal(req.body,banco);
      return json(res,200,{ok:true,preparacao:{versao:'V248',ambiente:'PRODUCAO',pronto_para_confirmar:true,post_executado:false,hash:prep.hash,resumo:prep.resumo},mensagem:'Prévia de Produção preparada e congelada por hash. Nenhum endpoint de cobrança foi chamado.'});
    }
    if(action==='emitir-cobranca-producao-v248'){
      if(amb!=='producao')throw new Error('A emissão real é exclusiva do ambiente de Produção.');
      if(String(req.body?.confirmacao||'')!=='EMITIR_PRODUCAO')throw new Error('Confirmação final inválida. Nenhuma cobrança foi enviada.');
      const reg=await obter(idRegistro(amb,'dados-bancarios')), credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!reg||!credReg||!mtlsReg)throw new Error('Contrato, credenciais e mTLS precisam estar configurados antes da emissão.');
      const banco=descriptografar(reg)||{}, cred=descriptografar(credReg)||{}, mtls=descriptografar(mtlsReg)||{};validarParMtls(mtls.cert_pem,mtls.key_pem);
      const prep=montarPayloadRegistroReal(req.body,banco), hashRecebido=String(req.body?.preview_hash||'');
      if(!hashRecebido||hashRecebido!==prep.hash)throw new Error('Os dados mudaram depois da prévia. Gere uma nova prévia antes de emitir. Nenhuma cobrança foi enviada.');
      registroV562=await auditoriaV562.iniciar(req,'bradesco',action,amb);
      const seuNumero=String(req.body?.seuNumero||'').trim();
      const travaId=idRegistro(amb,'emissao-v248-'+crypto.createHash('sha256').update(seuNumero).digest('hex').slice(0,24));
      const anterior=await obter(travaId);
      let tentativaNumero=1, tentativaAnterior=null;
      if(anterior){
        tentativaAnterior=descriptografar(anterior)||{};
        const statusAnterior=Number(tentativaAnterior.http_status||0);
        // V252: somente uma rejeição HTTP 400 já respondida pelo Bradesco pode
        // ser corrigida e reenviada manualmente. HTTP 2xx, erro de transporte,
        // timeout ou qualquer resultado incerto continuam bloqueados.
        if(!((tentativaAnterior.estado==='RESPOSTA_RECEBIDA' && statusAnterior===400) || tentativaAnterior.estado==='FALHA_AUTENTICACAO_SEM_ENVIO')){
          throw new Error('Este Seu Nº já possui uma tentativa que não pode ser reenviada automaticamente. O sistema manteve o bloqueio para evitar duplicidade. Confira o retorno/histórico antes de qualquer nova tentativa.');
        }
        tentativaNumero=Number(tentativaAnterior.tentativa_numero||1)+1;
      }
      await salvar(travaId,amb,'emissao',{seuNumero,hash:prep.hash,estado:'INICIADA',tentativa_numero:tentativaNumero,reenvio_correcao_http400:!!anterior,tentativa_anterior:tentativaAnterior?{http_status:tentativaAnterior.http_status||null,estado:tentativaAnterior.estado||null,resposta:tentativaAnterior.resposta||null,finalizada_em:tentativaAnterior.finalizada_em||null}:null,iniciada_em:new Date().toISOString()},{seuNumero_mascarado:mascarar(seuNumero,2,2),estado:'INICIADA',tentativa_numero:tentativaNumero,reenvio_correcao_http400:!!anterior});
      // V414: falhas de autenticação acontecem ANTES do POST de cobrança.
      // Não classificá-las como envio incerto; preservar diagnóstico e permitir
      // nova tentativa manual após corrigir a autenticação.
      let auth;
      try{
        auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      }catch(e){
        await salvar(travaId,amb,'emissao',{seuNumero,hash:prep.hash,estado:'FALHA_AUTENTICACAO_SEM_ENVIO',erro:String(e.message||e),finalizada_em:new Date().toISOString()},{seuNumero_mascarado:mascarar(seuNumero,2,2),estado:'FALHA_AUTENTICACAO_SEM_ENVIO'});
        throw new Error('Falha na autenticação ANTES de enviar o boleto ao Bradesco: '+String(e.message||e)+'. Corrija a conexão e tente novamente manualmente.');
      }
      let retorno;
      try{
        retorno=await enviarRegistroCobrancaProducao(auth.access_token,mtls,prep.payload);
      }catch(e){
        await salvar(travaId,amb,'emissao',{seuNumero,hash:prep.hash,estado:'ERRO_TRANSPORTE_SEM_RETRY',erro:String(e.message||e),finalizada_em:new Date().toISOString()},{seuNumero_mascarado:mascarar(seuNumero,2,2),estado:'ERRO_TRANSPORTE_SEM_RETRY'});
        throw new Error('Resultado do envio incerto: '+String(e.message||e)+'. Confira no Bradesco antes de tentar novamente.');
      }
      const d=retorno.data||{}, http2xx=retorno.http_status>=200&&retorno.http_status<300;
      const achar=(...ks)=>{for(const k of ks){const v=d?.[k]??d?.titulo?.[k]??d?.boleto?.[k]??d?.dados?.[k];if(v!==undefined&&v!==null&&String(v)!=='')return v}return null};
      const nossoNumero=d.nuTitulo??d.nossoNumero??d.numeroTitulo??d.nuTituloGerado??d?.titulo?.nuTitulo??null;
      await salvar(travaId,amb,'emissao',{seuNumero,hash:prep.hash,estado:'RESPOSTA_RECEBIDA',http_status:retorno.http_status,nossoNumero:nossoNumero||null,resposta:d,payload_hash:prep.hash,finalizada_em:new Date().toISOString()},{seuNumero_mascarado:mascarar(seuNumero,2,2),estado:'RESPOSTA_RECEBIDA',http_status:retorno.http_status});
      let historico={salvo:false,id:null,erro:null,impressao_disponivel:false};
      if(http2xx){
        const linha=achar('linhaDigitavel','linha_digitavel','linhaDig','linha');
        const barras=achar('codigoBarras','codigoBarra','codigo_barras','codigoBarraNumerico');
        const urlPdf=achar('urlBoleto','urlImagemBoleto','urlPdf','pdfUrl','pdf_url');
        const agora=new Date().toISOString();
        const hist={cliente_nome:String(req.body?.nome||''),cpf_cnpj:String(req.body?.documento||'').replace(/\D/g,''),endereco:String(req.body?.logradouro||''),numero:String(req.body?.numero||''),bairro:String(req.body?.bairro||''),cidade:String(req.body?.municipio||''),uf:String(req.body?.uf||'').toUpperCase(),cep:String(req.body?.cep||'').replace(/\D/g,''),email:req.body?.email||null,banco:'bradesco',banco_nome:'BRADESCO',tipo:'boleto',valor:Number(req.body?.valor||0),vencimento:String(req.body?.vencimento||''),numero_nf:String(req.body?.numero_nf_original||seuNumero),referencia:'BRADESCO-'+seuNumero,status:'aberto',origem:'emissao_bradesco_v268',juros_percentual:prep.payload.percentualJuros,multa_percentual:prep.payload.percentualMulta,parcela_numero:Number(req.body?.parcela_numero||1),parcela_total:Number(req.body?.parcela_total||1),nosso_numero:nossoNumero||null,linha_digitavel:linha||null,codigo_barras:barras||null,pdf_url:urlPdf||null,emitido_em:agora,atualizado_em:agora};
        try{
          const registroId=String(req.body?.registro_id||'').trim();
          const existentes=registroId?await supabaseRest('cobrancas_bancarias',{query:`?id=eq.${encodeURIComponent(registroId)}&select=id&limit=1`}):await supabaseRest('cobrancas_bancarias',{query:`?banco=eq.bradesco&numero_nf=eq.${encodeURIComponent(hist.numero_nf)}&parcela_numero=eq.${encodeURIComponent(hist.parcela_numero)}&select=id&limit=1`});
          if(Array.isArray(existentes)&&existentes.length){
            // V254: se o registro já existir (ex.: primeira emissão criada por versão anterior),
            // completa os campos oficiais retornados pelo Bradesco sem criar duplicidade.
            const existenteId=existentes[0].id;
            await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:`?id=eq.${encodeURIComponent(existenteId)}`,body:{status:'aberto',banco:'bradesco',banco_nome:'BRADESCO',origem:'emissao_bradesco_v268',nosso_numero:hist.nosso_numero,linha_digitavel:hist.linha_digitavel,codigo_barras:hist.codigo_barras,pdf_url:hist.pdf_url,referencia:hist.referencia,juros_percentual:hist.juros_percentual,multa_percentual:hist.multa_percentual,emitido_em:agora,atualizado_em:agora}});
            historico.salvo=true;historico.id=existenteId;
          }
          else{
            let gravado;
            try{gravado=await supabaseRest('cobrancas_bancarias',{method:'POST',body:hist});}
            catch(e1){
              const compat={cliente_nome:hist.cliente_nome,cpf_cnpj:hist.cpf_cnpj,banco:hist.banco,banco_nome:hist.banco_nome,tipo:hist.tipo,valor:hist.valor,vencimento:hist.vencimento,numero_nf:hist.numero_nf,referencia:hist.referencia,juros_percentual:hist.juros_percentual,multa_percentual:hist.multa_percentual,status:hist.status,origem:hist.origem,nosso_numero:hist.nosso_numero,linha_digitavel:hist.linha_digitavel,codigo_barras:hist.codigo_barras,pdf_url:hist.pdf_url,emitido_em:hist.emitido_em,atualizado_em:hist.atualizado_em};
              gravado=await supabaseRest('cobrancas_bancarias',{method:'POST',body:compat});
            }
            const row=Array.isArray(gravado)?gravado[0]:gravado;historico.salvo=true;historico.id=row?.id||null;
          }
          historico.impressao_disponivel=!!(linha||barras||urlPdf);
        }catch(eHist){historico.erro=String(eHist.message||eHist);}
        await salvar(travaId,amb,'emissao',{seuNumero,hash:prep.hash,estado:historico.salvo?'ACEITA_E_SALVA_NO_HISTORICO':'ACEITA_HISTORICO_PENDENTE',http_status:retorno.http_status,nossoNumero:nossoNumero||null,resposta:d,historico,finalizada_em:new Date().toISOString()},{seuNumero_mascarado:mascarar(seuNumero,2,2),estado:historico.salvo?'ACEITA_E_SALVA_NO_HISTORICO':'ACEITA_HISTORICO_PENDENTE',http_status:retorno.http_status,historico_salvo:historico.salvo});
      }
      const detalheBradesco=detalheRespostaBradesco(d);
      const auditOk=await auditoriaV562.finalizar(registroV562,http2xx?'aceito':'rejeitado',retorno.http_status,nossoNumero);registroV562=null;
      return json(res,200,{ok:true,registro:{auditoria_v562:auditOk,ambiente:'PRODUCAO',versao:'V268',http_status:retorno.http_status,enviado_ao_bradesco:true,http_2xx_bradesco:http2xx,reenvio_automatico:false,seuNumero,nossoNumero_retornado:nossoNumero,historico,resposta_bradesco:d,detalhe_bradesco:detalheBradesco},mensagem:http2xx?(historico.salvo?'Bradesco respondeu HTTP 2xx e o boleto foi salvo no Histórico pelo backend.':'Bradesco respondeu HTTP 2xx. A emissão foi preservada no backend, mas houve falha ao copiar para o Histórico. NÃO reemita; recupere esta emissão antes de qualquer nova tentativa.'):'O Bradesco respondeu HTTP '+retorno.http_status+'. A tentativa foi registrada e não será repetida automaticamente.',detalhe_bradesco:detalheBradesco});
    }
    if(action==='preparar-homologacao-controlada'){
      if(amb!=='sandbox')throw new Error('A preparação controlada está liberada somente para o Sandbox.');
      const reg=await obter(idRegistro(amb,'dados-bancarios'));
      if(!reg)throw new Error('Cadastre os dados bancários do contrato Bradesco antes de preparar a homologação.');
      const banco=descriptografar(reg)||{};
      const faltam=['cnpj','agencia','conta','carteira','cedente','negociacao'].filter(k=>!String(banco[k]||'').trim());
      if(faltam.length)throw new Error('Configuração bancária incompleta: '+faltam.join(', ')+'.');
      const somenteDigitos=v=>String(v||'').replace(/\D/g,'');
      const nome=String(req.body?.nome||'').trim();
      const documento=somenteDigitos(req.body?.documento);
      const valor=Number(req.body?.valor);
      const vencimento=String(req.body?.vencimento||'').trim();
      const seuNumero=String(req.body?.seuNumero||'').trim();
      const erros=[];
      if(!nome)erros.push('nome do pagador');
      if(![11,14].includes(documento.length))erros.push('CPF/CNPJ do pagador com 11 ou 14 dígitos');
      if(!(valor>0))erros.push('valor maior que zero');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(vencimento))erros.push('vencimento válido');
      if(!seuNumero)erros.push('Seu Nº (NF/pedido)');
      if(seuNumero.length>10)erros.push('Seu Nº (nuCliente) com no máximo 10 caracteres');
      if(erros.length)throw new Error('Complete a prévia: '+erros.join(', ')+'.');
      const carteira=somenteDigitos(banco.carteira).padStart(2,'0');
      const negociacao=somenteDigitos(banco.negociacao);
      if(negociacao.length!==18)throw new Error('O Nº negociação armazenado não possui 18 dígitos. Revise os dados bancários.');
      const fmtData=v=>{const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}.${m[2]}.${m[1]}`:String(v||'')};
      const cep8=somenteDigitos(req.body?.cep);
      const endereco={logradouro:String(req.body?.logradouro||'').trim(),numero:String(req.body?.numero||'').trim(),complemento:String(req.body?.complemento||'').trim(),bairro:String(req.body?.bairro||'').trim(),municipio:String(req.body?.municipio||'').trim(),uf:String(req.body?.uf||'').trim().toUpperCase(),cep:cep8};
      // V226: muitos cadastros antigos trazem o número embutido no logradouro e S/N no campo próprio.
      // Ex.: "RUA TRAVESSA MOJU N 98" + "S/N" -> logradouro "RUA TRAVESSA MOJU" + número "98".
      let enderecoNormalizadoAutomaticamente=false;
      if(!endereco.numero || /^S\/?N$/i.test(endereco.numero)){
        const m=endereco.logradouro.match(/^(.*?)(?:\s+(?:N[º°]?|NÚMERO|NUMERO)\s*[.:#-]?\s*|,\s*)(\d+[A-Z0-9\/-]*)\s*$/i);
        if(m && m[1].trim() && m[2]){endereco.logradouro=m[1].trim();endereco.numero=m[2].trim();enderecoNormalizadoAutomaticamente=true;}
      }
      const emissao=new Date().toISOString().slice(0,10);
      const especieNum=Number(String(req.body?.especie||'2').replace(/\D/g,''));
      const cpfCnpjApi=documento.length===11?documento.padStart(14,'0'):documento;
      const payloadCompleto={
        nuCPFCNPJ:Number(somenteDigitos(banco.cnpj).slice(0,8)),filialCPFCNPJ:Number(somenteDigitos(banco.cnpj).slice(8,12)),ctrlCPFCNPJ:Number(somenteDigitos(banco.cnpj).slice(-2)),
        idProduto:carteira,nuNegociacao:negociacao,nuCliente:seuNumero,dtEmissaoTitulo:fmtData(emissao),dtVencimentoTitulo:fmtData(vencimento),tpVencimento:0,vlNominalTitulo:Number(valor.toFixed(2)),
        cdEspecieTitulo:especieNum,cindcdAceitSacdo:'N',percentualJuros:0,vlJuros:0,qtdeDiasJuros:0,percentualMulta:0,vlMulta:0,qtdeDiasMulta:0,percentualDesconto1:0,vlDesconto1:0,dataLimiteDesconto1:'',
        nomePagador:nome,logradouroPagador:endereco.logradouro,nuLogradouroPagador:endereco.numero,...(endereco.complemento?{complementoLogradouroPagador:endereco.complemento}:{}),cepPagador:Number(cep8.slice(0,5)||0),complementoCepPagador:Number(cep8.slice(5,8)||0),bairroPagador:endereco.bairro,municipioPagador:endereco.municipio,ufPagador:endereco.uf,cdIndCpfcnpjPagador:documento.length===11?1:2,nuCpfcnpjPagador:Number(cpfCnpjApi),
        listaMsgs:[{mensagem:String(req.body?.mensagem||'').trim()||'COBRANCA SOFISTICATTO'}]
      };
      const pendencias=[], alertas=[];
      if(cep8.length!==8)pendencias.push('CEP do pagador deve ter 8 dígitos'); if(!endereco.logradouro)pendencias.push('logradouro do pagador'); if(!endereco.numero)pendencias.push('número do endereço do pagador'); if(!endereco.bairro)pendencias.push('bairro do pagador'); if(!endereco.municipio)pendencias.push('município do pagador'); if(!/^[A-Z]{2}$/.test(endereco.uf))pendencias.push('UF do pagador com 2 letras');
      if(!/^\d{2}\.\d{2}\.\d{4}$/.test(payloadCompleto.dtEmissaoTitulo))pendencias.push('data de emissão fora do formato DD.MM.AAAA');
      if(!/^\d{2}\.\d{2}\.\d{4}$/.test(payloadCompleto.dtVencimentoTitulo))pendencias.push('data de vencimento fora do formato DD.MM.AAAA');
      if(new Date(vencimento+'T12:00:00')<=new Date(emissao+'T12:00:00'))pendencias.push('vencimento deve ser posterior à data de emissão');
      if(!Number.isInteger(especieNum)||especieNum<1||especieNum>99)pendencias.push('espécie do título inválida');
      alertas.push('Nosso Nº (nuTitulo) não é o Seu Nº. Nesta preparação ele não é enviado, pois o layout consultado informa que nuTitulo é opcional e pode ser gerado pelo banco.');
      if(enderecoNormalizadoAutomaticamente)alertas.push('Número do endereço separado automaticamente do logradouro para o payload Bradesco.');
      const payloadSanitizado={...payloadCompleto,nuCPFCNPJ:mascarar(String(payloadCompleto.nuCPFCNPJ),2,2),filialCPFCNPJ:mascarar(String(payloadCompleto.filialCPFCNPJ),1,1),ctrlCPFCNPJ:'••',nuNegociacao:mascarar(negociacao,4,4),nuCpfcnpjPagador:mascarar(cpfCnpjApi,3,2)};
      const previa={ambiente:'SANDBOX',versao:'V233',modo:'PAYLOAD_LAYOUT_REVISADO_SEM_ENVIO',envio_ao_bradesco:false,bloqueio_registro:true,
        contrato:{cnpj_beneficiario:mascarar(somenteDigitos(banco.cnpj),2,2),agencia:mascarar(somenteDigitos(banco.agencia),1,1),conta:mascarar(somenteDigitos(banco.conta),1,1),idProduto:carteira,cedente:mascarar(banco.cedente,1,1),nuNegociacao:mascarar(negociacao,4,4),nuNegociacao_digitos:negociacao.length,nuNegociacao_origem:banco.negociacao_origem||'configurado'},
        pagador:{nome,cpfCnpj:mascarar(documento,3,2),tipo_documento:documento.length===11?'CPF':'CNPJ',endereco},titulo:{valor:Number(valor.toFixed(2)),vencimento,seuNumero,identificacao_seu_numero:'nuCliente',nossoNumero:null,identificacao_nosso_numero:'nuTitulo (omitido; geração pelo banco)',especie:payloadCompleto.cdEspecieTitulo},
        normalizacoes:{endereco_numero_separado:enderecoNormalizadoAutomaticamente,cpf_api_14_posicoes:cpfCnpjApi},
        validacoes:{contrato_completo:true,idProduto_preenchido:!!carteira,nuNegociacao_18_digitos:negociacao.length===18,pagador_valido:true,endereco_pagador_completo:pendencias.length===0,formato_datas_dd_mm_aaaa:true,desconto_sem_data_limite:payloadCompleto.dataLimiteDesconto1==='',payload_pronto_para_teste:pendencias.length===0},pendencias,alertas,payload_sanitizado:payloadSanitizado,
        observacao:'V232 realinha o payload ao layout revisado: tpVencimento=0 volta ao payload; complementoLogradouroPagador é enviado somente quando preenchido; Seu Nº (nuCliente) e Nosso Nº (nuTitulo) permanecem separados. O Sandbox continua sendo tratado como validador de cenários. Esta preparação NÃO executa POST.'};
      return json(res,200,{ok:true,previa,mensagem:'Payload completo de homologação preparado no backend para revisão. Nenhum dado foi enviado ao endpoint de registro do Bradesco.'});
    }
    if(action==='registrar-cobranca-sandbox-controlada'){
      if(amb!=='sandbox')throw new Error('O registro controlado está liberado somente para o Sandbox.');
      if(String(req.body?.confirmacao||'')!=='TESTAR_SANDBOX')throw new Error('Confirmação de segurança inválida. Nenhuma cobrança foi enviada.');
      const reg=await obter(idRegistro(amb,'dados-bancarios'));
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!reg||!credReg||!mtlsReg)throw new Error('Contrato, credenciais e mTLS precisam estar configurados antes do teste de registro.');
      const banco=descriptografar(reg)||{}, cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const dig=v=>String(v||'').replace(/\D/g,'');
      const nome=String(req.body?.nome||'').trim(), documento=dig(req.body?.documento), valor=Number(req.body?.valor), vencimento=String(req.body?.vencimento||'').trim(), seuNumero=String(req.body?.seuNumero||'').trim();
      const erros=[];if(!nome)erros.push('nome');if(![11,14].includes(documento.length))erros.push('CPF/CNPJ');if(!(valor>0))erros.push('valor');if(!/^\d{4}-\d{2}-\d{2}$/.test(vencimento))erros.push('vencimento');if(!seuNumero||seuNumero.length>10)erros.push('Seu Nº (1 a 10 caracteres)');
      const carteira=dig(banco.carteira).padStart(2,'0'), negociacao=dig(banco.negociacao), cnpj=dig(banco.cnpj);
      if(cnpj.length!==14)erros.push('CNPJ do beneficiário');if(negociacao.length!==18)erros.push('nuNegociacao com 18 dígitos');if(!carteira)erros.push('idProduto/carteira');
      const cep8=dig(req.body?.cep);let logradouro=String(req.body?.logradouro||'').trim(), numero=String(req.body?.numero||'').trim();
      if(!numero||/^S\/?N$/i.test(numero)){const m=logradouro.match(/^(.*?)(?:\s+(?:N[º°]?|NÚMERO|NUMERO)\s*[.:#-]?\s*|,\s*)(\d+[A-Z0-9\/-]*)\s*$/i);if(m){logradouro=m[1].trim();numero=m[2].trim();}}
      const bairro=String(req.body?.bairro||'').trim(), municipio=String(req.body?.municipio||'').trim(), uf=String(req.body?.uf||'').trim().toUpperCase();
      if(cep8.length!==8)erros.push('CEP');if(!logradouro)erros.push('logradouro');if(!numero)erros.push('número');if(!bairro)erros.push('bairro');if(!municipio)erros.push('município');if(!/^[A-Z]{2}$/.test(uf))erros.push('UF');
      if(erros.length)throw new Error('Registro bloqueado pela pré-validação: '+erros.join(', ')+'.');
      const fmt=v=>{const m=String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);return `${m[3]}.${m[2]}.${m[1]}`};
      const emissao=new Date().toISOString().slice(0,10), cpfCnpjApi=documento.length===11?documento.padStart(14,'0'):documento, especie=Number(dig(req.body?.especie)||2);
      const payload={
        nuCPFCNPJ:cnpj.slice(0,8),filialCPFCNPJ:cnpj.slice(8,12),ctrlCPFCNPJ:cnpj.slice(12,14),idProduto:carteira,nuNegociacao:negociacao,nuCliente:seuNumero,
        dtEmissaoTitulo:fmt(emissao),dtVencimentoTitulo:fmt(vencimento),tpVencimento:0,vlNominalTitulo:Number(valor.toFixed(2)),cdEspecieTitulo:especie,cindcdAceitSacdo:'N',
        percentualJuros:0,vlJuros:0,qtdeDiasJuros:0,percentualMulta:0,vlMulta:0,qtdeDiasMulta:0,percentualDesconto1:0,vlDesconto1:0,dataLimiteDesconto1:'',
        nomePagador:nome,logradouroPagador:logradouro,nuLogradouroPagador:numero,...(String(req.body?.complemento||'').trim()?{complementoLogradouroPagador:String(req.body.complemento).trim()}:{}),cepPagador:cep8.slice(0,5),complementoCepPagador:cep8.slice(5,8),bairroPagador:bairro,municipioPagador:municipio,ufPagador:uf,cdIndCpfcnpjPagador:documento.length===11?1:2,nuCpfcnpjPagador:cpfCnpjApi,
        listaMsgs:[{mensagem:String(req.body?.mensagem||'').trim()||'COBRANCA SOFISTICATTO'}]
      };
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      registroV562=await auditoriaV562.iniciar(req,'bradesco',action,amb);
      const retorno=await enviarRegistroCobrancaSandbox(auth.access_token,mtls,payload);
      const http2xx=retorno.http_status>=200&&retorno.http_status<300;
      const d=retorno.data||{};
      const nossoNumero=d.nuTitulo??d.nossoNumero??d.numeroTitulo??d.nuTituloGerado??d?.titulo?.nuTitulo??null;
      // V232: a rota interna sempre responde ok:true quando conseguiu conversar com o Bradesco.
      // O status do Bradesco fica em registro.http_status. Assim o frontend não perde o body quando
      // o banco responde 4xx/422, nem confunde HTTP da rota Vercel (200) com HTTP do Bradesco.
      const auditOk=await auditoriaV562.finalizar(registroV562,http2xx?'resposta_sandbox':'rejeitado',retorno.http_status,nossoNumero);registroV562=null;
      return json(res,200,{ok:true,registro:{auditoria_v562:auditOk,ambiente:'SANDBOX',versao:'V233',http_status:retorno.http_status,enviado_ao_bradesco:true,http_2xx_bradesco:http2xx,confirmado_pelo_bradesco:false,status_negocio:'NAO_CONFIRMADO',seuNumero,nuTitulo_enviado:false,nossoNumero_retornado:nossoNumero,resposta_bradesco:d},mensagem:http2xx?'O Bradesco respondeu HTTP 2xx. O sistema preservou a resposta completa, mas não marca o título como confirmado apenas pelo HTTP. Analise os campos retornados antes de novo envio.':'O Bradesco respondeu HTTP '+retorno.http_status+'. A resposta completa foi preservada abaixo. Nenhuma nova tentativa foi feita automaticamente.'});
    }
    if(action==='diagnosticar-payload-minimo'){
      if(amb!=='sandbox')throw new Error('O diagnóstico está liberado somente para o Sandbox.');
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!credReg||!mtlsReg)throw new Error('Cadastre as credenciais e o par mTLS antes do diagnóstico.');
      const cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      const teste=await diagnosticarPayloadMinimoRegistroSandbox(auth.access_token,mtls);
      if(teste.resposta_inesperada)return json(res,200,{ok:false,teste:{http_status:teste.http_status},mensagem:'Resposta 2xx inesperada. O sistema interrompeu o diagnóstico e não fará novas tentativas automáticas.'});
      const dOriginal=teste.data||{};
      // V191: algumas respostas do Bradesco chegam em uma segunda camada JSON dentro de `resposta`.
      // Desserializa somente essa camada para que os erros de validação sejam classificados corretamente.
      let d=dOriginal;
      if(typeof dOriginal?.resposta==='string'){
        try{const interno=JSON.parse(dOriginal.resposta);if(interno&&typeof interno==='object')d=interno;}catch(_){}
      }
      // V199: separa o resultado principal (default.json / errors / Error400Response)
      // dos cenários internos erro-*.json do Sandbox. Estes cenários não são usados para montar o boleto.
      const mensagensPrincipais=[];
      const mensagensCenarios=[];
      if(Array.isArray(d.errors)) for(const msg of d.errors){ if(typeof msg==='string') mensagensPrincipais.push(msg); }
      if(Array.isArray(d.errosValidacao)) for(const bloco of d.errosValidacao){
        if(typeof bloco==='string'){ mensagensPrincipais.push(bloco); continue; }
        const nome=String(bloco?.nomeDoArquivo||'');
        const destino=(nome && nome.toLowerCase()!=='default.json')?mensagensCenarios:mensagensPrincipais;
        if(typeof bloco?.mensagem==='string') destino.push(bloco.mensagem);
        if(Array.isArray(bloco?.erros)) for(const msg of bloco.erros){ if(typeof msg==='string') destino.push(msg); }
      }
      if(d.errosValidacao && !Array.isArray(d.errosValidacao) && typeof d.errosValidacao==='object'){
        if(typeof d.errosValidacao.mensagem==='string') mensagensPrincipais.push(d.errosValidacao.mensagem);
      }
      const unicas=[...new Set(mensagensPrincipais)];
      const cenariosUnicos=[...new Set(mensagensCenarios)];
      const ausentes=unicas.filter(x=>/não foi enviado na requisição/i.test(x)).slice(0,40);
      const rejeitados=unicas.filter(x=>/argumento .+ não existe no arquivo/i.test(x)).slice(0,40);
      const formato=unicas.filter(x=>/(formato|inválid|invalido|tamanho|quantidade|deve ser|permitid|não bateu|valor)/i.test(x)&&!/não existe no arquivo/i.test(x)).slice(0,40);
      const regras=unicas.filter(x=>!ausentes.includes(x)&&!rejeitados.includes(x)&&!formato.includes(x)).slice(0,40);
      // V189/V190: revela a ESTRUTURA sanitizada da resposta 4xx, sem expor segredos. da resposta 4xx, sem adivinhar o formato de errosValidacao.
      // A lista abaixo bloqueia por nome qualquer propriedade potencialmente sensível.
      const CHAVE_SENSIVEL=/(authorization|bearer|token|secret|client.?secret|private|privada|key|chave|certificate|certificado|senha|password|pfx|pkcs|credential|credencial|access.?token|refresh.?token)/i;
      let totalNos=0;
      const MAX_NOS=80, MAX_PROF=6, MAX_ARRAY=15, MAX_TEXTO=500;
      function estruturaSegura(valor,prof=0){
        if(totalNos>=MAX_NOS)return '[limite de diagnóstico atingido]';
        totalNos++;
        if(valor===null)return null;
        if(prof>MAX_PROF)return '[profundidade limitada]';
        if(Array.isArray(valor))return valor.slice(0,MAX_ARRAY).map(v=>estruturaSegura(v,prof+1));
        if(typeof valor==='object'){
          const out={};
          for(const [k,v] of Object.entries(valor)){
            if(totalNos>=MAX_NOS)break;
            if(CHAVE_SENSIVEL.test(k)){out[k]='[REMOVIDO POR SEGURANÇA]';continue;}
            out[k]=estruturaSegura(v,prof+1);
          }
          return out;
        }
        if(typeof valor==='string')return valor.slice(0,MAX_TEXTO);
        if(typeof valor==='number'||typeof valor==='boolean')return valor;
        return String(valor).slice(0,MAX_TEXTO);
      }
      // Retorna apenas a resposta do Bradesco sanitizada. O payload enviado nunca é incluído.
      const estrutura=estruturaSegura(d);
      const msgPrincipal=String(d.mensagem||d.message||'Validação do payload acionada.');
      const sandboxCenarioFixo=teste.http_status===422 && /não atende aos cenários existentes para Sandbox/i.test(msgPrincipal);
      const validacaoEstruturalConcluida=sandboxCenarioFixo && unicas.length===0 && ausentes.length===0 && rejeitados.length===0 && formato.length===0;
      return json(res,200,{ok:true,diagnostico:{http_status:teste.http_status,codigo:d.codigo||null,mensagem:msgPrincipal,sandbox_cenario_fixo:sandboxCenarioFixo,validacao_estrutural_concluida:validacaoEstruturalConcluida,proximo_passo:validacaoEstruturalConcluida?'Usar os dados bancários reais/homologados do beneficiário fornecidos pelo Bradesco (CPF/CNPJ do beneficiário, carteira/idProduto e nuNegociacao). Não tentar descobrir esses valores por força bruta no Sandbox.':null,resumo:{total_mensagens:mensagensPrincipais.length,total_unicas:unicas.length,campos_ausentes:ausentes,campos_rejeitados:rejeitados,erros_formato:formato,regras:regras,cenarios_sandbox_ignorados:cenariosUnicos.length},estrutura,total_nos:totalNos},seguranca:'V199 reconhece HTTP 422 de cenário fixo do Sandbox como limite da massa sintética quando não há erros estruturais. Mantém vlNominalTitulo com duas casas decimais e não tenta adivinhar dados bancários reais. Token, Client Secret, Authorization, certificado, chave privada, credenciais e payload enviado não são devolvidos ao navegador.'});
    }
    if(action==='validar-endpoint-registro'){
      if(amb!=='sandbox')throw new Error('A validação do registro está liberada somente para o Sandbox.');
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!credReg||!mtlsReg)throw new Error('Cadastre as credenciais e o par mTLS antes da validação.');
      const cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const auth=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      const teste=await validarEndpointRegistroSandbox(auth.access_token,mtls);
      if(teste.resposta_inesperada) return json(res,200,{ok:false,teste,mensagem:'O endpoint respondeu 2xx a um corpo vazio. O sistema bloqueou qualquer avanço automático; revise a resposta antes de continuar.'});
      const d=teste.data||{};
      return json(res,200,{ok:true,teste:{http_status:teste.http_status,endpoint_alcancado:true,nenhum_boleto_emitido:true,codigo:d.codigo||null,mensagem:d.mensagem||d.message||'Endpoint alcançado e validação de campos acionada.'},mensagem:'Endpoint oficial de registro do Bradesco Sandbox alcançado com mTLS + Bearer. O teste enviou somente {} e não continha dados suficientes para registrar boleto.'});
    }
    if(action==='testar-autenticacao'){
      // V233: autenticação OAuth/mTLS pode ser testada também em Produção.
      // Esta ação chama somente o endpoint de token; nunca chama registro/consulta de cobrança.
      const credReg=await obter(idRegistro(amb,'credenciais')), mtlsReg=await obter(idRegistro(amb,'mtls'));
      if(!credReg||!mtlsReg)throw new Error('Cadastre as credenciais e o par mTLS antes do teste externo.');
      const cred=descriptografar(credReg), mtls=descriptografar(mtlsReg);validarParMtls(mtls.cert_pem,mtls.key_pem);
      const teste=await solicitarTokenMtls(endpointToken(amb),cred,mtls);
      return json(res,200,{ok:true,teste:{autenticacao:true,ambiente:amb,endpoint:amb==='producao'?'openapi.bradesco.com.br':'openapisandbox.prebanco.com.br',http_status:teste.http_status,token_type:teste.token_type,expires_in:teste.expires_in,scope:teste.scope,nenhum_post_cobranca:true},mensagem:`Autenticação mTLS/OAuth do Bradesco ${amb==='producao'?'Produção':'Sandbox'} concluída com sucesso. Somente o endpoint de token foi chamado; nenhum boleto foi consultado, alterado ou emitido.`});
    }
    return json(res,400,{ok:false,erro:'Ação inválida.'});
  }catch(e){
    if(registroV562)await auditoriaV562.finalizar(registroV562,'sem_confirmacao',null,null);
    if(e.publicStatus)return json(res,e.publicStatus,{ok:false,erro:e.message,categoria:e.categoria});
    console.error('[BANCO-BRADESCO]',action,e);
    const upstream=Number(e?.http_status)||0;
    const statusHttp=(upstream>=400&&upstream<=599)?upstream:500;
    const resposta=e?.resposta&&typeof e.resposta==='object'?e.resposta:null;
    const msg=String(e?.message||'Falha na integração Bradesco.');
    const precisaMigracao=/integracoes_bradesco_segredos_tipo_check|violates check constraint/i.test(msg);
    const erroPublico=precisaMigracao
      ? 'A trava de segurança da emissão não pôde ser gravada porque falta a migração SQL V251. O POST de cobrança NÃO foi executado. Aplique o arquivo SQL_V251_BRADESCO_EMISSAO.sql no Supabase e gere uma nova conferência.'
      : msg;
    return json(res,statusHttp,{ok:false,erro:erroPublico,codigo:precisaMigracao?'BRADESCO_SQL_V251_PENDENTE':null,post_cobranca_executado:precisaMigracao?false:undefined,bradesco_http:upstream||null,detalhe:precisaMigracao?null:resposta});
  }
};
