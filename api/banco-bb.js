const conferenciaV627=require('../lib/portal/conferencia-v627');
const https=require('https');
const forge=require('node-forge');
const {exigirAdmin,supabaseRest,criptografar,descriptografar}=require('../lib/integracoes/_utils');
const {podeOperarEmissaoCobranca}=require('../lib/portal/permitir-emissao-cobranca');
const auditoriaV562=require('../lib/portal/auditoria-bancaria-v562');

const TABELA='integracoes_bancarias_segredos';
const TABELA_SEQUENCIAS='integracoes_bancarias_sequencias';
const TABELA_TITULOS='integracoes_bancarias_titulos';
const CNPJ_PADRAO='05451985000195';
const BB_SCOPE_COBRANCAS='cobrancas.boletos-info cobrancas.boletos-requisicao';
const BB_CONFIG_PRODUCAO=Object.freeze({numeroConvenio:'3054166',numeroCarteira:'17',numeroVariacaoCarteira:'027',codigoModalidade:1,agenciaBeneficiario:'03483',contaBeneficiario:'19039'});
// 34113 foi confirmado como registrado no BB em 11/09/2026.
// O próximo número seguro para o portal passa a ser 34114.
const BB_NOSSO_NUMERO_INICIAL=34114;
const normalizarAmb=v=>String(v||'producao').toLowerCase()==='teste'?'teste':'producao';
const soDigitos=v=>String(v||'').replace(/\D/g,'');
const tituloBbNormalizado=v=>texto(v,15).trim().toUpperCase();
function idTituloBb(amb,titulo){return `bb:${normalizarAmb(amb)}:${tituloBbNormalizado(titulo)}`}
async function obterReservaTituloBb(amb,titulo){
  const id=idTituloBb(amb,titulo);
  const rows=await supabaseRest(TABELA_TITULOS,{query:`?id=eq.${encodeURIComponent(id)}&select=*`});
  return Array.isArray(rows)?(rows[0]||null):null;
}
async function reservarTituloBbUnico(amb,entrada={}){
  const titulo=tituloBbNormalizado(entrada.numeroTituloBeneficiario);
  if(!titulo)throw new Error('Nº do Título / NF ausente.');
  const id=idTituloBb(amb,titulo);
  const agora=new Date().toISOString();
  const body={
    id,banco:'bb',ambiente:normalizarAmb(amb),numero_titulo:titulo,
    numero_nf:texto(entrada.numero_nf||'',50)||null,
    parcela_numero:Number(entrada.parcela_numero||1),
    parcela_total:Number(entrada.parcela_total||1),
    relatorio_id:entrada.relatorio_id?String(entrada.relatorio_id):null,
    status:'reservado',criado_em:agora,atualizado_em:agora
  };
  try{
    await supabaseRest(TABELA_TITULOS,{method:'POST',body});
    return body;
  }catch(e){
    const msg=String(e?.message||'');
    if(/does not exist|relation .*integracoes_bancarias_titulos|schema cache/i.test(msg)){
      throw new Error('A trava anti-duplicidade V175 ainda não foi instalada no Supabase. Execute o SQL V175 antes de emitir novos boletos.');
    }
    if(/duplicate|unique|already exists|violates unique constraint/i.test(msg)){
      let anterior=null;
      try{anterior=await obterReservaTituloBb(amb,titulo)}catch{}
      const nosso=anterior?.nosso_numero?` Nosso Número: ${anterior.nosso_numero}.`:'';
      const status=anterior?.status?` Status: ${anterior.status}.`:'';
      throw new Error(`EMISSÃO BLOQUEADA: o Nº do Título / NF ${titulo} já foi reservado ou emitido anteriormente.${nosso}${status} O sistema não enviou um novo boleto ao Banco do Brasil.`);
    }
    throw e;
  }
}
async function atualizarReservaTituloBb(id,campos={}){
  try{
    await supabaseRest(TABELA_TITULOS,{method:'PATCH',query:`?id=eq.${encodeURIComponent(id)}`,body:{...campos,atualizado_em:new Date().toISOString()}});
    return true;
  }catch(e){
    console.warn('[BANCO-BB V175] falha ao atualizar trava do título:',e.message);
    return false;
  }
}

