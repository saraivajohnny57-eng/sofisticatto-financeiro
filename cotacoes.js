
/* =========================================================
   COTAÇÕES, GNRE, HISTÓRICO E AUTORIZAÇÃO
   ========================================================= */
let freteAliquotas = [];
let freteHistorico = [];
let freteRespostasAtuais = [];
let freteModuloCarregado = false;
let freteAndamento = [];
let freteTimerAndamento = null;
let freteOpcoesCorreios = {};
let freteGeracaoCorreiosV592=0;

const FRETE_REMETENTE = {
  razao: "SOFISTICATTO COSMÉTICOS",
  cnpj: "05.451.985/0001-95",
  cep: "74550-470",
  cidade: "Goiânia/GO",
  endereco: "Rua 03 Qd.35 Lt.14E, Vila Abajá - Goiânia/GO"
};

function mostrarPainelFrete(painel){
  const mapa = {
    nova:"Nova",
    andamento:"Andamento",
    historico:"Historico",
    transportadoras:"Transportadoras",
    modelos:"Modelos",
    aliquotas:"Aliquotas"
  };

  Object.values(mapa).forEach(nome => {
    document.getElementById("fretePainel" + nome)?.classList.remove("ativo");
    document.getElementById("freteTab" + nome)?.classList.remove("ativo");
  });

  const nome = mapa[painel];
  document.getElementById("fretePainel" + nome)?.classList.add("ativo");
  document.getElementById("freteTab" + nome)?.classList.add("ativo");

  if(painel === "andamento") carregarCotacoesAndamento();
  if(painel === "historico") carregarHistoricoFrete();
  if(painel === "transportadoras") carregarTransportadorasFrete();
  if(painel === "modelos") carregarModelosFrete();
  if(painel === "aliquotas") carregarAliquotasFrete();
}

async function inicializarModuloFretes(){
  if(typeof garantirFinanceiroEmail === "function" && !garantirFinanceiroEmail()) return;
  if(typeof bancoPronto === "function" && !bancoPronto()) return;

  try{
    if(!(emailClientes||[]).length && typeof carregarClientesEmail==="function"){
      await carregarClientesEmail();
    }

    await Promise.all([
      carregarModelosFrete(),
      carregarTransportadorasFrete(),
      carregarAliquotasFrete(),
      carregarHistoricoFrete(),
      carregarCotacoesAndamento()
    ]);

    montarClientesFrete();
    selecionarTipoFrete(freteValor("freteTipo") || "CIF");
    freteModuloCarregado = true;
  }catch(erro){
    console.error("Erro ao inicializar cotações:", erro);
    alert("Não foi possível carregar o módulo de cotações: " + (erro.message || erro));
  }
}

function selecionarTipoFrete(tipo){
  tipo = ["CIF","FOB","MISTO"].includes(tipo) ? tipo : "CIF";
  freteCampo("freteTipo").value = tipo;
  freteCampo("freteBtnCif")?.classList.toggle("ativo", tipo === "CIF");
  freteCampo("freteBtnFob")?.classList.toggle("ativo", tipo === "FOB");
  freteCampo("freteBtnMisto")?.classList.toggle("ativo", tipo === "MISTO");
}

function numeroFrete(valor){
  if(typeof valor === "number") return valor;
  return valorParaNumero(String(valor || "0"));
}

function moedaFrete(valor){
  return numeroFrete(valor).toLocaleString("pt-BR", {
    style:"currency",
    currency:"BRL"
  });
}

function tiposRespostaFrete(tipoPrincipal){
  return tipoPrincipal === "MISTO" ? ["FOB","CIF"] : [tipoPrincipal || "CIF"];
}

function chaveRespostaFrete(transportadoraId, tipoFrete){
  return `${transportadoraId}_${tipoFrete}`;
}

function respostaAtualFrete(transportadoraId, tipoFrete){
  return freteRespostasAtuais.find(r =>
    String(r.transportadora_id) === String(transportadoraId) &&
    String(r.tipo_frete || "CIF") === String(tipoFrete)
  );
}

async function solicitarCompletarDestinatarioRodonaves(dados, camposFaltantes=[]){
  const cliente=freteClienteSeguroV591(dados.cliente_id,dados.cliente_nome,dados.cpf_cnpj_destino);
  const faltam=new Set(camposFaltantes||[]);
  const pedir=(campo,rotulo,atual="")=>{if(!faltam.has(campo))return atual||"";const v=prompt(`Rodonaves precisa de ${rotulo} para cadastrar o destinatário:\n\n${dados.cliente_nome||"Cliente"}`,atual||"");if(v===null)throw new Error("Cadastro do destinatário cancelado.");return String(v).trim();};
  let email=Array.isArray(cliente?.emails)?(cliente.emails.find(Boolean)||""):(cliente?.email||"");
  let telefone=cliente?.telefone||cliente?.celular||"", numero=cliente?.numero||"", logradouro=cliente?.endereco||dados.logradouro_destino||"", complemento=cliente?.complemento||"", bairro=cliente?.bairro||dados.bairro_destino||"", cidade=cliente?.cidade||dados.cidade_destino||"", uf=cliente?.uf||dados.uf_destino||"", cep=cliente?.cep||dados.cep_destino||"";
  email=pedir("email","E-MAIL",email); telefone=pedir("telefone","TELEFONE com DDD",telefone); numero=pedir("numero","NÚMERO DO ENDEREÇO",numero); logradouro=pedir("logradouro","LOGRADOURO",logradouro); bairro=pedir("bairro","BAIRRO",bairro); cidade=pedir("cidade","CIDADE",cidade); uf=pedir("uf","UF",uf).toUpperCase(); cep=pedir("cep","CEP",cep);
  const valores={email,telefone,numero,logradouro,bairro,cidade,uf,cep}; for(const campo of faltam){if(!String(valores[campo]||"").trim())throw new Error(`O campo ${campo} é obrigatório para a Rodonaves.`);}
  if(cliente?.id&&typeof banco!=="undefined"){
    const payload={}; if(email)payload.emails=[email];if(telefone)payload.telefone=telefone;if(numero)payload.numero=numero;if(logradouro)payload.endereco=logradouro;if(complemento)payload.complemento=complemento;if(bairro)payload.bairro=bairro;if(cidade)payload.cidade=cidade;if(uf)payload.uf=uf;if(cep)payload.cep=cep;
    const salvo=await banco.from("email_clientes").update(payload).eq("id",cliente.id).select().single(); if(salvo.error)throw new Error("Não foi possível salvar os dados do cliente: "+salvo.error.message); const i=(emailClientes||[]).findIndex(c=>String(c.id)===String(cliente.id));if(i>=0)emailClientes[i]=salvo.data;
  }
  return {...dados,email_destino:email,telefone_destino:telefone,numero_destino:numero,logradouro_destino:logradouro,complemento_destino:complemento,bairro_destino:bairro,cidade_destino:cidade,uf_destino:uf,cep_destino:cep};
}

