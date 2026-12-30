
/* =========================================================
   AGENDAMENTO DE COLETA — V40 RASTREIO MULTITRANSPORTADORAS
   ========================================================= */
let coletaModelos=[],coletaAgendamentos=[],coletaTransportadoras=[],coletaIntegracoesSSW=[],coletaInicializado=false;
// V506: evita dois INSERTs concorrentes por duplo clique na mesma aba.
// A unicidade final e garantida pelo indice parcial do Financeiro02.
let coletaRegistroExternoEmAndamento=false;
let coletaEscopoVendedora={carregado:false,ids:new Set(),nomes:new Set()};
async function carregarEscopoVendedoraColetas(){
  if(!usuarioEhVendedoraRastreio?.()){coletaEscopoVendedora={carregado:true,ids:new Set(),nomes:new Set()};return;}
  const idsVend=(typeof idsVendedoraUsuario==="function")?[...idsVendedoraUsuario()]:[String(usuarioLogado?.vendedora_id||"")].filter(Boolean);
  if(!idsVend.length){coletaEscopoVendedora={carregado:true,ids:new Set(),nomes:new Set()};return;}
  let q=banco.from("email_clientes").select("id,nome,vendedora_id");
  q=idsVend.length===1?q.eq("vendedora_id",idsVend[0]):q.in("vendedora_id",idsVend);
  const r=await q;
  const dados=r.error?[]:(r.data||[]);
  coletaEscopoVendedora={carregado:true,ids:new Set(dados.map(x=>String(x.id))),nomes:new Set(dados.map(x=>normalizarNomeEmail(x.nome||"")))};
}
function registroPermitidoVendedora(clienteId,nome){
  if(!usuarioEhVendedoraRastreio?.())return true;
  if(!coletaEscopoVendedora.carregado)return false;
  return (clienteId&&coletaEscopoVendedora.ids.has(String(clienteId))) || coletaEscopoVendedora.nomes.has(normalizarNomeEmail(nome||""));
}


const COLETA_MODELOS_PADRAO=[
 {nome:"Modelo 1 — WhatsApp",texto:`Para solicitar *Coleta*:

Nome: *{{solicitante}}*
Telefone de onde iremos coletar: *{{telefone_origem}}*
Frete pago pelo remetente ou destino: *{{tipo_frete}}*
CNPJ da origem: *{{cnpj_origem}} {{razao_origem}}*
CNPJ do destino: *{{cnpj_destino}} {{razao_destino}}*
Cidade destino: *{{cidade_destino}}*
Qtd. de volumes: *{{volumes}} Vol*
Peso: *{{peso}} Kg*
Tipo de mercadoria: *{{mercadoria}}, vão em {{embalagem}}*
Até que horas podemos coletar? *{{horario_limite}}*
FACHADA E PONTO DE REFERÊNCIA: *{{referencia}}*

{{localizacao}}`},
 {nome:"Modelo 2 — Dados para coleta",texto:`Dados para *Coleta:*

Nome e telefone do solicitante: *{{solicitante}} — {{telefone_origem}}*
CNPJ do remetente: *{{cnpj_origem}} {{razao_origem}}*
CNPJ do tomador do frete: *{{cnpj_destino}} {{razao_destino}}*
Endereço completo da coleta: *{{endereco_origem}}*
Quantidade de volume: *{{volumes}}*
Peso aproximado: *{{peso}} Kg*
Natureza da nota: *{{natureza}}*
O que é a mercadoria?: *{{mercadoria}}*
A empresa fica aberta até as 17:30 h?: *{{horario_limite}}*
Endereço de coleta: *{{endereco_origem}}*

{{localizacao}}`},
 {nome:"Modelo 3 — Completo",texto:`* CNPJ do remetente ou do local de coleta: *{{cnpj_origem}} {{razao_origem}}*
* CEP e Cidade origem (coleta): *{{cep_origem}}*
* CEP e Cidade Destino (entrega): *{{cep_destino}} — {{cidade_destino}}*
* Endereço de Coleta: *{{endereco_origem}}*

* Valor total da nota fiscal: *{{valor_nf}}*
* Quantidade de volumes: *{{volumes}}*
* Medidas dos volumes (altura x largura x comprimento): *{{medidas}}*
* Peso total: *{{peso}} Kg*

* Tipo de produto?: *{{mercadoria}}*
* Tipo de embalagem?: *{{embalagem}}*
* Horário de atendimento para coleta?: *{{horario_limite}}*
* Possui pausa?: *{{pausa}}*

* CNPJ do destino: *{{cnpj_destino}} {{razao_destino}}*
* Frete pago pelo *{{tipo_frete}}*
* N° da NF: *{{numero_nf}}*

{{localizacao}}`}
];

function ce(id){return document.getElementById(id)}
function cv(id){return ce(id)?.value?.trim()||""}
function coletaMoeda(v){let n=Number(String(v||"").replace(/\./g,"").replace(",","."));return Number.isFinite(n)&&n? n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):""}
function mostrarPainelColeta(p){if(usuarioEhComercialRastreio?.()&&!["rodonaves","saidas","entregues"].includes(p))p="rodonaves";["nova","historico","rodonaves","saidas","entregues","entradas","transportadoras","modelos"].forEach(x=>{ce("coletaPainel"+x[0].toUpperCase()+x.slice(1))?.classList.toggle("ativo",x===p);ce("coletaTab"+x[0].toUpperCase()+x.slice(1))?.classList.toggle("ativo",x===p)});if(p==="historico")montarHistoricoColetas();if(p==="rodonaves"){carregarPainelRodonaves();iniciarSincronizacaoAutomaticaColetas()}else{pararSincronizacaoAutomaticaColetas()}if(p==="saidas"){carregarRastreamentosLogistica("saida");iniciarAtualizacaoAutomaticaRastreios()}else if(p==="entregues"){carregarRastreamentosEntregues();iniciarAtualizacaoAutomaticaRastreios()}else{pararAtualizacaoAutomaticaRastreios()}if(p==="entradas")carregarRastreamentosLogistica("entrada");if(p==="transportadoras")carregarTransportadorasLogistica();if(p==="modelos")montarModelosColeta()}
async function inicializarModuloColetas(){if(coletaInicializado){atualizarPreviaColeta();return}coletaInicializado=true;await Promise.all([carregarTransportadorasColeta(),carregarModelosColeta(),carregarAgendamentosColeta()]);montarClientesColeta();atualizarPreviaColeta()}
async function carregarTransportadorasColeta(){const [r,ri]=await Promise.all([banco.from("frete_transportadoras").select("*").order("nome"),banco.from("transportadora_integracoes").select("convite_id,transportadora_nome,coleta_ativa,integracao_tipo,status_tecnico,ambiente_atual")]);coletaTransportadoras=r.error?[]:r.data||[];coletaIntegracoesSSW=ri.error?[]:(ri.data||[]).filter(x=>x.coleta_ativa&&String(x.integracao_tipo||"").toLowerCase()==="webservice");const opts='<option value="">Selecione</option>'+coletaTransportadoras.map(t=>`<option value="${t.id}">${escaparHtmlEmail(t.nome||"")}</option>`).join("");ce("coletaTransportadoraId").innerHTML=opts;ce("coletaModeloTransportadoraId").innerHTML='<option value="">Modelo geral</option>'+opts.replace('<option value="">Selecione</option>','')}
async function carregarModelosColeta(){const r=await banco.from("coleta_modelos").select("*").eq("ativo",true).order("nome");coletaModelos=r.error?[]:r.data||[];if(!coletaModelos.length)coletaModelos=COLETA_MODELOS_PADRAO.map((m,i)=>({id:`padrao-${i+1}`,...m,ativo:true}));ce("coletaModeloId").innerHTML=coletaModelos.map(m=>`<option value="${m.id}">${escaparHtmlEmail(m.nome)}</option>`).join("");montarModelosColeta()}
async function carregarAgendamentosColeta(){
  await carregarEscopoVendedoraColetas();
  const r=await banco.from("coleta_agendamentos").select("*,frete_transportadoras(nome),coleta_modelos(nome)").order("created_at",{ascending:false});
  coletaAgendamentos=r.error?[]:r.data||[];
  if(usuarioEhVendedoraRastreio?.()) coletaAgendamentos=coletaAgendamentos.filter(a=>registroPermitidoVendedora(a.cliente_id,a.cliente_nome));
  montarHistoricoColetas();
}
function montarClientesColeta(){const dl=ce("coletaClientesLista");if(!dl)return;dl.innerHTML=(emailClientes||[]).map(c=>`<option value="${escaparHtmlEmail(c.nome||"")}"></option>`).join("")}
function pesquisarClienteColeta(){ce("coletaClienteId").value="";const q=normalizarNomeEmail(cv("coletaClienteBusca"));const box=ce("coletaClienteResultados");if(q.length<2){box.style.display="none";return}const raw=cv("coletaClienteBusca"),doc=/^[\d\s.\/-]+$/.test(raw)?raw.replace(/\D/g,""):"";const lista=(emailClientes||[]).filter(c=>normalizarNomeEmail([c.nome,c.cpf_cnpj,c.cidade,c.uf].filter(Boolean).join(" ")).includes(q)||(doc.length>=2&&String(c.cpf_cnpj||"").replace(/\D/g,"").includes(doc))).slice(0,12);box.innerHTML=lista.map(c=>`<button type="button" class="coleta-resultado" onclick="selecionarClienteColeta('${c.id}')"><strong>${escaparHtmlEmail(c.nome||"")}</strong><span>${escaparHtmlEmail([c.cpf_cnpj,c.cidade,c.uf].filter(Boolean).join(" • "))}</span></button>`).join("")||'<div class="frete-cliente-sem-resultado">Nenhum cliente encontrado.</div>';box.style.display="block"}
function selecionarClienteColetaPorNome(){const c=(emailClientes||[]).find(x=>normalizarNomeEmail(x.nome)===normalizarNomeEmail(cv("coletaClienteBusca")));if(c)selecionarClienteColeta(c.id)}
async function vincularVendedoraClienteColeta(){
  const id=ce("coletaClienteId")?.value;
  if(!id)return alert("Selecione primeiro um cliente na pesquisa inteligente.");
  const cliente=(emailClientes||[]).find(c=>String(c.id)===String(id));
  if(!cliente)return alert("Cliente não encontrado no cadastro.");
  if(typeof selecionarVendedoraSofisticatto!=="function")return alert("Lista de vendedoras indisponível.");
  const vid=await selecionarVendedoraSofisticatto("Vendedora responsável por "+(cliente.nome||"cliente"));
  if(!vid)return;
  const botao=ce("coletaVendedoraBotao");if(botao)botao.disabled=true;
  try{
    const r=await banco.from("email_clientes").update({vendedora_id:vid}).eq("id",id).select("id,nome,vendedora_id").single();
    if(r.error)throw r.error;
    Object.assign(cliente,{vendedora_id:r.data.vendedora_id});
    atualizarVendedoraClienteColeta();
    alert("Vendedora salva no cadastro do cliente.");
  }catch(e){alert("Não foi possível salvar a vendedora: "+e.message)}
  finally{if(botao)botao.disabled=false;}
}
function atualizarVendedoraClienteColeta(){
  const info=ce("coletaVendedoraInfo"),botao=ce("coletaVendedoraBotao");if(!info||!botao)return;
  const c=(emailClientes||[]).find(x=>String(x.id)===String(ce("coletaClienteId")?.value));
  const v=(typeof emailVendedoras!=="undefined"?emailVendedoras:[]).find(x=>String(x.id)===String(c?.vendedora_id||""));
  info.textContent=c?"Vendedora: "+(v?.nome||"Não informada"):"Selecione um cliente para definir a vendedora";
  botao.textContent=c?.vendedora_id?"Editar vendedora":"Vincular vendedora";
  botao.disabled=!c;
}
// V580 — Itens vinculados à NF-e e ao destinatário, nunca à lista global da última etiqueta.
let coletaItensNfeV580=null;
function extrairItensNfeColetaV580(xml){
 const get=(r,t)=>r?.getElementsByTagNameNS?.('*',t)[0]?.textContent?.trim()||r?.getElementsByTagName(t)[0]?.textContent?.trim()||'';
 const nodes=(r,t)=>Array.from(r?.getElementsByTagNameNS?.('*',t)||r?.getElementsByTagName(t)||[]);
 if(!xml||nodes(xml,'parsererror').length)throw Error('XML inválido.');
 const infs=nodes(xml,'infNFe');
 if(infs.length!==1)throw Error('Selecione o XML de uma única NF-e.');
 const inf=infs[0],ide=nodes(inf,'ide')[0],dest=nodes(inf,'dest')[0];
 const chave=String(inf.getAttribute('Id')||'').replace(/^NFe/i,'');
 const numero=get(ide,'nNF'),documento=get(dest,'CNPJ')||get(dest,'CPF');
 if(!/^\d{44}$/.test(chave)||chave.slice(20,22)!=='55'||!numero||String(Number(chave.slice(25,34)))!==String(Number(numero))||!/^\d{11}$|^\d{14}$/.test(documento))throw Error('NF-e sem identificação válida.');
 const itens=nodes(inf,'det').map(det=>{
   const p=nodes(det,'prod')[0],descricao=get(p,'xProd'),q=get(p,'qCom'),v=get(p,'vUnCom');
   if(!descricao||!/^\d+(?:\.\d+)?$/.test(q)||!/^\d+(?:\.\d+)?$/.test(v)||!Number.isFinite(Number(q))||!Number.isFinite(Number(v))||Number(q)<=0||Number(v)<0)throw Error('Item da NF-e sem descrição, quantidade ou valor comercial válido.');
   return {descricao,conteudo:descricao,quantidade:Number(q),valor:Number(v),codigo:get(p,'cProd'),unidade:get(p,'uCom')};
 });
 if(!itens.length)throw Error('NF-e sem produtos.');
 return {chave,numero,documento,itens};
}
function itensNfeCorrespondemV580(meta,d){
 const dig=x=>String(x??'').replace(/\D/g,'');
 const chave=dig(d?.chave_nfe||d?.chave_nf),numero=dig(d?.numero_nf),doc=dig(d?.cnpj_destino);
 return !!(meta&&Array.isArray(meta.itens)&&meta.itens.length&&chave&&chave===meta.chave&&numero&&Number(numero)===Number(meta.numero)&&doc&&doc===meta.documento);
}
function itensNfeDoFormularioV580(){
 return itensNfeCorrespondemV580(coletaItensNfeV580,{chave_nfe:cv('coletaChaveNfeFiscal'),numero_nf:cv('coletaNumeroNf'),cnpj_destino:cv('coletaCnpjDestino')})?coletaItensNfeV580:null;
}
function validarItensDeclaracaoV580(itens){
 return Array.isArray(itens)&&itens.length>0&&itens.every(x=>typeof x.descricao==='string'&&x.descricao.trim().length>=5&&x.descricao.trim().length<=100&&Number.isSafeInteger(x.quantidade)&&x.quantidade>0&&typeof x.valor==='number'&&Number.isFinite(x.valor)&&x.valor>0);
}

async function importarXmlAgendamentoColeta(arquivo,enderecoConfirmado=null){
  if(!arquivo)return;
  if(!/\.xml$/i.test(arquivo.name)||arquivo.size>5*1024*1024)return alert("Selecione um arquivo XML de até 5 MB.");
  try{
    const xml=new DOMParser().parseFromString(await arquivo.text(),"application/xml");
    if(xml.getElementsByTagName("parsererror").length)throw Error("XML inválido.");
    const inf=xml.getElementsByTagName("infNFe")[0];
    if(!inf)throw Error("Este arquivo não contém uma NF-e.");
    const get=(root,tag)=>root?.getElementsByTagName(tag)[0]?.textContent?.trim()||"";
    const ide=inf.getElementsByTagName("ide")[0],dest=inf.getElementsByTagName("dest")[0],total=inf.getElementsByTagName("ICMSTot")[0],transp=inf.getElementsByTagName("transp")[0];
    const nf=get(ide,"nNF"),chave=String(inf.getAttribute("Id")||"").replace(/^NFe/i,"");
    if(!/^\d{44}$/.test(chave)||!nf)throw Error("NF-e sem chave válida ou número.");
    const nome=get(dest,"xNome"),doc=get(dest,"CNPJ")||get(dest,"CPF");
    const itensNfe=extrairItensNfeColetaV580(xml);
    const atual=ce("coletaNumeroNf")?.value?.trim();
    if(atual&&atual!==nf&&!confirm("A NF atual é "+atual+" e o XML é da NF "+nf+". Substituir os dados?"))return;
    const endereco=dest?.getElementsByTagName("enderDest")[0];
    const enderecoXml={coletaCepDestino:get(endereco,"CEP"),coletaEnderecoDestino:get(endereco,"xLgr"),coletaNumeroDestino:get(endereco,"nro"),coletaBairroDestino:get(endereco,"xBairro"),coletaComplementoDestino:get(endereco,"xCpl"),coletaCidadeDestino:[get(endereco,"xMun"),get(endereco,"UF")].filter(Boolean).join("/")};
    const rodape=EnderecoEntregaV572.deNfe(inf),original=EnderecoEntregaV572.original(endereco);
    const escolha=enderecoConfirmado?{dados:enderecoConfirmado}:await EnderecoEntregaV572.escolher(rodape,original);
    if(escolha?.manual)throw Error('Confira o endereço do rodapé manualmente antes de importar a coleta.');
    if(escolha?.dados){const d=escolha.dados;Object.assign(enderecoXml,{coletaCepDestino:d.cep,coletaEnderecoDestino:d.endereco,coletaNumeroDestino:d.numero,coletaBairroDestino:d.bairro,coletaComplementoDestino:d.complemento,coletaCidadeDestino:[d.cidade,d.uf].filter(Boolean).join('/')});}
    const enderecoSeparadoXml=separarNumeroLogradouroColeta(enderecoXml.coletaEnderecoDestino,enderecoXml.coletaNumeroDestino);
    enderecoXml.coletaEnderecoDestino=enderecoSeparadoXml.logradouro;
    enderecoXml.coletaNumeroDestino=enderecoSeparadoXml.numero;
    const volumes=Array.from(transp?.getElementsByTagName("vol")||[]);
    const soma=(tag)=>volumes.reduce((acc,v)=>{const x=get(v,tag).replace(",",".");return acc+(x&&Number.isFinite(Number(x))?Number(x):0)},0);
    const quantidade=soma("qVol"),pesoBruto=soma("pesoB"),pesoLiquido=soma("pesoL");
    const especie=volumes.map(v=>get(v,"esp")).find(Boolean);
    const campos={coletaNumeroNf:nf,coletaRazaoDestino:nome,coletaCnpjDestino:doc,coletaValorNf:(()=>{const valor=Number(get(total,"vNF"));return Number.isFinite(valor)?valor.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):""})(),coletaNatureza:get(ide,"natOp")};
    if(quantidade>0)campos.coletaVolumes=String(quantidade);
    if(pesoBruto>0||pesoLiquido>0)campos.coletaPeso=String(pesoBruto||pesoLiquido).replace(".",",");
    if(especie)campos.coletaEmbalagem=especie;
    // A seleção do cliente vem antes dos campos da NF, pois ela preenche o endereço cadastrado.
    const cliente=(emailClientes||[]).find(c=>doc&&String(c.cpf_cnpj||c.cnpj||c.documento||"").replace(/\D/g,"")===doc.replace(/\D/g,""));
    if(cliente)selecionarClienteColeta(cliente.id);
    else {if(ce("coletaClienteId"))ce("coletaClienteId").value="";if(ce("coletaClienteBusca"))ce("coletaClienteBusca").value=nome;atualizarVendedoraClienteColeta();}
    for(const [id,val] of Object.entries(campos))if(val&&ce(id)){ce(id).value=val;window.PortalMasks?.apply(ce(id));}
    const normalizar=(v)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
    const ids=Object.keys(enderecoXml);
    const divergentes=ids.filter(id=>enderecoXml[id]&&normalizar(enderecoXml[id])!==normalizar(ce(id)?.value));
    let usarXml=!!escolha?.dados||!cliente;
    if(!escolha?.dados&&cliente&&divergentes.length){
      const rotulos={coletaCepDestino:"CEP",coletaEnderecoDestino:"Logradouro",coletaNumeroDestino:"Número",coletaBairroDestino:"Bairro",coletaComplementoDestino:"Complemento",coletaCidadeDestino:"Cidade/UF"};
      const descricao=ids.map(id=>(rotulos[id]||id)+": "+(enderecoXml[id]||"-")).join("\n");
      usarXml=confirm("O endereço da NF-e é diferente do cadastro de "+(nome||"cliente")+".\n\nEndereço do XML:\n"+descricao+"\n\nDeseja usar o endereço do XML SOMENTE nesta coleta?\n\nCancelar mantém o endereço cadastrado. Os demais dados da NF serão importados normalmente.");
    }
    if(usarXml)for(const [id,val] of Object.entries(enderecoXml))if((val||escolha?.dados)&&ce(id)){ce(id).value=val||'';window.PortalMasks?.apply(ce(id));}
    if(ce('coletaNumeroDestino'))ce('coletaNumeroDestino').dataset.entregaRodapeV575=escolha?.dados?'1':'';
    if(escolha?.dados&&!enderecoXml.coletaNumeroDestino)alert('NF '+nf+' importada. Endereço de entrega reconhecido. Informe o número do imóvel no campo Número destino antes de salvar ou solicitar a coleta.');
    const campoChave=ce("coletaChaveNfeFiscal");if(campoChave)campoChave.value=chave;
    coletaItensNfeV580=itensNfe;
    if(typeof atualizarPreviaColeta==="function")atualizarPreviaColeta();
    const info=ce("coletaXmlStatus");if(info)info.textContent="NF "+nf+" importada. "+itensNfe.itens.length+" item(ns) da nota disponíveis para os Correios. "+(cliente&&divergentes.length?(usarXml?"Endereço do XML aplicado somente nesta coleta.":"Endereço cadastrado preservado."):"")+" Confira os dados antes de salvar."+(escolha?.dados&&!enderecoXml.coletaNumeroDestino?' PENDÊNCIA: número do imóvel de entrega.':'');
  }catch(e){alert("Não foi possível importar XML: "+e.message)}
}
function configurarArrastarXmlColeta(){
  const area=ce("coletaXmlArea");if(!area||area.dataset.configurado)return;area.dataset.configurado="1";
  for(const nome of ["dragenter","dragover"])area.addEventListener(nome,e=>{e.preventDefault();area.style.borderColor="#5a4fa3";});
  for(const nome of ["dragleave","drop"])area.addEventListener(nome,e=>{e.preventDefault();area.style.borderColor="#c7b9ed";});
  area.addEventListener("drop",e=>importarXmlAgendamentoColeta(e.dataTransfer?.files?.[0]));
}
function separarNumeroLogradouroColeta(logradouro,numero){
  let rua=String(logradouro||"").trim(),num=String(numero||"").trim();
  const m=rua.match(/(?:,|\s+)(?:nro\.?|nr\.?|n[º°.]?|numero|número)\s*[:.#-]?\s*(\d+[A-Za-z]?)\s*$/i);
  if(m){if(!num)num=m[1];if(num.replace(/\D/g,"")===m[1].replace(/\D/g,""))rua=rua.slice(0,m.index).replace(/[\s,.-]+$/,"").trim();}
  num=num.replace(/^(?:nro\.?|nr\.?|n[º°.]?|numero|número)\s*[:.#-]?\s*/i,"").trim();
  return {logradouro:rua,numero:num};
}
function selecionarClienteColeta(id){
  const c=(emailClientes||[]).find(x=>String(x.id)===String(id));
  if(!c)return;

  const valor=(...campos)=>{
    for(const campo of campos){
      if(c?.[campo]!==undefined&&c?.[campo]!==null&&String(c[campo]).trim()!==""){
        return String(c[campo]).trim();
      }
    }
    return "";
  };

  ce("coletaClienteId").value=c.id||"";
  ce("coletaClienteBusca").value=valor("nome","razao_social");
  ce("coletaCnpjDestino").value=valor("cpf_cnpj","cnpj","documento");window.PortalMasks?.apply(ce("coletaCnpjDestino"));
  ce("coletaRazaoDestino").value=valor("nome","razao_social");
  ce("coletaCepDestino").value=valor("cep");window.PortalMasks?.apply(ce("coletaCepDestino"));
  ce("coletaCidadeDestino").value=[
    valor("cidade"),
    valor("uf","estado")
  ].filter(Boolean).join("/");

  const enderecoSeparado=separarNumeroLogradouroColeta(valor("logradouro","endereco","rua","endereco_logradouro"),valor("numero","numero_endereco","endereco_numero"));
  if(ce("coletaEnderecoDestino"))ce("coletaEnderecoDestino").value=enderecoSeparado.logradouro;
  if(ce("coletaNumeroDestino"))ce("coletaNumeroDestino").value=enderecoSeparado.numero;
  if(ce("coletaComplementoDestino")){
    ce("coletaComplementoDestino").value=valor(
      "complemento","endereco_complemento"
    );
  }
  if(ce("coletaBairroDestino")){
    ce("coletaBairroDestino").value=valor(
      "bairro","endereco_bairro"
    );
  }

  ce("coletaClienteResultados").style.display="none";
  atualizarVendedoraClienteColeta();
  atualizarPreviaColeta();

  const faltando=[];
  if(!cv("coletaEnderecoDestino"))faltando.push("logradouro");
  if(!cv("coletaNumeroDestino"))faltando.push("número");
  if(!cv("coletaBairroDestino"))faltando.push("bairro");
  if(faltando.length){
    mostrarBalaoSistema(
      "Cliente selecionado",
      "Confira o endereço do destino. Faltando: "+faltando.join(", ")
    );
  }
}
function conferirEnderecoRodapeColetaV575(){
 if(ce('coletaNumeroDestino')?.dataset.entregaRodapeV575!=='1')return true;
 const faltam=[];
 if(!EnderecoEntregaV572.numeroConfirmado(cv('coletaNumeroDestino')))faltam.push('número do imóvel (ou S/N confirmado)');
 if(!/^\d{5}-?\d{3}$/.test(cv('coletaCepDestino')))faltam.push('CEP');
 if(!cv('coletaEnderecoDestino'))faltam.push('logradouro');
 if(!cv('coletaBairroDestino'))faltam.push('bairro');
 if(!cv('coletaCidadeDestino'))faltam.push('cidade/UF');
 if(faltam.length){alert('Confira o endereço de entrega do rodapé: '+faltam.join(', ')+'.');return false}
 return true;
}
function dadosColeta(){return{itens_nfe_v580:itensNfeDoFormularioV580(),solicitante:cv("coletaSolicitante"),telefone_origem:cv("coletaTelefoneOrigem"),tipo_frete:cv("coletaTipoFrete")==="FOB"?"DESTINO (FOB)":"REMETENTE (CIF)",cnpj_origem:cv("coletaCnpjOrigem"),razao_origem:cv("coletaRazaoOrigem"),cep_origem:cv("coletaCepOrigem"),endereco_origem:cv("coletaEnderecoOrigem"),cnpj_destino:cv("coletaCnpjDestino"),razao_destino:cv("coletaRazaoDestino"),cep_destino:cv("coletaCepDestino"),cidade_destino:cv("coletaCidadeDestino"),endereco_destino:cv("coletaEnderecoDestino"),numero_destino:cv("coletaNumeroDestino"),complemento_destino:cv("coletaComplementoDestino"),bairro_destino:cv("coletaBairroDestino"),volumes:cv("coletaVolumes"),peso:cv("coletaPeso"),valor_nf:coletaMoeda(cv("coletaValorNf")),numero_nf:cv("coletaNumeroNf"),chave_nfe:cv("coletaChaveNfeFiscal").replace(/\D/g,""),medidas:cv("coletaMedidas"),natureza:cv("coletaNatureza"),mercadoria:cv("coletaMercadoria"),embalagem:cv("coletaEmbalagem"),horario_limite:cv("coletaHorarioLimite"),pausa:cv("coletaPausa"),referencia:cv("coletaReferencia"),localizacao:cv("coletaLocalizacao")}}
function modeloAtualColeta(){return coletaModelos.find(m=>String(m.id)===cv("coletaModeloId"))||coletaModelos[0]}
function renderizarModeloColeta(texto,d){return String(texto||"").replace(/\{\{([a-z0-9_]+)\}\}/gi,(_,k)=>d[k]||"-").replace(/\n{3,}/g,"\n\n").trim()}
function atualizarPreviaColeta(){sincronizarHorarioLimiteApiColeta();const m=modeloAtualColeta();ce("coletaPreviaMensagem").value=m?renderizarModeloColeta(m.texto,dadosColeta()):""}
function aplicarModeloDaTransportadoraColeta(){const tid=cv("coletaTransportadoraId");const m=coletaModelos.find(x=>String(x.transportadora_id||"")===tid);if(m)ce("coletaModeloId").value=m.id;atualizarPreviaColeta()}
async function copiarMensagemColeta(){if(!conferirEnderecoRodapeColetaV575())return;atualizarPreviaColeta();const t=cv("coletaPreviaMensagem");if(!t)return alert("Preencha os dados da coleta.");try{await navigator.clipboard.writeText(t);alert("Mensagem copiada para o WhatsApp.")}catch{ce("coletaPreviaMensagem").select();document.execCommand("copy")}}
function whatsappTransportadoraColeta(){const t=coletaTransportadoras.find(x=>String(x.id)===cv("coletaTransportadoraId"));return String(t?.whatsapp||t?.telefone||"").replace(/\D/g,"")}
async function registrarSolicitacaoCanalExternoColeta(canal){
  if(coletaRegistroExternoEmAndamento)return null;
  coletaRegistroExternoEmAndamento=true;
  try{
  const d=dadosColeta();
  if(!d.razao_destino)throw new Error("Informe o cliente/destino.");
  if(!cv("coletaTransportadoraId"))throw new Error("Selecione a transportadora.");
  atualizarPreviaColeta();

  let id=cv("coletaAgendamentoId");
  const atual=id?(coletaAgendamentos||[]).find(x=>String(x.id)===String(id)):null;
  const agora=new Date().toISOString();
  const payload={
    cotacao_id:cv("coletaCotacaoId")||null,
    resposta_cotacao_id:cv("coletaRespostaId")||null,
    cliente_id:cv("coletaClienteId")||null,
    cliente_nome:d.razao_destino,
    transportadora_id:cv("coletaTransportadoraId")||null,
    modelo_id:String(cv("coletaModeloId")).startsWith("padrao-")?null:cv("coletaModeloId")||null,
    tipo_frete:cv("coletaTipoFrete")||"CIF",
    dados:{
      ...(atual?.dados||{}),
      ...d,
      origem_externa:canal,
      solicitado_externo_em:agora
    },
    mensagem:cv("coletaPreviaMensagem"),
    volumes:Number(d.volumes)||null,
    peso:Number(String(d.peso).replace(",","."))||null,
    numero_nf:d.numero_nf||null,
    protocolo_cotacao:protocoloAtualParaColeta()||null,
    data_programada:formatarDataHoraApiColeta()||atual?.data_programada||null,
    origem:canal,
    status:"solicitado",
    status_api:"solicitado",
    observacao:cv("coletaObservacao")||null,
    atualizado_em:agora
  };

  // Verifica existencia ANTES do INSERT. Busca pequena, sempre limitada a uma NF/protocolo.
  async function buscarAtivoIgual(){
    if(!payload.protocolo_cotacao||!payload.numero_nf||!payload.data_programada)return null;
    let q=banco.from("coleta_agendamentos")
      .select("id,cliente_nome,status,origem,numero_nf,protocolo_cotacao,transportadora_id,cliente_id,data_programada,dados")
      .eq("transportadora_id",payload.transportadora_id)
      .eq("protocolo_cotacao",payload.protocolo_cotacao)
      .eq("numero_nf",payload.numero_nf)
      .eq("data_programada",payload.data_programada)
      .eq("origem",canal)
      .in("status",["solicitado","em_aberto","confirmado","em_coleta","reagendada"])
      .order("created_at",{ascending:true}).limit(5);
    const achou=await q;
    if(achou.error)throw achou.error;
    return (achou.data||[]).find(x=>
      x.dados?.arquivado_painel!==true &&
      String(x.cliente_id||"")===String(payload.cliente_id||""))||null;
  }
  if(!id){
    const existente=await buscarAtivoIgual();
    if(existente){
      ce("coletaAgendamentoId").value=existente.id;
      await carregarAgendamentosColeta();
      return {...existente,registro_reutilizado:true};
    }
  }
  let r;
  if(id){
    r=await banco.from("coleta_agendamentos").update(payload).eq("id",id).select().single();
  }else{
    payload.criado_por=usuarioLogado?.login||null;
    r=await banco.from("coleta_agendamentos").insert([payload]).select().single();
    if(r.error?.code==="23505"){
      const existente=await buscarAtivoIgual();
      if(existente){
        ce("coletaAgendamentoId").value=existente.id;
        await carregarAgendamentosColeta();
        return {...existente,registro_reutilizado:true};
      }
    }
  }
  if(r.error)throw r.error;

  id=r.data.id;
  ce("coletaAgendamentoId").value=id;
  await registrarEventoColeta(
    id,
    atual?statusColetaPainel(atual):"rascunho",
    "solicitado",
    canal,
    {registro_automatico:true}
  );
  await criarOuVincularRastreioDaColeta(id,r.data,canal);
  await carregarAgendamentosColeta();
  return r.data;
  }finally{coletaRegistroExternoEmAndamento=false;}
}

async function abrirWhatsAppColeta(){if(!conferirEnderecoRodapeColetaV575())return;
  try{
    const registro=await registrarSolicitacaoCanalExternoColeta("whatsapp");
    if(!registro)return;
    atualizarPreviaColeta();
    const tel=whatsappTransportadoraColeta();
    const url=tel
      ?`https://wa.me/55${tel.replace(/^55/,"")}?text=${encodeURIComponent(cv("coletaPreviaMensagem"))}`
      :`https://wa.me/?text=${encodeURIComponent(cv("coletaPreviaMensagem"))}`;
    window.open(url,"_blank");
  }catch(erro){
    alert("Não foi possível registrar a solicitação antes de abrir o WhatsApp: "+erro.message);
  }
}

async function registrarColetaViaPortalTransportadora(){
  try{
    const registro=await registrarSolicitacaoCanalExternoColeta("portal_transportadora");
    if(!registro)return;
    mostrarBalaoSistema("Solicitação registrada",registro.registro_reutilizado
      ?"Solicitação já registrada. O mesmo agendamento foi reutilizado.":"Registrada como enviada pelo portal da transportadora.");
    await carregarPainelRodonaves();
  }catch(erro){alert("Não foi possível registrar: "+erro.message)}
}

async function registrarColetaViaTelefone(){
  try{
    const registro=await registrarSolicitacaoCanalExternoColeta("telefone");
    if(!registro)return;
    mostrarBalaoSistema("Solicitação registrada",registro.registro_reutilizado
      ?"Solicitação já existente: registro reutilizado, sem nova coleta.":"Registrada como solicitada por telefone.");
    await carregarPainelRodonaves();
  }catch(erro){alert("Não foi possível registrar: "+erro.message)}
}
async function salvarAgendamentoColeta(){if(!conferirEnderecoRodapeColetaV575())return;
  const d=dadosColeta();
  if(!d.razao_destino)return alert("Informe o cliente/destino.");
  if(!cv("coletaModeloId"))return alert("Selecione um modelo.");
  if(!(await verificarColetaDuplicadaAntesDeSalvar()))return;

  atualizarPreviaColeta();
  const id=cv("coletaAgendamentoId");
  const payload={
    cotacao_id:cv("coletaCotacaoId")||null,
    resposta_cotacao_id:cv("coletaRespostaId")||null,
    cliente_id:cv("coletaClienteId")||null,
    cliente_nome:d.razao_destino,
    transportadora_id:cv("coletaTransportadoraId")||null,
    modelo_id:String(cv("coletaModeloId")).startsWith("padrao-")?null:cv("coletaModeloId"),
    tipo_frete:cv("coletaTipoFrete"),
    dados:d,
    mensagem:cv("coletaPreviaMensagem"),
    volumes:Number(d.volumes)||null,
    peso:Number(String(d.peso).replace(",","."))||null,
    numero_nf:d.numero_nf||null,
    protocolo_cotacao:protocoloAtualParaColeta()||null,
    data_programada:formatarDataHoraApiColeta()||null,
    origem:cv("coletaCotacaoId")?"autorizacao_cotacao":"manual",
    observacao:cv("coletaObservacao")||null,
    criado_por:usuarioLogado?.login||null,
    atualizado_em:new Date().toISOString()
  };
  if(!id)payload.status="rascunho";

  const r=id
    ?await banco.from("coleta_agendamentos").update(payload).eq("id",id)
    :await banco.from("coleta_agendamentos").insert([payload]);

  if(r.error)return alert(r.error.message);
  alert(id?"Agendamento atualizado.":"Rascunho salvo.");
  await carregarAgendamentosColeta();
  mostrarPainelColeta("historico");
}
function limparFormularioColeta(){coletaItensNfeV580=null;if(ce("coletaChaveNfeFiscal"))ce("coletaChaveNfeFiscal").value="";if(ce("coletaXmlStatus"))ce("coletaXmlStatus").textContent="Importe o XML da NF-e para preencher os dados e os produtos.";if(ce('coletaNumeroDestino'))ce('coletaNumeroDestino').dataset.entregaRodapeV575='';["coletaAgendamentoId","coletaCotacaoId","coletaRespostaId","coletaClienteId","coletaClienteBusca","coletaCnpjDestino","coletaRazaoDestino","coletaCepDestino","coletaCidadeDestino","coletaVolumes","coletaPeso","coletaValorNf","coletaNumeroNf","coletaLocalizacao","coletaObservacao","coletaProtocoloCotacao","coletaComentarioApi","coletaEnderecoDestino","coletaNumeroDestino","coletaComplementoDestino","coletaBairroDestino"].forEach(id=>{if(ce(id))ce(id).value=""});atualizarPreviaColeta();atualizarVendedoraClienteColeta()}
function montarHistoricoColetas(){
  const tb=ce("coletaTabelaHistorico");if(!tb)return;
  const q=normalizarNomeEmail(cv("coletaBuscaHistorico")),s=cv("coletaFiltroStatus");
  const lista=coletaAgendamentos.filter(a=>(!s||a.status===s)&&(!q||normalizarNomeEmail([a.cliente_nome,a.numero_nf,a.protocolo_cotacao,a.codigo_coleta,a.frete_transportadoras?.nome].filter(Boolean).join(" ")).includes(q)));
  tb.innerHTML=lista.length?lista.map(a=>`<tr>
    <td>${new Date(a.created_at).toLocaleDateString("pt-BR")}</td>
    <td>${new Date(a.created_at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</td>
    <td>${escaparHtmlEmail(a.cliente_nome||"")}</td>
    <td>${escaparHtmlEmail(a.frete_transportadoras?.nome||"—")}</td>
    <td>${escaparHtmlEmail(a.protocolo_cotacao||"—")}</td>
    <td>${escaparHtmlEmail(a.codigo_coleta||"—")}</td>
    <td>${a.volumes||"—"}</td>
    <td>${a.peso?`${Number(a.peso).toLocaleString("pt-BR",{maximumFractionDigits:3})} Kg`:"—"}</td>
    <td><span class="coleta-status ${a.status}">${statusLabelColeta(a.status)}</span></td>
    <td><button class="btn azul" onclick="editarAgendamentoColeta('${a.id}')">Editar</button><button class="btn verde" onclick="copiarAgendamentoColeta('${a.id}')">Copiar</button>${a.codigo_coleta?(/rodonaves/i.test(a.frete_transportadoras?.nome||"")?`<button class="btn roxo" onclick="consultarColetaPainelRodonaves('${a.id}')">Atualizar API</button>`:`<button class="btn roxo" onclick="abrirRastreioDaColeta('${a.id}')">Ver rastreio</button>`):""}</td>
  </tr>`).join(""):'<tr><td colspan="10">Nenhum agendamento encontrado.</td></tr>';
}
async function abrirRastreioDaColeta(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return alert("Agendamento não encontrado.");
  // ACCERT/SSW e outras transportadoras não utilizam a API de coleta Rodonaves.
  // Reconciliar pelo agendamento sem consultar um código GYN no endpoint Rodonaves.
  try{
    const rast=await criarOuVincularRastreioDaColeta(a.id,a,"consulta_historico");
    if(rast?.error)throw rast.error;
    mostrarPainelColeta("saidas");
  }catch(e){
    console.error("Falha ao vincular rastreio da coleta",e);
    alert("Não foi possível vincular o rastreio: "+String(e.message||e));
  }
}
function editarAgendamentoColeta(id){if(ce('coletaNumeroDestino'))ce('coletaNumeroDestino').dataset.entregaRodapeV575='';const a=coletaAgendamentos.find(x=>String(x.id)===String(id));if(!a)return;const d=a.dados||{};ce("coletaAgendamentoId").value=a.id;ce("coletaCotacaoId").value=a.cotacao_id||"";ce("coletaRespostaId").value=a.resposta_cotacao_id||"";ce("coletaClienteId").value=a.cliente_id||"";ce("coletaClienteBusca").value=a.cliente_nome||"";ce("coletaTransportadoraId").value=a.transportadora_id||"";if(a.modelo_id)ce("coletaModeloId").value=a.modelo_id;ce("coletaTipoFrete").value=a.tipo_frete||"CIF";const map={solicitante:"coletaSolicitante",telefone_origem:"coletaTelefoneOrigem",cnpj_origem:"coletaCnpjOrigem",razao_origem:"coletaRazaoOrigem",cep_origem:"coletaCepOrigem",endereco_origem:"coletaEnderecoOrigem",cnpj_destino:"coletaCnpjDestino",razao_destino:"coletaRazaoDestino",cep_destino:"coletaCepDestino",cidade_destino:"coletaCidadeDestino",volumes:"coletaVolumes",peso:"coletaPeso",numero_nf:"coletaNumeroNf",medidas:"coletaMedidas",natureza:"coletaNatureza",mercadoria:"coletaMercadoria",embalagem:"coletaEmbalagem",horario_limite:"coletaHorarioLimite",pausa:"coletaPausa",referencia:"coletaReferencia",localizacao:"coletaLocalizacao",endereco_destino:"coletaEnderecoDestino",numero_destino:"coletaNumeroDestino",complemento_destino:"coletaComplementoDestino",bairro_destino:"coletaBairroDestino"};Object.entries(map).forEach(([k,id])=>{if(ce(id))ce(id).value=d[k]||""});ce("coletaObservacao").value=a.observacao||"";atualizarPreviaColeta();mostrarPainelColeta("nova")
if(ce("coletaNumeroNfRastreio"))ce("coletaNumeroNfRastreio").value=a.numero_nf||a?.dados?.numero_nf||a?.dados?.numero_nfe||"";
if(ce("coletaChaveNfeFiscal"))ce("coletaChaveNfeFiscal").value=a.chave_nfe||a?.dados?.chave_nfe||a?.dados?.chave_nf||"";
coletaItensNfeV580=d.itens_nfe_v580||null;
if(ce("coletaXmlStatus"))ce("coletaXmlStatus").textContent=itensNfeDoFormularioV580()?"Produtos da NF-e "+d.numero_nf+" recuperados da coleta.":"Importe o XML para preencher os produtos da declaração.";
if(ce("coletaChaveNfeRastreio"))ce("coletaChaveNfeRastreio").value=a.chave_nfe||a?.dados?.chave_nfe||a?.dados?.chave_nf||"";
if(ce("coletaNumeroCteRastreio"))ce("coletaNumeroCteRastreio").value=a.numero_cte||a?.dados?.numero_cte||"";
if(ce("coletaProtocoloRastreio"))ce("coletaProtocoloRastreio").value=a.protocolo_rastreio||a.protocolo_cotacao||"";
}
async function copiarAgendamentoColeta(id){const a=coletaAgendamentos.find(x=>String(x.id)===String(id));if(a){await navigator.clipboard.writeText(a.mensagem||"");alert("Mensagem copiada.")}}
async function alterarStatusColeta(id,status){const r=await banco.from("coleta_agendamentos").update({status,atualizado_em:new Date().toISOString()}).eq("id",id);if(r.error)alert(r.error.message);else carregarAgendamentosColeta()}
function montarModelosColeta(){const box=ce("coletaListaModelos");if(!box)return;box.innerHTML=coletaModelos.map(m=>`<div class="coleta-modelo-card"><h3>${escaparHtmlEmail(m.nome)}</h3><p>${escaparHtmlEmail(m.texto)}</p><div class="email-acoes">${!String(m.id).startsWith("padrao-")?`<button class="btn azul" onclick="editarModeloColeta('${m.id}')">Editar</button><button class="btn vermelho" onclick="excluirModeloColeta('${m.id}')">Excluir</button>`:"<small>Modelo padrão</small>"}</div></div>`).join("")}
function editarModeloColeta(id){const m=coletaModelos.find(x=>String(x.id)===String(id));if(!m)return;ce("coletaModeloEditarId").value=m.id;ce("coletaModeloNome").value=m.nome||"";ce("coletaModeloTransportadoraId").value=m.transportadora_id||"";ce("coletaModeloTexto").value=m.texto||""}
function limparModeloColeta(){["coletaModeloEditarId","coletaModeloNome","coletaModeloTexto"].forEach(id=>ce(id).value="");ce("coletaModeloTransportadoraId").value=""}
async function salvarModeloColeta(){const nome=cv("coletaModeloNome"),texto=cv("coletaModeloTexto");if(!nome||!texto)return alert("Informe nome e texto do modelo.");const p={nome,texto,transportadora_id:cv("coletaModeloTransportadoraId")||null,ativo:true,atualizado_em:new Date().toISOString()};const id=cv("coletaModeloEditarId");const r=id?await banco.from("coleta_modelos").update(p).eq("id",id):await banco.from("coleta_modelos").insert([p]);if(r.error)return alert(r.error.message);limparModeloColeta();await carregarModelosColeta();alert("Modelo salvo.")}
async function excluirModeloColeta(id){if(!confirm("Excluir este modelo?"))return;const r=await banco.from("coleta_modelos").update({ativo:false}).eq("id",id);if(r.error)alert(r.error.message);else carregarModelosColeta()}


function dadosColetaDaCotacao(cotacao,tipoFrete){
  return {
    solicitante:cotacao.solicitante||"Johnny",
    telefone_origem:"(62) 3293-0035",
    tipo_frete:tipoFrete==="FOB"?"DESTINO (FOB)":"REMETENTE (CIF)",
    cnpj_origem:"05.451.985/0001-95",
    razao_origem:"SOFISTICATTO COSMÉTICOS",
    cep_origem:"74550-470",
    endereco_origem:"Rua 03, Qd.35, Lt.14E, Nº217, Vila Abajá - Goiânia/GO",
    cnpj_destino:cotacao.cpf_cnpj_destino||"",
    razao_destino:cotacao.cliente_nome||"",
    cep_destino:cotacao.cep_destino||"",
    cidade_destino:[cotacao.cidade_destino,cotacao.uf_destino].filter(Boolean).join("/"),
    endereco_destino:cotacao.endereco_destino||cotacao.endereco||"",
    numero_destino:cotacao.numero_destino||cotacao.numero||"",
    complemento_destino:cotacao.complemento_destino||cotacao.complemento||"",
    bairro_destino:cotacao.bairro_destino||cotacao.bairro||"",
    volumes:cotacao.volumes||"",
    peso:cotacao.peso_total||"",
    valor_nf:cotacao.valor_nf||"",
    numero_nf:cotacao.numero_nf||"",
    medidas:cotacao.medidas||"38 x 29 x 35",
    natureza:"Vendas",
    mercadoria:cotacao.material||"Cosméticos",
    embalagem:cotacao.embalagem||"Caixas",
    horario_limite:"Hoje até as 17:30 h",
    pausa:"Das 13:00 h às 14:00 h",
    referencia:"Próximo ao Tático de Campinas",
    localizacao:""
  };
}

async function abrirColetaComDadosCotacao(cotacao,resposta,transportadora,agendamentoId=""){
  mostrarAbaEmail("coletas");
  await inicializarModuloColetas();
  mostrarPainelColeta("nova");

  const d=dadosColetaDaCotacao(cotacao,resposta.tipo_frete);
  const salvo=agendamentoId?(coletaAgendamentos||[]).find(x=>String(x.id)===String(agendamentoId)):null;
  coletaItensNfeV580=salvo?.dados?.itens_nfe_v580||null;
  if(ce("coletaChaveNfeFiscal"))ce("coletaChaveNfeFiscal").value=salvo?.dados?.chave_nfe||"";
  if(ce("coletaXmlStatus"))ce("coletaXmlStatus").textContent="Importe o XML da NF-e para preencher os produtos.";
  ce("coletaAgendamentoId").value=agendamentoId||"";
  ce("coletaCotacaoId").value=cotacao.id||"";
  ce("coletaRespostaId").value=resposta.id||"";
  ce("coletaClienteId").value=cotacao.cliente_id||"";
  ce("coletaClienteBusca").value=cotacao.cliente_nome||"";
  ce("coletaTransportadoraId").value=transportadora?.id||resposta.transportadora_id||"";
  ce("coletaTipoFrete").value=resposta.tipo_frete||cotacao.tipo_frete||"CIF";
  if(ce("coletaProtocoloCotacao")){
    ce("coletaProtocoloCotacao").value=
      resposta.protocolo_usado_coleta||
      resposta.numero_cotacao||
      "";
  }
  if(ce("coletaDataApi")&&!ce("coletaDataApi").value){
    ce("coletaDataApi").value=/accert|(^|\s)tg(\s|$)|tgt/i.test(transportadora?.nome||"")?dataHojeColeta():dataAmanhaColeta();
  }
  atualizarAreaApiColeta();

  if(transportadora?.modelo_coleta_id){
    ce("coletaModeloId").value=transportadora.modelo_coleta_id;
  }

  const mapa={
    solicitante:"coletaSolicitante",telefone_origem:"coletaTelefoneOrigem",
    cnpj_origem:"coletaCnpjOrigem",razao_origem:"coletaRazaoOrigem",
    cep_origem:"coletaCepOrigem",endereco_origem:"coletaEnderecoOrigem",
    cnpj_destino:"coletaCnpjDestino",razao_destino:"coletaRazaoDestino",
    cep_destino:"coletaCepDestino",cidade_destino:"coletaCidadeDestino",
    volumes:"coletaVolumes",peso:"coletaPeso",numero_nf:"coletaNumeroNf",
    medidas:"coletaMedidas",natureza:"coletaNatureza",mercadoria:"coletaMercadoria",
    embalagem:"coletaEmbalagem",horario_limite:"coletaHorarioLimite",
    pausa:"coletaPausa",referencia:"coletaReferencia",localizacao:"coletaLocalizacao",
    endereco_destino:"coletaEnderecoDestino",numero_destino:"coletaNumeroDestino",complemento_destino:"coletaComplementoDestino",bairro_destino:"coletaBairroDestino"
  };
  Object.entries(mapa).forEach(([chave,id])=>{if(ce(id))ce(id).value=d[chave]??""});
  ce("coletaValorNf").value=Number(cotacao.valor_nf||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
  atualizarPreviaColeta();
  setTimeout(()=>ce("coletaPreviaMensagem")?.scrollIntoView({behavior:"smooth",block:"center"}),150);
}

async function criarColetaAutomaticaDaCotacao(cotacao,resposta,transportadora){
  const existente=await banco
    .from("coleta_agendamentos")
    .select("id")
    .eq("cotacao_id",cotacao.id)
    .eq("transportadora_id",transportadora.id)
    .neq("status","cancelado")
    .maybeSingle();

  if(existente.data?.id)return existente.data.id;

  const dados=dadosColetaDaCotacao(cotacao,resposta.tipo_frete);
  const modelo=coletaModelos.find(m=>String(m.id)===String(transportadora.modelo_coleta_id))
    ||coletaModelos[0];
  const mensagem=renderizarModeloColeta(modelo?.texto||"",dados);

  const payload={
    cotacao_id:cotacao.id,
    resposta_cotacao_id:resposta.id||null,
    cliente_id:cotacao.cliente_id||null,
    cliente_nome:cotacao.cliente_nome,
    transportadora_id:transportadora.id,
    modelo_id:String(modelo?.id||"").startsWith("padrao-")?null:modelo?.id||null,
    tipo_frete:resposta.tipo_frete||"CIF",
    dados,
    mensagem,
    volumes:Number(cotacao.volumes)||null,
    peso:Number(cotacao.peso_total)||null,
    numero_nf:cotacao.numero_nf||null,
    status:"rascunho",
    protocolo_cotacao:resposta.protocolo_usado_coleta||resposta.numero_cotacao||null,
    valor_frete_negociado:resposta.valor_usado_coleta||resposta.valor_frete||null,
    origem:"autorizacao_cotacao",
    criado_por:usuarioLogado?.login||null,
    atualizado_em:new Date().toISOString()
  };

  const salvo=await banco.from("coleta_agendamentos").insert([payload]).select().single();
  if(salvo.error)throw salvo.error;
  await carregarAgendamentosColeta();
  return salvo.data.id;
}

async function tratarColetaAposAutorizacao(cotacao,resposta,transportadora){
  await inicializarModuloColetas();

  if(transportadora?.criar_coleta_ao_autorizar){
    try{
      const id=await criarColetaAutomaticaDaCotacao(cotacao,resposta,transportadora);
      mostrarBalaoSistema("Coleta criada","O agendamento foi criado automaticamente no histórico.");
      if(confirm("O agendamento de coleta foi criado automaticamente. Deseja abrir agora para conferir e enviar pelo WhatsApp?")){
        await abrirColetaComDadosCotacao(cotacao,resposta,transportadora,id);
      }
    }catch(erro){
      console.error("Erro ao criar coleta automática:",erro);
      if(confirm("Não foi possível criar automaticamente. Deseja abrir o agendamento preenchido manualmente?")){
        await abrirColetaComDadosCotacao(cotacao,resposta,transportadora);
      }
    }
    return;
  }

  if(confirm(`Transportadora autorizada: ${transportadora?.nome||resposta.transportadora_nome}.\n\nDeseja agendar a coleta agora?`)){
    await abrirColetaComDadosCotacao(cotacao,resposta,transportadora);
  }
}


/* =========================================================
   V16.8 — AGENDAMENTO AUTOMÁTICO RODONAVES
   ========================================================= */
function coletaTransportadoraAtual(){
  return coletaTransportadoras.find(t=>String(t.id)===String(cv("coletaTransportadoraId")));
}
function coletaEhRodonaves(){
  return /rodonaves/i.test(coletaTransportadoraAtual()?.nome||"");
}
function coletaEhAccert(){
  return /accert/i.test(coletaTransportadoraAtual()?.nome||"");
}
function normalizarNomeTransportadoraColeta(v){
  return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}
function tokensIdentidadeTransportadoraColeta(nome){
  const genericos=new Set(["transportes","transportadora","transportadoras","logistica","logistico","express","expresso","cargas","carga","ltda","sa"]);
  return normalizarNomeTransportadoraColeta(nome).split(" ").filter(t=>t&&t.length>=2&&!genericos.has(t));
}
function mesmaTransportadoraColetaSSW(a,b){
  const na=normalizarNomeTransportadoraColeta(a),nb=normalizarNomeTransportadoraColeta(b);
  if(!na||!nb)return false;
  if(na===nb)return true;
  const aTG=/(^| )tg( |$)|(^| )tgt( |$)/.test(na),bTG=/(^| )tg( |$)|(^| )tgt( |$)/.test(nb);
  const aAcc=/accert/.test(na),bAcc=/accert/.test(nb);
  if(aTG||bTG)return aTG&&bTG;
  if(aAcc||bAcc)return aAcc&&bAcc;
  const ta=tokensIdentidadeTransportadoraColeta(na),tb=new Set(tokensIdentidadeTransportadoraColeta(nb));
  return ta.some(t=>t.length>=3&&tb.has(t));
}
function coletaEhTG(){
  const n=normalizarNomeTransportadoraColeta(coletaTransportadoraAtual()?.nome||"");
  return /(^| )tg( |$)|(^| )tgt( |$)/.test(n);
}
function coletaEhSSW(){
  const nome=coletaTransportadoraAtual()?.nome||"";
  // TG/TGT e ACCERT podem usar o SSW somente por credenciais da Vercel,
  // mesmo sem uma linha coleta_ativa na Central de Integrações.
  if(coletaEhTG()||coletaEhAccert())return true;
  return coletaIntegracoesSSW.some(x=>mesmaTransportadoraColetaSSW(nome,x.transportadora_nome));
}
function coletaConviteSSW(){
  const nome=coletaTransportadoraAtual()?.nome||"";
  return coletaIntegracoesSSW.find(x=>mesmaTransportadoraColetaSSW(nome,x.transportadora_nome))?.convite_id||"";
}
function dataHojeColeta(){
  const d=new Date();
  const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),dia=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${dia}`;
}
function dataAmanhaColeta(){
  const d=new Date();
  d.setDate(d.getDate()+1);
  const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),dia=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${dia}`;
}
function atualizarAreaApiColeta(){
  const bloco=ce("coletaApiRodonavesBloco");
  if(!bloco)return;
  const mostrar=coletaEhRodonaves()&&cv("coletaTipoFrete")==="CIF";
  bloco.style.display=mostrar?"block":"none";
  const accert=ce("coletaApiAccertBloco");
  const sswAtivo=coletaEhSSW();
  const nomeSSW=coletaTransportadoraAtual()?.nome||"SSW";
  if(accert){
    accert.style.display=sswAtivo?"block":"none";
    const titulo=accert.querySelector("strong");
    const btn=ce("btnAgendarAccertApi");
    if(titulo)titulo.textContent=`🚚 Coleta automática ${nomeSSW} / SSW`;
    if(btn)btn.textContent=`Agendar na ${nomeSSW} / SSW`;
    if((coletaEhAccert()||coletaEhTG())&&ce("coletaDataApi")){
      const atual=cv("coletaDataApi");
      if(!atual||atual===dataAmanhaColeta())ce("coletaDataApi").value=dataHojeColeta();
    }
  }
  const btnSSWRodape=ce("btnRegistrarColetaSSW");
  if(btnSSWRodape){
    btnSSWRodape.style.display=sswAtivo?"inline-flex":"none";
    btnSSWRodape.textContent=`Registrar na ${nomeSSW} via SSW`;
  }
  if(mostrar&&!cv("coletaDataApi"))ce("coletaDataApi").value=dataAmanhaColeta();
  if(mostrar){
    sincronizarHorarioLimiteApiColeta();
    atualizarModoEnderecoColeta();
    carregarLocaisColeta();
    const salva=localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key");
    atualizarStatusChaveColeta(salva?"Chave salva — será validada ao enviar":"Chave não informada",!!salva);
  }
}
function respostaAtualDaColeta(){
  const respostaId=cv("coletaRespostaId");
  const cotacaoId=cv("coletaCotacaoId");
  for(const lista of [freteAndamento||[],freteHistorico||[]]){
    const cotacao=lista.find(c=>String(c.id)===String(cotacaoId));
    const resposta=(cotacao?.frete_cotacao_respostas||[]).find(r=>String(r.id)===String(respostaId));
    if(resposta)return resposta;
  }
  return null;
}
function protocoloAtualParaColeta(){
  return cv("coletaProtocoloCotacao") ||
    respostaAtualDaColeta()?.protocolo_usado_coleta ||
    respostaAtualDaColeta()?.numero_cotacao ||
    "";
}
function extrairHorarioLimiteColeta(texto){
  const valor=String(texto||"").trim();
  // Começar pela expressão "até as": uma data anterior ("Dia 17/11")
  // não pode ser confundida com um horário 17:00.
  const m=valor.match(/at[eé]\s*(?:[aà]s?)?\s*([01]?\d|2[0-3])(?:\s*[:hH]\s*([0-5]\d))?/i)
    ||valor.match(/\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/i);
  if(!m)return "";
  const h=String(Number(m[1])).padStart(2,"0");
  const min=String(m[2]||"00").padStart(2,"0");
  return `${h}:${min}`;
}
function sincronizarHorarioLimiteApiColeta(){
  const horaTexto=extrairHorarioLimiteColeta(cv("coletaHorarioLimite"));
  const campo=ce("coletaHoraApi");
  if(horaTexto&&campo)campo.value=horaTexto;
  return horaTexto||cv("coletaHoraApi")||"17:30";
}
function formatarDataHoraApiColeta(){
  const data=cv("coletaDataApi");
  const hora=sincronizarHorarioLimiteApiColeta();
  if(!data)return "";
  return `${data}T${hora}:00`;
}
function resultadoApiColeta(classe,texto){
  const box=ce("coletaApiResultado");
  if(!box)return;
  box.className=`coleta-api-resultado ${classe||""}`;
  box.textContent=texto||"";
}
async function validarChaveColetaNoServidor(chave){
  const valor=String(chave||"").trim();
  if(!valor)throw new Error("Informe a chave administrativa.");

  const r=await fetch("/api/integracoes?action=validar-chave",{
    method:"POST",
    headers:{
      "Content-Type":"application/json",
      "x-integrations-admin-key":valor
    }
  });

  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok){
    throw new Error(d.erro||"Chave administrativa inválida ou não configurada.");
  }
  if(d.device_token){sessionStorage.setItem("integrations_admin_key",d.device_token);localStorage.setItem("integrations_admin_key",d.device_token);return d.device_token;}
  return valor;
}

function atualizarStatusChaveColeta(texto,ok=false){
  const el=ce("coletaChaveStatus");
  if(!el)return;
  el.textContent=texto;
  el.style.background=ok?"#d8f4e2":"#fff0cf";
  el.style.color=ok?"#17683d":"#7b5919";
}

function digitarSenhaMestreColetaProtegida(){
  return new Promise(resolve=>{
    const fundo=document.createElement('div');
    fundo.setAttribute('role','presentation');
    fundo.style.cssText='position:fixed;inset:0;background:rgba(24,18,45,.64);z-index:2147483646;display:flex;align-items:center;justify-content:center;padding:18px';
    fundo.innerHTML=[
      '<form role="dialog" aria-modal="true" aria-labelledby="tituloSenhaColetaSegura" style="box-sizing:border-box;width:min(420px,100%);background:#fff;padding:26px;border-radius:16px;box-shadow:0 15px 60px rgba(0,0,0,.25);font-family:Arial,sans-serif;color:#272136">',
      '<h3 id="tituloSenhaColetaSegura" style="margin:0 0 10px;color:#5a4fa3">🔐 Autorizar este dispositivo</h3>',
      '<p style="font-size:14px;line-height:1.5">Informe a Senha Mestre de Integrações. Os caracteres ficarão ocultos.</p>',
      '<label for="senhaColetaSegura" style="display:block;margin-bottom:8px;font-weight:600">Senha mestre</label>',
      '<input id="senhaColetaSegura" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required style="box-sizing:border-box;width:100%;height:44px;border:1px solid #c9c3e7;border-radius:8px;padding:10px;font-size:16px">',
      '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px">',
      '<button type="button" data-cancelar style="padding:11px 18px;border-radius:8px;border:1px solid #ddd;background:#fff;cursor:pointer">Cancelar</button>',
      '<button type="submit" style="padding:11px 18px;border:0;border-radius:8px;background:#5a4fa3;color:#fff;cursor:pointer">Autorizar</button>',
      '</div></form>'
    ].join('');
    const formulario=fundo.querySelector('form');
    const campo=fundo.querySelector('#senhaColetaSegura');
    const encerrar=valor=>{
      document.removeEventListener('keydown',tecla);
      campo.value='';
      fundo.remove();
      resolve(valor);
    };
    const tecla=e=>{if(e.key==='Escape'){e.preventDefault();encerrar(null);}};
    formulario.addEventListener('submit',e=>{e.preventDefault();const valor=campo.value.trim();if(valor)encerrar(valor);});
    fundo.querySelector('[data-cancelar]').addEventListener('click',()=>encerrar(null));
    fundo.addEventListener('click',e=>{if(e.target===fundo)encerrar(null);});
    document.addEventListener('keydown',tecla);
    document.body.appendChild(fundo);
    campo.focus();
  });
}

async function solicitarChaveColeta(){
  const digitada=await digitarSenhaMestreColetaProtegida();
  const valor=String(digitada||"").trim();
  if(!valor)return "";
  const autorizado=await validarChaveColetaNoServidor(valor);
  const chaveSalvar=autorizado||valor;
  sessionStorage.setItem("integrations_admin_key",chaveSalvar);
  localStorage.setItem("integrations_admin_key",chaveSalvar);
  atualizarStatusChaveColeta("Chave validada",true);
  return chaveSalvar;
}

async function chaveAdminColeta(forcarTroca=false){
  if(forcarTroca){
    localStorage.removeItem("integrations_admin_key");
    sessionStorage.removeItem("integrations_admin_key");
  }

  let chave=localStorage.getItem("integrations_admin_key")||
            sessionStorage.getItem("integrations_admin_key")||"";

  if(!chave)return solicitarChaveColeta();

  try{
    atualizarStatusChaveColeta("Validando chave...");
    const autorizado=await validarChaveColetaNoServidor(chave);
    atualizarStatusChaveColeta("Dispositivo autorizado",true);
    return autorizado||localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key")||chave;
  }catch{
    localStorage.removeItem("integrations_admin_key");
    sessionStorage.removeItem("integrations_admin_key");
    atualizarStatusChaveColeta("Chave inválida");
    return solicitarChaveColeta();
  }
}

async function validarOuTrocarChaveColeta(){
  try{
    const chave=await chaveAdminColeta(true);
    if(chave)alert("Chave administrativa validada e pronta para uso.");
  }catch(erro){
    alert("Não foi possível validar a chave: "+erro.message);
  }
}
async function agendarColetaRodonavesPorProtocolo(){if(!conferirEnderecoRodapeColetaV575())return;
  const protocolo=protocoloAtualParaColeta().replace(/\D/g,"");
  const dataHora=formatarDataHoraApiColeta();
  const agendamentoId=cv("coletaAgendamentoId");
  const respostaId=cv("coletaRespostaId");
  const cotacaoId=cv("coletaCotacaoId");

  if(!protocolo)return alert("Informe o protocolo atual da cotação Rodonaves.");
  if(!dataHora)return alert("Informe a data e o horário da coleta.");

  const pesoInterpretado=numeroColetaApi(cv("coletaPeso"));
  const volumesInterpretados=numeroColetaApi(cv("coletaVolumes"));
  if(!(pesoInterpretado>0)){
    return alert("Informe um peso total maior que zero. Valor atual: "+cv("coletaPeso"));
  }
  if(!(volumesInterpretados>0)){
    return alert("Informe uma quantidade de volumes maior que zero.");
  }
  if(!cotacaoId)return alert("Abra o agendamento a partir de uma cotação autorizada.");
  if(cv("coletaTipoFrete")!=="CIF")return alert("O agendamento automático está liberado somente para CIF.");

  const confirmar=confirm(
    `CONFIRMAR COLETA REAL NA RODONAVES?\n\n`+
    `Protocolo: ${protocolo}\n`+
    `Data/hora: ${new Date(dataHora).toLocaleString("pt-BR")}\n`+
    `Cliente: ${cv("coletaRazaoDestino")}\n\n`+
    `Depois de confirmar, uma solicitação real poderá ser criada no Portal Rodonaves.`
  );
  if(!confirmar)return;

  const chave=await chaveAdminColeta();
  if(!chave)return;

  const btn=ce("btnAgendarRodonavesApi");
  btn.disabled=true;
  btn.textContent="Agendando...";
  resultadoApiColeta("processando","Enviando solicitação para a Rodonaves...");

  try{
    let id=agendamentoId;
    if(!id){
      await salvarAgendamentoColetaSemAviso();
      id=cv("coletaAgendamentoId");
    }

    const resposta=await fetch("/api/integracoes?action=agendar-coleta-rodonaves",{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "x-integrations-admin-key":chave
      },
      body:JSON.stringify({
        agendamento_id:id||null,
        cotacao_id:cotacaoId,
        resposta_cotacao_id:respostaId||null,
        protocol_id:Number(protocolo),
        pickup_service_type:Number(cv("coletaServicoApi")||1),
        schedule_date:dataHora,
        comment:cv("coletaComentarioApi")||cv("coletaObservacao")||"",
        register_source:2
      })
    });
    const dados=await resposta.json().catch(()=>({}));
    if(!resposta.ok){
      if(resposta.status===404){
        throw new Error("Endpoint de sincronização não publicado. Confirme se o deploy atual contém api/integracoes.js.");
      }
      throw new Error([dados.erro,dados.diagnostico?.mensagem,dados.detalhe].filter(Boolean).join(" — ")||`HTTP ${resposta.status}`);
    }

    ce("coletaAgendamentoId").value=dados.agendamento_id||id||"";
    ce("coletaApiStatus").textContent=dados.status||"Solicitada";
    ce("btnConsultarRodonavesApi").style.display=dados.pickup_id?"inline-flex":"none";
    ce("btnConsultarRodonavesApi").dataset.pickupId=dados.pickup_id||"";
    resultadoApiColeta("sucesso",[
      "COLETA SOLICITADA COM SUCESSO",
      `Protocolo da cotação: ${protocolo}`,
      `Código da coleta: ${dados.pickup_id||"não informado"}`,
      `Status: ${dados.status||"solicitada"}`,
      `Data programada: ${new Date(dataHora).toLocaleString("pt-BR")}`
    ].join("\n"));

    await carregarAgendamentosColeta();
    mostrarBalaoSistema("Coleta Rodonaves solicitada",dados.pickup_id?`Código ${dados.pickup_id}`:"Solicitação registrada");
  }catch(erro){
    console.error("Agendamento Rodonaves:",erro);
    resultadoApiColeta("erro","Não foi possível agendar:\n"+erro.message);
  }finally{
    btn.disabled=false;
    btn.textContent="Agendar no Portal Rodonaves";
  }
}
async function salvarAgendamentoColetaSemAviso(){if(!conferirEnderecoRodapeColetaV575())return;
  const d=dadosColeta();
  atualizarPreviaColeta();
  const payload={
    cotacao_id:cv("coletaCotacaoId")||null,
    resposta_cotacao_id:cv("coletaRespostaId")||null,
    cliente_id:cv("coletaClienteId")||null,
    cliente_nome:d.razao_destino||"Cliente",
    transportadora_id:cv("coletaTransportadoraId")||null,
    modelo_id:String(cv("coletaModeloId")).startsWith("padrao-")?null:cv("coletaModeloId")||null,
    tipo_frete:cv("coletaTipoFrete"),
    dados:d,
    mensagem:cv("coletaPreviaMensagem"),
    volumes:Number(d.volumes)||null,
    peso:Number(String(d.peso).replace(",","."))||null,
    numero_nf:d.numero_nf||null,
    status:"rascunho",
    origem:cv("coletaCotacaoId")?"autorizacao_cotacao":"manual",
    observacao:cv("coletaObservacao")||null,
    protocolo_cotacao:protocoloAtualParaColeta()||null,
    modo_endereco:cv("coletaModoEnderecoApi")||"protocolo",
    local_coleta_id:cv("coletaLocalSalvoId")||null,
    endereco_coleta_alternativo:cv("coletaModoEnderecoApi")==="alternativo"?localColetaTela():null,
    data_programada:formatarDataHoraApiColeta()||null,
    criado_por:usuarioLogado?.login||null,
    atualizado_em:new Date().toISOString()
  };
  const atual=cv("coletaAgendamentoId");
  const r=atual
    ?await banco.from("coleta_agendamentos").update(payload).eq("id",atual).select().single()
    :await banco.from("coleta_agendamentos").insert([payload]).select().single();
  if(r.error)throw r.error;
  ce("coletaAgendamentoId").value=r.data.id;
  return r.data.id;
}
async function consultarColetaRodonavesApi(){
  const pickupId=ce("btnConsultarRodonavesApi")?.dataset.pickupId ||
    coletaAgendamentos.find(a=>String(a.id)===String(cv("coletaAgendamentoId")))?.codigo_coleta;
  if(!pickupId)return alert("Código da coleta não encontrado.");

  const chave=await chaveAdminColeta();
  if(!chave)return;
  resultadoApiColeta("processando","Consultando a coleta na Rodonaves...");

  try{
    const resposta=await fetch(`/api/integracoes?action=consultar-coleta-rodonaves&id=${encodeURIComponent(pickupId)}&agendamento_id=${encodeURIComponent(cv("coletaAgendamentoId"))}`,{
      headers:{"x-integrations-admin-key":chave}
    });
    const dados=await resposta.json().catch(()=>({}));
    if(!resposta.ok)throw new Error([dados.erro,dados.diagnostico?.mensagem,dados.detalhe].filter(Boolean).join(" — ")||`HTTP ${resposta.status}`);
    ce("coletaApiStatus").textContent=dados.status||"Atualizada";
    resultadoApiColeta("sucesso",[
      `COLETA ${pickupId}`,
      `Status: ${dados.status||"não informado"}`,
      dados.unidade?`Unidade: ${dados.unidade}`:"",
      dados.observacao?`Observação: ${dados.observacao}`:""
    ].filter(Boolean).join("\n"));
    await carregarAgendamentosColeta();
  }catch(erro){
    resultadoApiColeta("erro","Falha na consulta:\n"+erro.message);
  }
}

/* =========================================================
   V16.9 — LOCAIS DE COLETA E ENDEREÇO ALTERNATIVO
   ========================================================= */
let coletaLocaisSalvos=[];

async function carregarLocaisColeta(){
  const r=await banco.from("coleta_locais").select("*").order("nome");
  coletaLocaisSalvos=r.error?[]:(r.data||[]);
  const sel=ce("coletaLocalSalvoId");
  if(!sel)return;
  sel.innerHTML='<option value="">Selecione ou preencha manualmente</option>'+
    coletaLocaisSalvos.map(l=>`<option value="${l.id}">${escaparHtmlEmail(l.nome)} — ${escaparHtmlEmail(l.logradouro)}, ${escaparHtmlEmail(l.numero||"s/n")}</option>`).join("");
}

function atualizarModoEnderecoColeta(){
  const alternativo=cv("coletaModoEnderecoApi")==="alternativo";
  if(ce("coletaEnderecoAlternativoApi"))ce("coletaEnderecoAlternativoApi").style.display=alternativo?"block":"none";
  if(ce("coletaLocalSalvoContainer"))ce("coletaLocalSalvoContainer").style.display=alternativo?"block":"none";
  if(ce("btnAgendarRodonavesApi")){
    ce("btnAgendarRodonavesApi").textContent=alternativo
      ?"Agendar com endereço alternativo"
      :"Agendar no Portal Rodonaves";
  }
  if(alternativo)carregarLocaisColeta();
}

function localColetaTela(){
  return {
    nome:cv("coletaLocalNome")||"Local de coleta",
    cnpj:String(cv("coletaCnpjOrigem")||"").replace(/\D/g,""),
    razao_social:cv("coletaRazaoOrigem"),
    telefone:cv("coletaTelefoneOrigem"),
    cep:String(cv("coletaAltCep")||"").replace(/\D/g,""),
    logradouro:cv("coletaAltLogradouro"),
    numero:cv("coletaAltNumero"),
    complemento:cv("coletaAltComplemento"),
    bairro:cv("coletaAltBairro"),
    cidade:cv("coletaAltCidade"),
    uf:cv("coletaAltUf").toUpperCase(),
    referencia:cv("coletaAltReferencia"),
    ativo:true,
    atualizado_em:new Date().toISOString()
  };
}

function validarLocalColeta(local){
  const faltando=[];
  if(local.cnpj.length!==14)faltando.push("CNPJ da origem");
  if(local.cep.length!==8)faltando.push("CEP");
  if(!local.logradouro)faltando.push("logradouro");
  if(!local.numero)faltando.push("número");
  if(!local.bairro)faltando.push("bairro");
  if(!local.cidade)faltando.push("cidade");
  if(local.uf.length!==2)faltando.push("UF");
  return faltando;
}

async function salvarLocalColetaAtual(){
  const local=localColetaTela();
  const faltando=validarLocalColeta(local);
  if(faltando.length)return alert("Preencha: "+faltando.join(", "));
  const atual=cv("coletaLocalSalvoId");
  const r=atual
    ?await banco.from("coleta_locais").update(local).eq("id",atual).select().single()
    :await banco.from("coleta_locais").insert([local]).select().single();
  if(r.error)return alert(r.error.message);
  await carregarLocaisColeta();
  ce("coletaLocalSalvoId").value=r.data.id;
  mostrarBalaoSistema("Local de coleta salvo",r.data.nome);
}

function aplicarLocalColetaSelecionado(){
  const local=coletaLocaisSalvos.find(l=>String(l.id)===String(cv("coletaLocalSalvoId")));
  if(!local)return;
  const mapa={
    coletaLocalNome:local.nome,
    coletaAltCep:local.cep,
    coletaAltLogradouro:local.logradouro,
    coletaAltNumero:local.numero,
    coletaAltComplemento:local.complemento,
    coletaAltBairro:local.bairro,
    coletaAltCidade:local.cidade,
    coletaAltUf:local.uf,
    coletaAltReferencia:local.referencia
  };
  Object.entries(mapa).forEach(([id,v])=>{if(ce(id))ce(id).value=v||""});
}

async function agendarColetaRodonaves(){
  if(cv("coletaModoEnderecoApi")==="alternativo"){
    return agendarColetaRodonavesComEndereco();
  }
  return agendarColetaRodonavesPorProtocolo();
}

function numeroColetaApi(valor){
  if(typeof valor==="number")return Number.isFinite(valor)?valor:0;
  let s=String(valor??"").trim().replace(/\s/g,"");
  if(!s)return 0;
  if(s.includes(",")&&s.includes(".")){
    s=s.lastIndexOf(",")>s.lastIndexOf(".")
      ?s.replace(/\./g,"").replace(",",".")
      :s.replace(/,/g,"");
  }else if(s.includes(",")){
    s=s.replace(",",".");
  }
  const n=Number(s.replace(/[^0-9.-]/g,""));
  return Number.isFinite(n)?n:0;
}

async function agendarColetaRodonavesComEndereco(){if(!conferirEnderecoRodapeColetaV575())return;
  const protocolo=protocoloAtualParaColeta().replace(/\D/g,"");
  const dataHora=formatarDataHoraApiColeta();
  const local=localColetaTela();
  const faltando=validarLocalColeta(local);

  if(!protocolo)return alert("Informe o protocolo atual da cotação Rodonaves.");
  if(!dataHora)return alert("Informe a data e o horário da coleta.");
  if(faltando.length)return alert("Preencha o endereço alternativo: "+faltando.join(", "));

  const faltandoDestino=[];
  if(!String(cv("coletaCepDestino")||"").replace(/\D/g,""))faltandoDestino.push("CEP do destino");
  if(!cv("coletaEnderecoDestino"))faltandoDestino.push("logradouro do destino");
  if(!cv("coletaNumeroDestino"))faltandoDestino.push("número do destino");
  if(!cv("coletaBairroDestino"))faltandoDestino.push("bairro do destino");
  if(!cv("coletaCidadeDestino"))faltandoDestino.push("cidade/UF do destino");
  if(faltandoDestino.length){
    return alert("A Rodonaves exige o endereço completo do destino para este tipo de coleta. Preencha: "+faltandoDestino.join(", "));
  }
  if(cv("coletaTipoFrete")!=="CIF")return alert("O agendamento automático está liberado somente para CIF.");

  const confirmar=confirm(
    `CONFIRMAR COLETA REAL COM ENDEREÇO ALTERNATIVO?\n\n`+
    `Protocolo de referência: ${protocolo}\n`+
    `Local: ${local.nome}\n`+
    `${local.logradouro}, ${local.numero} — ${local.bairro}\n`+
    `${local.cidade}/${local.uf} — CEP ${local.cep}\n`+
    `Data/hora: ${new Date(dataHora).toLocaleString("pt-BR")}\n\n`+
    `A Rodonaves receberá uma solicitação completa com este endereço.`
  );
  if(!confirmar)return;

  const chave=await chaveAdminColeta();
  if(!chave)return;
  const btn=ce("btnAgendarRodonavesApi");
  btn.disabled=true;
  btn.textContent="Agendando com endereço...";
  resultadoApiColeta("processando","Enviando solicitação completa para a Rodonaves...");

  try{
    let id=cv("coletaAgendamentoId");
    if(!id){
      await salvarAgendamentoColetaSemAviso();
      id=cv("coletaAgendamentoId");
    }
    const resposta=await fetch("/api/integracoes?action=agendar-coleta-rodonaves-endereco",{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "x-integrations-admin-key":chave
      },
      body:JSON.stringify({
        agendamento_id:id||null,
        cotacao_id:cv("coletaCotacaoId")||null,
        resposta_cotacao_id:cv("coletaRespostaId")||null,
        protocolo_referencia:protocolo,
        pickup_service_type:Number(cv("coletaServicoApi")||1),
        schedule_date:dataHora,
        comment:cv("coletaComentarioApi")||cv("coletaObservacao")||"",
        origem:local,
        destino:{
          cnpj:String(cv("coletaCnpjDestino")||"").replace(/\D/g,""),
          razao_social:cv("coletaRazaoDestino"),
          cep:String(cv("coletaCepDestino")||"").replace(/\D/g,""),
          cidade_uf:cv("coletaCidadeDestino"),
          logradouro:cv("coletaEnderecoDestino")||"",
          numero:cv("coletaNumeroDestino")||"",
          complemento:cv("coletaComplementoDestino")||"",
          bairro:cv("coletaBairroDestino")||""
        },
        carga:{
          volumes:numeroColetaApi(cv("coletaVolumes"))||1,
          peso:numeroColetaApi(cv("coletaPeso")),
          valor_nf:numeroColetaApi(cv("coletaValorNf")),
          numero_nf:cv("coletaNumeroNf"),
          medidas:cv("coletaMedidas"),
          mercadoria:cv("coletaMercadoria"),
          embalagem:cv("coletaEmbalagem")
        }
      })
    });
    const dados=await resposta.json().catch(()=>({}));
    if(!resposta.ok)throw new Error([dados.erro,dados.diagnostico?.mensagem,dados.detalhe].filter(Boolean).join(" — ")||`HTTP ${resposta.status}`);

    ce("coletaAgendamentoId").value=dados.agendamento_id||id||"";
    ce("coletaApiStatus").textContent=dados.status||"Solicitada";
    ce("btnConsultarRodonavesApi").style.display=dados.pickup_id?"inline-flex":"none";
    ce("btnConsultarRodonavesApi").dataset.pickupId=dados.pickup_id||"";
    resultadoApiColeta("sucesso",[
      "COLETA SOLICITADA COM ENDEREÇO ALTERNATIVO",
      `Protocolo de referência: ${protocolo}`,
      `Código da coleta: ${dados.pickup_id||"não informado"}`,
      `Local: ${local.logradouro}, ${local.numero} — ${local.bairro}`,
      `Status: ${dados.status||"solicitada"}`
    ].join("\n"));
    await carregarAgendamentosColeta();
  }catch(erro){
    resultadoApiColeta("erro","Não foi possível agendar com o endereço alternativo:\n"+erro.message);
  }finally{
    btn.disabled=false;
    atualizarModoEnderecoColeta();
  }
}

function esquecerChaveIntegracoesNesteComputador(){
  localStorage.removeItem("integrations_admin_key");
  sessionStorage.removeItem("integrations_admin_key");
  atualizarStatusChaveColeta("Chave removida");
  alert("A chave administrativa salva neste computador foi removida.");
}

async function preencherDestinoClienteAutomaticamente(){
  const clienteId=cv("coletaClienteId");
  let cliente=(emailClientes||[]).find(c=>String(c.id)===String(clienteId));

  if(!cliente&&cv("coletaClienteBusca")){
    cliente=(emailClientes||[]).find(c=>
      normalizarNomeEmail(c.nome)===normalizarNomeEmail(cv("coletaClienteBusca"))
    );
  }
  if(!cliente)return false;

  selecionarClienteColeta(cliente.id);
  return true;
}

function mascararDocumentoColeta(v){
  const n=String(v||"").replace(/\D/g,"");
  if(n.length<=4)return "****";
  return n.slice(0,2)+"***"+n.slice(-4);
}
function mostrarResumoSeguroColetaRodonaves(){
  const alternativo=cv("coletaModoEnderecoApi")==="alternativo";
  const box=ce("coletaPayloadResumo");
  if(!box)return;

  const linhas=[
    "RESUMO SEGURO DO ENVIO",
    `Modo: ${alternativo?"endereço alternativo":"endereço do protocolo"}`,
    `Protocolo interno: ${protocoloAtualParaColeta()||"não informado"}`,
    `Origem: ${cv("coletaAltLogradouro")||cv("coletaEnderecoColeta")||""}, ${cv("coletaAltNumero")||""}`,
    `Destino: ${cv("coletaEnderecoDestino")||""}, ${cv("coletaNumeroDestino")||""}`,
    `Documento destino: ${mascararDocumentoColeta(cv("coletaCnpjDestino"))}`,
    `Volumes: ${cv("coletaVolumes")||"0"}`,
    `Peso total: ${cv("coletaPeso")||"0"} kg`,
    `Data: ${cv("coletaDataApi")||""} ${cv("coletaHoraApi")||""}`
  ];
  box.style.display="block";
  box.className="coleta-api-resultado sucesso";
  box.textContent=linhas.join("\n");
}

let coletaEventosRodonaves=[];
function dataColetaPainel(a){return a.data_programada||a.solicitado_api_em||a.created_at}
function normalizarStatusColetaPainel(valor){
  const bruto=String(valor||"")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .trim().replace(/[^a-z0-9]+/g,"_");
  const mapa={
    confirmada:"confirmado",
    coletada:"coletado",
    cancelada:"cancelado",
    solicitada:"solicitado"
  };
  return mapa[bruto]||bruto;
}
function statusColetaPainel(a){
  const statusBanco=normalizarStatusColetaPainel(a?.status);
  if(["coletado","cancelado"].includes(statusBanco))return statusBanco;
  const statusApi=normalizarStatusColetaPainel(a?.status_api);
  if(statusApi==="coletado")return "coletado";
  if(statusBanco==="nao_coletada")return statusBanco;
  return statusApi||statusBanco||"rascunho";
}
function coletaTemDadosReais(a){
  return Boolean(
    a?.cliente_nome ||
    a?.transportadora_id ||
    a?.protocolo_cotacao ||
    a?.codigo_coleta ||
    a?.data_programada ||
    a?.telefone_coleta
  );
}
function coletaEhRascunhoVazio(a){
  return statusColetaPainel(a)==="rascunho" && !a?.codigo_coleta && !coletaTemDadosReais(a);
}
function codigoColetaPodeConsultar(a){
  if(!a?.codigo_coleta)return false;
  const origemExterna=Boolean(a?.dados?.origem_externa||a?.origem==="importacao_externa");
  if(!origemExterna)return true;
  return a?.dados?.codigo_coleta_validado===true;
}
function codigoColetaAparentaSerProtocolo(a){
  const c=String(a?.codigo_coleta||"").replace(/\D/g,"");
  const p=String(a?.protocolo_cotacao||"").replace(/\D/g,"");
  return Boolean(c&&p&&c===p);
}
function enderecoColetaPainel(a){
  if(a.modo_endereco==="alternativo"){
    const e=a.endereco_coleta_alternativo||{};
    return [e.logradouro,e.numero,e.bairro,e.cidade,e.uf].filter(Boolean).join(", ");
  }
  const externo=a?.dados?.endereco_coleta_externo||a?.dados?.endereco_coleta||"";
  if(externo)return externo;
  return "Endereço vinculado ao protocolo";
}
function statusLabelColeta(s){const m={rascunho:"Rascunho",solicitado:"Solicitada",em_aberto:"Em aberto",confirmado:"Confirmada",em_coleta:"Em coleta",coletado:"Coletada",nao_coletada:"Não coletada",cancelamento_solicitado:"Cancelamento solicitado",cancelado:"Cancelada",erro:"Erro"};return m[s]||String(s||"—").replace(/_/g," ")}
function classeStatusColeta(s){if(/coletado|confirmado/.test(s))return"sucesso";if(/erro|cancelado/.test(s))return"erro";if(/cancelamento/.test(s))return"alerta";return"aguardando"}
async function carregarEventosRodonaves(){
  const r=await banco.from("coleta_status_eventos").select("*,coleta_agendamentos(cliente_nome,codigo_coleta)").order("created_at",{ascending:false}).limit(100);
  coletaEventosRodonaves=r.error?[]:(r.data||[]);
  const tb=ce("coletaEventosRodonavesTabela");if(!tb)return;
  tb.innerHTML=coletaEventosRodonaves.length?coletaEventosRodonaves.map(e=>`<tr><td>${new Date(e.created_at).toLocaleString("pt-BR")}</td><td>${escaparHtmlEmail(e.coleta_agendamentos?.cliente_nome||"—")}</td><td>${escaparHtmlEmail(e.coleta_agendamentos?.codigo_coleta||"—")}</td><td>${escaparHtmlEmail(statusLabelColeta(e.status_anterior))}</td><td>${escaparHtmlEmail(statusLabelColeta(e.status_novo))}</td><td>${escaparHtmlEmail(e.origem||"sistema")}</td><td>${escaparHtmlEmail(e.usuario||"—")}</td></tr>`).join(""):'<tr><td colspan="7">Nenhum evento registrado.</td></tr>';
}
function detectarDuplicidadesRodonaves(lista){const g={};lista.filter(a=>a.protocolo_cotacao&&!["cancelado","coletado"].includes(statusColetaPainel(a))).forEach(a=>{const k=String(a.protocolo_cotacao);(g[k]??=[]).push(a)});return Object.entries(g).filter(([,v])=>v.length>1)}
async function arquivarColetaPainel(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return;
  if(!confirm(`Arquivar esta coleta e remover do painel principal?\n\nCliente: ${a.cliente_nome||"—"}\nStatus: ${statusLabelColeta(statusColetaPainel(a))}\n\nO registro continuará salvo no histórico.`))return;
  const dados={...(a.dados||{}),arquivado_painel:true,arquivado_em:new Date().toISOString(),arquivado_por:usuarioLogado?.login||"sistema"};
  const r=await banco.from("coleta_agendamentos").update({dados,atualizado_em:new Date().toISOString()}).eq("id",id);
  if(r.error)return alert("Não foi possível arquivar: "+r.error.message);
  await registrarEventoColeta(id,statusColetaPainel(a),statusColetaPainel(a),"arquivamento_painel",{arquivado:true});
  await carregarPainelRodonaves();
}
async function excluirColetaCanceladaPainel(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return alert('Coleta não encontrada.');
  if(!['cancelado','cancelamento_solicitado'].includes(statusColetaPainel(a)))return alert('Somente coletas canceladas ou com cancelamento solicitado podem ser excluídas.');
  if(!confirm('Excluir definitivamente esta coleta cancelada? Esta operação remove o registro local e não cancela nada na transportadora.'))return;
  const r=await banco.from('coleta_agendamentos').delete().eq('id',id).select('id');
  if(r.error)return alert('Não foi possível excluir: '+r.error.message);
  if(!r.data?.length)return alert('Status alterado ou exclusão não autorizada. Atualize o painel.');
  await carregarPainelRodonaves();
}
function coletaVisivelNoPainelPrincipal(a){
  const s=statusColetaPainel(a);
  if(a?.dados?.arquivado_painel===true)return false;
  // V56: ao ser coletada, a mercadoria deixa o Painel de Coletas e passa a ser
  // acompanhada em Saídas em trânsito. O registro permanece no banco/histórico.
  if(/coletado|coletada/.test(s))return false;
  return true;
}
async function carregarPainelRodonaves(){
  await carregarAgendamentosColeta();
  const ids=(coletaAgendamentos||[]).map(x=>x.id);
  let contagemPedidos={};
  if(ids.length){
    try{
      const rp=await banco.from("coleta_pedidos_vinculados").select("agendamento_id").in("agendamento_id",ids);
      if(!rp.error)(rp.data||[]).forEach(p=>contagemPedidos[p.agendamento_id]=(contagemPedidos[p.agendamento_id]||0)+1);
    }catch(e){console.warn("Pedidos vinculados:",e)}
  }
  const lista=(coletaAgendamentos||[]).filter(coletaVisivelNoPainelPrincipal);
  const hoje=new Date().toISOString().slice(0,10);

  ce("coletaKpiHoje").textContent=lista.filter(a=>String(dataColetaPainel(a)||"").slice(0,10)===hoje).length;
  ce("coletaKpiAbertas").textContent=lista.filter(a=>!["coletado","cancelado"].includes(statusColetaPainel(a))).length;
  ce("coletaKpiConfirmadas").textContent=lista.filter(a=>/confirmado|confirmada/.test(statusColetaPainel(a))).length;
  ce("coletaKpiColetadas").textContent=(coletaAgendamentos||[]).filter(a=>/coletado|coletada/.test(statusColetaPainel(a))).length;
  ce("coletaKpiErros").textContent=lista.filter(a=>/erro/.test(statusColetaPainel(a))).length;

  const dup=detectarDuplicidadesRodonaves(lista);
  const alerta=ce("coletaAlertaDuplicidade");
  alerta.style.display=dup.length?"block":"none";
  alerta.textContent=dup.length?`⚠ Protocolos com mais de uma coleta aberta: ${dup.map(([p])=>p).join(", ")}`:"";

  const tb=ce("coletaPainelRodonavesTabela");
  const ord=[...lista].sort((a,b)=>new Date(dataColetaPainel(b)||0)-new Date(dataColetaPainel(a)||0));

  tb.innerHTML=ord.length?ord.map(a=>{
    const s=statusColetaPainel(a);
    const rascunho=coletaEhRascunhoVazio(a);
    const encerrada=["coletado","cancelado"].includes(s);
    const podeAtualizarManual=!rascunho&&!encerrada;
    const origemExterna=a?.dados?.origem_externa||a?.origem||"";
    const textoBusca=[a.cliente_nome,a.frete_transportadoras?.nome,a.numero_nf,a?.dados?.numero_nf,a?.dados?.numero_nfe,a.protocolo_cotacao,a.codigo_coleta,enderecoColetaPainel(a),statusLabelColeta(s),s,origemExterna].filter(Boolean).join(" ").toLowerCase();
    return `<tr class="linha-painel-coleta" data-status="${escaparHtmlEmail(s)}" data-busca="${escaparHtmlEmail(textoBusca)}">
      <td>${rascunho?`<input type="checkbox" class="coleta-check-rascunho" value="${a.id}" aria-label="Selecionar rascunho">`:""}</td>
      <td>${dataColetaPainel(a)?new Date(dataColetaPainel(a)).toLocaleString("pt-BR"):"—"}</td>
      <td>${escaparHtmlEmail(a.cliente_nome||"—")}</td>
      <td>${escaparHtmlEmail(a.protocolo_cotacao||"—")}</td>
      <td>${escaparHtmlEmail(a.codigo_coleta||"—")}</td>
      <td>${escaparHtmlEmail(enderecoColetaPainel(a))}</td>
      <td><span class="coleta-status-painel ${classeStatusColeta(s)}">${escaparHtmlEmail(statusLabelColeta(s))}</span>${["solicitado","confirmado"].includes(s)&&/telefone|portal_transportadora|whatsapp/i.test(String(a?.dados?.origem_externa||a?.origem||""))?'<small style="display:block;margin-top:5px;color:#775a19;font-size:11px;max-width:165px">Aguardando confirmação da retirada. Se já ocorreu, informe a data real.</small>':""}</td>
      <td>${a.consultado_api_em?new Date(a.consultado_api_em).toLocaleString("pt-BR"):"—"}</td>
      <td>
        ${codigoColetaPodeConsultar(a)&&/rodonaves/i.test(a.frete_transportadoras?.nome||"")?`<button class="btn azul" onclick="consultarColetaPainelRodonaves('${a.id}')">Atualizar API</button>`:""}
        ${a?.dados?.origem_externa?`<span class="coleta-manual-tag">Origem: ${escaparHtmlEmail(String(a.dados.origem_externa).replace(/_/g," "))}</span>`:""}
        ${!/rodonaves/i.test(a.frete_transportadoras?.nome||"")?`<span class="coleta-manual-tag">Atualização manual</span>`:""}
        ${/rodonaves/i.test(a.frete_transportadoras?.nome||"")&&!codigoColetaPodeConsultar(a)?`<span class="coleta-manual-tag">${a.numero_nf||a?.dados?.numero_nf||a.protocolo_cotacao?"Monitorando pelo rastreio (protocolo/NF)":"Aguardando identificador"}</span>`:""}
        ${/rodonaves/i.test(a.frete_transportadoras?.nome||"")?`<button class="btn azul" onclick="informarNfPainelColeta('${a.id}')">Informar NF / rastrear</button>`:""}
        ${/rodonaves/i.test(a.frete_transportadoras?.nome||"")&&!codigoColetaPodeConsultar(a)?`<button class="btn roxo" onclick="abrirVinculoCodigoColeta('${a.id}')">Informar/vincular código</button>`:""}
        <button class="btn verde" onclick="editarAgendamentoColeta('${a.id}');mostrarPainelColeta('nova')">Abrir</button>
        ${coletaRegistroEhCorreios(a)?`<button class="btn azul" onclick="editarEnderecoCepColetaCorreios('${a.id}')">Editar endereço/CEP</button>`:''}
        <button class="btn azul" onclick="abrirPedidosDaColeta('${a.id}')">Pedidos (${contagemPedidos[a.id]||1})</button>
        ${a.ajuste_carga_pendente?`<span class="coleta-ajuste-pendente">⚠ Ajuste de carga pendente</span>`:""}
        ${rascunho?`<button class="btn vermelho" onclick="excluirRascunhoColetaRodonaves('${a.id}')">Excluir</button>`:""}
        ${coletaRegistroEhCorreios(a)?(
          prepostagemCorreiosDaColeta(a)?.idPrePostagem
            ? `<button class="btn roxo" onclick="abrirModuloCorreiosDaColeta('${a.id}')">Pré-postagem / documentos</button>
               <button class="btn azul" onclick="conferirRiscoAereoColetaV577('${a.id}')">Conferir risco aéreo</button>
               <button class="btn vermelho" onclick="cancelarPrepostagemDaColetaV593('${a.id}',false)">Cancelar pré-postagem</button>
               <button class="btn roxo" onclick="cancelarPrepostagemDaColetaV593('${a.id}',true)">Cancelar e refazer</button>
               <button class="btn verde" onclick="abrirRotuloPrepostagemDaColeta('${a.id}')">🖨️ Etiqueta 100×150</button>
               <button class="btn roxo" onclick="abrirDeclaracaoPrepostagemDaColeta('${a.id}')">📄 Declaração A4</button>`
            : `<button class="btn roxo" onclick="gerarPrePostagemCorreiosDaColeta('${a.id}')">Gerar pré-postagem</button>
               <button class="btn azul" onclick="localizarColetaV617('${a.id}')">Localizar pré-postagem existente</button>`
        ):""}
        ${podeAtualizarManual?`<button class="btn coleta-manual" title="Confirme a retirada e informe a data/hora reais." onclick="alterarStatusManualColeta('${a.id}','coletado')">Confirmar retirada</button>`:""}
        ${podeAtualizarManual?`<button class="btn coleta-alerta" onclick="alterarStatusManualColeta('${a.id}','nao_coletada')">Não coletada</button>`:""}
        ${podeAtualizarManual?`<button class="btn roxo" onclick="reagendarColetaManual('${a.id}')">Reagendar</button>`:""}
        ${podeAtualizarManual?`<button class="btn vermelho" onclick="solicitarCancelamentoColetaRodonaves('${a.id}')">Cancelar</button>`:""}
        ${/cancelado|cancelamento_solicitado/.test(s)?`<button class="btn vermelho" onclick="excluirColetaCanceladaPainel('${a.id}')">Excluir</button>`:/cancelamento_solicitado/.test(s)?`<button class="btn cinza" onclick="arquivarColetaPainel('${a.id}')">Arquivar</button>`:""}
      </td>
    </tr>`;
  }).join(""):'<tr><td colspan="9">Nenhuma coleta Rodonaves registrada.</td></tr>';

  if(ce("coletaSelecionarTodosRascunhos"))ce("coletaSelecionarTodosRascunhos").checked=false;
  filtrarPainelColetas();
  await carregarEventosRodonaves();
}
async function registrarEventoColeta(id,ant,novo,origem,detalhes){const r=await banco.from("coleta_status_eventos").insert([{agendamento_id:id,status_anterior:ant||null,status_novo:novo||null,origem:origem||"sistema",detalhes:detalhes||null,usuario:usuarioLogado?.login||"sistema"}]);if(r.error)console.warn(r.error.message)}
async function consultarColetaPainelRodonaves(id){
  const a=coletaAgendamentos.find(x=>String(x.id)===String(id));
  if(!/rodonaves/i.test(a?.frete_transportadoras?.nome||""))return abrirRastreioDaColeta(id);
  if(!a?.codigo_coleta)return alert("Esta coleta ainda não possui código/ID da coleta.");
  if(!codigoColetaPodeConsultar(a))return alert("O número informado ainda não foi confirmado como código da coleta da Rodonaves. Clique em Informar/vincular código.");
  const chave=await chaveAdminColeta();if(!chave)return;
  try{const identificador=a.codigo_coleta||a.protocolo_cotacao;if(!identificador)throw new Error("Esta coleta não possui código nem protocolo para consulta.");const r=await fetch(`/api/integracoes?action=consultar-coleta-rodonaves&id=${encodeURIComponent(identificador)}&agendamento_id=${encodeURIComponent(a.id)}`,{headers:{"x-integrations-admin-key":chave}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.erro||`HTTP ${r.status}`);await carregarPainelRodonaves()}catch(e){
    const msg=String(e.message||e);
    if(/não encontrado|not found|404/i.test(msg)){
      alert("A Rodonaves não encontrou esse código de coleta. Verifique se foi informado o código da coleta, e não o protocolo da cotação.");
    }else{
      alert("Não foi possível consultar a coleta: "+msg);
    }
  }
}
async function atualizarTodasColetasRodonaves(){
  const abertas=(coletaAgendamentos||[]).filter(a=>/rodonaves/i.test(a.frete_transportadoras?.nome||"")&&codigoColetaPodeConsultar(a)&&!["coletado","cancelado"].includes(statusColetaPainel(a)));
  if(!abertas.length)return alert("Não há coletas abertas com código para consultar.");
  if(!confirm(`Consultar ${abertas.length} coleta(s) aberta(s)?`))return;
  for(const a of abertas){try{await consultarColetaPainelRodonaves(a.id)}catch{}}
}
async function solicitarCancelamentoColetaRodonaves(id){
  const a=coletaAgendamentos.find(x=>String(x.id)===String(id));if(!a)return;
  const motivo=prompt("Informe o motivo do cancelamento:","Coleta não será mais necessária");if(motivo===null)return;
  if(!confirm(`Registrar solicitação de cancelamento?\n\nCliente: ${a.cliente_nome}\nColeta: ${a.codigo_coleta||"sem código"}\n\nO cancelamento deverá ser concluído no portal, telefone ou WhatsApp.`))return;
  const ant=statusColetaPainel(a),agora=new Date().toISOString();
  const r=await banco.from("coleta_agendamentos").update({status:"cancelamento_solicitado",status_api:"cancelamento_solicitado",cancelamento_motivo:String(motivo||"").trim()||null,cancelamento_solicitado_em:agora,cancelamento_solicitado_por:usuarioLogado?.login||"sistema",atualizado_em:agora}).eq("id",id);
  if(r.error)return alert(r.error.message);
  await registrarEventoColeta(id,ant,"cancelamento_solicitado","usuario",{motivo});await carregarPainelRodonaves();alert("Solicitação registrada. Confirme o cancelamento com a Rodonaves.");
}

function idsRascunhosSelecionadosRodonaves(){
  return [...document.querySelectorAll(".coleta-check-rascunho:checked")].map(el=>el.value);
}
function selecionarTodosRascunhosRodonaves(marcar){
  document.querySelectorAll(".coleta-check-rascunho").forEach(el=>el.checked=!!marcar);
}
async function excluirRascunhoColetaRodonaves(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return;
  if(statusColetaPainel(a)!=="rascunho"||a.codigo_coleta){
    return alert("Somente rascunhos que nunca foram enviados podem ser excluídos.");
  }
  if(!confirm(`Excluir este rascunho?\n\nCliente: ${a.cliente_nome||"—"}\nProtocolo: ${a.protocolo_cotacao||"—"}\n\nEsta operação não pode ser desfeita.`))return;
  const r=await banco.from("coleta_agendamentos").delete().eq("id",id).eq("status","rascunho").is("codigo_coleta",null);
  if(r.error)return alert("Não foi possível excluir: "+r.error.message);
  await carregarPainelRodonaves();
}
async function excluirRascunhosSelecionadosRodonaves(){
  const ids=idsRascunhosSelecionadosRodonaves();
  if(!ids.length)return alert("Selecione pelo menos um rascunho.");
  if(!confirm(`Excluir ${ids.length} rascunho(s) selecionado(s)?\n\nSomente registros ainda não enviados serão removidos.`))return;
  const r=await banco.from("coleta_agendamentos").delete().in("id",ids).eq("status","rascunho").is("codigo_coleta",null);
  if(r.error)return alert("Não foi possível excluir os rascunhos: "+r.error.message);
  await carregarPainelRodonaves();
  alert("Rascunhos excluídos com sucesso.");
}
async function limparRascunhosAntigosRodonaves(){
  const diasTexto=prompt("Excluir rascunhos sem código criados há quantos dias ou mais?","1");
  if(diasTexto===null)return;
  const dias=Math.max(1,Math.trunc(Number(diasTexto)||1));
  const limite=new Date(Date.now()-dias*86400000);
  const candidatos=(coletaAgendamentos||[]).filter(a=>
    /rodonaves/i.test(a.frete_transportadoras?.nome||"")&&
    statusColetaPainel(a)==="rascunho"&&!a.codigo_coleta&&
    new Date(a.created_at)<limite
  );
  if(!candidatos.length)return alert(`Não há rascunhos com ${dias} dia(s) ou mais.`);
  if(!confirm(`Excluir ${candidatos.length} rascunho(s) antigo(s)?\n\nCritério: sem código da coleta e criados há ${dias} dia(s) ou mais.`))return;
  const r=await banco.from("coleta_agendamentos").delete()
    .in("id",candidatos.map(a=>a.id))
    .eq("status","rascunho")
    .is("codigo_coleta",null);
  if(r.error)return alert("Não foi possível limpar: "+r.error.message);
  await carregarPainelRodonaves();
  alert("Limpeza concluída.");
}
async function verificarColetaDuplicadaAntesDeSalvar(){
  const protocolo=String(protocoloAtualParaColeta()||"").trim();
  if(!protocolo)return true;

  const atualId=String(cv("coletaAgendamentoId")||"");
  const existente=(coletaAgendamentos||[]).find(a=>
    String(a.id)!==atualId&&
    String(a.protocolo_cotacao||"").trim()===protocolo&&
    !["cancelado","coletado"].includes(statusColetaPainel(a))
  );
  if(!existente)return true;

  const abrir=confirm(
    `Já existe uma coleta ou rascunho aberto para o protocolo ${protocolo}.\n\n`+
    `Cliente: ${existente.cliente_nome||"—"}\nStatus: ${statusLabelColeta(statusColetaPainel(existente))}\n\n`+
    `Clique em OK para abrir o registro existente.\nClique em Cancelar para avaliar a criação de outro.`
  );
  if(abrir){
    editarAgendamentoColeta(existente.id);
    mostrarPainelColeta("nova");
    return false;
  }
  return confirm("Confirma a criação de outro registro para o mesmo protocolo?");
}

/* =========================================================
   V19 — FLUXO LOGÍSTICO COMPLETO
   ========================================================= */
let rastreamentosLogistica=[];
let transportadorasRastreamentoIntegrado=[];
let transportadorasRastreamentoEstadoV464=[];
let ultimaConsultaTransportadorasV465=0;
let promessaTransportadorasV465=null;
let pedidosVinculadosColeta=[];



function coletaRegistroEhCorreios(a){return /(correios|coreios)/i.test(a?.frete_transportadoras?.nome||a?.dados?.transportadora_nome||'');}
function codigoServicoCorreiosDaColeta(a){
  const textos=[a?.dados?.codigo_servico_correios,a?.dados?.codigoServico,a?.protocolo_cotacao,a?.dados?.protocolo_cotacao,a?.dados?.referencia].filter(Boolean).join(' ');
  const m=String(textos).match(/\b(03298|03220|03158|03140|03204|04227)\b/);
  return m?m[1]:'';
}
function prepostagemCorreiosDaColeta(a){return a?.dados?.prepostagem_correios||null;}
function parseCidadeUfColeta(v){const m=String(v||'').trim().match(/^(.*?)[\/-]\s*([A-Z]{2})\s*$/i);return m?{cidade:m[1].trim(),uf:m[2].toUpperCase()}:{cidade:String(v||'').trim(),uf:''};}
async function abrirDocumentoPrepostagemColeta(id,modo){
  const qs=new URLSearchParams({action:'documentos-correios',modo,idPrePostagem:id});
  if(modo!=='rotulo'&&modo!=='rotulo-l42'){window.open('/api/integracoes?'+qs.toString(),'_blank');return;}
  try{
    qs.set('tipoRotulo','P');qs.set('conferirPdf','1');
    mostrarBalaoSistema('Correios','Conferindo a pré-postagem existente e recuperando o PDF oficial…');
    const r=await fetch('/api/integracoes?'+qs.toString(),{credentials:'same-origin',cache:'no-store'});
    if(!r.ok){
      const j=await r.json().catch(()=>({}));
      if(r.status===409&&typeof window.abrirRotuloTerrestreV584==='function'&&await window.abrirRotuloTerrestreV584(id,j))return;
      throw Error(j.erro||'HTTP '+r.status);
    }
    if(r.headers.get('X-Correios-Aereo-Status')==='SEM_095_INFORMADO'&&!confirm('A API dos Correios não informou a lista de adicionais. O PDF oficial será aberto sem alterações para conferência. A ausência do símbolo não comprova liberação aérea. Confira a classificação real dos produtos antes de postar. Abrir PDF?'))return;
    const blob=await r.blob();
    if(!/application\/pdf/i.test(blob.type))throw Error('Os Correios não retornaram um PDF válido.');
    if(typeof visualizarPdfLeveSofisticatto==='function')visualizarPdfLeveSofisticatto(blob,'Rotulo-oficial-Correios.pdf');
    else{const url=URL.createObjectURL(blob);window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),120000);}
  }catch(e){alert('Não foi possível abrir o rótulo oficial: '+e.message);}
}

function prepostagemModuloCorreiosPayload(a,pre){
  const d=a?.dados||{};
  const cu=parseCidadeUfColeta(d.cidade_destino||'');
  return {
    idPrePostagem:(Array.isArray(pre?.prepostagens)&&pre.prepostagens.length?pre.prepostagens.map(x=>x.idPrePostagem).filter(Boolean).join(','):pre?.idPrePostagem)||'',
    codigoObjeto:(Array.isArray(pre?.prepostagens)&&pre.prepostagens.length?pre.prepostagens.map(x=>x.codigoObjeto).filter(Boolean).join(', '):pre?.codigoObjeto)||a?.protocolo_rastreio||'',
    codigoServico:pre?.codigoServico||d.codigo_servico_correios||'',
    servico:pre?.servico||'',
    cliente:a?.cliente_nome||d.razao_destino||'',
    endereco:d.endereco_destino||'',
    numero:d.numero_destino||'',
    complemento:d.complemento_destino||'',
    bairro:d.bairro_destino||'',
    cep:d.cep_destino||'',
    cidade:cu.cidade||'',
    uf:cu.uf||'',
    documento:d.cnpj_destino||'',
    nf:a?.numero_nf||d.numero_nf||'',
    peso:a?.peso||d.peso||'',
    origem:'painel_coletas',
    salvoEm:new Date().toISOString()
  };
}
function enviarPrepostagemParaModuloCorreios(a,pre){
  const payload=prepostagemModuloCorreiosPayload(a,pre);
  try{localStorage.setItem('sofisticatto_prepostagem_correios_atual',JSON.stringify(payload));}catch{}

  // V117: garante que o usuário saia do Painel de Coletas e seja levado
  // efetivamente para a aba Correios/etiqueta, mantendo a pré-postagem carregada.
  try{
    if(typeof mostrarSecao==='function') mostrarSecao('envioDocumentos');
    if(typeof mostrarAbaEmail==='function') mostrarAbaEmail('correios');
  }catch(e){console.warn('V117 navegação para Correios:',e);}

  if(typeof carregarPrePostagemNoModuloCorreios==='function'){
    carregarPrePostagemNoModuloCorreios(payload);
  }

  setTimeout(()=>{
    try{
      if(typeof mostrarSecao==='function') mostrarSecao('envioDocumentos');
      if(typeof mostrarAbaEmail==='function') mostrarAbaEmail('correios');
      if(typeof carregarPrePostagemNoModuloCorreios==='function') carregarPrePostagemNoModuloCorreios(payload);
      const alvo=document.getElementById('emailSubCorreios');
      if(alvo) alvo.scrollIntoView({behavior:'smooth',block:'start'});
      const id=document.getElementById('corIdPrePostagem');
      if(id){id.focus({preventScroll:true});id.blur();}
    }catch(e){console.warn('V117 pós-navegação Correios:',e);}
  },80);
  return payload;
}
async function conferirRiscoAereoColetaV577(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id)),pre=prepostagemCorreiosDaColeta(a);
  if(!pre?.idPrePostagem)return alert('Esta coleta ainda não possui pré-postagem.');
  const ids=Array.isArray(pre.prepostagens)&&pre.prepostagens.length?pre.prepostagens.map(x=>x.idPrePostagem).filter(Boolean).join(','):pre.idPrePostagem;
  try{
    mostrarBalaoSistema('Correios','Conferindo o registro existente, sem gerar nova pré-postagem…');
    const qs=new URLSearchParams({action:'documentos-correios',modo:'conferir-aereo',idPrePostagem:ids});
    const r=await fetch('/api/integracoes?'+qs.toString(),{credentials:'same-origin',cache:'no-store'});
    const j=await r.json();
    if(!r.ok||!j.ok)throw Error(j.erro||'Conferência indisponível.');
    const msg=j.conferencias.map(x=>(x.codigoObjeto||x.id)+' — '+x.estado+'\n095 enviado: '+(x.codigo095Enviado==null?'não comprovado':x.codigo095Enviado?'SIM':'NÃO')+' | 095 gravado: '+(x.codigo095Gravado==null?'não comprovado':x.codigo095Gravado?'SIM':'NÃO')+'\n'+x.mensagem).join('\n\n');
    mostrarBalaoSistema('Correios — conferência de risco aéreo',msg);
    alert(msg);
  }catch(e){alert('Não foi possível conferir a pré-postagem: '+e.message)}
}
function abrirRotuloPrepostagemDaColeta(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  const pre=prepostagemCorreiosDaColeta(a);
  if(!pre?.idPrePostagem)return alert('Esta coleta ainda não possui pré-postagem.');
  const ids=Array.isArray(pre.prepostagens)&&pre.prepostagens.length?pre.prepostagens.map(x=>x.idPrePostagem).filter(Boolean).join(','):pre.idPrePostagem;
  abrirDocumentoPrepostagemColeta(ids,'rotulo-l42');
}
function abrirDeclaracaoPrepostagemDaColeta(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  const pre=prepostagemCorreiosDaColeta(a);
  if(!pre?.idPrePostagem)return alert('Esta coleta ainda não possui pré-postagem.');
  const ids=Array.isArray(pre.prepostagens)&&pre.prepostagens.length?pre.prepostagens.map(x=>x.idPrePostagem).filter(Boolean).join(','):pre.idPrePostagem;
  abrirDocumentoPrepostagemColeta(ids,'dace');
}
function abrirModuloCorreiosDaColeta(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  const pre=prepostagemCorreiosDaColeta(a);
  if(!pre?.idPrePostagem)return alert('Esta coleta ainda não possui pré-postagem.');
  enviarPrepostagemParaModuloCorreios(a,pre);
}

async function editarEnderecoCepColetaCorreios(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));if(!a)return alert('Coleta não encontrada.');
  const d={...(a.dados||{})};
  const cliente=(emailClientes||[]).find(c=>String(c.id)===String(a.cliente_id))||(emailClientes||[]).find(c=>normalizarNomeEmail(c.nome||'')===normalizarNomeEmail(a.cliente_nome||''));
  let cep=prompt('CEP do destino:',d.cep_destino||cliente?.cep||''); if(cep===null)return;
  let logradouro=prompt('Logradouro (sem repetir o número):',d.endereco_destino||cliente?.endereco||cliente?.logradouro||''); if(logradouro===null)return;
  let numero=prompt('Número:',d.numero_destino||cliente?.numero||''); if(numero===null)return;
  let bairro=prompt('Bairro:',d.bairro_destino||cliente?.bairro||''); if(bairro===null)return;
  let cidadeUf=prompt('Cidade/UF (ex.: CORIBE/BA):',d.cidade_destino||[cliente?.cidade,cliente?.uf].filter(Boolean).join('/')||''); if(cidadeUf===null)return;
  const cu=parseCidadeUfColeta(cidadeUf);
  if(confirm('Deseja tentar localizar automaticamente o CEP específico deste endereço nos Correios?')){
    try{
      const chave=await chaveAdminColeta(); if(!chave)return;
      const rr=await fetch('/api/integracoes?action=buscar-cep-correios',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:JSON.stringify({uf:cu.uf,cidade:cu.cidade,bairro,logradouro,numero,endereco:[logradouro,numero].filter(Boolean).join(', ')})});
      const j=await rr.json().catch(()=>({}));
      if(!rr.ok||!j.ok)throw new Error(j.erro||`HTTP ${rr.status}`);
      if(j.encontrado&&j.cep){
        const formatado=String(j.cep).replace(/(\d{5})(\d{3})/,'$1-$2');
        const candidatos=(j.candidatos||[]).map(x=>`${String(x.cep).replace(/(\d{5})(\d{3})/,'$1-$2')} — ${x.logradouro||''} — ${x.bairro||''}`).join('\n');
        if(confirm(`CEP encontrado: ${formatado}\n\n${candidatos?`Melhores resultados:\n${candidatos}\n\n`:''}Usar este CEP na coleta?`))cep=formatado;
      }else alert(j.motivo||'Os Correios não localizaram um CEP específico para esse endereço. Você ainda pode informar o CEP manualmente.');
    }catch(e){alert('Não foi possível buscar o CEP automaticamente:\n'+(e.message||e));}
  }
  const novosDados={...d,cep_destino:String(cep||'').trim(),endereco_destino:String(logradouro||'').trim(),numero_destino:String(numero||'').trim(),bairro_destino:String(bairro||'').trim(),cidade_destino:`${cu.cidade}/${cu.uf}`};
  const r=await banco.from('coleta_agendamentos').update({dados:novosDados,atualizado_em:new Date().toISOString()}).eq('id',id);
  if(r.error)return alert(r.error.message);
  a.dados=novosDados;
  alert('Endereço/CEP da coleta atualizado. Agora tente gerar a pré-postagem novamente.');
  await carregarPainelRodonaves();
}

function perguntarRestricaoAereaCorreios(resumoV583=''){
  return new Promise(resolve=>{
    const antigo=document.getElementById('modalRestricaoAereaCorreios'); if(antigo)antigo.remove();
    const wrap=document.createElement('div'); wrap.id='modalRestricaoAereaCorreios';
    wrap.style.cssText='position:fixed;inset:0;background:rgba(25,20,55,.48);z-index:100000;display:flex;align-items:center;justify-content:center;padding:18px';
    wrap.innerHTML=`<div style="background:#fff;max-width:650px;width:100%;border-radius:18px;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit">
      <div style="font-size:21px;font-weight:800;color:#332d69;margin-bottom:8px">✈️ Declaração de risco — Correios</div>
      <div style="color:#555;line-height:1.45;margin-bottom:10px">Algum dos itens conferidos possui característica de risco que impeça ou restrinja o transporte aéreo?</div>
      <div id="corAereoResumoV583" style="white-space:pre-wrap;max-height:110px;overflow:auto;font-size:12px;background:#f5f3fb;border-radius:8px;padding:9px;margin-bottom:8px"></div>
      <label style="display:block;border:2px solid #f1d1d1;border-radius:12px;padding:13px;margin:9px 0;cursor:pointer"><input type="radio" name="correiosAereo" value="sim" style="margin-right:9px"> <b>SIM</b><br><span style="margin-left:25px;color:#666;font-size:13px">Declara que o item possui característica de risco. O sistema envia o adicional 095 e o objeto poderá seguir por via terrestre.</span></label>
      <label style="display:block;border:2px solid #cfe0fb;background:#f8fbff;border-radius:12px;padding:13px;margin:9px 0;cursor:pointer"><input type="radio" name="correiosAereo" value="nao" style="margin-right:9px"> <b>NÃO</b><br><span style="margin-left:25px;color:#4f5d75;font-size:13px">Declara que não está enviando objeto que põe em risco o transporte aéreo. Não envia o adicional 095.</span></label>
      <label style="display:flex;gap:10px;align-items:flex-start;border:1px solid #ddd8f5;background:#faf9ff;border-radius:12px;padding:12px;margin-top:14px;cursor:pointer"><input type="checkbox" id="corAereoCiente" style="margin-top:3px"> <span><b>Eu declaro não enviar objeto proibido no fluxo postal.</b><br><small style="color:#666">Confirmação exigida para concluir a pré-postagem.</small></span></label>
      <div style="background:#fff7df;border:1px solid #f1dda0;border-radius:10px;padding:10px 12px;color:#725b18;font-size:13px;margin-top:13px"><b>Importante:</b> escolha exatamente como no site dos Correios: <b>SIM</b> somente quando houver característica de risco; para mercadoria liberada para transporte aéreo, marque <b>NÃO</b>.</div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px"><button type="button" id="corAereoCancelar" class="btn">Cancelar</button><button type="button" id="corAereoContinuar" class="btn azul">Continuar pré-postagem</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const resumo=wrap.querySelector('#corAereoResumoV583');resumo.textContent=resumoV583;resumo.hidden=!resumoV583;
    const fechar=v=>{wrap.remove();resolve(v)};
    wrap.querySelector('#corAereoCancelar').onclick=()=>fechar(null);
    wrap.querySelector('#corAereoContinuar').onclick=()=>{
      const ciente=wrap.querySelector('#corAereoCiente')?.checked===true;
      if(!ciente){alert('Para continuar, confirme que não está enviando objeto proibido no fluxo postal.');return;}
      const risco=wrap.querySelector('input[name="correiosAereo"]:checked')?.value;
      if(!['sim','nao'].includes(risco)){alert('Selecione explicitamente SIM ou NÃO após conferir as características reais da mercadoria.');return;}
      fechar({risco,cienteObjetoNaoProibido:true});
    };
    wrap.addEventListener('click',e=>{if(e.target===wrap)fechar(null)});
  });
}


async function coletarItensDeclaracaoPrePostagemCorreios(dados={},opcoes={}){
  const numeroItem=v=>{
    if(typeof v==='number')return v;
    if(typeof numeroCorreios==='function')return numeroCorreios(v);
    const n=Number(String(v??'').trim().replace(/\./g,'').replace(',','.').replace(/[^0-9.-]/g,''));
    return Number.isFinite(n)?n:0;
  };
  let meta=itensNfeCorrespondemV580(dados.itens_nfe_v580,dados)?dados.itens_nfe_v580:null;
  let itens=meta&&!opcoes.volumeManual?meta.itens.map(x=>({...x})):[];
  let origem=meta?(opcoes.volumeManual?'XML da NF '+meta.numero+' disponível como referência. Informe somente os itens deste volume.':'Produtos preenchidos pelo XML da NF-e '+meta.numero+'. Confira antes de confirmar.'):'Sem itens de XML vinculados. Importe a nota ou informe os produtos reais manualmente.';

  return new Promise(resolve=>{
    const wrap=document.createElement('div');
    wrap.style.cssText='position:fixed;inset:0;z-index:1000000;background:rgba(20,18,38,.58);display:flex;align-items:center;justify-content:center;padding:18px';
    wrap.innerHTML=`
      <div role="dialog" aria-modal="true" aria-labelledby="corItensTitulo" style="width:min(760px,96vw);max-height:92vh;overflow:auto;background:#fff;border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.30);padding:22px;color:#2f2a4a;font-family:Arial,sans-serif">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:12px">
          <div>
            <h2 id="corItensTitulo" style="margin:0 0 6px;color:#5548a8;font-size:22px">Conteúdo da declaração</h2>
            <div style="font-size:14px;color:#70688c;line-height:1.4">Adicione cada produto separadamente. A pré-postagem só continuará quando você clicar em <b>Confirmar conteúdo</b>.</div>
          </div>
          <button type="button" id="corItensFechar" aria-label="Fechar" style="border:0;background:#eeeaf9;color:#5548a8;border-radius:10px;width:38px;height:38px;font-size:22px;cursor:pointer">×</button>
        </div>
        <div style="padding:10px 12px;margin:0 0 12px;background:#f1eef9;border-radius:10px;font-size:13px">
          <div id="corItensOrigem"></div><small>Edite apenas para descrever o conteúdo real. Mantenha a identificação do produto e os riscos. O XML original será preservado.</small>
          <input type="file" id="corItensXmlV580" accept=".xml,text/xml,application/xml" style="display:none">
          <button type="button" id="corItensImportarV580" style="margin-top:8px;border:1px solid #d8d1ef;background:#fff;color:#5548a8;border-radius:8px;padding:8px;cursor:pointer">Importar XML da NF-e</button>
          <div id="corItensReferenciaV580" style="margin-top:5px;white-space:pre-wrap"></div>
        </div>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) 120px 150px auto;gap:10px;align-items:end;background:#f7f5fc;border:1px solid #e2ddf4;border-radius:14px;padding:14px">
          <label style="font-size:12px;font-weight:700;color:#5548a8">Descrição
            <input id="corItemDescricao" type="text" autocomplete="off" placeholder="Ex.: Renova Área dos Olhos" style="margin-top:5px;width:100%;box-sizing:border-box;border:1px solid #d8d1ef;border-radius:10px;padding:11px;background:#fff">
          </label>
          <label style="font-size:12px;font-weight:700;color:#5548a8">Quantidade
            <input id="corItemQuantidade" type="number" min="1" step="1" value="1" style="margin-top:5px;width:100%;box-sizing:border-box;border:1px solid #d8d1ef;border-radius:10px;padding:11px;background:#fff">
          </label>
          <label style="font-size:12px;font-weight:700;color:#5548a8">Valor unitário (R$)
            <input id="corItemValor" type="text" inputmode="decimal" placeholder="0,00" style="margin-top:5px;width:100%;box-sizing:border-box;border:1px solid #d8d1ef;border-radius:10px;padding:11px;background:#fff">
          </label>
          <button type="button" id="corItemAdicionar" style="border:0;background:#3498db;color:#fff;border-radius:10px;padding:12px 15px;font-weight:700;cursor:pointer;white-space:nowrap">+ Adicionar item</button>
        </div>
        <div id="corItensErro" style="display:none;margin:10px 0 0;padding:9px 11px;background:#fff1f0;border:1px solid #ffc8c4;border-radius:9px;color:#b42318;font-size:13px"></div>
        <div id="corItensLista" style="margin-top:14px"></div>
        <div id="corItensTotalV580" style="margin-top:10px;text-align:right;font-weight:700;color:#5548a8"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px;border-top:1px solid #ece8f5;padding-top:16px">
          <button type="button" id="corItensCancelar" style="border:1px solid #d8d1ef;background:#fff;color:#5548a8;border-radius:10px;padding:11px 18px;font-weight:700;cursor:pointer">Cancelar</button>
          <button type="button" id="corItensConfirmar" style="border:0;background:#5a4fa3;color:#fff;border-radius:10px;padding:11px 18px;font-weight:700;cursor:pointer">Confirmar conteúdo</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const q=sel=>wrap.querySelector(sel);
    const erro=msg=>{const e=q('#corItensErro');e.textContent=msg;e.style.display='block';};
    const limparErro=()=>{const e=q('#corItensErro');e.textContent='';e.style.display='none';};
    const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    const escapar=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const render=()=>{
      const box=q('#corItensLista');
      q('#corItensOrigem').textContent=origem+(opcoes.volumeManual?' — Volume '+opcoes.volumeManual+'/'+opcoes.totalVolumes:'');
      q('#corItensReferenciaV580').textContent=opcoes.volumeManual&&meta?meta.itens.map(x=>x.descricao+' • '+x.quantidade+' × '+moeda(x.valor)).join('\n'):'';
      q('#corItensTotalV580').textContent=itens.length+' item(ns) • Total '+moeda(itens.reduce((s,x)=>s+x.quantidade*x.valor,0));
      if(!itens.length){box.innerHTML='<div style="padding:18px;text-align:center;border:1px dashed #d8d1ef;border-radius:12px;color:#81799b">Nenhum item adicionado.</div>';return;}
      box.innerHTML=`<div style="display:grid;gap:8px">${itens.map((x,i)=>`<div style="display:grid;grid-template-columns:minmax(0,1fr) 90px 120px auto;gap:10px;align-items:center;border:1px solid #e5e0f3;border-radius:12px;padding:11px 12px;background:#fff"><div><div style="font-size:11px;color:#81799b">Descrição</div><button type="button" data-editar="${i}" style="border:none;color:#53489a;background:none;font-weight:bold;cursor:pointer">Editar</button><input aria-label="Descrição do produto ${i+1}" data-descricao="${i}" maxlength="100" readonly style="width:100%;box-sizing:border-box;padding:7px;border:1px solid #dad5eb;border-radius:6px" value="${escapar(x.descricao)}"><small data-original="${i}"></small></div><div><div style="font-size:11px;color:#81799b">Qtd.</div>${x.quantidade}</div><div><div style="font-size:11px;color:#81799b">Valor unitário</div>${moeda(x.valor)}</div><button type="button" data-remover="${i}" style="border:0;background:#d9362b;color:#fff;border-radius:9px;padding:9px 12px;font-weight:700;cursor:pointer">Excluir</button></div>`).join('')}</div>`;
      box.querySelectorAll('[data-editar]').forEach(btn=>{
        const i=Number(btn.dataset.editar),item=itens[i],input=box.querySelector('[data-descricao="'+i+'"]');
        const original=box.querySelector('[data-original="'+i+'"]');
        const avisar=()=>{original.textContent=item.descricaoOriginal&&item.descricaoOriginal!==item.descricao?'Original: '+item.descricaoOriginal:'';};
        avisar();
        btn.onclick=()=>{
          input.readOnly=!input.readOnly;
          btn.textContent=input.readOnly?'Editar':'Concluir';
          if(!input.readOnly){input.focus();input.select();}
        };
        input.oninput=()=>{
          item.descricaoOriginal??=item.descricao;
          item.descricao=item.conteudo=input.value.trim();
          avisar();limparErro();
        };
      });
      box.querySelectorAll('[data-remover]').forEach(b=>b.onclick=()=>{itens.splice(Number(b.dataset.remover),1);render();});
    };
    const adicionar=()=>{
      limparErro();
      const descricao=String(q('#corItemDescricao').value||'').trim();
      const quantidade=Number(q('#corItemQuantidade').value);
      const valor=numeroItem(q('#corItemValor').value);
      if(descricao.length<5||descricao.length>100){erro('Informe uma descrição de 5 a 100 caracteres.');q('#corItemDescricao').focus();return;}
      if(!Number.isSafeInteger(quantidade)||quantidade<=0){erro('Informe a quantidade inteira positiva deste item.');return;}
      if(!(valor>0)){erro('Informe o valor unitário do item.');q('#corItemValor').focus();return;}
      itens.push({descricao,conteudo:descricao,quantidade,valor});
      q('#corItemDescricao').value='';q('#corItemQuantidade').value='1';q('#corItemValor').value='';
      render();q('#corItemDescricao').focus();
    };
    const fechar=ret=>{document.removeEventListener('keydown',bloquearEnter,true);wrap.remove();resolve(ret);};
    const bloquearEnter=e=>{
      if(e.key==='Enter' && wrap.contains(e.target)){
        e.preventDefault();e.stopPropagation();
      }
      if(e.key==='Escape'){e.preventDefault();fechar(null);}
    };
    document.addEventListener('keydown',bloquearEnter,true);
    q('#corItemAdicionar').onclick=adicionar;
    const xmlInput=q('#corItensXmlV580');
    q('#corItensImportarV580').onclick=()=>xmlInput.click();
    xmlInput.onchange=async()=>{
      const arquivo=xmlInput.files?.[0];if(!arquivo)return;
      try{
        if(!/\.xml$/i.test(arquivo.name)||arquivo.size>5*1024*1024)throw Error('Selecione XML de até 5 MB.');
        const xml=new DOMParser().parseFromString(await arquivo.text(),'application/xml');
        const novo=extrairItensNfeColetaV580(xml);
        if(!itensNfeCorrespondemV580(novo,dados))throw Error('O XML não corresponde à chave, número e destinatário desta coleta.');
        if(itens.length&&!confirm('Substituir os itens atuais pelos produtos deste XML?'))return;
        meta=novo;dados.itens_nfe_v580=novo;
        itens=opcoes.volumeManual?[]:novo.itens.map(x=>({...x}));
        origem='XML da NF-e '+novo.numero+' importado. Confira os itens'+(opcoes.volumeManual?' deste volume.':'.');
        limparErro();render();
      }catch(e){erro(e.message)}finally{xmlInput.value=''}
    };
    q('#corItensFechar').onclick=()=>fechar(null);
    q('#corItensCancelar').onclick=()=>fechar(null);
    q('#corItensConfirmar').onclick=()=>{
      limparErro();
      if(!validarItensDeclaracaoV580(itens)){erro('Confira a descrição (5 a 100 caracteres), quantidade inteira positiva e valor unitário positivo de cada produto. Não arredondamos quantidades da NF-e automaticamente.');return;}
      fechar(itens.map(x=>({...x})));
    };
    wrap.addEventListener('click',e=>{if(e.target===wrap)fechar(null);});
    render();setTimeout(()=>q('#corItemDescricao')?.focus(),50);
  });
}

const correiosEmCursoV617=new Set();
async function gerarPrePostagemCorreiosDaColeta(id,opcoes={}){
  return operarCorreiosV617(id,()=>gerarComConsultaV617(id,opcoes));
}
async function operarCorreiosV617(id,acao){
  const key=String(id);
  if(correiosEmCursoV617.has(key))return {ok:false,cancelado:true};
  correiosEmCursoV617.add(key);
  try{
    if(navigator.locks?.request)return await navigator.locks.request('correios-coleta-'+key,{ifAvailable:true},lock=>{
      if(!lock)throw Error('A coleta está em uso em outra aba.');
      return acao();
    });
    return await acao();
  }
  catch(e){alert(e.message);return {ok:false,erro:e.message};}
  finally{correiosEmCursoV617.delete(key);}
}
function localizarColetaV617(id){
  return operarCorreiosV617(id,async()=>{
    const a=coletaAgendamentos.find(x=>String(x.id)===String(id));
    if(!a||!coletaRegistroEhCorreios(a))throw Error('Atualize o painel de coletas.');
    return consultarColetaV617(a,'',false);
  });
}
async function consultarColetaV617(a,chave,automatico){
  const dlg=document.createElement('dialog');
  dlg.style.cssText='position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(680px,95vw);max-height:88vh;border:none;border-radius:16px;color:#342d56;padding:22px;box-shadow:0 15px 70px #25195255';
  dlg.innerHTML='<style>dialog [data-salvar][hidden], dialog [data-nova][hidden]{display:none!important}</style><form><h2 style="font-size:20px;margin:0 0 8px">Localizar pré-postagem existente</h2><strong data-alvo></strong><p>Confira a nota e o destinatário. O vínculo preserva a classificação dos Correios e não confirma a retirada.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><input aria-label="Código do objeto" placeholder="Código do objeto (opcional)" maxlength="22" style="flex:1;min-width:160px;padding:10px;border:1px solid #b7add8;border-radius:8px"><button class="btn azul">Pesquisar</button></div><p role="status"></p><div data-lista style="display:grid;gap:9px"></div><div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px"><button type="button" class="btn roxo" data-sair>Fechar</button><button type="button" class="btn azul" data-nova hidden>É outra remessa</button><button type="button" class="btn verde" data-salvar hidden>Vincular à coleta</button></div></form>';
  const q=s=>dlg.querySelector(s),campo=q('input'),lista=q('[data-lista]'),msg=q('[role=status]'),salvar=q('[data-salvar]'),nova=q('[data-nova]');
  q('[data-alvo]').textContent=[a.cliente_nome,'NF '+(chave?Number(chave.slice(25,34)):a.numero_nf||a.dados?.numero_nf||'não informada'),a.dados?.cep_destino].filter(Boolean).join(' • ');
  campo.value=/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(a.protocolo_rastreio)?a.protocolo_rastreio:'';
  document.body.appendChild(dlg);
  dlg.showModal();
  return new Promise(resolve=>{
    let ocupado=false,gravando=false,terminou=false,resultado,codigo='';
    const cancelar={ok:false,cancelado:true};
    function fechar(ret){if(terminou)return;terminou=true;dlg.close();dlg.remove();resolve(ret);}
    dlg.oncancel=e=>{e.preventDefault();if(!gravando)fechar(cancelar);};
    q('[data-sair]').onclick=()=>{if(!gravando)fechar(cancelar);};
    function limpar(){lista.replaceChildren();salvar.disabled=salvar.hidden=nova.hidden=true;resultado=null;}
    campo.oninput=()=>{limpar();msg.textContent='Clique em Pesquisar para conferir o código.';};
    async function enviar(selecao){
      const r=await fetch('/api/integracoes?action=documentos-correios&modo=coleta-v617',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({coletaId:a.id,chave,codigo,selecao})});
      const j=await r.json();
      if(!r.ok||!j.ok)throw Error(j.erro||'Não foi possível conferir os Correios.');
      return j;
    }
    const selecionados=()=>Array.from(lista.querySelectorAll('input:checked'),el=>resultado.candidatos[Number(el.value)]);
    function exibir(){
      const {candidatos,volumes}=resultado;
      msg.textContent=candidatos.length?'Selecione '+volumes+' objeto(s). Verifique o código na etiqueta antes de vincular.':'Nenhuma correspondência encontrada. Confira o código na etiqueta.';
      if(resultado.aviso)msg.textContent=resultado.aviso+' '+msg.textContent;
      candidatos.forEach((c,i)=>{
        const linha=document.createElement('label'),item=document.createElement('input'),info=document.createElement('span');
        linha.style.cssText='display:flex;align-items:center;gap:10px;border:1px solid #dad5eb;background:#faf9ff;padding:12px;border-radius:10px;overflow-wrap:anywhere';
        item.type=volumes===1?'radio':'checkbox';item.name='objeto';item.value=i;item.disabled=!!c.motivo;
        item.onchange=()=>{salvar.disabled=selecionados().length!==volumes;};
        info.style.whiteSpace='pre-line';
        info.textContent=[(c.codigoObjeto||'Sem código')+' • '+c.status+' • NF '+(c.nf||'não informada'),
          [c.nome,c.cep,c.data].filter(Boolean).join(' • '),
          c.motivo||[c.chaveOk?'Chave conferida':'Chave não conferida',c.nomeOk&&'nome confere',c.cepOk&&'CEP confere',c.codOk&&'objeto confere'].filter(Boolean).join(' • ')].join('\n');
        linha.append(item,info);lista.append(linha);
      });
      salvar.hidden=!candidatos.some(c=>!c.motivo);salvar.disabled=true;
      nova.hidden=!!resultado.aviso||!automatico||candidatos.some(c=>c.chaveOk||c.nfOk||c.codOk);
    }
    async function buscar(){
      if(ocupado)return;
      ocupado=campo.disabled=true;limpar();codigo=campo.value.replace(/\s/g,'').toUpperCase();
      msg.textContent='Consultando os Correios…';
      try{
        resultado=await enviar();
        if(terminou)return;
        if(automatico&&!resultado.aviso&&!resultado.candidatos.length&&!codigo)return fechar(null);
        exibir();
      }catch(e){limpar();msg.textContent=e.message+(automatico?' Emissão interrompida.':'');}
      finally{ocupado=campo.disabled=false;}
    }
    q('form').onsubmit=e=>{e.preventDefault();buscar();};
    nova.onclick=()=>{if(resultado&&!resultado.aviso&&!nova.hidden&&confirm('Confirma que a remessa é diferente e não tem pré-postagem?'))fechar(null);};
    salvar.onclick=async()=>{
      if(ocupado||!resultado||salvar.hidden||salvar.disabled)return;
      const itens=selecionados();
      if(itens.length!==resultado.volumes||!confirm('Vincular à coleta de '+a.cliente_nome+'?\n'+itens.map(x=>x.codigoObjeto).join('\n')+'\nConfira os volumes e a classificação no rótulo oficial.'))return;
      ocupado=gravando=campo.disabled=salvar.disabled=true;nova.hidden=true;
      msg.textContent='Conferindo e vinculando…';
      try{
        const {pre}=await enviar(itens.map(({id,codigoObjeto})=>({id,codigoObjeto})));
        a.dados={...a.dados,prepostagem_correios:pre};a.protocolo_rastreio=pre.codigoObjeto;
        fechar({ok:true,...pre,existente:true});
        try{await carregarPainelRodonaves();}catch{alert('Vínculo salvo. Atualize o painel.');}
        mostrarBalaoSistema('Pré-postagem vinculada',itens.map(x=>x.codigoObjeto).join(', '));
      }catch(e){limpar();msg.textContent=e.message+' Atualize o painel antes de repetir.';}
      finally{ocupado=gravando=campo.disabled=false;}
    };
    buscar();
  });
}

async function gerarComConsultaV617(id,{perguntarDocumentos=true,silencioso=false}={}){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id)); if(!a)throw new Error('Coleta não encontrada.');
  if(!coletaRegistroEhCorreios(a))return {ok:false,ignorado:true};
  const existente=prepostagemCorreiosDaColeta(a);
  if(existente?.idPrePostagem){
    if(!silencioso)alert(`Esta coleta já possui pré-postagem.\n\nID: ${existente.idPrePostagem}${existente.codigoObjeto?`\nObjeto: ${existente.codigoObjeto}`:''}`);
    if(perguntarDocumentos){
      enviarPrepostagemParaModuloCorreios(a,existente);
      mostrarBalaoSistema('Correios','Pré-postagem existente carregada. O rótulo passa pela conferência oficial de risco aéreo.');
    }
    return {ok:true,...existente,existente:true};
  }
  const d=a.dados||{}; let codigo=codigoServicoCorreiosDaColeta(a);
  if(!codigo){
    const informado=prompt('Não encontrei a modalidade escolhida na cotação. Informe o código CONTRATO AG:\n\n03298 = PAC\n03220 = SEDEX\n03158 = SEDEX 10\n03140 = SEDEX 12\n03204 = SEDEX HOJE\n04227 = MINI ENVIOS','03298');
    if(informado===null)return {ok:false,cancelado:true}; codigo=String(informado).replace(/\D/g,'').slice(0,5);
  }
  const cu=parseCidadeUfColeta(d.cidade_destino||'');
  const cliente=(emailClientes||[]).find(c=>String(c.id)===String(a.cliente_id))||(emailClientes||[]).find(c=>normalizarNomeEmail(c.nome||'')===normalizarNomeEmail(a.cliente_nome||''));
  const destino={
    nome:a.cliente_nome||d.razao_destino||cliente?.nome||'',cpfCnpj:d.cnpj_destino||cliente?.cpf_cnpj||'',telefone:cliente?.telefone||cliente?.celular||'',email:cliente?.email||'',
    cep:d.cep_destino||cliente?.cep||'',logradouro:d.endereco_destino||cliente?.endereco||cliente?.logradouro||'',numero:d.numero_destino||cliente?.numero||'',complemento:d.complemento_destino||cliente?.complemento||'',bairro:d.bairro_destino||cliente?.bairro||'',cidade:cu.cidade||cliente?.cidade||'',uf:cu.uf||cliente?.uf||''
  };
  const faltam=[]; if(!destino.cep)faltam.push('CEP');if(!destino.logradouro)faltam.push('logradouro');if(!destino.numero)faltam.push('número');if(!destino.bairro)faltam.push('bairro');if(!destino.cidade)faltam.push('cidade');if(!destino.uf)faltam.push('UF');
  if(faltam.length)throw new Error('Complete o cadastro/endereço do cliente antes de gerar a pré-postagem: '+faltam.join(', ')+'.');
  if(silencioso)return {ok:false,ignorado:true,erro:'A declaração de risco aéreo exige confirmação explícita do operador.'};
  const qtdVolumes=Math.max(1,parseInt(a.volumes||d.volumes||1,10)||1);
  const totalKg=numeroColetaApi(a.peso||d.peso)||0;
  const pesoPorVolume=qtdVolumes>1&&totalKg>0?(totalKg/qtdVolumes):totalKg;
  if(pesoPorVolume<=0)throw new Error('Informe o peso total da remessa antes de gerar a pré-postagem.');

  // V120: cada pré-postagem dos Correios representa um objeto postal. Quando a coleta possui
  // vários volumes, o peso informado no painel é o total da remessa; portanto criamos uma
  // pré-postagem por volume usando o peso médio por volume, em vez de enviar o peso total
  // (ex.: 327 kg) como se fosse um único pacote.
  const valorTotalNf=numeroColetaApi(d.valor_nf)||0;
  const valorPorVolume=qtdVolumes>1&&valorTotalNf>0?(valorTotalNf/qtdVolumes):valorTotalNf;
  // NF-e opcionalmente já vinculada à coleta. Se faltar, oferece XML ou chave.
  let chaveFiscal=String(a.chave_nfe||d.chave_nfe||d.chave_nf||'').replace(/\D/g,'');
  let itensXmlV580=d.itens_nfe_v580||null;
  if(!silencioso && chaveFiscal.length!==44){
    const escolha=await new Promise(resolve=>{
      const fundo=document.createElement('div');
      fundo.style.cssText='position:fixed;inset:0;background:#0009;z-index:999999;display:flex;align-items:center;justify-content:center;padding:16px';
      fundo.innerHTML='<div style="background:white;border-radius:14px;padding:24px;max-width:470px;width:100%;box-shadow:0 12px 35px #0003;font:15px Arial"><h3 style="margin-top:0;color:#6a1b9a">Nota fiscal para pré-postagem</h3><p>Esta coleta ainda não possui uma chave de NF-e vinculada. Como deseja informar a nota?</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-op="xml" style="padding:10px">Importar XML</button><button type="button" data-op="chave" style="padding:10px">Digitar chave</button><button type="button" data-op="cancelar" style="padding:10px">Cancelar</button></div><input type="file" accept=".xml,text/xml,application/xml" style="display:none"></div>';
      const fechar=v=>{fundo.remove();resolve(v)};
      fundo.querySelector('[data-op="cancelar"]').onclick=()=>fechar({tipo:'cancelar'});
      fundo.querySelector('[data-op="chave"]').onclick=()=>fechar({tipo:'chave'});
      const input=fundo.querySelector('input');
      fundo.querySelector('[data-op="xml"]').onclick=()=>input.click();
      input.onchange=async()=>{
        const arquivo=input.files?.[0];if(!arquivo)return;
        try{
          if(arquivo.size>5*1024*1024)throw Error('XML maior que 5 MB.');
          const doc=new DOMParser().parseFromString(await arquivo.text(),'application/xml');
          if(doc.getElementsByTagName('parsererror').length)throw Error('XML inválido.');
          const inf=doc.getElementsByTagName('infNFe')[0];
          const chave=String(inf?.getAttribute('Id')||'').replace(/^NFe/i,'').replace(/\D/g,'');
          if(chave.length!==44||chave.slice(20,22)!=='55')throw Error('O arquivo não contém uma chave NF-e modelo 55 válida.');
          const prot=doc.getElementsByTagName('infProt')[0];
          const status=prot?.getElementsByTagName('cStat')[0]?.textContent?.trim();
          if(status!=='100'&&status!=='150')throw Error('O XML não contém protocolo de autorização da NF-e (100/150).');
          const dest=inf.getElementsByTagName('dest')[0];
          const docXml=(dest?.getElementsByTagName('CPF')[0]?.textContent||dest?.getElementsByTagName('CNPJ')[0]?.textContent||'').replace(/\D/g,'');
          const docColeta=String(d.cnpj_destino||cliente?.cpf_cnpj||'').replace(/\D/g,'');
          if(docXml&&docColeta&&docXml!==docColeta)throw Error('O CPF/CNPJ do destinatário do XML é diferente do destinatário da coleta.');
          fechar({tipo:'xml',chave,itensNfe:extrairItensNfeColetaV580(doc)});
        }catch(e){alert('Não foi possível utilizar o XML: '+e.message);input.value='';}
      };
      document.body.appendChild(fundo);
    });
    if(escolha.tipo==='cancelar')return {ok:false,cancelado:true};
    if(escolha.tipo==='xml'){chaveFiscal=escolha.chave;itensXmlV580=escolha.itensNfe;}
    else{
      const informada=prompt('Informe os 44 dígitos da chave da NF-e autorizada:','');
      if(informada===null)return {ok:false,cancelado:true};
      chaveFiscal=informada.replace(/\D/g,'');
    }
  }
  if(chaveFiscal.length!==44){
    if(silencioso)return {ok:false,ignorado:true,erro:'NF-e sem chave de 44 dígitos; pré-postagem automática não executada.'};
    throw new Error('Informe a chave de 44 dígitos ou importe o XML da NF-e autorizada.');
  }
  if(chaveFiscal.slice(20,22)!=='55')throw new Error('A chave informada não é de NF-e modelo 55.');
  const numeroFiscal=String(Number(chaveFiscal.slice(25,34)));
  const numeroCadastro=String(a.numero_nf||d.numero_nf||'').replace(/\D/g,'');
  if(numeroCadastro&&String(Number(numeroCadastro))!==numeroFiscal)throw Error('Confira a NF da coleta antes de continuar. A chave é da NF '+numeroFiscal+'.');
  const inicioV617=Date.now();
  const achadoV617=await consultarColetaV617(a,chaveFiscal,true);
  if(achadoV617)return achadoV617;
  const dadosItensV580={...d,chave_nfe:chaveFiscal,numero_nf:numeroFiscal,cnpj_destino:destino.cpfCnpj,itens_nfe_v580:itensXmlV580};
  const itensPorVolumeV580=[];
  for(let v=1;v<=qtdVolumes;v++){
    const itens=await coletarItensDeclaracaoPrePostagemCorreios(dadosItensV580,qtdVolumes>1?{volumeManual:v,totalVolumes:qtdVolumes}:{});
    if(itens===null)return {ok:false,cancelado:true};
    itensPorVolumeV580.push(itens);
  }
  const itensDeclaracao=itensPorVolumeV580[0];
  const resumoV583='NF-e '+numeroFiscal+' — '+qtdVolumes+' volume(s)\n'+itensPorVolumeV580.map((itens,i)=>'Volume '+(i+1)+': '+itens.map(x=>x.quantidade+' × '+x.descricao).join('; ')).join('\n');
  const escolha=await perguntarRestricaoAereaCorreios(resumoV583);
  if(escolha===null)return {ok:false,cancelado:true};
  const restricaoAerea=escolha.risco==='sim',cienteObjetoNaoProibido=escolha.cienteObjetoNaoProibido===true;
  if(Date.now()-inicioV617>30000){
    const recente=await consultarColetaV617(a,chaveFiscal,true);
    if(recente)return recente;
  }
  const basePayload={codigoServico:codigo,pesoKg:pesoPorVolume,medidas:d.medidas,numeroNf:numeroFiscal,chaveNFe:chaveFiscal,valorNf:valorPorVolume||d.valor_nf,mercadoria:d.mercadoria||'Cosméticos',itensDeclaracaoConteudo:itensDeclaracao,destino,restricaoAereaConfirmada:restricaoAerea,cienteObjetoNaoProibido,totalVolumes:qtdVolumes,pesoTotalKg:totalKg,valorTotalNf};
  if(restricaoAerea)basePayload.listaServicoAdicional=[{codigoServicoAdicional:'095'}];
  if(!silencioso)mostrarBalaoSistema('Correios',qtdVolumes>1?`Gerando ${qtdVolumes} pré-postagens • ${pesoPorVolume.toFixed(3).replace('.',',')} kg por volume...`:(restricaoAerea?'Gerando pré-postagem com restrição aérea (095)...':'Enviando declaração SEM restrição aérea aos Correios...'));

  const geradas=[];let pendenciaEmissaoV577='';
  for(let volumeNumero=1;volumeNumero<=qtdVolumes;volumeNumero++){
    try{
    if(!silencioso && qtdVolumes>1) mostrarBalaoSistema('Correios',`Gerando volume ${volumeNumero}/${qtdVolumes}...`);
    const payload={...basePayload,volumeNumero,itensDeclaracaoConteudo:itensPorVolumeV580[volumeNumero-1]};
    const r=await fetch('/api/integracoes?action=criar-prepostagem-correios',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j.ok){
      const detalhe=geradas.length?`\n\n${geradas.length} volume(s) já foram criados antes da falha. Não repita a operação sem verificar para evitar duplicidade.`:'';
      throw new Error((j.erro||`HTTP ${r.status}`)+detalhe);
    }
    geradas.push({idPrePostagem:j.idPrePostagem,codigoObjeto:j.codigoObjeto||'',codigoServico:j.codigoServico,servico:j.servico||'',volumeNumero,pesoKg:pesoPorVolume,diagnosticoAereo:j.diagnosticoAereo||null,statusCorreios:j.diagnosticoAereo?.registroCorreios?.status||'NAO_CONFIRMADO'});
    const dg=j.diagnosticoAereo;
    if(!dg||(dg.impressaoLiberada!==true&&!(qtdVolumes===1&&dg.rotuloParaConferencia===true))||dg.codigo095Enviado!==restricaoAerea){
      pendenciaEmissaoV577=dg?.divergenciaRegistro===true&&dg.codigo095Enviado===restricaoAerea?'Os Correios gravaram classificação diferente da declaração enviada (095 enviado: '+(restricaoAerea?'SIM':'NÃO')+'; gravado: '+(dg.registroCorreios?.codigo095Gravado==null?'não informado':dg.registroCorreios.codigo095Gravado?'SIM':'NÃO')+'). O portal respeitou a escolha. ID preservado. Solicite regularização oficial antes de postar.':'Pré-postagem criada, mas classificação aérea não confirmada. ID preservado; confira o registro oficial antes de imprimir ou gerar novos volumes.';
      break;
    }
    }catch(e){
      if(!geradas.length)throw e;
      pendenciaEmissaoV577=String(e.message||e)+' Não repita a criação; os volumes já confirmados serão preservados.';
      break;
    }
  }
  const j=geradas[0]||{};
  const pre={emissaoParcialV577:geradas.length!==qtdVolumes,pendenciaEmissaoV577,idPrePostagem:j.idPrePostagem,codigoObjeto:j.codigoObjeto||'',codigoServico:j.codigoServico||codigo,servico:j.servico||'',gerada_em:new Date().toISOString(),prepostagens:geradas,quantidadeVolumes:qtdVolumes,pesoTotalKg:totalKg,pesoPorVolumeKg:pesoPorVolume,restricaoAereaConfirmada:restricaoAerea,cienteObjetoNaoProibido,transporteAereo:restricaoAerea?'nao':'pode',diagnosticoAereo:j.diagnosticoAereo||null};
  const novosDados={...d,chave_nfe:chaveFiscal,numero_nf:numeroFiscal,itens_nfe_v580:itensNfeCorrespondemV580(dadosItensV580.itens_nfe_v580,dadosItensV580)?dadosItensV580.itens_nfe_v580:null,conteudo_correios_por_volume_v580:itensPorVolumeV580,codigo_servico_correios:codigo,prepostagem_correios:pre};
  if(j.cepUtilizado && String(j.cepUtilizado)!==String(j.cepOriginal||'')){
    novosDados.cep_destino=String(j.cepUtilizado).replace(/(\d{5})(\d{3})/,'$1-$2');
    mostrarBalaoSistema('CEP específico usado pelos Correios',novosDados.cep_destino);
  }
  const patch={dados:novosDados,atualizado_em:new Date().toISOString()};
  if(j.codigoObjeto)patch.protocolo_rastreio=j.codigoObjeto;
  const up=await banco.from('coleta_agendamentos').update(patch).eq('id',id); if(up.error)throw new Error('Os Correios retornaram um ID, mas não foi possível vinculá-lo à coleta. Não crie outra pré-postagem antes de conferir o ID '+String(j.idPrePostagem||'')+'. Erro de gravação: '+up.error.message);
  a.dados=novosDados;if(j.codigoObjeto)a.protocolo_rastreio=j.codigoObjeto;
  if(pendenciaEmissaoV577){
    try{if(typeof carregarPainelRodonaves==='function')await carregarPainelRodonaves()}catch(e){console.warn('Atualização após pré-postagem pendente:',e)}
    mostrarBalaoSistema('Correios — conferência necessária',pendenciaEmissaoV577);
    if(!silencioso)alert(pendenciaEmissaoV577+'\n\nObjeto: '+String(j.codigoObjeto||j.idPrePostagem)+'\nUse Conferir risco aéreo no Painel de Coletas. Nenhuma nova pré-postagem será criada automaticamente.');
    return {ok:false,pendenteAereo:true,...pre};
  }
  const canceladas=geradas.filter(x=>/CANCELAD/i.test(x.statusCorreios));
  const naoConfirmadas=geradas.filter(x=>!['PREPOSTADO','PREATENDIDO','POSTADO'].includes(String(x.statusCorreios||'').toUpperCase()));
  if(canceladas.length){
    const aviso='ATENÇÃO: os Correios retornaram status CANCELADO para '+canceladas.map(x=>x.codigoObjeto||x.idPrePostagem).join(', ')+'. O ID foi salvo para auditoria. NÃO gere outra pré-postagem sem investigar a causa.';
    mostrarBalaoSistema('Correios — cancelada',aviso);
    alert(aviso);
    return {ok:false,canceladoNosCorreios:true,prepostagens:geradas};
  }
  if(naoConfirmadas.length){
    mostrarBalaoSistema('Correios — confirmação pendente','O ID foi salvo, mas a consulta oficial não confirmou o status. Verifique no portal dos Correios antes de imprimir ou gerar outro registro.');
  }
  if(naoConfirmadas.length){
    if(!silencioso)alert('Os Correios retornaram o ID '+String(j.idPrePostagem||'')+' e o rastreio '+String(j.codigoObjeto||'')+', porém o status '+String(j.statusCorreios||'DESCONHECIDO')+' NÃO comprova uma pré-postagem ativa. O registro foi salvo. Confira no portal oficial e não repita a criação.');
  }else{
    if(j.diagnosticoAereo?.rotuloParaConferencia){
      mostrarBalaoSistema('Pré-postagem registrada','A API não informou os adicionais. Abra o PDF oficial para conferência; ausência de símbolo não comprova que o conteúdo é permitido por via aérea.');
      if(!silencioso)alert('Pré-postagem registrada nos Correios. Rastreio: '+j.codigoObjeto+'\nA classificação aérea não foi informada pela API. Confira o PDF oficial e a classificação real dos produtos antes de postar.');
    }else{
    mostrarBalaoSistema('Pré-postagem confirmada',qtdVolumes>1?`${qtdVolumes} volumes confirmados • ${j.servico||codigo}`:`${j.servico||codigo}${j.codigoObjeto?' • '+j.codigoObjeto:''}`);
    if(!silencioso)alert(qtdVolumes>1?`Pré-postagens confirmadas nos Correios. Volumes: ${qtdVolumes}.`:`Pré-postagem confirmada nos Correios.\nID: ${j.idPrePostagem}\nRastreio: ${j.codigoObjeto||'-'}`);
    }
  }
  try{localStorage.setItem('sofisticatto_prepostagem_correios_atual',JSON.stringify(prepostagemModuloCorreiosPayload(a,pre)));}catch{}
  // Atualiza o Painel imediatamente para trocar “Gerar pré-postagem” pelos
  // atalhos “Etiqueta 100×150” e “Declaração A4”.
  try{ if(typeof carregarPainelRodonaves==='function') await carregarPainelRodonaves(); }catch(e){ console.warn('Atualização do painel após pré-postagem:',e); }
  if(perguntarDocumentos){
    enviarPrepostagemParaModuloCorreios(a,pre);
    mostrarBalaoSistema('Correios','Pré-postagem pronta. Use Etiqueta 100×150 ou Declaração A4.');
  }
  return {ok:true,...pre};
}


/* V474 — operador informa a data real; API/SSW permanecem fontes separadas. */
function dataHoraRetiradaColetaV474(valor){
 const m=String(valor||'').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/);
 if(!m)return null;
 const [dia,mes,ano,hora,min]=m.slice(1).map(Number);
 if(ano<2020||ano>2100||hora>23||min>59)return null;
 const d=new Date(ano,mes-1,dia,hora,min);
 if(d.getFullYear()!==ano||d.getMonth()!==mes-1||d.getDate()!==dia||d.getHours()!==hora||d.getMinutes()!==min||d.getTime()>Date.now()+5*60000)return null;
 return {iso:d.toISOString(),local:String(valor).trim()};
}
function dataHoraAtualColetaV474(){
 const d=new Date();
 return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
}
const coletasEmAlteracaoV474=new Set();
async function alterarStatusManualColeta(id,novoStatus){
 const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
 if(!a)return alert('Agendamento não encontrado. Atualize o painel.');
 if(coletasEmAlteracaoV474.has(String(id)))return;
 const anterior=statusColetaPainel(a);
 if(['coletado','cancelado'].includes(anterior))return alert('Coleta já encerrada. Recarregue o painel.');
 if(!['coletado','nao_coletada'].includes(novoStatus))return;
 let retirada=null;
 if(novoStatus==='coletado'){
  const texto=prompt('Informe a DATA E HORA REAIS da retirada (DD/MM/AAAA HH:MM).\nPode informar ontem, se a transportadora retirou ontem.\nNão confirme enquanto a mercadoria estiver na Sofisticatto.',dataHoraAtualColetaV474());
  if(texto===null)return;
  retirada=dataHoraRetiradaColetaV474(texto);
  if(!retirada)return alert('Data/hora inválida ou futura. Informe DD/MM/AAAA HH:MM.');
 }
 const rotulo=novoStatus==='coletado'?'coletada':'não coletada';
 const obs=prompt('Observação opcional sobre a '+rotulo+':','');
 if(obs===null)return;
 if(!confirm('Confirmar '+rotulo+'?\nCliente: '+(a.cliente_nome||'—')+'\nNF: '+(a.numero_nf||'—')+'\nTransportadora: '+(a.frete_transportadoras?.nome||'—')+
    (retirada?'\nData real da retirada: '+retirada.local:'')+
    '\n\nEsta é uma confirmação MANUAL; não será atribuída à API da transportadora.'))return;
 coletasEmAlteracaoV474.add(String(id));
 try{
  if(novoStatus==='coletado'&&coletaRegistroEhCorreios(a)&&!prepostagemCorreiosDaColeta(a)?.idPrePostagem){
   if(confirm('Coleta Correios sem pré-postagem. Deseja preparar agora?')){
    try{await gerarPrePostagemCorreiosDaColeta(id,{perguntarDocumentos:true})}
    catch(e){if(!confirm('Não foi possível gerar pré-postagem: '+e.message+'\nRegistrar a coleta mesmo assim?'))return}
   }
  }
  const atual=await banco.from('coleta_agendamentos').select('id,status,status_api,coletado_em').eq('id',id).maybeSingle();
  if(atual.error||!atual.data)throw new Error('Não foi possível conferir status atual da coleta.');
  if(atual.data.coletado_em||['coletado','cancelado'].includes(normalizarStatusColetaPainel(atual.data.status))||normalizarStatusColetaPainel(atual.data.status_api)==='coletado')
   throw new Error('Coleta já concluída ou cancelada em outra atualização; registro preservado.');
  const agora=new Date().toISOString();
  const payload={status:novoStatus,atualizado_em:agora};
  if(retirada)payload.coletado_em=retirada.iso;
  // Nunca reescrever status_api ou consultado_api_em numa confirmação humana.
  const grava=await banco.from('coleta_agendamentos').update(payload).eq('id',id).eq('status',atual.data.status).select('id,status');
  if(grava.error)throw grava.error;
  if(grava.data?.length!==1)throw new Error('Status mudou em outra sessão. Atualize a lista.');
  await registrarEventoColeta(id,anterior,novoStatus,'confirmacao_manual_retirada_v474',
    {observacao:obs||null,data_retira_real:retirada?.iso||null,confirmado_por:usuarioLogado?.login||'sistema'});
  let avisoRastreio='';
  if(retirada){
   try{await criarOuVincularRastreioDaColeta(id,{...a,...payload,status:'coletado'},'confirmacao_manual_retirada_v474')}
   catch(e){avisoRastreio=' A atualização de Saídas em trânsito apresentou falha: '+e.message;console.warn(avisoRastreio)}
  }
  await carregarPainelRodonaves();
  if(retirada){
   const mensagem='Retirada confirmada em '+retirada.local+'. Saiu do painel; registro e histórico preservados.'+avisoRastreio;
   if(typeof mostrarBalaoSistema==='function')mostrarBalaoSistema('Coleta confirmada',mensagem);
   else alert(mensagem);
  }
  if(ce('rastreamentoTabelaSaidas'))await carregarRastreamentosLogistica('saida');
 }catch(e){alert('Não foi possível atualizar a coleta: '+String(e.message||e))}
 finally{coletasEmAlteracaoV474.delete(String(id))}
}

async function reagendarColetaManual(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return;
  const dataAtual=String(a.data_programada||"").slice(0,16);
  const nova=prompt("Informe a nova data e hora no formato AAAA-MM-DD HH:MM:",dataAtual.replace("T"," "));
  if(nova===null)return;
  const normalizada=nova.trim().replace(" ","T");
  const dt=new Date(normalizada);
  if(Number.isNaN(dt.getTime()))return alert("Data e hora inválidas.");
  const anterior=statusColetaPainel(a);
  const r=await banco.from("coleta_agendamentos").update({
    status:"reagendada",
    status_api:"reagendada",
    data_programada:dt.toISOString(),
    atualizado_em:new Date().toISOString()
  }).eq("id",id);
  if(r.error)return alert(r.error.message);
  await registrarEventoColeta(id,anterior,"reagendada","atualizacao_manual",{data_anterior:a.data_programada||null,nova_data:dt.toISOString()});
  await carregarPainelRodonaves();
}

function formularioRastreamentoHtml(sentido){
  const titulo=sentido==="entrada"?"Fornecedor/remetente":"Cliente/destinatário";
  const transportadoras='<option value="">Selecione</option>'+coletaTransportadoras.map(t=>`<option value="${t.id}">${escaparHtmlEmail(t.nome||"")}</option>`).join("");
  return `<div class="rastreamento-grid">
    <input type="hidden" id="rastId_${sentido}">
    <div><label>${titulo}</label><input id="rastParceiro_${sentido}" placeholder="${titulo}"></div>
    <div><label>Transportadora</label><select id="rastTransportadora_${sentido}">${transportadoras}</select></div>
    <div><label>Número da NF-e</label><input id="rastNfe_${sentido}"></div>
    <div><label>Chave da NF-e (44 dígitos)</label><input id="rastChave_${sentido}" maxlength="44" inputmode="numeric"></div>
    <div class="campo-largo" style="background:#f6f4fc;padding:10px;border-radius:10px"><label>Importar XML da NF-e para preencher os identificadores</label><input type="file" accept=".xml,text/xml,application/xml" onchange="importarXmlIdentificadoresRastreioV433(event,'${sentido}')"><small>Importa número da NF, chave de acesso e transportadora quando constarem no XML. Confira antes de salvar.</small></div>
    <div><label>Número do CT-e</label><input id="rastCte_${sentido}"></div>
    <div><label>Protocolo de rastreio</label><input id="rastProtocolo_${sentido}"></div>
    <div class="rastreamento-consulta-inteligente">
      Consulta inteligente: Protocolo/Minuta → Nota Fiscal → CT-e → Chave da NF-e.
    </div>
    <div><label>Data de postagem/coleta</label><input id="rastData_${sentido}" type="date"></div>
    <div><label>Previsão de entrega</label><input id="rastPrevisao_${sentido}" type="date"></div>
    <div><label>Volumes</label><input id="rastVolumes_${sentido}" type="number" min="1"></div>
    <div><label>Status</label><select id="rastStatus_${sentido}">
      <option value="aguardando_coleta">Aguardando coleta</option>
      <option value="em_transito">Em trânsito</option>
      <option value="na_filial">Na filial</option>
      <option value="saiu_entrega">Saiu para entrega</option>
      <option value="${sentido==="entrada"?"recebido":"entregue"}">${sentido==="entrada"?"Recebido":"Entregue"}</option>
      <option value="atrasado">Atrasado</option>
      <option value="ocorrencia">Com ocorrência</option>
    </select></div>
    <div class="campo-largo"><label>Observação</label><textarea id="rastObs_${sentido}" rows="2"></textarea></div>
    <div class="campo-largo email-acoes">
      <button class="btn verde" onclick="salvarRastreamentoLogistica('${sentido}')">Salvar</button>
      <button class="btn azul" onclick="fecharFormularioRastreamento('${sentido}')">Fechar</button>
    </div>
  </div>`;
}
async function importarXmlIdentificadoresRastreioV433(event,sentido){
  const arquivo=event?.target?.files?.[0];if(!arquivo)return;
  try{
    const xml=new DOMParser().parseFromString(await arquivo.text(),'application/xml');
    if(xml.querySelector('parsererror'))throw new Error('XML inválido.');
    const inf=xml.getElementsByTagName('infNFe')[0];
    const chave=String(inf?.getAttribute('Id')||'').replace(/^NFe/i,'').replace(/\D/g,'');
    const ide=xml.getElementsByTagName('ide')[0];
    const nf=ide?.getElementsByTagName('nNF')[0]?.textContent?.trim()||'';
    if(chave&&chave.length!==44)throw new Error('Chave NF-e do XML não possui 44 dígitos.');
    if(!chave&&!nf)throw new Error('O XML não contém número ou chave da NF-e.');
    const dest=xml.getElementsByTagName('dest')[0];
    const destinatario=dest?.getElementsByTagName('xNome')[0]?.textContent?.trim()||'';
    const campoParceiro=ce(`rastParceiro_${sentido}`);
    const anterior=campoParceiro?.value?.trim()||'';
    const normNome=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
    const chaveAtual=ce(`rastChave_${sentido}`)?.value?.replace(/\D/g,'')||'';
    const nfAtual=ce(`rastNfe_${sentido}`)?.value?.trim()||'';
    if(chaveAtual&&chave&&chaveAtual!==chave)throw new Error('A chave do XML é diferente da chave deste rastreamento. Confira a nota antes de alterar.');
    if(nfAtual&&nf&&nfAtual!==nf)throw new Error('O número da NF-e do XML é diferente do rastreamento aberto.');
    if(destinatario&&campoParceiro&&normNome(anterior)!==normNome(destinatario)){
      const msg=anterior
        ?`O destinatário do XML é "${destinatario}", mas o rastreamento está como "${anterior}". Deseja corrigir o nome com o destinatário da NF-e? A alteração só será gravada ao clicar em Salvar.`
        :`Preencher destinatário conforme XML: "${destinatario}"?`;
      if(!confirm(msg))throw new Error('Importação cancelada para evitar associar a NF-e ao destinatário incorreto.');
      campoParceiro.value=destinatario;
    }
    if(chave)ce(`rastChave_${sentido}`).value=chave;
    if(nf)ce(`rastNfe_${sentido}`).value=nf;
    const transp=xml.getElementsByTagName('transporta')[0];
    const nome=transp?.getElementsByTagName('xNome')[0]?.textContent?.trim()||'';
    if(nome){
      const seletor=ce(`rastTransportadora_${sentido}`);
      const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
      const opt=Array.from(seletor.options).find(o=>norm(o.textContent)===norm(nome));
      if(opt&&!seletor.value)seletor.value=opt.value;
    }
    alert('Dados do XML preenchidos. Confira a transportadora e clique em Salvar para registrar as alterações.');
  }catch(e){alert('Não foi possível importar o XML: '+e.message)}
}
async function completarIdentificadoresRastreioV433(rastro,motivo){
  const sentido=rastro.sentido||'saida';
  await carregarTransportadorasRastreamentoIntegrado();
  if(typeof carregarTransportadorasLogistica==='function')await carregarTransportadorasLogistica();
  const lista=sentido==='saida'?(rastreamentosLogistica||[]):(rastreamentosLogistica||[]);
  if(!lista.some(x=>String(x.id)===String(rastro.id)))lista.push(rastro);
  abrirFormularioRastreamento(sentido,rastro.id);
  const box=ce(sentido==='entrada'?'rastreamentoFormEntrada':'rastreamentoFormSaida');
  const aviso=document.createElement('p');aviso.style.cssText='padding:10px;border-radius:8px;background:#fff3db;color:#724700';
  aviso.textContent=motivo+' Importe o XML ou informe os campos manualmente, salve e depois clique em Atualizar rastreio novamente.';
  box.querySelector('h2')?.after(aviso);
}
function abrirFormularioRastreamento(sentido,id=null){
  const box=ce(sentido==="entrada"?"rastreamentoFormEntrada":"rastreamentoFormSaida");
  box.innerHTML=`<div style="background:#fff;border-radius:18px;max-width:980px;width:min(96vw,980px);max-height:90vh;overflow:auto;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.28)"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><h2 style="margin:0;color:#40367b">Editar rastreamento</h2><button type="button" class="btn azul" onclick="fecharFormularioRastreamento('${sentido}')">Fechar</button></div>${formularioRastreamentoHtml(sentido)}</div>`;
  Object.assign(box.style,{display:"flex",position:"fixed",inset:"0",zIndex:"100000",background:"rgba(23,18,54,.58)",alignItems:"center",justifyContent:"center",padding:"18px"});
  if(id){
    const r=rastreamentosLogistica.find(x=>String(x.id)===String(id));
    if(r){
      ce(`rastId_${sentido}`).value=r.id;
      ce(`rastParceiro_${sentido}`).value=r.parceiro_nome||"";
      ce(`rastTransportadora_${sentido}`).value=r.transportadora_id||"";
      ce(`rastNfe_${sentido}`).value=r.numero_nfe||"";
      ce(`rastChave_${sentido}`).value=r.chave_nfe||"";
      ce(`rastCte_${sentido}`).value=r.numero_cte||"";
      ce(`rastProtocolo_${sentido}`).value=r.protocolo_rastreio||"";
      ce(`rastData_${sentido}`).value=String(r.data_postagem||"").slice(0,10);
      ce(`rastPrevisao_${sentido}`).value=String(r.previsao_entrega||"").slice(0,10);
      ce(`rastVolumes_${sentido}`).value=r.volumes||"";
      ce(`rastStatus_${sentido}`).value=r.status||"em_transito";
      ce(`rastObs_${sentido}`).value=r.observacao||"";
    }
  }
}
function fecharFormularioRastreamento(sentido){
  const box=ce(sentido==="entrada"?"rastreamentoFormEntrada":"rastreamentoFormSaida");
  box.style.display="none";box.innerHTML="";
  ["position","inset","zIndex","background","alignItems","justifyContent","padding"].forEach(k=>box.style[k]="");
}
async function salvarRastreamentoLogistica(sentido){
  const id=cv(`rastId_${sentido}`);
  const parceiro=cv(`rastParceiro_${sentido}`).trim();
  if(!parceiro)return alert(sentido==="entrada"?"Informe o fornecedor/remetente.":"Informe o cliente/destinatário.");

  const payload={
    sentido,
    parceiro_nome:parceiro,
    transportadora_id:cv(`rastTransportadora_${sentido}`)||null,
    numero_nfe:cv(`rastNfe_${sentido}`).trim()||null,
    chave_nfe:cv(`rastChave_${sentido}`).replace(/\D/g,"")||null,
    numero_cte:cv(`rastCte_${sentido}`).trim()||null,
    protocolo_rastreio:cv(`rastProtocolo_${sentido}`).trim()||null,
    data_postagem:cv(`rastData_${sentido}`)||null,
    previsao_entrega:cv(`rastPrevisao_${sentido}`)||null,
    volumes:Number(cv(`rastVolumes_${sentido}`))||null,
    status:cv(`rastStatus_${sentido}`)||"em_transito",
    observacao:cv(`rastObs_${sentido}`)||null,
    atualizado_em:new Date().toISOString(),
    atualizado_por:usuarioLogado?.login||null
  };

  // Ao EDITAR, o próprio registro aberto é sempre a base.
  // Procuramos outro registro com a mesma NF/chave/CT-e/protocolo apenas para consolidar.
  if(id){
    const atual=(rastreamentosLogistica||[]).find(x=>String(x.id)===String(id));
    const duplicado=await localizarRastreamentoExistente({
      id,
      sentido,
      transportadoraId:payload.transportadora_id,
      numeroNfe:payload.numero_nfe,
      chaveNfe:payload.chave_nfe,
      numeroCte:payload.numero_cte,
      protocolo:payload.protocolo_rastreio,
      coletaAgendamentoId:atual?.coleta_agendamento_id||null
    });

    const consolidado={
      ...payload,
      coleta_agendamento_id:atual?.coleta_agendamento_id||duplicado?.coleta_agendamento_id||null,
      origem:atual?.origem||duplicado?.origem||null,
      status_api:atual?.status_api||duplicado?.status_api||null,
      ultima_ocorrencia:atual?.ultima_ocorrencia||duplicado?.ultima_ocorrencia||null,
      ultima_ocorrencia_em:atual?.ultima_ocorrencia_em||duplicado?.ultima_ocorrencia_em||null,
      consulta_api:atual?.consulta_api||duplicado?.consulta_api||null,
      consultado_api_em:atual?.consultado_api_em||duplicado?.consultado_api_em||null,
      metodo_consulta:atual?.metodo_consulta||duplicado?.metodo_consulta||null,
      sincronizacao_erro:null
    };

    // Se o duplicado possui um vínculo de coleta e o atual ainda não,
    // removemos o duplicado primeiro para não bater no índice único do vínculo.
    if(duplicado?.id&&duplicado.coleta_agendamento_id&&!atual?.coleta_agendamento_id){
      const del=await banco.from("logistica_rastreamentos").delete().eq("id",duplicado.id);
      if(del.error)return alert("Não foi possível consolidar o rastreio duplicado: "+del.error.message);
    }

    const identificadoresIguais=(linha)=>{
      if(!linha)return false;
      const txt=v=>String(v||"").trim();
      const dig=v=>txt(v).replace(/\D/g,"");
      return txt(linha.protocolo_rastreio)===txt(payload.protocolo_rastreio)
        && dig(linha.chave_nfe)===dig(payload.chave_nfe)
        && txt(linha.numero_nfe)===txt(payload.numero_nfe)
        && txt(linha.numero_cte)===txt(payload.numero_cte);
    };
    let upd=await banco.from("logistica_rastreamentos").update(consolidado).eq("id",id).select("id,protocolo_rastreio,chave_nfe,numero_nfe,numero_cte").limit(1);
    if(upd.error)return alert(upd.error.message);
    let confirmado=Array.isArray(upd.data)&&upd.data.some(x=>String(x.id)===String(id)&&identificadoresIguais(x));

    // Confere TODOS os identificadores. Antes a confirmação olhava praticamente só
    // o protocolo, então uma alteração apenas de NF/chave podia parecer salva sem estar.
    if(!confirmado){
      const conf=await banco.from("logistica_rastreamentos").select("id,protocolo_rastreio,chave_nfe,numero_nfe,numero_cte").eq("id",id).maybeSingle();
      if(!conf.error&&conf.data)confirmado=identificadoresIguais(conf.data);
    }
    if(!confirmado){
      // Fallback seguro pelo backend (service role), protegido pela chave administrativa.
      try{
        const chave=await chaveAdminColeta();
        if(chave){
          const rr=await fetch('/api/integracoes?action=salvar-rastreio-logistica',{
            method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},
            body:JSON.stringify({id,patch:consolidado})
          });
          const dd=await rr.json().catch(()=>({}));
          if(!rr.ok)throw new Error(dd.erro||`HTTP ${rr.status}`);
          confirmado=true;
        }
      }catch(e){console.warn('Fallback de gravação do rastreio:',e.message)}
    }
    if(!confirmado)return alert("A alteração não foi gravada. Verifique a permissão de UPDATE da tabela logistica_rastreamentos ou a chave administrativa.");

    // Mantém a coleta vinculada com os MESMOS identificadores editados. Assim a
    // reconciliação automática não volta a colocar a NF/chave/CT-e/protocolo antigo.
    if(atual?.coleta_agendamento_id){
      try{
        const ca=await banco.from("coleta_agendamentos").select("dados").eq("id",atual.coleta_agendamento_id).maybeSingle();
        const dadosColeta={...(ca.data?.dados||{}),
          numero_nf:payload.numero_nfe,numero_nfe:payload.numero_nfe,
          chave_nfe:payload.chave_nfe,numero_cte:payload.numero_cte,
          protocolo_rastreio:payload.protocolo_rastreio};
        const rc=await banco.from("coleta_agendamentos").update({
          numero_nf:payload.numero_nfe,
          chave_nfe:payload.chave_nfe,
          numero_cte:payload.numero_cte,
          protocolo_rastreio:payload.protocolo_rastreio,
          dados:dadosColeta,
          atualizado_em:new Date().toISOString()
        }).eq("id",atual.coleta_agendamento_id);
        if(rc.error)console.warn("V49: coleta vinculada não atualizada pelo navegador:",rc.error.message);
      }catch(e){console.warn("V49: não foi possível replicar identificadores para a coleta:",e.message)}
      // Também chama o backend seguro para garantir a persistência quando houver RLS antiga.
      try{
        const chave=await chaveAdminColeta();
        if(chave)await fetch('/api/integracoes?action=salvar-rastreio-logistica',{
          method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},
          body:JSON.stringify({id,patch:consolidado})
        });
      }catch(e){console.warn('V49: sincronização segura da coleta:',e.message)}
    }

    if(duplicado?.id&&!(duplicado.coleta_agendamento_id&&!atual?.coleta_agendamento_id)){
      await banco.from("logistica_rastreamentos").delete().eq("id",duplicado.id);
    }

    // A função SQL também faz uma segunda conferência contra duplicidades antigas.
    try{await banco.rpc("fn_deduplicar_rastreamento",{p_id:id})}catch(e){console.warn(e)}
  }else{
    // Novo cadastro: se já houver um rastreio com algum identificador igual,
    // atualiza o existente em vez de inserir outro.
    const existente=await localizarRastreamentoExistente({
      sentido,
      transportadoraId:payload.transportadora_id,
      numeroNfe:payload.numero_nfe,
      chaveNfe:payload.chave_nfe,
      numeroCte:payload.numero_cte,
      protocolo:payload.protocolo_rastreio
    });

    const r=existente?.id
      ?await banco.from("logistica_rastreamentos").update({
          ...payload,
          coleta_agendamento_id:existente.coleta_agendamento_id||null,
          origem:existente.origem||null
        }).eq("id",existente.id)
      :await banco.from("logistica_rastreamentos").insert([payload]);

    if(r.error)return alert(r.error.message);
    if(existente?.id){
      try{await banco.rpc("fn_deduplicar_rastreamento",{p_id:existente.id})}catch(e){console.warn(e)}
    }
  }

  fecharFormularioRastreamento(sentido);
  await carregarRastreamentosLogistica(sentido);
}
let reconciliacaoRastreiosColetasEmAndamento=false;
let reconciliacaoRastreiosUltimaV465=0;
async function reconciliarRastreiosDasColetasConfiguradas(){
  if(Date.now()-reconciliacaoRastreiosUltimaV465<15*60*1000)return;
  reconciliacaoRastreiosUltimaV465=Date.now();
  if(reconciliacaoRastreiosColetasEmAndamento)return;
  reconciliacaoRastreiosColetasEmAndamento=true;
  try{
    if(!Array.isArray(coletaTransportadoras)||!coletaTransportadoras.length){
      await carregarTransportadorasColeta();
    }
    const r=await banco.from("coleta_agendamentos")
      .select("*")
      .not("transportadora_id","is",null)
      .order("created_at",{ascending:false})
      .limit(1000);
    if(r.error)throw r.error;
    const candidatas=(r.data||[]).filter(c=>{
      const st=String(c.status_api||c.status||"").toLowerCase();
      if(["rascunho","cancelado","cancelamento_solicitado","erro"].includes(st))return false;
      const d=c.dados||{};
      return !!(String(c.numero_nf||d.numero_nf||d.numero_nfe||"").trim()||
        String(c.chave_nfe||d.chave_nfe||d.chave_nf||"").replace(/\D/g,"")||
        String(c.numero_cte||d.numero_cte||"").trim()||
        String(c.protocolo_rastreio||c.protocolo_cotacao||"").trim());
    });
    for(const c of candidatas){
      const existente=await localizarRastreamentoExistente({
        sentido:"saida",transportadoraId:c.transportadora_id,
        numeroNfe:c.numero_nf||c.dados?.numero_nf||c.dados?.numero_nfe||null,
        chaveNfe:c.chave_nfe||c.dados?.chave_nfe||c.dados?.chave_nf||null,
        numeroCte:c.numero_cte||c.dados?.numero_cte||null,
        protocolo:c.protocolo_rastreio||c.protocolo_cotacao||null,
        coletaAgendamentoId:c.id
      });
      if(!existente?.id){
        await criarOuVincularRastreioDaColeta(c.id,c,"reconciliacao_v40");
      }
    }
  }catch(e){
    console.warn("V40: não foi possível reconciliar coletas e rastreios:",e.message);
  }finally{
    reconciliacaoRastreiosColetasEmAndamento=false;
  }
}

async function carregarRastreamentosLogistica(sentido){
  const conferirVend=ce('conferirVend639');
  if(conferirVend)conferirVend.style.display=podeConferirVendedoras639()?'':'none';
  // Exibe o histórico imediatamente, sem reconciliar até 1000 coletas na
  // abertura da aba. O botão "Verificar APIs" executa a conciliação quando solicitado.
  try{
    if(sentido==="saida")await carregarTransportadorasRastreamentoIntegrado();
  }catch(e){
    console.warn("Falha ao carregar lista de integrações; continuando com o painel:",e);
  }
  const r=await banco.from("logistica_rastreamentos").select("*,frete_transportadoras(nome)").eq("sentido",sentido).order("created_at",{ascending:false});
  rastreamentosLogistica=r.error?[]:(r.data||[]);
  if(sentido==='saida'&&!usuarioEhVendedoraRastreio?.()){
    await carregarClientesRastreioV415();
    const candidatos=rastreamentosLogistica.filter(x=>!x.cliente_id&&!x.numero_nfe&&(/correios|coreios/i.test(x.frete_transportadoras?.nome||'')||/^[A-Z]{2}\\d{9}BR$/i.test(x.protocolo_rastreio||'')));
    for(const x of candidatos){
      const nome=rastNomeV415(x.parceiro_nome);
      const encontrados=rastClientesV415.filter(c=>nome&&rastNomeV415(c.nome)===nome);
      if(encontrados.length!==1)continue;
      const resultado=await banco.from('logistica_rastreamentos').update({cliente_id:encontrados[0].id}).eq('id',x.id).is('cliente_id',null).select('id,cliente_id').maybeSingle();
      if(!resultado.error&&resultado.data)x.cliente_id=resultado.data.cliente_id;
    }
  }
  if(usuarioEhVendedoraRastreio?.()){
    await carregarEscopoVendedoraColetas();
    const agIds=new Set((coletaAgendamentos||[]).map(a=>String(a.id)));
    rastreamentosLogistica=rastreamentosLogistica.filter(x=>
      ((x.vendedora_id&&((typeof idsVendedoraUsuario==='function')?[...idsVendedoraUsuario()]:[String(usuarioLogado?.vendedora_id||'')]).map(String).includes(String(x.vendedora_id))) || registroPermitidoVendedora(x.cliente_id,x.parceiro_nome)) || (x.coleta_agendamento_id&&agIds.has(String(x.coleta_agendamento_id)))
    );
  }
  // V58: evita duplicidade visual quando a mesma coleta/NF foi reconciliada mais de
  // uma vez. Só consolida registros com identificadores realmente iguais; remessas
  // distintas da mesma NF continuam separadas quando protocolo/CT-e forem diferentes.
  if(sentido==="saida"){
    const unicos=new Map();
    for(const x of rastreamentosLogistica){
      const nf=String(x.numero_nfe||'').trim();
      const chave=String(x.chave_nfe||'').replace(/\D/g,'');
      const cte=String(x.numero_cte||'').trim();
      const prot=String(x.protocolo_rastreio||'').trim();
      const nomeTrans=String(x.frete_transportadoras?.nome||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      const idTrans=String(x.transportadora_id||x.frete_transportadoras?.nome||'').toLowerCase();
      const correios=/correios|coreios/.test(nomeTrans);
      const protNorm=prot.toUpperCase();
      const ident=prot||cte||chave||nf;
      // V84: nos Correios o código de rastreio é globalmente único. Não importa se
      // o cadastro está como "Correios", "CORREIOS PAC" ou "Correios 03298".
      const key=(correios&&/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(protNorm))
        ?`correios|${protNorm}`
        :(ident?`${idTrans}|${nf}|${chave}|${cte}|${prot}`:`id:${x.id}`);
      const atual=unicos.get(key);
      if(!atual){
        unicos.set(key,x);
      }else{
        const score=v=>
          (correios&&v.metodo_consulta==='Correios API Rastro'?50:0)+
          (v.coleta_agendamento_id?20:0)+
          (v.numero_nfe?4:0)+(v.chave_nfe?4:0)+(v.numero_cte?3:0)+(v.protocolo_rastreio?5:0)+
          (/correios/i.test(String(v.frete_transportadoras?.nome||''))?1:0);
        if(['entregue','recebido'].includes(String(x.status||'').toLowerCase()) &&
           !['entregue','recebido'].includes(String(atual.status||'').toLowerCase())){
          unicos.set(key,{...atual,...x,coleta_agendamento_id:x.coleta_agendamento_id||atual.coleta_agendamento_id});
          continue;
        }
        if(['entregue','recebido'].includes(String(atual.status||'').toLowerCase()) &&
           !['entregue','recebido'].includes(String(x.status||'').toLowerCase()))continue;
        const sx=score(x),sa=score(atual);
        if(sx>sa || (sx===sa&&new Date(x.updated_at||x.atualizado_em||x.created_at||0)>new Date(atual.updated_at||atual.atualizado_em||atual.created_at||0))){
          unicos.set(key,{...atual,...x,
            numero_nfe:x.numero_nfe||atual.numero_nfe,
            chave_nfe:x.chave_nfe||atual.chave_nfe,
            numero_cte:x.numero_cte||atual.numero_cte,
            coleta_agendamento_id:x.coleta_agendamento_id||atual.coleta_agendamento_id
          });
        }else{
          unicos.set(key,{...x,...atual,
            numero_nfe:atual.numero_nfe||x.numero_nfe,
            chave_nfe:atual.chave_nfe||x.chave_nfe,
            numero_cte:atual.numero_cte||x.numero_cte,
            coleta_agendamento_id:atual.coleta_agendamento_id||x.coleta_agendamento_id
          });
        }
      }
    }
    rastreamentosLogistica=[...unicos.values()];
  }
  if(sentido==="saida")await rastRecuperarVendedorasV589(rastreamentosLogistica).catch(e=>console.warn("V589 vínculo visual:",e.message));
  const todosRastreiosDoSentido=[...rastreamentosLogistica];
  if(sentido==="saida"){
    // O painel mostra TODAS as transportadoras cadastradas, mas prioriza no topo
    // aquilo que o sistema consegue rastrear automaticamente.
    rastreamentosLogistica=rastreamentosLogistica.filter(x=>
      !["entregue","recebido","cancelado"].includes(String(x.status||"").toLowerCase()) && !correiosCanceladoV466(x) && !correiosAguardandoPostagem(x)
    );
    const prioridade=x=>{
      const nome=x.frete_transportadoras?.nome||"";
      const integrado=transportadoraTemRastreamentoIntegrado(nome);
      const temId=Boolean(x.protocolo_rastreio||x.numero_cte||x.numero_nfe||x.chave_nfe);
      if(integrado&&temId)return 0;
      if(integrado)return 1;
      if(temId)return 2;
      return 3;
    };
    rastreamentosLogistica.sort((a,b)=>{
      const pa=prioridade(a),pb=prioridade(b);if(pa!==pb)return pa-pb;
      return new Date(b.created_at||0)-new Date(a.created_at||0);
    });
  }
  const entreguesStatus=sentido==="entrada"?"recebido":"entregue";
  // Os KPIs usam a lista completa; a tabela de Saídas continua escondendo os entregues,
  // que aparecem na aba própria.
  const emTransito=todosRastreiosDoSentido.filter(x=>!["entregue","recebido","cancelado"].includes(x.status)&&!correiosCanceladoV466(x)&&!correiosAguardandoPostagem(x)).length;
  const entregues=todosRastreiosDoSentido.filter(x=>x.status===entreguesStatus&&!correiosCanceladoV466(x)).length;
  const atrasadas=todosRastreiosDoSentido.filter(x=>!correiosCanceladoV466(x)&&(x.status==="atrasado"||(x.previsao_entrega&&new Date(x.previsao_entrega)<new Date()&&!["entregue","recebido","cancelado"].includes(x.status)))).length;
  if(sentido==="saida"){ce("rastSaidaTransito").textContent=emTransito;ce("rastSaidaEntregues").textContent=entregues;ce("rastSaidaAtrasadas").textContent=atrasadas}
  else{ce("rastEntradaTransito").textContent=emTransito;ce("rastEntradaRecebidas").textContent=entregues;ce("rastEntradaAtrasadas").textContent=atrasadas}
  await carregarClientesRastreioV415();
  if(typeof carregarVendedorasEmail==='function'&&(typeof emailVendedoras==='undefined'||!emailVendedoras.length))await carregarVendedorasEmail();
  const faltantes=[...new Set(rastreamentosLogistica.map(x=>x.cliente_id).filter(id=>id&&!rastClientesV415.some(c=>String(c.id)===String(id))))];
  if(faltantes.length){
    const consulta=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').in('id',faltantes.slice(0,200));
    if(!consulta.error)rastClientesV415.push(...(consulta.data||[]));
  }
  const tb=ce(sentido==="entrada"?"rastreamentoTabelaEntradas":"rastreamentoTabelaSaidas");
  tb.innerHTML=rastreamentosLogistica.length?rastreamentosLogistica.map(x=>{
    const siteV464=rastreioSiteOficialV464(x.frete_transportadoras?.nome||"");
    const integradoV464=transportadoraTemRastreamentoIntegrado(x.frete_transportadoras?.nome)||rastreioDanfeV440(x);
    const textoBusca=[x.parceiro_nome,x.frete_transportadoras?.nome,x.numero_nfe,x.chave_nfe,x.numero_cte,x.protocolo_rastreio,statusLabelRastreamento(x.status),x.status,x.observacao].filter(Boolean).join(" ").toLowerCase();
    return `<tr class="linha-rastreamento-logistica" style="cursor:pointer" title="Clique para ver a linha do tempo do rastreio" onclick="if(event.target.closest(\'button,a\'))return;abrirLinhaTempoRastreio(\'${x.id}\')" data-status="${escaparHtmlEmail(x.status||"")}" data-busca="${escaparHtmlEmail(textoBusca)}">
    <td>${x.created_at?new Date(x.created_at).toLocaleDateString("pt-BR"):"—"}</td>
    <td><button type="button" class="btn" style="background:none;color:inherit;text-align:left;padding:0;font:inherit" onclick="event.stopPropagation();abrirLinhaTempoRastreio('${x.id}')">${escaparHtmlEmail(x.parceiro_nome||"—")}</button><div id="vendSaida639-${escaparHtmlEmail(String(x.id))}" class="rastreio-metodo">👩‍💼 ${escaparHtmlEmail(nomeVendedoraRastreioV415(x))}</div></td>
    <td>${escaparHtmlEmail(x.frete_transportadoras?.nome||"Não informada")}${integradoV464?`<div class="rastreio-metodo">● Rastreio automático</div>`:(siteV464?`<div class="rastreio-metodo">Integração automática pendente</div>`:"")}</td>
    <td>${escaparHtmlEmail(x.numero_nfe||"—")}</td>
    <td>${escaparHtmlEmail((/correios|coreios/i.test(x.frete_transportadoras?.nome||"")&&x.protocolo_rastreio)?x.protocolo_rastreio:(x.numero_cte||x.protocolo_rastreio||"—"))}</td>
    <td>${estadoRedespachoV523(x)?"Pendente — redespacho":escaparHtmlEmail(rastPrevisaoListaV589(x).texto)}</td>
    <td>
      <span class="coleta-status-painel ${classeStatusRastreamento(statusVisualRastreamento(x))}">${statusLabelRastreamento(statusVisualRastreamento(x))}</span>
      ${x.ultima_ocorrencia?`<div class="rastreio-ultima-ocorrencia">${escaparHtmlEmail(x.ultima_ocorrencia)}</div>`:""}
      ${x.sincronizacao_erro?`<div class="rastreio-ultima-ocorrencia" style="color:#a33;">⚠ ${escaparHtmlEmail(resumirErroRodoV595(x.sincronizacao_erro))}</div>`:""}
      ${x.metodo_consulta?`<div class="rastreio-metodo">Localizado por: ${escaparHtmlEmail(x.metodo_consulta)}</div>`:""}
      ${!x.ultima_ocorrencia&&!x.status_api?`<div class="rastreio-metodo" style="color:#956700">Sem ocorrência confirmada pela transportadora.</div>`:""}
      ${x.consultado_api_em?`<div class="rastreio-metodo" title="Consulta realizada ao servidor da transportadora">Consulta: ${new Date(x.consultado_api_em).toLocaleString("pt-BR")}</div>`:""}
    </td>
    <td>
    ${rastreioPodeAtualizarV440(x)?`<button class="btn azul" onclick="atualizarRastreioIntegrado('${x.id}',this)">Atualizar rastreio</button>`:""}
    
    ${sentido==="entrada"?`<button class="btn azul" onclick="abrirLinhaTempoRastreio('${x.id}')">Linha do tempo</button>`:""}
    <button class="btn azul" onclick="abrirFormularioRastreamento('${sentido}','${x.id}')">Editar</button>
    ${!["entregue","recebido"].includes(x.status)?`<button class="btn verde" onclick="finalizarRastreamentoLogistica('${x.id}','${sentido}')">${sentido==="entrada"?"Marcar recebido":"Marcar entregue"}</button>`:""}
    <button class="btn vermelho" onclick="excluirRastreamentoLogistica('${x.id}','${sentido}')">Excluir</button></td></tr>`;
  }).join(""):'<tr><td colspan="8">Nenhum registro encontrado.</td></tr>';
  filtrarRastreamentosLogistica(sentido);
}


let rastreamentosEntregues=[];

async function salvarIdentificadoresERastrearColeta(){
  const agendamentoId=cv("coletaAgendamentoId");
  if(!agendamentoId)return alert("Abra primeiro uma coleta salva no Painel de Coletas.");
  const coleta=(coletaAgendamentos||[]).find(x=>String(x.id)===String(agendamentoId));
  if(!coleta)return alert("Coleta não encontrada.");

  const numeroNf=cv("coletaNumeroNfRastreio").trim()||null;
  const chaveNfe=cv("coletaChaveNfeRastreio").replace(/\D/g,"")||null;
  const numeroCte=cv("coletaNumeroCteRastreio").trim()||null;
  const protocolo=cv("coletaProtocoloRastreio").trim()||coleta.protocolo_cotacao||null;
  const statusEl=ce("coletaIdentificadoresStatus");

  if(!numeroNf&&!chaveNfe&&!numeroCte&&!protocolo){
    return alert("Informe pelo menos NF, chave NF-e, CT-e ou protocolo.");
  }

  try{
    if(statusEl)statusEl.textContent="Salvando identificadores...";
    const dadosAtualizados={
      ...(coleta.dados||{}),
      numero_nf:numeroNf,numero_nfe:numeroNf,chave_nfe:chaveNfe,
      numero_cte:numeroCte,protocolo_rastreio:protocolo
    };
    const up=await banco.from("coleta_agendamentos").update({
      numero_nf:numeroNf,chave_nfe:chaveNfe,numero_cte:numeroCte,
      protocolo_rastreio:protocolo,dados:dadosAtualizados,
      atualizado_em:new Date().toISOString()
    }).eq("id",agendamentoId).select().single();
    if(up.error)throw up.error;

    await criarOuVincularRastreioDaColeta(agendamentoId,{
      ...coleta,...up.data,
      numero_nf:numeroNf,numero_nfe:numeroNf,chave_nfe:chaveNfe,
      numero_cte:numeroCte,protocolo_rastreio:protocolo,
      protocolo_cotacao:protocolo||coleta.protocolo_cotacao
    },"painel_coletas");

    const existente=await localizarRastreamentoExistente({
      sentido:"saida",transportadoraId:coleta.transportadora_id,
      numeroNfe:numeroNf,chaveNfe,numeroCte,protocolo,
      coletaAgendamentoId:agendamentoId
    });

    if(existente?.id && /rodonaves/i.test(coleta.frete_transportadoras?.nome||"")){
      try{
        const {dados}=await consultarRastreioRodonavesRegistro(existente.id,{silencioso:true});
        if(statusEl)statusEl.textContent=`Rastreio localizado e atualizado: ${dados.statusBruto||statusLabelRastreamento(dados.status)||"OK"}`;
      }catch(e){if(statusEl)statusEl.textContent="Identificadores salvos. O rastreio ainda não retornou dados.";}
    }else if(existente?.id && /(^|\s)alfa(\s|$)|alfa transportes/i.test(coleta.frete_transportadoras?.nome||"")){
      try{
        const {dados}=await consultarRastreioAlfaRegistro(existente.id,{silencioso:true});
        if(statusEl)statusEl.textContent=`Rastreio Alfa localizado: ${dados.statusBruto||statusLabelRastreamento(dados.status)||"OK"}`;
      }catch(e){if(statusEl)statusEl.textContent="NF salva. A Alfa ainda não retornou rastreamento para esta nota.";}
    }else if(statusEl){
      statusEl.textContent="Identificadores salvos e vinculados.";
    }

    await carregarPainelRodonaves();
    await carregarRastreamentosLogistica("saida");
    await carregarRastreamentosEntregues();
  }catch(e){
    if(statusEl)statusEl.textContent="Falha ao salvar/rastrear.";
    alert("Não foi possível salvar e rastrear: "+e.message);
  }
}

function preferirRastroCorreiosV624(lista){
  const mapa=new Map();
  for(const r of lista){
    const codigo=String(r.protocolo_rastreio||'').trim().toUpperCase();
    if(!rastreioEhCorreios(r)||!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo))continue;
    const atual=mapa.get(codigo);
    if(!atual||r.metodo_consulta==='Correios API Rastro'&&atual.metodo_consulta!=='Correios API Rastro')mapa.set(codigo,r);
  }
  return lista.filter(r=>{
    const preferido=mapa.get(String(r.protocolo_rastreio||'').trim().toUpperCase());
    return !preferido||preferido===r||!rastreioEhCorreios(r);
  });
}
async function carregarRastreamentosEntregues(){
  await carregarTransportadorasRastreamentoIntegrado();
  const r=await banco.from("logistica_rastreamentos")
    .select("*,frete_transportadoras(nome)")
    .eq("sentido","saida")
    .in("status",["entregue","recebido"])
    .order("ultima_ocorrencia_em",{ascending:false,nullsFirst:false})
    .order("created_at",{ascending:false});
  rastreamentosEntregues=r.error?[]:(r.data||[]).filter(x=>!correiosCanceladoV466(x));
  if(usuarioEhVendedoraRastreio?.()){
    if(!coletaEscopoVendedora.carregado)await carregarEscopoVendedoraColetas();
    const agIds=new Set((coletaAgendamentos||[]).map(a=>String(a.id)));
    rastreamentosEntregues=rastreamentosEntregues.filter(x=>(x.coleta_agendamento_id&&agIds.has(String(x.coleta_agendamento_id)))||registroPermitidoVendedora(null,x.parceiro_nome));
  }
  rastreamentosEntregues=preferirRastroCorreiosV624(rastreamentosEntregues);
  await carregarClientesRastreioV415();
  if(typeof carregarVendedorasEmail==='function'&&(typeof emailVendedoras==='undefined'||!emailVendedoras.length))await carregarVendedorasEmail();
  await rastRecuperarVendedorasV589(rastreamentosEntregues).catch(e=>console.warn("V589 vínculo visual:",e.message));
  renderRastreamentosEntregues();
}

function renderRastreamentosEntregues(){
  const tbody=ce("rastreamentoTabelaEntregues");
  if(!tbody)return;
  const busca=String(cv("rastBusca_entregues")||"").toLowerCase().trim();
  const lista=(rastreamentosEntregues||[]).filter(x=>!busca||[
    x.parceiro_nome,x.frete_transportadoras?.nome,x.numero_nfe,x.chave_nfe,
    x.numero_cte,x.protocolo_rastreio,x.status,x.ultima_ocorrencia
  ].some(v=>String(v||"").toLowerCase().includes(busca)));

  const hoje=new Date().toISOString().slice(0,10);
  if(ce("rastResumoEntregues"))ce("rastResumoEntregues").textContent=lista.length;
  if(ce("rastResumoEntreguesTotal"))ce("rastResumoEntreguesTotal").textContent=(rastreamentosEntregues||[]).length;
  if(ce("rastResumoEntreguesHoje"))ce("rastResumoEntreguesHoje").textContent=(rastreamentosEntregues||[]).filter(x=>String(x.ultima_ocorrencia_em||x.atualizado_em||"").slice(0,10)===hoje).length;

  tbody.innerHTML=lista.length?lista.map(x=>`
    <tr class="linha-rastreamento-logistica" style="cursor:pointer" title="Clique para ver a linha do tempo completa" onclick="if(event.target.closest('button'))return;abrirLinhaTempoRastreio('${x.id}')">
      <td>${x.data_postagem?new Date(x.data_postagem+"T12:00:00").toLocaleDateString("pt-BR"):"—"}</td>
      <td>${escaparHtmlEmail(x.parceiro_nome||"—")}<div class="rastreio-metodo">👩‍💼 ${escaparHtmlEmail(nomeVendedoraRastreioV415(x))}</div></td>
      <td>${escaparHtmlEmail(x.frete_transportadoras?.nome||"—")}</td>
      <td>${escaparHtmlEmail(x.numero_nfe||"—")}</td>
      <td>${escaparHtmlEmail((/correios|coreios/i.test(x.frete_transportadoras?.nome||"")&&x.protocolo_rastreio)?x.protocolo_rastreio:(x.numero_cte||x.protocolo_rastreio||"—"))}</td>
      <td>${x.ultima_ocorrencia_em?new Date(x.ultima_ocorrencia_em).toLocaleString("pt-BR"):"—"}</td>
      <td><span class="status-rastreamento entregue">ENTREGUE</span>${x.ultima_ocorrencia?`<div class="rast-detalhe">${escaparHtmlEmail(x.ultima_ocorrencia)}</div>`:""}${x.metodo_consulta?`<div class="rastreio-metodo">Fonte: ${escaparHtmlEmail(x.metodo_consulta)}</div>`:""}</td>
      <td>
        ${rastreioPodeAtualizarV440(x)?`<button class="btn azul" onclick="atualizarRastreioIntegrado('${x.id}',this)">Atualizar rastreio</button>`:""}
        <button class="btn vermelho" onclick="excluirRastreamentoLogistica('${x.id}','saida')">Excluir</button>
      </td>
    </tr>`).join(""):'<tr><td colspan="8">Nenhuma mercadoria entregue encontrada.</td></tr>';
}

async function atualizarRastreioEntregue(id,botao=null){
  const original=botao?.textContent||"Atualizar rastreio";
  if(botao){botao.disabled=true;botao.textContent="Atualizando..."}
  try{
    await consultarRastreioRodonavesRegistro(id,{silencioso:true});
    await carregarRastreamentosEntregues();
  }catch(e){
    alert("Não foi possível atualizar: "+e.message);
  }finally{
    if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=original}
  }
}

async function atualizarTodosRastreiosEntregues(){
  const botao=ce("btnAtualizarTodosEntregues");
  const status=ce("statusAtualizarTodosEntregues");
  if(botao){botao.disabled=true;botao.textContent="Atualizando..."}
  rastProgressoV519('entregues',0,'Iniciando conferência das entregas');
  try{
    rastProgressoV519('entregues',1,'Aplicando ocorrências SSW recebidas');
    await sincronizarRastreiosSSWLocais();
    await carregarRastreamentosEntregues();
    const chave=await chaveAdminColeta();
    if(!chave)throw new Error("Informe a chave administrativa.");
    let ok=0,erro=0;
    rastProgressoV519('entregues',2,'Consultando registros de entrega na API');
    for(let i=0;i<rastreamentosEntregues.length;i++){
      const x=rastreamentosEntregues[i];
      const nome=x.frete_transportadoras?.nome||"";
      if(!(/rodonaves/i.test(nome)||/(^|\s)alfa(\s|$)|alfa transportes/i.test(nome)||/correios|coreios/i.test(nome)))continue;
      if(status)status.textContent=`Atualizando ${i+1}/${rastreamentosEntregues.length}...`;
      const painel=ce('rastProgressoEntreguesV519');
      const barra=painel?.querySelector('progress');
      if(barra){barra.max=Math.max(rastreamentosEntregues.length,1);barra.value=i+1;}
      const legenda=painel?.querySelector('[data-rast-progresso-label]');
      if(legenda)legenda.textContent=`Consultando ${i+1}/${rastreamentosEntregues.length} registros (por transportadora)`;
      try{
        if(/rodonaves/i.test(nome))await consultarRastreioRodonavesRegistro(x.id,{silencioso:true,chave});
        else if(/correios|coreios/i.test(nome))await consultarRastreioCorreiosRegistro(x.id,{chave});
        else await consultarRastreioAlfaRegistro(x.id,{silencioso:true,chave});
        ok++;
      }catch(e){erro++}
      if(i<rastreamentosEntregues.length-1)await new Promise(r=>setTimeout(r,200));
    }
    await carregarRastreamentosEntregues();
    if(status)status.textContent=`Concluído: ${ok} atualizado(s), ${erro} erro(s).`;
    rastProgressoV519('entregues',5,`${ok} atualizado(s), ${erro} erro(s)`,'concluido');
  }catch(e){
    if(status)status.textContent="Falha na atualização.";
    rastProgressoV519('entregues',0,String(e.message||e),'erro');
    alert(e.message);
  }finally{
    if(botao){botao.disabled=false;botao.textContent="🔄 Atualizar entregues"}
  }
}

async function obterRastreamentoPorId(id){
  const r=await banco.from("logistica_rastreamentos")
    .select("*,frete_transportadoras(nome)")
    .eq("id",id)
    .maybeSingle();
  if(r.error)throw r.error;
  return r.data||null;
}

async function consultarRastreioRodonavesRegistro(id,{silencioso=false,chave=null}={}){
  const rastro=await obterRastreamentoPorId(id);
  if(!rastro)throw new Error("Rastreio não encontrado no banco de dados.");

  if(!/rodonaves/i.test(rastro.frete_transportadoras?.nome||"")){
    throw new Error("Este registro não pertence à Rodonaves.");
  }
  if(!(rastro.protocolo_rastreio||rastro.numero_cte||rastro.numero_nfe||rastro.chave_nfe)){
    throw new Error("O rastreio não possui protocolo, NF, CT-e ou chave NF-e para consulta.");
  }

  const chaveUsar=chave||await chaveAdminColeta();
  if(!chaveUsar)throw new Error("Informe a chave administrativa.");

  const params=new URLSearchParams({
    action:"consultar-rastreio-rodonaves",
    registro_id:String(id)
  });
  if(rastro.protocolo_rastreio)params.set("protocolo",rastro.protocolo_rastreio);
  if(rastro.numero_cte)params.set("cte",rastro.numero_cte);
  if(rastro.numero_nfe)params.set("nfe",rastro.numero_nfe);
  if(rastro.chave_nfe)params.set("chave_nfe",rastro.chave_nfe);

  const resposta=await fetch(`/api/integracoes?${params.toString()}`,{
    headers:{"x-integrations-admin-key":chaveUsar}
  });
  const dados=await resposta.json().catch(()=>({}));
  if(!resposta.ok)throw new Error(dados.erro||`HTTP ${resposta.status}`);

  return {rastro,dados};
}

async function consultarRastreioAlfaRegistro(id,{silencioso=false,chave=null}={}){
  const rastro=await obterRastreamentoPorId(id);
  if(!rastro)throw new Error("Rastreio não encontrado no banco de dados.");
  if(!/(^|\s)alfa(\s|$)|alfa transportes/i.test(rastro.frete_transportadoras?.nome||""))throw new Error("Este registro não pertence à Alfa Transportes.");
  let numeroNfe=String(rastro.numero_nfe||"").trim();
  // V101: alguns registros antigos exibem a NF pela coleta vinculada, mas a coluna
  // numero_nfe do rastreio ficou vazia. Recupera a NF antes de acusar erro.
  if(!numeroNfe && rastro.coleta_agendamento_id){
    const cr=await banco.from("coleta_agendamentos").select("numero_nf,dados").eq("id",rastro.coleta_agendamento_id).maybeSingle();
    numeroNfe=String(cr.data?.numero_nf||cr.data?.dados?.numero_nf||cr.data?.dados?.numero_nfe||"").trim();
    if(numeroNfe)await banco.from("logistica_rastreamentos").update({numero_nfe:numeroNfe,sincronizacao_erro:null,atualizado_em:new Date().toISOString()}).eq("id",id);
  }
  if(!numeroNfe)throw new Error("A Alfa exige o número da NF para consultar o rastreamento.");
  const chaveUsar=chave||await chaveAdminColeta(); if(!chaveUsar)throw new Error("Informe a chave administrativa.");
  const params=new URLSearchParams({action:"consultar-rastreio-alfa",registro_id:String(id),nfe:numeroNfe,cnpj:"05451985000195"});
  const resposta=await fetch(`/api/integracoes?${params.toString()}`,{headers:{"x-integrations-admin-key":chaveUsar}});
  const dados=await resposta.json().catch(()=>({})); if(!resposta.ok)throw new Error(dados.erro||`HTTP ${resposta.status}`);
  return {rastro,dados};
}
async function consultarRastreioCorreiosRegistro(id,{chave=null}={}){
  const rastro=await obterRastreamentoPorId(id);
  if(!rastro)throw new Error("Rastreio não encontrado no banco de dados.");
  if(!/correios|coreios/i.test(rastro.frete_transportadoras?.nome||""))throw new Error("Este registro não pertence aos Correios.");
  const codigo=String(rastro.protocolo_rastreio||rastro.numero_cte||"").trim().toUpperCase();
  const chaveUsar=chave||await chaveAdminColeta();if(!chaveUsar)throw new Error("Informe a chave administrativa.");
  // V46: não bloqueia mais quando o código ainda não está no registro. O backend
  // tenta localizá-lo automaticamente nas pré-postagens do contrato dos Correios.
  const params=new URLSearchParams({action:"consultar-rastreio-correios",registro_id:String(id)});
  if(/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo))params.set("codigo",codigo);
  const resposta=await fetch(`/api/integracoes?${params}`,{headers:{"x-integrations-admin-key":chaveUsar}});
  const dados=await resposta.json().catch(()=>({}));
  if(!resposta.ok){
    const e=new Error(dados.erro||`HTTP ${resposta.status}`);
    e.codigo=dados.codigo||null;e.detalhes=dados;throw e;
  }
  return {rastro,dados};
}

function normalizarStatusOcorrenciaSSWCliente(desc,codigo){
  const t=String(desc||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const d=String(codigo||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const all=(t+" "+d);
  // Evita interpretar "previsão de entrega" ou "saiu para entrega" como entregue.
  if(/nao entregue|entrega nao realizada|entrega nao finalizada|tentativa de entrega|insucesso|recusa|devolu/.test(all))return "ocorrencia";
  if(/saiu.*entrega|saida (?:para |p )?entrega|em rota|rota de entrega/.test(all))return "saiu_entrega";
  if(/\bentregue\b|\bentregues\b|entrega realizada|entrega finalizada|entrega efetuada|entrega concluida|mercadoria entregue|baixa realizada|recebido pelo destinatario/.test(all)&&!/previsao.*entrega/.test(all))return "entregue";
  // SAÍDA DE UNIDADE é transferência, não permanência em filial.
  if(/saida de unidade|saida da unidade|transferencia|em transito|em viagem|carregada no veiculo|coleta realizada/.test(all))return "em_transito";
  if(/chegada.*unidade|entrada.*unidade|na filial|centro de distribuicao/.test(all))return "na_filial";
  if(/cancelado/.test(all))return "cancelado";
  if(/ocorrencia|avaria|extravio/.test(all))return "ocorrencia";
  return "aguardando_coleta";
}
async function consultarRastreioSSWDiretoRegistro(id,{chave=null}={}){
  const rastro=await obterRastreamentoPorId(id);
  if(!rastro)throw new Error("Rastreio não encontrado no banco de dados.");
  const nome=rastro.frete_transportadoras?.nome||"";
  if(!transportadoraEhSSW(nome) && String(rastro.chave_nfe||'').replace(/\D/g,'').length!==44)throw new Error("Para tentar SSW sem integração, informe a chave NF-e de 44 dígitos.");
  if(!rastro.numero_nfe&&!rastro.chave_nfe)throw new Error("Informe NF ou chave NF-e para consultar o SSW.");
  const chaveUsar=chave||await chaveAdminColeta();if(!chaveUsar)throw new Error("Informe a chave administrativa.");
  const params=new URLSearchParams({action:"consultar-rastreio-ssw",registro_id:String(id)});
  const resposta=await fetch(`/api/integracoes?${params}`,{headers:{"x-integrations-admin-key":chaveUsar}});
  const dados=await resposta.json().catch(()=>({}));
  if(!resposta.ok){
    const d=dados.diagnostico||{};
    const detalhe=[dados.erro||`HTTP ${resposta.status}`,`Código: ${dados.codigo||'HTTP_'+resposta.status}`,`Etapa: ${d.etapa||'consulta'}`,d.numeroNfe?`NF-e: ${d.numeroNfe}`:'',d.chaveNfeFinal?`Chave NF-e (8 finais): ${d.chaveNfeFinal}`:'',d.httpExterno?`HTTP externo: ${d.httpExterno}`:'',d.orientacao||''].filter(Boolean).join('\n');
    const erro=new Error(detalhe);erro.codigo=dados.codigo||null;erro.detalhes=dados;throw erro;
  }
  return {rastro,dados};
}

async function consultarRastreioSSWRegistro(id){
  const rastro=await obterRastreamentoPorId(id);
  if(!rastro)throw new Error("Rastreio não encontrado no banco de dados.");
  const nome=rastro.frete_transportadoras?.nome||"";
  if(!transportadoraEhSSW(nome) && String(rastro.chave_nfe||'').replace(/\D/g,'').length!==44)throw new Error("Para tentar SSW sem integração, informe a chave NF-e de 44 dígitos.");

  let q=banco.from("ssw_ocorrencias_recebidas")
    .select("*")
    .order("created_at",{ascending:false})
    .limit(25);
  if(rastro.chave_nfe)q=q.eq("chave_nfe",String(rastro.chave_nfe).replace(/\D/g,""));
  else return {rastro,ocorrencia:null}; // Sem chave exata, não atribuir webhook de outra NF.
  const resp=await q;
  if(resp.error)throw resp.error;
  const chaveRegistro=String(rastro.chave_nfe||"").replace(/\D/g,"");
  const alvo=nomeNormalizadoTransportadora(nome);
  const ocorrenciasValidas=(resp.data||[]).filter(o=>{
    const chaveOcorrencia=String(o.chave_nfe||"").replace(/\D/g,"");
    if(chaveRegistro.length===44 && chaveOcorrencia!==chaveRegistro)return false;
    const on=nomeNormalizadoTransportadora(o.transportadora_nome);
    if(!on)return chaveRegistro.length===44 && chaveOcorrencia===chaveRegistro;
    if(!alvo)return false;
    return alvo===on;
  });
  const timestampOcorrencia=o=>{
    const t=Date.parse(o.data_hora_evento||o.processado_em||o.created_at||"");
    return Number.isFinite(t)?t:0;
  };
  const ocorrencia=ocorrenciasValidas.sort((a,b)=>timestampOcorrencia(b)-timestampOcorrencia(a))[0]||null;
  const ultimaAnterior=Date.parse(rastro.ultima_ocorrencia_em||"");
  const dataNova=ocorrencia?timestampOcorrencia(ocorrencia):0;
  const statusFinalizado=(['recebido','cancelado'].includes(String(rastro.status||'').toLowerCase())||
    String(rastro.status||'').toLowerCase()==='entregue');
  const ocorrenciaNova=!!ocorrencia && !statusFinalizado && dataNova>0 &&
    (!Number.isFinite(ultimaAnterior) || dataNova>ultimaAnterior);

  if(ocorrenciaNova){
    const status=normalizarStatusOcorrenciaSSWCliente(ocorrencia.descricao,ocorrencia.codigo_ocorrencia);
    const quando=ocorrencia.data_hora_evento && !Number.isNaN(new Date(ocorrencia.data_hora_evento).getTime())
      ? new Date(ocorrencia.data_hora_evento).toISOString()
      : (ocorrencia.processado_em||ocorrencia.created_at||new Date().toISOString());
    const patch={
      status,
      status_api:ocorrencia.descricao||"Ocorrência SSW",
      ultima_ocorrencia:[ocorrencia.descricao,ocorrencia.complemento].filter(Boolean).join(" — "),
      ultima_ocorrencia_em:quando,
      metodo_consulta:"SSW / ocorrência recebida",
      consultado_api_em:new Date().toISOString(),
      atualizado_em:new Date().toISOString(),
      atualizado_por:"sincronizacao_v43_ssw"
    };
    if(status==="entregue")patch.finalizado_em=quando;
    const up=await banco.from("logistica_rastreamentos").update(patch).eq("id",id);
    if(up.error)throw up.error;
  }
  return {rastro,ocorrencia:ocorrenciaNova?ocorrencia:null};
}

async function sincronizarRastreiosSSWLocais(){
  try{
    await carregarTransportadorasRastreamentoIntegrado();
    const r=await banco.from("logistica_rastreamentos")
      .select("id,status,numero_nfe,chave_nfe,frete_transportadoras(nome)")
      .eq("sentido","saida")
      .not("status","eq","cancelado")
      .order("created_at",{ascending:false})
      .limit(300);
    if(r.error)throw r.error;
    let atualizados=0;
    for(const item of (r.data||[])){
      const nome=item.frete_transportadoras?.nome||"";
      if(!(transportadoraEhSSW(nome)||/accert|\btg\b/i.test(nome)))continue;
      if(!item.numero_nfe&&!item.chave_nfe)continue;
      try{
        const {ocorrencia}=await consultarRastreioSSWRegistro(item.id);
        if(ocorrencia)atualizados++;
      }catch(e){console.warn("V43 SSW",nome,item.numero_nfe,e.message)}
    }
    return atualizados;
  }catch(e){console.warn("Sincronização SSW local falhou:",e.message);return 0}
}

// V440: rastreios importados pelo Tracking DANFE usam a consulta pública por chave,
// independentemente de a transportadora ter integração privada SSW configurada.
// Entrega ao parceiro de redespacho não é entrega ao destinatário final.
function eventoRedespachoV523(e){
 const t=normalizarTransportadoraV436([e?.titulo,e?.ocorrencia,e?.descricao,e?.complemento,e?.recebedor].filter(Boolean).join(' '));
 if(/NAO ENTREGUE|TENTATIVA DE ENTREGA|PREVISAO DE ENTREGA/.test(t))return false;
 return /PARENTESCO\s*TRANSP\b|RECEBIDO (?:POR|PELA|PELO) (?:A |O )?TRANSPORTADOR[AO]|ENTREGUE (?:A|AO|PARA) (?:A |O )?TRANSPORTADOR[AO]|ENTREGUE.*REDESPACHO|RECEBIDO.*REDESPACHO/.test(t);
}
function entregaFinalRedespachoV523(e){
 const t=normalizarTransportadoraV436([e?.titulo,e?.ocorrencia,e?.descricao,e?.recebedor].filter(Boolean).join(' '));
 return !eventoRedespachoV523(e)&&!/NAO ENTREGUE|TENTATIVA|PREVISAO|SAIU.*ENTREGA/.test(t)&&
 /ENTREGUE|ENTREGA (?:REALIZADA|EFETUADA|FINALIZADA)|RECEBIDO/.test(t)&&/SOFISTICATTO/.test(t)&&
 /RECEBIDO (?:POR|PELA|PELO)|ENTREGUE (?:A|AO|PARA)|RECEBEDOR/.test(t);
}
function estadoRedespachoV523(r,eventos=[]){
 if(r?.sentido!=='entrada')return null;
 if(r.status==='cancelado'||(r.status==='recebido'&&r.finalizado_em&&!eventoRedespachoV523({descricao:r.ultima_ocorrencia})))return null;
 const e=[...(Array.isArray(r.consulta_api?.tracking)?r.consulta_api.tracking:[]),...eventos];
 if(r.ultima_ocorrencia)e.push({descricao:r.ultima_ocorrencia,data:r.ultima_ocorrencia_em});
 const tempo=x=>dataEventoTimeline(x.data||x.data_hora)?.getTime()||0;
 const transfer=e.filter(eventoRedespachoV523).sort((a,b)=>tempo(b)-tempo(a))[0];
 if(!transfer)return null;
 const final=e.some(x=>entregaFinalRedespachoV523(x)&&tempo(x)>0&&tempo(x)>=tempo(transfer));
 if(final)return null;
 return {transfer,tempo:tempo(transfer),parceiro:r.frete_transportadoras?.nome||'Transportadora de redespacho'};
}
async function consultarEtapaRedespachoV523(id,box,btn){
 btn.disabled=true;box.textContent='Consultando integração específica e documentos CT-e...';
 try{
  const r=await obterRastreamentoPorId(id);
  if(!r||!estadoRedespachoV523(r))throw Error('Redespacho pendente não identificado.');
  const chave=String(r.chave_nfe||'').replace(/\D/g,'');
  if(chave.length!==44)throw Error('Informe a chave NF-e de 44 dígitos no cadastro.');
  const admin=await chaveAdminColeta();if(!admin)throw Error('Autorização administrativa necessária.');
  const headers={'Content-Type':'application/json','x-integrations-admin-key':admin};
  const get=async(url,options)=>{const q=await fetch(url,options),d=await q.json().catch(()=>({}));if(!q.ok||!d.ok)throw Error(d.erro||'Consulta indisponível');return d;};
  const resultados=await Promise.allSettled([
   get('/api/integracoes?'+new URLSearchParams({action:'consultar-rastreio-ssw',registro_id:String(id),redespacho:'1'}),{headers}),
   get('/api/integracoes?action=descobrir-entradas-gmail',{method:'POST',headers,body:JSON.stringify({dias:30,chaveNfe:chave})})
  ]);
  box.replaceChildren();
  const p=t=>{const n=document.createElement('p');n.textContent=t;box.append(n);};
  const [ssw,gmail]=resultados;
  if(ssw.status==='fulfilled'){
   const d=ssw.value;p('SSW da transportadora cadastrada: '+(d.motivo||'Consulta concluída'));
   if(d.previsaoEntrega)p('Previsão do redespacho: '+formatarDataTimelineBR(d.previsaoEntrega));
   const eventos=Array.isArray(d.eventos)?d.eventos:[];
   if(eventos.length){
    const ol=document.createElement('ol');
    for(const ev of eventos){const li=document.createElement('li');li.textContent=[formatarDataTimelineBR(ev.data),ev.titulo,ev.descricao,ev.local].filter(Boolean).join(' — ');ol.append(li)}
    box.append(ol);
   }
  }else p('SSW específico: '+ssw.reason.message);
  if(gmail.status==='fulfilled'){
   const docs=(gmail.value.resultados||[]).filter(x=>x.destinatarioConfirmado&&(x.chavesNfe||[]).includes(chave));
   const nome=r.frete_transportadoras?.nome||'';
   const n=v=>normalizarTransportadoraV436(v).replace(/\b(?:LOGISTICA|TRANSPORTES|LTDA|EIRELI|EIRE)\b/g,'').replace(/\s/g,'');
   const parceiros=docs.filter(x=>n(x.transportadora)&&n(x.transportadora)===n(nome));
   p('CT-e da transportadora de redespacho: '+(parceiros.length?parceiros.map(x=>[x.numeroCte,x.chaveCte,x.transportadora].filter(Boolean).join(' / ')).join('; '):'não localizado nos anexos examinados.'));
   if(docs.length>parceiros.length)p('Outros CT-es vinculados à NF-e: '+docs.filter(x=>!parceiros.includes(x)).map(x=>[x.numeroCte,x.transportadora].join(' / ')).join('; '));
  }else p('Gmail: '+gmail.reason.message);
  p('O CT-e identifica o trecho, mas não comprova a movimentação. Sem confirmação da transportadora parceira, a entrega final e sua previsão continuam pendentes.');
 }catch(e){box.textContent=e.message;}
 finally{btn.disabled=false;}
}

function rastreioDanfeV440(r){
 return /^\d{44}$/.test(String(r?.chave_nfe||'').replace(/\D/g,'')) &&
   (r?.sentido==='entrada'||/^SSW Tracking DANFE/i.test(String(r?.metodo_consulta||'')));
}
function rastreioPodeAtualizarV440(r){
 // Exibir a ação mesmo sem integração/identificador: o usuário poderá
 // completar a NF-e/chave ou receber um diagnóstico específico.
 return !!r?.id;
}
async function atualizarRastreioDanfeV440(rastro,botao,{silencioso=false,recarregar=true,chaveAdmin=null}={}){
 const original=botao?.textContent||'Atualizar rastreio';
 if(botao){botao.disabled=true;botao.textContent='Consultando SSW por NF-e...';}
 try{
  const chave=String(rastro.chave_nfe||'').replace(/\D/g,'');
  if(chave.length!==44)throw new Error('A chave NF-e de 44 dígitos é obrigatória.');
  const admin=chaveAdmin||await chaveAdminColeta();if(!admin)throw new Error('Informe a chave administrativa.');
  const resp=await fetch('/api/integracoes?action=descobrir-xml-ssw',{
   method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':admin},
   body:JSON.stringify({notas:[{chave}]})
  });
  const json=await resp.json().catch(()=>({}));
  if(!resp.ok)throw new Error(json.erro||`HTTP ${resp.status}`);
  const resultado=(json.resultados||[]).find(x=>x.chave===chave);
  if(!resultado?.localizado||!resultado.ocorrencias?.length){
   if(!silencioso)alert(`SSW não retornou novas ocorrências confirmadas para a NF ${rastro.numero_nfe||'—'}.\n\n${resultado?.motivo||'Nenhuma ocorrência encontrada.'}\n\nO histórico anterior foi preservado.`);
   return false;
  }
  if(resultado.transportadora&&!rastCarrierEquivV542(rastro.frete_transportadoras?.nome,resultado.transportadora)){
   if(!silencioso)await rastAuditarIndividualV542(rastro,[{id:rastro.id,ok:false,sugestaoTransportadora:{nome:resultado.transportadora,fonte:'SSW — identificação explícita pela chave NF-e'}}]);return false;
  }
  if(resultado.transportadoraAmbigua)return false;
  const eventos=resultado.ocorrencias.map(e=>({ocorrencia:e.titulo,descricao:e.descricao,data_hora:e.data,cidade:e.local}));
  const antigo=Array.isArray(rastro.consulta_api?.tracking)?rastro.consulta_api.tracking:[];
  const identidade=e=>[e.ocorrencia,e.descricao,e.data_hora,e.cidade].map(x=>String(x||'').trim()).join('|');
  const mapa=new Map(antigo.map(e=>[identidade(e),e]));
  for(const e of eventos)mapa.set(identidade(e),e);
  const conjunto=[...mapa.values()];
  // Ordena pela data oficial, preservando a sequência de entrada somente para datas ausentes.
  const ordenados=conjunto.map((e,idx)=>({e,idx,data:dataEventoTimeline(e.data_hora)?.getTime()}))
    .sort((a,b)=>Number.isFinite(a.data)&&Number.isFinite(b.data)?a.data-b.data:
      Number.isFinite(a.data)?-1:Number.isFinite(b.data)?1:a.idx-b.idx);
  const ultimo=[...ordenados].reverse().find(x=>Number.isFinite(x.data))?.e||null;
  const descricao=ultimo?[ultimo.ocorrencia,ultimo.descricao].filter(Boolean).join(' — '):'';
  const update={consulta_api:{...(rastro.consulta_api||{}),tracking:ordenados.map(x=>x.e),
    origem:'SSW Tracking DANFE',transportadora_ssw:resultado.transportadora||null,
    transportadora_confirmada_ssw:!!resultado.transportadora,
    transportadora_documental:rastro.frete_transportadoras?.nome||null},
    metodo_consulta:'SSW Tracking DANFE',consultado_api_em:new Date().toISOString(),
    atualizado_em:new Date().toISOString()};
  // Não rebaixa um status entregue nem substitui eventos por uma resposta vazia.
  if(!['entregue','recebido','cancelado'].includes(String(rastro.status||'').toLowerCase())&&ultimo){
   const ant=dataEventoTimeline(rastro.ultima_ocorrencia_em)?.getTime();
   const nov=dataEventoTimeline(ultimo.data_hora)?.getTime();
   if(Number.isFinite(nov)&&(!Number.isFinite(ant)||nov>=ant)){
     update.ultima_ocorrencia=descricao||rastro.ultima_ocorrencia;
     update.ultima_ocorrencia_em=new Date(nov).toISOString();
     update.status_api=descricao||rastro.status_api;
     const t=normalizarTransportadoraV436(descricao);
     if(rastro.sentido==='saida'){
       const st=normalizarStatusOcorrenciaSSWCliente(ultimo.ocorrencia,ultimo.descricao);
       if(st!=='aguardando_coleta')update.status=st;
       if(st==='entregue')update.finalizado_em=update.ultima_ocorrencia_em;
     }else if(rastro.sentido==='entrada'&&eventoRedespachoV523(ultimo)){
       update.status='em_transito';
     }else if(rastro.sentido==='entrada'&&estadoRedespachoV523({...rastro,consulta_api:update.consulta_api,ultima_ocorrencia:descricao,ultima_ocorrencia_em:new Date(nov).toISOString()})&&!entregaFinalRedespachoV523(ultimo)){
       update.status=normalizarStatusOcorrenciaSSWCliente(ultimo.ocorrencia,ultimo.descricao);
       if(['entregue','aguardando_coleta'].includes(update.status))update.status='em_transito';
     }else if(/ENTREGA FINALIZADA|ENTREGA EFETUADA|ENTREGA REALIZADA|ENTREGUE AO DESTINATARIO|RECEBIDO PELO DESTINATARIO/.test(t)||rastro.sentido==='entrada'&&entregaFinalRedespachoV523(ultimo)){
       update.status=rastro.sentido==='entrada'?'recebido':'entregue';
       update.finalizado_em=new Date(nov).toISOString();
     }else if(/SAIU.*ENTREGA|ROTA DE ENTREGA/.test(t))update.status='saiu_entrega';
     else if(/OCORRENCIA|DEVOLUCAO|EXTRAVIO/.test(t))update.status='ocorrencia';
     else if(/EM TRANSITO|EM TRANSFERENCIA|MERCADORIA COLETADA|COLETA REALIZADA|MERCADORIA ENCAMINHADA/.test(t))update.status='em_transito';
     else if(/RECEBIDO NA FILIAL|CHEGADA A FILIAL|MERCADORIA NA FILIAL/.test(t))update.status='na_filial';
   }
  }
  const gravar=await banco.from('logistica_rastreamentos').update(update).eq('id',rastro.id).eq('status',rastro.status).select('id').maybeSingle();
  if(gravar.error||!gravar.data)throw new Error(gravar.error?.message||'Não foi possível confirmar a gravação.');
  if(recarregar){await carregarRastreamentosLogistica(rastro.sentido||'saida');
  if(typeof carregarRastreamentosEntregues==='function')await carregarRastreamentosEntregues();}
  if(!silencioso)alert(`Consulta SSW por chave NF-e concluída.\n\nNF: ${rastro.numero_nfe||'—'}\nOcorrências retornadas: ${eventos.length}\nEventos no histórico: ${conjunto.length}\nTransportadora SSW: ${resultado.transportadora||'não identificada'}\nTransportadora no cadastro: ${rastro.frete_transportadoras?.nome||'não informada'}\n\nA transportadora cadastrada não foi alterada. Veja a Linha do tempo para os detalhes.`);
  return true;
 }catch(e){if(!silencioso)alert('Não foi possível atualizar pelo SSW Tracking DANFE: '+e.message);return false;}
 finally{if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=original;}}
}

async function atualizarRastreioIntegrado(id,botao=null){
  const rastro=await obterRastreamentoPorId(id); if(!rastro)return alert("Rastreio não encontrado.");
  const nome=rastro.frete_transportadoras?.nome||"";
  const nomeTipoV464=nomeNormalizadoTransportadora(nome);
  if(await rastAuditarIndividualV542(rastro).catch(()=>false))return;
  if(rastro.sentido==='entrada'&&typeof window.atualizarEntradaMultiV524==='function')return window.atualizarEntradaMultiV524(rastro,botao);
  // Nunca direcionar uma API própria ou privada para o SSW por ter chave NF-e.
  if(/(^| )uniao( |$)/.test(nomeTipoV464)){
    alert("União Transportes: a atualização automática dentro do Sofisticatto depende de acesso autorizado a API/EDI da transportadora. Os eventos já salvos continuam disponíveis na Linha do tempo; nenhum site externo será aberto.");
    return;
  }
  if(/(^| )alfa( |$)/.test(nomeTipoV464)){
    await carregarTransportadorasRastreamentoIntegrado();
    if(!rastreioAlfaAutorizadaV464()){
      alert("Alfa Transportes: a API recusou autorização (HTTP 403). O login da Área do Cliente não substitui a chave idr exigida pela API. Solicite a liberação da chave idr para a Sofisticatto. O histórico já salvo permanece no portal; nenhum site externo será aberto.");
      return;
    }
    const rotulo=botao?.textContent||"Atualizar rastreio";
    if(botao){botao.disabled=true;botao.textContent="Consultando Alfa...";}
    try{
      const {dados}=await consultarRastreioAlfaRegistro(id,{silencioso:true});
      await carregarRastreamentosLogistica(rastro.sentido||"saida");
      if(typeof carregarRastreamentosEntregues==="function")await carregarRastreamentosEntregues();
      window.mostrarResultadoRastreioV588(rastro,dados);
    }catch(e){alert("Consulta Alfa indisponível: "+e.message);}
    finally{if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=rotulo;}}
    return;
  }
  if(rastreioDanfeV440(rastro))return atualizarRastreioDanfeV440(rastro,botao);
  const nf=String(rastro.numero_nfe||'').replace(/\D/g,'');
  const chaveNfe=String(rastro.chave_nfe||'').replace(/\D/g,'');
  const protocolo=String(rastro.protocolo_rastreio||'').trim();
  const cte=String(rastro.numero_cte||'').trim();
  const faltando=/braspress/i.test(nome)?!nf:
    /correios|coreios/i.test(nome)?!protocolo:
    /rodonaves/i.test(nome)?!(nf||chaveNfe||cte||protocolo):
    (transportadoraEhSSW(nome)||/accert|\btg\b/i.test(nome))?!(nf||chaveNfe):
    !(nf||chaveNfe||cte||protocolo);
  if(faltando){
    const requerido=/braspress/i.test(nome)?'número da NF-e':/correios|coreios/i.test(nome)?'código de rastreamento dos Correios':(transportadoraEhSSW(nome)||/accert|\btg\b/i.test(nome))?'número da NF-e ou chave da NF-e':'identificador de rastreamento (NF, chave, CT-e ou protocolo)';
    await completarIdentificadoresRastreioV433(rastro,'Falta '+requerido+' para consultar '+(nome||'a transportadora')+'.');
    return;
  }
  if(/braspress/i.test(nome)){
    const original=botao?.textContent||"Atualizar rastreio";
    if(botao){botao.disabled=true;botao.textContent="Consultando Braspress...";}
    try{
      const nf=String(rastro.numero_nfe||"").replace(/\D/g,"");
      if(!nf)throw new Error("Informe o número da NF para consultar a Braspress.");
      const chave=await chaveAdminColeta();
      if(!chave)throw new Error("Informe a chave administrativa.");
      const conviteBraspress=(window.integracoesTransportadoras||window.integracoesTransportadorasCache||[]).find(i=>/braspress/i.test(String(i.transportadora_nome||i.nome||"")));
      const params=new URLSearchParams({action:"consultar-rastreio-braspress",registro_id:String(id),nfe:nf});
      if(conviteBraspress?.id||conviteBraspress?.convite_id)params.set("convite_id",String(conviteBraspress.id||conviteBraspress.convite_id));
      const resposta=await fetch(`/api/integracoes?${params.toString()}`,{headers:{"x-integrations-admin-key":chave}});
      const dados=await resposta.json().catch(()=>({}));
      if(!resposta.ok)throw new Error(dados.erro||`HTTP ${resposta.status}`);
      await carregarRastreamentosLogistica(rastro.sentido||"saida");
      await carregarRastreamentosEntregues();
      window.mostrarResultadoRastreioV588(rastro,dados);
    }catch(e){alert("Não foi possível atualizar o rastreio Braspress: "+e.message);}
    finally{if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=original;}}
    return;
  }
  if(/rodonaves/i.test(nome))return atualizarRastreioRodonaves(id,botao);
  if(/correios|coreios/i.test(nome)){
    const original=botao?.textContent||"Atualizar rastreio";if(botao){botao.disabled=true;botao.textContent="Consultando Correios...";}
    try{const {dados}=await consultarRastreioCorreiosRegistro(id);
      if(dados.semEventos){
        const dg=dados.diagnosticoRastro||{};
        const tent=(dg.tentativas||[]).map(x=>`${x.escopo||'?'} / ${x.variante||'?'}: ${x.ok?`HTTP ${x.httpStatus||200}, eventos ${x.totalEventos??0}, quantidade ${x.quantidade??'—'}`:`ERRO ${x.httpStatus||''} ${x.erro||''}`}`).join('\n');
        alert(`Consulta feita nos Correios, mas a API Rastro não devolveu nenhuma ocorrência para este objeto.\n\nO portal NÃO alterou o status anterior.\n\nCódigo: ${dados.codigoObjeto||rastro.protocolo_rastreio||'—'}\nStatus mantido: ${dados.statusBruto||statusLabelRastreamento(dados.status)}\n\nDIAGNÓSTICO V106 (sem senha/token):\n${tent||'Nenhuma tentativa registrada.'}\n\nResultado: ${dg.resultado||'sem diagnóstico'}\n\nEsse diagnóstico pode ser enviado para análise sem expor suas credenciais.`);
      }else{
        window.mostrarResultadoRastreioV588(rastro,dados);
      }
      await carregarRastreamentosLogistica(rastro.sentido||"saida");await carregarRastreamentosEntregues();}
    catch(e){alert("Não foi possível atualizar o rastreio dos Correios: "+e.message);}finally{if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=original;}}
    return;
  }
  if(transportadoraEhSSW(nome)||chaveNfe.length===44){
    const original=botao?.textContent||"Atualizar rastreio";if(botao){botao.disabled=true;botao.textContent="Consultando SSW...";}
    try{
      try{
        const {dados}=await consultarRastreioSSWDiretoRegistro(id);
        await carregarRastreamentosLogistica(rastro.sentido||"saida");await carregarRastreamentosEntregues();
        if(dados.aguardandoColeta){
          alert(`Coleta ainda aguardando a transportadora.\n\nTransportadora: ${nome}\nNF: ${rastro.numero_nfe||"—"}${dados.codigoColeta?`\nNº coleta: ${dados.codigoColeta}`:""}\n\nO rastreamento SSW começará quando a mercadoria for coletada. Isso não é erro de NF.`);
        }else{
          window.mostrarResultadoRastreioV588(rastro,dados);
        }
      }catch(direto){
        if(direto.detalhes?.sugestaoTransportadora){await rastAuditarIndividualV542(rastro,[{id:rastro.id,ok:false,sugestaoTransportadora:direto.detalhes.sugestaoTransportadora}]);return;}
        if(direto.codigo==='SSW_TRANSPORTADORA_AMBIGUA'){alert(direto.message);return;}
        const {ocorrencia}=await consultarRastreioSSWRegistro(id);
        await carregarRastreamentosLogistica(rastro.sentido||"saida");await carregarRastreamentosEntregues();
        if(ocorrencia){
          alert(`Consulta direta SSW indisponível (${direto.message}).\n\nFoi aplicada a última ocorrência recebida pelo endpoint automático:\n${ocorrencia.descricao||"—"}${ocorrencia.complemento?`\n${ocorrencia.complemento}`:""}`);
        }else{
          const msg=String(direto.message||'');
          const senha=/senha.*(invál|inval|rastreio|383)/i.test(msg);
          alert(senha
            ? `Rastreio SSW não autorizado para ${nome}.\n\n${msg}\n\nA cotação pode funcionar com domínio/login/senha geral, mas o rastreio por NF exige a senha de rastreamento/pagador criada na opção 383. Cadastre essa senha no Portal de Integrações.`
            : `Ainda não foi possível obter o rastreio de ${nome}.\n\n${msg}\n\nConfira NF/chave NF-e e, se a transportadora exigir, a senha de rastreio/pagador da opção 383. O endpoint de ocorrências também pode atualizar este pedido automaticamente.`);
        }
      }
    }catch(e){alert("Não foi possível consultar o rastreio SSW: "+e.message);}finally{if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=original;}}
    return;
  }
  alert("A mercadoria está registrada no painel, mas esta transportadora ainda não possui consulta automática externa configurada.");
}

async function atualizarRastreioRodonaves(id,botao=null){
  const textoOriginal=botao?.textContent||"Atualizar rastreio";
  if(botao){
    botao.disabled=true;
    botao.textContent="Atualizando...";
  }

  try{
    const {rastro,dados}=await consultarRastreioRodonavesRegistro(id);
    window.mostrarResultadoRastreioV588(rastro,dados);

    // Recarrega somente o painel ao qual este registro pertence.
    // Isso evita sobrescrever rastreamentosLogistica com a lista de Entradas.
    await carregarRastreamentosLogistica(rastro.sentido||"saida");

    // Se for saída vinculada a uma coleta, atualiza também o Painel de Coletas.
    if((rastro.sentido||"saida")==="saida"){
      await carregarPainelRodonaves();
    }
  }catch(erro){
    alert("Não foi possível atualizar o rastreio: "+resumirErroRodoV595(erro.message));
  }finally{
    if(botao&&document.body.contains(botao)){
      botao.disabled=false;
      botao.textContent=textoOriginal;
    }
  }
}



/* V542: progresso modal e auditoria de vínculos, sem trocar por aproximação. */
function rastCarrierV542(v){return nomeNormalizadoTransportadora(v).replace(/\b(?:ltda|eireli|eire|sa|me|epp)\b/g,'').replace(/\s+/g,' ').trim();}
function rastCarrierEquivV542(a,b){
 const x=rastCarrierV542(a),y=rastCarrierV542(b);
 return !!x&&!!y&&(x===y||(x.length>=4&&y.startsWith(x+' '))||(y.length>=4&&x.startsWith(y+' ')));
}
function rastDialogV542(titulo){
 let d=document.getElementById('rastAuditoriaV542');
 if(!d){
  d=document.createElement('dialog');d.id='rastAuditoriaV542';
  d.style.cssText='width:min(850px,92vw);max-height:85vh;border:1px solid #d7cbea;border-radius:16px;padding:22px;color:#30285b;box-shadow:0 16px 60px #0004;overflow:auto';
  d.innerHTML='<h2 data-titulo style="margin:0 0 14px;font-size:22px"></h2><progress style="width:100%;accent-color:#6051a8" max="6" value="0"></progress><p data-status aria-live="polite"></p><div data-lista></div><button class="btn azul" type="button" data-fechar>Fechar</button>';
  d.querySelector('[data-fechar]').onclick=()=>d.close();document.body.append(d);
 }
 d.querySelector('[data-titulo]').textContent=titulo;
 d.querySelector('[data-lista]').replaceChildren();
 if(!d.open)d.showModal();
 return d;
}
function rastProgressoModalV542(etapa,texto,estado){
 const d=document.getElementById('rastAuditoriaV542');if(!d?.open)return;
 const bar=d.querySelector('progress');
 if(estado==='indeterminado')bar.removeAttribute('value');else bar.value=estado==='concluido'?6:Math.max(0,Math.min(5,etapa));
 d.querySelector('[data-status]').textContent=texto;
}
function rastSugestoesV542(registros,retornos,webhooks){
 const out=[];
 for(const r of registros){
  if(r.status==='cancelado')continue;
  const atual=r.frete_transportadoras?.nome||'';
  const resposta=(retornos||[]).find(x=>String(x.id)===String(r.id))?.sugestaoTransportadora;
  const k=String(r.chave_nfe||'').replace(/\D/g,'');
  const oficiais=[...(k.length===44?(webhooks||[]).filter(w=>w.chave_nfe===k).map(w=>({nome:w.transportadora_nome,fonte:'Ocorrência SSW recebida com a mesma chave NF-e'})):[]),...(resposta?.nome?[resposta]:[])];
  const salvo=r.consulta_api?._portalSSW?.transportadora||r.consulta_api?.transportadora_ssw;
  if(salvo&&/SSW Tracking/i.test(r.metodo_consulta||''))oficiais.push({nome:salvo,fonte:'Identificação explícita SSW salva no histórico'});
  const unicos=[...new Map(oficiais.filter(x=>rastCarrierV542(x.nome)).map(x=>[rastCarrierV542(x.nome),x])).values()];
  if(unicos.length===1&&!rastCarrierEquivV542(atual,unicos[0].nome))out.push({r,atual,...unicos[0]});
  else if(unicos.length>1&&unicos.some(x=>!rastCarrierEquivV542(atual,x.nome)))out.push({r,atual,nome:unicos.map(x=>x.nome).join(' / '),fonte:'Múltiplas transportadoras — possível redespacho',ambigua:true});
 }
 return out;
}
async function rastLerWebhooksV542(registros){
 const keys=[...new Set(registros.map(r=>String(r.chave_nfe||'').replace(/\D/g,'')).filter(k=>k.length===44))];
 const rows=[];let incompleto=false;
 // Apenas identidade da remessa: não transferir payloads de ocorrência em massa.
 for(let i=0;i<keys.length;i+=40){
  const q=await banco.from('ssw_ocorrencias_recebidas').select('chave_nfe,transportadora_nome').in('chave_nfe',keys.slice(i,i+40)).limit(1000);
  if(q.error){incompleto=true;continue;}if((q.data||[]).length===1000)incompleto=true;
  rows.push(...(q.data||[]));
 }
 return {rows,incompleto};
}
async function rastMostrarSugestoesV542(d,registros,retornos=[],resumo=''){
 const area=d.querySelector('[data-lista]');area.replaceChildren();
 const {rows,incompleto}=await rastLerWebhooksV542(registros);
 const sugestoes=rastSugestoesV542(registros,retornos,rows);
 const p=document.createElement('p');p.textContent=(resumo?resumo+' — ':'')+registros.length+' cadastro(s) conferido(s) com evidências disponíveis; '+sugestoes.length+' divergência(s) ou redespacho(s).'+(incompleto?' Consulta de ocorrências locais parcial.':'')+' Ausência de divergência não confirma a transportadora.';area.append(p);
 const catalogo=sugestoes.length?await banco.from('frete_transportadoras').select('id,nome').limit(500):{data:[]};
 for(const item of sugestoes){
  const box=document.createElement('div');box.style.cssText='border:1px solid #ddd2ee;border-radius:10px;padding:12px;margin:8px 0';
  const label=document.createElement('div');label.textContent='NF '+(item.r.numero_nfe||'—')+' • '+(item.r.parceiro_nome||'')+' | Atual: '+item.atual+' | Indicada: '+item.nome;box.append(label);
  const fonte=document.createElement('small');fonte.textContent=item.fonte;box.append(fonte);
  const opcoes=(catalogo.data||[]).filter(t=>rastCarrierEquivV542(t.nome,item.nome)&&String(t.id)!==String(item.r.transportadora_id));
  if(!item.ambigua&&opcoes.length===1){
   const t=opcoes[0],b=document.createElement('button');b.type='button';b.className='btn verde';b.textContent='Trocar para '+t.nome;box.append(document.createElement('br'),b);
   b.onclick=async()=>{
    if(!confirm('Trocar somente o vínculo de rastreamento da NF '+item.r.numero_nfe+' para '+t.nome+'? A coleta e o histórico serão preservados.'))return;
    b.disabled=true;
    try{
     const q=await banco.from('logistica_rastreamentos').update({transportadora_id:t.id,atualizado_em:new Date().toISOString(),atualizado_por:'conferencia_transportadora_v542'}).eq('id',item.r.id).eq('transportadora_id',item.r.transportadora_id).select('id').maybeSingle();
     if(q.error||!q.data)throw Error(q.error?.message||'Cadastro mudou; atualize a lista.');
     b.textContent='Vínculo alterado — atualize o rastreio';await carregarRastreamentosLogistica(item.r.sentido||'saida');await carregarRastreamentosEntregues();
    }catch(e){b.textContent='Falha: '+e.message;b.disabled=false;}
   };
  }else{const info=document.createElement('p');info.textContent=item.ambigua?'Confira os trechos; não é possível trocar com segurança.':'Transportadora não encontrada de forma única no cadastro. Confira ou cadastre manualmente.';box.append(info);}
  area.append(box);
 }
 const falhas=(retornos||[]).filter(x=>!x.ok&&!x.sugestaoTransportadora);
 if(falhas.length){const titulo=document.createElement('h3');titulo.textContent='Consultas não confirmadas ('+falhas.length+')';area.append(titulo);for(const x of falhas){const p=document.createElement('p');const r=registros.find(r=>String(r.id)===String(x.id));p.textContent='NF '+(r?.numero_nfe||'—')+' • '+(x.transportadora||'')+': '+String(x.erro||'Sem confirmação').replace(/\\n/g,' — ');area.append(p);}}
 return sugestoes.length;
}
async function rastAuditarIndividualV542(r,retornos=[]){
 const {rows}=await rastLerWebhooksV542([r]);
 if(!rastSugestoesV542([r],retornos,rows).length)return false;
 const d=rastDialogV542('Conferir transportadora da NF '+(r.numero_nfe||''));
 rastProgressoModalV542(6,'Conferência concluída','concluido');
 await rastMostrarSugestoesV542(d,[r],retornos);return true;
}

function rastProgressoV519(tipo,etapa,texto,estado='executando'){
  if(tipo==='saidas')rastProgressoModalV542(etapa,texto,estado);
  const painel=ce(tipo==='entregues'?'rastProgressoEntreguesV519':'rastProgressoSaidasV519');
  if(!painel)return;
  const barra=painel.querySelector('progress');
  const legenda=painel.querySelector('[data-rast-progresso-label]');
  if(estado==='oculto'){painel.hidden=true;return;}
  painel.hidden=false;
  const atual=Math.max(0,Math.min(5,Number(etapa)||0));
  if(barra){
    if(estado==='indeterminado'){barra.removeAttribute('value');}
    else {barra.max=5;barra.value=atual;}
  }
  if(legenda)legenda.textContent=(estado==='erro'?'Falha: ':estado==='concluido'?'Concluído: ':'')+String(texto||'');
  painel.setAttribute('aria-busy',estado==='executando'||estado==='indeterminado'?'true':'false');
}

let timerAtualizacaoAutomaticaRastreios=null;
let atualizacaoTodosRastreiosEmAndamento=false;

async function atualizarTodosRastreiosSaida(silencioso=false){
  const botao=ce("btnAtualizarTodosRastreios");
  const status=ce("statusAtualizarTodosRastreios");
  const textoOriginal="🔄 Verificar APIs e atualizar rastreios (SSW / EDI / transportadoras)";

  if(atualizacaoTodosRastreiosEmAndamento){
    if(!silencioso&&status)status.textContent="Já existe uma atualização em andamento. Aguarde alguns segundos.";
    return;
  }

  try{
    atualizacaoTodosRastreiosEmAndamento=true;
    if(botao&&!silencioso){botao.disabled=true;botao.textContent="Sincronizando...";}
    if(!silencioso){rastDialogV542('Verificar APIs e atualizar rastreios');rastProgressoV519('saidas',0,'Iniciando conferência e autorização');}
    if(status&&!silencioso)status.textContent="Buscando mercadorias diretamente nas transportadoras...";

    let chave=localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key")||"";
    if(!chave&&!silencioso)chave=await chaveAdminColeta();
    if(!chave){
      if(!silencioso)throw new Error("Informe a chave administrativa para consultar as transportadoras.");
      return;
    }

    // Somente na atualização solicitada pela pessoa, e no máximo uma
    // vez por 15 minutos, reconciliar cadastros ainda não vinculados.
    if(!silencioso)rastProgressoV519('saidas',1,'Conciliando coletas e notas vinculadas');
    if(!silencioso)await reconciliarRastreiosDasColetasConfiguradas();

    // Primeiro reaplica ocorrências SSW já recebidas. Depois o backend faz a
    // descoberta geral: importa objetos dos Correios, consulta APIs diretas e SSW.
    if(!silencioso)rastProgressoV519('saidas',2,'Aplicando ocorrências SSW recebidas');
    const sswAtualizados=await sincronizarRastreiosSSWLocais().catch(()=>0);
    if(!silencioso)rastProgressoV519('saidas',3,'Consultando APIs externas; aguardando resposta, sem estimativa', 'indeterminado');
    const resposta=await fetch('/api/integracoes?action=atualizar-rastreios-geral',{
      method:'POST',
      headers:{'x-integrations-admin-key':chave,'Content-Type':'application/json'},
      body:JSON.stringify({origem:silencioso?'timer':'painel'})
    });
    const dados=await resposta.json().catch(()=>({}));
    if(!resposta.ok)throw new Error(dados.erro||`HTTP ${resposta.status}`);

    if(!silencioso)rastProgressoV519('saidas',4,'Atualizando as tabelas Saídas, Entregues e Coletas');
    await carregarRastreamentosLogistica("saida");
    await carregarRastreamentosEntregues();
    await carregarPainelRodonaves();

    const cor=dados.importacaoCorreios||{};
    const resumo=`Concluído: ${dados.consultados||0} consulta(s), ${dados.atualizados||0} atualizada(s), ${dados.entregues||0} entrega(s), ${cor.importados||0} objeto(s) dos Correios importado(s), ${sswAtualizados} ocorrência(s) SSW aplicada(s), ${dados.erros||0} erro(s).`;
    const porTransportadora=new Map();
    for(const item of (dados.resultados||[])){
      const nome=item.transportadora||item.tipo||'Não identificada';
      const v=porTransportadora.get(nome)||{ok:0,erro:0};
      if(item.ok)v.ok++;else v.erro++;
      porTransportadora.set(nome,v);
    }
    const detalhe=[...porTransportadora].map(([nome,v])=>nome+': '+v.ok+' OK, '+v.erro+' falha(s)').join(' | ');
    if(status)status.textContent=resumo+(detalhe?' Por transportadora: '+detalhe:'');
    if(!silencioso)rastProgressoV519('saidas',5,resumo,'concluido');
    if(!silencioso){
      if(Array.isArray(cor.avisos)&&cor.avisos.length)console.warn('Avisos Correios:',cor.avisos);
      if(Array.isArray(dados.resultados)&&dados.resultados.some(x=>!x.ok))console.warn('Falhas por transportadora:',dados.resultados.filter(x=>!x.ok));
      const d=document.getElementById('rastAuditoriaV542');
      if(d?.open){rastProgressoModalV542(5,'Conferindo transportadoras e ocorrências locais','executando');const todos=[...new Map([...(rastreamentosLogistica||[]),...(rastreamentosEntregues||[])].map(r=>[r.id,r])).values()];await rastMostrarSugestoesV542(d,todos,dados.resultados||[],resumo);rastProgressoModalV542(6,'Conferência concluída — '+(dados.lote||0)+' remessas no lote externo de '+(dados.total||0)+' saídas ativas','concluido');}
    }
  }catch(erro){
    if(status&&!silencioso)status.textContent="Falha ao sincronizar os rastreios.";
    if(!silencioso)rastProgressoV519('saidas',0,String(erro.message||erro),'erro');
    if(!silencioso)alert("Não foi possível atualizar todos os rastreios: "+erro.message);
    else console.warn("Atualização automática de rastreios:",erro.message);
  }finally{
    atualizacaoTodosRastreiosEmAndamento=false;
    if(botao&&document.body.contains(botao)){botao.disabled=false;botao.textContent=textoOriginal;}
  }
}

function iniciarAtualizacaoAutomaticaRastreios(){
  if(timerAtualizacaoAutomaticaRastreios)return;
  // Exibe imediatamente o último rastreio salvo. Ações manuais sempre
  // consultam as APIs; a sincronização automática só opera com a aba visível.
  timerAtualizacaoAutomaticaRastreios=setInterval(()=>{
    if(!document.hidden&&(ce("coletaPainelSaidas")?.classList.contains("ativo")||
       ce("coletaPainelEntregues")?.classList.contains("ativo")))
      atualizarTodosRastreiosSaida(true);
  },15*60*1000);
}
function pararAtualizacaoAutomaticaRastreios(){
  if(timerAtualizacaoAutomaticaRastreios){clearInterval(timerAtualizacaoAutomaticaRastreios);timerAtualizacaoAutomaticaRastreios=null;}
}

async function localizarRastreamentoExistente({id=null,sentido="saida",transportadoraId=null,numeroNfe=null,chaveNfe=null,numeroCte=null,protocolo=null,coletaAgendamentoId=null}={}){
  if(coletaAgendamentoId){
    const r=await banco.from("logistica_rastreamentos")
      .select("*")
      .eq("coleta_agendamento_id",coletaAgendamentoId)
      .limit(1)
      .maybeSingle();
    if(!r.error&&r.data&&String(r.data.id)!==String(id))return r.data;
  }

  const tentativas=[
    ["chave_nfe",String(chaveNfe||"").replace(/\D/g,"")],
    ["numero_cte",String(numeroCte||"").trim()],
    ["numero_nfe",String(numeroNfe||"").trim()],
    ["protocolo_rastreio",String(protocolo||"").trim()]
  ].filter(([campo,v])=>v && !(campo==="protocolo_rastreio" && /^ssw$/i.test(v)));

  for(const [campo,valor] of tentativas){
    let q=banco.from("logistica_rastreamentos")
      .select("*")
      .eq("sentido",sentido)
      .eq(campo,valor);
    if(transportadoraId)q=q.eq("transportadora_id",transportadoraId);
    if(id)q=q.neq("id",id);
    const r=await q.order("consultado_api_em",{ascending:false,nullsFirst:false})
      .order("created_at",{ascending:false})
      .limit(1)
      .maybeSingle();
    if(!r.error&&r.data){
      const outro=r.data;
      if(coletaAgendamentoId&&outro.coleta_agendamento_id&&String(coletaAgendamentoId)!==String(outro.coleta_agendamento_id))continue;
      if(tentativas.some(([k,v])=>outro[k]&&String(outro[k]).trim().toUpperCase()!=='SSW'&&String(outro[k]).trim()!==v))continue;
      return outro;
    }
  }
  return null;
}

async function criarOuVincularRastreioDaColeta(agendamentoId,payload,origemExterna){
  if(!payload?.transportadora_id||!agendamentoId)return;

  const transportadora=(coletaTransportadoras||[]).find(
    t=>String(t.id)===String(payload.transportadora_id)
  );
  const protocoloInformado=payload.protocolo_rastreio||payload?.dados?.protocolo_rastreio||null;
  const protocoloCotacao=payload.protocolo_cotacao||null;
  const protocolo=[protocoloInformado,protocoloCotacao].find(p=>p&&!/^ssw$/i.test(String(p).trim()))||null;
  const numeroNfe=payload.numero_nf||payload.numero_nfe||
    payload?.dados?.numero_nf||payload?.dados?.numero_nfe||null;
  const numeroCte=payload.numero_cte||payload?.dados?.numero_cte||null;
  const chaveNfe=payload.chave_nfe||payload?.dados?.chave_nfe||payload?.dados?.chave_nf||null;
  const statusColeta=String(payload.status||payload.status_api||"").toLowerCase();
  const coletada=/coletad/.test(statusColeta);

  // V40: qualquer transportadora cadastrada entra no monitoramento quando a
  // coleta possui pelo menos NF, chave NF-e, CT-e ou protocolo. Antes isso
  // acontecia antecipadamente apenas com a Rodonaves.
  if(!protocolo&&!numeroNfe&&!numeroCte&&!chaveNfe&&!coletada)return;

  const existente=await localizarRastreamentoExistente({
    sentido:"saida",
    transportadoraId:payload.transportadora_id,
    numeroNfe,
    chaveNfe,
    numeroCte,
    protocolo,
    coletaAgendamentoId:agendamentoId
  });

  if(existente&&['entregue','recebido','cancelado'].includes(existente.status))return;
  let clienteColeta=null;
  if(payload.cliente_id){const q=await banco.from("email_clientes").select("id,vendedora_id").eq("id",payload.cliente_id).maybeSingle();if(!q.error)clienteColeta=q.data;}
  const vinculoV589=clienteColeta&&(!existente?.cliente_id||String(existente.cliente_id)===String(clienteColeta.id))?{...(!existente?.cliente_id?{cliente_id:clienteColeta.id}:{}),...(!existente?.vendedora_id&&clienteColeta.vendedora_id?{vendedora_id:clienteColeta.vendedora_id}:{})}:{};
  const rastreioPayload={
    ...vinculoV589,
    sentido:"saida",
    parceiro_nome:payload.cliente_nome||existente?.parceiro_nome||"Cliente",
    transportadora_id:payload.transportadora_id,
    protocolo_rastreio:(existente?.protocolo_rastreio && /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(String(existente.protocolo_rastreio).trim()) && !protocoloInformado)
      ? existente.protocolo_rastreio
      : (protocolo||existente?.protocolo_rastreio||null),
    numero_nfe:numeroNfe||existente?.numero_nfe||null,
    chave_nfe:String(chaveNfe||existente?.chave_nfe||"").replace(/\D/g,"")||null,
    numero_cte:numeroCte||existente?.numero_cte||null,
    data_postagem:coletada
      ?String(payload.coletado_em||payload.data_programada||new Date().toISOString()).slice(0,10)
      :(payload.data_programada?String(payload.data_programada).slice(0,10):existente?.data_postagem||null),
    volumes:payload.volumes||existente?.volumes||null,
    status:coletada&&(!existente||existente.status==="aguardando_coleta")
      ?"em_transito"
      :(existente?.status||"aguardando_coleta"),
    observacao:`Origem da coleta: ${origemExterna||payload.origem||"sistema"}`,
    coleta_agendamento_id:agendamentoId,
    origem:"coleta_agendamento",
    atualizado_em:new Date().toISOString(),
    atualizado_por:usuarioLogado?.login||"sistema"
  };

  const resultado=existente?.id
    ?await banco.from("logistica_rastreamentos").update(rastreioPayload).eq("id",existente.id).eq("status",existente.status)
    :await banco.from("logistica_rastreamentos").insert([rastreioPayload]);

  if(resultado.error){
    console.warn("Não foi possível criar/vincular o rastreio:",resultado.error.message);
  }
}

function moedaNumeroColeta(v){
  const s=String(v??"").trim().replace(/\s/g,"");
  if(!s)return 0;
  if(s.includes(",")&&s.includes("."))return Number(s.replace(/\./g,"").replace(",", "."))||0;
  return Number(s.replace(",", "."))||0;
}
function formatarPesoColeta(v){
  return Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:3});
}
function formatarMoedaColeta(v){
  return Number(v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
}
async function carregarPedidosVinculadosColeta(agendamentoId){
  const r=await banco.from("coleta_pedidos_vinculados")
    .select("*")
    .eq("agendamento_id",agendamentoId)
    .order("principal",{ascending:false})
    .order("created_at",{ascending:true});
  if(r.error)throw r.error;
  pedidosVinculadosColeta=r.data||[];
  return pedidosVinculadosColeta;
}
function resumoPedidosVinculados(lista){
  return (lista||[]).reduce((a,p)=>({
    pedidos:a.pedidos+1,
    volumes:a.volumes+(Number(p.volumes)||0),
    peso:a.peso+(Number(p.peso)||0),
    valor:a.valor+(Number(p.valor_nf)||0)
  }),{pedidos:0,volumes:0,peso:0,valor:0});
}
async function abrirPedidosDaColeta(id){
  const coleta=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!coleta)return;
  let lista=[];
  try{lista=await carregarPedidosVinculadosColeta(id)}
  catch(e){return alert("Não foi possível carregar os pedidos vinculados: "+e.message)}

  const resumo=resumoPedidosVinculados(lista);
  document.getElementById("modalPedidosColeta")?.remove();
  const overlay=document.createElement("div");
  overlay.id="modalPedidosColeta";
  overlay.className="modal-pedidos-coleta-overlay";
  overlay.innerHTML=`
    <div class="modal-pedidos-coleta">
      <div class="modal-pedidos-coleta-topo">
        <div>
          <h2>📦 Pedidos da mesma coleta</h2>
          <div class="modal-pedidos-subtitulo">
            ${escaparHtmlEmail(coleta.frete_transportadoras?.nome||"Transportadora")} •
            ${escaparHtmlEmail(coleta.protocolo_cotacao||coleta.codigo_coleta||"sem protocolo")}
          </div>
        </div>
        <button class="btn roxo" onclick="fecharPedidosDaColeta()">Fechar</button>
      </div>

      <div class="coleta-grupo-resumo">
        <div><small>Pedidos</small><b id="pedGrupoQtd">${resumo.pedidos}</b></div>
        <div><small>Volumes</small><b id="pedGrupoVolumes">${resumo.volumes}</b></div>
        <div><small>Peso total</small><b id="pedGrupoPeso">${formatarPesoColeta(resumo.peso)} kg</b></div>
        <div><small>Valor NF</small><b id="pedGrupoValor">${formatarMoedaColeta(resumo.valor)}</b></div>
      </div>

      ${coleta.ajuste_carga_pendente?`
        <div class="aviso-ajuste-coleta">
          ⚠️ A carga foi alterada depois da solicitação da coleta.
          O sistema atualizou os totais internamente, mas a transportadora ainda precisa confirmar o ajuste.
          <button class="btn verde" onclick="confirmarAjusteCargaColeta('${id}')">Marcar ajuste confirmado</button>
        </div>`:""}

      <div class="tabela-pedidos-coleta-wrap">
        <table class="tabela-pedidos-coleta">
          <thead><tr>
            <th>Cliente</th><th>NF</th><th>Volumes</th><th>Peso</th><th>Valor NF</th><th></th>
          </tr></thead>
          <tbody id="pedidosColetaLista">
            ${lista.length?lista.map(p=>`
              <tr>
                <td>${p.principal?'<span class="pedido-principal-tag">Principal</span> ':''}${escaparHtmlEmail(p.cliente_nome||"—")}</td>
                <td>${escaparHtmlEmail(p.numero_nf||"—")}</td>
                <td>${Number(p.volumes)||0}</td>
                <td>${formatarPesoColeta(p.peso)} kg</td>
                <td>${formatarMoedaColeta(p.valor_nf)}</td>
                <td>${p.principal?"":`<button class="btn vermelho" onclick="excluirPedidoVinculadoColeta('${p.id}','${id}')">Remover</button>`}</td>
              </tr>`).join(""):'<tr><td colspan="6">Nenhum pedido vinculado.</td></tr>'}
          </tbody>
        </table>
      </div>

      <div class="novo-pedido-coleta">
        <h3>+ Vincular outro pedido a esta coleta</h3>
        <div class="novo-pedido-grid">
          <div><label>Cliente</label><input id="pedVincCliente" placeholder="Ex.: LITORAL MODA ÍNTIMA"></div>
          <div><label>Nº da NF</label><input id="pedVincNf" placeholder="Número da nota"></div>
          <div><label>Volumes</label><input id="pedVincVolumes" type="number" min="1" step="1"></div>
          <div><label>Peso (kg)</label><input id="pedVincPeso" inputmode="decimal" placeholder="266,00"></div>
          <div><label>Valor da NF</label><input id="pedVincValor" inputmode="decimal" placeholder="0,00"></div>
          <div><label>Observação</label><input id="pedVincObs" placeholder="Opcional"></div>
        </div>
        <div class="novo-pedido-acoes">
          <button class="btn verde" onclick="salvarPedidoVinculadoColeta('${id}')">Vincular pedido</button>
        </div>
        <div class="nota-integracao-coleta">
          <b>Importante:</b> o vínculo agrupa os pedidos na mesma coleta física dentro da Sofisticatto.
          Se a coleta já foi enviada à transportadora, o sistema marca o ajuste como pendente porque
          a API da transportadora pode não permitir alterar uma solicitação já criada.
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);
}
function fecharPedidosDaColeta(){
  document.getElementById("modalPedidosColeta")?.remove();
}
async function salvarPedidoVinculadoColeta(agendamentoId){
  const cliente=cv("pedVincCliente");
  const volumes=Number(cv("pedVincVolumes"))||0;
  const peso=moedaNumeroColeta(cv("pedVincPeso"));
  if(!cliente)return alert("Informe o cliente do novo pedido.");
  if(volumes<=0)return alert("Informe a quantidade de volumes.");
  if(peso<=0)return alert("Informe o peso do pedido.");

  const payload={
    agendamento_id:agendamentoId,
    cliente_nome:cliente,
    numero_nf:cv("pedVincNf")||null,
    volumes,
    peso,
    valor_nf:moedaNumeroColeta(cv("pedVincValor"))||null,
    observacao:cv("pedVincObs")||null,
    principal:false,
    criado_por:usuarioLogado?.login||null
  };
  const r=await banco.from("coleta_pedidos_vinculados").insert([payload]);
  if(r.error)return alert(r.error.message);

  await carregarAgendamentosColeta();
  await abrirPedidosDaColeta(agendamentoId);
  await carregarPainelRodonaves();

  const coleta=(coletaAgendamentos||[]).find(x=>String(x.id)===String(agendamentoId));
  if(coleta?.ajuste_carga_pendente){
    alert("Pedido vinculado com sucesso.\n\nOs totais da coleta foram atualizados no sistema. Como a coleta já havia sido solicitada, ficou marcado: AJUSTE PENDENTE NA TRANSPORTADORA.");
  }else{
    alert("Pedido vinculado. Os volumes e o peso total da coleta foram atualizados automaticamente.");
  }
}
async function excluirPedidoVinculadoColeta(pedidoId,agendamentoId){
  if(!confirm("Remover este pedido da coleta?"))return;
  const r=await banco.from("coleta_pedidos_vinculados").delete().eq("id",pedidoId).eq("principal",false);
  if(r.error)return alert(r.error.message);
  await carregarAgendamentosColeta();
  await abrirPedidosDaColeta(agendamentoId);
  await carregarPainelRodonaves();
}
async function confirmarAjusteCargaColeta(agendamentoId){
  if(!confirm("Confirmar que a transportadora foi avisada e aceitou os novos volumes/peso desta coleta?"))return;
  const r=await banco.from("coleta_agendamentos").update({
    ajuste_carga_pendente:false,
    ajuste_carga_confirmado_em:new Date().toISOString(),
    atualizado_em:new Date().toISOString()
  }).eq("id",agendamentoId);
  if(r.error)return alert(r.error.message);
  await carregarAgendamentosColeta();
  await abrirPedidosDaColeta(agendamentoId);
  await carregarPainelRodonaves();
}

async function carregarTransportadorasRastreamentoIntegrado(forcar=false){
  if(!forcar&&Date.now()-ultimaConsultaTransportadorasV465<3*60*1000)return;
  if(promessaTransportadorasV465)return promessaTransportadorasV465;
  promessaTransportadorasV465=(async()=>{
    try{
      const r=await banco.from("transportadora_integracoes")
        .select("transportadora_nome,status_tecnico,rastreamento_ativo,coleta_ativa,integracao_tipo,api_versao,convite_id")
        .limit(200);
      if(r.error)throw r.error;
      transportadorasRastreamentoEstadoV464=r.data||[];
      transportadorasRastreamentoIntegrado=transportadorasRastreamentoEstadoV464.filter(
        x=>x.rastreamento_ativo===true && String(x.status_tecnico||"").toLowerCase()!=="suspensa"
      );
      ultimaConsultaTransportadorasV465=Date.now();
    }catch(e){
      console.warn("Integrações indisponíveis; mantendo último estado válido:",e.message);
    }
  })();
  try{await promessaTransportadorasV465;}finally{promessaTransportadorasV465=null;}
}
function nomeNormalizadoTransportadora(v){
  return String(v||"")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9]+/g," ").trim()
    // V43: tolera cadastros antigos com COREIOS (um R) e variações PAC/SEDEX.
    .replace(/\bcoreios\b/g,"correios");
}
function rastreioSiteOficialV464(nome){
  const n=nomeNormalizadoTransportadora(nome);
  if(/(^| )alfa( |$)/.test(n))
    return {url:"https://alfatransportes.com.br/",label:"Rastrear Alfa (sem login)"};
  if(/(^| )uniao( |$)/.test(n))
    return {url:"https://www.uniaorf.com.br/consulta-de-cargas-online/",label:"Rastrear na União"};
  return null;
}

function abrirConsultaOficialRastreioV465(id){
  // Usa a remessa já renderizada: a abertura da página precisa ocorrer no mesmo
  // clique para não cair no bloqueador de pop-ups e não consultar o Supabase.
  const r=[...(rastreamentosLogistica||[]),...(rastreamentosEntregues||[])]
    .find(x=>String(x.id)===String(id));
  if(!r)return alert("Remessa não encontrada. Atualize o painel e tente novamente.");
  const site=rastreioSiteOficialV464(r.frete_transportadoras?.nome||"");
  if(!site)return;
  const nf=String(r.numero_nfe||"").replace(/\D/g,"");
  const linha=[
    "Transportadora: "+(r.frete_transportadoras?.nome||""),
    "NF: "+(nf||"não informada"),
    "Destinatário: "+(r.parceiro_nome||"não informado"),
    "CNPJ do remetente: 05.451.985/0001-95"
  ].join("\n");
  const link=document.createElement("a");
  link.href=site.url;link.target="_blank";link.rel="noopener noreferrer";
  document.body.append(link);link.click();link.remove();
  // Não automatizar o login nem tentar reutilizar a sessão privada em outro domínio.
  // O usuário escolhe se deseja copiar os identificadores para a consulta oficial.
  if(nf&&confirm("Consulta pública da Alfa aberta em nova aba.\n\nSelecione Remetente, informe o CNPJ e a NF abaixo.\n\n"+linha+"\n\nCopiar o número da NF para consultar?")){
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(nf)
      .catch(()=>prompt("Copie a NF para a consulta:",nf));
    else prompt("Copie a NF para a consulta:",nf);
  }
}

function rastreioAlfaAutorizadaV464(){
  return transportadorasRastreamentoIntegrado.some(i=>/(^| )alfa( |$)/.test(nomeNormalizadoTransportadora(i.transportadora_nome)));
}
function transportadoraConhecidaPorConsultaDireta(nome){
  const n=nomeNormalizadoTransportadora(nome);
  if(/(^| )alfa( |$)/.test(n))return rastreioAlfaAutorizadaV464();
  return /rodonaves|correios|braspress|accert|(^| )tg( |$)/.test(n);
}
function integracaoRastreamentoDaTransportadora(nome){
  const n=nomeNormalizadoTransportadora(nome);
  if(!n)return null;
  const lista=transportadorasRastreamentoIntegrado.filter(i=>{
    const x=nomeNormalizadoTransportadora(i.transportadora_nome);
    return x && (n===x || n.startsWith(x+" ") || x.startsWith(n+" "));
  });
  return lista.length===1?lista[0]:null;
}
function transportadoraTemRastreamentoIntegrado(nome){
  const n=nomeNormalizadoTransportadora(nome);
  if(!n)return false;
  if(transportadoraConhecidaPorConsultaDireta(nome)||/sigmalog/.test(n))return true;
  return Boolean(integracaoRastreamentoDaTransportadora(nome));
}
function transportadoraEhSSW(nome){
  const n=nomeNormalizadoTransportadora(nome);
  if(/(^| )alfa( |$)|(^| )uniao( |$)/.test(n))return false;
  if(/accert|(^| )tg( |$)|sigmalog|transpress/.test(n))return true;
  const i=integracaoRastreamentoDaTransportadora(nome);
  return !!i&&(String(i.integracao_tipo||"").toLowerCase()==="webservice"||/ssw/i.test(String(i.api_versao||"")));
}

function textoStatusCorreiosRastreamento(x){
  return String([x?.status_api,x?.ultima_ocorrencia].filter(Boolean).join(' '))
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function rastreioEhCorreios(x){return /correios|coreios/i.test(String(x?.frete_transportadoras?.nome||''));}
function correiosCanceladoV466(x){
  return rastreioEhCorreios(x) &&
    (String(x?.status||'').toLowerCase()==='cancelado' ||
     /etiqueta cancelada|pre[- ]?postagem cancelada|objeto cancelado|cancelada pelo (emissor|sistema)/.test(textoStatusCorreiosRastreamento(x)));
}
function correiosAguardandoPostagem(x){
  if(!rastreioEhCorreios(x))return false;
  const t=textoStatusCorreiosRastreamento(x);
  return /etiqueta emitida|aguardando postagem|pre[- ]?postagem|prepostad|pre[- ]?atendid/.test(t)
    && !/objeto postado|postado apos|objeto em transferencia|em transferencia|encaminhad|saiu.*para.*entrega|objeto entregue/.test(t);
}
function statusVisualRastreamento(x){
  if(estadoRedespachoV523(x))return 'redespacho';
  if(!rastreioEhCorreios(x))return x?.status||'';
  if(correiosCanceladoV466(x))return 'cancelado';
  if(['entregue','recebido','ocorrencia','saiu_entrega','na_filial','em_transito'].includes(x.status)&&x.metodo_consulta==='Correios API Rastro')return x.status;
  const t=textoStatusCorreiosRastreamento(x);
  if(/objeto entregue|entrega realizada|recebido pelo destinatario/.test(t))return'entregue';
  if(/saiu.*para.*entrega|carteiro saiu|em rota de entrega/.test(t))return'saiu_entrega';
  if(/objeto em transferencia|em transferencia|encaminhad|transferencia/.test(t))return'em_transito';
  if(/objeto postado|postado apos|\bpostado\b|recebido pelos correios/.test(t))return'postado';
  if(correiosAguardandoPostagem(x))return'aguardando_postagem';
  return x?.status||'';
}
function statusLabelRastreamento(s){
  const m={redespacho:"Em redespacho",aguardando_coleta:"Aguardando coleta",aguardando_postagem:"Aguardando postagem",postado:"Postado / coletado",em_transito:"Em trânsito",na_filial:"Na filial",saiu_entrega:"Saiu para entrega",entregue:"Entregue",recebido:"Recebido",atrasado:"Atrasado",ocorrencia:"Com ocorrência",cancelado:"Cancelado"};
  return m[s]||String(s||"—").replace(/_/g," ");
}
function classeStatusRastreamento(s){
  if(["entregue","recebido"].includes(s))return"sucesso";
  if(["atrasado","ocorrencia","cancelado"].includes(s))return"erro";
  return"aguardando";
}
async function finalizarRastreamentoLogistica(id,sentido){
  const status=sentido==="entrada"?"recebido":"entregue";
  if(!confirm(`Confirmar como ${statusLabelRastreamento(status)}?`))return;
  const r=await banco.from("logistica_rastreamentos").update({
    status,finalizado_em:new Date().toISOString(),atualizado_em:new Date().toISOString(),atualizado_por:usuarioLogado?.login||null
  }).eq("id",id);
  if(r.error)return alert(r.error.message);
  await carregarRastreamentosLogistica(sentido);
}
async function excluirRastreamentoLogistica(id,sentido){
  // Remessas Correios consultadas por contrato são encontradas novamente
  // na API. Guardar tombstone no próprio registro evita reimportar o código.
  const atual=([...rastreamentosLogistica,...rastreamentosEntregues]||[])
    .find(x=>String(x.id)===String(id));
  const correios=atual&&rastreioEhCorreios(atual);
  if(!confirm(correios
    ?"Ocultar este objeto dos Correios do Painel Sofisticatto?\n\nO código será preservado no banco para não ser reimportado. Esta ação NÃO cancela a postagem nos Correios."
    :"Excluir este registro de rastreamento?"))return;
  let r;
  if(correios){
    const observacao=[atual.observacao||"","Ocultado manualmente no Portal; não corresponde a cancelamento oficial dos Correios."]
      .filter(Boolean).join(" | ").slice(0,900);
    r=await banco.from("logistica_rastreamentos").update({
      status:"cancelado",observacao,atualizado_em:new Date().toISOString(),
      atualizado_por:usuarioLogado?.login||"ocultado_portal_correios_v466"
    }).eq("id",id);
  }else r=await banco.from("logistica_rastreamentos").delete().eq("id",id);
  if(r.error)return alert("Não foi possível atualizar o registro: "+r.error.message);
  await carregarRastreamentosLogistica(sentido);
  if(correios&&typeof carregarRastreamentosEntregues==="function")await carregarRastreamentosEntregues();
}

async function carregarTransportadorasLogistica(){
  await carregarTransportadorasColeta();
  const tb=ce("logTransportadorasTabela");if(!tb)return;
  tb.innerHTML=coletaTransportadoras.length?coletaTransportadoras.map(t=>`<tr>
    <td>${escaparHtmlEmail(t.nome||"")}</td>
    <td>${escaparHtmlEmail(t.contato||"—")}</td>
    <td>${escaparHtmlEmail(t.whatsapp||"—")}</td>
    <td>${escaparHtmlEmail(t.tipo_acompanhamento||"manual")}</td>
    <td>${t.ativa!==false?"Ativa":"Inativa"}</td>
    <td><button class="btn azul" onclick="editarTransportadoraLogistica('${t.id}')">Editar</button></td>
  </tr>`).join(""):'<tr><td colspan="6">Nenhuma transportadora cadastrada.</td></tr>';
}
function novaTransportadoraLogistica(){limparTransportadoraLogistica();ce("logTransportadoraNome")?.focus()}
function limparTransportadoraLogistica(){
  ["logTransportadoraId","logTransportadoraNome","logTransportadoraContato","logTransportadoraTelefone","logTransportadoraWhatsapp","logTransportadoraEmail","logTransportadoraObservacao"].forEach(id=>{if(ce(id))ce(id).value=""});
  if(ce("logTransportadoraTipo"))ce("logTransportadoraTipo").value="manual";
  if(ce("logTransportadoraAtiva"))ce("logTransportadoraAtiva").checked=true;
}
function editarTransportadoraLogistica(id){
  const t=coletaTransportadoras.find(x=>String(x.id)===String(id));if(!t)return;
  ce("logTransportadoraId").value=t.id;ce("logTransportadoraNome").value=t.nome||"";
  ce("logTransportadoraContato").value=t.contato||"";ce("logTransportadoraTelefone").value=t.telefone||"";
  ce("logTransportadoraWhatsapp").value=t.whatsapp||"";ce("logTransportadoraEmail").value=t.email||"";
  ce("logTransportadoraTipo").value=t.tipo_acompanhamento||"manual";ce("logTransportadoraObservacao").value=t.observacao||"";
  ce("logTransportadoraAtiva").checked=t.ativa!==false;
}
async function salvarTransportadoraLogistica(){
  const nome=cv("logTransportadoraNome").trim();if(!nome)return alert("Informe o nome da transportadora.");
  const id=cv("logTransportadoraId");
  const payload={nome,contato:cv("logTransportadoraContato")||null,telefone:cv("logTransportadoraTelefone")||null,whatsapp:cv("logTransportadoraWhatsapp")||null,email:cv("logTransportadoraEmail")||null,tipo_acompanhamento:cv("logTransportadoraTipo")||"manual",observacao:cv("logTransportadoraObservacao")||null,ativa:!!ce("logTransportadoraAtiva")?.checked};
  const r=id?await banco.from("frete_transportadoras").update(payload).eq("id",id):await banco.from("frete_transportadoras").insert([payload]);
  if(r.error)return alert(r.error.message);
  limparTransportadoraLogistica();await carregarTransportadorasLogistica();
}

function normalizarBuscaLogistica(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim()}
function filtrarPainelColetas(){
  const termo=normalizarBuscaLogistica(cv("buscaPainelColetas")),status=cv("filtroStatusPainelColetas");
  const linhas=[...document.querySelectorAll("#coletaPainelRodonavesTabela .linha-painel-coleta")];let n=0;
  linhas.forEach(l=>{const ok=(!termo||normalizarBuscaLogistica(l.dataset.busca).includes(termo))&&(!status||l.dataset.status===status);l.style.display=ok?"":"none";if(ok)n++});
  if(ce("resultadoBuscaPainelColetas"))ce("resultadoBuscaPainelColetas").textContent=linhas.length?`${n} de ${linhas.length} registro(s)`:"";
}
function limparBuscaPainelColetas(){if(ce("buscaPainelColetas"))ce("buscaPainelColetas").value="";if(ce("filtroStatusPainelColetas"))ce("filtroStatusPainelColetas").value="";filtrarPainelColetas()}
function filtrarRastreamentosLogistica(sentido){
  const suf=sentido==="entrada"?"Entradas":"Saidas",termo=normalizarBuscaLogistica(cv(`buscaRastreamento${suf}`)),status=cv(`filtroStatusRastreamento${suf}`);
  const tb=ce(sentido==="entrada"?"rastreamentoTabelaEntradas":"rastreamentoTabelaSaidas");if(!tb)return;
  const linhas=[...tb.querySelectorAll(".linha-rastreamento-logistica")];let n=0;
  linhas.forEach(l=>{const ok=(!termo||normalizarBuscaLogistica(l.dataset.busca).includes(termo))&&(!status||l.dataset.status===status);l.style.display=ok?"":"none";if(ok)n++});
  if(ce(`resultadoBuscaRastreamento${suf}`))ce(`resultadoBuscaRastreamento${suf}`).textContent=linhas.length?`${n} de ${linhas.length} rastreio(s)`:"";
}
function limparBuscaRastreamento(sentido){const suf=sentido==="entrada"?"Entradas":"Saidas";if(ce(`buscaRastreamento${suf}`))ce(`buscaRastreamento${suf}`).value="";if(ce(`filtroStatusRastreamento${suf}`))ce(`filtroStatusRastreamento${suf}`).value="";filtrarRastreamentosLogistica(sentido)}

/* =========================================================
   V21 — SINCRONIZAÇÃO AUTOMÁTICA DE COLETAS
   ========================================================= */
let intervaloSincronizacaoColetas=null;
let sincronizacaoColetasEmAndamento=false;
let ultimaSincronizacaoColetas=0;
const INTERVALO_SINCRONIZACAO_COLETAS=15*60*1000;

function painelColetasVisivel(){
  return ce("coletaPainelRodonaves")?.classList.contains("ativo");
}
function atualizarIndicadorSincronizacao(tipo,texto){
  const box=ce("coletaSincronizacaoStatus");
  const label=ce("coletaSincronizacaoTexto");
  if(!box||!label)return;
  box.className=`sincronizacao-status ${tipo||"aguardando"}`;
  label.textContent=texto;
}
async function sincronizarColetasAutomaticamente(forcar=false){
  if(sincronizacaoColetasEmAndamento)return;
  if(!forcar&&Date.now()-ultimaSincronizacaoColetas<15*60*1000)return;

  sincronizacaoColetasEmAndamento=true;
  atualizarIndicadorSincronizacao("processando","Consultando as coletas abertas na Rodonaves...");

  try{
    const chave=await chaveAdminColeta();
    if(!chave)throw new Error("Chave administrativa não informada.");

    let dados={};let falhaColetas=null;
    try{
      const resposta=await fetch("/api/integracoes?action=atualizar-status",{
        method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":chave}
      });
      dados=await resposta.json().catch(()=>({}));
      if(!resposta.ok)throw new Error([dados.erro,dados.diagnostico?.mensagem,dados.detalhe].filter(Boolean).join(" — ")||`HTTP ${resposta.status}`);
    }catch(e){
      // A consulta Rodonaves não pode impedir o rastreio de outras transportadoras.
      falhaColetas=e;console.warn("Coletas Rodonaves indisponíveis; consultando SSW/Accert:",e.message);
    }

    // V84: além do endpoint de coletas (Rodonaves), consulta também Correios,
    // SSW/Accert/TG, Alfa e demais integrações. Isso permite que uma ocorrência
    // "COLETA REALIZADA" do SSW atualize o painel sem depender do botão manual.
    let rastreiosGerais={};
    try{
      const rr=await fetch("/api/integracoes?action=atualizar-rastreios-geral",{
        method:"POST",
        headers:{
          "Content-Type":"application/json",
          "x-integrations-admin-key":chave
        }
      });
      rastreiosGerais=await rr.json().catch(()=>({}));
      if(!rr.ok)throw new Error(rastreiosGerais.erro||`HTTP ${rr.status}`);
    }catch(e){
      rastreiosGerais={...rastreiosGerais,erros:Math.max(1,Number(rastreiosGerais.erros||0))};
      console.warn("V84: falha na sincronização geral de rastreios:",e);
    }

    ultimaSincronizacaoColetas=Date.now();
    const hora=new Date().toLocaleTimeString("pt-BR");
    atualizarIndicadorSincronizacao(
      (falhaColetas||dados.erros||rastreiosGerais.erros)?"aviso":"sucesso",
      `Última sincronização: ${hora} — coletas: ${dados.consultadas||0} consultada(s), ${dados.alteradas||0} alterada(s); rastreios: ${(rastreiosGerais.consultados??dados.rastreios?.consultados)||0} consultado(s), ${(rastreiosGerais.atualizados??dados.rastreios?.alterados)||0} atualizado(s)${rastreiosGerais?.coletasReconciliadas?.coletas_confirmadas?`; ${rastreiosGerais.coletasReconciliadas.coletas_confirmadas} coleta(s) confirmada(s) automaticamente`:""}${rastreiosGerais?.coletasReconciliadas?.rastreios_recuperados?`; ${rastreiosGerais.coletasReconciliadas.rastreios_recuperados} rastreio(s) recuperado(s)`:""}${dados.ignoradas?`; ${dados.ignoradas} coleta(s) aguardando código`:""}${(dados.erros||rastreiosGerais.erros)?`; ${(dados.erros||0)+(rastreiosGerais.erros||0)} erro(s)`:""}`
    );
    await carregarPainelRodonaves();
  }catch(erro){
    atualizarIndicadorSincronizacao("erro",`Falha na sincronização: ${erro.message}`);
    if(forcar)alert("Não foi possível sincronizar: "+erro.message);
  }finally{
    sincronizacaoColetasEmAndamento=false;
  }
}
function iniciarSincronizacaoAutomaticaColetas(){
  pararSincronizacaoAutomaticaColetas();
  // Não executar verificação externa pesada ao entrar na tela.
  intervaloSincronizacaoColetas=setInterval(()=>{
    if(!document.hidden&&painelColetasVisivel()){
      sincronizarColetasAutomaticamente(false);
    }
  },INTERVALO_SINCRONIZACAO_COLETAS);
}
function pararSincronizacaoAutomaticaColetas(){
  if(intervaloSincronizacaoColetas){
    clearInterval(intervaloSincronizacaoColetas);
    intervaloSincronizacaoColetas=null;
  }
}
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&painelColetasVisivel()){
    sincronizarColetasAutomaticamente(false);
  }
});
window.addEventListener("focus",()=>{
  if(painelColetasVisivel()){
    sincronizarColetasAutomaticamente(false);
  }
});



function abrirImportacaoColetaExterna(){
  const box=ce("coletaImportacaoExterna");
  if(!box)return;
  box.style.display="block";
  montarOpcoesImportacaoColetaExterna();
  if(!cv("importColetaData")){
    const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
    ce("importColetaData").value=d.toISOString().slice(0,16);
  }
  box.scrollIntoView({behavior:"smooth",block:"start"});
}
function fecharImportacaoColetaExterna(){
  const box=ce("coletaImportacaoExterna");if(box)box.style.display="none";
}
function montarOpcoesImportacaoColetaExterna(){
  const tr=ce("importColetaTransportadora");
  if(tr)tr.innerHTML='<option value="">Selecione</option>'+(coletaTransportadoras||[]).map(t=>`<option value="${t.id}">${escaparHtmlEmail(t.nome||"")}</option>`).join("");
  const ex=ce("importColetaExistente");
  if(ex){
    const atuais=(coletaAgendamentos||[]).filter(a=>!["coletado","cancelado"].includes(statusColetaPainel(a)));
    ex.innerHTML='<option value="">Criar novo registro</option>'+atuais.map(a=>`<option value="${a.id}">${escaparHtmlEmail([a.cliente_nome,a.frete_transportadoras?.nome,a.protocolo_cotacao,a.codigo_coleta].filter(Boolean).join(" • "))}</option>`).join("");
  }
}
function limparImportacaoColetaExterna(){
  ["importColetaExistente","importColetaTransportadora","importColetaCliente","importColetaProtocolo","importColetaCodigo","importColetaData","importColetaVolumes","importColetaPeso","importColetaEndereco","importColetaObservacao"].forEach(id=>{if(ce(id))ce(id).value=""});
  if(ce("importColetaStatus"))ce("importColetaStatus").value="solicitado";
  if(ce("importColetaOrigem"))ce("importColetaOrigem").value="whatsapp";
  if(ce("importColetaCodigoConfirmado"))ce("importColetaCodigoConfirmado").checked=false;
}
function preencherImportacaoComRegistro(){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===cv("importColetaExistente"));
  if(!a)return;
  ce("importColetaTransportadora").value=a.transportadora_id||"";
  ce("importColetaCliente").value=a.cliente_nome||"";
  ce("importColetaProtocolo").value=a.protocolo_cotacao||"";
  ce("importColetaCodigo").value=a.codigo_coleta||a?.dados?.numero_referencia_externa||"";
  if(ce("importColetaCodigoConfirmado"))ce("importColetaCodigoConfirmado").checked=a?.dados?.codigo_coleta_validado===true;
  ce("importColetaStatus").value=statusColetaPainel(a);
  ce("importColetaVolumes").value=a.volumes||"";
  ce("importColetaPeso").value=a.peso||"";
  ce("importColetaEndereco").value=enderecoColetaPainel(a)==="Endereço vinculado ao protocolo"?"":enderecoColetaPainel(a);
  ce("importColetaObservacao").value=a.observacao||"";
  if(a.data_programada){
    const d=new Date(a.data_programada);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
    ce("importColetaData").value=d.toISOString().slice(0,16);
  }
}
function numeroImportacaoColeta(v){
  return Number(String(v||"").replace(/\./g,"").replace(",",".").replace(/[^\d.-]/g,""))||null;
}
async function salvarImportacaoColetaExterna(){
  const id=cv("importColetaExistente");
  const transportadoraId=cv("importColetaTransportadora");
  const cliente=cv("importColetaCliente").trim();
  const protocolo=cv("importColetaProtocolo").trim();
  const codigoInformado=cv("importColetaCodigo").trim();
  const codigoConfirmado=Boolean(ce("importColetaCodigoConfirmado")?.checked);
  const status=cv("importColetaStatus")||"solicitado";
  const origemExterna=cv("importColetaOrigem")||"manual";
  const endereco=cv("importColetaEndereco").trim();
  if(!transportadoraId)return alert("Selecione a transportadora.");
  if(!cliente)return alert("Informe o cliente.");
  if(!protocolo&&!codigoInformado)return alert("Informe pelo menos o protocolo ou algum número de referência.");
  if(codigoConfirmado&&codigoInformado&&protocolo&&String(codigoInformado).replace(/\D/g,"")===String(protocolo).replace(/\D/g,"")){
    const seguir=confirm("O número informado é igual ao protocolo da cotação. Normalmente o código da coleta é diferente. Deseja confirmar mesmo assim que este é o código da coleta?");
    if(!seguir)return;
  }
  const existente=id?(coletaAgendamentos||[]).find(x=>String(x.id)===String(id)):null;
  const dados={
    ...(existente?.dados||{}),
    origem_externa:origemExterna,
    importado_externo_em:new Date().toISOString(),
    endereco_coleta_externo:endereco||existente?.dados?.endereco_coleta_externo||null,
    codigo_coleta_validado:codigoConfirmado,
    numero_referencia_externa:codigoInformado||null
  };
  const dataValor=cv("importColetaData");
  const dataProgramada=dataValor?new Date(dataValor).toISOString():existente?.data_programada||null;
  const payload={
    cliente_nome:cliente,
    transportadora_id:transportadoraId,
    protocolo_cotacao:protocolo||null,
    codigo_coleta:codigoConfirmado&&codigoInformado?codigoInformado:null,
    status,
    status_api:status,
    volumes:Number(cv("importColetaVolumes"))||null,
    peso:numeroImportacaoColeta(cv("importColetaPeso")),
    data_programada:dataProgramada,
    origem:"importacao_externa",
    dados,
    observacao:cv("importColetaObservacao").trim()||null,
    atualizado_em:new Date().toISOString()
  };
  if(status==="coletado")payload.coletado_em=new Date().toISOString();
  let r;
  if(existente){
    r=await banco.from("coleta_agendamentos").update(payload).eq("id",existente.id);
  }else{
    payload.criado_por=usuarioLogado?.login||null;
    r=await banco.from("coleta_agendamentos").insert([payload]).select("id").single();
  }
  if(r.error)return alert("Não foi possível salvar: "+r.error.message);
  const novoId=existente?.id||r.data?.id;
  if(novoId){
    await registrarEventoColeta(novoId,existente?statusColetaPainel(existente):null,status,"importacao_externa",{origem:origemExterna,protocolo,codigo:codigoInformado,codigo_confirmado:codigoConfirmado});
    await criarOuVincularRastreioDaColeta(novoId,payload,origemExterna);
  }
  alert(existente?"Coleta vinculada, atualizada e preparada para rastreio.":"Coleta externa importada e preparada para rastreio.");
  limparImportacaoColetaExterna();
  fecharImportacaoColetaExterna();
  await carregarPainelRodonaves();
}



async function informarNfPainelColeta(id){
  const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id));
  if(!a)return alert("Coleta não encontrada.");

  const atual=a.numero_nf||a?.dados?.numero_nf||a?.dados?.numero_nfe||"";
  const informado=prompt(
    "Informe o número da Nota Fiscal para localizar o rastreio desta coleta:",
    atual
  );
  if(informado===null)return;

  const numeroNf=String(informado||"").trim();
  if(!numeroNf)return alert("Informe o número da Nota Fiscal.");

  try{
    const dadosAtualizados={
      ...(a.dados||{}),
      numero_nf:numeroNf,
      numero_nfe:numeroNf
    };

    const up=await banco.from("coleta_agendamentos")
      .update({
        numero_nf:numeroNf,
        dados:dadosAtualizados,
        atualizado_em:new Date().toISOString()
      })
      .eq("id",id)
      .select()
      .single();

    if(up.error)throw up.error;

    const payload={
      ...a,
      ...up.data,
      numero_nf:numeroNf,
      numero_nfe:numeroNf,
      dados:dadosAtualizados
    };

    await criarOuVincularRastreioDaColeta(
      id,
      payload,
      a?.dados?.origem_externa||a?.origem||"painel_coletas"
    );

    const existente=await localizarRastreamentoExistente({
      sentido:"saida",
      transportadoraId:a.transportadora_id,
      numeroNfe:numeroNf,
      chaveNfe:a.chave_nfe||a?.dados?.chave_nfe||a?.dados?.chave_nf||null,
      numeroCte:a.numero_cte||a?.dados?.numero_cte||null,
      protocolo:a.protocolo_rastreio||a.protocolo_cotacao||null,
      coletaAgendamentoId:id
    });

    if(!existente?.id){
      await carregarPainelRodonaves();
      return alert(
        `NF ${numeroNf} salva na coleta.\n\n`+
        "O registro de rastreio ainda não pôde ser localizado/criado."
      );
    }

    let mensagem=`NF ${numeroNf} salva e vinculada ao rastreio.`;

    if(/rodonaves/i.test(a.frete_transportadoras?.nome||"")){
      try{
        const {dados}=await consultarRastreioRodonavesRegistro(
          existente.id,
          {silencioso:true}
        );
        mensagem=
          `NF ${numeroNf} localizada na Rodonaves.\n\n`+
          `Status: ${dados.statusBruto||statusLabelRastreamento(dados.status)||"Atualizado"}`
          +(dados.previsaoEntrega
            ?`\nPrevisão: ${new Date(dados.previsaoEntrega).toLocaleDateString("pt-BR")}`
            :"");
      }catch(e){
        mensagem=
          `NF ${numeroNf} salva e vinculada.\n\n`+
          "A Rodonaves ainda não retornou um rastreio para esta NF. "+
          "Você poderá tentar novamente pelo botão Atualizar rastreio.";
        console.warn("Consulta por NF no Painel de Coletas:",e);
      }
    }

    await carregarPainelRodonaves();
    await carregarRastreamentosLogistica("saida");
    if(typeof carregarRastreamentosEntregues==="function"){
      await carregarRastreamentosEntregues();
    }

    alert(mensagem);
  }catch(e){
    alert("Não foi possível salvar/rastrear pela NF: "+(e.message||e));
  }
}

function abrirVinculoCodigoColeta(id){
  abrirImportacaoColetaExterna();
  setTimeout(()=>{
    const sel=ce("importColetaExistente");
    if(sel){
      sel.value=String(id);
      preencherImportacaoComRegistro();
      ce("importColetaCodigo")?.focus();
    }
  },50);
}


function horarioColetaSSWValidoV465(data,hora,agora=Date.now()){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data)||!/^\d{2}:\d{2}$/.test(hora))return false;
  const dt=new Date(data+"T"+hora+":00");
  return Number.isFinite(dt.getTime())&&dt.toISOString()&&dt.getTime()>agora+60000;
}
function aplicarHorarioSSWV465(data,hora){
  if(ce("coletaDataApi"))ce("coletaDataApi").value=data;
  if(ce("coletaHoraApi"))ce("coletaHoraApi").value=hora;
  const [ano,mes,dia]=data.split("-");
  const texto=data===dataHojeColeta()?"Hoje até as "+hora+" h":
    "Dia "+dia+"/"+mes+"/"+ano+" até as "+hora+" h";
  if(ce("coletaHorarioLimite"))ce("coletaHorarioLimite").value=texto;
  if(typeof atualizarPreviaColeta==="function")atualizarPreviaColeta();
}
function abrirBalaoHorarioColetaSSW(){
  return new Promise(resolve=>{
    let janela=document.getElementById("balaoHorarioColetaSSWV465");
    if(!janela){
      janela=document.createElement("dialog");
      janela.id="balaoHorarioColetaSSWV465";
      janela.setAttribute("aria-label","Escolher data e horário limite da coleta");
      janela.style.cssText="width:min(440px,calc(100vw - 32px));border:0;border-radius:18px;padding:23px 26px;box-shadow:0 20px 90px #24203e55;color:#2f2852;font-family:Segoe UI,Arial,sans-serif";
      janela.innerHTML='<form method="dialog" style="display:flex;flex-direction:column;gap:13px">'+
        '<h3 style="margin:0;color:#5a4fa3">📅 Escolher data e horário da coleta</h3>'+
        '<p style="margin:0;font-size:13px;color:#625c75">O horário informado anteriormente já passou ou precisa ser alterado. Escolha um limite futuro aceito pela transportadora.</p>'+
        '<label style="font-size:13px;font-weight:700">Data da coleta<input id="sswBalaoDataV465" type="date" required style="display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px;border:1px solid #cdc6e7;border-radius:9px"></label>'+
        '<label style="font-size:13px;font-weight:700">Horário limite<input id="sswBalaoHoraV465" type="time" required style="display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px;border:1px solid #cdc6e7;border-radius:9px"></label>'+
        '<p id="sswBalaoErroV465" role="alert" style="display:none;color:#b42318;font-size:13px;margin:0"></p>'+
        '<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">'+
        '<button type="button" data-cancelar style="border:0;border-radius:10px;padding:10px 14px;background:#eeeaf9;color:#52489a;font-weight:700">Cancelar</button>'+
        '<button type="submit" style="border:0;border-radius:10px;padding:10px 14px;background:#5a4fa3;color:#fff;font-weight:700">Aplicar horário</button></div></form>';
      document.body.append(janela);
    }
    const hoje=dataHojeColeta(),hojeHora=cv("coletaHoraApi")||"17:30";
    let dia=cv("coletaDataApi")||hoje;
    if(!horarioColetaSSWValidoV465(dia,hojeHora)){
      const d=new Date();d.setDate(d.getDate()+1);
      dia=[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
    }
    const inputData=janela.querySelector("#sswBalaoDataV465");
    const inputHora=janela.querySelector("#sswBalaoHoraV465");
    const erro=janela.querySelector("#sswBalaoErroV465");
    inputData.min=hoje;inputData.value=dia;inputHora.value=hojeHora;
    erro.style.display="none";erro.textContent="";
    let encerrado=false;
    const concluir=valor=>{
      if(encerrado)return;encerrado=true;
      janela.removeEventListener("close",onClose);
      janela.querySelector("form").removeEventListener("submit",onSubmit);
      janela.querySelector("[data-cancelar]").removeEventListener("click",onCancel);
      if(janela.open)janela.close();
      resolve(valor);
    };
    const onClose=()=>concluir(null);
    const onCancel=()=>concluir(null);
    const onSubmit=event=>{
      event.preventDefault();
      const data=inputData.value,hora=inputHora.value;
      if(!horarioColetaSSWValidoV465(data,hora)){
        erro.textContent="Escolha uma data e hora futuras (pelo menos um minuto à frente).";
        erro.style.display="block";return;
      }
      aplicarHorarioSSWV465(data,hora);
      concluir({data,hora});
    };
    janela.addEventListener("close",onClose);
    janela.querySelector("form").addEventListener("submit",onSubmit);
    janela.querySelector("[data-cancelar]").addEventListener("click",onCancel);
    janela.showModal();
  });
}

async function agendarColetaAccertSSW(){if(!conferirEnderecoRodapeColetaV575())return;
  if(!coletaEhSSW())return alert("Selecione uma transportadora com integração SSW ativa.");
  let dataHora=formatarDataHoraApiColeta();
  if(!dataHora||new Date(dataHora).getTime()<=Date.now()+60000){
    const horario=await abrirBalaoHorarioColetaSSW();
    if(!horario)return;
    dataHora=formatarDataHoraApiColeta();
  }
  if(!horarioColetaSSWValidoV465(dataHora.slice(0,10),dataHora.slice(11,16)))
    return alert("Informe uma data e hora futuras para a coleta.");
  if(!cv("coletaCepDestino"))return alert("Informe o CEP do destino.");
  if(!(numeroColetaApi(cv("coletaVolumes"))>0))return alert("Informe a quantidade de volumes.");
  if(!(numeroColetaApi(cv("coletaPeso"))>0))return alert("Informe o peso total.");
  if(!confirm(`CONFIRMAR COLETA REAL VIA SSW?\n\nCliente: ${cv("coletaRazaoDestino")}\nNF: ${cv("coletaNumeroNf")||"—"}\nVolumes: ${cv("coletaVolumes")}\nPeso: ${cv("coletaPeso")} kg\nLimite: ${new Date(dataHora).toLocaleString("pt-BR")}`))return;
  const chave=await chaveAdminColeta(); if(!chave)return;
  let id=cv("coletaAgendamentoId");
  if(!id){await salvarAgendamentoColetaSemAviso();id=cv("coletaAgendamentoId");}
  const btn=ce("btnAgendarAccertApi"); if(btn){btn.disabled=true;btn.textContent="Enviando ao SSW...";}
  const st=ce("coletaAccertResultado"); if(st)st.textContent="Enviando solicitação para o SSW...";
  try{
    const endereco=[cv("coletaEnderecoDestino"),cv("coletaNumeroDestino"),cv("coletaComplementoDestino"),cv("coletaBairroDestino"),cv("coletaCidadeDestino")].filter(Boolean).join(", ");
    const r=await fetch("/api/integracoes?action=agendar-coleta-ssw",{method:"POST",headers:{"Content-Type":"application/json","x-integrations-admin-key":chave},body:JSON.stringify({
      agendamento_id:id||null,transportadora_id:cv("coletaTransportadoraId"),convite_id:coletaConviteSSW()||null,transportadora_nome:coletaTransportadoraAtual()?.nome||"",cnpj_remetente:cv("coletaCnpjOrigem"),cnpj_destinatario:cv("coletaCnpjDestino"),numero_nf:cv("coletaNumeroNf"),tipo_pagamento:cv("coletaTipoFrete")==="FOB"?"D":"O",endereco_entrega:endereco,cep_entrega:cv("coletaCepDestino"),solicitante:cv("coletaSolicitante"),limite_coleta:dataHora,quantidade:cv("coletaVolumes"),peso:cv("coletaPeso"),observacao:cv("coletaObservacao"),valor_mercadoria:cv("coletaValorNf"),mercadoria:cv("coletaMercadoria"),cnpj_solicitante:cv("coletaCnpjOrigem"),cep_coleta:cv("coletaCepOrigem"),logradouro_coleta:cv("coletaEnderecoOrigem"),nome_remetente:cv("coletaRazaoOrigem")
    })});
    const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.erro||`HTTP ${r.status}`);
    if(st)st.textContent=`✅ Coleta criada via SSW. Nº ${d.numero_coleta||"não informado"}`;
    await carregarAgendamentosColeta();
    mostrarBalaoSistema(`Coleta ${coletaTransportadoraAtual()?.nome||"SSW"} criada`,d.numero_coleta?`Número ${d.numero_coleta}`:"SSW confirmou a solicitação");
  }catch(e){console.error("Coleta SSW",e);if(st)st.textContent="❌ "+e.message;alert(`Não foi possível criar a coleta na ${coletaTransportadoraAtual()?.nome||"transportadora"} via SSW:\n${e.message}`);}
  finally{if(btn){btn.disabled=false;btn.textContent=`Agendar via ${coletaTransportadoraAtual()?.nome||"SSW"} / SSW`;}}
}


// V52 — Linha do tempo unificada de rastreamento
function garantirModalLinhaTempoRastreio(){
  let modal=document.getElementById("modalLinhaTempoRastreio");
  if(modal)return modal;
  const style=document.createElement("style");
  style.textContent=`
    #modalLinhaTempoRastreio{position:fixed;inset:0;background:rgba(23,18,54,.58);z-index:99999;display:none;align-items:center;justify-content:center;padding:18px}
    #modalLinhaTempoRastreio.ativo{display:flex}
    .rast-timeline-card{width:min(900px,96vw);max-height:90vh;overflow:hidden;background:#fff;border-radius:20px;box-shadow:0 20px 70px rgba(0,0,0,.28);display:flex;flex-direction:column}
    .rast-timeline-topo{padding:20px 24px;border-bottom:1px solid #eee;display:flex;gap:18px;justify-content:space-between;align-items:flex-start}
    .rast-timeline-topo h2{margin:0 0 7px;font-size:23px;color:#332c63}
    .rast-timeline-meta{font-size:13px;color:#635e79;line-height:1.45}
    .rast-timeline-fechar{border:0;background:#eeeafa;color:#4f43a5;border-radius:12px;padding:9px 13px;font-weight:700;cursor:pointer}
    .rast-timeline-body{padding:22px 26px 28px;overflow:auto}
    .rast-timeline-vazio{padding:26px;text-align:center;color:#746e88;background:#faf9ff;border-radius:14px}
    .rast-timeline{position:relative;padding-left:32px}
    .rast-timeline:before{content:"";position:absolute;left:10px;top:8px;bottom:8px;width:3px;background:#ded8f7;border-radius:3px}
    .rast-evento{position:relative;padding:0 0 24px 14px}
    .rast-evento:last-child{padding-bottom:4px}
    .rast-evento:before{content:"";position:absolute;left:-27px;top:5px;width:14px;height:14px;border-radius:50%;background:#6554c0;border:4px solid #ede9ff;box-sizing:content-box}
    .rast-evento.atual:before{background:#20a864}
    .rast-evento-titulo{font-weight:800;color:#302b56;font-size:15px;margin-bottom:4px}
    .rast-evento-data{font-size:12px;color:#77718d;margin-bottom:6px}
    .rast-evento-desc{font-size:14px;color:#4d4960;line-height:1.45;white-space:pre-wrap}
    .rast-evento-local{font-size:12px;color:#5c4ec2;font-weight:700;margin-top:6px}
    .rast-evento-fonte{font-size:11px;color:#8b849d;margin-top:5px}\n    .rast-evento-detalhes{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}\n    .rast-evento-detalhe{font-size:11px;color:#5f5875;background:#f6f4fc;border:1px solid #ebe7f7;border-radius:8px;padding:5px 7px}\n    .rast-resumo-api{display:flex;gap:8px;flex-wrap:wrap;margin:-8px 0 18px}\n    .rast-resumo-api span{font-size:11px;color:#51496d;background:#f7f5fc;border:1px solid #e8e4f4;border-radius:9px;padding:6px 9px}
    .rast-timeline-aviso{margin:0 0 18px;padding:12px 14px;border-radius:12px;background:#fff4df;color:#8a5a00;font-size:13px;line-height:1.45}
    .rast-timeline-alerta-critico{background:#fff0f0;color:#a12222;border:1px solid #ffd1d1}
    .rast-timeline-alerta-parado{background:#fff8e8;color:#8a5a00;border:1px solid #ffe0a3}
    .rast-etapas-box{margin-bottom:22px;padding:16px;border:1px solid #e8e4f7;border-radius:16px;background:#fbfaff}
    .rast-etapas-titulo{font-size:14px;font-weight:800;color:#3b3468;margin-bottom:12px}
    .rast-etapas{display:flex;align-items:flex-start;gap:0;overflow-x:auto;padding:2px 2px 8px}
    .rast-etapa{min-width:118px;display:flex;flex-direction:column;align-items:center;text-align:center;position:relative;color:#8c879a;font-size:11px;font-weight:700}
    .rast-etapa:not(:last-child):after{content:"";position:absolute;top:15px;left:65%;right:-35%;height:4px;background:#dedbe7;z-index:0}
    .rast-etapa-dot{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:#eceaf1;color:#847f91;position:relative;z-index:1;margin-bottom:7px;font-size:14px}
    .rast-etapa.concluida{color:#187b4b}.rast-etapa.concluida .rast-etapa-dot{background:#20a864;color:#fff}.rast-etapa.concluida:not(:last-child):after{background:#20a864}
    .rast-etapa.atual{color:#4e3ca8}.rast-etapa.atual .rast-etapa-dot{background:#6c55d9;color:#fff;box-shadow:0 0 0 5px #eeeaff}
    .rast-rota-locais{margin-top:13px;padding-top:12px;border-top:1px dashed #ddd6f2;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    .rast-rota-chip{background:#eeeafa;color:#4d3ca1;border-radius:999px;padding:6px 9px;font-size:11px;font-weight:700}
    .rast-historico-titulo{font-size:15px;font-weight:800;color:#332c63;margin:0 0 14px}
  `;
  document.head.appendChild(style);
  modal=document.createElement("div");
  modal.id="modalLinhaTempoRastreio";
  modal.innerHTML=`<div class="rast-timeline-card"><div class="rast-timeline-topo"><div><h2 id="rastTimelineTitulo">Linha do tempo</h2><div class="rast-timeline-meta" id="rastTimelineMeta"></div></div><button class="rast-timeline-fechar" onclick="fecharLinhaTempoRastreio()">Fechar</button></div><div class="rast-timeline-body" id="rastTimelineBody"></div></div>`;
  modal.addEventListener("click",e=>{if(e.target===modal)fecharLinhaTempoRastreio();});
  document.body.appendChild(modal);
  return modal;
}
function fecharLinhaTempoRastreio(){document.getElementById("modalLinhaTempoRastreio")?.classList.remove("ativo")}
function dataEventoTimeline(v){
  if(!v)return null;
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(v))){const d=new Date(String(v)+'T12:00:00-03:00');return Number.isFinite(d.getTime())?d:null;}
  const s=String(v).trim();
  const localISO=/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(s);
  const d=/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(s)?new Date(NaN):new Date(localISO?s.replace(' ','T')+'-03:00':v);
  if(!Number.isNaN(d.getTime())&&d.getFullYear()>=2000)return d;
  const m=String(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(!m)return null;let a=Number(m[3]);if(a<100)a+=2000;
  if(a<2000)return null;
  return new Date(a+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')+'T'+String(m[4]||0).padStart(2,'0')+':'+String(m[5]||0).padStart(2,'0')+':'+String(m[6]||0).padStart(2,'0')+'-03:00');
}
function formatarDataTimelineBR(v){
  const d=dataEventoTimeline(v);
  if(d)return d.toLocaleDateString("pt-BR");
  return String(v||"—");
}
function extrairEventosTimelineGenericos(obj,fonte="API"){
  const out=[];const vistos=new Set();
  const descKeys=["descricao","descrição","description","ocorrencia","ocorrência","evento","event","status","situacao","situação","mensagem","message","detalhe","complemento","Description","Reason","StatusDescription","OccurrenceDescription"];
  const dateKeys=["data_hora_efetiva","data_hora","dataHora","data_hora_evento","dataOcorrencia","data_ocorrencia","dhEvento","data","timestamp","dtHrCriado","dt_hr_criado","created_at","DateTime","Date","OccurrenceDate","EventDate"];
  const localKeys=["cidade","local","filial","unidade","unidadeDestino","unidade_origem","cidade_evento","City","Location","Branch","UnitDestination"];
  function primeiro(o,ks){for(const k of ks){if(o&&o[k]!=null&&String(o[k]).trim()){
      if(/date|data|timestamp|created/i.test(k)&&String(o[k]).trim().startsWith('0001-'))continue;
      return o[k];
    }}return null}
  function visit(x){
    if(!x||typeof x!=="object")return;
    if(Array.isArray(x)){x.forEach(visit);return;}
    const desc=primeiro(x,descKeys),dt=primeiro(x,dateKeys);
    let local=primeiro(x,localKeys);
    if(local&&typeof local==="object"){
      local=[local?.endereco?.cidade||local?.cidade||local?.nome||local?.sigla,local?.endereco?.uf||local?.uf].filter(Boolean).join(" / ");
    }
    if(local!=null&&typeof local!=="string"&&typeof local!=="number")local="";
    if(desc&&(dt||local||x.codigo||x.tipo)){
      const titulo=String(x.ocorrencia||x.evento||x.status||x.situacao||x.tipo||x.StatusDescription||x.Reason||x.Description||desc).trim();
      const detalhe=String(x.descricao||x.description||x.complemento||x.detalhe||x.Description||x.Reason||"").trim();
      const key=[titulo,dt,local,detalhe].join("|");
      if(!vistos.has(key)){vistos.add(key);out.push({titulo,descricao:detalhe&&detalhe!==titulo?detalhe:String(desc),data:dt||null,local:local||null,unidade:primeiro(x,["unidade","filial","unidadeBraspress","nomeFilial","terminal"])||null,destino:primeiro(x,["destino","unidadeDestino","filialDestino","cidadeDestino"])||null,codigo:primeiro(x,["codigo","codigoOcorrencia","codOcorrencia","codigoEvento","EventCode","OccurrenceCode"])||null,recebedor:primeiro(x,["recebedor","nomeRecebedor","recebidoPor"])||null,documentoRecebedor:primeiro(x,["documentoRecebedor","cpfRecebedor","rgRecebedor"])||null,fonte});}
    }
    Object.values(x).forEach(visit);
  }
  visit(obj);return out;
}
function textoNormalizadoTimeline(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()}
function indiceEtapaTimeline(eventos,statusAtual){
  let idx=0;
  const textos=eventos.map(e=>textoNormalizadoTimeline(`${e.titulo||""} ${e.descricao||""}`));
  const rePostado=/objeto postado|postado apos|postado\b|recebido pelos correios|coleta realizada|carregada no veiculo|mercadoria coletada|\bcoletad[ao]\b|recebid.*transport/;
  const reTransfer=/objeto em transferencia|em transferencia|saida de unidade|transfer|em viagem|em transito|transporte entre unidades|encaminhad|deslocamento/;
  const reUnidade=/chegada.*unidade|entrada.*unidade|na filial|unidade de destino|centro de distribuicao|em tratamento|unidade de tratamento|unidade de distribuicao/;
  const reSaiu=/saiu.*para.*entrega|saida.*para.*entrega|em rota de entrega|rota de entrega|veiculo em entrega|carteiro saiu/;
  const reEntregue=/\bentregue\b|\bentregues\b|entrega finalizada|entrega efetuada|entrega realizada|mercadoria entregue|objeto entregue|ctrc entregue|baixa realizada|recebido pelo destinatario|entregue ao destinatario/;

  for(const t of textos){
    // "Etiqueta emitida" e "aguardando postagem" mantêm a etapa em 0.
    if(rePostado.test(t))idx=Math.max(idx,1);
    if(reTransfer.test(t))idx=Math.max(idx,2);
    if(reUnidade.test(t))idx=Math.max(idx,3);
    if(reSaiu.test(t))idx=Math.max(idx,4);
    if(reEntregue.test(t)&&!/nao entregue|entrega nao realizada|tentativa de entrega|previsao de entrega/.test(t))idx=Math.max(idx,5);
  }

  const st=textoNormalizadoTimeline(statusAtual).replace(/\s+/g,"_");
  if(!eventos.length){
    if(st==="entregue"||st==="recebido")idx=5;
    else if(st==="saiu_entrega")idx=4;
    else if(st==="na_filial")idx=3;
    else if(st==="em_transito")idx=2;
    else if(st==="postado")idx=1;
    else idx=0;
  }
  // Com eventos reais, eles são a fonte da verdade. Não usamos um status antigo
  // "em_transito" para avançar uma etiqueta que ainda aguarda postagem.
  return idx;
}
function detectarAlertaTimeline(eventos){
  const crit=/fiscaliz|retid|reten[cç][aã]o|barreira fiscal|sefaz|pend[eê]ncia documental|documenta[cç][aã]o|avaria|sinistro|extravio|roubo|recusa|devolu[cç][aã]o|endere[cç]o incorreto|destinat[aá]rio ausente|tentativa de entrega|imposto|tribut/;
  for(const e of eventos){const t=textoNormalizadoTimeline(`${e.titulo||""} ${e.descricao||""}`);if(crit.test(t))return e;}
  return null;
}
function diasSemMovimentoTimeline(eventos){
  const datas=eventos.map(e=>dataEventoTimeline(e.data)).filter(Boolean).sort((a,b)=>b-a);if(!datas.length)return 0;
  return Math.floor((Date.now()-datas[0].getTime())/86400000);
}
function eventosLocaisTimeline(eventos){
  const ordenados=eventos.slice().sort((a,b)=>(dataEventoTimeline(a.data)?.getTime()||0)-(dataEventoTimeline(b.data)?.getTime()||0));
  const seen=new Set(),out=[];for(const e of ordenados){const l=String(e.local||"").trim();if(l&&!seen.has(l)){seen.add(l);out.push(l)}}return out;
}
async function consultarRastreioBraspressTimeline(rastro,chave){
  const nf=String(rastro.numero_nfe||"").replace(/\D/g,"");
  if(!nf)throw new Error("NF não informada para consulta Braspress.");
  const convite=(window.integracoesTransportadoras||window.integracoesTransportadorasCache||[]).find(i=>/braspress/i.test(String(i.transportadora_nome||i.nome||"")));
  const params=new URLSearchParams({action:"consultar-rastreio-braspress",registro_id:String(rastro.id),nfe:nf});
  if(convite?.id||convite?.convite_id)params.set("convite_id",String(convite.id||convite.convite_id));
  const resp=await fetch(`/api/integracoes?${params}`,{headers:{"x-integrations-admin-key":chave}});
  const d=await resp.json().catch(()=>({}));
  if(!resp.ok)throw new Error(d.erro||`HTTP ${resp.status}`);
  return d;
}
function indiceEtapaBraspressReal(eventos,statusAtual){
  let idx=0;
  for(const e of eventos){
    const t=textoNormalizadoTimeline(`${e.titulo||""} ${e.descricao||""}`);
    if(/coleta realizada|mercadoria coletada|coletad[ao]|recebid.*braspress|recebid.*transport/.test(t))idx=Math.max(idx,1);
    if(/transferencia|transferido|saida de unidade|encaminhad.*unidade|viagem entre unidades/.test(t))idx=Math.max(idx,2);
    if(/chegada.*unidade|chegada.*destino|entrada.*unidade|unidade de destino|filial de destino|terminal de destino/.test(t))idx=Math.max(idx,3);
    if(/saiu.*entrega|saida para entrega|rota.*entrega|em entrega|veiculo.*entrega/.test(t))idx=Math.max(idx,4);
    if(/entregue|entrega realizada|mercadoria entregue|recebido pelo destinatario/.test(t))idx=Math.max(idx,5);
  }
  if(!eventos.length && textoNormalizadoTimeline(statusAtual)==="entregue")idx=5;
  return idx;
}
async function atualizarTimelineAoAbrir(rastro,nome){
  const chave=localStorage.getItem("integrations_admin_key")||sessionStorage.getItem("integrations_admin_key")||"";
  if(!chave)return null;
  // Ocorrências já consultadas há poucos minutos são exibidas direto do banco.
  const ultimaConsulta=Date.parse(rastro.consultado_api_em||"");
  if(Number.isFinite(ultimaConsulta)&&Date.now()-ultimaConsulta<5*60*1000)return null;
  try{
    if(/braspress/i.test(nome))return await consultarRastreioBraspressTimeline(rastro,chave);
    if(/rodonaves/i.test(nome))return (await consultarRastreioRodonavesRegistro(rastro.id,{chave})).dados;
    if(/correios|coreios/i.test(nome))return (await consultarRastreioCorreiosRegistro(rastro.id,{chave})).dados;
    if(rastreioDanfeV440(rastro))return null; // consulta DANFE explicitamente pelo botão, sem sobrescrever o histórico de redespacho
    if(transportadoraEhSSW(nome)||/accert|\btg\b/i.test(nome))return (await consultarRastreioSSWDiretoRegistro(rastro.id,{chave})).dados;
    if(/(^|\s)alfa(\s|$)|alfa transportes/i.test(nome))return {erroTimeline:"Consulta automática Alfa pendente de liberação da chave idr (HTTP 403). Eventos já armazenados permanecem no portal."};
    if(/(^|\s)uniao(\s|$)|união transportes/i.test(nome))return {erroTimeline:"União: integração automática pendente de API/EDI autorizada. Histórico já registrado permanece no portal."};
  }catch(e){console.warn("Timeline: consulta ao vivo indisponível",nome,e.message);return {erroTimeline:e.message};}
  return null;
}
// V415 — associação segura por documento antes do nome (hífens e pontuação não importam).
let rastClientesV415=[];
let rastClientesAtualizadosV465=0;
let rastClientesEmConsultaV465=null;
const rastDigitosV415=v=>String(v||'').replace(/\D/g,'');
const rastNomeV415=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
async function carregarClientesRastreioV415(){
  if(usuarioEhVendedoraRastreio?.()){
    rastClientesV415=(typeof emailClientes!=='undefined'?emailClientes:[])||[];
    return;
  }
  if(rastClientesV415.length&&Date.now()-rastClientesAtualizadosV465<3*60*1000)return;
  if(rastClientesEmConsultaV465)return rastClientesEmConsultaV465;
  rastClientesEmConsultaV465=(async()=>{
    const r=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').range(0,9999);
    if(!r.error){rastClientesV415=r.data||[];rastClientesAtualizadosV465=Date.now();}
    else if(!rastClientesV415.length)rastClientesV415=(typeof emailClientes!=='undefined'?emailClientes:[])||[];
  })();
  try{await rastClientesEmConsultaV465;}finally{rastClientesEmConsultaV465=null;}
}
function documentosRastreioV449(rastro){
  const agenda=(coletaAgendamentos||[]).find(a=>String(a.id)===String(rastro.coleta_agendamento_id||'')) ||
    (coletaAgendamentos||[]).find(a=>rastro.numero_nfe&&String(a.dados?.numero_nf||'')===String(rastro.numero_nfe));
  return [...new Set([rastro.cpf_cnpj,rastro.cnpj_destinatario,rastro.documento_destinatario,rastro.cnpj_destino,agenda?.dados?.cnpj_destino]
    .map(rastDigitosV415).filter(v=>v.length===11||v.length===14))];
}
function clienteDoRastreioV415(rastro){
  const clientes=rastClientesV415.length?rastClientesV415:((typeof emailClientes!=='undefined'?emailClientes:[])||[]);
  if(rastro.cliente_id){
    const c=clientes.find(c=>String(c.id)===String(rastro.cliente_id));
    if(c)return c;
    return {id:rastro.cliente_id,vendedora_id:rastro.vendedora_id||null,_pendente:true};
  }
  const docs=documentosRastreioV449(rastro);
  for(const doc of docs){
    const encontrados=clientes.filter(c=>rastDigitosV415(c.cpf_cnpj)===doc);
    if(encontrados.length===1)return encontrados[0];
  }
  const correios=/correios|coreios/i.test(rastro.frete_transportadoras?.nome||'')||/^[A-Z]{2}\\d{9}BR$/i.test(rastro.protocolo_rastreio||'');
  if(true){
    const nome=rastNomeV415(rastro.parceiro_nome);
    const encontrados=clientes.filter(c=>rastNomeV415(c.nome)===nome);
    if(nome&&encontrados.length===1)return encontrados[0];
  }
  return null;
}
async function vincularClienteRastreioPorDocumentoV449(rastro){
  await carregarClientesRastreioV415();
  const correiosSemNfe=!rastro.numero_nfe&&(/correios|coreios/i.test(rastro.frete_transportadoras?.nome||'')||/^[A-Z]{2}\\d{9}BR$/i.test(rastro.protocolo_rastreio||''));
  if(correiosSemNfe){
    const nome=rastNomeV415(rastro.parceiro_nome);
    if(!nome)throw new Error('O rastreamento dos Correios não contém nome do destinatário.');
    const encontrados=rastClientesV415.filter(c=>rastNomeV415(c.nome)===nome);
    if(encontrados.length!==1)throw new Error(encontrados.length?'Existem cadastros duplicados com esse nome. Confirme o cliente no cadastro.':'Cliente não encontrado pelo nome no cadastro.');
    const cliente=encontrados[0];
    const res=await banco.from('logistica_rastreamentos').update({cliente_id:cliente.id}).eq('id',rastro.id).select('id,cliente_id').single();
    if(res.error)throw res.error;
    rastro.cliente_id=cliente.id;
    return cliente;
  }
  const docs=documentosRastreioV449(rastro);
  if(!docs.length){
    const nome=rastNomeV415(rastro.parceiro_nome);
    let encontrados=rastClientesV415.filter(c=>nome&&rastNomeV415(c.nome)===nome);
    if(!encontrados.length&&rastro.parceiro_nome){
      const consulta=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').ilike('nome','%'+String(rastro.parceiro_nome).trim().replace(/[%_]/g,'')+'%').limit(20);
      if(consulta.error)throw consulta.error;
      encontrados=(consulta.data||[]).filter(c=>rastNomeV415(c.nome)===nome);
    }
    if(encontrados.length===1){
      const cliente=encontrados[0];
      const gravacao=await banco.from('logistica_rastreamentos').update({cliente_id:cliente.id}).eq('id',rastro.id).select('id,cliente_id').single();
      if(gravacao.error)throw gravacao.error;
      rastro.cliente_id=cliente.id;
      return cliente;
    }
    if(encontrados.length>1)throw new Error('Mais de um cliente com o mesmo nome. Selecione o cliente manualmente.');
  }
  let documento=docs.length===1?docs[0]:'';
  if(!documento){
    const digitado=prompt('Informe o CPF ou CNPJ do destinatário da NF '+(rastro.numero_nfe||'')+'. O cliente será localizado pelo documento cadastrado, sem procurar pelo nome.');
    if(digitado===null)return null;
    documento=rastDigitosV415(digitado);
  }
  if(documento.length!==11&&documento.length!==14)throw new Error('Informe um CPF com 11 dígitos ou CNPJ com 14 dígitos.');
  // Consulta direta ao cadastro, evitando depender de paginação ou da lista previamente carregada.
  const busca=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').or('cpf_cnpj.eq.'+documento+',cpf_cnpj.eq.'+documento.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'));
  if(busca.error)throw busca.error;
  let encontrados=(busca.data||[]).filter(c=>rastDigitosV415(c.cpf_cnpj)===documento);
  if(!encontrados.length)encontrados=rastClientesV415.filter(c=>rastDigitosV415(c.cpf_cnpj)===documento);
  if(encontrados.length!==1)throw new Error(encontrados.length?'Há cadastros duplicados com esse documento. Corrija os duplicados antes de vincular.':'Nenhum cliente cadastrado com esse CPF/CNPJ. Confira o documento no cadastro de clientes.');
  const cliente=encontrados[0];
  const res=await banco.from('logistica_rastreamentos').update({cliente_id:cliente.id}).eq('id',rastro.id).select('id,cliente_id').single();
  if(res.error)throw res.error;
  rastro.cliente_id=cliente.id;
  rastClientesV415=rastClientesV415.filter(c=>String(c.id)!==String(cliente.id)).concat(cliente);
  return cliente;
}
function nomeVendedoraRastreioV415(rastro){
  const c=clienteDoRastreioV415(rastro);
  if(!c&&!rastro.vendedora_id)return 'Cliente sem vínculo localizado';
  const v=(typeof emailVendedoras!=='undefined'?emailVendedoras:[]).find(v=>String(v.id)===String(rastro.vendedora_id||c?.vendedora_id||''));
  return v?.nome||'Não informada';
}
// V432: seleção explícita de cliente quando o rastreio não encontra vínculo automático.
async function selecionarClienteTimelineV432(clientes, nomeRastro){
  return new Promise(resolve=>{
    const fundo=document.createElement('div');fundo.style.cssText='position:fixed;inset:0;background:#181331a8;z-index:200001;display:flex;align-items:center;justify-content:center;padding:16px';
    const caixa=document.createElement('div');caixa.style.cssText='background:#fff;border-radius:16px;padding:22px;width:min(540px,96vw);color:#4d4694';
    const titulo=document.createElement('h3');titulo.textContent='Localizar cliente do rastreio';
    const ajuda=document.createElement('p');ajuda.textContent='Selecione o cliente correto antes de vincular a vendedora. Nenhum cliente será alterado automaticamente.';
    const busca=document.createElement('input');busca.placeholder='Pesquisar por nome, CPF ou CNPJ';busca.style.cssText='width:100%;margin:12px 0';busca.value=nomeRastro||'';
    const select=document.createElement('select');select.size=7;select.style.cssText='width:100%;min-height:140px';
    const render=()=>{const q=String(busca.value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();const dig=q.replace(/\D/g,'');const palavras=q.split(/\s+/).filter(Boolean);select.replaceChildren();for(const c of clientes.filter(c=>{const n=String(c.nome||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return !q||n.includes(q)||(palavras.length>1&&palavras.every(p=>n.includes(p)))||(dig.length>=3&&String(c.cpf_cnpj||'').replace(/\D/g,'').includes(dig));}).slice(0,100)){const op=document.createElement('option');op.value=c.id;op.textContent=(c.nome||'Sem nome')+' — '+(c.cpf_cnpj||'sem documento');select.append(op);}select.selectedIndex=-1;};
    busca.oninput=render;render();
    const acoes=document.createElement('div');acoes.style.cssText='display:flex;justify-content:flex-end;gap:8px;margin-top:14px';
    const cancelar=document.createElement('button');cancelar.className='btn roxo';cancelar.textContent='Cancelar';
    const confirmar=document.createElement('button');confirmar.className='btn verde';confirmar.textContent='Confirmar cliente';
    const finalizar=c=>{fundo.remove();resolve(c)};cancelar.onclick=()=>finalizar(null);confirmar.onclick=()=>{const c=clientes.find(c=>String(c.id)===String(select.value));if(!c)return alert('Selecione o cliente correto.');finalizar(c)};
    acoes.append(cancelar,confirmar);caixa.append(titulo,ajuda,busca,select,acoes);fundo.append(caixa);document.body.append(fundo);busca.focus();
  });
}
function previsaoRastreioV415(rastro,vivo,eventos=[]){
  const candidatos=[{valor:vivo?.previsaoEntrega||vivo?.previsao_entrega||vivo?.dataPrevisaoEntrega,origem:'Transportadora'},
    ...((vivo?.conhecimentos||[]).map(c=>({valor:c.previsaoEntrega,origem:'Transportadora'}))),
    {valor:rastro.consulta_api?.previsaoEntrega||rastro.consulta_api?.previsao_entrega,origem:'Último retorno salvo da transportadora'}];
  for(const c of candidatos){if(!c.valor)continue;const texto=String(c.valor);let data;
    if(/^\d{4}-\d{2}-\d{2}/.test(texto))data=new Date(texto.slice(0,10)+'T12:00:00');
    else if(/^\d{2}\/\d{2}\/\d{4}/.test(texto)){const [d,m,a]=texto.slice(0,10).split('/');data=new Date(`${a}-${m}-${d}T12:00:00`);}
    if(data&&!isNaN(data.getTime()))return {texto:data.toLocaleDateString('pt-BR'),origem:c.origem};
  }
  // SSW costuma informar a previsão dentro da descrição do CT-e, não em um campo dedicado.
  // Previsão não é prova de entrega e não altera a etapa de rastreamento.
  for(const e of eventos){
    const resumo=String(e.descricao||"")+" "+String(e.titulo||"");
    const m=resumo.match(/previs[aã]o de entrega\s*[:\-]?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
    if(!m)continue;
    const partes=m[1].split("/");
    const ano=partes[2].length===2?"20"+partes[2]:partes[2];
    const dt=new Date(ano+"-"+partes[1].padStart(2,"0")+"-"+partes[0].padStart(2,"0")+"T12:00:00");
    if(!Number.isNaN(dt.getTime()))return {texto:dt.toLocaleDateString("pt-BR"),origem:'Ocorrência da transportadora'};
  }
  const fallback=rastPrevisaoListaV589(rastro);if(fallback.dia)return {texto:fallback.texto,origem:'Cadastro/retorno da transportadora'};if(fallback.texto!=='Não informada')return {texto:fallback.texto,origem:'Prazo informado pela Rodonaves (não é uma data confirmada)'};
  return {texto:'Não informada pela transportadora',origem:''};
}

/* V543: ficha unificada, atualização manual e acompanhamento de coletas. */
function rastDiaV543(v){
 if(!v)return '';
 if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return String(v);
 const dt=dataEventoTimeline(v);if(!dt)return '';
 const a=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(dt);
 const x=Object.fromEntries(a.map(z=>[z.type,z.value]));return x.year+'-'+x.month+'-'+x.day;
}
function rastDataV543(v){
 if(!v)return '';
 if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return String(v).split('-').reverse().join('/');
 const d=dataEventoTimeline(v);return d?d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
}
function rastValorV543(v){
 if(v==null||v==='')return '';
 const s=String(v).replace(/R\$\s*/g,'').trim();
 if(!s)return '';
 const n=typeof v==='number'?v:Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s);
 return Number.isFinite(n)&&n>=0?n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'';
}
function rastPrimeiroV543(...vs){return vs.find(v=>typeof v==='number'||typeof v==='string'&&v.trim())??'';}
function rastDadosOcorrenciaV544(eventos){
 const dados={};
 for(const e of eventos.slice().filter(e=>e.oficial&&dataEventoTimeline(e.data)).sort((a,b)=>dataEventoTimeline(b.data)-dataEventoTimeline(a.data))){
  const t=String(e.descricao||'');
  if(!dados.peso){
   const m=t.match(/\b(\d+(?:[.,]\d+)?)\s*kg\b/i);
   if(m&&Number(m[1].replace(',','.'))>0)dados.peso=m[1].replace('.',',');
  }
  if(!dados.volumes){
   const m=t.match(/\b(\d+)\s*volumes?\b/i);
   if(m&&Number(m[1])>0)dados.volumes=m[1];
  }
  if(!dados.destino){
   const m=t.match(/\bDestino\s*:\s*([^.;\n]+?)(?=\s+Previs[aã]o\b|[.;\n]|$)/i);
   if(m)dados.destino=m[1].trim();
  }
 }
 return dados;
}
function rastLocalV543(eventos){
 return eventos.filter(e=>dataEventoTimeline(e.data)&&typeof e.local==='string'&&e.local.trim()&&!/ultima ocorrencia registrada|awb disponivel|previsao de entrega|etiqueta emitida|pre.postagem|aguardando postagem/i.test(textoNormalizadoTimeline(e.titulo+' '+e.descricao))).slice().sort((a,b)=>dataEventoTimeline(b.data)-dataEventoTimeline(a.data))[0]||null;
}
function rastDedupeV543(eventos){
 return eventos.filter(e=>{
  if(e.titulo!=='Última ocorrência registrada')return true;
  const n=v=>textoNormalizadoTimeline(v).replace(/\s+/g,' ').trim(),data=dataEventoTimeline(e.data);
  return !eventos.some(o=>{
   if(o===e||o.titulo==='Última ocorrência registrada')return false;
   const d=dataEventoTimeline(o.data),delta=d&&data?Math.abs(d-data):null;
   const base=[o.titulo,o.descricao].filter(Boolean).join(' — ');
   const textos=[o.titulo,o.descricao,base,[base,o.local].filter(Boolean).join(' — ')];
   if(!textos.some(v=>n(v)===n(e.descricao)))return false;
   if(delta===null||delta<60000)return true;
   return /SSW/i.test(o.fonte||'')&&/SSW/i.test(e.fonte||'')&&Math.abs(delta-10800000)<60000;
  });
 });
}
async function rastAgendaV543(r){
 if(!r.coleta_agendamento_id)return null;
 const local=(coletaAgendamentos||[]).find(a=>String(a.id)===String(r.coleta_agendamento_id));
 if(local)return local;
 const q=await banco.from('coleta_agendamentos').select('id,numero_nf,chave_nfe,transportadora_id,data_programada,coletado_em,dados,consulta_api,codigo_coleta').eq('id',r.coleta_agendamento_id).maybeSingle();
 return q.error?null:q.data;
}
function rastFichaV543(r,v,eventos,a,prev){
 const nome=r.frete_transportadoras?.nome||'Não informada',api=r.consulta_api||{};
 if(a&&String(a.transportadora_id)!==String(r.transportadora_id))a=null;
 const d=a?.dados||{},conhecimentos=v?.conhecimentos?.length?v.conhecimentos:api.conhecimentos;
 const k=Array.isArray(conhecimentos)&&conhecimentos.length===1?conhecimentos[0]:{};
 const loc=rastLocalV543(eventos), eventoDados=rastDadosOcorrenciaV544(eventos);
 const ev=eventos.filter(e=>dataEventoTimeline(e.data)&&/coleta realizada|mercadoria coletada|objeto postado|recebido pela transportadora|retirada realizada/i.test(textoNormalizadoTimeline(e.titulo+' '+e.descricao))&&!/nao colet|aguardando|tentativa|nao realizada/i.test(textoNormalizadoTimeline(e.titulo+' '+e.descricao))).sort((a,b)=>dataEventoTimeline(a.data)-dataEventoTimeline(b.data))[0];
 const pick=rastPrimeiroV543, money=rastValorV543, chave=String(r.chave_nfe||'').replace(/\D/g,'');
 const campos=[
 ['Transportadora',nome],['Situação registrada',statusLabelRastreamento(r.status)],
 ['NF-e',r.numero_nfe],['CT-e',r.numero_cte],['Código de rastreio',r.protocolo_rastreio],['Protocolo de coleta',a?.codigo_coleta],
 ['Última unidade registrada',loc?.local,loc?rastDataV543(loc.data)+' • '+(loc.fonte||'Ocorrência')+' • Não é GPS':'Sem unidade confirmada'],
 ['Destino cadastrado',d.cidade_destino,'Cadastro da remessa'],
 ['Destino da transportadora',pick(k.cidade&&[k.cidade,k.uf].filter(Boolean).join(' / '),eventoDados.destino),'Pode ser unidade intermediária; não substitui destino final'],
 ['Coleta efetiva / postagem',rastDataV543(a?.coletado_em||ev?.data),a?.coletado_em?'Registro de coleta':ev?'Ocorrência de coleta/postagem':'Sem confirmação'],
 ['Coleta programada',rastDataV543(a?.data_programada),'Agendamento cadastrado'],
 ['Previsão de entrega',prev.texto,prev.origem],
 ['Motorista',pick(v?.motorista?.nome,v?.nomeMotorista,api.motorista?.nome,api.nomeMotorista,a?.consulta_api?.Driver?.Name,a?.consulta_api?.driver?.name,d.nome_motorista)],
 ['Volumes cadastrados',pick(r.volumes,d.volumes),'Cadastro da remessa'],['Volumes da transportadora',pick(k.volumes,eventoDados.volumes),'Conhecimento ou ocorrência'],
 ['Peso cadastrado (kg)',pick(r.peso,d.peso),'Cadastro da remessa'],['Peso da transportadora (kg)',pick(k.peso,eventoDados.peso),'Conhecimento ou ocorrência'],
 ['Valor da NF',money(pick(r.valor_nf,d.valor_nf))],['Valor mercadoria (CT-e)',money(k.valorMercantil)],
 ['Frete informado pela API',money(pick(k.totalFrete,v?.valorFrete,api.valorFrete))],
 ['Frete negociado / cotado',money(pick(d.valor_frete_negociado,d.valor_frete))],
 ['Tipo de frete',pick(k.tipoFrete,d.tipo_frete)],['Serviço / embalagem',pick(r.tipo_objeto,api.tipoObjeto,api.descricaoServico,api.servico?.descricao,d.embalagem)],
 ['Última consulta',rastDataV543(r.consultado_api_em),r.metodo_consulta||'']];
 const e=escaparHtmlEmail;
 return '<section class="rast-etapas-box"><div class="rast-etapas-titulo">Ficha da remessa e dados fiscais</div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:9px">'+campos.map(([l,v,s])=>'<div style="padding:10px;background:white;border:1px solid #e6e0f4;border-radius:9px;overflow-wrap:anywhere"><small style="color:#706782">'+e(l)+'</small><div style="font-weight:700;color:#332c63;margin-top:4px">'+e(String(v===0?0:v||'Não informado'))+'</div>'+(s?'<small style="color:#706782">'+e(String(s))+'</small>':'')+'</div>').join('')+'</div><div style="margin-top:12px;padding:10px;background:white;border:1px solid #e6e0f4;border-radius:9px;overflow-wrap:anywhere"><b>Chave NF-e / referência XML</b><div style="font-family:monospace;margin:5px 0">'+e(chave.length===44?chave:'Não cadastrada')+'</div><small>'+(chave.length===44?'Chave fiscal disponível. Presença do XML original não verificada.':'Sem chave fiscal vinculada.')+'</small></div></section>';
}
function rastRotaV543(r){
 const n=nomeNormalizadoTransportadora(r.frete_transportadoras?.nome||'');
 const nf=String(r.numero_nfe||'').replace(/\D/g,''),chave=String(r.chave_nfe||'').replace(/\D/g,''),protocolo=String(r.protocolo_rastreio||'').trim(),cte=String(r.numero_cte||'').trim();
 if(/correios|coreios/.test(n))return {action:'consultar-rastreio-correios',codigo:/^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(protocolo||cte)?(protocolo||cte).toUpperCase():''};
 if(/rodonaves/.test(n))return nf||chave.length===44||protocolo||cte?{action:'consultar-rastreio-rodonaves',nfe:nf,chave_nfe:chave.length===44?chave:'',protocolo,cte}:null;
 if(/braspress/.test(n))return nf?{action:'consultar-rastreio-braspress',nfe:nf}:null;
 if(/(^| )alfa( |$)/.test(n))return nf&&rastreioAlfaAutorizadaV464()?{action:'consultar-rastreio-alfa',nfe:nf}:null;
 if(/(^| )uniao( |$)/.test(n))return null;
 if(chave.length===44&&rastreioDanfeV440(r))return {action:'danfe-v440'};
 if((transportadoraEhSSW(n)||chave.length===44)&&(nf||chave.length===44))return {action:'consultar-rastreio-ssw'};
 return null;
}
async function rastAtualizarFilaV543(){
 if(atualizacaoTodosRastreiosEmAndamento)return alert('Já existe atualização em andamento.');
 atualizacaoTodosRastreiosEmAndamento=true;let d;
 try{
  const admin=await chaveAdminColeta();if(!admin)return;
  d=rastDialogV542('Atualizar NFs e objetos rastreáveis');
  const bar=d.querySelector('progress'),status=d.querySelector('[data-status]');
  status.textContent='Carregando lista atual de saídas e vínculos das coletas…';
  await carregarTransportadorasRastreamentoIntegrado();
  // Não depende da lista global compartilhada com Entradas nem da busca da tela.
  const rows=await banco.from('logistica_rastreamentos').select('*,frete_transportadoras(nome)').eq('sentido','saida').order('created_at',{ascending:false}).limit(1000);
  if(rows.error)throw rows.error;
  const registros=(rows.data||[]).filter(r=>r.sentido==='saida');
  const vinculados=await rastRecuperarVendedorasV589(registros,{persistir:true});
  await carregarRastreamentosLogistica('saida');
  const ativos=(rastreamentosLogistica||[]).filter(r=>r.sentido==='saida'&&!['entregue','recebido','cancelado'].includes(r.status));
  const fila=ativos.map(r=>({r,rota:rastRotaV543(r)})),aptos=fila.filter(x=>x.rota);
  bar.max=Math.max(aptos.length,1);bar.value=0;
  let ok=0,pend=0,feitos=0,pausados=0,rodonavesPausada=false;const retornos=[],detalhes=[];
  for(const {r,rota} of aptos){
   if(!d.open)break;
   if(rota.action==='consultar-rastreio-rodonaves'&&rodonavesPausada){pausados++;detalhes.push({r,texto:'Rodonaves pausada após falha de autenticação; nenhuma nova consulta efetuada.'});bar.value=feitos+pausados;continue;}
   status.textContent='Consultando '+(feitos+pausados+1)+' de '+aptos.length+' • NF '+(r.numero_nfe||'—')+' • '+(r.frete_transportadoras?.nome||'');
   try{
    let x,confirmado=false;
    if(rota.action==='danfe-v440'){
     confirmado=await atualizarRastreioDanfeV440(r,null,{silencioso:true,recarregar:false,chaveAdmin:admin});
     x={statusBruto:confirmado?'Ocorrências gravadas pelo Tracking DANFE':'Sem ocorrência confirmada pelo Tracking DANFE'};
    }else{
     const q=new URLSearchParams({registro_id:String(r.id)});for(const [k,v] of Object.entries(rota))if(v)q.set(k,v);
     const resp=await fetch('/api/integracoes?'+q,{headers:{'x-integrations-admin-key':admin},signal:AbortSignal.timeout(45000),cache:'no-store'});
     x=await resp.json().catch(()=>({}));
     confirmado=resp.ok&&x.ok===true&&!x.semEventos&&!x.semOcorrencias&&!x.semAtualizacao&&!x.aguardandoColeta;
     if(!resp.ok&&!x.erro)x.erro='HTTP '+resp.status;
     if(rota.action==='consultar-rastreio-rodonaves'&&!resp.ok&&rastPausarRodonavesV601(x,resp.status))rodonavesPausada=true;
    }
    if(confirmado)ok++;else{pend++;retornos.push({id:r.id,transportadora:r.frete_transportadoras?.nome,ok:false,erro:x.erro||x.statusBruto||'Sem nova ocorrência confirmada',sugestaoTransportadora:x.sugestaoTransportadora||null});}
    detalhes.push({r,texto:confirmado?'Retorno confirmado: '+(x.statusBruto||x.status||'consulta concluída'):(x.erro||x.motivo||x.statusBruto||'Sem nova ocorrência confirmada')});
   }catch(e){pend++;retornos.push({id:r.id,transportadora:r.frete_transportadoras?.nome,ok:false,erro:e.message});detalhes.push({r,texto:'Falha: '+e.message});}
   feitos++;bar.value=feitos+pausados;
  }
  await carregarRastreamentosLogistica('saida');await carregarRastreamentosEntregues();
  if(d.open){
   status.textContent=feitos+' de '+aptos.length+' consultas executadas • '+ok+' com retorno útil • '+pend+' pendentes • '+pausados+' pausadas após falha de autenticação Rodonaves • '+(fila.length-aptos.length)+' sem rota/identificador • '+vinculados.vinculados+' vínculo(s) recuperado(s) • '+vinculados.erros+' falha(s) de vínculo.';
   for(const {r} of fila.filter(x=>!x.rota)){retornos.push({id:r.id,transportadora:r.frete_transportadoras?.nome,ok:false,erro:'Sem integração ou identificador disponível para consulta automática.'});detalhes.push({r,texto:'Sem rota ou identificador disponível'});}
   await rastMostrarSugestoesV542(d,ativos,retornos,'Resultado das consultas manuais');
   const area=d.querySelector('[data-lista]'),h=document.createElement('h3');h.textContent='Resultado individual das remessas';area.append(h);
   for(const item of detalhes){const p=document.createElement('p');p.textContent=(item.r.frete_transportadoras?.nome||'—')+' • NF '+(item.r.numero_nfe||'—')+' • '+item.texto;area.append(p);}
   if(!aptos.length)bar.value=1;
  }
 }catch(e){if(d?.open)d.querySelector('[data-status]').textContent='Falha: '+e.message;else alert(e.message);}
 finally{atualizacaoTodosRastreiosEmAndamento=false;}
}

function rastSituacaoColetaV543(a,day,x){
 const st=statusColetaPainel(a);
 if(['cancelado','cancelamento_solicitado','nao_coletada'].includes(st))return statusLabelColeta(st)+' • Registro do portal';
 if(st==='coletado'||a.coletado_em)return 'Coletada • Retirada registrada no portal';
 if(x?.erro)return 'Consulta não confirmada • '+x.erro;
 if(x){
  const bruto=textoNormalizadoTimeline(x.status_bruto);
  if(/nao colet|nao realizada|cancel|insucesso/.test(bruto))return 'Não confirmada / cancelada • '+x.status_bruto;
  if(x.status==='coletado')return 'Coletada segundo API • '+x.status_bruto;
  if(x.status==='em_coleta')return 'Em rota de coleta segundo API • '+x.status_bruto+' • horário não garantido';
  if(x.status==='confirmado'&&/programad|agendad|confirmad/.test(bruto))return 'Agendamento confirmado pela API • '+x.status_bruto+' • inclusão na rota diária não comprovada separadamente';
  return 'Solicitação localizada na API • '+(x.status_bruto||'Programação não confirmada');
 }
 return 'Prevista no portal — programação externa não confirmada';
}
function agruparProgramacoesV545(rows,agendamentos,dia){
 const grupos=new Map();
 for(const it of rows||[]){
  if(!/^SC\d{12,24}$/.test(it.protocolo||'')||!/^\d{4}-\d{2}-\d{2}$/.test(it.dia||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(it.horarioInicio||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(it.horarioFim||'')||it.horarioInicio>it.horarioFim)continue;
  if(!grupos.has(it.protocolo))grupos.set(it.protocolo,[]);
  grupos.get(it.protocolo).push(it);
 }
 const saida=[];
 for(const [protocolo,items] of grupos){
  const vinculos=(agendamentos||[]).filter(a=>/braspress/i.test(a.transportadora||'')&&String(a.protocolo||'').trim().toUpperCase()===protocolo);
  if(!items.some(x=>x.dia===dia)&&!vinculos.some(a=>a.dia===dia))continue;
  const key=x=>[x.dia,x.horarioInicio,x.horarioFim].join('|');
  const ts=x=>Date.parse(x.recebidoEm||'');
  const distintas=new Set(items.map(key));
  const ordenavel=items.every(x=>Number.isFinite(ts(x)))&&!items.some((x,i)=>items.some((y,j)=>j>i&&ts(x)===ts(y)&&key(x)!==key(y)));
  const ordered=items.slice().sort((a,b)=>ts(a)-ts(b));
  const historico=[];
  for(const item of ordered){if(!historico.length||key(historico[historico.length-1])!==key(item))historico.push(item);}
  const atual=ordenavel?historico[historico.length-1]:distintas.size===1?items[0]:null;
  saida.push({protocolo,vinculos,ordenavel,atual,historico,alterada:ordenavel&&distintas.size>1,conflito:!ordenavel&&distintas.size>1});
 }
 return saida.sort((a,b)=>a.protocolo.localeCompare(b.protocolo));
}
async function rastProgramacaoV543(){
 const d=rastDialogV542('Acompanhamento de coletas do dia'),area=d.querySelector('[data-lista]'),status=d.querySelector('[data-status]'),bar=d.querySelector('progress');
 status.textContent='Carregando agendamentos cadastrados...';bar.removeAttribute('value');
 try{await carregarAgendamentosColeta();}catch(e){status.textContent='Falha: '+e.message;bar.value=0;return;}
 const filtro=document.createElement('input');filtro.type='date';filtro.value=rastDiaV543(new Date());
 const btn=document.createElement('button');btn.className='btn azul';btn.type='button';btn.textContent='Verificar programação na API';
 const topo=document.createElement('div');topo.style.cssText='display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0';topo.append(filtro,btn);
 const gmailBtn=document.createElement('button');gmailBtn.className='btn azul';gmailBtn.type='button';gmailBtn.textContent='Verificar programação e reagendamento (Gmail)';topo.append(gmailBtn);
 const gmailArea=document.createElement('div');gmailArea.style.cssText='white-space:pre-line;padding:8px;color:#554b80';
 const lista=document.createElement('div');area.append(topo,gmailArea,lista);
 let resultados=new Map();
 gmailBtn.onclick=async()=>{
  gmailBtn.disabled=true;btn.disabled=true;filtro.disabled=true;gmailArea.textContent='Consultando mensagens de programação Braspress…';
  try{
   const admin=await chaveAdminColeta();if(!admin){gmailArea.textContent='Consulta não autorizada.';return;}
   const dia=filtro.value;
   const resp=await fetch('/api/integracoes?action=descobrir-entradas-gmail',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':admin},body:JSON.stringify({programacaoBraspress:true,historicoProgramacao:true,dia})});
   const x=await resp.json().catch(()=>({}));if(!resp.ok||x.ok!==true)throw Error(x.erro||'Consulta indisponível');
   const todos=(coletaAgendamentos||[]).filter(a=>!coletaEhRascunhoVazio(a)&&a.status!=='rascunho').map(a=>({transportadora:a.frete_transportadoras?.nome,protocolo:a.codigo_coleta,dia:rastDiaV543(a.data_programada),cliente:a.cliente_nome,status:statusColetaPainel(a)}));
   const grupos=agruparProgramacoesV545(x.resultados,todos,dia);
   gmailArea.replaceChildren();
   const intro=document.createElement('p');intro.textContent=grupos.length+' protocolo(s) • '+grupos.filter(g=>g.alterada).length+' com programação alterada nas mensagens • últimos 30 dias, até 30 e-mails'+(x.parcial?' • consulta parcial; podem existir mensagens posteriores':'');gmailArea.append(intro);
   const fmt=it=>it.dia.split('-').reverse().join('/')+' • '+it.horarioInicio+' às '+it.horarioFim;
   for(const grupo of grupos){
    const box=document.createElement('div');box.style.cssText='border:1px solid #dcd3ef;border-radius:10px;padding:12px;margin:8px 0;background:#faf8fe';
    const title=document.createElement('strong');title.textContent='BRASPRESS • '+grupo.protocolo;box.append(title);
    const st=document.createElement('p');st.style.fontWeight='bold';st.style.color=grupo.conflito?'#946200':grupo.alterada?'#23653f':'#554b80';
    st.textContent=grupo.conflito?'Programações divergentes — ordem não confirmada':grupo.alterada?'Reagendamento indicado por e-mails da transportadora':'Programação informada pela transportadora (e-mail)';
    box.append(st);
    if(grupo.atual){const atual=document.createElement('p');atual.textContent='Última programação localizada: '+fmt(grupo.atual)+(x.parcial?' (consulta parcial)':'');box.append(atual);}
    const link=document.createElement('p');link.textContent=grupo.vinculos.length===1?'Vínculo pelo protocolo: '+(grupo.vinculos[0].cliente||'coleta cadastrada')+' • Data no portal: '+(grupo.vinculos[0].dia||'não informada')+' • '+statusLabelColeta(grupo.vinculos[0].status):grupo.vinculos.length>1?'Vínculo ambíguo — conferir':'Sem vínculo exato no portal';box.append(link);
    if(grupo.atual&&grupo.vinculos.length===1&&grupo.vinculos[0].dia&&grupo.vinculos[0].dia!==grupo.atual.dia){const aviso=document.createElement('p');aviso.textContent='A data informada por e-mail diverge do cadastro. Conferir antes de atualizar.';box.append(aviso);}
    const hist=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Histórico de programações localizadas ('+grupo.historico.length+')';hist.append(summary);
    for(const item of grupo.historico){const p=document.createElement('p');p.textContent=fmt(item)+' | Recebido: '+(item.recebidoEm?rastDataV543(item.recebidoEm):'data não informada');hist.append(p);}box.append(hist);gmailArea.append(box);
   }
   const rodape=document.createElement('small');rodape.textContent='Somente leitura. Não altera agendamentos, não solicita coleta e não comprova retirada. Ausência de nova mensagem não comprova ausência de reagendamento.';gmailArea.append(rodape);
  }catch(e){gmailArea.textContent='Gmail: '+e.message;}finally{gmailBtn.disabled=false;btn.disabled=false;filtro.disabled=false;}
 };
 const registros=()=> (coletaAgendamentos||[]).filter(a=>!coletaEhRascunhoVazio(a)&&a.status!=='rascunho'&&!a.dados?.arquivado_painel&&rastDiaV543(a.data_programada)===filtro.value);
 const render=()=>{
  lista.replaceChildren();const rows=registros();
  status.textContent=rows.length+' coleta(s) com data cadastrada para o dia. Coletas sem data não incluídas.';
  for(const a of rows){
   const box=document.createElement('div');box.style.cssText='border:1px solid #e0d8f0;border-radius:10px;padding:12px;margin:8px 0';
   const title=document.createElement('strong');title.textContent=(a.frete_transportadoras?.nome||'Transportadora')+' • '+(a.cliente_nome||'Cliente')+' • NF '+(a.numero_nf||a.dados?.numero_nf||'—');
   const p=document.createElement('p');p.textContent=rastSituacaoColetaV543(a,filtro.value,resultados.get(a.id));
   const meta=document.createElement('small');meta.textContent='Programada: '+rastDataV543(a.data_programada)+' | Código coleta: '+(a.codigo_coleta||'não informado')+' | '+(a.dados?.horario_limite||'Horário não informado');
   box.append(title,p,meta);lista.append(box);
  }
  if(!rows.length)lista.textContent='Nenhuma coleta com data cadastrada para esse dia.';
 };
 filtro.onchange=()=>{resultados=new Map();gmailArea.textContent='';render();};bar.max=1;bar.value=1;render();
 btn.onclick=async()=>{
  btn.disabled=true;gmailBtn.disabled=true;filtro.disabled=true;
  try{
   const admin=await chaveAdminColeta();if(!admin)return;
   const rows=registros().filter(a=>/rodonaves/i.test(a.frete_transportadoras?.nome||'')&&codigoColetaPodeConsultar(a)&&!['coletado','cancelado','cancelamento_solicitado','nao_coletada'].includes(statusColetaPainel(a)));
   bar.max=Math.max(rows.length,1);bar.value=0;
   for(const a of rows){
    if(!d.open)break;status.textContent='Consultando coleta '+a.codigo_coleta+' • '+(bar.value+1)+'/'+rows.length;
    try{
     const r=await fetch('/api/integracoes?'+new URLSearchParams({action:'consultar-coleta-rodonaves',id:String(a.codigo_coleta)}),{headers:{'x-integrations-admin-key':admin}});
     const x=await r.json().catch(()=>({}));resultados.set(a.id,r.ok&&x.ok!==false?x:{erro:x.erro||'HTTP '+r.status});
    }catch(e){resultados.set(a.id,{erro:e.message});}bar.value++;
   }
   if(!rows.length)bar.value=1;render();status.textContent+=' '+rows.length+' coleta(s) Rodonaves elegível(is); demais dependem de integração ou confirmação externa.';
  }catch(e){status.textContent='Falha: '+e.message;}finally{btn.disabled=false;gmailBtn.disabled=false;filtro.disabled=false;}
 };
}

async function abrirLinhaTempoRastreio(id,{resultado=null}={}){
  const modal=garantirModalLinhaTempoRastreio();modal.classList.add("ativo");
  const body=document.getElementById("rastTimelineBody");body.innerHTML='<div class="rast-timeline-vazio">Buscando histórico completo na transportadora…</div>';
  try{
    let rastro=await obterRastreamentoPorId(id);if(!rastro)throw new Error("Rastreio não encontrado.");
    const nome=rastro.frete_transportadoras?.nome||"Transportadora";
    document.getElementById("rastTimelineTitulo").textContent=rastro.parceiro_nome||"Linha do tempo do rastreio";
    document.getElementById("rastTimelineMeta").innerHTML=`${escaparHtmlEmail(nome)} &nbsp;•&nbsp; NF ${escaparHtmlEmail(rastro.numero_nfe||"—")} &nbsp;•&nbsp; ${escaparHtmlEmail(rastro.protocolo_rastreio||rastro.numero_cte||"sem protocolo")}`;
    // V415: identifica por CPF/CNPJ quando disponível, com fallback para nome sem pontuação.
    await carregarClientesRastreioV415();
    if(typeof carregarVendedorasEmail==='function'&&(typeof emailVendedoras==='undefined'||!emailVendedoras.length))await carregarVendedorasEmail();
    let clienteVend=clienteDoRastreioV415(rastro);
    // O vínculo persistido tem prioridade sobre listas locais incompletas ou desatualizadas.
    if(rastro.cliente_id){
      const consulta=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').eq('id',rastro.cliente_id).maybeSingle();
      if(!consulta.error&&consulta.data)clienteVend=consulta.data;
    }
    const linha=document.createElement('div');linha.style.cssText='margin-top:8px;font-weight:600';
    const atualizarLinha=()=>{
      const vend=(typeof emailVendedoras!=='undefined'?emailVendedoras:[]).find(v=>String(v.id)===String(rastro.vendedora_id||clienteVend?.vendedora_id||''));
      const nomeVendedora=vend?.nome||((rastro.vendedora_id||clienteVend?.vendedora_id)?'Vendedora vinculada (carregando nome)':'Não informada');
      linha.replaceChildren();
      linha.append(document.createTextNode('👩‍💼 Vendedora responsável: '+nomeVendedora));
      if(usuarioEhVendedoraRastreio?.())return;
      const procurar=document.createElement('button');procurar.className='btn';procurar.style.cssText='margin-left:10px;background:#24212e;color:white';
      procurar.textContent='Localizar por CPF/CNPJ';
      procurar.onclick=async()=>{
        procurar.disabled=true;
        try{
          await carregarClientesRastreioV415();
          const clientes=rastClientesV415.length?rastClientesV415:((typeof emailClientes!=='undefined'?emailClientes:[])||[]);
          const escolhido=await vincularClienteRastreioPorDocumentoV449(rastro);
          if(!escolhido)return;
          clienteVend=escolhido;
          atualizarLinha();
        }catch(e){alert('Não foi possível vincular o cliente: '+e.message)}
        finally{procurar.disabled=false;}
      };
      linha.append(procurar);
      const botao=document.createElement('button');botao.className='btn azul';botao.style.marginLeft='10px';
      botao.textContent=vend?'Editar vendedora':'Vincular vendedora';
      botao.onclick=async()=>{
        if(botao.disabled)return;
        botao.disabled=true;
        try{
          if(typeof selecionarVendedoraSofisticatto!=='function')throw new Error('Seleção de vendedoras indisponível.');
          const vid=await selecionarVendedoraSofisticatto('Vendedora do cliente '+(clienteVend?.nome||rastro.parceiro_nome));
          if(!vid)return;
          const gravacao=await banco.from('logistica_rastreamentos').update({vendedora_id:vid}).eq('id',rastro.id).select('id,vendedora_id').single();
          if(gravacao.error)throw gravacao.error;
          rastro.vendedora_id=gravacao.data.vendedora_id;
          if(clienteVend?.id&&!clienteVend._pendente){
            const res=await banco.from('email_clientes').update({vendedora_id:vid}).eq('id',clienteVend.id).select('id,nome,cpf_cnpj,vendedora_id').single();
            if(res.error){console.warn('Vendedora salva no rastreio, mas não no cadastro:',res.error);alert('Vendedora salva no rastreio. Não foi possível atualizar o cadastro do cliente.');}
            else {clienteVend=res.data;rastClientesV415=rastClientesV415.map(c=>String(c.id)===String(clienteVend.id)?clienteVend:c);}
          }
          if(typeof emailVendedoras!=='undefined'&&!emailVendedoras.some(v=>String(v.id)===String(vid))){
            const vr=await banco.from('email_vendedoras').select('id,nome').eq('id',vid).maybeSingle();
            if(!vr.error&&vr.data)emailVendedoras.push(vr.data);
          }
          atualizarLinha();
        }catch(e){alert('Não foi possível vincular a vendedora: '+e.message)}
        finally{botao.disabled=false;}
      };
      linha.append(botao);
    };
    atualizarLinha();document.getElementById('rastTimelineMeta').append(linha);
    if((rastro.vendedora_id||clienteVend?.vendedora_id)&&!((typeof emailVendedoras!=='undefined'?emailVendedoras:[])||[]).some(v=>String(v.id)===String(rastro.vendedora_id||clienteVend?.vendedora_id))){
      const vr=await banco.from('email_vendedoras').select('id,nome').eq('id',rastro.vendedora_id||clienteVend?.vendedora_id).maybeSingle();
      if(!vr.error&&vr.data){if(typeof emailVendedoras!=='undefined')emailVendedoras.push(vr.data);atualizarLinha();}
    }

    let eventos=[];let avisoAoVivo="";
    const vivo=resultado||await atualizarTimelineAoAbrir(rastro,nome);
    if(vivo?.erroTimeline)avisoAoVivo=vivo.erroTimeline;
    if(Array.isArray(vivo?.eventos))for(const e of vivo.eventos)eventos.push({...e,fonte:vivo.metodoConsulta||rastro.metodo_consulta||"API da transportadora",oficial:/correios/i.test(nome)});
    const braspressOficial=/braspress/i.test(nome)&&eventos.some(e=>e.oficial||/Braspress/i.test(String(e.fonte||'')));
    if(vivo?.dados && !braspressOficial && !(/correios|coreios/i.test(nome)&&Array.isArray(vivo?.eventos)&&vivo.eventos.length))eventos.push(...extrairEventosTimelineGenericos(vivo.dados,vivo.metodoConsulta||rastro.metodo_consulta||"API da transportadora"));
    rastro=await obterRastreamentoPorId(id)||rastro;
    if(rastro.consulta_api && !braspressOficial && !(/correios|coreios/i.test(nome)&&eventos.some(e=>e.oficial))) {
      const eventosSalvos=/correios|coreios/i.test(nome)?eventosCorreiosTimelineV594(rastro.consulta_api):/SSW/i.test(rastro.metodo_consulta||"")&&Array.isArray(rastro.consulta_api?._portalSSW?.eventos)?rastro.consulta_api._portalSSW.eventos:/braspress/i.test(nome)&&Array.isArray(rastro.consulta_api?.eventos)?rastro.consulta_api.eventos:[];
      if(eventosSalvos.length)eventos.push(...eventosSalvos.map(e=>({...e,fonte:rastro.metodo_consulta||"API da transportadora",oficial:true})));
      else eventos.push(...extrairEventosTimelineGenericos(rastro.consulta_api,rastro.metodo_consulta||"API da transportadora"));
    }
    if(transportadoraEhSSW(nome)||/accert|\btg\b/i.test(nome)){
      let q=banco.from("ssw_ocorrencias_recebidas").select("*").order("data_hora_evento",{ascending:false,nullsFirst:false}).limit(150);
      const chaveSSW=String(rastro.chave_nfe||"").replace(/\D/g,"");
      const rr=chaveSSW.length===44?await q.eq("chave_nfe",chaveSSW):{data:[]};if(!rr.error)for(const o of (rr.data||[]).filter(o=>nomeNormalizadoTransportadora(o.transportadora_nome)===nomeNormalizadoTransportadora(nome)))eventos.push({titulo:o.descricao||o.codigo_ocorrencia?String(o.descricao||`Ocorrência ${o.codigo_ocorrencia}`):"Ocorrência SSW",descricao:[o.descricao,o.complemento].filter(Boolean).join(" — "),data:o.data_hora_evento||o.processado_em||o.created_at,local:o.cidade||o.filial||null,fonte:"SSW — ocorrência recebida"});
    }
    if(rastro.ultima_ocorrencia && !(/correios|coreios/i.test(nome)&&eventos.some(e=>e.oficial)))eventos.push({titulo:"Última ocorrência registrada",descricao:rastro.ultima_ocorrencia,data:rastro.ultima_ocorrencia_em||rastro.atualizado_em,local:null,fonte:rastro.metodo_consulta||"Portal Sofisticatto"});
    const map=new Map();
    for(const e of eventos){
      const dt=dataEventoTimeline(e.data);
      const minuto=dt?Math.floor(dt.getTime()/60000):String(e.data||"");
      const titulo=textoNormalizadoTimeline(e.titulo).replace(/\s+/g," ").trim();
      const desc=textoNormalizadoTimeline(e.descricao).replace(/\s+/g," ").trim();
      const k=[titulo,desc,minuto].join("|");
      const anterior=map.get(k);
      if(!anterior){
        map.set(k,e);
      }else{
        // Mantém a ocorrência mais rica, sem mostrar duas linhas porque uma fonte
        // trouxe "GOIANIA / GO" e outra "GOIANIA / GO • GYN".
        const score=x=>(String(x.local||"").length)+(String(x.descricao||"").length)+(String(x.fonte||"").includes("Tracking")?5:0);
        if(score(e)>score(anterior))map.set(k,e);
      }
    }
    eventos=[...map.values()].filter(e=>!(/^\d{1,4}$/.test(String(e.titulo||"").trim()) && String(e.descricao||"").trim())).sort((a,b)=>(dataEventoTimeline(b.data)?.getTime()||0)-(dataEventoTimeline(a.data)?.getTime()||0));
    eventos=rastDedupeV543(eventos);
    const etapas=["Pedido/coleta","Coletada","Em transferência","Unidade de destino","Saiu para entrega","Entregue"];
    const redespacho=estadoRedespachoV523(rastro,eventos);
    if(redespacho){etapas.splice(0,etapas.length,'Pedido/coleta','Coletada','Em transferência','Entregue à parceira','Transporte final','Recebida na Sofisticatto');}
    const ehCorreiosV594=/correios|coreios/i.test(nome);
    if(ehCorreiosV594&&!redespacho)etapas.splice(0,etapas.length,'Etiqueta emitida','Postado','Em transferência','Unidade de destino','Saiu para entrega','Entregue');
    let atual=redespacho?3:/braspress/i.test(nome)?indiceEtapaBraspressReal(eventos,rastro.status):ehCorreiosV594?indiceCorreiosV594(eventos,rastro.status):indiceEtapaTimeline(eventos,rastro.status);
    if(!redespacho&&!/braspress|correios|coreios/i.test(nome)&&rastMarcoDocumentoV590(eventos)){
      etapas.splice(1,0,'CT-e emitido');atual=atual>0?atual+1:1;
    }
    const locais=eventosLocaisTimeline(eventos);
    const incidente=detectarAlertaTimeline(eventos);
    const dias=diasSemMovimentoTimeline(eventos);
    let alertas="";
    if(incidente)alertas+=`<div class="rast-timeline-aviso rast-timeline-alerta-critico"><b>⚠ Atenção nesta carga</b><br>${escaparHtmlEmail(incidente.titulo||"Ocorrência")}${incidente.descricao?` — ${escaparHtmlEmail(incidente.descricao)}`:""}${incidente.local?`<br>📍 ${escaparHtmlEmail(incidente.local)}`:""}</div>`;
    if(dias>=3&&atual<etapas.length-1)alertas+=`<div class="rast-timeline-aviso rast-timeline-alerta-parado"><b>⏱ Sem nova movimentação há ${dias} dia(s).</b><br>Vale acompanhar a próxima atualização da transportadora.</div>`;
    if(rastro.sincronizacao_erro&&!incidente)alertas+=`<div class="rast-timeline-aviso">⚠ ${escaparHtmlEmail(resumirErroRodoV595(rastro.sincronizacao_erro))}</div>`;
    if(avisoAoVivo&&!eventos.length)alertas+=`<div class="rast-timeline-aviso">⚠ Consulta ao vivo: ${escaparHtmlEmail(avisoAoVivo)}</div>`;
    const prevV415=redespacho?{texto:'Pendente de confirmação da transportadora de redespacho',origem:''}:previsaoRastreioV415(rastro,vivo,eventos);
    const pm=String(prevV415.texto||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(pm&&atual<etapas.length-1&&pm[3]+'-'+pm[2]+'-'+pm[1]<rastDiaV543(new Date()))alertas+='<div class="rast-timeline-aviso rast-timeline-alerta-parado"><b>Previsão de entrega vencida.</b> Sem confirmação de entrega no rastreio; verificar com a transportadora.</div>';
    if(redespacho)alertas+='<div class="rast-timeline-aviso"><b>Redespacho: entrega intermediária, não recebimento final.</b><br>Transportadora cadastrada: '+escaparHtmlEmail(redespacho.parceiro)+'<br>Continue acompanhando o segundo trecho. <button class="btn azul" type="button" id="rastConsultarRedespachoV523">Consultar segunda etapa / CT-e</button><div id="rastResultadoRedespachoV523" aria-live="polite"></div></div>';
    const agendaV543=await rastAgendaV543(rastro).catch(()=>null);
    const previsaoHtmlV415=rastFichaV543(rastro,vivo,eventos,agendaV543,prevV415);
    const etapasHtml=`<div class="rast-etapas-box"><div class="rast-etapas-titulo">Etapas da entrega <small style="font-weight:500;color:#77718d">(situação cadastrada e ocorrências disponíveis)</small></div><div class="rast-etapas">${etapas.map((x,i)=>`<div class="rast-etapa ${i<atual?'concluida':i===atual?'atual':''}"><div class="rast-etapa-dot">${i<atual?'✓':i===atual?'●':i+1}</div><div>${x}</div></div>`).join("")}</div>${locais.length?`<div class="rast-rota-locais"><b style="font-size:11px;color:#655f77">Locais registrados:</b>${locais.map(l=>`<span class="rast-rota-chip">📍 ${escaparHtmlEmail(l)}</span>`).join("")}</div>`:""}</div>`;
    if(!eventos.length){
      body.innerHTML=alertas+previsaoHtmlV415+etapasHtml+
        '<div class="rast-timeline-vazio"><b>Sem ocorrências confirmadas pela transportadora.</b><p>'+
        (rastro.chave_nfe?'A chave NF-e está cadastrada para consulta.':'Confira os identificadores da remessa para solicitar o rastreamento.')+
        '</p></div>';return;
    }
    const oficiais=eventos.filter(e=>e.oficial).length;
    const resumo=/correios|coreios|braspress|rodonaves|sigmalog|transpress/i.test(nome)?`<div class="rast-resumo-api"><span>📦 ${oficiais||eventos.length} ocorrência(s) detalhada(s)</span><span>🔄 Última consulta: ${escaparHtmlEmail(rastDataV543(rastro.consultado_api_em)||'Não informada')}</span></div>`:"";
    const conhecimentosBraspress=/braspress/i.test(nome)&&Array.isArray(vivo?.conhecimentos)?vivo.conhecimentos:[];
    const detalhesBraspress=conhecimentosBraspress.length?`<div class="rast-etapas-box" style="margin-top:12px"><div class="rast-etapas-titulo">Dados do conhecimento Braspress</div>${conhecimentosBraspress.map(c=>`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 14px;font-size:12px;line-height:1.45"><div><b>Conhecimento/AWB:</b> ${escaparHtmlEmail(c.numero||"—")}</div><div><b>Status:</b> ${escaparHtmlEmail(c.status||"—")}</div><div><b>Origem:</b> ${escaparHtmlEmail(c.origem||[c.cidadeColeta,c.ufColeta].filter(Boolean).join(" / ")||"—")}</div><div><b>Destino:</b> ${escaparHtmlEmail([c.cidade,c.uf].filter(Boolean).join(" / ")||"—")}</div><div><b>Emissão:</b> ${escaparHtmlEmail(c.emissao||"—")}</div><div><b>Previsão:</b> ${escaparHtmlEmail(c.previsaoEntrega||"—")}</div><div><b>Volumes:</b> ${escaparHtmlEmail(c.volumes??"—")}</div><div><b>Peso:</b> ${escaparHtmlEmail(c.peso??"—")}</div><div><b>Valor mercadoria:</b> ${escaparHtmlEmail(c.valorMercantil??"—")}</div><div><b>Frete:</b> ${escaparHtmlEmail(c.totalFrete??"—")}</div><div><b>Última ocorrência:</b> ${escaparHtmlEmail(c.ultimaOcorrencia||"—")}</div><div><b>Data ocorrência:</b> ${escaparHtmlEmail(c.dataOcorrencia||"—")}</div></div>`).join("")}</div>`:"";
    body.innerHTML=alertas+previsaoHtmlV415+etapasHtml+resumo+detalhesBraspress+`<div class="rast-historico-titulo">Histórico completo das ocorrências (${eventos.length})</div><div class="rast-timeline">${eventos.map((e,i)=>{const detalhes=[];if(e.unidade)detalhes.push(`🏤 Unidade: ${escaparHtmlEmail(e.unidade)}`);if(e.destino)detalhes.push(`➡ Destino: ${escaparHtmlEmail(e.destino)}`);if(e.codigo)detalhes.push(`Código: ${escaparHtmlEmail(e.codigo)}`);if(e.recebedor)detalhes.push(`👤 Recebedor: ${escaparHtmlEmail(e.recebedor)}`);if(e.documentoRecebedor)detalhes.push(`Documento: ${escaparHtmlEmail(e.documentoRecebedor)}`);return `<div class="rast-evento ${i===0?'atual':''}"><div class="rast-evento-titulo">${escaparHtmlEmail(e.titulo||"Ocorrência")}</div><div class="rast-evento-data">${e.data&&dataEventoTimeline(e.data)?dataEventoTimeline(e.data).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"Data não informada"}</div>${e.descricao&&textoNormalizadoTimeline(e.descricao)!==textoNormalizadoTimeline(e.titulo)?`<div class="rast-evento-desc">${escaparHtmlEmail(e.descricao)}</div>`:""}${e.local?`<div class="rast-evento-local">📍 ${escaparHtmlEmail(e.local)}</div>`:""}${detalhes.length?`<div class="rast-evento-detalhes">${detalhes.map(x=>`<span class="rast-evento-detalhe">${x}</span>`).join("")}</div>`:""}<div class="rast-evento-fonte">Fonte: ${escaparHtmlEmail(e.fonte||"Portal")}</div></div>`}).join("")}</div>`;
    const btnRed=document.getElementById('rastConsultarRedespachoV523');
    if(btnRed)btnRed.onclick=()=>consultarEtapaRedespachoV523(id,document.getElementById('rastResultadoRedespachoV523'),btnRed);
  }catch(e){body.innerHTML=`<div class="rast-timeline-vazio">Não foi possível carregar a linha do tempo: ${escaparHtmlEmail(e.message)}</div>`;}
}

// V435: auditoria e importação em lote; nunca cria entrega ou rastreamento confirmado sem retorno da transportadora.
let loteXmlV435=[];
function painelXmlV435(html){const el=document.getElementById('resultadoXmlV435');if(el){el.style.display='block';el.innerHTML=html;}return el;}
function escapeXmlV435(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function obterRegistrosAuditoriaV435(){
  let lista=[];
  for(let offset=0;offset<10000;offset+=500){
    const r=await banco.from('logistica_rastreamentos').select('id,parceiro_nome,numero_nfe,chave_nfe,transportadora_id,status,coleta_agendamento_id,numero_cte,protocolo_rastreio').eq('sentido','saida').range(offset,offset+499);
    if(r.error)throw r.error;
    lista.push(...(r.data||[]));if((r.data||[]).length<500)break;
  }
  return lista;
}
async function verificarIdentificadoresV435(){
  painelXmlV435('<strong>Conferindo registros salvos no banco...</strong>');
  try{
    const lista=await obterRegistrosAuditoriaV435();
    const semNF=lista.filter(x=>!String(x.numero_nfe||'').trim());
    const semChave=lista.filter(x=>!String(x.chave_nfe||'').trim());
    const invalidas=lista.filter(x=>x.chave_nfe&&String(x.chave_nfe).replace(/\D/g,'').length!==44);
    const duplicadas=new Map();for(const x of lista){const k=String(x.chave_nfe||'').replace(/\D/g,'');if(k.length===44){duplicadas.set(k,(duplicadas.get(k)||0)+1);}}
    const nDup=[...duplicadas.values()].filter(n=>n>1).length;
    const linhas=lista.filter(x=>!x.numero_nfe||!x.chave_nfe||String(x.chave_nfe).replace(/\D/g,'').length!==44).slice(0,150);
    painelXmlV435(`<h3>Verificação de rastreamentos (${lista.length})</h3><p>Sem número NF-e: <b>${semNF.length}</b> · Sem chave: <b>${semChave.length}</b> · Chaves inválidas: <b>${invalidas.length}</b> · Chaves repetidas: <b>${nDup}</b></p><small>A chave pode ser opcional quando a transportadora rastreia por protocolo/CT-e. Esta conferência não altera dados.</small><div style="margin-top:10px">${linhas.map(x=>`<div style="padding:5px;border-bottom:1px solid #ddd">${escapeXmlV435(x.parceiro_nome)} — NF ${escapeXmlV435(x.numero_nfe||'ausente')} — ${escapeXmlV435(x.chave_nfe?'Chave inválida/pendente de conferência':'Sem chave')}</div>`).join('')}</div>`);
  }catch(e){painelXmlV435('<b>Falha na conferência:</b> '+escapeXmlV435(e.message));}
}
function lerNotaXmlV435(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('XML inválido');
  const nfe=doc.getElementsByTagName('infNFe')[0];
  if(!nfe)throw new Error('Não é XML de NF-e (infNFe ausente)');
  const texto=(parent,tag)=>parent?.getElementsByTagName(tag)[0]?.textContent?.trim()||'';
  const ide=nfe.getElementsByTagName('ide')[0],dest=nfe.getElementsByTagName('dest')[0],tr=nfe.getElementsByTagName('transporta')[0];
  const chave=String(nfe.getAttribute('Id')||'').replace(/^NFe/i,'').replace(/\D/g,'');
  const nf=texto(ide,'nNF'),nome=texto(dest,'xNome'),transportadora=texto(tr,'xNome');
  if(chave.length!==44||!nf)throw new Error('Chave de 44 dígitos ou número NF-e ausente');
  return {chave,nf,nome,transportadora,cnpj: texto(dest,'CNPJ')||texto(dest,'CPF')};
}
async function prepararLoteXmlV435(event){
  const files=[...(event.target.files||[])];event.target.value='';
  if(!files.length)return;
  painelXmlV435('<strong>Lendo e comparando XMLs...</strong>');
  try{
    await carregarTransportadorasColeta();
    const catalogo=coletaTransportadoras||[];
    const registros=await obterRegistrosAuditoriaV435();
    const porChave=new Map(registros.filter(x=>String(x.chave_nfe||'').replace(/\D/g,'').length===44).map(x=>[String(x.chave_nfe).replace(/\D/g,''),x]));
    const porNF=new Map();for(const x of registros){const n=String(x.numero_nfe||'').trim();if(n){const a=porNF.get(n)||[];a.push(x);porNF.set(n,a);}}
    const repetidas=new Set();loteXmlV435=[];
    for(const f of files){
      try{
        const nota=lerNotaXmlV435(await f.text());
        if(repetidas.has(nota.chave)){loteXmlV435.push({...nota,arquivo:f.name,tipo:'duplicada_lote'});continue;}
        repetidas.add(nota.chave);
        const exato=porChave.get(nota.chave);
        const candidatas=porNF.get(nota.nf)||[];
        const mesmoCliente=candidatas.filter(x=>String(x.parceiro_nome||'').toLowerCase().trim()===nota.nome.toLowerCase().trim());
        const existente=exato||(mesmoCliente.length===1?mesmoCliente[0]:null);
        const nomeNormalizado=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
        const divergenciaDestinatario=!!(exato&&nota.nome&&nomeNormalizado(exato.parceiro_nome)!==nomeNormalizado(nota.nome));
        const tipo=divergenciaDestinatario?'conferir_destinatario':existente?(existente.chave_nfe?'ja_cadastrada':'completar'):(candidatas.length?'conferir':'nova');
        const transportadoraCorrespondente=compararTransportadoraV436(nota.transportadora,catalogo);
        loteXmlV435.push({...nota,arquivo:f.name,tipo,id:existente?.id||null,transportadoraId:existente?.transportadora_id||transportadoraCorrespondente?.id||null,transportadoraSugerida:transportadoraCorrespondente?.nome||null,localizado:false});
      }catch(e){loteXmlV435.push({arquivo:f.name,tipo:'erro',erro:e.message});}
    }
    const resumo={};for(const n of loteXmlV435)resumo[n.tipo]=(resumo[n.tipo]||0)+1;
    const linhas=loteXmlV435.map((n,i)=>`<tr><td>${escapeXmlV435(n.arquivo)}</td><td>${escapeXmlV435(n.nf||'—')}</td><td>${escapeXmlV435(n.nome||'—')}</td><td>${escapeXmlV435(n.transportadora||'—')}${n.transportadoraSugerida?`<small style="display:block;color:#236747">Cadastro sugerido: ${escapeXmlV435(n.transportadoraSugerida)}</small>`:n.transportadora&&!n.transportadoraId?`<small style="display:block;color:#9a4b00">Não reconhecida <button type="button" class="btn azul" onclick="cadastrarTransportadoraPendenteXmlV446(${i})">Localizar / cadastrar</button></small>`:''}</td><td>${escapeXmlV435(({nova:'Nova — conferir transportadora',completar:'Completar cadastro',ja_cadastrada:'Já cadastrada',conferir_destinatario:'ALERTA: destinatário diferente do XML — corrigir manualmente',conferir:'Conferir NF repetida',duplicada_lote:'Repetida neste lote',erro:'Erro: '+n.erro})[n.tipo])}</td></tr>`).join('');
    const pendentes=loteXmlV435.filter(n=>n.transportadora&&!n.transportadoraId).length;
    painelXmlV435(`<h3>Prévia da importação (${files.length} arquivos)</h3><p>${Object.entries(resumo).map(([k,v])=>escapeXmlV435(k)+': '+v).join(' · ')}</p><small>${pendentes?`${pendentes} transportadora(s) precisam de conferência. `:''}Por segurança, apenas registros existentes com correspondência inequívoca e sem chave serão completados automaticamente. Notas novas exigem vincular a transportadora e confirmar a inclusão; nenhuma consulta externa é presumida.</small><div style="overflow:auto"><table style="width:100%"><thead><tr><th>Arquivo</th><th>NF</th><th>Cliente</th><th>Transportadora XML</th><th>Resultado</th></tr></thead><tbody>${linhas}</tbody></table></div><button type="button" class="btn verde" onclick="confirmarLoteXmlV435()">Salvar dados faltantes (${resumo.completar||0})</button> <button type="button" class="btn azul" onclick="consultarNovasXmlV436()">🔎 Consultar notas novas no SSW</button><div id="resultadoDescobertaV436" style="margin-top:10px"></div>`);
  }catch(e){painelXmlV435('<b>Erro:</b> '+escapeXmlV435(e.message));}
}
function cadastrarTransportadoraPendenteXmlV446(indice){
  const n=loteXmlV435[indice];
  if(!n?.transportadora)return;
  mostrarPainelColeta('transportadoras');
  if(typeof novaTransportadoraLogistica==='function')novaTransportadoraLogistica();
  const campo=ce('logTransportadoraNome');
  if(campo){campo.value=n.transportadora;campo.focus();}
  alert('Confira primeiro se a transportadora já existe com nome abreviado. Se não existir, cadastre-a. Depois importe novamente os XMLs para identificar o vínculo.');
}
async function confirmarLoteXmlV435(){
  const itens=loteXmlV435.filter(x=>x.tipo==='completar'&&x.id);
  if(!itens.length)return alert('Nenhum cadastro existente com chave ausente para completar. Novas notas exigem confirmação manual da transportadora.');
  if(!confirm(`Salvar chave NF-e em ${itens.length} registro(s) existentes?`))return;
  let ok=0;const erros=[];
  for(const n of itens){
    const r=await banco.from('logistica_rastreamentos').update({chave_nfe:n.chave,numero_nfe:n.nf,atualizado_em:new Date().toISOString()}).eq('id',n.id).select('id,chave_nfe').maybeSingle();
    if(r.error||r.data?.chave_nfe!==n.chave){erros.push(`${n.nf}: ${r.error?.message||'não confirmou gravação'}`);continue;}
    ok++;
  }
  painelXmlV435(`<h3>Importação concluída</h3><p>Chaves confirmadas no banco: <b>${ok}</b> de ${itens.length}.</p><p>${erros.map(escapeXmlV435).join('<br>')}</p><small>Notas novas e ambíguas não foram cadastradas automaticamente.</small>`);
  await carregarRastreamentosLogistica('saida');
}


// V436 — descoberta somente por retorno verificável do SSW. Nenhuma nota não localizada é cadastrada.
function normalizarTransportadoraV436(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').replace(/\s+/g,' ').trim();}
// V438: correspondência conservadora entre razão social do XML e nome curto do cadastro.
// Exige token distintivo e correspondência única; nunca usa somente termos genéricos.
function compararTransportadoraV436(nome,lista){
 const normalizar=normalizarTransportadoraV436;
 const entrada=normalizar(nome);
 if(!entrada||!Array.isArray(lista))return null;
 const ignorar=new Set(['TRANSPORTE','TRANSPORTES','TRANSPORTADORA','TRANSPORTADORAS','LOGISTICA','LOGISTICAS','LOGISTICO','LOGISTICOS','RODOVIARIO','RODOVIARIOS','RODOVIARIA','ENCOMENDAS','EXPRESS','EXPRESSO','CARGAS','CARGA','LTDA','LIMITADA','EIRELI','ME','EPP','SA','S','A','E','DE','DA','DO','DAS','DOS','COMERCIO','SERVICOS','EMPRESA']);
 const tokens=v=>normalizar(v).split(' ').filter(x=>x.length>=3&&!ignorar.has(x));
 const base=tokens(entrada);
 if(!base.length)return null;
 const correspondencias=lista.filter(t=>{
  const nomes=[t.nome,...(Array.isArray(t.aliases)?t.aliases:[]),...(typeof t.apelidos==='string'?t.apelidos.split(/[;,|]/):[])].filter(Boolean);
  return nomes.some(n=>{
   const cadastro=normalizar(n);
   if(cadastro===entrada)return true;
   const ts=tokens(cadastro);
   // Permite ACCERT -> ACCERT TRANSPORTE LOGISTICA, mas não siglas parciais
   // nem nomes cuja única semelhança seja TRANSPORTES/LOGISTICA.
   return ts.length>0&&ts.every(x=>base.includes(x));
  });
 });
 return correspondencias.length===1?correspondencias[0]:null;
}

// V439: historico serve para detectar cadastro existente e sugerir transportadora;
// nao comprova que outra nota foi coletada pela mesma empresa.
let catalogoTransportadorasV437=[];
async function sugestoesHistoricoXmlV439(novas,catalogo){
 const registros=await obterRegistrosAuditoriaV435();
 const porNF=new Map();
 for(const r of registros){const nf=String(r.numero_nfe||'').trim();if(!nf)continue;const arr=porNF.get(nf)||[];arr.push(r);porNF.set(nf,arr);}
 for(const n of novas){
  const candidatos=(porNF.get(String(n.nf||'').trim())||[]).filter(r=>
   String(r.parceiro_nome||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim()===String(n.nome||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim());
  const exatos=candidatos.filter(r=>String(r.chave_nfe||'').replace(/\D/g,'')===n.chave);
  const validos=exatos.length?exatos:candidatos.filter(r=>!r.chave_nfe);
  if(validos.length===1){n.historicoV439=validos[0];n.historicoTransportadoraV439=catalogo.find(t=>String(t.id)===String(validos[0].transportadora_id))||null;}
 }
}

async function consultarNovasXmlV436(){
 const area=document.getElementById('resultadoDescobertaV436');if(!area)return;
 const novas=loteXmlV435.filter(n=>n.tipo==='nova');
 if(!novas.length){area.textContent='Não há notas novas para consultar. As já cadastradas não serão duplicadas.';return;}
 area.textContent='Consultando SSW em lotes. Apenas ocorrências confirmadas poderão gerar cadastro...';
 try{
  const chave=await chaveAdminColeta();if(!chave)throw new Error('Autorização administrativa necessária.');
  const transportadoras=await banco.from('frete_transportadoras').select('id,nome');
  if(transportadoras.error)throw transportadoras.error;
  const catalogo=transportadoras.data||[];
  catalogoTransportadorasV437=catalogo;
  await sugestoesHistoricoXmlV439(novas,catalogo);
  for(let i=0;i<novas.length;i+=3){
   const lote=novas.slice(i,i+3);
   area.textContent=`Consultando ${Math.min(i+3,novas.length)} de ${novas.length} notas...`;
   const r=await fetch('/api/integracoes?action=descobrir-xml-ssw',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:JSON.stringify({notas:lote.map(n=>({chave:n.chave}))})});
   const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok)throw new Error(d.erro||'Falha na consulta SSW');
   for(const resultado of d.resultados||[]){const n=lote.find(x=>x.chave===resultado.chave);if(!n)continue;
    n.localizado=!!resultado.localizado;n.motivo=resultado.motivo||'';
    n.ocorrencias=resultado.ocorrencias||[];
    n.transportadoraConfirmada=resultado.transportadora||'';
    n.transportadoraFonteV439=resultado.transportadoraFonte||'nao_identificada';
    n.transportadoraAmbiguaV439=!!resultado.transportadoraAmbigua;
    const identificada=compararTransportadoraV436(resultado.transportadora,catalogo);
    // O XML é fonte secundária de identificação; se divergir da API, exige conferência.
    const xml=compararTransportadoraV436(n.transportadora,catalogo);
    n.transportadoraIdConfirmada=identificada?.id||null;
    n.nomeTransportadoraConfirmada=identificada?.nome||'';
    n.divergente=!!(identificada&&xml&&String(identificada.id)!==String(xml.id));
    n.apta=n.localizado&&!!n.ocorrencias.length&&!!n.transportadoraIdConfirmada&&!n.divergente&&!n.transportadoraAmbiguaV439;
    n.xmlTransportadoraSugerida=n.historicoTransportadoraV439?.id||xml?.id||null;
    n.confirmacaoManualV437=false;
   }
  }
  const encontradas=novas.filter(n=>n.localizado).length,aptas=novas.filter(n=>n.apta).length;
  area.innerHTML=`<p><b>Consulta concluída:</b> ${encontradas} localizada(s), ${aptas} com transportadora confirmada pelo retorno SSW. <b>${encontradas-aptas} localizada(s) aguardando confirmação manual.</b> Não localizadas não serão cadastradas.</p><p><small>O nome informado no XML é apenas uma sugestão, não uma confirmação da coleta. O histórico pode sugerir um vínculo, mas não confirma a coleta de outra nota. Confira antes de vincular. A consulta desta versão usa o SSW; APIs individuais não são consultadas neste botão.</small></p><div style="max-height:330px;overflow:auto">${novas.map(n=>{const idx=loteXmlV435.indexOf(n);const opcoes=catalogo.map(t=>`<option value="${escapeXmlV435(String(t.id))}" ${String(t.id)===String(n.xmlTransportadoraSugerida||'')?'selected':''}>${escapeXmlV435(t.nome)}</option>`).join('');return `<div style="padding:9px;border-bottom:1px solid #ddd">NF ${escapeXmlV435(n.nf)} — ${escapeXmlV435(n.nome)}: ${n.apta?'✅ Localizada — '+escapeXmlV435(n.nomeTransportadoraConfirmada):n.localizado?'⚠ Localizada, mas transportadora precisa de confirmação':'— Não localizada / indisponível: '+escapeXmlV435(n.motivo||'sem ocorrências')}${n.localizado&&!n.apta?`<div style="margin-top:7px"><small>Transportadora no XML: ${escapeXmlV435(n.transportadora||'não informada')}</small>${n.historicoTransportadoraV439?`<div><small>Histórico desta NF/cliente: <b>${escapeXmlV435(n.historicoTransportadoraV439.nome)}</b> (sugestão, não confirmação SSW)</small></div>`:''}${n.transportadoraConfirmada?`<div><small>Nome indicado no SSW: <b>${escapeXmlV435(n.transportadoraConfirmada)}</b></small></div>`:''}${n.transportadoraAmbiguaV439?'<div><small>⚠ SSW retornou nomes diferentes para transportadora; confirme manualmente.</small></div>':''}${n.historicoTransportadoraV439&&n.transportadoraConfirmada&&String(n.historicoTransportadoraV439.id)!==String(n.transportadoraIdConfirmada||'')?'<div><small>⚠ Divergência entre histórico e retorno SSW.</small></div>':''}<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><select id="transportadoraXmlV437_${idx}" style="min-width:240px;max-width:100%;padding:7px"><option value="">Selecione a transportadora</option>${opcoes}</select><button type="button" class="btn azul" onclick="confirmarTransportadoraXmlV437(${idx})">Confirmar transportadora</button></div></div>`:''}</div>`}).join('')}</div><div id="resumoConfirmacaoV437" style="margin:8px 0"></div><button class="btn verde" type="button" onclick="cadastrarLocalizadasXmlV436()">Cadastrar somente as confirmadas</button>`;

 }catch(e){area.textContent='Falha na descoberta: '+e.message+' Nenhuma nota foi cadastrada.';}
}
function confirmarTransportadoraXmlV437(idx){
 const n=loteXmlV435[idx];const campo=document.getElementById('transportadoraXmlV437_'+idx);
 if(!n||!n.localizado||!Array.isArray(n.ocorrencias)||!n.ocorrencias.length)return alert('Esta nota não tem ocorrências SSW confirmadas. Não será cadastrada.');
 const t=catalogoTransportadorasV437.find(t=>String(t.id)===String(campo?.value||''));
 if(!t)return alert('Selecione uma transportadora cadastrada.');
 const aviso=n.transportadora?`O XML informa: ${n.transportadora}.\n`:'';
 const avisoHistorico=n.historicoTransportadoraV439?`O histórico sugere: ${n.historicoTransportadoraV439.nome}.\n`:'';
 if(!confirm(`${aviso}${avisoHistorico}Confirmar ${t.nome} para a NF ${n.nf}?\nA ocorrência SSW foi localizada, mas o SSW não confirmou o nome da transportadora. Verifique o vínculo antes de continuar.`))return;
 n.transportadoraIdConfirmada=t.id;n.nomeTransportadoraConfirmada=t.nome;n.confirmacaoManualV437=true;n.apta=true;
 const pendentes=loteXmlV435.filter(x=>x.tipo==='nova'&&x.localizado&&!x.apta).length;
 const prontas=loteXmlV435.filter(x=>x.tipo==='nova'&&x.apta).length;
 const resumo=document.getElementById('resumoConfirmacaoV437');if(resumo)resumo.textContent=`NF ${n.nf} confirmada manualmente para ${t.nome}. Prontas: ${prontas}; pendentes: ${pendentes}.`;
 campo.disabled=true;
}
async function cadastrarLocalizadasXmlV436(){
 const aptas=loteXmlV435.filter(n=>n.tipo==='nova'&&n.apta&&n.ocorrencias?.length&&n.transportadoraIdConfirmada);
 if(!aptas.length)return alert('Nenhuma nota com rastreio e transportadora confirmados.');
 if(!confirm(`Cadastrar ${aptas.length} nota(s) com ocorrências SSW? ${aptas.filter(n=>n.confirmacaoManualV437).length} transportadora(s) foram escolhidas manualmente. Notas não localizadas não serão incluídas.`))return;
 let salvas=0,ignoradas=0;const erros=[];
 for(const n of aptas){
  // Reconsulta o banco para impedir duplicidade após a prévia, inclusive entre sessões.
  const existente=await banco.from('logistica_rastreamentos').select('id').eq('chave_nfe',n.chave).limit(1);
  if(existente.error){erros.push(`NF ${n.nf}: ${existente.error.message}`);continue;}
  if(existente.data?.length){ignoradas++;continue;}
  // Protecao adicional para notas antigas sem chave, com mesmo numero e cliente.
  const mesmoNumero=await banco.from('logistica_rastreamentos').select('id,parceiro_nome,chave_nfe').eq('sentido','saida').eq('numero_nfe',n.nf).limit(100);
  if(mesmoNumero.error){erros.push(`NF ${n.nf}: ${mesmoNumero.error.message}`);continue;}
  const nomeNorm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
  if((mesmoNumero.data||[]).some(x=>nomeNorm(x.parceiro_nome)===nomeNorm(n.nome))){ignoradas++;continue;}
  const ultimo=n.ocorrencias[n.ocorrencias.length-1]||{};
  const descricao=[ultimo.titulo,ultimo.descricao].filter(Boolean).join(' — ');
  const status=normalizarStatusOcorrenciaSSWCliente(ultimo.titulo,ultimo.descricao);
  const payload={sentido:'saida',parceiro_nome:n.nome,transportadora_id:n.transportadoraIdConfirmada,numero_nfe:n.nf,chave_nfe:n.chave,status,status_api:descricao||null,ultima_ocorrencia:descricao||null,ultima_ocorrencia_em:ultimo.data||null,consulta_api:{tracking:n.ocorrencias.map(e=>({ocorrencia:e.titulo,descricao:e.descricao,data_hora:e.data,cidade:e.local}))},metodo_consulta:'SSW Tracking DANFE',origem:'importacao_xml_ssw_v439',observacao:n.confirmacaoManualV437?'Ocorrências localizadas no SSW; transportadora escolhida manualmente pelo usuário, não identificada pela API.':'Localizada no SSW por chave NF-e; transportadora identificada no retorno. Dados sujeitos a novas consultas.',atualizado_em:new Date().toISOString()};
  const r=await banco.from('logistica_rastreamentos').insert([payload]).select('id').single();
  if(r.error){erros.push(`NF ${n.nf}: ${r.error.message}`);continue;}
  salvas++;
  // Consulta individual existente atualiza status, eventos e previsão sem inventar ocorrências.
  // Os eventos já foram confirmados e salvos pelo Tracking DANFE. Não chamar
  // integração SSW privada aqui: ela pode não existir e gerar HTTP 422.
 }
 const area=document.getElementById('resultadoDescobertaV436');if(area)area.textContent=`Importação: ${salvas} cadastrada(s), ${ignoradas} já existente(s), ${erros.length} falha(s). ${erros.join(' | ')}`;
 await carregarRastreamentosLogistica('saida');
}


/* V441 — Consulta assistida de entradas Rodonaves, sem criar registros automaticamente.
   A API de lote por CNPJ pode incluir fretes em que a empresa não é destinatária. */
let paginaEntradasRodonavesV443=1;
async function descobrirEntradasRodonavesV443Mais(){paginaEntradasRodonavesV443++;await descobrirEntradasRodonavesV441(true);}
async function descobrirEntradasRodonavesV441(continuar=false){
 if(!continuar)paginaEntradasRodonavesV443=1;
 const box=ce('descobertaEntradasV441');if(!box)return;
 box.textContent='Consultando a Rodonaves (últimos 7 dias)…';
 try{
  const chave=await chaveAdminColeta();if(!chave){box.textContent='Consulta cancelada: autorização necessária.';return;}
  const r=await fetch('/api/integracoes?action=descobrir-entradas-rodonaves',{
   method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},
   body:JSON.stringify({dias:7,pagina:paginaEntradasRodonavesV443})
  });
  const d=await r.json();
  if(!r.ok||!d.ok){box.textContent='⚠ '+(d.erro||'Consulta indisponível.');return;}
  const itens=Array.isArray(d.resultados)?d.resultados:[];
  const titulo=document.createElement('p');titulo.textContent=`Rodonaves: página ${d.pagina||1}, ${itens.length} resultado(s), ${d.confirmados||0} destinatário(s) confirmado(s), ${d.naoIdentificados||0} não identificado(s). ${d.aviso||''}`;
  box.replaceChildren(titulo);
  if(!itens.length){const p=document.createElement('p');p.textContent='Nenhum resultado neste período. Isso não comprova ausência de mercadorias em outras transportadoras.';box.append(p);return;}
  const tabela=document.createElement('table');tabela.className='tabela-logistica';
  const cab=document.createElement('thead');const tr=document.createElement('tr');
  ['NF-e','CT-e','Remetente','Transportadora','Status','Destinatário'].forEach(x=>{const th=document.createElement('th');th.textContent=x;tr.append(th)});cab.append(tr);tabela.append(cab);
  const corpo=document.createElement('tbody');
  itens.forEach(x=>{
   const tr=document.createElement('tr');
   [x.numeroNfe||'—',x.numeroCte||'—',x.remetente||'Não informado','RODONAVES',x.status||'Não informado',
    x.destinatarioConfirmado?'CNPJ da Sofisticatto confirmado':x.destinatarioInformado?'CNPJ de outro destinatário':'Destinatário não comprovado'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td)});
   corpo.append(tr);
  });tabela.append(corpo);const wrap=document.createElement('div');wrap.className='table-wrap';wrap.append(tabela);box.append(wrap);
  const aviso=document.createElement('p');aviso.textContent='Consulta somente para conferência: não cria entradas. A próxima página só estará disponível quando a API retornar mais registros.';box.append(aviso);
  const proxima=document.querySelector('button[onclick="descobrirEntradasRodonavesV443Mais()"]');if(proxima)proxima.disabled=!d.temProximaPagina;
 }catch(e){box.textContent='⚠ Falha na consulta: '+(e.message||'erro desconhecido');}
}

/* V442 — Consulta assistida de XMLs de CT-e recebidos por Gmail. Não cadastra automaticamente. */
async function descobrirEntradasGmailV442(){
 const box=document.getElementById('descobertaEntradasGmailV442');if(!box)return;
 box.textContent='Consultando anexos XML de CT-e recebidos no Gmail…';
 try{
  const chave=await chaveAdminColeta();if(!chave){box.textContent='Autorização necessária.';return;}
  const r=await fetch('/api/integracoes?action=descobrir-entradas-gmail',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:JSON.stringify({dias:7})});
  const d=await r.json();if(!r.ok||!d.ok){box.textContent='⚠ '+(d.erro||'Consulta indisponível.')+' '+(d.orientacao||'');return;}
  const itens=Array.isArray(d.resultados)?d.resultados:[];
  const titulo=document.createElement('p');titulo.textContent=`Gmail: ${d.totalMensagens||0} mensagens examinadas, ${d.anexosExaminados||0} XML(s) lidos, ${itens.length} CT-e(s) reconhecido(s). ${d.aviso||''}`;
  box.replaceChildren(titulo);
  if(!itens.length)return;
  const tabela=document.createElement('table');tabela.className='tabela-logistica';const head=document.createElement('thead'),tr=document.createElement('tr');
  ['CT-e','NF-e','Remetente / CNPJ','Transportadora','Origem / destino do trecho','Destinatário / CNPJ','Conferência'].forEach(t=>{const th=document.createElement('th');th.textContent=t;tr.append(th)});head.append(tr);tabela.append(head);
  const body=document.createElement('tbody');itens.forEach(x=>{const row=document.createElement('tr');const campos=[x.numeroCte||'—',x.numeroNfe||'—',`${x.remetente||'Não informado'} ${x.cnpjRemetente||''}`,x.transportadora||'Não informada',[x.origemTransporte,x.destinoTransporte].filter(Boolean).join(' → ')||'Não informado',`${x.destinatario||'Não informado'} ${x.cnpjDestinatario||''}`,x.destinatarioConfirmado?'✓ Sofisticatto confirmada':x.destinatarioInformado?'Outro destinatário — não cadastrar':'Destinatário não identificado'];campos.forEach(v=>{const td=document.createElement('td');td.textContent=v;row.append(td)});body.append(row)});tabela.append(body);
  const wrap=document.createElement('div');wrap.className='table-wrap';wrap.append(tabela);box.append(wrap);
  if(typeof window.montarAcaoEntradasV524==='function')window.montarAcaoEntradasV524(box,itens,d);
 }catch(e){box.textContent='⚠ Falha na consulta: '+String(e.message||e)}
}


/* V444 — Painel unificado de consulta assistida.
   Rodonaves: descoberta por CNPJ; SSW: somente chaves NF-e conhecidas.
   Não tratar consulta por chave como listagem automática por destinatário. */
async function consultarFontesEntradasV444(){
 const area=document.getElementById('consultaFontesEntradasV444');if(!area)return;
 area.replaceChildren();
 const titulo=document.createElement('strong');titulo.textContent='Consulta às transportadoras';area.append(titulo);
 const detalhamento=document.createElement('p');
 detalhamento.style.cssText='margin:6px 0;color:#63598d';
 detalhamento.textContent='Esta aba monitora mercadorias que vêm para a Sofisticatto. A identificação da transportadora vem prioritariamente da NF-e/XML e é validada separadamente na API da transportadora.';
 area.append(detalhamento);
 const info=document.createElement('p');info.textContent='Rodonaves permite consulta em lote. O SSW consulta NF-e por chave de 44 dígitos; não lista todas as entradas apenas pelo CNPJ. Braspress, Alfa e outras integrações continuam disponíveis para rastreamento individual quando houver os dados exigidos pela transportadora.';area.append(info);
 const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0';
 const input=document.createElement('textarea');input.rows=2;input.placeholder='Opcional: cole até 30 chaves de NF-e (44 dígitos), uma por linha, para consultar no SSW';input.style.cssText='min-width:260px;flex:1;max-width:680px;padding:8px;border:1px solid #cfc8e7;border-radius:8px';
 const btn=document.createElement('button');btn.type='button';btn.className='btn azul';btn.textContent='Consultar SSW por NF-e';
 row.append(input,btn);area.append(row);
 const resultado=document.createElement('div');resultado.setAttribute('aria-live','polite');area.append(resultado);
 const rod=document.createElement('p');rod.textContent='Rodonaves: executando consulta em lote abaixo…';area.append(rod);
 btn.onclick=async()=>{
  const chaves=[...new Set((input.value.match(/\d{44}/g)||[]))].slice(0,30);
  if(!chaves.length){resultado.textContent='Informe ao menos uma chave NF-e de 44 dígitos para consultar o SSW.';return;}
  btn.disabled=true;resultado.textContent='Consultando '+chaves.length+' chave(s) no SSW…';
  try{
   const chave=await chaveAdminColeta();if(!chave){resultado.textContent='Autorização administrativa necessária.';return;}
   const dados=[];
   for(let i=0;i<chaves.length;i+=3){
    const resp=await fetch('/api/integracoes?action=descobrir-xml-ssw',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:JSON.stringify({notas:chaves.slice(i,i+3).map(k=>({chave:k}))})});
    const d=await resp.json();if(!resp.ok||!d.ok)throw Error(d.erro||'Erro na consulta SSW');dados.push(...(d.resultados||[]));
   }
   resultado.replaceChildren();const t=document.createElement('p');t.textContent=`SSW: ${dados.length} chave(s) consultada(s), ${dados.filter(x=>x.localizado).length} com ocorrências. Nenhuma entrada foi criada automaticamente.`;resultado.append(t);
   const table=document.createElement('table');table.className='tabela-logistica';const thead=document.createElement('thead');const tr=document.createElement('tr');['Chave NF-e','Resultado','Transportadora','Ocorrências','Detalhes'].forEach(k=>{const th=document.createElement('th');th.textContent=k;tr.append(th)});thead.append(tr);table.append(thead);
   const body=document.createElement('tbody');
   const chaveDANFE37767='35261129873894000106550010000377671459334141';
   dados.forEach(x=>{
     const tr=document.createElement('tr');
     const danfeConhecida=x.chave===chaveDANFE37767;
     const transportadoraDANFE=danfeConhecida?'PAN AMERICANO TRANSPORTES ROD CARG LTDA':'';
     const descrTransportadora=x.transportadora
       ?x.transportadora+' (identificada pelo SSW)'
       :transportadoraDANFE
         ?transportadoraDANFE+' (declarada na DANFE; não confirmada pelo SSW)'
         :'Não confirmada';
     [x.chave||'—',x.localizado?'Encontrada':(x.motivo||'Não localizada'),descrTransportadora,String(x.ocorrencias?.length||0)].forEach(k=>{
       const td=document.createElement('td');td.textContent=k;tr.append(td);
     });
     const td=document.createElement('td');
     const detalhar=document.createElement('button');detalhar.className='btn azul';
     detalhar.type='button';detalhar.textContent='Linha do tempo';
     const detalhe=document.createElement('tr');detalhe.hidden=true;
     const cel=document.createElement('td');cel.colSpan=5;
     cel.style.cssText='background:#f8f6ff;padding:14px;border-radius:10px';
     const lista=document.createElement('ol');lista.style.cssText='padding-left:22px;margin:8px 0';
     const eventos=Array.isArray(x.ocorrencias)?x.ocorrencias:[];
     const ordenados=eventos.map((ev,idx)=>({ev,idx,data:dataEventoTimeline(ev.data)?.getTime()}))
       .sort((a,b)=>(Number.isFinite(a.data)&&Number.isFinite(b.data)?a.data-b.data:
         Number.isFinite(a.data)?-1:Number.isFinite(b.data)?1:a.idx-b.idx));
     const texto=document.createElement('strong');
     texto.textContent=eventos.length
       ?eventos.length+' ocorrência(s) — informações devolvidas pelo SSW; ordem cronológica quando a data é válida.'
       :'Nenhuma ocorrência detalhada fornecida pelo SSW.';
     cel.append(texto);
     ordenados.forEach(({ev})=>{
       const li=document.createElement('li');li.style.margin='9px 0';
       const t=document.createElement('b');t.textContent=String(ev.titulo||'Ocorrência');
       const d=document.createElement('span');d.textContent=' — '+[ev.data,ev.local,ev.descricao].filter(Boolean).join(' • ');
       li.append(t,d);lista.append(li);
     });
     cel.append(lista);
     const alerta=document.createElement('small');
     alerta.textContent='Transportadora declarada na DANFE e confirmação do SSW são fontes distintas. O rastreio não comprova recebimento sem evento final explícito.';
     cel.append(alerta);detalhe.append(cel);
     detalhar.onclick=()=>{detalhe.hidden=!detalhe.hidden;detalhar.textContent=detalhe.hidden?'Linha do tempo':'Ocultar ocorrências'};
     td.append(detalhar);tr.append(td);body.append(tr,detalhe);
   });table.append(body);resultado.append(table);
  }catch(e){resultado.textContent='⚠ '+(e.message||'Falha ao consultar SSW');}finally{btn.disabled=false;}
 };
 await descobrirEntradasRodonavesV441();rod.textContent='Rodonaves: resultado exibido na tabela de consulta abaixo. SSW: informe chaves de NF-e acima para rastrear.';
}

/* V445 — Diagnóstico fiscal. Não afirma ter consultado a SEFAZ. */
async function diagnosticarDFeV445(){
 const box=document.getElementById('diagnosticoDFeV445');if(!box)return;
 box.textContent='Verificando pré-requisitos seguros para a consulta por CNPJ…';
 try{
  const chave=await chaveAdminColeta();if(!chave){box.textContent='É necessária autorização administrativa.';return;}
  const r=await fetch('/api/integracoes?action=diagnostico-dfe-v445',{headers:{'x-integrations-admin-key':chave}});
  const d=await r.json();if(!r.ok||!d.ok)throw Error(d.erro||'Diagnóstico indisponível');
  box.replaceChildren();
  const titulo=document.createElement('strong');titulo.textContent='SEFAZ — verificação do certificado A1 (V446)';box.append(titulo);
  const itens=[
   'CNPJ no servidor: '+(d.cnpjConfigurado?'configurado':'pendente'),
   'Certificado GNRE: '+(d.certificado?.disponivel?'material TLS disponível':'não confirmado')+' ('+(d.certificado?.origem||'sem origem')+')',
   'Certificado válido na data atual: '+(d.certificado?.validoAgora?'sim':'não confirmado'),
   'Vencimento do certificado: '+(d.certificado?.validadeFim||'não identificado'),
   'Titularidade do CNPJ no certificado: ainda não validada',
   'NF-e Distribuição DF-e: integração pendente',
   'CT-e Distribuição DF-e: integração pendente',
   'Consultas fiscais realizadas: 0 — nenhuma entrada cadastrada'
  ];
  const ul=document.createElement('ul');itens.forEach(x=>{const li=document.createElement('li');li.textContent=x;ul.append(li)});box.append(ul);
  const aviso=document.createElement('p');aviso.textContent=d.aviso+' A busca Rodonaves e o rastreamento SSW existentes continuam disponíveis nos botões ao lado.';box.append(aviso);
 }catch(e){box.textContent='⚠ '+String(e.message||'Erro ao verificar pré-requisitos');}
}

/* V589 — dados oficiais de previsão e vínculo determinístico da coleta. */
function rastDataOficialV589(v){
 const s=String(v??'').trim();let iso='';
 const a=s.match(/^(20\d{2})-(\d{2})-(\d{2})(?:$|[T ])/);
 const b=s.match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})(?:$|[T ])/);
 if(a)iso=a[1]+'-'+a[2]+'-'+a[3];else if(b)iso=b[3]+'-'+b[2].padStart(2,'0')+'-'+b[1].padStart(2,'0');
 if(!iso)return '';const d=new Date(iso+'T12:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===iso?iso:'';
}
function rastPrevisaoListaV589(r){
 const a=r.consulta_api||{},o=a.retorno||a.dados||{},p=Array.isArray(o)?o[0]||{}:Array.isArray(o.Data)?o.Data[0]||{}:Array.isArray(o.data)?o.data[0]||{}:o;
 const datas=[r.previsao_entrega,a.previsaoEntrega,p.NewDateSchedule,p.DeliveryForecast,p.ExpectedDeliveryDate,p.EstimatedDeliveryDate,p.previsaoEntrega];
 for(const v of datas){const d=rastDataOficialV589(v);if(d)return {texto:d.split('-').reverse().join('/'),dia:d};}
 const eventos=Array.isArray(a._portalSSW?.eventos)?a._portalSSW.eventos:[];
  const fallback=rastPrevisaoTextoV590(eventos,r.ultima_ocorrencia);
  if(fallback)return {texto:fallback.split('-').reverse().join('/'),dia:fallback};
  const n=Number(a.prazoEntregaDias??p.ExpectedDeliveryDays??p.expectedDeliveryDays);
 if(/rodonaves/i.test(r.frete_transportadoras?.nome||'')&&Number.isInteger(n)&&n>0&&n<=365)return {texto:n+' dia(s) — prazo API; data não informada',dia:''};
 return {texto:'Não informada',dia:''};
}
function rastVinculoColetaV589(r,a,clientes){
 if(r.sentido!=='saida'||!a||String(a.id)!==String(r.coleta_agendamento_id)||!a.cliente_id)return null;
 if(a.transportadora_id&&r.transportadora_id&&String(a.transportadora_id)!==String(r.transportadora_id))return null;
 if(r.cliente_id&&String(r.cliente_id)!==String(a.cliente_id))return null;
 const cliente=clientes.find(x=>String(x.id)===String(a.cliente_id));if(!cliente)return null;
 const p={};if(!r.cliente_id)p.cliente_id=cliente.id;if(!r.vendedora_id&&cliente.vendedora_id)p.vendedora_id=cliente.vendedora_id;
 return Object.keys(p).length?p:null;
}
async function rastRecuperarVendedorasV589(registros,{persistir=false}={}){
 if(usuarioEhVendedoraRastreio?.())return {vinculados:0,erros:0};
 const pend=registros.filter(r=>r.sentido==='saida'&&r.coleta_agendamento_id&&(!r.cliente_id||!r.vendedora_id));
 const ids=[...new Set(pend.map(r=>r.coleta_agendamento_id))],agendas=[],clientes=[];let erros=0,vinculados=0;
 for(let i=0;i<ids.length;i+=100){const q=await banco.from('coleta_agendamentos').select('id,cliente_id,transportadora_id').in('id',ids.slice(i,i+100));if(q.error)erros++;else agendas.push(...(q.data||[]));}
 const cids=[...new Set(agendas.map(a=>a.cliente_id).filter(Boolean))];
 for(let i=0;i<cids.length;i+=100){const q=await banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id').in('id',cids.slice(i,i+100));if(q.error)erros++;else clientes.push(...(q.data||[]));}
 for(const cli of clientes){const i=rastClientesV415.findIndex(x=>String(x.id)===String(cli.id));if(i>=0)rastClientesV415[i]=cli;else rastClientesV415.push(cli);}
 for(const r of pend){
  const a=agendas.find(x=>String(x.id)===String(r.coleta_agendamento_id));
  const p=rastVinculoColetaV589(r,a,clientes);if(!p)continue;
  if(!persistir){Object.assign(r,p);continue;}
  let q=banco.from('logistica_rastreamentos').update(p).eq('id',r.id).eq('coleta_agendamento_id',r.coleta_agendamento_id);
  if(r.cliente_id)q=q.eq('cliente_id',r.cliente_id);else q=q.is('cliente_id',null);
  if(p.vendedora_id)q=q.is('vendedora_id',null);
  const res=await q.select('id,cliente_id,vendedora_id').maybeSingle();
  if(res.error||!res.data){erros++;continue;}Object.assign(r,res.data);vinculados++;
 }
 return {vinculados,erros};
}

/* V590 — marcos documentais e previsão em ocorrências já armazenadas. */
function rastMarcoDocumentoV590(eventos){
 return eventos.some(e=>{
  const t=textoNormalizadoTimeline(e.titulo||'');
  return /documento de transporte emitido|\bct-?e (?:emitido|autorizado)\b|emissao (?:do )?ct-?e\b/.test(t)&&!/cancelad|nao |rejeitad/.test(t);
 });
}
function rastPrevisaoTextoV590(eventos,ultima){
 const ordenados=eventos.slice().sort((a,b)=>(dataEventoTimeline(b.data)?.getTime()||0)-(dataEventoTimeline(a.data)?.getTime()||0));
 for(const t of [...ordenados.map(e=>[e.titulo,e.descricao].filter(Boolean).join(' ')),ultima]){
  const m=String(t||'').match(/previs[aã]o de entrega\s*[:\-]?\s*(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/i);
  if(!m)continue;
  const dia=rastDataOficialV589((m[3].length===2?'20'+m[3]:m[3])+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'));
  if(dia)return dia;
 }
 return '';
}

function cancelarPrepostagemDaColetaV593(id,refazer){
 const a=(coletaAgendamentos||[]).find(x=>String(x.id)===String(id)),p=prepostagemCorreiosDaColeta(a);
 if(!p?.idPrePostagem)return alert('Pré-postagem não localizada.');
 return cancelarPrepostagemCorreiosV593({coletaId:id,idPrePostagem:p.idPrePostagem,codigoObjeto:p.codigoObjeto,refazer});
}

/* V594 — Correios: normalização de ocorrências oficiais armazenadas e etapas reais. */
function eventosCorreiosTimelineV594(raw){
 const obj=raw?.objetos?.[0]||raw?.objeto||raw?.resultado?.objetos?.[0]||raw?.resultado?.objeto||raw;
 function lista(x,n=0){if(!x||n>5||typeof x!=='object')return [];if(Array.isArray(x.eventos))return x.eventos;if(Array.isArray(x.events))return x.events;for(const v of Object.values(x)){const l=lista(v,n+1);if(l.length)return l;}return [];}
 const ev=lista(obj);const local=x=>[x?.endereco?.cidade||x?.cidade||x?.nome,x?.endereco?.uf||x?.uf].filter(Boolean).join(' / ');
 return ev.map(e=>{const desc=String(e.descricao||e.description||'').trim(),det=String(e.detalhe||e.detail||'').trim();const titulo=desc&&!/^\d{1,4}$/.test(desc)?desc:(det||e.tipo||desc||'Ocorrência Correios');return {titulo,descricao:det===titulo?'':det||((desc!==titulo)?desc:''),data:e.dtHrCriado||e.dataHora||e.data||null,local:local(e.unidade)||null,destino:local(e.unidadeDestino||e.destino)||null,unidade:e.unidade?.nome||e.unidade?.tipo||null,codigo:e.codigo||null,fonte:'Correios API Rastro',oficial:true};});
}
function indiceCorreiosV594(eventos,status){
 if(!eventos.length)return indiceEtapaTimeline([],status);
 let idx=0;
 for(const e of eventos){
  const t=textoNormalizadoTimeline((e.titulo||'')+' '+(e.descricao||''));
  if(/etiqueta emitida|aguardando postagem|pre[- ]?postag|prepostad|pre[- ]?atendid/.test(t))continue;
  if(/nao entregue|entrega nao realizada|tentativa de entrega|devolu|cancelad/.test(t))continue;
  if(/objeto entregue|entregue ao destinatario|entrega realizada|recebido pelo destinatario/.test(t)){if(status==='entregue'||status==='recebido')idx=5;continue;}
  if(/saiu.*para.*entrega|saida.*para.*entrega|em rota de entrega/.test(t)){idx=Math.max(idx,4);continue;}
  if(/objeto em transferencia|em transferencia|encaminhad|objeto em transito/.test(t)){idx=Math.max(idx,2);continue;}
  if(/unidade de destino|unidade de distribuicao.*destino|chegou.*destino/.test(t)){idx=Math.max(idx,3);continue;}
  if(/objeto postado|postado apos|recebido pelos correios/.test(t))idx=Math.max(idx,1);
 }
 return idx;
}

/* V595 — ocultar rastros técnicos antigos da lista, sem alterar o histórico. */
function resumirErroRodoV595(v){
 const s=String(v||'');
 if(!/rodonaves|falha no token de rastreio/i.test(s))return s;
 const n=s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/login ou senha invalid|invalid_grant|invalid credentials|invalid password/.test(n))return 'Rodonaves: login ou senha recusados. Confira em Gerenciar APIs → Rodonaves.';
 if(/rodonaves\.framework|tokenendpointcontroller/.test(n))return 'Rodonaves: falha de autenticação. Confira as credenciais atuais na Central de Integrações.';
 return s;
}

/* V601 — pausa apenas Rodonaves na fila manual; não interfere nas outras transportadoras. */
function rastPausarRodonavesV601(x,status){return /^RODONAVES_(TOKEN_(RECUSADO|PAUSADO|FALHA)|CADASTRO)$/.test(String(x?.codigo||''))||[401,403,429].includes(Number(status));}

// Conferência de vendedoras nas saídas ativas. Não aciona APIs de transporte.
function podeConferirVendedoras639(){
  return usuarioPodeModuloEmail() && !usuarioEhVendedoraRastreio();
}
async function paginasVend639(consulta){
  const lista=[];
  for(let i=0;;){
    const {data,error}=await consulta().order('id').range(i,i+499);
    if(error)throw error;
    lista.push(...data);
    if(data.length<500)return lista;
    i+=data.length;
  }
}
function clienteVend639(r,agenda,indices){
  const {ids,docs,nomes}=indices;
  const a=agenda && (!agenda.transportadora_id || !r.transportadora_id ||
    String(agenda.transportadora_id)===String(r.transportadora_id)) ? agenda : null;
  if(r.cliente_id && a?.cliente_id && String(r.cliente_id)!==String(a.cliente_id))return null;
  const id=r.cliente_id||a?.cliente_id;
  const doc=rastDigitosV415(a?.documento);
  if(id){
    const c=ids.get(String(id));
    if(doc && c?.cpf_cnpj && rastDigitosV415(c.cpf_cnpj)!==doc)return null;
    return c;
  }
  if(doc)return [11,14].includes(doc.length)?docs.get(doc)||null:null;
  return nomes.get(rastNomeV415(r.parceiro_nome))||null;
}
function indicesVend639(clientes){
  const ids=new Map(),docs=new Map(),nomes=new Map();
  function unico(m,k,c){if(k)m.set(k,m.has(k)?null:c)}
  for(const c of clientes){
    ids.set(String(c.id),c);
    unico(docs,rastDigitosV415(c.cpf_cnpj),c);
    unico(nomes,rastNomeV415(c.nome),c);
  }
  return {ids,docs,nomes};
}
async function salvarRastroVend639(r,c,vid){
  if(!podeConferirVendedoras639()||r.vendedora_id)throw Error('Vínculo indisponível.');
  const patch={vendedora_id:vid};
  if(c&&!r.cliente_id)patch.cliente_id=c.id;
  let q=banco.from('logistica_rastreamentos').update(patch).eq('id',r.id)
    .eq('sentido','saida').is('vendedora_id',null);
  for(const k of ['cliente_id','coleta_agendamento_id','status','parceiro_nome','transportadora_id'])
    q=r[k]==null?q.is(k,null):q.eq(k,r[k]);
  const {data,error}=await q.select('id,cliente_id,vendedora_id').maybeSingle();
  if(error||!data)throw error||Error('Pedido alterado. Confira novamente.');
  Object.assign(r,data);
  const local=rastreamentosLogistica.find(x=>String(x.id)===String(r.id));
  if(local)Object.assign(local,data);
  const campo=ce('vendSaida639-'+r.id);
  if(campo)campo.textContent='👩‍💼 '+nomeVendedoraRastreioV415(r);
}
async function salvarGrupoVend639(g,vid){
  const c=g.cliente;
  if(!podeConferirVendedoras639())throw Error('Acesso indisponível.');
  if(c&&!c.vendedora_id){
    const {data,error}=await banco.from('email_clientes').update({vendedora_id:vid})
      .eq('id',c.id).is('vendedora_id',null).select('id,vendedora_id').maybeSingle();
    if(error||!data)throw error||Error('Cadastro alterado. Confira novamente.');
    Object.assign(c,data);
    const local=emailClientes.find(x=>String(x.id)===String(c.id));
    if(local)local.vendedora_id=data.vendedora_id;
  }
  if(c&&String(c.vendedora_id)!==String(vid))throw Error('Cadastro divergente.');
  for(const r of g.pedidos)if(!r.vendedora_id)await salvarRastroVend639(r,c,vid);
}
async function conferirVendedoras639(){
  const inicio=ce('conferirVend639');
  if(inicio.disabled||!podeConferirVendedoras639())return;
  inicio.disabled=true;
  const d=document.createElement('dialog');
  d.id='dialogVend639';
  d.setAttribute('aria-labelledby','tituloVend639');
  d.innerHTML=`<style>
  #dialogVend639{width:min(870px,94vw);max-height:90vh;border:0;border-radius:18px;color:#262442;padding:0;box-shadow:0 15px 70px #18123340}
  #dialogVend639::backdrop{background:#19163888}
  #dialogVend639 section{padding:20px;display:flex;flex-direction:column;max-height:88vh;box-sizing:border-box;gap:12px}
  #dialogVend639 h2{margin:0;font-size:20px}
  #dialogVend639 progress{width:100%;accent-color:#594ba5;height:12px}
  #dialogVend639 main{overflow:auto;min-height:0}
  #dialogVend639 article{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr) minmax(0,1fr);align-items:center;gap:12px;border-bottom:1px solid #e8e5f5;padding:13px 6px;overflow-wrap:anywhere;font-size:14px}
  #dialogVend639 small{display:block;color:#655f80;margin-top:4px}
  #dialogVend639 select{width:100%;min-width:0;margin:0}
  #dialogVend639 footer{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap}
  @media(max-width:600px){#dialogVend639 article{grid-template-columns:1fr;gap:6px}}
  </style><section><h2 id="tituloVend639">Vendedoras · Saídas em trânsito</h2>
  <progress aria-label="Progresso"></progress><div role="status">Consultando pedidos, clientes e vendedoras…</div>
  <small></small><main></main><footer><button type="button" class="btn azul" disabled>Fechar</button>
  <button type="button" class="btn verde" style="display:none">Salvar selecionadas</button></footer></section>`;
  document.body.append(d);
  const barra=d.querySelector('progress'),status=d.querySelector('[role=status]'),lista=d.querySelector('main'),nota=d.querySelector('small');
  const [fechar,salvar]=d.querySelectorAll('button');
  const grupos=new Map();
  let erros=0,auto=0,total=0;
  const selecionados=()=>[...grupos.values()].filter(g=>g.select?.value);
  function sair(){
    if(!fechar.disabled&&(!selecionados().length||confirm('Fechar sem salvar as escolhas pendentes?')))d.close();
  }
  fechar.onclick=sair;
  d.oncancel=e=>{e.preventDefault();sair()};
  d.onclose=()=>{inicio.disabled=false;d.remove()};
  d.showModal();
  function progresso(i,n,msg){
    barra.max=n||1;barra.value=n?i:1;
    status.textContent=msg+' '+i+' de '+n+' • '+Math.round(barra.value/barra.max*100)+'%';
  }
  function resumo(){
    status.textContent='Pedidos verificados: '+total+' • Vínculos automáticos: '+auto+' • Pendências: '+grupos.size;
    nota.textContent=(erros?'Falhas de gravação: '+erros+'. Repita a conferência. ':'')+
      (grupos.size?'Escolha a vendedora ao lado de cada cliente. A seleção será salva no cadastro e nos pedidos listados, salvo indicação em contrário.':
      erros?'':'Nenhuma vendedora pendente.');
    salvar.style.display=grupos.size?'':'none';
    salvar.disabled=!selecionados().length;
  }
  try{
    const [saidas,clientes,vendas]=await Promise.all([
      paginasVend639(()=>banco.from('logistica_rastreamentos').select('id,cliente_id,vendedora_id,coleta_agendamento_id,transportadora_id,parceiro_nome,numero_nfe,status,status_api,ultima_ocorrencia,frete_transportadoras(nome)').eq('sentido','saida').not('status','in','(entregue,recebido,cancelado)')),
      paginasVend639(()=>banco.from('email_clientes').select('id,nome,cpf_cnpj,vendedora_id')),
      paginasVend639(()=>banco.from('email_vendedoras').select('id,nome'))
    ]);
    if(!podeConferirVendedoras639())throw Error('Acesso indisponível.');
    const ativos=saidas.filter(r=>!correiosCanceladoV466(r)&&!correiosAguardandoPostagem(r));
    total=ativos.length;
    const agendas=new Map(),indices=indicesVend639(clientes);
    const ids=[...new Set(ativos.filter(r=>!r.vendedora_id).map(r=>r.coleta_agendamento_id).filter(Boolean))];
    for(let i=0;i<ids.length;i+=100){
      const {data,error}=await banco.from('coleta_agendamentos').select('id,cliente_id,transportadora_id,documento:dados->>cnpj_destino').in('id',ids.slice(i,i+100));
      if(error)throw error;
      for(const a of data)agendas.set(String(a.id),a);
    }
    vendas.sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR'));
    for(const v of vendas){
      const local=emailVendedoras.find(x=>String(x.id)===String(v.id));
      if(local)local.nome=v.nome;else emailVendedoras.push(v);
    }
    rastClientesV415=clientes;rastClientesAtualizadosV465=Date.now();
    progresso(0,total,'Verificando');
    for(const [i,r] of ativos.entries()){
      if(r.vendedora_id){
        const local=rastreamentosLogistica.find(x=>String(x.id)===String(r.id));
        if(local)local.vendedora_id=r.vendedora_id;
        const campo=ce('vendSaida639-'+r.id);
        if(campo)campo.textContent='👩‍💼 '+nomeVendedoraRastreioV415(r);
      }else{
        const c=clienteVend639(r,agendas.get(String(r.coleta_agendamento_id)),indices);
        if(c?.vendedora_id){
          try{await salvarRastroVend639(r,c,c.vendedora_id);auto++}catch{erros++}
        }else{
          const key=c?'c'+c.id:'r'+r.id;
          if(!grupos.has(key))grupos.set(key,{cliente:c,nome:c?.nome||r.parceiro_nome||'Cliente sem nome',pedidos:[]});
          grupos.get(key).pedidos.push(r);
        }
      }
      progresso(i+1,total,'Verificando');
      if(total<=100||i%20===0)await new Promise(resolve=>setTimeout(resolve,18));
    }
    for(const g of [...grupos.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'))){
      const row=g.row=document.createElement('article');
      row.innerHTML='<div><strong></strong><small></small></div><div></div><select></select>';
      row.querySelector('strong').textContent=g.nome;
      row.querySelector('small').textContent=(g.cliente?'':'Sem cadastro identificado com segurança • Só no rastreio • ')+
        g.pedidos.map(r=>r.numero_nfe?'NF '+r.numero_nfe:'Pedido '+String(r.id).slice(-6)).join(', ');
      row.children[1].textContent=[...new Set(g.pedidos.map(r=>r.frete_transportadoras?.nome||'Transportadora não informada'))].join(', ');
      const sel=g.select=row.querySelector('select');
      sel.setAttribute('aria-label','Vendedora de '+g.nome);
      sel.add(new Option('Selecionar vendedora',''));
      for(const v of vendas)sel.add(new Option(v.nome,v.id));
      sel.onchange=()=>{salvar.disabled=!selecionados().length};
      lista.append(row);
    }
    resumo();
    if(grupos.size&&!vendas.length)nota.textContent='Nenhuma vendedora cadastrada disponível.';
    salvar.onclick=async()=>{
      const fila=selecionados();
      salvar.disabled=fechar.disabled=true;
      grupos.forEach(g=>g.select.disabled=true);
      let feitos=0,falhas=0;
      for(const g of fila){
        try{
          await salvarGrupoVend639(g,g.select.value);
          grupos.delete(g.cliente?'c'+g.cliente.id:'r'+g.pedidos[0].id);
          g.row.remove();
        }catch{
          falhas++;
          g.row.querySelector('small').textContent='Gravação incompleta. Repita a conferência para verificar os vínculos.';
          g.select.value='';g.falhou=true;
        }
        progresso(++feitos,fila.length,'Salvando');
      }
      grupos.forEach(g=>g.select.disabled=!!g.falhou);
      fechar.disabled=false;resumo();
      status.textContent+=' • Seleções salvas: '+(feitos-falhas)+(falhas?' • Falhas: '+falhas:'');
    };
  }catch(e){
    lista.replaceChildren();barra.style.display='none';
    status.textContent='Conferência interrompida. '+(e.message||'Tente novamente.');
  }finally{fechar.disabled=false}
}