function idRegistro(amb,tipo){return `bb:${amb}:${tipo}`}
function json(res,status,data){res.status(status).json(data)}
function pemCert(cert){return forge.pki.certificateToPem(cert).trim()+'\n'}
function nomeAttr(attrs,nome){const a=(attrs||[]).find(x=>x.name===nome||x.shortName===nome);return a?.value||''}
function nomeCert(cert){return nomeAttr(cert.subject.attributes,'commonName')||nomeAttr(cert.subject.attributes,'organizationName')||'Certificado'}
function mesmoDn(a,b){return a.attributes.length===b.attributes.length && a.attributes.every((x,i)=>x.type===b.attributes[i]?.type&&String(x.value)===String(b.attributes[i]?.value))}
function ehAutoAssinado(cert){return mesmoDn(cert.subject,cert.issuer)}
function extrairCnpj(cert){
  const attrs=cert.subject?.attributes||[];
  const esperado=soDigitos(process.env.BB_CNPJ||CNPJ_PADRAO);
  const extrair14=v=>{
    const texto=String(v||'');
    const achados=texto.match(/\d{14}/g)||[];
    return achados.map(soDigitos).find(x=>x.length===14)||'';
  };

  // ICP-Brasil: prioriza o identificador do TITULAR. Em certificados PJ,
  // o CNPJ costuma estar no CN (ex.: EMPRESA:05451985000195) e/ou no OID
  // 2.16.76.1.3.3. Não usamos o primeiro número de 14 dígitos de qualquer
  // atributo, pois outros campos podem pertencer à AC/AR e causar falso CNPJ.
  const cn=nomeAttr(attrs,'commonName');
  const cnpjCn=extrair14(cn);
  if(cnpjCn)return cnpjCn;

  const oidCnpj='2.16.76.1.3.3';
  const attrCnpj=attrs.find(a=>String(a.type||'')===oidCnpj);
  const cnpjOid=extrair14(attrCnpj?.value);
  if(cnpjOid)return cnpjOid;

  // Se o CNPJ esperado estiver explicitamente em algum atributo do subject,
  // ele é aceito como fallback seguro (somente subject do certificado folha).
  if(esperado&&attrs.some(a=>soDigitos(a.value).includes(esperado)))return esperado;

  // Último fallback: somente atributos de identidade do titular, nunca issuer.
  for(const nome of ['serialNumber','organizationName','organizationalUnitName']){
    const c=extrair14(nomeAttr(attrs,nome));
    if(c)return c;
  }
  return '';
}
function montarCadeia(certificados){
  if(!certificados.length)return [];
  let leaf=certificados.find(c=>!certificados.some(o=>o!==c&&mesmoDn(o.issuer,c.subject)))||certificados[0];
  const out=[leaf], usados=new Set([leaf]);
  while(!ehAutoAssinado(out[out.length-1])){
    const atual=out[out.length-1];
    const prox=certificados.find(c=>!usados.has(c)&&mesmoDn(atual.issuer,c.subject));
    if(!prox)break;
    out.push(prox);usados.add(prox);
  }
  for(const c of certificados)if(!usados.has(c))out.push(c);
  return out;
}
function parsePfx(base64,senha){
  const raw=Buffer.from(String(base64||''),'base64');
  if(!raw.length)throw new Error('Arquivo A1 vazio ou inválido.');
  if(raw.length>2_500_000)throw new Error('Arquivo A1 muito grande.');
  const asn1=forge.asn1.fromDer(forge.util.createBuffer(raw.toString('binary')));
  let p12;
  try{p12=forge.pkcs12.pkcs12FromAsn1(asn1,false,String(senha||''))}catch(e){throw new Error('Não foi possível abrir o A1. Confira a senha do certificado.')}
  const certBags=[
    ...(p12.getBags({bagType:forge.pki.oids.certBag})[forge.pki.oids.certBag]||[])
  ];
  const keyBags=[
    ...(p12.getBags({bagType:forge.pki.oids.pkcs8ShroudedKeyBag})[forge.pki.oids.pkcs8ShroudedKeyBag]||[]),
    ...(p12.getBags({bagType:forge.pki.oids.keyBag})[forge.pki.oids.keyBag]||[])
  ];
  const certs=certBags.map(b=>b.cert).filter(Boolean);
  if(!certs.length)throw new Error('O arquivo não contém certificado X.509.');
  if(!keyBags.length)throw new Error('O arquivo não contém a chave privada necessária ao mTLS.');
  const cadeia=montarCadeia(certs);
  const leaf=cadeia[0];
  const agora=new Date();
  const inicio=new Date(leaf.validity.notBefore), fim=new Date(leaf.validity.notAfter);
  if(agora<inicio)throw new Error(`O certificado ainda não é válido. Início: ${inicio.toLocaleDateString('pt-BR')}.`);
  if(agora>fim)throw new Error(`O certificado está vencido desde ${fim.toLocaleDateString('pt-BR')}.`);
  const cnpj=extrairCnpj(leaf);
  const esperado=soDigitos(process.env.BB_CNPJ||CNPJ_PADRAO);
  if(cnpj&&esperado&&cnpj!==esperado)throw new Error(`O A1 pertence ao CNPJ ${cnpj}, diferente do CNPJ configurado para a Sofisticatto.`);
  const dias=Math.ceil((fim-agora)/86400000);
  return {raw,leaf,cadeia,metadata:{cnpj:cnpj||esperado||'',titular:nomeCert(leaf),emissor:nomeAttr(leaf.issuer.attributes,'commonName')||nomeAttr(leaf.issuer.attributes,'organizationName')||'',valido_de:inicio.toISOString(),valido_ate:fim.toISOString(),dias_restantes:dias,quantidade_cadeia:cadeia.length,serial:leaf.serialNumber||''},pem:cadeia.map(pemCert).join('\n')};
}
async function obterRegistro(id){
  const r=await supabaseRest(TABELA,{query:`?id=eq.${encodeURIComponent(id)}&select=*`});
  return Array.isArray(r)?r[0]:null;
}
async function salvarRegistro(id,banco,amb,tipo,obj,metadata={}){
  const c=criptografar(obj);
  const atual=await obterRegistro(id);
  const body={id,banco,ambiente:amb,tipo,payload_criptografado:c.payload,iv:c.iv,auth_tag:c.tag,metadata,atualizado_em:new Date().toISOString()};
  if(atual) return supabaseRest(TABELA,{method:'PATCH',query:`?id=eq.${encodeURIComponent(id)}`,body});
  return supabaseRest(TABELA,{method:'POST',body});
}
async function statusAmbiente(amb){
  const cred=await obterRegistro(idRegistro(amb,'credenciais'));
  const cert=await obterRegistro(idRegistro(amb,'certificado'));
  const pend=await obterRegistro(idRegistro(amb,'certificado_pendente'));
  // Como a Cobranças v2 desta aplicação não exige mTLS, um A1 já validado
  // localmente pode ser exibido como armazenado mesmo se veio da V146 como "pendente".
  const certExibido=pend||cert;
  const meta=certExibido?.metadata||null;
  let dias=null, vencido=false;
  if(meta?.valido_ate){dias=Math.ceil((new Date(meta.valido_ate)-new Date())/86400000);vencido=dias<0}
  return {ambiente:amb,mtls_exigido:false,credenciais:{configuradas:!!cred,app_key:!!cred,client_id:!!cred,client_secret:!!cred,scopes:cred?.metadata?.scopes||BB_SCOPE_COBRANCAS},certificado:{configurado:!!certExibido,...(meta||{}),dias_restantes:dias,vencido,uso:'opcional'},certificado_pendente:{configurado:false}};
}
function getHttps({url,headers}){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    const req=https.request({hostname:u.hostname,port:443,path:u.pathname+u.search,method:'GET',headers,rejectUnauthorized:true,timeout:20000},res=>{
      const parts=[];res.on('data',d=>parts.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(parts).toString('utf8')}));
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao consultar a API do Banco do Brasil.')));
    req.on('error',reject);req.end();
  });
}
function requestHttps({url,headers={},body='',method='POST',pfx,passphrase}){
  return new Promise((resolve,reject)=>{
    const u=new URL(url);
    const req=https.request({hostname:u.hostname,port:443,path:u.pathname+u.search,method,headers,pfx,passphrase,rejectUnauthorized:true,timeout:20000},res=>{
      const parts=[];res.on('data',d=>parts.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(parts).toString('utf8')}));
    });
    req.on('timeout',()=>req.destroy(new Error('Tempo esgotado ao conectar ao Banco do Brasil.')));
    req.on('error',reject);if(body)req.write(body);req.end();
  });
}
function postHttps(o){return requestHttps({...o,method:'POST'})}