async function importarXmlCotacaoFrete(arquivo){
  if(!arquivo||freteXmlImportandoV591)return;
  freteXmlImportandoV591=true;
  try{
    if(!/\.xml$/i.test(arquivo.name)||arquivo.size>5*1024*1024)throw Error('Selecione XML de até 5 MB.');
    const doc=new DOMParser().parseFromString(await arquivo.text(),'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw Error('XML inválido.');
    const inf=doc.getElementsByTagName('infNFe')[0];
    if(!inf)throw Error('XML não contém NF-e.');
    const get=(root,tag)=>root?.getElementsByTagName(tag)[0]?.textContent?.trim()||'';
    const ide=inf.getElementsByTagName('ide')[0],dest=inf.getElementsByTagName('dest')[0],end=dest?.getElementsByTagName('enderDest')[0],transp=inf.getElementsByTagName('transp')[0];
    const chave=String(inf.getAttribute('Id')||'').replace(/^NFe/i,'');
    if(!/^\d{44}$/.test(chave)||chave.slice(20,22)!=='55')throw Error('Chave NF-e modelo 55 inválida.');
    const nf=get(ide,'nNF'),cpf=get(dest,'CPF')||get(dest,'CNPJ');
    const atual=freteValor('freteCpfCnpj').replace(/\D/g,'');
    if(atual&&cpf&&atual!==cpf&&!confirm('O destinatário do XML é diferente do informado na cotação. Substituir os dados pelo XML?'))return;
    const campos={freteClienteNome:get(dest,'xNome'),freteCpfCnpj:cpf,freteCep:get(end,'CEP'),freteCidade:get(end,'xMun'),freteUf:get(end,'UF'),freteEndereco:[get(end,'xLgr'),get(end,'nro'),get(end,'xCpl')].filter(Boolean).join(', '),freteBairro:get(end,'xBairro'),freteNumeroNf:nf};
    const total=inf.getElementsByTagName('ICMSTot')[0],valor=Number(get(total,'vNF'));
    if(Number.isFinite(valor))campos.freteValorNf=valor.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
    const vols=Array.from(transp?.getElementsByTagName('vol')||[]);
    const soma=tag=>vols.reduce((a,v)=>a+(Number(get(v,tag))||0),0);
    if(soma('qVol')>0)campos.freteVolumes=String(soma('qVol'));
    if(soma('pesoB')>0||soma('pesoL')>0)campos.fretePeso=String(soma('pesoB')||soma('pesoL')).replace('.',',');
    const x={nf,chave,nome:get(dest,'xNome'),cpf_cnpj:cpf,inscricao_estadual:get(dest,'IE'),cep:get(end,'CEP'),cidade:get(end,'xMun'),uf:get(end,'UF'),endereco:get(end,'xLgr'),numero:get(end,'nro'),complemento:get(end,'xCpl'),bairro:get(end,'xBairro'),telefone:get(end,'fone'),email:get(dest,'email')};
    const decisao=await freteIdentificarXmlV591(x);
    if(decisao.acao==='cancelar')return;
    freteXmlDestV591=x;
    limparSelecaoClienteFrete();
    const busca=freteCampo('freteClienteBusca');if(busca)busca.value='';
    for(const [id,valor] of Object.entries(campos)){const el=document.getElementById(id);if(el){el.value=valor||'';window.PortalMasks?.apply(el);}}
    if(decisao.cliente)freteVincularXmlV591(decisao.cliente);
    const chaveCampo=document.getElementById('freteChaveNfeXml');if(chaveCampo)chaveCampo.value=chave;
    const info=document.getElementById('freteXmlStatus');if(info)info.textContent='NF-e '+nf+' importada. '+(decisao.cliente?'Cliente vinculado pelo documento: '+decisao.cliente.nome:'Sem cadastro vinculado; confira os dados da cotação.');
    freteFiscalLimparV603();
    const prot=doc.getElementsByTagName('infProt')[0],emit=inf.getElementsByTagName('emit')[0];
    const result=GnreFiscalV603.classificar({itens:GnreFiscalV603.lerItens(inf),dataEmissao:get(ide,'dhEmi')||get(ide,'dEmi'),chave,chaveProtocolo:get(prot,'chNFe'),statusAutorizacao:get(prot,'cStat'),ambienteNfe:get(ide,'tpAmb'),ambienteProtocolo:get(prot,'tpAmb'),tipoOperacao:get(ide,'tpNF'),destinoOperacao:get(ide,'idDest'),finalidade:get(ide,'finNFe'),ufOrigem:get(emit?.getElementsByTagName('enderEmit')[0],'UF'),ufDestino:get(end,'UF'),consumidorFinal:get(ide,'indFinal'),indIeDest:get(dest,'indIEDest'),valorDifal:get(total,'vICMSUFDest'),valorFcp:get(total,'vFCPUFDest'),valorSt:get(total,'vST'),valorFcpSt:get(total,'vFCPST')});
    // Apenas para cotação: não alterar o total fiscal nem a autorização da receita.
    const estimativaParcial=freteEstimativaParcialXml(result,total);
    freteFiscalXmlV603={key:freteFiscalChaveV603(),nf,valor,valorProdutos:get(total,'vProd'),result,estimativaParcial};
    freteCampo('freteFiscalStatusV603').textContent='XML NF '+nf+': '+(result.dispensa?'Não necessita de GNRE — Prestacon':result.receitas.map(x=>x.receita+' '+moedaFrete(x.centavos/100)).join(' | ')||'Nenhuma receita positiva confirmada')+'. '+result.avisos.join(' ');
    if(estimativaParcial!==null)freteCampo('freteFiscalStatusV603').textContent+=' Cotação preenchida com o DIFAL informado. FCP ausente no XML: confirme o total com o fiscal.';
    freteCampo('freteGnreModo').value='automatico';
    calcularGnreFrete();
  }catch(e){alert('Não foi possível importar XML na cotação: '+e.message)}
  finally{freteXmlImportandoV591=false;const arq=freteCampo('freteXmlArquivo');if(arq)arq.value='';}
}
function dadosFormularioFrete(){
  const clienteSelecionado=freteClienteSeguroV591(freteValor("freteCliente"),freteValor("freteClienteNome"),freteValor("freteCpfCnpj"));
  const xml=freteXmlAtualV591(freteValor("freteCpfCnpj"),freteValor("freteNumeroNf"),freteValor("freteEndereco"));

  return {
    id: freteValor("freteCotacaoId"),
    cliente_id: clienteSelecionado?.id || null,
    cliente_nome: freteValor("freteClienteNome"),
    cpf_cnpj_destino: freteValor("freteCpfCnpj"),
    cep_destino: freteValor("freteCep"),
    cidade_destino: freteValor("freteCidade"),
    uf_destino: freteValor("freteUf").toUpperCase(),
    endereco_destino: freteValor("freteEndereco"),
    bairro_destino: freteValor("freteBairro"),
    logradouro_destino: xml?xml.endereco||null:clienteSelecionado?.endereco||null,
    numero_destino: xml?xml.numero||null:clienteSelecionado?.numero||null,
    complemento_destino: xml?xml.complemento||null:clienteSelecionado?.complemento||null,
    email_destino: Array.isArray(clienteSelecionado?.emails)
      ? (clienteSelecionado.emails.find(Boolean)||null)
      : (clienteSelecionado?.email||null),
    telefone_destino: clienteSelecionado?.telefone || clienteSelecionado?.celular || null,
    inscricao_estadual_destino: clienteSelecionado?.inscricao_estadual || clienteSelecionado?.ie || null,
    numero_nf: freteValor("freteNumeroNf"),
    valor_nf: numeroFrete(freteValor("freteValorNf")),
    volumes: Number(freteValor("freteVolumes") || 1),
    peso_total: numeroFrete(freteValor("fretePeso")),
    medidas: freteValor("freteMedidas"),
    material: freteValor("freteMaterial") || "Cosméticos",
    embalagem: freteValor("freteEmbalagem") || "Caixas",
    coleta: freteValor("freteColeta") || "Sim",
    solicitante: freteValor("freteSolicitante") || "Johnny",
    prioridade: freteValor("fretePrioridade") || "normal",
    lembrete_minutos: Number(freteValor("freteLembreteMinutos") || 0),
    tipo_frete: freteValor("freteTipo") || "CIF",
    gnre_modo: freteValor("freteGnreModo") || "nao",
    origem_produto: freteValor("freteOrigemProduto") || "nacional",
    gnre_valor: numeroFrete(freteValor("freteGnreValor")),
    transportadoras_ids: Array.from(
      document.querySelectorAll(".frete-trans-check:checked")
    ).map(el => el.value)
  };
}

function variaveisFrete(dados, tipoResposta = dados.tipo_frete){
  return {
    SOLICITANTE: dados.solicitante,
    CNPJ_PAGADOR: tipoResposta === "CIF"
      ? FRETE_REMETENTE.cnpj
      : dados.cpf_cnpj_destino,
    CNPJ_DESTINO: dados.cpf_cnpj_destino,
    RAZAO_DESTINO: dados.cliente_nome,
    CNPJ_REMETENTE: FRETE_REMETENTE.cnpj,
    CEP_ORIGEM: FRETE_REMETENTE.cep,
    CIDADE_ORIGEM: FRETE_REMETENTE.cidade,
    ENDERECO_ORIGEM: FRETE_REMETENTE.endereco,
    CEP_DESTINO: dados.cep_destino,
    CIDADE_DESTINO: [dados.cidade_destino, dados.uf_destino].filter(Boolean).join("/"),
    ENDERECO_DESTINO: dados.endereco_destino,
    BAIRRO_DESTINO: dados.bairro_destino,
    VALOR_NF: moedaFrete(dados.valor_nf),
    VOLUMES: String(dados.volumes).padStart(2, "0"),
    PESO: (dados.peso_total || 0).toLocaleString("pt-BR", {
      minimumFractionDigits:3,
      maximumFractionDigits:3
    }) + " Kg",
    MEDIDAS: dados.medidas,
    TIPO_FRETE: tipoResposta,
    PAGADOR: tipoResposta === "CIF" ? "REMETENTE (CIF)" : "DESTINO (FOB)",
    MATERIAL: dados.material,
    EMBALAGEM: dados.embalagem,
    COLETA: dados.coleta
  };
}

function aplicarModeloFrete(texto, dados, tipoResposta){
  const variaveis = variaveisFrete(dados, tipoResposta);
  return String(texto || "").replace(
    /\{\{([A-Z0-9_]+)\}\}/g,
    (trecho, chave) => variaveis[chave] ?? ""
  );
}

async function carregarAliquotasFrete(){
  const resposta = await banco
    .from("frete_icms_uf")
    .select("*")
    .order("uf")
    .order("origem_produto");

  if(resposta.error){
    console.warn("Alíquotas GNRE:", resposta.error.message);
    return;
  }

  freteAliquotas = resposta.data || [];
  montarTabelaAliquotasFrete();
  calcularGnreFrete();
}

function montarTabelaAliquotasFrete(){
  const tbody = freteCampo("freteTabelaAliquotas");
  if(!tbody) return;

  tbody.innerHTML = freteAliquotas.map(a => `
    <tr>
      <td>${a.uf}</td>
      <td>${a.origem_produto}</td>
      <td><input id="aliqInt_${a.id}" value="${(Number(a.aliquota_interestadual)*100).toFixed(2)}"></td>
      <td><input id="aliqDest_${a.id}" value="${(Number(a.aliquota_interna)*100).toFixed(2)}"></td>
      <td><input id="aliqFcp_${a.id}" value="${(Number(a.fcp)*100).toFixed(2)}"></td>
      <td><button class="btn azul" onclick="salvarAliquotaFrete('${a.id}')">Salvar</button></td>
    </tr>
  `).join("");
}

async function salvarAliquotaFrete(id){
  const percentual = valor => Number(String(valor).replace(",", ".")) / 100;

  const dados = {
    aliquota_interestadual: percentual(freteCampo("aliqInt_" + id).value),
    aliquota_interna: percentual(freteCampo("aliqDest_" + id).value),
    fcp: percentual(freteCampo("aliqFcp_" + id).value),
    atualizado_em: new Date().toISOString()
  };

  const resposta = await banco.from("frete_icms_uf").update(dados).eq("id", id);
  if(resposta.error) alert(resposta.error.message);
  else carregarAliquotasFrete();
}

// V608: cálculo comercial explícito pela planilha; persiste no modo manual já aceito pelo banco.
function freteCalcularPlanilhaContador608(){
 const xml=freteFiscalXmlV603,uf=freteValor('freteUf').toUpperCase(),nf=numeroFrete(freteValor('freteValorNf'));
 if(xml&&(xml.key!==freteFiscalChaveV603()||xml.nf!==freteValor('freteNumeroNf')||xml.valor!==nf)){alert('XML não corresponde aos dados da cotação. Reimporte a nota.');return}
 if(xml?.result?.dispensa){freteCampo('freteGnreModo').value='automatico';calcularGnreFrete();return;}
 const base=xml?(/^\d+\.\d{2}$/.test(xml.valorProdutos||'')?Number(xml.valorProdutos):null):nf;
 if(!xml&&!confirm('Sem XML, utilizar o valor da NF informado como valor dos produtos para esta estimativa?'))return;
 const r=uf==='GO'?null:GnreFiscalV603.calcularPlanilhaContador(base,uf,freteValor('freteOrigemProduto'));
 if(!r){alert('Informe UF interestadual, origem e valor dos produtos válidos.');return}
 const fmt=n=>(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
 if(!confirm('Estimativa da planilha do contador: DIFAL R$ '+fmt(r.difal)+' + FCP R$ '+fmt(r.fcp)+' = R$ '+fmt(r.total)+'. Usar apenas na cotação, sem confirmação de obrigação ou emissão?'))return;
 freteCampo('freteGnreModo').value='manual';calcularGnreFrete();freteCampo('freteGnreValor').value=fmt(r.total);freteCampo('freteAliquotaInfo').value='Estimativa planilha contador: DIFAL R$ '+fmt(r.difal)+' + FCP R$ '+fmt(r.fcp)+' (valor manual, não oficial)';freteFiscalAtualizarRespostasV603(r.total);
}
function calcularGnreFrete(){
  const modo = freteValor("freteGnreModo");
  const campo = freteCampo("freteGnreValor");
  const informacao = freteCampo("freteAliquotaInfo");
  if(!campo || !informacao) return;

  campo.readOnly = modo === "automatico" || modo === "planilha2";

  if(modo === "nao"){
    campo.value = "";
    informacao.value = "Não se aplica";
    return;
  }

  if(modo === "manual"){
    informacao.value = "Valor informado manualmente";
    return;
  }

  if(modo === "planilha2"){
    const nf = numeroFrete(freteValor("freteValorNf"));
    const frete = numeroFrete(freteValor("freteGnreFreteBase"));
    if(!Number.isFinite(nf) || !Number.isFinite(frete) || nf < 0 || frete < 0 || !freteValor("freteValorNf")){
      campo.value = "";
      informacao.value = "Informe valores válidos de NF e frete";
      return;
    }
    const total = Math.round((nf + frete) * 0.02 * 100) / 100;
    campo.value = total.toLocaleString("pt-BR", {minimumFractionDigits:2,maximumFractionDigits:2});
    informacao.value = "Planilha: (NF + frete) × 2% — estimativa";
    return;
  }

  if(modo==="automatico"){if(typeof GnreFiscalV603==="undefined"){campo.value="";informacao.value="Módulo fiscal indisponível; não estimar.";return;}freteFiscalAplicarV603(campo,informacao);return;}
  const uf = freteValor("freteUf").toUpperCase();
  const origem = freteValor("freteOrigemProduto");
  const valorNf = numeroFrete(freteValor("freteValorNf"));
  const aliquota = freteAliquotas.find(
    a => a.uf === uf && a.origem_produto === origem
  );

  if(!aliquota || !valorNf){
    campo.value = "";
    informacao.value = "Alíquota ou valor não localizado";
    return;
  }

  const difal = Math.max(
    0,
    valorNf * (
      Number(aliquota.aliquota_interna) -
      Number(aliquota.aliquota_interestadual)
    )
  );

  const fcp = valorNf * Number(aliquota.fcp || 0);
  const total = difal + fcp;

  campo.value = total.toLocaleString("pt-BR", {
    minimumFractionDigits:2,
    maximumFractionDigits:2
  });

  informacao.value =
    `${(Number(aliquota.aliquota_interestadual)*100).toFixed(2)}% → ` +
    `${(Number(aliquota.aliquota_interna)*100).toFixed(2)}% + ` +
    `FCP ${(Number(aliquota.fcp)*100).toFixed(2)}%`;
}



function extrairMedidasRodonaves(texto){
  const nums=String(texto||"").replace(/,/g,".").match(/\d+(?:\.\d+)?/g)||[];
  const paraCm=valor=>{
    const n=Number(valor||0);
    // Na tela operacional as medidas podem ser digitadas em metros: 0,38 x 0,29 x 0,35.
    // Valores até 3 são convertidos para centímetros; valores maiores já são tratados como cm.
    return n>0&&n<=3?Number((n*100).toFixed(3)):n;
  };
  return {
    altura_cm:paraCm(nums[0]),
    largura_cm:paraCm(nums[1]),
    comprimento_cm:paraCm(nums[2])
  };
}

async function validarChaveIntegracoesCotacao(chave){
  const resposta=await fetch("/api/integracoes?action=validar-chave",{
    method:"POST",
    headers:{
      "Content-Type":"application/json",
      "x-integrations-admin-key":chave
    },
    body:"{}"
  });
  const dados=await resposta.json().catch(()=>({}));
  if(!resposta.ok||dados.ok===false)return {ok:false,dados};
  if(dados.device_token){
    sessionStorage.setItem("integrations_admin_key",dados.device_token);
    localStorage.setItem("integrations_admin_key",dados.device_token);
  }
  return {ok:true,dados};
}

function abrirModalChaveIntegracoesCotacao(){
  return new Promise(resolve=>{
    const anterior=document.getElementById("modalChaveIntegracoesCotacao");
    if(anterior)anterior.remove();

    const fundo=document.createElement("div");
    fundo.id="modalChaveIntegracoesCotacao";
    fundo.className="modal-chave-integracoes-fundo";
    fundo.innerHTML=`
      <div class="modal-chave-integracoes-card">
        <h3>🔐 Liberar cotação automática</h3>
        <p>Informe sua Senha Mestre de Integrações. Em computadores já autorizados, a migração é automática.</p>
        <label>Senha mestre
          <div class="modal-chave-integracoes-campo">
            <input id="campoChaveIntegracoesCotacao" type="password" autocomplete="off" placeholder="Digite a senha mestre">
            <button type="button" id="verChaveIntegracoesCotacao">👁</button>
          </div>
        </label>
        <div id="erroChaveIntegracoesCotacao" class="modal-chave-integracoes-erro"></div>
        <div class="modal-chave-integracoes-acoes">
          <button type="button" class="btn roxo" id="cancelarChaveIntegracoesCotacao">Cancelar</button>
          <button type="button" class="btn verde" id="validarChaveIntegracoesCotacao">Validar e continuar</button>
        </div>
      </div>`;
    document.body.appendChild(fundo);

    const input=fundo.querySelector("#campoChaveIntegracoesCotacao");
    const erro=fundo.querySelector("#erroChaveIntegracoesCotacao");
    const btn=fundo.querySelector("#validarChaveIntegracoesCotacao");
    input.focus();

    fundo.querySelector("#verChaveIntegracoesCotacao").onclick=()=>{
      input.type=input.type==="password"?"text":"password";
    };
    fundo.querySelector("#cancelarChaveIntegracoesCotacao").onclick=()=>{
      fundo.remove();resolve("");
    };
    btn.onclick=async()=>{
      const chave=input.value.trim();
      if(!chave){erro.textContent="Informe a chave administrativa.";return;}
      btn.disabled=true;btn.textContent="Validando...";erro.textContent="";
      try{
        const validacao=await validarChaveIntegracoesCotacao(chave);
        if(!validacao.ok){erro.textContent="Senha/autorização inválida. Confira a configuração na Vercel.";return;}
        const autorizado=localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key")||chave;
        sessionStorage.setItem("integrations_admin_key",autorizado);
        localStorage.setItem("integrations_admin_key",autorizado);
        fundo.remove();resolve(autorizado);
      }catch(e){
        erro.textContent="Não foi possível validar a chave. Tente novamente.";
      }finally{
        btn.disabled=false;btn.textContent="Validar e continuar";
      }
    };
    input.addEventListener("keydown",e=>{if(e.key==="Enter")btn.click()});
  });
}

async function obterChaveIntegracoesCotacao(){
  let chave=(localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key"))||"";
  if(chave){
    try{
      const v=await validarChaveIntegracoesCotacao(chave);
      if(v.ok)return localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key")||chave;
    }catch{}
    sessionStorage.removeItem("integrations_admin_key");
  }
  return abrirModalChaveIntegracoesCotacao();
}

async function cotarAutomaticamenteRodonaves(transportadoraId,tipoFrete){
  let dados=dadosFormularioFrete();
  const chave=chaveRespostaFrete(transportadoraId,tipoFrete);
  const botao=document.getElementById(`btnRodonaves_${chave}`);

  if(tipoFrete==="FOB"){
    alert(
      "A cotação automática FOB ainda depende da confirmação da Rodonaves sobre o valor do campo PayerSelected. "+
      "Por segurança, nesta versão a cotação automática está liberada somente para CIF."
    );
    return;
  }

  const documento=String(dados.cpf_cnpj_destino||"").replace(/\D/g,"");
  const cep=String(dados.cep_destino||"").replace(/\D/g,"");

  if(!dados.cliente_nome||documento.length<11||cep.length!==8){
    alert("Para cotar automaticamente, informe cliente, CNPJ/CPF válido e CEP de destino.");
    return;
  }

  if(!dados.peso_total||!dados.valor_nf||!dados.volumes){
    alert("Informe peso, valor da NF e quantidade de volumes.");
    return;
  }

  botao.disabled=true;
  const textoOriginal=botao.textContent;
  botao.textContent="Consultando Rodonaves...";

  try{
    const chaveAdministrativa=await obterChaveIntegracoesCotacao();
    if(!chaveAdministrativa)throw new Error("Cotação automática cancelada: chave administrativa não informada.");

    // Salva a cotação primeiro para manter o histórico.
    const salva=await salvarCotacaoFrete("rascunho");
    if(!salva)throw new Error("Não foi possível salvar a cotação antes da consulta.");

    const resposta=await fetch("/api/integracoes?action=cotar-rodonaves",{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "x-integrations-admin-key":chaveAdministrativa
      },
      body:JSON.stringify({
        cotacao_id:salva.id,
        cliente_nome:dados.cliente_nome,
        cpf_cnpj_destino:documento,
        cep_destino:cep,
        cidade_destino:dados.cidade_destino,
        uf_destino:dados.uf_destino,
        endereco_destino:dados.endereco_destino,
        logradouro_destino:dados.logradouro_destino,
        numero_destino:dados.numero_destino,
        complemento_destino:dados.complemento_destino,
        bairro_destino:dados.bairro_destino,
        email_destino:dados.email_destino,
        telefone_destino:dados.telefone_destino,
        inscricao_estadual_destino:dados.inscricao_estadual_destino,
        peso_total:dados.peso_total,
        valor_nf:dados.valor_nf,
        volumes:dados.volumes,
        solicitante:dados.solicitante||"Johnny",
        tipo_frete:tipoFrete,
        embalagem:dados.embalagem||"Caixas",
        ...extrairMedidasRodonaves(dados.medidas),
        peso_unitario:dados.volumes?Number(dados.peso_total)/Number(dados.volumes):null,
        enviar_packs:(()=>{
          const m=extrairMedidasRodonaves(dados.medidas);
          return !!(m.altura_cm&&m.largura_cm&&m.comprimento_cm&&Number(dados.volumes)>0);
        })(),
        modo_packs:"agrupado"
      })
    });

    const corpo=await resposta.json().catch(()=>({}));

    if(!resposta.ok){
      if(resposta.status===401){
        sessionStorage.removeItem("integrations_admin_key");
        throw new Error("A chave administrativa expirou ou está incorreta. Clique novamente em cotar e informe a chave cadastrada na Vercel.");
      }
      if(resposta.status===422 && corpo.codigo==="DESTINATARIO_DADOS_INCOMPLETOS"){
        dados=await solicitarCompletarDestinatarioRodonaves(dados,corpo.campos_faltantes||[]);
        mostrarBalaoSistema("Cadastro atualizado","Dados preenchidos. Continuando automaticamente a cotação Rodonaves...");
        botao.disabled=false; botao.textContent=textoOriginal;
        return cotarAutomaticamenteRodonaves(transportadoraId,tipoFrete);
      }
      throw new Error(corpo.erro||`Falha HTTP ${resposta.status}`);
    }

    const numero=corpo.numero_cotacao||"";
    const valor=Number(corpo.valor_frete||0);
    const prazo=corpo.prazo_dias
      ? `${corpo.prazo_dias} ${Number(corpo.prazo_dias)===1?"dia útil":"dias úteis"}`
      : "";

    freteCampo(`freteRespNumero_${chave}`).value=numero;
    freteCampo(`freteRespValor_${chave}`).value=valor
      ? valor.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})
      : "";
    freteCampo(`freteRespPrazo_${chave}`).value=prazo;

    await registrarRespostaFrete(transportadoraId,tipoFrete);

    mostrarBalaoSistema(
      "Cotação Rodonaves recebida",
      `${moedaFrete(valor)}${prazo?` • ${prazo}`:""}`
    );

    if(corpo.aviso){
      const statusPacks=corpo.packs_enviados
        ? `\n\nCubagem enviada em Packs (${corpo.modo_packs||"agrupado"}).`
        : "\n\nPacks não enviado porque as dimensões não estavam completas.";
      alert("Cotação concluída.\n\n"+corpo.aviso+statusPacks);
    }
  }catch(erro){
    console.error("Cotação automática Rodonaves:",erro);
    let mensagem=erro.message||String(erro);

    if(/destinatário não encontrado/i.test(mensagem)){
      mensagem+=
        "\n\nO destinatário ainda não está cadastrado na base da Rodonaves. "+
        "A próxima etapa será ativar o cadastro automático do cliente pela API Customer.";
    }

    alert("Não foi possível gerar a cotação automática:\n\n"+mensagem);
  }finally{
    botao.disabled=false;
    botao.textContent=textoOriginal;
  }
}

async function cotarAutomaticamenteAlfa(transportadoraId,tipoFrete){
  const dados=dadosFormularioFrete();
  const chave=chaveRespostaFrete(transportadoraId,tipoFrete);
  const botao=document.getElementById(`btnAlfa_${chave}`);
  const documento=String(dados.cpf_cnpj_destino||"").replace(/\D/g,"");
  const cep=String(dados.cep_destino||"").replace(/\D/g,"");
  if(!dados.cliente_nome||![11,14].includes(documento.length)||cep.length!==8){
    return alert("Para cotar automaticamente na Alfa, informe cliente, CPF/CNPJ válido e CEP de destino.");
  }
  if(!dados.peso_total||!dados.valor_nf||!dados.volumes||!String(dados.medidas||"").trim()){
    return alert("A Alfa exige valor da mercadoria, peso, volumes e cubagem. Informe também as medidas dos volumes.");
  }
  const original=botao?.textContent||"⚡ Cotar Alfa"; if(botao){botao.disabled=true;botao.textContent="Consultando Alfa...";}
  try{
    const adm=await obterChaveIntegracoesCotacao(); if(!adm)throw new Error("Cotação cancelada: chave administrativa não informada.");
    const salva=await salvarCotacaoFrete("rascunho"); if(!salva)throw new Error("Não foi possível salvar a cotação antes da consulta.");
    const cnpjRemetente=String(FRETE_REMETENTE?.cnpj||"").replace(/\D/g,"");
    const cepRemetente=String(FRETE_REMETENTE?.cep||"").replace(/\D/g,"");
    if(cnpjRemetente.length!==14)throw new Error("O CNPJ do remetente/origem da Sofisticatto não está configurado corretamente.");
    if(cepRemetente.length!==8)throw new Error("O CEP do remetente/origem da Sofisticatto não está configurado corretamente.");

    const r=await fetch("/api/integracoes?action=cotar-alfa",{method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":adm},body:JSON.stringify({
      cotacao_id:salva.id,
      cliente_nome:dados.cliente_nome,
      cpf_cnpj_destino:documento,
      cep_destino:cep,
      cnpj_remetente:cnpjRemetente,
      cep_remetente:cepRemetente,
      razao_remetente:String(FRETE_REMETENTE?.razao||FRETE_REMETENTE?.nome||"SOFISTICATTO COSMÉTICOS"),
      peso_total:dados.peso_total,
      valor_nf:dados.valor_nf,
      volumes:dados.volumes,
      medidas:dados.medidas,
      tipo_frete:tipoFrete
    })});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){if(r.status===401)sessionStorage.removeItem("integrations_admin_key");throw new Error(d.erro||`HTTP ${r.status}`);}
    const valor=Number(d.valor_frete||0);const prazo=d.prazo||"";
    freteCampo(`freteRespNumero_${chave}`).value=d.numero_cotacao||"";
    freteCampo(`freteRespValor_${chave}`).value=valor?valor.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):"";
    freteCampo(`freteRespPrazo_${chave}`).value=prazo;
    await registrarRespostaFrete(transportadoraId,tipoFrete);
    mostrarBalaoSistema("Cotação Alfa recebida",`${moedaFrete(valor)}${prazo?` • ${prazo}`:""}`);
  }catch(e){console.error("Cotação automática Alfa:",e);alert("Não foi possível gerar a cotação automática da Alfa:\n\n"+(e.message||e));}
  finally{if(botao){botao.disabled=false;botao.textContent=original;}}
}

async function cotarAutomaticamenteSSW(transportadoraId,tipoFrete){
  const dados=dadosFormularioFrete();const chave=chaveRespostaFrete(transportadoraId,tipoFrete);
  const botao=document.getElementById(`btnSSW_${chave}`);const tr=freteTransportadoras.find(t=>String(t.id)===String(transportadoraId));
  const cep=String(dados.cep_destino||"").replace(/\D/g,"");
  const cnpjDestino=String(dados.cpf_cnpj_destino||"").replace(/\D/g,"");
  if(cep.length!==8)return alert("Para cotar automaticamente no SSW, informe um CEP de destino válido.");
  if(!Number(dados.valor_nf||0))return alert("Informe o valor da NF para cotação SSW.");
  if(!Number(dados.peso_total||0)&&!String(dados.medidas||"").trim())return alert("Informe peso ou medidas/volume para cotação SSW.");
  const cnpjRem=String(FRETE_REMETENTE.cnpj||"").replace(/\D/g,"");
  const cnpjPagador=tipoFrete==="CIF"?cnpjRem:cnpjDestino;
  if(cnpjPagador.length!==14)return alert(`Para cotação ${tipoFrete}, o pagador precisa possuir CNPJ de 14 dígitos. O WebService SSW cotar() não aceita CPF como CNPJ pagador.`);
  console.info(`[V136 SSW ${tipoFrete}] Papéis da cotação`,{remetente:cnpjRem,destinatario:cnpjDestino,pagador:cnpjPagador});
  const nomeTr=tr?.nome||"SSW";
  const nomeCurto=/\btg\b|tgt/i.test(nomeTr)?"TG":/accert/i.test(nomeTr)?"ACCERT":nomeTr;
  const original=botao?.textContent||`⚡ Cotar ${nomeCurto} automaticamente`;if(botao){botao.disabled=true;botao.textContent=`Consultando ${nomeCurto}...`;}
  try{
    const adm=await chaveAdminColeta();if(!adm)throw new Error("Informe a chave administrativa.");
    const r=await fetch("/api/integracoes?action=cotar-ssw",{method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":adm},body:JSON.stringify({transportadora_id:transportadoraId,tipo_frete:tipoFrete,cnpj_pagador:cnpjPagador,cnpj_remetente:cnpjRem,cnpj_destinatario:cnpjDestino,cep_origem:String(FRETE_REMETENTE.cep||"").replace(/\D/g,""),cep_destino:cep,valor_nf:dados.valor_nf,quantidade:dados.volumes||1,peso:dados.peso_total||0,medidas:dados.medidas||"",coletar:dados.coleta||"Sim",ent_dificil:"N",dest_contribuinte:"N"})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      const detalhe=Array.isArray(d.faltando)&&d.faltando.length?`\n\nCampos ausentes: ${d.faltando.join(', ')}`:'';
      let msg=d.erro||`HTTP ${r.status}`;
      if(/tabela de frete negociada|cotacao.*nao permitida|cotação.*não permitida/i.test(msg)){
        msg=`A ${nomeTr} recusou esta cotação porque há uma tabela de frete negociada para este cliente/pagador e essa modalidade de cotação não foi permitida pelo WebService SSW. Consulte a ${nomeTr} para confirmar/liberar a tabela negociada.`;
      }
      if(d.resposta) console.error(`[V136 SSW ${tipoFrete}] Diagnóstico backend`, d.resposta);
      throw new Error(msg+detalhe);
    }
    if(!Number(d.valor||0))throw new Error(d.mensagem||"O SSW não retornou valor de frete.");
    freteCampo(`freteRespNumero_${chave}`).value="SSW";
    freteCampo(`freteRespValor_${chave}`).value=Number(d.valor).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
    freteCampo(`freteRespPrazo_${chave}`).value=d.prazo?`${d.prazo} dias corridos`:"";
    registrarRespostaFrete(transportadoraId,tipoFrete);
    mostrarBalaoSistema(`Cotação ${tr?.nome||"SSW"} recebida`,`${Number(d.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}${d.prazo?` • ${d.prazo} dias`:""}${d.mensagem?` • ${d.mensagem}`:""}`);
  }catch(e){console.error("Cotação automática SSW:",e);alert(`Não foi possível gerar a cotação automática de ${tr?.nome||"SSW"}:\n\n${e.message||e}`);}finally{if(botao){botao.disabled=false;botao.textContent=original;}}
}

async function cotarAutomaticamenteBraspress(transportadoraId,tipoFrete){
  const dados=dadosFormularioFrete();
  const chave=chaveRespostaFrete(transportadoraId,tipoFrete);
  const botao=document.getElementById(`btnBraspress_${chave}`);
  const documento=String(dados.cpf_cnpj_destino||"").replace(/\D/g,"");
  const cep=String(dados.cep_destino||"").replace(/\D/g,"");
  if(![11,14].includes(documento.length)||cep.length!==8)return alert("Para cotar na Braspress, informe CPF/CNPJ e CEP válidos do destino.");
  if(!Number(dados.valor_nf||0)||!Number(dados.peso_total||0)||!Number(dados.volumes||0))return alert("Informe valor da NF, peso total e volumes para cotar na Braspress.");
  const medidas=typeof extrairMedidasRodonaves==="function"?extrairMedidasRodonaves(dados.medidas):{};
  const original=botao?.textContent||"🚚 Cotar Braspress automaticamente";
  if(botao){botao.disabled=true;botao.textContent="Consultando Braspress...";}
  try{
    const adm=await obterChaveIntegracoesCotacao(); if(!adm)throw new Error("Chave administrativa não informada.");
    const salva=await salvarCotacaoFrete("rascunho"); if(!salva)throw new Error("Não foi possível salvar a cotação antes da consulta.");
    // V393: cotação não depende da lista de convites carregada no navegador.
    // O backend recupera as credenciais de produção do cofre criptografado.
    const convite=(Array.isArray(window.integracoesTransportadoras)?window.integracoesTransportadoras:[]).find(i=>/braspress/i.test(String(i.transportadora_nome||"")));
    const r=await fetch("/api/integracoes?action=cotar-braspress",{method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":adm},body:JSON.stringify({
      convite_id:convite?.id||null,ambiente:"producao",cnpjDestinatario:documento,cepDestino:cep,vlrMercadoria:Number(dados.valor_nf),peso:Number(dados.peso_total),volumes:Number(dados.volumes),
      modal:"R",tipoFrete:tipoFrete==="FOB"?"2":"1",altura_cm:medidas.altura_cm||10,largura_cm:medidas.largura_cm||10,comprimento_cm:medidas.comprimento_cm||10
    })});
    const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.erro||`HTTP ${r.status}`);
    const valor=Number(d.cotacao?.totalFrete||0), prazo=d.cotacao?.prazo??"", numero=d.cotacao?.id??"";
    if(!valor)throw new Error("A Braspress respondeu, mas não retornou valor de frete.");
    freteCampo(`freteRespNumero_${chave}`).value=numero;
    freteCampo(`freteRespValor_${chave}`).value=valor.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
    freteCampo(`freteRespPrazo_${chave}`).value=prazo?`${prazo} dia(s)`:"";
    await registrarRespostaFrete(transportadoraId,tipoFrete);
    mostrarBalaoSistema("Cotação Braspress recebida",`${moedaFrete(valor)}${prazo?` • ${prazo} dia(s)`:""}`);
  }catch(e){console.error("Cotação Braspress:",e);alert("Não foi possível cotar na Braspress:\n\n"+(e.message||e));}
  finally{if(botao){botao.disabled=false;botao.textContent=original;}}
}

async function cotarAutomaticamenteCorreios(transportadoraId,tipoFrete){
  const geracao=freteGeracaoCorreiosV592;
  const dados=dadosFormularioFrete();
  const chave=chaveRespostaFrete(transportadoraId,tipoFrete);
  const botao=document.getElementById(`btnCorreios_${chave}`);
  const cep=String(dados.cep_destino||"").replace(/\D/g,"");
  if(cep.length!==8)return alert("Para cotar nos Correios, informe um CEP de destino válido.");
  if(!Number(dados.peso_total||0))return alert("Informe o peso total da mercadoria para cotar nos Correios.");
  const medidas=typeof extrairMedidasRodonaves==="function"?extrairMedidasRodonaves(dados.medidas):{};
  const original=botao?.textContent||"📮 Cotar Correios";
  if(botao){botao.disabled=true;botao.textContent="Consultando Correios...";}
  try{
    const adm=await obterChaveIntegracoesCotacao(); if(!adm)throw new Error("Chave administrativa não informada.");
    const salva=await salvarCotacaoFrete("rascunho"); if(!salva)throw new Error("Não foi possível salvar a cotação antes da consulta.");
    const r=await fetch("/api/integracoes?action=cotar-correios",{method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":adm},body:JSON.stringify({
      cotacao_id:salva.id,cep_destino:cep,peso_total:Number(dados.peso_total),volumes:Number(dados.volumes||1),
      comprimento_cm:medidas.comprimento_cm||20,largura_cm:medidas.largura_cm||20,altura_cm:medidas.altura_cm||20,
      uf_destino:dados.uf_destino||"",cidade_destino:dados.cidade_destino||"",bairro_destino:dados.bairro_destino||"",endereco_destino:dados.endereco_destino||""
    })});
    const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.erro||`HTTP ${r.status}`);
    if(geracao!==freteGeracaoCorreiosV592||String(freteValor("freteCotacaoId"))!==String(salva.id))return;
    if(d.cepFallback?.cepUtilizado){
      const novo=String(d.cepFallback.cepUtilizado).replace(/(\d{5})(\d{3})/,"$1-$2");
      const antigo=String(d.cepFallback.cepOriginal||cep).replace(/(\d{5})(\d{3})/,"$1-$2");
      const e=d.cepFallback.endereco||{};
      const descricao=[e.logradouro,e.bairro,[e.localidade,e.uf].filter(Boolean).join("/")].filter(Boolean).join(" • ");
      const usar=confirm(`O CEP ${antigo} não retornou cotação.\n\nOs Correios localizaram um CEP mais específico pelo endereço:\n${novo}${descricao?`\n${descricao}`:""}\n\nDeseja usar ${novo} nesta cotação?`);
      if(!usar)throw new Error("Cotação cancelada: o CEP específico encontrado pelo endereço não foi confirmado.");
      mostrarBalaoSistema("CEP específico encontrado",`${novo} será usado somente nesta cotação.`);
      if(dados.cliente_id && confirm(`Deseja também atualizar o CEP deste cliente no cadastro para ${novo}?`)){
        try{
          const resp=await banco.from("email_clientes").update({cep:novo}).eq("id",dados.cliente_id).select().single();
          if(resp.error)throw resp.error;
          const idx=(emailClientes||[]).findIndex(c=>String(c.id)===String(dados.cliente_id));
          if(idx>=0)emailClientes[idx]=resp.data;
          if(freteCampo("freteCep"))freteCampo("freteCep").value=novo;
          mostrarBalaoSistema("CEP do cliente atualizado",novo);
        }catch(err){console.error("Atualizar CEP do cliente:",err);alert("A cotação continuará usando o CEP encontrado, mas não foi possível atualizar o cadastro do cliente: "+(err.message||err));}
      }
    }
    const validas=(d.resultados||[]).filter(x=>!x.erro&&Number(x.valor||0)>0);
    const melhor=d.melhor;if(!melhor||!validas.length)throw new Error("Nenhum serviço dos Correios configurado retornou preço. Verifique as APIs liberadas e os códigos de serviço do contrato.");
    freteOpcoesCorreios[chave]=validas;
    renderizarOpcoesCorreios(chave,validas,melhor.coProduto,(d.resultados||[]));
    // Atualiza a mensagem depois de limpar os campos da resposta anterior.
    // Não preenche automaticamente: o usuário escolhe preço/prazo que deseja oferecer ao cliente.
    freteCampo(`freteRespNumero_${chave}`).value="";
    freteCampo(`freteRespValor_${chave}`).value="";
    freteCampo(`freteRespPrazo_${chave}`).value="";
    if(typeof atualizarMensagemVendedoraFrete==="function") atualizarMensagemVendedoraFrete();
    mostrarBalaoSistema("Cotação Correios recebida",`${validas.length} opção(ões) disponível(is). Escolha preço e prazo no cartão dos Correios.`);
  }catch(e){console.error("Cotação Correios:",e);alert("Não foi possível cotar nos Correios:\n\n"+(e.message||e));}
  finally{if(botao){botao.disabled=false;botao.textContent=original;}}
}

function nomeServicoCorreios(op){
  const codigo=String(op?.coProduto||'').trim();
  const retornado=String(op?.servico||'').trim();
  const nomesPadrao={
    '03298':'PAC CONTRATO AG',
    '04000':'PAC PC CONTRATO AG',
    '04090':'SEDEX PC CONTRATO AG',
    '03220':'SEDEX CONTRATO AG',
    '03158':'SEDEX 10 CONTRATO AG',
    '03140':'SEDEX 12 CONTRATO AG',
    '03204':'SEDEX HOJE CONTRATO AG',
    '04227':'CORREIOS MINI ENVIOS CTR AG'
  };
  // Nesta versão a cotação é exclusivamente contratual. Mantemos AG visível
  // para não confundir a tarifa do contrato com preço avulso dos Correios.
  if(retornado){
    const u=retornado.toUpperCase();
    if(/\bAG\s*$/.test(u)) return retornado;
    const base=nomesPadrao[codigo];
    if(base)return base;
    return `${retornado} — CONTRATO AG`;
  }
  return nomesPadrao[codigo]||`Serviço Correios ${codigo} — CONTRATO AG`;
}

function opcoesCorreiosDaCotacao(dados){
  const tipos=tiposRespostaFrete(dados.tipo_frete);
  const saida=[];
  (dados.transportadoras_ids||[]).forEach(id=>{
    const tr=freteTransportadoras.find(t=>String(t.id)===String(id));
    if(!/(correios|coreios)/i.test(tr?.nome||''))return;
    tipos.forEach(tipo=>{
      const chave=chaveRespostaFrete(id,tipo);
      const lista=freteOpcoesCorreios[chave]||[];
      lista.forEach(op=>saida.push({...op,transportadora_id:id,transportadora_nome:tr?.nome||'Correios',tipo_frete:tipo,chave}));
    });
  });
  return saida;
}

function renderizarOpcoesCorreios(chave,opcoes,melhorCodigo,todosResultados=[]){
  const box=document.getElementById(`freteOpcoesCorreios_${chave}`);
  if(!box)return;
  const lista=[...(opcoes||[])].sort((a,b)=>{
    const pa=Number(a.prazoDias||9999),pb=Number(b.prazoDias||9999);
    return pa-pb || Number(a.valor||0)-Number(b.valor||0);
  });
  const menorPrazo=Math.min(...lista.map(x=>Number(x.prazoDias||9999)));
  box.innerHTML=`<div style="margin-top:12px;padding:12px;border:1px solid #d9d2f2;border-radius:14px;background:#fbfaff;">
    <div style="font-weight:800;color:#493f92;margin-bottom:9px;">📮 Escolha o serviço dos Correios</div>
    <div style="font-size:12px;color:#625d77;margin-bottom:10px;">Todas as opções abaixo entram automaticamente na mensagem de comparação. Depois que o cliente escolher, clique em <strong>Usar esta opção no pedido</strong>.</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px;">
      ${lista.map((x,i)=>{
        const preco=Number(x.valor||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
        const prazo=x.prazoDias?`${x.prazoDias} dias úteis`:'Prazo não informado';
        const servico=nomeServicoCorreios(x);
        const barato=String(x.coProduto)===String(melhorCodigo);
        const rapido=Number(x.prazoDias||9999)===menorPrazo;
        return `<div style="border:1px solid #dcd7ef;border-radius:12px;padding:11px;background:white;">
          <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start;">
            <div><strong>${escaparHtmlEmail(servico||`Correios ${x.coProduto}`)}</strong><br><small>Código ${escaparHtmlEmail(x.coProduto||'')}</small></div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
              ${barato?'<span style="font-size:10px;background:#e8f7ed;color:#176b37;padding:3px 6px;border-radius:999px;font-weight:700;">MENOR PREÇO</span>':''}
              ${rapido?'<span style="font-size:10px;background:#e9efff;color:#2949a8;padding:3px 6px;border-radius:999px;font-weight:700;">MAIS RÁPIDO</span>':''}
            </div>
          </div>
          <div style="font-size:20px;font-weight:800;margin-top:8px;">${preco}</div>
          <div style="margin:4px 0 10px;color:#514c66;">⏱ ${prazo}</div>
          <button class="btn verde" style="width:100%;" onclick="selecionarOpcaoCorreios('${chave}',${i})">Usar esta opção no pedido</button>
        </div>`;
      }).join('')}
      ${(todosResultados||[]).filter(f=>f?.erro && !(lista||[]).some(x=>String(x.coProduto)===String(f.coProduto))).map(falha=>{
        const nome=nomeServicoCorreios(falha);
        return `<div style="border:1px dashed #e1b9b9;border-radius:12px;padding:11px;background:#fffafa;color:#8c3333;"><strong>${escaparHtmlEmail(nome)}</strong><br><small>Código ${escaparHtmlEmail(falha.coProduto||'')}</small><div style="margin-top:7px;font-size:12px;">⚠ ${escaparHtmlEmail(falha.erro||'Serviço AG indisponível para esta cotação.')}</div></div>`;
      }).join('')}
    </div>
  </div>`;
  // Guarda na mesma ordem exibida para o índice do botão ser estável.
  freteOpcoesCorreios[chave]=lista;
}