async function obterTokenOAuth(amb){
  const credReg=await obterRegistro(idRegistro(amb,'credenciais'));
  if(!credReg)throw new Error('Credenciais BB ainda não cadastradas neste ambiente.');
  const cred=descriptografar(credReg);
  const base=amb==='teste'?'https://oauth.hm.bb.com.br':'https://oauth.bb.com.br';
  const scopes=String(cred.scopes||BB_SCOPE_COBRANCAS).trim()||BB_SCOPE_COBRANCAS;
  const body=`grant_type=client_credentials&scope=${encodeURIComponent(scopes)}`;
  const auth=Buffer.from(`${cred.client_id}:${cred.client_secret}`,'utf8').toString('base64');
  const r=await postHttps({url:`${base}/oauth/token`,headers:{Authorization:`Basic ${auth}`,'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)},body});
  let data={};try{data=JSON.parse(r.text||'{}')}catch{data={raw:r.text}}
  if(r.status<200||r.status>=300)throw new Error(data.error_description||data.error||data.message||`BB OAuth HTTP ${r.status}`);
  if(!data.access_token)throw new Error('O BB não retornou access_token.');
  return {cred,token:data.access_token,expires_in:data.expires_in||null,scope:data.scope||scopes,status:r.status};
}
function dataBbHoje(){const d=new Date();return String(d.getDate()).padStart(2,'0')+'.'+String(d.getMonth()+1).padStart(2,'0')+'.'+d.getFullYear()}
async function testarApiCobrancas(amb,entrada={}){
  const agencia=soDigitos(entrada.agencia);
  const conta=soDigitos(entrada.conta);
  if(!agencia||!conta)throw new Error('Informe agência e conta do convênio BB para o teste de consulta.');
  const o=await obterTokenOAuth(amb);
  const base=amb==='teste'?'https://api.hm.bb.com.br':'https://api.bb.com.br';
  const q=new URLSearchParams({
    'gw-dev-app-key':o.cred.app_key,
    indicadorSituacao:'B',
    agenciaBeneficiario:agencia,
    contaBeneficiario:conta,
    dataInicioMovimento:dataBbHoje(),
    dataFimMovimento:dataBbHoje()
  });
  const r=await getHttps({url:`${base}/cobrancas/v2/boletos?${q.toString()}`,headers:{Authorization:`Bearer ${o.token}`,Accept:'application/json'}});
  let data={};try{data=JSON.parse(r.text||'{}')}catch{data={raw:r.text}}
  // 200 confirma a chamada. 204 também é aceito como consulta sem conteúdo.
  if(r.status!==200&&r.status!==204){
    const detalhe=data?.erros?.[0]?.mensagem||data?.mensagem||data?.message||data?.error_description||data?.error||`API Cobranças v2 HTTP ${r.status}`;
    throw new Error(detalhe);
  }
  const quantidade=Array.isArray(data?.boletos)?data.boletos.length:(Array.isArray(data?.listaBoletos)?data.listaBoletos.length:null);
  return {ok:true,status:r.status,endpoint:'/cobrancas/v2/boletos',metodo:'GET',somente_consulta:true,data:dataBbHoje(),quantidade};
}


function dataBb(v){
  const d=v?new Date(String(v).includes('T')?v:String(v)+'T12:00:00'):new Date();
  if(isNaN(d))throw new Error('Data inválida.');
  return String(d.getDate()).padStart(2,'0')+'.'+String(d.getMonth()+1).padStart(2,'0')+'.'+d.getFullYear();
}
function amanhaDaData(v){const d=new Date(String(v)+'T12:00:00');d.setDate(d.getDate()+1);return dataBb(d.toISOString())}
function texto(v,max){return String(v||'').trim().replace(/[\\\r\n]/g,' ').slice(0,max)}
function configBbProducao(){return {...BB_CONFIG_PRODUCAO}}
function montarNossoNumeroBb(sequencial){
  const seq=soDigitos(sequencial);
  if(seq.length!==10)throw new Error('Informe o sequencial do Nosso Número com exatamente 10 dígitos.');
  if(seq==='0000000000')throw new Error('O sequencial do Nosso Número não pode ser zero.');
  return '000'+BB_CONFIG_PRODUCAO.numeroConvenio+seq;
}
async function obterEstadoNossoNumero(amb){
  let r;
  try{
    r=await supabaseRest(TABELA_SEQUENCIAS,{query:`?banco=eq.bb&ambiente=eq.${encodeURIComponent(amb)}&chave=eq.nosso_numero&select=*`});
  }catch(e){
    if(/does not exist|relation|schema cache|Could not find/i.test(String(e.message||''))){
      throw new Error('Controle automático do Nosso Número ainda não foi criado. Execute o SQL V154_BB_NOSSO_NUMERO_ATOMICO.sql no Supabase antes de emitir outro boleto.');
    }
    throw e;
  }
  return Array.isArray(r)?r[0]:null;
}
async function obterProximoSequencialNossoNumero(amb){
  const reg=await obterEstadoNossoNumero(amb);
  if(!reg)throw new Error('Controle do Nosso Número não inicializado. Execute o SQL V154 no Supabase.');
  const n=Number.parseInt(reg.proximo_valor,10);
  if(!Number.isFinite(n)||n<BB_NOSSO_NUMERO_INICIAL)throw new Error('Sequencial automático do Nosso Número está inválido no Supabase.');
  return String(n).padStart(10,'0');
}
async function reservarNossoNumero(amb,sequencialEsperado,contexto={}){
  const esperado=soDigitos(sequencialEsperado);
  for(let tentativa=0;tentativa<4;tentativa++){
    const reg=await obterEstadoNossoNumero(amb);
    if(!reg)throw new Error('Controle do Nosso Número não inicializado. Execute o SQL V154 no Supabase.');
    const atualNum=Number.parseInt(reg.proximo_valor,10);
    if(!Number.isFinite(atualNum))throw new Error('Sequencial automático do Nosso Número está inválido no Supabase.');
    const atual=String(atualNum).padStart(10,'0');
    if(esperado&&esperado!==atual)throw new Error(`O próximo Nosso Número mudou para ${atual}. Gere a prévia novamente antes de emitir.`);
    const proximoNum=atualNum+1;
    const body={
      proximo_valor:proximoNum,
      ultimo_reservado:atualNum,
      ultimo_numero_titulo:texto(contexto.numeroTituloBeneficiario||'',15),
      ultima_reserva_em:new Date().toISOString(),
      atualizado_em:new Date().toISOString()
    };
    const q=`?banco=eq.bb&ambiente=eq.${encodeURIComponent(amb)}&chave=eq.nosso_numero&proximo_valor=eq.${atualNum}`;
    const alterados=await supabaseRest(TABELA_SEQUENCIAS,{method:'PATCH',query:q,body});
    if(Array.isArray(alterados)&&alterados.length===1){
      return {sequencial:atual,proximo:String(proximoNum).padStart(10,'0')};
    }
  }
  throw new Error('Outro usuário reservou o Nosso Número ao mesmo tempo. Gere a prévia novamente.');
}
async function marcarReservaEmitida(amb,sequencial,numeroTituloBeneficiario){
  const n=Number.parseInt(soDigitos(sequencial),10);
  if(!Number.isFinite(n))return false;
  try{
    await supabaseRest(TABELA_SEQUENCIAS,{method:'PATCH',query:`?banco=eq.bb&ambiente=eq.${encodeURIComponent(amb)}&chave=eq.nosso_numero`,body:{ultimo_emitido:n,ultimo_numero_titulo:texto(numeroTituloBeneficiario||'',15),ultimo_emitido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()}});
    return true;
  }catch(e){
    console.error('[BANCO-BB V154] boleto emitido, mas falhou ao marcar ultimo_emitido:',e);
    return false;
  }
}

// Mesmo contrato para emissão individual/piloto e para parcelas em massa.
// Banco do Brasil API Cobranças v2: tipo 2 = taxa percentual ao mês e multa percentual.
function percentualEncargoBbV482(valor,padrao,maximo,nome){
 const str=valor==null||String(valor).trim()===''?String(padrao):String(valor).trim().replace(',','.');
 const taxa=Number(str);
 if(!Number.isFinite(taxa)||taxa<0||taxa>maximo||!/^\d+(?:\.\d{1,4})?$/.test(str))
  throw new Error(nome+' inválido (0 até '+maximo+'%).');
 return Math.round(taxa*10000)/10000;
}
function encargosBbV482(entrada,vencimento){
 const juros=percentualEncargoBbV482(entrada?.jurosPercentual??entrada?.juros_percentual,5,100,'Juros ao mês');
 const multa=percentualEncargoBbV482(entrada?.multaPercentual??entrada?.multa_percentual,2,2,'Multa');
 return {jurosMora:juros>0?{tipo:2,porcentagem:juros}:{tipo:0},
         multa:multa>0?{tipo:2,data:amanhaDaData(vencimento),porcentagem:multa}:{tipo:0}};
}

async function prepararBoletoPiloto(amb,entrada={}){
  if(amb!=='producao')throw new Error('A emissão piloto desta tela está liberada somente em Produção.');
  const {numeroConvenio:convenio,numeroCarteira:carteira,numeroVariacaoCarteira:variacao,codigoModalidade:modalidade}=BB_CONFIG_PRODUCAO;
  const valor=Number(entrada.valorOriginal||0);
  const venc=String(entrada.dataVencimento||'');
  const doc=soDigitos(entrada.numeroInscricao), cep=soDigitos(entrada.cep);
  const nome=texto(entrada.nome,30), endereco=texto(entrada.endereco,30), bairro=texto(entrada.bairro,30), cidade=texto(entrada.cidade,30), uf=texto(entrada.uf,2).toUpperCase();
  if(convenio.length!==7||!carteira||!variacao)throw new Error('A configuração bancária oficial do BB está incompleta no servidor.');
  if(modalidade!==1)throw new Error('A configuração oficial desta integração deve permanecer na modalidade 1 (Simples).');
  if(!(valor>0))throw new Error('Informe um valor maior que zero.');
  if(!venc)throw new Error('Informe o vencimento.');
  if(![11,14].includes(doc.length))throw new Error('Informe CPF ou CNPJ válido do pagador.');
  if(!nome||!endereco||!bairro||!cidade||uf.length!==2||cep.length<7)throw new Error('Preencha nome, endereço, bairro, cidade, UF e CEP do pagador.');
  const tipoInscricao=doc.length===11?1:2;
  const atual=await obterProximoSequencialNossoNumero(amb);
  const solicitado=soDigitos(entrada.sequencialNossoNumero);
  if(solicitado && solicitado!==atual)throw new Error(`O Nosso Número foi atualizado por outra emissão. O próximo disponível agora é ${atual}. Gere a prévia novamente.`);
  const seq=atual;
  const nossoNumero=montarNossoNumeroBb(seq);
  const seuNumero=texto(entrada.numeroTituloBeneficiario,15).toUpperCase();
  if(!seuNumero)throw new Error('Informe o Nº do Título da cobrança. Use até 15 caracteres, por exemplo o número da NF ou do pedido.');
  const encargos=encargosBbV482(entrada,venc);
  const payload={
    numeroConvenio:Number(convenio),numeroCarteira:Number(carteira),numeroVariacaoCarteira:Number(variacao),codigoModalidade:modalidade,
    dataEmissao:dataBb(),dataVencimento:dataBb(venc),valorOriginal:Math.round(valor*100)/100,valorAbatimento:0,
    indicadorAceiteTituloVencido:'S',numeroDiasLimiteRecebimento:90,codigoAceite:'N',codigoTipoTitulo:2,descricaoTipoTitulo:'DUPLICATA MERCANTIL',
    indicadorPermissaoRecebimentoParcial:'N',numeroTituloBeneficiario:seuNumero,numeroTituloCliente:nossoNumero,
    mensagemBloquetoOcorrencia:'SOFISTICATTO COSMETICOS',desconto:{tipo:0},segundoDesconto:{tipo:0},terceiroDesconto:{tipo:0},
    ...encargos,
    pagador:{tipoInscricao,numeroInscricao:doc.replace(/^0+/,''),nome,endereco,bairro,cidade,cep:cep.replace(/^0+/,''),uf},
    indicadorPix:'N'
  };
  if(entrada.email)payload.email=texto(entrada.email,60);
  return {
    ok:true,
    configuracao:{numeroConvenio:convenio,numeroCarteira:carteira,numeroVariacaoCarteira:variacao,codigoModalidade:modalidade},
    sequencialNossoNumero:seq,
    numeroTituloCliente:nossoNumero,
    numeroTituloBeneficiario:seuNumero,
    resumo:{valorOriginal:payload.valorOriginal,dataVencimento:payload.dataVencimento,pagador:{tipoInscricao:payload.pagador.tipoInscricao,numeroInscricao:doc,nome:payload.pagador.nome,cidade:payload.pagador.cidade,uf:payload.pagador.uf},jurosMora:payload.jurosMora,multa:payload.multa,indicadorPermissaoRecebimentoParcial:payload.indicadorPermissaoRecebimentoParcial},
    payload
  };
}
function acharCampoBb(obj,chaves){
  const alvos=new Set(chaves.map(x=>String(x).toLowerCase()));
  const vistos=new Set();
  function rec(v){
    if(!v||typeof v!=='object'||vistos.has(v))return null;vistos.add(v);
    for(const [k,val] of Object.entries(v)){if(alvos.has(String(k).toLowerCase())&&val!==null&&val!==undefined&&String(val)!=='')return val;}
    for(const val of Object.values(v)){const r=rec(val);if(r!==null&&r!==undefined)return r;}
    return null;
  }
  return rec(obj);
}
async function consultarBoletoBb(amb,nossoNumero,oAuth=null){
  const o=oAuth||await obterTokenOAuth(amb);
  const base=amb==='teste'?'https://api.hm.bb.com.br':'https://api.bb.com.br';
  const nn=String(nossoNumero||'').replace(/\s+/g,'').trim();
  if(!/^\d{20}$/.test(nn))throw new Error('Consulta BB não executada: Nosso Número deve ter 20 dígitos. O registro local foi preservado.');
  const convenioConsulta=String(process.env.BB_CONVENIO||BB_CONFIG_PRODUCAO.numeroConvenio);
  const url=`${base}/cobrancas/v2/boletos/${encodeURIComponent(nn)}?numeroConvenio=${encodeURIComponent(convenioConsulta)}&gw-dev-app-key=${encodeURIComponent(o.cred.app_key)}`;
  // O portal oficial BB especifica Content-Type application/json no detalhamento.
  const r=await getHttps({url,headers:{Authorization:`Bearer ${o.token}`,Accept:'application/json','Content-Type':'application/json'}});
  let data={};try{data=JSON.parse(r.text||'{}')}catch{data={resposta_nao_json:true}}
  if(r.status<200||r.status>=300){
    const lista=Array.isArray(data?.erros)?data.erros:(Array.isArray(data?.errors)?data.errors:[]);
    const item=lista[0]||{};
    const mensagem=String(item.mensagem||item.message||item.descricao||data?.mensagem||data?.message||data?.erro||data?.error_description||'Resposta sem mensagem de erro detalhada').slice(0,200);
    const codigo=String(item.codigo||item.code||data?.codigo||'').slice(0,40);
    const ocorrencia=String(item.ocorrencia||data?.ocorrencia||'').slice(0,55);
    const detalhe=[`Consulta BB HTTP ${r.status}`,codigo?`código ${codigo}`:'',mensagem,ocorrencia?`ocorrência ${ocorrencia}`:''].filter(Boolean).join(' — ');
    const erro=new Error(detalhe);
    erro.http_status=r.status;
    erro.codigo_banco=codigo;
    // A rejeição do BB é um fato sobre esta CONSULTA, não prova que um
    // Nosso Número historicamente registrado deva ser modificado.
    if(r.status===400 && codigo==='4678420.1')erro.rejeicao_nosso_numero_bb=true;
    throw erro;
  }
  return {status:r.status,data};
}


function parseDataBbIso(v){
  const t=String(v||'').trim();
  if(!t)return null;
  let m=t.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if(m)return `${m[3]}-${m[2]}-${m[1]}`;
  m=t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m)return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}
function numeroBb(v){
  if(v===null||v===undefined||String(v).trim()==='')return null;
  const n=Number(v);
  return Number.isFinite(n)?n:null;
}
function interpretarSituacaoBoletoBb(dados={},registro={}){
  const codigoEstado=acharCampoBb(dados,['codigoEstadoTituloCobranca']);
  const estado=Number(codigoEstado);
  // Somente status documentados podem alterar o Histórico. HTTP 200 sem estado
  // confiável não significa que o boleto esteja em aberto.
  if(!Number.isInteger(estado)||![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,21,80].includes(estado)){
    throw new Error('BB não informou um código de situação reconhecido ('+String(codigoEstado??'ausente').slice(0,32)+'). Status local preservado.');
  }
  const modalidade=Number(acharCampoBb(dados,['codigoModalidadeTitulo','modalidadeCobranca'])||0);
  const valorPago=numeroBb(acharCampoBb(dados,['valorPagoSacado']));
  const valorCredito=numeroBb(acharCampoBb(dados,['valorCreditoCedente']));
  const valorDesconto=numeroBb(acharCampoBb(dados,['valorDescontoUtilizado']));
  const tipoLiquidacao=numeroBb(acharCampoBb(dados,['codigoTipoLiquidacao']));
  const dataCredito=parseDataBbIso(acharCampoBb(dados,['dataCreditoLiquidacao','dataCredito']));
  const pago=[6,10,11,12,16].includes(estado);
  const parcial=[18,19].includes(estado);
  const baixado=estado===7;
  const protestado=[5,9,13].includes(estado);
  const descontado=modalidade===6;
  // V289 — o estado oficial mais recente do BB tem prioridade sobre o status
  // local. O indicador de desconto continua independente do status principal.
  let statusNovo='aberto';
  if(pago){
    statusNovo='pago';
  }else if(baixado){
    statusNovo='cancelado';
  }else{
    // Pagamento parcial, protesto e demais estados não liquidados continuam
    // operacionais; o vencimento define Aberto x Vencido e o detalhe BB é
    // preservado separadamente para auditoria.
    const venc=String(registro?.vencimento||'');
    statusNovo=(venc && venc < new Date().toISOString().slice(0,10))?'vencido':'aberto';
  }
  let detalhe='Em aberto';
  if(pago)detalhe='Liquidado';
  else if(parcial)detalhe='Pago parcialmente';
  else if(baixado)detalhe='Baixado';
  else if(protestado)detalhe='Protestado';
  else if(estado===14)detalhe='Em liquidação';
  else if(estado===15||estado===21)detalhe='Pagamento agendado';
  else if(estado===17)detalhe='Cheque aguardando liquidação';
  else if(estado===80)detalhe='Em processamento';
  if(descontado)detalhe+=(detalhe?' • ':'')+'Descontado';
  return {
    statusNovo,estado,modalidade,descontado,pago,parcial,baixado,protestado,
    valorPago,valorCredito,valorDesconto,tipoLiquidacao,dataCredito,detalhe
  };
}

/* V472 — plano completo por IDs estáveis, leve em Supabase e sem novas tabelas. */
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

async function sincronizarStatusBoletosBb(amb,entrada={}){
  const modo=String(entrada.modo||'');
  if(modo==='planejar')return planoBancarioV625.planejar('bb',entrada,supabaseRest);
  const select='id,numero_nf,parcela_numero,parcela_total,valor,nosso_numero,banco,banco_nome,status,vencimento,bb_ultima_consulta,bb_codigo_estado,bb_modalidade,bb_descontado,bb_status_detalhe,bb_data_credito,bb_valor_pago,bb_valor_creditado,bb_valor_desconto_utilizado,bb_tipo_liquidacao,banco_resposta';
  let candidatos=[],idsSolicitados=[],percorridos_rotativo=0;
  if(modo==='lote'){
    idsSolicitados=idsSincronizacaoV472(entrada);
    const rows=await supabaseRest('cobrancas_bancarias',{query:`?banco=eq.bb&id=in.(${idsSolicitados.join(',')})&select=${select}&limit=25`});
    const mapa=new Map((rows||[]).map(r=>[String(r.id),r]));
    candidatos=idsSolicitados.map(id=>mapa.get(id)).filter(Boolean);
  }else if(entrada.id){
    const id=String(entrada.id);
    if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('ID do boleto BB inválido.');
    candidatos=await supabaseRest('cobrancas_bancarias',{query:`?id=eq.${encodeURIComponent(id)}&banco=eq.bb&select=${select}&limit=1`});
  }else{
    // Compatibilidade para abas antigas: consulta curta e rotativa.
    const limite=Math.max(1,Math.min(80,Number(entrada.limite||20)));
    const rotativo=entrada.rotativo===true;
    const offset=rotativo?Math.max(0,Math.min(20000,Number(entrada.offset||0))):0;
    const order=rotativo?'created_at.asc,id.asc':'bb_ultima_consulta.asc.nullsfirst';
    const rows=await supabaseRest('cobrancas_bancarias',{query:`?banco=eq.bb&nosso_numero=not.is.null&select=${select}&order=${order}&limit=${limite}&offset=${offset}`});
    candidatos=Array.isArray(rows)?rows:[];
    percorridos_rotativo=candidatos.length;
    if(rotativo)candidatos=candidatos.filter(x=>!planoBancarioV625.preservar('bb',x));
  }
  const resumo={percorridos_rotativo,consultados:0,concluidos:0,atualizados:0,sem_alteracao:0,novos_pagos:0,pagos:0,descontados:0,parciais:0,erros:[]};
  for(const id of idsSolicitados)if(!candidatos.some(c=>String(c.id)===id)){
    resumo.consultados++;
    resumo.erros.push({id,erro:'Registro não localizado na carteira BB. O plano foi preservado.'});
  }
  if(!candidatos.length)return resumo;
  const oauth=await obterTokenOAuth(amb);
  const agora=new Date().toISOString();
  const campos=['status','bb_codigo_estado','bb_modalidade','bb_descontado','bb_status_detalhe','bb_data_credito','bb_valor_pago','bb_valor_creditado','bb_valor_desconto_utilizado','bb_tipo_liquidacao'];
  const processar=async reg=>{
    try{
      const q=await consultarBoletoBb(amb,reg.nosso_numero,oauth);
      const sit=interpretarSituacaoBoletoBb(q.data,reg);
      const upd={
        status:sit.statusNovo||reg.status,
        bb_codigo_estado:sit.estado||null,
        bb_modalidade:sit.modalidade||null,
        bb_descontado:!!sit.descontado,
        bb_status_detalhe:sit.detalhe||null,
        bb_data_credito:sit.dataCredito||null,
        bb_valor_pago:sit.valorPago,
        bb_valor_creditado:sit.valorCredito,
        bb_valor_desconto_utilizado:sit.valorDesconto,
        bb_tipo_liquidacao:sit.tipoLiquidacao
      };
      const ev=conferenciaV627.evidenciaBB(q.data);
      if(entrada.id)resumo.encargosAtuais=ev;
      const anterior=reg.banco_resposta?.encargosBB;
      if(ev&&(ev.juros!==anterior?.juros||ev.multa!==anterior?.multa)&&
         (!reg.banco_resposta||typeof reg.banco_resposta==='object'&&!Array.isArray(reg.banco_resposta)))
        upd.banco_resposta={...reg.banco_resposta,encargosBB:ev};
      const mudou=!!upd.banco_resposta||alteracaoStatusV472(reg,upd,campos);
      if(mudou)await supabaseRest('cobrancas_bancarias',{method:'PATCH',query:`?id=eq.${encodeURIComponent(reg.id)}`,body:{...upd,bb_ultima_consulta:agora,atualizado_em:agora}});
      resumo.consultados++;resumo.concluidos++;
      if(mudou)resumo.atualizados++;else resumo.sem_alteracao++;
      if(sit.pago)resumo.pagos++;
    if(reg.status!=='pago'&&upd.status==='pago')resumo.novos_pagos++;
      if(sit.descontado)resumo.descontados++;
      if(sit.parcial)resumo.parciais++;
    }catch(e){
      resumo.consultados++;
      const rejeitado=!!e.rejeicao_nosso_numero_bb;
      resumo.erros.push({
        id:reg.id,numero_nf:reg.numero_nf||null,parcela_numero:reg.parcela_numero,parcela_total:reg.parcela_total,status_anterior:reg.status,nosso_numero:reg.nosso_numero||null,
        categoria:rejeitado?'BB_REJEITOU_DETALHAMENTO_NOSSO_NUMERO':'ERRO_CONSULTA',
        status_anterior:rejeitado?reg.status:null,
        ultima_consulta_confirmada:rejeitado?(reg.bb_ultima_consulta||null):null,
        erro:rejeitado
          ? 'BB HTTP 400, código 4678420.1: serviço recusou o Nosso Número nesta consulta. O número de 20 dígitos NÃO foi alterado. '+(reg.bb_ultima_consulta?'Último status bancário registrado em '+String(reg.bb_ultima_consulta).slice(0,10)+' permanece preservado.':'Não há consulta anterior registrada; situação pendente de conferência.')+' Consulte no canal oficial do BB se a rejeição persistir.'
          :texto(e.message,220)
      });
    }
  };
  for(let i=0;i<candidatos.length;i+=4)await Promise.all(candidatos.slice(i,i+4).map(processar));
  return resumo;
}

async function emitirBoletoPiloto(amb,entrada={}){
  conferenciaV627.validarEmissao(entrada,'bb');
  const preparoInicial=await prepararBoletoPiloto(amb,entrada);

  // V175: trava atômica do Nº do Título / NF ANTES de reservar Nosso Número e ANTES
  // de chamar a API do BB. Duas abas/usuários nunca conseguem emitir o mesmo título.
  const travaTitulo=await reservarTituloBbUnico(amb,{...entrada,numeroTituloBeneficiario:preparoInicial.numeroTituloBeneficiario});

  // V154: reserva o sequencial ATOMICAMENTE antes do POST ao BB.
  // Assim dois usuários nunca conseguem enviar o mesmo Nosso Número.
  // Se o BB rejeitar, o número reservado é pulado — mais seguro do que reutilizá-lo.
  let reserva;
  try{
    reserva=await reservarNossoNumero(amb,preparoInicial.sequencialNossoNumero,{numeroTituloBeneficiario:preparoInicial.numeroTituloBeneficiario});
  }catch(e){
    await atualizarReservaTituloBb(travaTitulo.id,{status:'erro_verificar',erro:texto(e.message,500)});
    throw e;
  }
  // A reserva já avançou o contador; o payload deve usar exatamente o reservado.
  const payload=preparoInicial.payload;
  const nossoNumero=preparoInicial.numeroTituloCliente;
  const seuNumero=preparoInicial.numeroTituloBeneficiario;
  const o=await obterTokenOAuth(amb), base='https://api.bb.com.br';
  const url=`${base}/cobrancas/v2/boletos?gw-dev-app-key=${encodeURIComponent(o.cred.app_key)}`;
  const body=JSON.stringify(payload);
  const r=await requestHttps({url,method:'POST',headers:{Authorization:`Bearer ${o.token}`,Accept:'application/json','Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},body});
  let data={};try{data=JSON.parse(r.text||'{}')}catch{data={raw:r.text}}
  if(r.status<200||r.status>=300){
    const detalhe=data?.erros?.[0]?.mensagem||data?.mensagem||data?.message||data?.error_description||data?.error||`API Cobranças v2 HTTP ${r.status}`;
    await atualizarReservaTituloBb(travaTitulo.id,{status:'rejeitado_bb',erro:texto(detalhe,500),nosso_numero:nossoNumero});
    const erro=new Error(`${detalhe} O Nº do Título ${seuNumero} ficou bloqueado por segurança até conferência, e o Nosso Número ${reserva.sequencial} não será reutilizado. Próximo: ${reserva.proximo}.`);
    erro.sequencialReservado=reserva.sequencial;
    throw erro;
  }

  // O BB já confirmou sucesso. Qualquer falha de auditoria daqui para frente NÃO transforma
  // uma emissão real em erro HTTP 500, evitando a dúvida que ocorreu com o título 55789.
  const auditoriaOk=await marcarReservaEmitida(amb,reserva.sequencial,seuNumero);
  const travaTituloOk=await atualizarReservaTituloBb(travaTitulo.id,{status:'emitido',nosso_numero:nossoNumero,emitido_em:new Date().toISOString(),erro:null});
  // A resposta do POST pode variar. Faz uma consulta imediata do título confirmado
  // para obter linha digitável/código de barras quando o POST não os trouxer.
  let consulta=null;
  try{consulta=await consultarBoletoBb(amb,nossoNumero,o)}catch(e){console.warn('[BANCO-BB V162] boleto emitido; consulta complementar falhou:',e.message)}
  const conjunto={post:data,consulta:consulta?.data||null};
  const linhaDigitavel=acharCampoBb(conjunto,['codigoLinhaDigitavel','linhaDigitavel','linha_digitavel','linhaDigitavelBoleto','numeroLinhaDigitavel']);
  const codigoBarraNumerico=acharCampoBb(conjunto,['codigoBarraNumerico','codigoBarras','codigoBarra','codigo_barras','numeroCodigoBarras']);
  const urlImagemBoleto=acharCampoBb(conjunto,['urlImagemBoleto','url_imagem_boleto','urlBoleto','linkBoleto']);
  const numeroBoletoBB=acharCampoBb(conjunto,['numero','numeroBoletoBB','numeroTituloCliente','nossoNumero'])||nossoNumero;
  return {
    ok:true,status:r.status,emitido:true,encargosRetornados:conferenciaV627.evidenciaBB(consulta?.data),numeroTituloCliente:nossoNumero,numeroTituloBeneficiario:seuNumero,
    numeroBoletoBB,linhaDigitavel:linhaDigitavel||null,codigoBarraNumerico:codigoBarraNumerico||null,urlImagemBoleto:urlImagemBoleto||null,
    sequencialReservado:reserva.sequencial,proximoSequencialNossoNumero:reserva.proximo,
    controleSequencial:{reservadoAntesDoEnvio:true,auditoriaConfirmada:auditoriaOk},
    travaTitulo:{numeroTituloBeneficiario:seuNumero,registradaAntesDoEnvio:true,auditoriaConfirmada:travaTituloOk},
    aviso:auditoriaOk?null:'Boleto emitido pelo BB, mas a marcação de auditoria local falhou. O próximo sequencial já ficou reservado com segurança.',
    data,consulta:consulta?.data||null
  };
}


// V294 — lista a carteira "Em ser" diretamente no BB. Somente leitura.
async function listarPendenciasCarteiraBb(amb,entrada={}){
  // V315: a carteira operacional usa a agência/conta configuradas no backend.
  // A entrada continua aceita para compatibilidade/diagnóstico, mas não é exigida do usuário Cobrança.
  const agencia=soDigitos(entrada.agencia||BB_CONFIG_PRODUCAO.agenciaBeneficiario),conta=String(Number(soDigitos(entrada.conta||BB_CONFIG_PRODUCAO.contaBeneficiario)||0));
  if(!agencia||!conta||conta==='0')throw new Error('Agência/conta beneficiária BB não configuradas no servidor.');
  const o=await obterTokenOAuth(amb),base=amb==='teste'?'https://api.hm.bb.com.br':'https://api.bb.com.br';
  // V300: volta à listagem "Em ser" que funcionou na V298. Não envia boletoVencido,
  // pois essa variação retornou HTTP 404 na aplicação BB em produção.
  // Vencido/a vencer é classificado localmente pela data oficial do título após a consulta individual.
  let indice='',todos=[],paginacaoCompleta=false;
  for(let pagina=0;pagina<10;pagina++){
    const q=new URLSearchParams({'gw-dev-app-key':o.cred.app_key,indicadorSituacao:'A',agenciaBeneficiario:agencia,contaBeneficiario:conta});
    if(indice)q.set('indice',indice);
    const r=await getHttps({url:`${base}/cobrancas/v2/boletos?${q.toString()}`,headers:{Authorization:`Bearer ${o.token}`,Accept:'application/json'}});
    let d={};try{d=JSON.parse(r.text||'{}')}catch{d={}}
    if(r.status!==200&&r.status!==204)throw new Error(d?.erros?.[0]?.mensagem||d?.mensagem||d?.message||`BB HTTP ${r.status}`);
    const arr=Array.isArray(d?.boletos)?d.boletos:(Array.isArray(d?.listaBoletos)?d.listaBoletos:[]);todos.push(...arr);
    const cont=String(d?.numeroUltimoRegistro||d?.numero_ultimo_registro||'').trim();
    const mais=String(d?.indicadorContinuidade||d?.indicador_continuidade||'').toUpperCase()==='S';
    if(!mais){paginacaoCompleta=true;break;}if(!cont)break;indice=cont;
  }
  // Proteção contra eventual repetição entre páginas.
  const mapaTodos=new Map();
  todos.forEach(t=>{const k=String(t.numeroBoletoBB||t.numeroTituloCliente||t.nossoNumero||JSON.stringify(t));if(!mapaTodos.has(k))mapaTodos.set(k,t);});
  todos=[...mapaTodos.values()];
  const agora=new Date(), hoje=`${agora.getFullYear()}-${String(agora.getMonth()+1).padStart(2,'0')}-${String(agora.getDate()).padStart(2,'0')}`;
  const iso=v=>{const x=String(v||'');let m=x.match(/^(\d{2})[.\/-](\d{2})[.\/-](\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:x.slice(0,10)};
  const baseTitulo=t=>{const venc=iso(t.dataVencimento||t.dataVencimentoTitulo||t.vencimento);return {nosso_numero:String(t.numeroBoletoBB||t.numeroTituloCliente||t.nossoNumero||''),seu_numero:String(t.numeroTituloBeneficiario||t.numeroTitulo||''),cliente:t.nomePagador||t.pagador?.nome||t.nomeSacado||'',cpf_cnpj:String(t.numeroCpfCnpjPagador||t.pagador?.numeroInscricao||t.cnpjPagador||t.cpfPagador||''),vencimento:venc,valor:Number(t.valorOriginal||t.valorTitulo||t.valor||0),status:venc&&venc<hoje?'vencido':'aberto',descontado:Number(t.codigoModalidadeTitulo||t.modalidadeCobranca||0)===6,origem:'banco'};};
  const titulos=todos.map(baseTitulo);
  // Evita até uma chamada por boleto quando a listagem oficial já trouxe
  // todos os identificadores necessários. Mantém consulta individual nos incompletos.
  const enriquecer=async x=>{if(!x.nosso_numero)return x;
    if(x.cliente&&x.cpf_cnpj&&x.seu_numero&&x.vencimento&&Number(x.valor)>0)return x;
    try{const q=await consultarBoletoBb(amb,x.nosso_numero,o),d=q?.data||{};const campo=(nomes)=>acharCampoBb(d,nomes);x.cliente=String(campo(['nomeSacadoCobranca','nomePagador','nomeSacado','nomeCliente'])||x.cliente||'');x.cpf_cnpj=String(campo(['numeroInscricaoSacadoCobranca','numeroCpfCnpjPagador','numeroInscricaoPagador','cpfCnpjPagador','cpfCnpj','cnpjPagador','cpfPagador'])||x.cpf_cnpj||'');x.seu_numero=String(campo(['numeroTituloCedenteCobranca','numeroTituloBeneficiario','numeroTitulo','seuNumero','numeroDocumento'])||x.seu_numero||'');x.vencimento=iso(campo(['dataVencimentoTituloCobranca','dataVencimento','dataVencimentoTitulo'])||x.vencimento);x.valor=Number(campo(['valorOriginalTituloCobranca','valorAtualTituloCobranca','valorOriginal','valorTitulo','valorOriginalTitulo'])||x.valor||0);x.status=x.vencimento&&x.vencimento<hoje?'vencido':'aberto';}catch(e){x.aviso_detalhe=String(e.message||e).slice(0,180);}return x;};
  for(let i=0;i<titulos.length;i+=5)await Promise.all(titulos.slice(i,i+5).map(enriquecer));
  const vencidos=titulos.filter(x=>x.status==='vencido').length;
  const aVencer=titulos.filter(x=>x.status==='aberto').length;
  return {ok:true,somente_leitura:true,quantidade:titulos.length,titulos,enriquecidos:true,paginacao_completa:paginacaoCompleta,avisos_detalhe:titulos.filter(x=>x.aviso_detalhe).length,resumo:{a_vencer:aVencer,vencidos,criterio:'classificacao_local_por_data_vencimento'}};
}

// V297 — diagnóstico somente leitura de um título externo BB.
// Retorna caminhos/campos da resposta oficial sem tokens, credenciais ou cabeçalhos.
function diagnosticoCamposBb(obj){
  const out=[];
  const sensivel=/token|secret|authorization|app[_-]?key|senha|password|cert|pfx/i;
  const rec=(v,path,depth)=>{
    if(depth>7||out.length>=300)return;
    if(v===null||v===undefined)return;
    if(Array.isArray(v)){v.slice(0,5).forEach((x,i)=>rec(x,`${path}[${i}]`,depth+1));return;}
    if(typeof v==='object'){for(const [k,x] of Object.entries(v)){if(sensivel.test(k))continue;rec(x,path?`${path}.${k}`:k,depth+1);}return;}
    if(typeof v==='string'||typeof v==='number'||typeof v==='boolean')out.push({campo:path,valor:String(v).slice(0,500)});
  };
  rec(obj,'',0);return out;
}
async function diagnosticarTituloExternoBb(amb,entrada={}){
  const nosso=String(entrada.nosso_numero||'').trim();
  if(!nosso)throw new Error('Informe o Nosso Número do título externo BB.');
  const q=await consultarBoletoBb(amb,nosso),d=q?.data||{};
  const campos=diagnosticoCamposBb(d);
  const candidatos=campos.filter(x=>/pagador|sacado|cliente|cpf|cnpj|inscri|beneficiario|titulo|documento|numero/i.test(x.campo));
  return {ok:true,somente_leitura:true,nosso_numero:nosso,http_status:q.status,total_campos:campos.length,candidatos,campos};
}

async function testarOAuth(amb){
  const credReg=await obterRegistro(idRegistro(amb,'credenciais'));
  if(!credReg)throw new Error('Credenciais BB ainda não cadastradas neste ambiente.');
  const cred=descriptografar(credReg);
  const base=amb==='teste'?'https://oauth.hm.bb.com.br':'https://oauth.bb.com.br';

  // Cobranças v2 exige escopos OAuth mesmo quando o campo foi salvo vazio.
  // Para esta aplicação o Portal Developers BB informou que mTLS não é exigido,
  // portanto o teste OAuth NÃO depende do A1 e não envia PFX na conexão.
  const scopes=String(cred.scopes||BB_SCOPE_COBRANCAS).trim()||BB_SCOPE_COBRANCAS;
  // O BB tem histórico de exigir separação RFC3986 (%20), e URLSearchParams usa '+'.
  // Montamos o payload explicitamente para garantir %20 entre múltiplos escopos.
  const body=`grant_type=client_credentials&scope=${encodeURIComponent(scopes)}`;
  const auth=Buffer.from(`${cred.client_id}:${cred.client_secret}`,'utf8').toString('base64');
  const r=await postHttps({url:`${base}/oauth/token`,headers:{Authorization:`Basic ${auth}`,'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)},body});
  let data={};try{data=JSON.parse(r.text||'{}')}catch{data={raw:r.text}}
  if(r.status<200||r.status>=300)throw new Error(data.error_description||data.error||data.message||`BB OAuth HTTP ${r.status}`);
  return {ok:true,status:r.status,token_recebido:!!data.access_token,expires_in:data.expires_in||null,scope:data.scope||scopes,mtls_exigido:false};
}

module.exports=async function(req,res){
  const action=String(req.query?.action||'status');
  const amb=normalizarAmb(req.query?.ambiente||req.body?.ambiente);
  const permitido=podeOperarEmissaoCobranca(req,'bb',action,amb);
  if(auditoriaV562.session(req)?.tipo==='banco'&&!permitido)return json(res,403,{ok:false,erro:'Perfil Banco: operação restrita.'});
  if(!permitido&&!exigirAdmin(req,res))return;
  let registroV562=null;
  try{
    if(action==='status')return json(res,200,{ok:true,...await statusAmbiente(amb)});
    if(action==='salvar-credenciais'){
      const atual=await obterRegistro(idRegistro(amb,'credenciais'));
      let anterior={};if(atual)anterior=descriptografar(atual);
      const app_key=String(req.body?.app_key||anterior.app_key||'').trim();
      const client_id=String(req.body?.client_id||anterior.client_id||'').trim();
      const client_secret=String(req.body?.client_secret||anterior.client_secret||'').trim();
      const scopes=String(req.body?.scopes??anterior.scopes??BB_SCOPE_COBRANCAS).trim()||BB_SCOPE_COBRANCAS;
      if(!app_key||!client_id||!client_secret)throw new Error('Informe App Key, Client ID e Client Secret na primeira configuração.');
      await salvarRegistro(idRegistro(amb,'credenciais'),'bb',amb,'credenciais',{app_key,client_id,client_secret,scopes},{scopes});
      return json(res,200,{ok:true,mensagem:'Credenciais salvas com criptografia no backend.'});
    }
    if(action==='atualizar-certificado'){
      const base64=String(req.body?.pfx_base64||'');const senha=String(req.body?.senha||'');
      if(!base64||!senha)throw new Error('Selecione o arquivo A1 e informe a senha.');
      const p=parsePfx(base64,senha);
      await salvarRegistro(idRegistro(amb,'certificado_pendente'),'bb',amb,'certificado_pendente',{pfx_base64:base64,senha,pem_cadeia:p.pem},{...p.metadata,nome_arquivo:String(req.body?.nome_arquivo||'certificado.pfx')});
      return json(res,200,{ok:true,mensagem:'A1 validado e armazenado com segurança. Para a Cobranças v2 desta aplicação, o Banco do Brasil não exige mTLS.',certificado:p.metadata});
    }
    if(action==='cadeia'){
      const certReg=(await obterRegistro(idRegistro(amb,'certificado_pendente')))||(await obterRegistro(idRegistro(amb,'certificado')));if(!certReg)throw new Error('Nenhum A1 cadastrado.');
      const cert=descriptografar(certReg);res.setHeader('Content-Type','application/x-pem-file; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="BB_CADEIA_${amb.toUpperCase()}.pem"`);return res.status(200).send(cert.pem_cadeia||'');
    }
    if(action==='testar'){
      const teste=await testarOAuth(amb);
      return json(res,200,{ok:true,teste});
    }
    if(action==='testar-api'){
      const teste=await testarApiCobrancas(amb,req.body||{});
      return json(res,200,{ok:true,teste});
    }
    if(action==='proximo-nosso-numero'){
      const sequencialNossoNumero=await obterProximoSequencialNossoNumero(amb);
      return json(res,200,{ok:true,sequencialNossoNumero});
    }
    if(action==='preparar-piloto'){
      const preparo=await prepararBoletoPiloto(amb,req.body||{});
      const {payload,...seguro}=preparo;
      return json(res,200,{ok:true,preparo:seguro});
    }
    if(action==='emitir-piloto'||action==='emitir-boleto'){
      registroV562=await auditoriaV562.iniciar(req,'bb',action,amb);
      const emissao=await emitirBoletoPiloto(amb,req.body||{});
      const auditOk=await auditoriaV562.finalizar(registroV562,'aceito',emissao.status,emissao.numeroTituloCliente);registroV562=null;
      return json(res,201,{ok:true,emissao:{...emissao,auditoria_v562:auditOk}});
    }
    if(action==='consultar-boleto'){
      const nosso=String(req.body?.nosso_numero||req.query?.nosso_numero||'').trim();
      const consulta=await consultarBoletoBb(amb,nosso);
      return json(res,200,{ok:true,consulta:consulta.data,status:consulta.status});
    }
    if(action==='verificar-titulo'){
      const titulo=tituloBbNormalizado(req.body?.numero_titulo||req.query?.numero_titulo||'');
      if(!titulo)throw new Error('Informe o Nº do Título / NF + parcela para verificar no BB.');
      const reserva=await obterReservaTituloBb(amb,titulo);
      if(!reserva)return json(res,200,{ok:true,encontrado:false,confirmado:false,titulo,motivo:'Nenhuma reserva/emissão encontrada no portal para este título.'});
      const nosso=String(reserva.nosso_numero||'').trim();
      if(String(reserva.status||'').toLowerCase()!=='emitido'||!nosso){
        return json(res,200,{ok:true,encontrado:true,confirmado:false,inconclusivo:true,titulo,reserva:{status:reserva.status||'reservado',nosso_numero:nosso||null},motivo:'O título foi reservado, mas não há confirmação local de emissão no BB. Não reemitir automaticamente.'});
      }
      const consulta=await consultarBoletoBb(amb,nosso);
      return json(res,200,{ok:true,encontrado:true,confirmado:true,titulo,nosso_numero:nosso,consulta:consulta.data,status_http:consulta.status});
    }
    if(action==='sincronizar-status'){
      const resumo=await sincronizarStatusBoletosBb(amb,req.body||{});
      return json(res,200,{ok:true,resumo});
    }
    if(action==='listar-pendencias-carteira'){
      const out=await listarPendenciasCarteiraBb(amb,req.body||{});
      return json(res,200,out);
    }
    if(action==='diagnosticar-titulo-externo'){
      const out=await diagnosticarTituloExternoBb(amb,req.body||{});
      return json(res,200,out);
    }
    return json(res,400,{ok:false,erro:'Ação inválida.'});
  }catch(e){if(registroV562)await auditoriaV562.finalizar(registroV562,'sem_confirmacao',null,null);if(e.publicStatus)return json(res,e.publicStatus,{ok:false,erro:e.message});console.error('[BANCO-BB V176]',action,e);return json(res,500,{ok:false,erro:e.message||'Falha na integração Banco do Brasil.'});}
};