async function selecionarOpcaoCorreios(chave,indice){
  const op=(freteOpcoesCorreios[chave]||[])[Number(indice)];
  if(!op)return alert('Não foi possível localizar esta opção dos Correios. Faça a cotação novamente.');
  freteCampo(`freteRespNumero_${chave}`).value=`Correios ${op.coProduto}`;
  freteCampo(`freteRespValor_${chave}`).value=Number(op.valor||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  freteCampo(`freteRespPrazo_${chave}`).value=op.prazoDias?`${op.prazoDias} dias úteis`:'';
  const box=document.getElementById(`freteOpcoesCorreios_${chave}`);
  if(box){
    box.querySelectorAll('button').forEach(b=>{b.textContent='Usar esta opção no pedido';b.disabled=false;});
    const btn=box.querySelectorAll('button')[Number(indice)];
    if(btn){btn.textContent='✓ Opção selecionada';btn.disabled=true;}
  }
  mostrarBalaoSistema('Serviço dos Correios selecionado',`${Number(op.valor||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}${op.prazoDias?` • ${op.prazoDias} dias úteis`:''}`);
}


async function garantirVendedoraFrete(dados){
  let cliente=freteClienteSeguroV591(dados.cliente_id,dados.cliente_nome,dados.cpf_cnpj_destino);
  if(!cliente?.id){alert('Selecione um cliente cadastrado para vincular a vendedora.');return false;}
  if(cliente.vendedora_id)return true;
  if(typeof carregarVendedorasEmail==='function')await carregarVendedorasEmail();
  const lista=(typeof emailVendedoras!=='undefined'?emailVendedoras:[]).filter(v=>v.id);
  if(!lista.length){alert('Cadastre uma vendedora na aba Vendedoras antes de continuar.');return false;}
  const id=await selecionarVendedoraSofisticatto('Selecione a vendedora para a cotação de '+dados.cliente_nome);
  if(!id)return false;
  const r=await banco.from('email_clientes').update({vendedora_id:id}).eq('id',cliente.id).select().single();
  if(r.error){alert('Não foi possível salvar a vendedora: '+r.error.message);return false;}
  if(typeof emailClientes!=='undefined'){const i=emailClientes.findIndex(x=>String(x.id)===String(cliente.id));if(i>=0)emailClientes[i]=r.data;}
  return true;
}
async function selecionarVendedoraSofisticatto(titulo){
  if(typeof carregarVendedorasEmail==='function'&&(!Array.isArray(emailVendedoras)||!emailVendedoras.length))await carregarVendedorasEmail();
  const lista=(emailVendedoras||[]).filter(x=>x.id);
  return new Promise(resolve=>{
    const fundo=document.createElement('div');fundo.style.cssText='position:fixed;inset:0;background:#181331a8;z-index:200000;display:flex;align-items:center;justify-content:center;padding:15px';
    const caixa=document.createElement('div');caixa.style.cssText='background:white;border-radius:16px;padding:22px;width:min(470px,95vw);color:#4d4694';
    const h=document.createElement('h3');h.textContent=titulo;h.style.marginBottom='12px';
    const busca=document.createElement('input');busca.placeholder='Pesquisar vendedora pelo nome';busca.style.marginBottom='8px';
    const select=document.createElement('select');select.size=Math.min(7,Math.max(2,lista.length));select.style.cssText='width:100%;margin-bottom:15px';
    function montar(){const q=busca.value.toLocaleLowerCase('pt-BR');select.replaceChildren();lista.filter(x=>String(x.nome||'').toLocaleLowerCase('pt-BR').includes(q)).forEach(x=>{const op=document.createElement('option');op.value=x.id;op.textContent=x.nome||'Sem nome';select.append(op);});}
    busca.oninput=montar;montar();const acoes=document.createElement('div');acoes.style.cssText='display:flex;gap:8px;justify-content:flex-end';
    const cancelar=document.createElement('button');cancelar.textContent='Cancelar';cancelar.className='btn roxo';
    const salvar=document.createElement('button');salvar.textContent='Salvar vendedora';salvar.className='btn verde';
    const fim=id=>{fundo.remove();resolve(id)};cancelar.onclick=()=>fim(null);salvar.onclick=()=>{if(!select.value)return alert('Escolha uma vendedora.');fim(select.value)};
    acoes.append(cancelar,salvar);caixa.append(h,busca,select,acoes);fundo.append(caixa);document.body.append(fundo);
  });
}
async function gerarCotacoesFrete(){
  if(!await garantirVendedoraFrete(dadosFormularioFrete()))return;
  if(typeof validarCoberturaSelecionada==='function' && !validarCoberturaSelecionada()) return;
  const dados = dadosFormularioFrete();

  if(!dados.cliente_nome || !dados.cep_destino || !dados.valor_nf){
    alert("Informe pelo menos cliente, CEP e valor da NF.");
    return;
  }

  if(!dados.transportadoras_ids.length){
    alert("Selecione pelo menos uma transportadora.");
    return;
  }

  const tipos = tiposRespostaFrete(dados.tipo_frete);
  const chavesValidas = dados.transportadoras_ids.flatMap(id =>
    tipos.map(tipo => chaveRespostaFrete(id, tipo))
  );

  freteRespostasAtuais = freteRespostasAtuais.filter(r =>
    chavesValidas.includes(chaveRespostaFrete(r.transportadora_id, r.tipo_frete || "CIF"))
  );

  const box = freteCampo("fretePreviews");
  box.innerHTML = dados.transportadoras_ids.flatMap(id => {
    const transportadora = freteTransportadoras.find(
      t => String(t.id) === String(id)
    );

    return tipos.map(tipoResposta => {
      const chave = chaveRespostaFrete(id, tipoResposta);
      const texto = aplicarModeloFrete(
        transportadora?.frete_modelos?.texto_modelo || "",
        dados,
        tipoResposta
      );

      const existente = respostaAtualFrete(id, tipoResposta) || {};
      const gnrePadrao = dados.gnre_modo==='automatico'?Number(dados.gnre_valor||0):Number(existente.gnre_valor || dados.gnre_valor || 0);

      return `<div class="frete-preview-card" id="freteCard_${chave}">
        <h3>
          <span>${escaparHtmlEmail(transportadora?.nome || "")} — ${tipoResposta}</span>
          <span style="display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-end;">
            ${/rodonaves/i.test(transportadora?.nome||"") && tipoResposta==="CIF"
              ? `<button class="btn roxo" id="btnRodonaves_${chave}"
                   onclick="cotarAutomaticamenteRodonaves('${id}','${tipoResposta}')">
                   ⚡ Cotar automaticamente CIF
                 </button>` : ""}
            ${/rodonaves/i.test(transportadora?.nome||"") && tipoResposta==="FOB"
              ? `<span class="frete-aviso-fob">FOB Rodonaves: manual por WhatsApp ou telefone</span>` : ""}
            ${/(^|\s)alfa(\s|$)|alfa transportes/i.test(transportadora?.nome||"") ? `<span class="frete-cobertura-badge nao_confirmado">API Alfa desativada</span>` : ""}
            ${/(accert|tg\s+transportes|tgtransportes)/i.test(transportadora?.nome||"")
              ? `<button class="btn roxo" id="btnSSW_${chave}" onclick="cotarAutomaticamenteSSW('${id}','${tipoResposta}')">⚡ Cotar SSW automaticamente</button>` : ""}
            ${/braspress/i.test(transportadora?.nome||"")
              ? `<button class="btn roxo" id="btnBraspress_${chave}" onclick="cotarAutomaticamenteBraspress('${id}','${tipoResposta}')">🚚 Cotar Braspress automaticamente</button>` : ""}
            ${/(correios|coreios)/i.test(transportadora?.nome||"")
              ? `<button class="btn roxo" id="btnCorreios_${chave}" onclick="cotarAutomaticamenteCorreios('${id}','${tipoResposta}')">📮 Cotar Correios automaticamente</button>` : ""}
            <button class="btn azul" onclick="copiarTextoFrete('${chave}')">Copiar solicitação</button>
            <button class="btn verde" onclick="abrirWhatsAppTransportadoraFrete('${id}','${tipoResposta}')">📱 Enviar WhatsApp</button>
          </span>
        </h3>

        <div class="frete-texto" id="freteTexto_${chave}">${escaparHtmlEmail(texto)}</div>

        <div class="frete-resposta-grid">
          <div>
            <label class="relatorio-label">Nº/Referência</label>
            <input id="freteRespNumero_${chave}" value="${escaparHtmlEmail(existente.numero_cotacao || "")}">
          </div>
          <div>
            <label class="relatorio-label">Frete (${tipoResposta})</label>
            <input id="freteRespValor_${chave}" inputmode="decimal"
              value="${existente.valor_frete ? Number(existente.valor_frete).toLocaleString("pt-BR",{minimumFractionDigits:2}) : ""}">
          </div>
          <div>
            <label class="relatorio-label">Prazo</label>
            <input id="freteRespPrazo_${chave}" value="${escaparHtmlEmail(existente.prazo || "")}"
              placeholder="03 dias úteis">
          </div>
          <div>
            <label class="relatorio-label">GNRE</label>
            <input id="freteRespGnre_${chave}" inputmode="decimal"
              value="${gnrePadrao ? gnrePadrao.toLocaleString("pt-BR",{minimumFractionDigits:2}) : ""}">
          </div>
          <button class="btn verde" onclick="registrarRespostaFrete('${id}','${tipoResposta}')">Registrar</button>
          <button class="btn azul" onclick="registrarNegociacaoFrete('${id}','${tipoResposta}')">
            💬 Registrar negociação
          </button>
        </div>

        ${/(correios|coreios)/i.test(transportadora?.nome||"") ? `<div id="freteOpcoesCorreios_${chave}"></div>` : ""}

        <div class="email-acoes">
          <button class="btn roxo" onclick="autorizarRespostaFrete('${id}','${tipoResposta}')">✅ Marcar autorizada</button>
          <span class="frete-status ${existente.status || "aguardando"}">
            ${existente.status === "autorizada" ? "AUTORIZADA" : existente.status === "negociada" ? "NEGOCIADA" : "AGUARDANDO"}
          </span>
        </div>
      </div>`;
    });
  }).join("");

  atualizarMensagemVendedoraFrete();
  destacarMenorFrete();
}

function coletarRespostaTela(id, tipoFrete){
  const transportadora = freteTransportadoras.find(
    t => String(t.id) === String(id)
  );
  const chave = chaveRespostaFrete(id, tipoFrete);
  const gnreGeral = numeroFrete(freteValor("freteGnreValor"));

  return {
    transportadora_id: id,
    transportadora_nome: transportadora?.nome || "",
    tipo_frete: tipoFrete,
    numero_cotacao: freteValor("freteRespNumero_" + chave),
    valor_frete: numeroFrete(freteValor("freteRespValor_" + chave)),
    prazo: freteValor("freteRespPrazo_" + chave),
    gnre_valor: freteValor("freteGnreModo")==="automatico"?gnreGeral:(numeroFrete(freteValor("freteRespGnre_" + chave)) || gnreGeral),
    status: respostaAtualFrete(id, tipoFrete)?.status || "aguardando"
  };
}


function respostaBancoFrete(id,tipoFrete){
  const cotacaoId=freteValor("freteCotacaoId");
  if(!cotacaoId)return null;
  const cotacao=freteAndamento.find(c=>String(c.id)===String(cotacaoId)) ||
                freteHistorico.find(c=>String(c.id)===String(cotacaoId));
  return (cotacao?.frete_cotacao_respostas||[]).find(r=>
    String(r.transportadora_id)===String(id) &&
    String(r.tipo_frete||"CIF")===String(tipoFrete)
  )||null;
}

async function registrarNegociacaoFrete(id,tipoFrete){
  const cotacaoId=freteValor("freteCotacaoId");
  if(!cotacaoId){
    const salva=await salvarCotacaoFrete("rascunho");
    if(!salva)return;
  }

  const respostaAtual=coletarRespostaTela(id,tipoFrete);
  const anterior=respostaBancoFrete(id,tipoFrete);
  const transportadora=freteTransportadoras.find(t=>String(t.id)===String(id));

  if(!respostaAtual.numero_cotacao){
    alert("Informe o novo número/protocolo da cotação negociada.");
    return;
  }
  if(!respostaAtual.valor_frete){
    alert("Informe o valor negociado.");
    return;
  }

  const motivo=prompt(
    "Informe o motivo ou observação da negociação:",
    "Valor, protocolo ou prazo negociado diretamente com a transportadora"
  );
  if(motivo===null)return;

  const confirmar=confirm(
    `Confirmar negociação com ${transportadora?.nome||"transportadora"}?\n\n`+
    `Protocolo anterior: ${anterior?.numero_cotacao||"—"}\n`+
    `Novo protocolo: ${respostaAtual.numero_cotacao||"—"}\n\n`+
    `Valor anterior: ${moedaFrete(anterior?.valor_frete||0)}\n`+
    `Novo valor: ${moedaFrete(respostaAtual.valor_frete||0)}\n\n`+
    `Quando houver coleta vinculada, será utilizado o novo protocolo salvo.`
  );
  if(!confirmar)return;

  const idCotacao=freteValor("freteCotacaoId");
  const agora=new Date().toISOString();

  const historico=await banco.from("frete_cotacao_negociacoes").insert([{
    cotacao_id:idCotacao,
    transportadora_id:id,
    tipo_frete:tipoFrete,
    resposta_id:anterior?.id||null,
    protocolo_anterior:anterior?.numero_cotacao||null,
    protocolo_novo:respostaAtual.numero_cotacao||null,
    valor_anterior:Number(anterior?.valor_frete||0),
    valor_novo:Number(respostaAtual.valor_frete||0),
    prazo_anterior:anterior?.prazo||null,
    prazo_novo:respostaAtual.prazo||null,
    motivo:String(motivo||"").trim()||null,
    alterado_por:usuarioLogado?.login||"sistema",
    created_at:agora
  }]);

  if(historico.error){
    alert("Não foi possível registrar o histórico da negociação:\n"+historico.error.message);
    return;
  }

  const upsert=await banco.from("frete_cotacao_respostas").upsert({
    cotacao_id:idCotacao,
    transportadora_id:id,
    tipo_frete:tipoFrete,
    numero_cotacao:respostaAtual.numero_cotacao,
    valor_frete:respostaAtual.valor_frete,
    prazo:respostaAtual.prazo,
    gnre_valor:respostaAtual.gnre_valor,
    status:"negociada",
    negociada:true,
    negociado_em:agora,
    negociado_por:usuarioLogado?.login||"sistema",
    atualizado_em:agora
  },{onConflict:"cotacao_id,transportadora_id,tipo_frete"});

  if(upsert.error){
    alert("A negociação foi registrada, mas não foi possível atualizar a resposta:\n"+upsert.error.message);
    return;
  }

  const idx=freteRespostasAtuais.findIndex(r=>
    String(r.transportadora_id)===String(id) &&
    String(r.tipo_frete||"CIF")===String(tipoFrete)
  );
  const atualizada={...respostaAtual,status:"negociada",negociada:true};
  if(idx>=0)freteRespostasAtuais[idx]={...freteRespostasAtuais[idx],...atualizada};
  else freteRespostasAtuais.push(atualizada);

  atualizarMensagemVendedoraFrete();
  gerarCotacoesFrete();
  mostrarBalaoSistema("Negociação registrada",`${respostaAtual.numero_cotacao} • ${moedaFrete(respostaAtual.valor_frete)}`);
  await carregarCotacoesAndamento();
}

async function registrarRespostaFrete(id, tipoFrete){
  const respostaTela = coletarRespostaTela(id, tipoFrete);
  const indice = freteRespostasAtuais.findIndex(
    r => String(r.transportadora_id) === String(id) &&
         String(r.tipo_frete || "CIF") === String(tipoFrete)
  );

  if(indice >= 0){
    freteRespostasAtuais[indice] = {
      ...freteRespostasAtuais[indice],
      ...respostaTela
    };
  }else{
    freteRespostasAtuais.push(respostaTela);
  }

  atualizarMensagemVendedoraFrete();
  destacarMenorFrete();

  const cotacaoId = freteValor("freteCotacaoId");
  if(!cotacaoId) return;

  const resposta = await banco
    .from("frete_cotacao_respostas")
    .upsert({
      cotacao_id: cotacaoId,
      transportadora_id: id,
      tipo_frete: tipoFrete,
      numero_cotacao: respostaTela.numero_cotacao,
      valor_frete: respostaTela.valor_frete,
      prazo: respostaTela.prazo,
      gnre_valor: respostaTela.gnre_valor,
      status: respostaTela.status,
      atualizado_em: new Date().toISOString()
    }, { onConflict:"cotacao_id,transportadora_id,tipo_frete" });

  if(resposta.error){
    alert(resposta.error.message);
  }else{
    const cotacaoAtual=freteAndamento.find(c=>String(c.id)===String(cotacaoId)) ||
                       freteHistorico.find(c=>String(c.id)===String(cotacaoId));
    const respostasAtualizadas=(cotacaoAtual?.frete_cotacao_respostas || []).filter(
      r=>!(String(r.transportadora_id)===String(id) &&
           String(r.tipo_frete || "CIF")===String(tipoFrete))
    );
    respostasAtualizadas.push(respostaTela);
    const novoStatus=calcularStatusCotacaoFrete({
      ...cotacaoAtual,
      frete_cotacao_respostas:respostasAtualizadas
    });
    await banco.from("frete_cotacoes").update({
      status:novoStatus,
      atualizado_em:new Date().toISOString()
    }).eq("id",cotacaoId);

    mostrarBalaoSistema("Resposta registrada", respostaTela.transportadora_nome);
    carregarCotacoesAndamento();
  }
}

function destacarMenorFrete(){
  document.querySelectorAll(".frete-preview-card").forEach(
    card => card.classList.remove("frete-melhor")
  );

  const validas = freteRespostasAtuais.filter(r => Number(r.valor_frete) > 0);
  if(!validas.length) return;

  const menor = validas.reduce(
    (a,b) => Number(a.valor_frete) <= Number(b.valor_frete) ? a : b
  );

  freteCampo("freteCard_" + chaveRespostaFrete(menor.transportadora_id, menor.tipo_frete || "CIF"))?.classList.add("frete-melhor");
}


function calcularStatusCotacaoFrete(cotacao){
  const respostas=cotacao?.frete_cotacao_respostas || [];
  const totalEsperado=Number(cotacao?.total_solicitacoes || respostas.length || 0);
  const respondidas=respostas.filter(r =>
    r.numero_cotacao || Number(r.valor_frete)>0 || r.prazo
  ).length;

  if(cotacao?.status==="autorizada" || cotacao?.status==="cancelada") return cotacao.status;
  if(cotacao?.status==="aguardando_autorizacao") return "aguardando_autorizacao";
  if(respondidas===0) return cotacao?.status==="rascunho" ? "rascunho" : "aguardando_retorno";
  if(totalEsperado>0 && respondidas<totalEsperado) return "retorno_parcial";
  return "pronta_vendedora";
}

function statusFreteLabel(status){
  const mapa={
    rascunho:"Rascunho",
    solicitacao_enviada:"Solicitação enviada",
    aguardando_retorno:"Aguardando retorno",
    retorno_parcial:"Retorno parcial",
    pronta_vendedora:"Pronta para vendedora",
    aguardando_autorizacao:"Aguardando autorização",
    autorizada:"Autorizada",
    cancelada:"Cancelada"
  };
  return mapa[status] || status || "Aguardando";
}

function prioridadeFreteLabel(prioridade){
  return prioridade==="muito_urgente" ? "Muito urgente" :
         prioridade==="urgente" ? "Urgente" : "Normal";
}

function minutosDesdeFrete(data){
  if(!data) return 0;
  return Math.max(0,Math.floor((Date.now()-new Date(data).getTime())/60000));
}

function tempoEsperaFrete(data){
  const minutos=minutosDesdeFrete(data);
  if(minutos<60) return `${minutos} min`;
  const horas=Math.floor(minutos/60);
  const resto=minutos%60;
  if(horas<24) return `${horas}h ${resto}min`;
  return `${Math.floor(horas/24)}d ${horas%24}h`;
}

function classeTempoFrete(data){
  const minutos=minutosDesdeFrete(data);
  if(minutos>=1440) return "vermelho";
  if(minutos>=120) return "laranja";
  if(minutos>=30) return "amarelo";
  return "";
}

async function salvarEAguardarFrete(){
  const salvo=await salvarCotacaoFrete("aguardando_retorno");
  if(!salvo) return;

  mostrarBalaoSistema(
    "Cotação guardada",
    "Ela foi enviada para Cotações em andamento. Você já pode começar outra."
  );

  limparCotacaoFrete();
  mostrarPainelFrete("andamento");
}

async function marcarSolicitacaoEnviadaFrete(){
  const salvo=await salvarCotacaoFrete("solicitacao_enviada");
  if(!salvo) return;
  mostrarBalaoSistema("Solicitação registrada","A cotação ficará aguardando retorno.");
}

async function definirStatusCotacaoFrete(id,status){
  const resposta=await banco
    .from("frete_cotacoes")
    .update({status,atualizado_em:new Date().toISOString()})
    .eq("id",id);

  if(resposta.error){
    alert(resposta.error.message);
    return;
  }

  await carregarCotacoesAndamento();
  await carregarHistoricoFrete();
}

async function salvarCotacaoFrete(statusForcado = null){
  if(typeof sincronizarRespostasDaTelaFrete==="function")sincronizarRespostasDaTelaFrete();
  const dados = dadosFormularioFrete();

  if(!dados.cliente_nome){
    alert("Informe o cliente.");
    return;
  }

  const decisaoCliente = await perguntarAtualizacaoClienteFrete(dados);

  if(decisaoCliente?.acao==="cancelar" || decisaoCliente?.acao==="erro"){
    return;
  }

  if(decisaoCliente?.cliente){
    dados.cliente_id = decisaoCliente.cliente.id;
  }

  if(!await garantirVendedoraFrete(dados))return;
  const cliente = clienteFretePorId(dados.cliente_id);

  const registro = {
    cliente_id: dados.cliente_id ? String(dados.cliente_id) : null,
    cliente_nome: dados.cliente_nome,
    vendedora_id: cliente?.vendedora_id ? String(cliente.vendedora_id) : null,
    numero_nf: dados.numero_nf,
    tipo_frete: dados.tipo_frete,
    cpf_cnpj_destino: dados.cpf_cnpj_destino,
    cep_destino: dados.cep_destino,
    cidade_destino: dados.cidade_destino,
    uf_destino: dados.uf_destino,
    endereco_destino: dados.endereco_destino,
    bairro_destino: dados.bairro_destino,
    valor_nf: dados.valor_nf,
    volumes: dados.volumes,
    peso_total: dados.peso_total,
    medidas: dados.medidas,
    material: dados.material,
    embalagem: dados.embalagem,
    coleta: dados.coleta,
    solicitante: dados.solicitante,
    prioridade: dados.prioridade,
    lembrete_em: dados.lembrete_minutos
      ? new Date(Date.now()+dados.lembrete_minutos*60000).toISOString()
      : null,
    opcoes_correios: freteSnapshotCorreiosV592(dados),
    total_solicitacoes: dados.transportadoras_ids.length * tiposRespostaFrete(dados.tipo_frete).length,
    gnre_modo: dados.gnre_modo,
    origem_produto: dados.origem_produto,
    gnre_estimado: dados.gnre_valor,
    status: statusForcado || (dados.id ? undefined : "rascunho"),
    criado_por: usuarioLogado.login,
    atualizado_em: new Date().toISOString()
  };

  if(registro.status===undefined) delete registro.status;

  const resposta = dados.id
    ? await banco.from("frete_cotacoes").update(registro).eq("id", dados.id).select().single()
    : await banco.from("frete_cotacoes").insert([registro]).select().single();

  if(resposta.error){
    alert(resposta.error.message);
    return;
  }

  freteCampo("freteCotacaoId").value = resposta.data.id;

  for(const item of freteRespostasAtuais){
    const gravacao=await banco.from("frete_cotacao_respostas").upsert({
      cotacao_id: resposta.data.id,
      transportadora_id: item.transportadora_id,
      tipo_frete: item.tipo_frete || "CIF",
      numero_cotacao: item.numero_cotacao,
      valor_frete: item.valor_frete,
      prazo: item.prazo,
      gnre_valor: item.gnre_valor,
      status: item.status || "aguardando",
      atualizado_em: new Date().toISOString()
    }, { onConflict:"cotacao_id,transportadora_id,tipo_frete" });
    if(gravacao.error){alert("Cotação registrada, mas uma resposta não foi salva: "+gravacao.error.message+". Os dados continuam na tela.");return;}
  }

  mostrarBalaoSistema("Cotação salva", dados.cliente_nome);
  carregarHistoricoFrete();
  atualizarDashboardFretes();
  carregarCotacoesAndamento();
  return resposta.data;
}

async function autorizarRespostaFrete(id, tipoFrete){
  const respostaTela = coletarRespostaTela(id, tipoFrete);

  if(!respostaTela.valor_frete && !confirm("Autorizar sem valor de frete?")) return;

  if(!freteValor("freteCotacaoId")){
    await salvarCotacaoFrete();
  }

  const cotacaoId = freteValor("freteCotacaoId");
  if(!cotacaoId) return;

  if(!confirm(`Confirmar ${respostaTela.transportadora_nome} como transportadora autorizada?`)){
    return;
  }

  await banco
    .from("frete_cotacao_respostas")
    .update({ status:"nao_autorizada", autorizada:false })
    .eq("cotacao_id", cotacaoId);

  const resposta = await banco
    .from("frete_cotacao_respostas")
    .upsert({
      cotacao_id: cotacaoId,
      transportadora_id: id,
      tipo_frete: tipoFrete,
      numero_cotacao: respostaTela.numero_cotacao,
      valor_frete: respostaTela.valor_frete,
      prazo: respostaTela.prazo,
      gnre_valor: respostaTela.gnre_valor,
      protocolo_usado_coleta: respostaTela.numero_cotacao,
      valor_usado_coleta: respostaTela.valor_frete,
      status: "autorizada",
      autorizada: true,
      autorizado_em: new Date().toISOString(),
      autorizado_por: usuarioLogado.login
    }, { onConflict:"cotacao_id,transportadora_id,tipo_frete" });

  if(resposta.error){
    alert(resposta.error.message);
    return;
  }

  await banco
    .from("frete_cotacoes")
    .update({
      transportadora_autorizada_id: id,
      status: "autorizada",
      autorizado_em: new Date().toISOString(),
      autorizado_por: usuarioLogado.login,
      atualizado_em: new Date().toISOString()
    })
    .eq("id", cotacaoId);

  freteRespostasAtuais = freteRespostasAtuais.map(item => ({
    ...item,
    status: String(item.transportadora_id) === String(id) &&
            String(item.tipo_frete || "CIF") === String(tipoFrete)
      ? "autorizada"
      : "nao_autorizada"
  }));

  gerarCotacoesFrete();
  carregarHistoricoFrete();
  atualizarDashboardFretes();
  mostrarBalaoSistema("Transportadora autorizada", respostaTela.transportadora_nome);

  // A autorização sempre utiliza o protocolo, valor e prazo atualmente salvos.
  // Quando a transportadora possuir integração de coleta, os dados negociados
  // seguem para o módulo de coleta. Para fluxos manuais, ficam registrados no histórico.
  if(typeof tratarColetaAposAutorizacao==="function"){
    const [cotacaoDb,respostaDb]=await Promise.all([
      banco.from("frete_cotacoes").select("*").eq("id",cotacaoId).single(),
      banco.from("frete_cotacao_respostas")
        .select("*")
        .eq("cotacao_id",cotacaoId)
        .eq("transportadora_id",id)
        .eq("tipo_frete",tipoFrete)
        .single()
    ]);

    const transportadora=freteTransportadoras.find(t=>String(t.id)===String(id));
    if(!cotacaoDb.error){
      await tratarColetaAposAutorizacao(
        cotacaoDb.data,
        respostaDb.data||{...respostaTela,transportadora_id:id,tipo_frete:tipoFrete},
        transportadora
      );
    }
  }
}

function limparCotacaoFrete(){
  freteLimparCorreiosV592();
  freteXmlDestV591=null;
  freteFiscalLimparV603();
  for(const id of ['freteChaveNfeXml','freteXmlArquivo']){const el=freteCampo(id);if(el)el.value='';}
  const status=freteCampo('freteXmlStatus');if(status)status.textContent='';
  [
    "freteCotacaoId","freteClienteNome","freteCpfCnpj","freteCep",
    "freteCidade","freteUf","freteEndereco","freteBairro",
    "freteNumeroNf","freteValorNf","fretePeso","freteGnreValor"
  ].forEach(id => {
    const el = freteCampo(id);
    if(el) el.value = "";
  });

  if(freteCampo("freteCliente")) freteCampo("freteCliente").value="";
  if(freteCampo("freteClienteBusca")) freteCampo("freteClienteBusca").value="";
  if(freteCampo("freteClienteResultados")){
    freteCampo("freteClienteResultados").innerHTML="";
    freteCampo("freteClienteResultados").style.display="none";
  }
  if(freteCampo("freteVolumes")) freteCampo("freteVolumes").value = "1";
  if(freteCampo("fretePrioridade")) freteCampo("fretePrioridade").value = "normal";
  if(freteCampo("freteLembreteMinutos")) freteCampo("freteLembreteMinutos").value = "";

  freteRespostasAtuais = [];
  document.querySelectorAll(".frete-trans-check").forEach(c=>c.checked=false);
  freteCampo("fretePreviews").innerHTML =
    '<div class="texto-vazio">Selecione as transportadoras e clique em “Gerar modelos”.</div>';

  atualizarMensagemVendedoraFrete();
}


async function carregarCotacoesAndamento(){
  const resposta=await banco
    .from("frete_cotacoes")
    .select("*,frete_transportadoras!frete_cotacoes_transportadora_autorizada_id_fkey(nome),frete_cotacao_respostas(*,frete_transportadoras(nome))")
    .not("status","in",'("autorizada","cancelada")')
    .order("prioridade",{ascending:false})
    .order("atualizado_em",{ascending:true});

  if(resposta.error){
    console.warn("Cotações em andamento:",resposta.error.message);
    return;
  }

  freteAndamento=(resposta.data || []).map(c=>({
    ...c,
    status:calcularStatusCotacaoFrete(c)
  }));

  const badge=document.getElementById("freteBadgeAndamento");
  if(badge) badge.textContent=freteAndamento.length;

  montarCotacoesAndamento();
  atualizarKpisAndamentoFrete();
  iniciarAtualizacaoTempoFrete();
  verificarLembretesFrete();
}


const freteTransFiltroV565=new Set();
function freteIdV565(r){return String(r?.transportadora_id??'')}
function fretePrazoV565(raw){
 const s=String(raw||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const m=s.match(/^(?:ate\s+)?(\d+(?:[.,]\d+)?)\s*(?:(?:a|-)\s*(\d+(?:[.,]\d+)?)\s*)?(dia(?:s|\(s\))?|hora(?:s)?|h)(?:\s+(uteis|util|corridos?|corrida[s]?))?$/);
 if(!m)return null;
 const n=Number((m[2]||m[1]).replace(',','.'));if(!Number.isFinite(n)||n<=0)return null;
 if(/^(h|hora)/.test(m[3]))return {tipo:'horas',n};
 return {tipo:/^ute?i?s?$|^util$/.test(m[4]||'')?'uteis':m[4]?'corridos':'nao_especificado',n};
}
function freteSelecionarRespostasV565(rows,ids,mode){
 let list=rows.filter(r=>!ids.size||ids.has(freteIdV565(r)));
 if(mode==='menor'){
  const min=new Map();for(const r of list)if(r.valor!==null)min.set(r.tipo,Math.min(min.get(r.tipo)??Infinity,r.valor));
  list=list.filter(r=>r.valor!==null&&r.valor===min.get(r.tipo));
 }else if(mode==='prazo'){
  const min=new Map();for(const r of list){const p=fretePrazoV565(r.prazo);if(p){const k=r.tipo+'|'+p.tipo;min.set(k,Math.min(min.get(k)??Infinity,p.n))}}
  list=list.filter(r=>{const p=fretePrazoV565(r.prazo);return p&&p.n===min.get(r.tipo+'|'+p.tipo)});
 }else if(mode==='ordenar_valor'){
  list=[...list].sort((a,b)=>(a.valor??Infinity)-(b.valor??Infinity)||a.nome.localeCompare(b.nome,'pt-BR'));
 }else if(mode==='ordenar_prazo'){
  list=[...list].sort((a,b)=>{const x=fretePrazoV565(a.prazo),y=fretePrazoV565(b.prazo);if(!x||!y)return x?-1:y?1:0;return x.tipo.localeCompare(y.tipo)||x.n-y.n});
 }
 return list;
}
function montarFiltroTransportadorasV565(){
 const host=document.getElementById('freteTransFiltroListaV565');if(!host)return;
 const map=new Map();
 for(const c of freteAndamento)for(const r of freteResumoDadosV564(c))if(freteIdV565(r))map.set(freteIdV565(r),r.nome);
 // Keep existing selections even when an authorized quote leaves the screen.
 for(const id of freteTransFiltroV565)if(!map.has(id))map.set(id,(typeof freteTransportadoras!=='undefined'?freteTransportadoras.find(t=>String(t.id)===id)?.nome:null)||'Transportadora selecionada');
 const sig=JSON.stringify([...map].sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')));
 if(host.dataset.sig===sig)return;host.dataset.sig=sig;host.replaceChildren();
 for(const [id,nome] of JSON.parse(sig)){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=freteTransFiltroV565.has(id);check.style.cssText='width:auto;margin:0';label.style.cssText='display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid #e1dcef;border-radius:8px;background:white;cursor:pointer';label.append(check,document.createTextNode(nome));check.onchange=()=>{if(check.checked)freteTransFiltroV565.add(id);else freteTransFiltroV565.delete(id);montarCotacoesAndamento()};host.append(label)}
 if(!map.size)host.textContent='Nenhuma transportadora nas cotações em andamento.';
}
function limparFiltroTransportadorasV565(){freteTransFiltroV565.clear();const host=document.getElementById('freteTransFiltroListaV565');if(host)delete host.dataset.sig;montarCotacoesAndamento()}
function fretePeriodoV565(inicio,fim){
 const valid=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
 if(!valid(inicio)||!valid(fim)||inicio>fim)throw Error('Informe um período válido.');
 // Civil dates in Goiás (UTC-03), end exclusive to include the entire final day.
 const a=new Date(inicio+'T00:00:00-03:00'),b=new Date(fim+'T00:00:00-03:00');b.setUTCDate(b.getUTCDate()+1);
 return {a:a.toISOString(),b:b.toISOString(),label:inicio.split('-').reverse().join('/')+' a '+fim.split('-').reverse().join('/')};
}
function freteHistoricoDadosV565(rows){
 const groups=new Map(),data=[],seen=new Set();let inconsistentes=0,semValor=0,cif=0,fob=0,outros=0;
 function cent(v){if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null}
 for(const c of rows){
  if(c.status!=='autorizada'||seen.has(String(c.id)))continue;seen.add(String(c.id));
  const selected=(c.frete_cotacao_respostas||[]).filter(r=>r.autorizada===true||r.status==='autorizada');
  const r=selected.length===1&&String(selected[0].transportadora_id)===String(c.transportadora_autorizada_id)?selected[0]:null;
  const nome=c.frete_transportadoras?.nome||r?.frete_transportadoras?.nome||'Transportadora não identificada';
  if(!r)inconsistentes++;
  const valor=r?cent(r.valor_usado_coleta??r.valor_frete):null,tipo=r?String(r.tipo_frete||c.tipo_frete||'Não informado'):String(c.tipo_frete||'Não informado');
  if(valor===null)semValor++;
  const id=String(c.transportadora_autorizada_id||'sem-id'),g=groups.get(id)||{nome,cotacoes:0,cif:0,fob:0,outros:0,semValor:0,total:0};
  g.cotacoes++;if(valor===null)g.semValor++;else{g.total+=valor;if(tipo==='CIF'){g.cif+=valor;cif+=valor}else if(tipo==='FOB'){g.fob+=valor;fob+=valor}else{g.outros+=valor;outros+=valor}}
  groups.set(id,g);
  data.push({numero:c.numero,cliente:c.cliente_nome,destino:[c.cidade_destino,c.uf_destino].filter(Boolean).join('/'),status:'Liberada em '+new Date(c.autorizado_em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),respostas:[{nome,tipo,protocolo:r?.protocolo_usado_coleta||r?.numero_cotacao||'Não confirmado',prazo:r?.prazo||'Não informado',valor:valor===null?null:valor/100,menor:false}]});
 }
 return {data,grupos:[...groups.values()].sort((a,b)=>b.total-a.total||a.nome.localeCompare(b.nome,'pt-BR')),inconsistentes,semValor,cif,fob,outros,total:cif+fob+outros};
}
function freteInicializarPeriodoV565(){
 const ini=document.getElementById('freteHistoricoInicioV565'),fim=document.getElementById('freteHistoricoFimV565');if(!ini||!fim||ini.value||fim.value)return;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));fim.value=p.year+'-'+p.month+'-'+p.day;ini.value=p.year+'-'+p.month+'-01';
}
async function baixarHistoricoPeriodoV565(previa=false){
 const btn=document.getElementById('freteHistoricoPdfV565'),previewButton=document.getElementById('freteHistoricoVisualizarV566');if(btn?.disabled||previewButton?.disabled)return;if(btn)btn.disabled=true;if(previewButton)previewButton.disabled=true;
 try{
  const periodo=fretePeriodoV565(freteValor('freteHistoricoInicioV565'),freteValor('freteHistoricoFimV565'));
  const rows=[],size=250;let offset=0;
  // Read only authorized quotations in the selected period; paginate explicitly.
  for(;;){
   const q=await banco.from('frete_cotacoes').select('id,numero,cliente_nome,cidade_destino,uf_destino,tipo_frete,status,autorizado_em,transportadora_autorizada_id,frete_transportadoras!frete_cotacoes_transportadora_autorizada_id_fkey(nome),frete_cotacao_respostas(id,transportadora_id,tipo_frete,autorizada,status,numero_cotacao,protocolo_usado_coleta,valor_frete,valor_usado_coleta,prazo,frete_transportadoras(nome))').eq('status','autorizada').gte('autorizado_em',periodo.a).lt('autorizado_em',periodo.b).order('autorizado_em',{ascending:true}).order('id',{ascending:true}).range(offset,offset+size-1);
   if(q.error||!Array.isArray(q.data))throw Error(q.error?.message||'Consulta histórica não confirmada.');
   rows.push(...q.data);if(q.data.length<size)break;offset+=size;if(offset>=20000)throw Error('Período muito extenso. Selecione um período menor para evitar um relatório parcial.');
  }
  const h=freteHistoricoDadosV565(rows);if(!h.data.length){alert('Nenhuma cotação autorizada no período selecionado.');return}
  await gerarPdfCotacoesV565(h.data,{titulo:'FRETES AUTORIZADOS',subtitulo:'Período: '+periodo.label,arquivo:'SOFISTICATTO_FRETES_AUTORIZADOS_'+freteValor('freteHistoricoInicioV565')+'_'+freteValor('freteHistoricoFimV565'),historico:h,previa,criterio:'Data de autorização • valores aprovados, não pagamentos'});
 }catch(e){alert('Não foi possível gerar o histórico: '+String(e.message||e))}finally{if(btn)btn.disabled=false;if(previewButton)previewButton.disabled=false}
}

function filtrarCotacoesAndamentoV564(){
  const busca=normalizarNomeEmail(freteValor("freteBuscaAndamento"));
  const filtroStatus=freteValor("freteFiltroStatus");
  const filtroPrioridade=freteValor("freteFiltroPrioridade");

  return freteAndamento.filter(c=>{
    const transportadoras=(c.frete_cotacao_respostas || [])
      .map(r=>r.frete_transportadoras?.nome || "")
      .join(" ");

    const texto=normalizarNomeEmail(
      `${c.cliente_nome} ${c.numero_nf || ""} ${transportadoras}`
    );

    return (!busca || texto.includes(busca)) &&
           (!filtroStatus || c.status===filtroStatus) &&
           (!filtroPrioridade || c.prioridade===filtroPrioridade) &&
           (!freteTransFiltroV565.size || (c.frete_cotacao_respostas||[]).some(r=>freteTransFiltroV565.has(freteIdV565(r))));
  });

}

function freteResumoDadosV564(c){
 const rows=(c.frete_cotacao_respostas||[]).map(r=>({id:r.id,transportadora_id:r.transportadora_id,nome:String(r.frete_transportadoras?.nome||r.transportadora_nome||'Transportadora não identificada'),tipo:String(r.tipo_frete||c.tipo_frete||'CIF'),protocolo:String(r.numero_cotacao||'').trim(),prazo:String(r.prazo||'').trim(),valor:Number.isFinite(Number(r.valor_frete))&&Number(r.valor_frete)>0?Number(r.valor_frete):null,autorizada:r.autorizada===true||r.status==='autorizada'}));
 const min=new Map();for(const r of rows)if(r.valor!==null)min.set(r.tipo,Math.min(min.get(r.tipo)??Infinity,r.valor));
 return rows.map(r=>({...r,menor:r.valor!==null&&r.valor===min.get(r.tipo),selecionavel:!!r.id&&!!r.transportadora_id&&!!r.protocolo&&!!r.prazo&&r.valor!==null&&!r.autorizada}));
}
function freteResumoHtmlV564(c){
 const esc=v=>escaparHtmlEmail(String(v??'')),rs=freteResumoDadosV564(c);
 if(!rs.length)return '<p style="color:#777">Nenhuma transportadora registrada.</p>';
 return '<div style="display:grid;gap:6px;margin-top:12px">'+rs.map(r=>'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 10px;border:1px solid '+(r.menor?'#93c9aa':'#e1dcef')+';border-radius:9px;background:'+(r.menor?'#f2fbf5':'#fff')+'"><div style="flex:1;min-width:190px"><strong>'+esc(freteNomeServicoV566(r))+'</strong> <small>('+esc(r.tipo)+')</small>'+(r.menor?' <small style="color:#17643b;font-weight:700">MENOR FRETE '+esc(r.tipo)+'</small>':'')+'<div style="display:flex;flex-wrap:wrap;gap:5px 15px;font-size:12px;margin-top:4px"><span>Protocolo: <b>'+esc(r.protocolo||'Pendente')+'</b></span><span>Frete: <b>'+esc(r.valor===null?'Pendente':moedaFrete(r.valor))+'</b></span><span>Prazo: <b>'+esc(r.prazo||'Pendente')+'</b></span></div></div>'+(r.autorizada?'<b style="color:#17643b">Autorizada</b>':r.selecionavel?'<button type="button" class="btn verde" data-frete-liberar-v564="'+esc(c.id)+'" data-frete-resposta-v564="'+esc(r.id)+'" style="width:auto">Liberar / coletar</button>':'<small>Aguardando dados</small>')+'</div>').join('')+'</div>';
}
let freteLiberacaoV564=false;
async function liberarResumoFreteV564(cotacaoId,respostaId){
 if(freteLiberacaoV564)return;freteLiberacaoV564=true;
 const disable=v=>document.querySelectorAll('[data-frete-liberar-v564]').forEach(b=>b.disabled=v);disable(true);
 let claimed=false;
 try{
  const [cq,rq,ag]=await Promise.all([banco.from('frete_cotacoes').select('*').eq('id',cotacaoId).single(),banco.from('frete_cotacao_respostas').select('*,frete_transportadoras(nome)').eq('cotacao_id',cotacaoId),banco.from('coleta_agendamentos').select('id').eq('cotacao_id',cotacaoId).neq('status','cancelado').limit(1)]);
  if(cq.error||rq.error||ag.error)throw Error('Não foi possível conferir os dados atuais.');
  const c=cq.data,rs=rq.data||[],r=rs.find(x=>String(x.id)===String(respostaId));
  if(!c||!r||!freteResumoDadosV564({...c,frete_cotacao_respostas:[r]})[0]?.selecionavel||['autorizada','cancelada'].includes(c.status)||c.transportadora_autorizada_id||rs.some(x=>x.autorizada===true||x.status==='autorizada'))throw Error('Cotação alterada, cancelada ou já autorizada. Atualize a lista.');
  if((ag.data||[]).length)throw Error('Já existe coleta não cancelada. Confira a aba Coletas.');
  const tr=freteTransportadoras.find(t=>String(t.id)===String(r.transportadora_id));
  if(!tr||typeof abrirColetaComDadosCotacao!=='function')throw Error('Transportadora ou módulo de coleta não localizado.');
  if(!confirm('A vendedora liberou esta transportadora?\n\nCotação '+c.numero+' — '+c.cliente_nome+'\n'+tr.nome+' ('+r.tipo_frete+')\nProtocolo: '+r.numero_cotacao+'\nFrete: '+moedaFrete(r.valor_frete)+'\nPrazo: '+r.prazo+'\n\nConfirmar autorização e abrir agendamento preenchido? Nenhuma solicitação será enviada agora.'))return;
  const now=new Date().toISOString(),login=usuarioLogado?.login;if(!login)throw Error('Sessão indisponível.');
  let q=banco.from('frete_cotacoes').update({transportadora_autorizada_id:r.transportadora_id,status:'autorizada',autorizado_em:now,autorizado_por:login,atualizado_em:now}).eq('id',c.id).eq('status',c.status);
  q=c.atualizado_em?q.eq('atualizado_em',c.atualizado_em):q.is('atualizado_em',null);
  const claim=await q.select('*').single();if(claim.error||!claim.data)throw Error('Autorização não confirmada ou cotação modificada por outro usuário. Atualize antes de repetir.');claimed=true;
  let p=banco.from('frete_cotacao_respostas').update({protocolo_usado_coleta:r.numero_cotacao,valor_usado_coleta:r.valor_frete,status:'autorizada',autorizada:true,autorizado_em:now,autorizado_por:login}).eq('id',r.id).eq('cotacao_id',c.id).eq('numero_cotacao',r.numero_cotacao).eq('valor_frete',r.valor_frete).eq('prazo',r.prazo);
  if(r.atualizado_em)p=p.eq('atualizado_em',r.atualizado_em);
  const chosen=await p.select('*').single();if(chosen.error||!chosen.data)throw Error('Resposta não confirmada. Confira a cotação no histórico antes de repetir.');
  const others=await banco.from('frete_cotacao_respostas').update({status:'nao_autorizada',autorizada:false}).eq('cotacao_id',c.id).neq('id',r.id);if(others.error)throw Error('Demais respostas não atualizadas; confira o histórico.');
  const check=await banco.from('coleta_agendamentos').select('id').eq('cotacao_id',c.id).neq('status','cancelado').limit(1);if(check.error||(check.data||[]).length)throw Error('Já existe coleta ou a conferência de duplicidade falhou. Abra o histórico.');
  await abrirColetaComDadosCotacao(claim.data,chosen.data,tr);
  mostrarBalaoSistema('Cotação liberada','Agendamento preenchido. Confira antes de enviar.');
 }catch(e){alert((claimed?'Autorização da cotação gravada; nenhuma nova coleta foi criada por esta operação. ':'')+String(e.message||e))}
 finally{freteLiberacaoV564=false;disable(false);try{await carregarCotacoesAndamento();await carregarHistoricoFrete();atualizarDashboardFretes()}catch(e){console.warn(e)}}
}
function fretePdfBytesV564(pages){
 // All PDF syntax is ASCII; JPEG streams are binary.
 const parts=[],offsets=[0];let size=0;
 const put=v=>{const b=typeof v==='string'?Uint8Array.from(v,c=>c.charCodeAt(0)):v;parts.push(b);size+=b.length};
 const obj=(id,items)=>{offsets[id]=size;put(id+' 0 obj\n');for(const x of items)put(x);put('\nendobj\n')};
 put('%PDF-1.4\n');put(new Uint8Array([37,226,227,207,211,10]));
 obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);obj(2,['<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>']);
 for(let i=0;i<pages.length;i++){const {bytes,w,h}=pages[i],id=3+i*3,stream='q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
  obj(id,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>']);
  obj(id+1,['<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n',bytes,'\nendstream']);
  obj(id+2,['<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream']);
 }
 const x=size;put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let i=1;i<offsets.length;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n');put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n');return parts;
}
function freteWrapV564(ctx,text,width){
 const lines=[];let line='';
 for(let w of String(text??'').split(/\s+/).filter(Boolean)){
  if(line&&ctx.measureText(line+' '+w).width>width){lines.push(line);line=''}
  while(w&&ctx.measureText(w).width>width){let cut=1;while(cut<w.length&&ctx.measureText(w.slice(0,cut+1)).width<=width)cut++;lines.push(w.slice(0,cut));w=w.slice(cut)}
  if(w)line=line?line+' '+w:w;
 }if(line||!lines.length)lines.push(line);return lines;
}


const FRETE_SERVICOS_CORREIOS_V566=Object.freeze({'03298':'PAC','04000':'PAC PC','03220':'SEDEX','04090':'SEDEX PC','03158':'SEDEX 10','03140':'SEDEX 12','03204':'SEDEX Hoje','03662':'SEDEX Hoje','04227':'Mini Envios','03301':'PAC Reverso','03247':'SEDEX Reverso','03310':'PAC — pagamento na entrega','03271':'SEDEX — pagamento na entrega','03328':'PAC — grandes formatos','03212':'SEDEX — grandes formatos','04286':'PAC Locker','04260':'SEDEX Locker'});
function freteNomeServicoV566(r){
 const nome=String(r?.nome||'Transportadora não identificada');
 if(!/\b(?:correios|coreios)\b/i.test(nome))return nome;
 const protocolo=String(r?.protocolo||'').trim(),match=protocolo.match(/^(?:(?:correios|coreios)\s*[-:]?\s*)?(\d{5})$/i);
 if(match){const servico=FRETE_SERVICOS_CORREIOS_V566[match[1]];return servico?'Correios — '+servico:'Correios — Serviço '+match[1]+' (não identificado)'}
 return nome;
}
function freteTotaisPdfV566(data){
 let total=0,cif=0,fob=0,outros=0,semValor=0,alternativas=false;
 for(const c of data){
  const rs=c.respostas||[];if(rs.length>1)alternativas=true;
  for(const r of rs){
   if(r.valor===null||r.valor===undefined||String(r.valor).trim()===''){semValor++;continue}
   const v=Math.round(Number(r.valor)*100);if(!Number.isSafeInteger(v)||v<0){semValor++;continue}
   total+=v;if(r.tipo==='CIF')cif+=v;else if(r.tipo==='FOB')fob+=v;else outros+=v;
  }
 }
 return {total,cif,fob,outros,semValor,alternativas};
}
function freteBaixarBlobV566(blob,nome){
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=nome;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
let freteModalPdfV566=null;
function freteAbrirPdfV566(blob,nome){
 if(freteModalPdfV566)freteModalPdfV566.close();
 const url=URL.createObjectURL(blob),dialog=document.createElement('dialog'),panel=document.createElement('section'),bar=document.createElement('header'),title=document.createElement('strong'),frame=document.createElement('iframe');
 dialog.style.cssText='border:0;padding:0;border-radius:14px;width:min(1120px,96vw);max-width:96vw;height:92vh;max-height:94vh;margin:auto;overflow:hidden;box-shadow:0 18px 60px #0006;background:white;color:#34235b';
 dialog.setAttribute('aria-label','Visualização do relatório de cotações');
 panel.style.cssText='width:100%;height:100%;display:flex;flex-direction:column;min-height:0';
 bar.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 16px;background:#f6f3fc';
 title.textContent=nome;title.style.cssText='flex:1;min-width:160px;overflow-wrap:anywhere;font:600 14px Arial';
 frame.title='Prévia do relatório PDF';frame.style.cssText='border:0;flex:1;min-height:0;width:100%;background:#eee';
 const btn=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.style.cssText='border:0;border-radius:8px;padding:10px 14px;background:#55489c;color:white;font:600 13px Arial;cursor:pointer';b.onclick=fn;return b};
 const print=btn('Imprimir',()=>{try{if(!frame.contentWindow)throw Error('Visualizador indisponível');frame.contentWindow.focus();frame.contentWindow.print()}catch(e){alert('Use o botão de impressão do visualizador de PDF ou baixe o arquivo para imprimir.')}});print.disabled=true;
 const download=btn('Baixar PDF',()=>freteBaixarBlobV566(blob,nome)),close=btn('Fechar',()=>dialog.close());
 frame.onload=()=>{print.disabled=false};
 dialog.addEventListener('close',()=>{frame.src='about:blank';dialog.remove();URL.revokeObjectURL(url);if(freteModalPdfV566===dialog)freteModalPdfV566=null},{once:true});
 dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()});
 bar.append(title,print,download,close);panel.append(bar,frame);dialog.append(panel);document.body.appendChild(dialog);
 try{dialog.showModal();freteModalPdfV566=dialog;frame.src=url}catch(e){dialog.remove();URL.revokeObjectURL(url);throw e}
}

async function baixarRelatorioCotacoesV564(previa=false){
 const button=document.getElementById('freteBaixarRelatorioV564'),previewButton=document.getElementById('freteVisualizarRelatorioV566'),lista=filtrarCotacoesAndamentoV564();
 if(!lista.length){alert('Nenhuma cotação corresponde aos filtros atuais.');return}
 if(button?.disabled||previewButton?.disabled)return;if(button)button.disabled=true;if(previewButton)previewButton.disabled=true;
 try{
  const mode=freteValor('freteRelatorioModoV565')||'todos',scope=freteValor('freteRelatorioEscopoV565')||'marcadas';
  const ids=scope==='todas'?new Set():freteTransFiltroV565;
  const data=lista.map(c=>({numero:c.numero,cliente:c.cliente_nome,destino:[c.cidade_destino,c.uf_destino].filter(Boolean).join('/'),status:statusFreteLabel(c.status),respostas:freteSelecionarRespostasV565(freteResumoDadosV564(c),ids,mode)})).filter(c=>c.respostas.length||(!ids.size&&mode==='todos'));
  if(!data.length){alert('Nenhuma resposta atende aos critérios do relatório.');return}
  const names={todos:'Todas as respostas',menor:'Menor valor por cotação e modalidade (empates incluídos)',prazo:'Menor prazo por cotação, modalidade e unidade comparável (empates incluídos)',ordenar_valor:'Ordenado por valor',ordenar_prazo:'Ordenado por tipo de prazo e duração'};
  const criterio=(ids.size?'Somente transportadoras marcadas':'Todas as transportadoras das cotações filtradas')+' • '+(names[mode]||names.todos)+(mode==='prazo'?' • úteis, corridos, horas e não especificados separados; prazos ambíguos omitidos':'');
  await gerarPdfCotacoesV565(data,{criterio,previa});
 }catch(e){alert('Não foi possível gerar o relatório: '+String(e.message||e))}finally{if(button)button.disabled=false;if(previewButton)previewButton.disabled=false}
}
async function gerarPdfCotacoesV565(data,op={}){
  const totais=freteTotaisPdfV566(data);
  const logo=await new Promise(resolve=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>resolve(null);im.src='/assets/sofisticatto-logo.jpeg'});
  const W=1240,H=1754,M=65,MAX=H-100,inner=W-2*M,purple='#534599',ink='#23213c',muted='#655e76';
  let canvas,ctx,y,pages=[],page=0;const date=new Date().toLocaleString('pt-BR');
  const font=(n,b=false)=>ctx.font=(b?'bold ':'')+n+'px Arial,sans-serif';
  const txt=(s,x,yy,color=ink)=>{ctx.fillStyle=color;ctx.fillText(String(s),x,yy)};
  function finish(){if(!canvas)return;font(21);txt('SOFISTICATTO COSMÉTICOS  •  Uso interno',M,H-44,muted);ctx.textAlign='right';txt('Página '+page,W-M,H-44,muted);ctx.textAlign='left';const bytes=Uint8Array.from(atob(canvas.toDataURL('image/jpeg',0.92).split(',')[1]),v=>v.charCodeAt(0));pages.push({bytes,w:W,h:H});canvas=null}
  function next(){finish();page++;canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle=purple;ctx.fillRect(M,48,inner,9);
   if(logo){const scale=Math.min(250/logo.naturalWidth,100/logo.naturalHeight);ctx.drawImage(logo,M,75,logo.naturalWidth*scale,logo.naturalHeight*scale)}else{font(30,true);txt('SOFISTICATTO',M,120,purple)}
   ctx.textAlign='right';font(38,true);txt(op.titulo||'RELATÓRIO DE COTAÇÕES',W-M,106,purple);font(22);txt(op.subtitulo||('Em andamento  |  '+date),W-M,145,muted);ctx.textAlign='left';ctx.fillStyle='#f3effb';ctx.fillRect(M,181,inner,52);font(23,true);txt(data.length+' cotação(ões)  •  '+data.reduce((n,c)=>n+c.respostas.length,0)+' resposta(s) / modalidade(s)',M+16,214,purple);y=257;
   if(!op.historico){ctx.fillStyle='#f3effb';ctx.fillRect(M,y,inner,98);font(29,true);txt('TOTAL DOS FRETES EXIBIDOS: '+moedaFrete(totais.total/100),M+16,y+37,purple);font(21);txt('CIF: '+moedaFrete(totais.cif/100)+'   |   FOB: '+moedaFrete(totais.fob/100)+(totais.outros?'   |   Outros: '+moedaFrete(totais.outros/100):''),M+16,y+75,muted);y+=114;font(20);const nota=(totais.alternativas?'Soma das opções exibidas, inclusive alternativas do mesmo pedido; não é valor a pagar.':'Soma dos valores exibidos; não representa fretes pagos.')+(totais.semValor?' '+totais.semValor+' resposta(s) sem valor excluída(s).':'');const ls=freteWrapV564(ctx,nota,inner);ls.forEach((l,i)=>txt(l,M,y+21+i*25,muted));y+=ls.length*25+12;}
   if(op.criterio){font(20);const lines=freteWrapV564(ctx,op.criterio,inner);lines.forEach((l,i)=>txt(l,M,y+22+i*25,muted));y+=lines.length*25+16}
  }
  function header(c,cont=false){font(27,true);const lines=freteWrapV564(ctx,'Cotação '+String(c.numero??'—')+' — '+String(c.cliente||'Cliente não informado')+(cont?' (continuação)':''),inner-30);const height=lines.length*34+60;if(y+height+95>MAX)next();ctx.fillStyle='#f0edf8';ctx.fillRect(M,y,inner,height);ctx.fillStyle=purple;ctx.fillRect(M,y,7,height);font(27,true);lines.forEach((l,i)=>txt(l,M+18,y+32+i*34,purple));font(20);txt([c.destino,c.status].filter(Boolean).join('  •  '),M+18,y+height-16,muted);y+=height+8}
  function row(c,r){font(25,true);const name=freteWrapV564(ctx,freteNomeServicoV566(r)+' ('+r.tipo+')',inner-35);font(23);const vals=freteWrapV564(ctx,(/\b(?:correios|coreios)\b/i.test(r.nome)&&/^(?:(?:correios|coreios)\s*[-:]?\s*)?\d{5}$/i.test(r.protocolo||'')?'CÓDIGO DO SERVIÇO: ':'PROTOCOLO: ')+(r.protocolo||'Pendente')+'  |  VALOR FRETE: '+(r.valor===null?(op.historico?'Não confirmado':'Pendente'):moedaFrete(r.valor))+'  |  PRAZO: '+(r.prazo||'Pendente'),inner-35);const height=33+name.length*32+vals.length*30;
   if(y+height>MAX){next();header(c,true)}
   ctx.fillStyle=r.menor?'#f2fbf5':'#fff';ctx.fillRect(M,y,inner,height);ctx.strokeStyle='#dcd8e7';ctx.lineWidth=1.5;ctx.strokeRect(M,y,inner,height);font(25,true);name.forEach((l,i)=>txt(l,M+16,y+32+i*32,r.menor?'#17643b':ink));font(23);vals.forEach((l,i)=>txt(l,M+16,y+32+name.length*32+i*30,ink));y+=height+7;
  }
  function resumoHistorico(h){
   font(30,true);txt('RESUMO POR TRANSPORTADORA',M,y+30,purple);y+=50;
   function totalLine(label,v){font(24,true);txt(label,M+12,y+30,purple);ctx.textAlign='right';txt(moedaFrete(v/100),W-M-12,y+30,purple);ctx.textAlign='left';y+=39}
   totalLine('Total aprovado (CIF + FOB + outros)',h.total);totalLine('CIF — remetente',h.cif);totalLine('FOB — destinatário',h.fob);if(h.outros)totalLine('Outras modalidades / não informado',h.outros);
   font(21);const warning='Valores autorizados, não comprovam pagamento. '+h.semValor+' cotação(ões) sem valor confirmado, excluídas dos totais; '+h.inconsistentes+' com resposta autorizada inconsistente.';
   const wl=freteWrapV564(ctx,warning,inner);wl.forEach((l,i)=>txt(l,M,y+23+i*26,muted));y+=wl.length*26+20;
   function columns(){if(y+50>MAX)next();ctx.fillStyle=purple;ctx.fillRect(M,y,inner,42);font(19,true);txt('Transportadora',M+12,y+27,'#fff');txt('Qtd.',M+475,y+27,'#fff');ctx.textAlign='right';txt('CIF',M+690,y+27,'#fff');txt('FOB',M+875,y+27,'#fff');txt('Total',W-M-12,y+27,'#fff');ctx.textAlign='left';y+=42}
   columns();for(const g of h.grupos){font(21,true);const ls=freteWrapV564(ctx,g.nome+(g.semValor?' ('+g.semValor+' sem valor)':''),450);const hh=Math.max(45,ls.length*26+14);if(y+hh>MAX){next();columns()}ctx.fillStyle='#f4f1fa';ctx.fillRect(M,y,inner,hh);font(21,true);ls.forEach((l,i)=>txt(l,M+12,y+25+i*26));font(21);txt(g.cotacoes,M+480,y+25);ctx.textAlign='right';txt(moedaFrete(g.cif/100),M+690,y+25);txt(moedaFrete(g.fob/100),M+875,y+25);font(21,true);txt(moedaFrete(g.total/100),W-M-12,y+25,purple);ctx.textAlign='left';y+=hh+3}y+=26;
   if(y+120>MAX)next();font(28,true);txt('DETALHAMENTO DAS COTAÇÕES LIBERADAS',M,y+30,purple);y+=53;
  }
  next();if(op.historico)resumoHistorico(op.historico);for(const c of data){header(c);if(c.respostas.length)for(const r of c.respostas)row(c,r);else{font(23);txt('Nenhuma resposta registrada.',M+15,y+29,muted);y+=52}y+=22}finish();
  const blob=new Blob(fretePdfBytesV564(pages),{type:'application/pdf'}),nome=(op.arquivo||('SOFISTICATTO_RELATORIO_COTACOES_'+new Date().toISOString().slice(0,10)))+'.pdf';if(op.previa)freteAbrirPdfV566(blob,nome);else freteBaixarBlobV566(blob,nome);
}

function montarCotacoesAndamento(){
  const box=document.getElementById("freteListaAndamento");
  if(!box) return;

  montarFiltroTransportadorasV565();
  const lista=filtrarCotacoesAndamentoV564();
  const contador=document.getElementById("freteFiltroContagemV565");if(contador)contador.textContent=lista.length+" de "+freteAndamento.length+" cotação(ões)";
  box.innerHTML=lista.length ? lista.map(c=>{
    const respostas=c.frete_cotacao_respostas || [];
    const total=Number(c.total_solicitacoes || respostas.length || 0);
    const respondidas=respostas.filter(r=>r.numero_cotacao || Number(r.valor_frete)>0 || r.prazo).length;
    const percentual=total ? Math.min(100,Math.round(respondidas/total*100)) : 0;
    const esperaBase=c.atualizado_em || c.created_at;

    return `<div class="frete-andamento-card prioridade-${c.prioridade || "normal"}">
      <div>
        <div class="frete-andamento-topo">
          <h3>Cotação ${String(c.numero || "").padStart(2,"0")} — ${escaparHtmlEmail(c.cliente_nome)}</h3>
          <span class="frete-chip ${c.status}">${statusFreteLabel(c.status)}</span>
          <span class="frete-chip prioridade-${c.prioridade || "normal"}">${prioridadeFreteLabel(c.prioridade)}</span>
        </div>

        <div class="frete-andamento-meta">
          <span><b>NF:</b> ${escaparHtmlEmail(c.numero_nf || "-")}</span>
          <span><b>Destino:</b> ${escaparHtmlEmail([c.cidade_destino,c.uf_destino].filter(Boolean).join("/") || "-")}</span>
          <span><b>Tipo:</b> ${c.tipo_frete}</span>
          <span><b>Respostas:</b> ${respondidas} de ${total}</span>
          <span><b>Espera:</b> <span class="frete-tempo-alerta ${classeTempoFrete(esperaBase)}">${tempoEsperaFrete(esperaBase)}</span></span>
          ${c.lembrete_em ? `<span><b>Lembrete:</b> ${new Date(c.lembrete_em).toLocaleString("pt-BR")}</span>` : ""}
        </div>

        <div class="frete-progresso">
          <div class="frete-progresso-barra"><span style="width:${percentual}%"></span></div>
          <small>${percentual}% das respostas recebidas</small>
        </div>
        ${freteResumoHtmlV564(c)}
      </div>

      <div class="frete-andamento-acoes">
        <button class="btn azul" onclick="abrirCotacaoFrete('${c.id}')">Continuar cotação</button>
        <button class="btn verde" onclick="reenviarSolicitacoesFrete('${c.id}')">Reenviar solicitações</button>
        <button class="btn roxo" onclick="definirStatusCotacaoFrete('${c.id}','aguardando_autorizacao')">Enviada à vendedora</button>
        <button class="btn vermelho" onclick="definirStatusCotacaoFrete('${c.id}','cancelada')">Cancelar</button>
      </div>
    </div>`;
  }).join("") : '<div class="texto-vazio">Nenhuma cotação em andamento.</div>';
  for(const b of box.querySelectorAll("[data-frete-liberar-v564]")){b.disabled=freteLiberacaoV564;b.onclick=()=>liberarResumoFreteV564(b.dataset.freteLiberarV564,b.dataset.freteRespostaV564)}
}

function atualizarKpisAndamentoFrete(){
  const box=document.getElementById("freteAndamentoKpis");
  if(!box) return;

  const contar=status=>freteAndamento.filter(c=>c.status===status).length;
  box.innerHTML=`
    <div class="frete-kpi"><span>Em andamento</span><b>${freteAndamento.length}</b></div>
    <div class="frete-kpi"><span>Aguardando retorno</span><b>${contar("aguardando_retorno")}</b></div>
    <div class="frete-kpi"><span>Retorno parcial</span><b>${contar("retorno_parcial")}</b></div>
    <div class="frete-kpi"><span>Aguardando vendedora</span><b>${contar("aguardando_autorizacao")}</b></div>
  `;
}

function iniciarAtualizacaoTempoFrete(){
  if(freteTimerAndamento) clearInterval(freteTimerAndamento);
  freteTimerAndamento=setInterval(()=>{
    if(document.getElementById("fretePainelAndamento")?.classList.contains("ativo")){
      montarCotacoesAndamento();
    }
    verificarLembretesFrete();
  },60000);
}

function verificarLembretesFrete(){
  const agora=Date.now();
  freteAndamento.forEach(c=>{
    if(!c.lembrete_em || c.lembrete_disparado) return;
    if(new Date(c.lembrete_em).getTime()>agora) return;

    const chave=`frete_lembrete_${c.id}_${c.lembrete_em}`;
    if(localStorage.getItem(chave)) return;
    localStorage.setItem(chave,"1");

    if(typeof notificarChrome==="function"){
      notificarChrome(
        "Cotação pendente",
        `${c.cliente_nome} ainda está aguardando retorno.`
      );
    }
    if(typeof mostrarBalaoSistema==="function"){
      mostrarBalaoSistema("Cotação pendente",c.cliente_nome);
    }
  });
}

async function reenviarSolicitacoesFrete(id){
  await abrirCotacaoFrete(id);
  mostrarPainelFrete("nova");
  setTimeout(()=>{
    const primeiro=document.querySelector("#fretePreviews .frete-preview-card");
    primeiro?.scrollIntoView({behavior:"smooth",block:"start"});
  },200);
}

async function carregarHistoricoFrete(){
  freteInicializarPeriodoV565();
  const resposta = await banco
    .from("frete_cotacoes")
    .select("*,frete_transportadoras!frete_cotacoes_transportadora_autorizada_id_fkey(nome),frete_cotacao_respostas(*,frete_transportadoras(nome))")
    .order("created_at", { ascending:false });

  if(resposta.error){
    console.warn("Histórico de fretes:", resposta.error.message);
    return;
  }

  freteHistorico = resposta.data || [];
  montarHistoricoFrete();
  atualizarDashboardFretes();
}

function montarHistoricoFrete(){
  const tbody = freteCampo("freteTabelaHistorico");
  if(!tbody) return;

  const busca = normalizarNomeEmail(freteValor("freteBuscaHistorico"));

  const lista = freteHistorico.filter(cotacao => {
    const texto = normalizarNomeEmail(
      `${cotacao.cliente_nome} ${cotacao.numero_nf || ""} ${cotacao.frete_transportadoras?.nome || ""}`
    );
    return !busca || texto.includes(busca);
  });

  tbody.innerHTML = lista.length
    ? lista.map(cotacao => {
        const cliente = clienteFretePorId(cotacao.cliente_id);
        const vendedora = (emailVendedoras || []).find(
          v => String(v.id) === String(cotacao.vendedora_id || cliente?.vendedora_id)
        );

        return `<tr>
          <td>${String(cotacao.numero || "").padStart(2,"0")}</td>
          <td>${new Date(cotacao.created_at).toLocaleString("pt-BR")}</td>
          <td>${escaparHtmlEmail(cotacao.cliente_nome)}</td>
          <td>${escaparHtmlEmail(cotacao.numero_nf || "")}</td>
          <td>${cotacao.tipo_frete}</td>
          <td>${escaparHtmlEmail(cotacao.frete_transportadoras?.nome || "Aguardando")}</td>
          <td>${escaparHtmlEmail(vendedora?.nome || "")}</td>
          <td>
            <button class="btn azul" onclick="abrirCotacaoFrete('${cotacao.id}')">Abrir</button>
            <button class="btn vermelho" onclick="excluirCotacaoFrete('${cotacao.id}')">Excluir</button>
          </td>
        </tr>`;
      }).join("")
    : '<tr><td colspan="8">Nenhuma cotação localizada.</td></tr>';
}

async function abrirCotacaoFrete(id){
  const cotacao =
    freteAndamento.find(c => String(c.id) === String(id)) ||
    freteHistorico.find(c => String(c.id) === String(id));
  if(!cotacao) return;

  mostrarPainelFrete("nova");

  const set = (campo, valor) => {
    const el = freteCampo(campo);
    if(el){el.value=valor??"";window.PortalMasks?.apply(el);}
  };

  freteLimparCorreiosV592();
  freteXmlDestV591=null;
  freteFiscalLimparV603();
  set("freteCotacaoId", cotacao.id);
  set("freteCliente",cotacao.cliente_id);
  set("freteClienteBusca",cotacao.cliente_nome);
  set("freteClienteNome",cotacao.cliente_nome);
  set("freteCpfCnpj", cotacao.cpf_cnpj_destino);
  set("freteCep", cotacao.cep_destino);
  set("freteCidade", cotacao.cidade_destino);
  set("freteUf", cotacao.uf_destino);
  set("freteEndereco", cotacao.endereco_destino);
  set("freteBairro", cotacao.bairro_destino);
  set("freteNumeroNf", cotacao.numero_nf);
  set("freteValorNf", Number(cotacao.valor_nf || 0).toLocaleString("pt-BR",{minimumFractionDigits:2}));
  set("freteVolumes", cotacao.volumes);
  set("fretePeso", cotacao.peso_total);
  set("freteMedidas", cotacao.medidas);
  set("freteMaterial", cotacao.material);
  set("freteEmbalagem", cotacao.embalagem);
  set("freteColeta", cotacao.coleta);
  set("freteSolicitante", cotacao.solicitante);
  set("fretePrioridade", cotacao.prioridade || "normal");
  set("freteLembreteMinutos", "");
  set("freteGnreModo", cotacao.gnre_modo);
  set("freteOrigemProduto", cotacao.origem_produto);
  set("freteGnreValor", Number(cotacao.gnre_estimado || 0).toLocaleString("pt-BR",{minimumFractionDigits:2}));
  if(cotacao.gnre_modo==="automatico")freteCampo("freteFiscalStatusV603").textContent="Valor antigo registrado; importe o XML ou consulte o histórico para recalcular.";
  if(cotacao.gnre_modo==="automatico")freteCampo("freteAliquotaInfo").value="Valor histórico, não confirmado.";

  selecionarTipoFrete(cotacao.tipo_frete);

  freteRespostasAtuais = (cotacao.frete_cotacao_respostas || []).map(r => ({
    ...r,
    tipo_frete: r.tipo_frete || cotacao.tipo_frete || "CIF",
    transportadora_nome: r.frete_transportadoras?.nome || ""
  }));

  document.querySelectorAll(".frete-trans-check").forEach(check => {
    check.checked = freteRespostasAtuais.some(
      r => String(r.transportadora_id) === String(check.value)
    );
  });

  freteOpcoesCorreios=freteValidarSnapshotV592(cotacao.opcoes_correios);
  document.querySelectorAll(".frete-trans-check").forEach(check=>{if(tiposRespostaFrete(cotacao.tipo_frete).some(t=>freteOpcoesCorreios[chaveRespostaFrete(check.value,t)]?.length))check.checked=true;});
  gerarCotacoesFrete();
  for(const [chave,ops] of Object.entries(freteOpcoesCorreios)){if(!ops.length)continue;const menor=ops.reduce((a,b)=>Number(a.valor)<=Number(b.valor)?a:b);renderizarOpcoesCorreios(chave,ops,menor.coProduto);}
  atualizarMensagemVendedoraFrete();
}

async function excluirCotacaoFrete(id){
  if(!confirm("Excluir esta cotação e todas as respostas?")) return;

  const resposta = await banco.from("frete_cotacoes").delete().eq("id", id);
  if(resposta.error) alert(resposta.error.message);
  else carregarHistoricoFrete();
}

// V95: atualiza sugestões ao alterar o destino
document.addEventListener('input',e=>{if(['freteCidade','freteUf','freteCep'].includes(e.target?.id)&&typeof atualizarSugestoesTransportadoras==='function') atualizarSugestoesTransportadoras();});
document.addEventListener('change',e=>{if(['freteCidade','freteUf','freteCep'].includes(e.target?.id)&&typeof atualizarSugestoesTransportadoras==='function') atualizarSugestoesTransportadoras();});

// V417 — teste sem emissão. A chave administrativa existente protege a operação.
async function testarGnreHomologacao(){
 const el=document.getElementById('gnreDiagnosticoResultado');if(!el)return;
 el.textContent='Verificando certificado, TLS e serviço GNRE...';
 try{
  const chave=await obterChaveIntegracoesCotacao();if(!chave){el.textContent='Teste cancelado: autorização administrativa necessária.';return;}
  const resposta=await fetch('/api/integracoes?action=gnre-diagnostico',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:'{}'});
  const dados=await resposta.json();
  const diagnosticoRede=dados.dns?` | DNS: ${(dados.dns.ips||[]).join(', ')||'não resolvido'}`:'';
  const diagnosticoConexao=dados.conexao?` | Rede: IP remoto=${dados.conexao.ip_remoto||'indisponível'}; TLS=${dados.conexao.protocolo||'não estabelecido'}; certificado validado=${dados.conexao.autorizado===true?'sim':'não'}`:'';
  const certificadoServidor=dados.cert_servidor?` | HTTPS do servidor: CN=${dados.cert_servidor.subject_cn||'indisponível'}; SAN=${dados.cert_servidor.subject_alt_name||'indisponível'}; emissor=${dados.cert_servidor.issuer_cn||'indisponível'}; validade=${dados.cert_servidor.valido_ate||'indisponível'}`:'';
  const linhas=(dados.etapas||[]).map(x=>`${x.ok?'✓':'✗'} ${x.etapa}: ${x.descricao||x.codigo|| (x.http_status?'HTTP '+x.http_status:'OK')}`).join(' | ');
  if(!resposta.ok||!dados.ok){el.textContent=`Diagnóstico GNRE — etapa: ${dados.etapa||'desconhecida'}; código: ${dados.codigo||'não informado'}; ${dados.erro||'Falha desconhecida'}. ${linhas}${diagnosticoRede}${diagnosticoConexao}${certificadoServidor}`;return;}
  el.textContent=`Conexão GNRE estabelecida! Ambiente: ${dados.ambiente}; serviço: ${dados.servico}; HTTP ${dados.http_status}; ${dados.tempo_ms} ms. ${linhas}. Nenhuma guia foi emitida.`;
 }catch(erro){el.textContent='Diagnóstico GNRE: falha ao consultar a API. '+String(erro.message||erro);}
}

// V423: gestão do A1 no servidor, com acesso administrativo.
async function gnreCertReqV423(method,body){const chave=await obterChaveIntegracoesCotacao();if(!chave)throw Error('Autorização administrativa necessária.');const r=await fetch('/api/integracoes?action=gnre-certificado',{method,headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.erro||'Falha ao configurar o certificado.');return d;}
async function salvarCertGnreV423(){const status=document.getElementById('gnreCertStatusV423'),arquivo=document.getElementById('gnreCertArquivoV423')?.files?.[0],senhaEl=document.getElementById('gnreCertSenhaV423');if(!arquivo||!senhaEl?.value){status.textContent='Selecione um arquivo PFX/P12 e informe a senha.';return;}if(!/\.(pfx|p12)$/i.test(arquivo.name)||arquivo.size>250000||arquivo.size<100){status.textContent='Selecione um PFX/P12 válido com até 250 KB.';return;}status.textContent='Validando e salvando certificado no servidor...';try{const bytes=new Uint8Array(await arquivo.arrayBuffer());let bin='';for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192));const result=await gnreCertReqV423('POST',{arquivoBase64:btoa(bin),senha:senhaEl.value});status.textContent=result.mensagem;}catch(e){status.textContent='Erro: '+e.message;}finally{senhaEl.value='';document.getElementById('gnreCertArquivoV423').value='';}}
async function statusCertGnreV423(){const el=document.getElementById('gnreCertStatusV423');try{const d=await gnreCertReqV423('GET');el.textContent=d.cadastrado?'Certificado cifrado cadastrado no portal. Atualizado em: '+new Date(d.atualizado_em).toLocaleString('pt-BR'):'Sem certificado cadastrado no portal; diagnóstico usará configuração da Vercel, se existir.';}catch(e){el.textContent=e.message;}}
async function excluirCertGnreV423(){if(!confirm('Remover o certificado GNRE cadastrado no portal?'))return;const el=document.getElementById('gnreCertStatusV423');try{await gnreCertReqV423('DELETE');el.textContent='Certificado do portal removido.';}catch(e){el.textContent=e.message;}}

/* V592 — snapshot limitado de serviços e limpeza independente do rascunho interno. */
function freteValidarSnapshotV592(raw){
 const out={};if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 for(const [k,ops] of Object.entries(raw).slice(0,60)){
  if(!/^[a-zA-Z0-9_-]+_(CIF|FOB)$/.test(k)||!Array.isArray(ops))continue;
  const lista=ops.slice(0,40).filter(o=>o&&/^\d{5}$/.test(String(o.coProduto))&&Number.isFinite(Number(o.valor))&&Number(o.valor)>0&&!o.erro).map(o=>({coProduto:String(o.coProduto),servico:String(o.servico||'').slice(0,160),valor:Number(o.valor),prazoDias:Number(o.prazoDias)>0?Number(o.prazoDias):null}));
  if(lista.length)out[k]=lista;
 }
 return out;
}
function freteSnapshotCorreiosV592(dados){
 const permitido={};for(const id of dados.transportadoras_ids||[])for(const tipo of tiposRespostaFrete(dados.tipo_frete)){const k=chaveRespostaFrete(id,tipo);if(freteOpcoesCorreios[k])permitido[k]=freteOpcoesCorreios[k];}
 return freteValidarSnapshotV592(permitido);
}
function freteLimparCorreiosV592(){freteGeracaoCorreiosV592++;freteOpcoesCorreios={};}
async function salvarCotacaoEPrepararNovaV592(){
 const salva=await salvarCotacaoFrete();
 if(salva){limparCotacaoFrete();mostrarPainelFrete('nova');}
 return salva;
}


/* V597 — relação de fretes autorizados; consulta explícita, seleção e PDF locais. */
const freteRelacaoV597={rows:[],periodo:null,marcados:new Set(),busy:false,versao:0};
function fretePrepararRelacaoV597(rows,periodo){
 const out=[],seen=new Set();let excluidas=0;
 for(const c of rows||[]){
  const id=String(c.id??''),t=Date.parse(c.autorizado_em);
  if(!id||seen.has(id)||c.status!=='autorizada'||!Number.isFinite(t)||t<Date.parse(periodo.a)||t>=Date.parse(periodo.b))continue;
  seen.add(id);
  const h=freteHistoricoDadosV565([c]),d=h.data[0],r=d?.respostas?.[0];
  if(!r||r.valor===null||h.inconsistentes||!Number.isSafeInteger(Math.round(r.valor*100))){excluidas++;continue}
  out.push({id,transportadoraId:String(c.transportadora_autorizada_id),transportadora:r.nome,servico:freteNomeServicoV566(r),numero:String(c.numero??''),nf:String(c.numero_nf??''),cliente:String(c.cliente_nome??''),tipo:r.tipo,data:new Date(t).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),centavos:Math.round(r.valor*100)});
 }
 return {rows:out,excluidas};
}
function freteFiltrarRelacaoV597(rows,transportadora,busca=''){
 const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const q=norm(busca);
 return rows.filter(r=>(!transportadora||r.transportadoraId===transportadora)&&(!q||norm([r.numero,r.nf,r.cliente,r.servico,...(r.rastreios||[])].join(' ')).includes(q)));
}
function freteResumoRelacaoV597(rows,ids){
 const selecionadas=rows.filter(r=>ids.has(r.id));
 return {selecionadas,total:selecionadas.reduce((a,r)=>a+r.centavos,0)};
}
const freteRelElV597=id=>document.getElementById('freteRel'+id+'V597');
function freteRelPeriodoV597(){return fretePeriodoV565(freteValor('freteHistoricoInicioV565'),freteValor('freteHistoricoFimV565'))}
function freteRelInvalidarV597(){
 freteRelacaoV597.versao++;freteRelacaoV597.rows=[];freteRelacaoV597.periodo=null;freteRelacaoV597.marcados.clear();
 const t=freteRelElV597('Transportadora');if(t)t.replaceChildren(new Option('Todas as transportadoras',''));
 if(freteRelElV597('Status'))freteRelElV597('Status').textContent='Clique em Carregar relação para consultar o período.';
 freteRelRenderV597();
}
async function freteConsultarRelacaoV597(db,periodo){
 const rows=[],size=250;
 for(let offset=0;offset<20000;offset+=size){
  const q=await db.from('frete_cotacoes').select('id,numero,numero_nf,cliente_nome,cidade_destino,uf_destino,tipo_frete,status,autorizado_em,transportadora_autorizada_id,frete_transportadoras!frete_cotacoes_transportadora_autorizada_id_fkey(nome),frete_cotacao_respostas(id,transportadora_id,tipo_frete,autorizada,status,numero_cotacao,protocolo_usado_coleta,valor_frete,valor_usado_coleta,prazo,frete_transportadoras(nome))').eq('status','autorizada').gte('autorizado_em',periodo.a).lt('autorizado_em',periodo.b).order('autorizado_em',{ascending:true}).order('id',{ascending:true}).range(offset,offset+size-1);
  if(q.error||!Array.isArray(q.data))throw Error(q.error?.message||'Consulta não confirmada.');
  rows.push(...q.data);if(q.data.length<size)return rows;
 }
 throw Error('Período muito extenso. Reduza o intervalo para obter a relação completa.');
}
async function freteRelCarregarV597(){
 const s=freteRelacaoV597;if(s.busy)return;
 let periodo;try{periodo=freteRelPeriodoV597()}catch(e){freteRelInvalidarV597();freteRelElV597('Status').textContent=e.message;return}
 freteRelInvalidarV597();const versao=s.versao;s.busy=true;freteRelElV597('Carregar').disabled=true;freteRelElV597('Status').textContent='Consultando fretes autorizados…';
 try{
  const result=fretePrepararRelacaoV597(await freteConsultarRelacaoV597(banco,periodo),periodo);
  if(versao!==s.versao)return;
  let avisoRastreio='';
  try{await freteCarregarCodigosV598(banco,result.rows)}catch{avisoRastreio=' Não foi possível consultar os códigos de rastreio; a relação de valores continua disponível.';for(const r of result.rows)if(freteEhCorreiosV598(r))r.rastreiosIndisponiveis=true;}
  if(versao!==s.versao)return;
  s.rows=result.rows;s.periodo=periodo;
  const map=new Map(s.rows.map(r=>[r.transportadoraId,r.transportadora]));
  const t=freteRelElV597('Transportadora');for(const [id,nome] of [...map].sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')))t.add(new Option(nome,id));
  freteRelElV597('Status').textContent=result.rows.length+' cotação(ões) com valor autorizado confirmado.'+(result.excluidas?' '+result.excluidas+' registro(s) sem valor confirmado ou com autorização inconsistente foram excluídos.':'')+avisoRastreio;
  freteRelRenderV597();
 }catch(e){if(versao===s.versao)freteRelElV597('Status').textContent='Não foi possível carregar a relação: '+String(e.message||e)}
 finally{s.busy=false;freteRelElV597('Carregar').disabled=false}
}
function freteRelVisiveisV597(){return freteFiltrarRelacaoV597(freteRelacaoV597.rows,freteRelElV597('Transportadora')?.value||'',freteRelElV597('Busca')?.value||'')}
function freteRelFiltroV597(){freteRelacaoV597.marcados.clear();freteRelRenderV597()}
function freteRelAtualizarResumoV597(){
 const rows=freteRelVisiveisV597(),s=freteRelacaoV597,r=freteResumoRelacaoV597(rows,s.marcados),all=freteRelElV597('Todos');if(!all)return;
 all.checked=rows.length>0&&r.selecionadas.length===rows.length;all.indeterminate=r.selecionadas.length>0&&r.selecionadas.length<rows.length;all.disabled=!rows.length;
 freteRelElV597('Resumo').textContent=r.selecionadas.length+' de '+rows.length+' selecionada(s) — Total autorizado: '+moedaFrete(r.total/100);
 for(const id of ['Visualizar','Baixar'])freteRelElV597(id).disabled=!r.selecionadas.length;
}
function freteRelRenderV597(){
 const body=freteRelElV597('Tabela');if(!body)return;
 const rows=freteRelVisiveisV597();body.replaceChildren();
 for(const r of rows){
  const tr=document.createElement('tr'),td=document.createElement('td'),check=document.createElement('input');
  check.type='checkbox';check.style.width='auto';check.setAttribute('aria-label','Selecionar cotação '+r.numero);check.checked=freteRelacaoV597.marcados.has(r.id);
  check.onchange=()=>{if(check.checked)freteRelacaoV597.marcados.add(r.id);else freteRelacaoV597.marcados.delete(r.id);freteRelAtualizarResumoV597()};td.append(check);tr.append(td);
  for(const value of [r.numero,r.data,r.cliente,r.nf,r.tipo,r.servico,freteTextoRastreioV598(r),moedaFrete(r.centavos/100)]){const cell=document.createElement('td');cell.textContent=value;tr.append(cell)}
  body.append(tr);
 }
 if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=9;td.textContent='Nenhum frete autorizado na relação atual.';tr.append(td);body.append(tr)}
 freteRelAtualizarResumoV597();
}
function freteRelTodosV597(v){const s=freteRelacaoV597;s.marcados.clear();if(v)for(const r of freteRelVisiveisV597())s.marcados.add(r.id);freteRelRenderV597()}
async function freteRelPdfV597(previa){
 const s=freteRelacaoV597,periodo=s.periodo;if(!periodo)return;
 const atual=freteRelPeriodoV597();if(atual.a!==periodo.a||atual.b!==periodo.b){freteRelInvalidarV597();return}
 const {selecionadas,total}=freteResumoRelacaoV597(freteRelVisiveisV597(),s.marcados);if(!selecionadas.length)return;
 try{
  const logo=await new Promise(resolve=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>resolve(null);im.src='/assets/sofisticatto-logo.jpeg'});
  const W=1240,H=1754,M=62,inner=W-2*M,max=H-110,purple='#534599',pages=[];let canvas,ctx,y,page=0;
  const font=(n,b=false)=>ctx.font=(b?'bold ':'')+n+'px Arial,sans-serif';
  const txt=(t,x,yy,color='#24213c')=>{ctx.fillStyle=color;ctx.fillText(String(t),x,yy)};
  const widths=[83,125,252,90,65,155,200,146],labels=['Cotação','Autorização','Cliente','NF','Tipo','Transportadora','Rastreio Correios','Valor'];
  function finish(){if(!canvas)return;font(19);txt('SOFISTICATTO COSMÉTICOS • Valores autorizados, não comprovam pagamento.',M,H-48);ctx.textAlign='right';txt('Página '+page,W-M,H-48);ctx.textAlign='left';pages.push({bytes:Uint8Array.from(atob(canvas.toDataURL('image/jpeg',0.92).split(',')[1]),v=>v.charCodeAt(0)),w:W,h:H});canvas=null}
  function next(){finish();page++;canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle=purple;ctx.fillRect(M,48,inner,9);
   if(logo){const z=Math.min(230/logo.naturalWidth,90/logo.naturalHeight);ctx.drawImage(logo,M,75,logo.naturalWidth*z,logo.naturalHeight*z)}else{font(28,true);txt('SOFISTICATTO',M,110,purple)}
   ctx.textAlign='right';font(34,true);txt('RELAÇÃO DE FRETES AUTORIZADOS',W-M,105,purple);font(23);txt('Período: '+periodo.label,W-M,145);ctx.textAlign='left';
   ctx.fillStyle='#f0edf8';ctx.fillRect(M,178,inner,65);font(25,true);txt(selecionadas.length+' cotação(ões) selecionada(s)',M+14,219,purple);ctx.textAlign='right';txt('TOTAL: '+moedaFrete(total/100),W-M-14,219,purple);ctx.textAlign='left';
   y=268;ctx.fillStyle=purple;ctx.fillRect(M,y,inner,44);font(19,true);let x=M;labels.forEach((l,i)=>{txt(l,x+7,y+29,'#fff');x+=widths[i]});y+=44;
  }
  next();let n=0;
  for(const r of selecionadas){font(20);const values=[r.numero,r.data,r.cliente,r.nf,r.tipo,r.servico,freteTextoRastreioV598(r),moedaFrete(r.centavos/100)],lines=values.map((v,i)=>freteWrapV564(ctx,v,widths[i]-14));const hh=Math.max(44,Math.max(...lines.map(l=>l.length))*25+18);
   if(y+hh>max){next();font(20)}
   ctx.fillStyle=n++%2?'#f7f5fb':'#fff';ctx.fillRect(M,y,inner,hh);let x=M;
   lines.forEach((ls,i)=>{font(20,i===7);ls.forEach((l,j)=>txt(l,x+7,y+27+j*25));x+=widths[i]});ctx.strokeStyle='#e0dced';ctx.beginPath();ctx.moveTo(M,y+hh);ctx.lineTo(W-M,y+hh);ctx.stroke();y+=hh;
  }
  finish();const blob=new Blob(fretePdfBytesV564(pages),{type:'application/pdf'}),nome='SOFISTICATTO_RELACAO_FRETES_AUTORIZADOS.pdf';if(previa)freteAbrirPdfV566(blob,nome);else freteBaixarBlobV566(blob,nome);
 }catch(e){alert('Não foi possível gerar a relação: '+String(e.message||e))}
}


/* V598 — códigos existentes, somente por vínculo exato cotação/coleta/transportadora. */
function freteEhCorreiosV598(r){return /\b(?:correios|coreios)\b/i.test(String(r?.transportadora||''))}
function freteCodigoObjetoV598(v){const s=String(v??'').trim().toUpperCase();return /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(s)?s:''}
function freteCanceladoV598(v){return /cancelad|cancelled|canceled/i.test(String(v||''))}
function freteTextoRastreioV598(r){return r.rastreiosIndisponiveis?'Não consultado':(r.rastreios||[]).join(' ')||'—'}
function freteVincularCodigosV598(rows,coletas,rastros){
 const byQuote=new Map(rows.filter(freteEhCorreiosV598).map(r=>[r.id,r]));
 const byColeta=new Map(),validos=new Map(),bloqueados=new Map();
 function add(map,id,v){const code=freteCodigoObjetoV598(v);if(!code)return;if(!map.has(id))map.set(id,new Set());map.get(id).add(code)}
 for(const a of coletas){
  const r=byQuote.get(String(a.cotacao_id));if(!r||String(a.transportadora_id)!==r.transportadoraId)continue;
  const id=r.id,p=a.pre??a.dados?.prepostagem_correios,cs=a.canceladas??a.dados?.prepostagens_correios_canceladas;
  for(const x of Array.isArray(cs)?cs:[])add(bloqueados,id,x.codigoObjeto);
  const objects=p?(Array.isArray(p.prepostagens)&&p.prepostagens.length?p.prepostagens:[p]):[];
  const cancelada=freteCanceladoV598(a.status);
  if(!cancelada)byColeta.set(String(a.id),r);
  for(const x of objects){const cancel=cancelada||freteCanceladoV598(x.statusCorreios)||freteCanceladoV598(p?.statusCorreios)||x.cancelada_em;add(cancel?bloqueados:validos,id,x.codigoObjeto)}
  if(cancelada)add(bloqueados,id,a.protocolo_rastreio);
  else add(validos,id,a.protocolo_rastreio);
 }
 for(const t of rastros){
  const r=byColeta.get(String(t.coleta_agendamento_id));if(!r||String(t.transportadora_id)!==r.transportadoraId||t.sentido!=='saida')continue;
  add(freteCanceladoV598(t.status)?bloqueados:validos,r.id,t.protocolo_rastreio);
 }
 for(const r of rows){r.rastreios=[...(validos.get(r.id)||[])].filter(code=>!bloqueados.get(r.id)?.has(code));}
}
async function freteBuscarLotesV598(db,table,columns,field,ids){
 const out=[],size=250;
 for(let i=0;i<ids.length;i+=50){
  const lote=ids.slice(i,i+50);let done=false;
  for(let offset=0;offset<20000;offset+=size){
   const q=await db.from(table).select(columns).in(field,lote).order('id',{ascending:true}).range(offset,offset+size-1);
   if(q.error||!Array.isArray(q.data))throw Error('Consulta de rastreio não confirmada.');
   out.push(...q.data);if(q.data.length<size){done=true;break}
  }
  if(!done)throw Error('Relação de rastreios muito extensa.');
 }
 return out;
}
async function freteCarregarCodigosV598(db,rows){
 const ids=[...new Set(rows.filter(freteEhCorreiosV598).map(r=>r.id))];if(!ids.length)return;
 const coletas=await freteBuscarLotesV598(db,'coleta_agendamentos','id,cotacao_id,transportadora_id,status,protocolo_rastreio,pre:dados->prepostagem_correios,canceladas:dados->prepostagens_correios_canceladas','cotacao_id',ids);
 const byQuote=new Map(rows.filter(freteEhCorreiosV598).map(r=>[r.id,r]));
 const coletaIds=[...new Set(coletas.filter(a=>!freteCanceladoV598(a.status)&&String(a.transportadora_id)===byQuote.get(String(a.cotacao_id))?.transportadoraId).map(a=>a.id))];
 const rastros=await freteBuscarLotesV598(db,'logistica_rastreamentos','id,coleta_agendamento_id,transportadora_id,sentido,status,protocolo_rastreio','coleta_agendamento_id',coletaIds);
 freteVincularCodigosV598(rows,coletas,rastros);
}

/* V603 — memória fiscal por documento/UF; sem emissão. */
let freteFiscalXmlV603=null,freteFiscalHistV603=null,freteFiscalSeqV603=0;
const freteFiscalChaveV603=()=>freteValor('freteCpfCnpj').replace(/\D/g,'')+'|'+freteValor('freteUf').toUpperCase();
function freteFiscalLimparV603(){freteFiscalSeqV603++;freteFiscalXmlV603=null;freteFiscalHistV603=null;const ck=freteCampo('freteFiscalConfirmarV603');if(ck)ck.checked=false;const info=freteCampo('freteFiscalStatusV603');if(info)info.textContent='Selecione o cliente ou importe XML autorizado.';}
async function freteFiscalHistoricoV603(){
 if(freteFiscalXmlV603)return;
 const key=freteFiscalChaveV603(),[documento,uf]=key.split('|'),s=freteCampo('freteFiscalStatusV603');if(!s)return;
 if(freteFiscalHistV603?.key===key)return;
 freteFiscalHistV603=null;const ck=freteCampo('freteFiscalConfirmarV603');if(ck)ck.checked=false;
 const v=++freteFiscalSeqV603;
 if(!/^(?:\d{11}|\d{14})$/.test(documento)||!/^[A-Z]{2}$/.test(uf)){s.textContent='Informe CPF/CNPJ e UF para consultar o histórico.';return}
 s.textContent='Consultando memória fiscal…';
 try{const r=await fetch('/api/integracoes?action=gnre-fiscal-v603',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({modo:'historico',documento,uf})}),d=await r.json();
 if(v!==freteFiscalSeqV603||key!==freteFiscalChaveV603())return;
 if(!r.ok||!d.ok)throw Error('Consulta não confirmada.');
 freteFiscalHistV603={key,h:d.historico};
 s.textContent=d.historico?'Última referência: NF '+d.historico.nf+' | '+d.historico.receitas.join(' + ')+' | '+(d.historico.origem==='arquivo_confirmado'?'arquivo emitido':'vínculo indireto pela cotação')+'. Confirme que a NF anterior não foi cancelada, que a guia continua válida e que a operação atual é equivalente antes de estimar.':'Nenhuma guia anterior vinculada. Importe o XML ou confira com o fiscal.';
 if(d.historico&&freteValor('freteGnreModo')==='nao')freteCampo('freteGnreModo').value='automatico';
 calcularGnreFrete();
 }catch(e){if(v===freteFiscalSeqV603)s.textContent='Histórico indisponível; não presumir receita.';}
}
function freteFiscalAtualizarRespostasV603(valor){const v=valor===null?0:valor/100;for(const r of freteRespostasAtuais||[])r.gnre_valor=v;if(typeof document!=='undefined')document.querySelectorAll('[id^="freteRespGnre_"]').forEach(e=>{e.value=valor===null?'':v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})});}
function freteEstimativaParcialXml(result,total){
  if(!total || result.total!==null || !result.pendente || result.receitas.length!==1) return null;
  const [difal]=result.receitas;
  if(difal.receita!=='100102' || !Number.isSafeInteger(difal.centavos) || difal.centavos<=0) return null;
  // O FCP omitido não equivale a zero. Não aproveitar valores inválidos ou misturados com ST.
  if(total.getElementsByTagName('vFCPUFDest').length || total.getElementsByTagName('vICMSUFDest').length!==1) return null;
  for(const tag of ['vST','vFCPST']){
    const campos=total.getElementsByTagName(tag);
    if(campos.length && (campos.length!==1 || campos[0].textContent.trim()!=='0.00')) return null;
  }
  return difal.centavos;
}
function freteFiscalAplicarV603(campo,info){
 const xml=freteFiscalXmlV603,fmt=n=>(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
 if(xml&&xml.key===freteFiscalChaveV603()&&xml.nf===freteValor('freteNumeroNf')&&xml.valor===numeroFrete(freteValor('freteValorNf'))){
 if(xml.result.total===null && xml.estimativaParcial>0){
   campo.value=fmt(xml.estimativaParcial);
   freteFiscalAtualizarRespostasV603(xml.estimativaParcial);
   info.value='Estimativa parcial do XML • conferir FCP';
   return;
 }
 const r=xml.result;campo.value=r.total!==null?fmt(r.total):'';freteFiscalAtualizarRespostasV603(r.total);info.value=r.dispensa?'Não necessita de GNRE — Prestacon 15/12/2026, NF 51353.':r.total!==null?'Valores do XML: '+r.receitas.map(x=>x.receita).join(' + ')+' — conferir obrigação.':'Pendente de conferência fiscal — '+r.avisos[0];return;
 }
 if(xml){campo.value='';freteFiscalAtualizarRespostasV603(null);info.value='XML não corresponde aos dados atuais; reimporte a NF-e. Não usar histórico como substituto.';return;}
 const hist=freteFiscalHistV603?.key===freteFiscalChaveV603()?freteFiscalHistV603.h:null;
 const aliq=freteAliquotas.find(a=>a.uf===freteValor('freteUf').toUpperCase()&&a.origem_produto===freteValor('freteOrigemProduto'));
 const v=hist&&freteCampo('freteFiscalConfirmarV603')?.checked?GnreFiscalV603.estimar(numeroFrete(freteValor('freteValorNf')),aliq,hist.receitas):null;
 campo.value=v===null?'':fmt(v);freteFiscalAtualizarRespostasV603(v);info.value=v===null?'Pendente: XML ou histórico com operação confirmada.':'Estimativa por tabela: '+hist.receitas.join(' + ')+' — não é valor oficial.';
}
if(typeof document!=='undefined')document.addEventListener('change',e=>{if(['freteCpfCnpj','freteUf','freteNumeroNf'].includes(e.target?.id)){freteFiscalLimparV603();calcularGnreFrete();freteFiscalHistoricoV603()}});
