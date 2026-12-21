const SUPABASE_URL = "https://xrtpidsqbfdlgjefuobs.supabase.co";
const SUPABASE_KEY = "sb_publishable_TuEwsTMsGX2mXkRGxzTrcw_WXWooOxj";
let bancoFinanceiroOrigem=SUPABASE_URL;
function definirBancoFinanceiroOrigem(url){if([SUPABASE_URL,'https://drtgtwwsbxrmqcaabzcs.supabase.co'].includes(url))bancoFinanceiroOrigem=url;}
let banco = null;
let realtimeIniciado = false;

let portalSessaoExpirando=false;
/* REST / Storage somente pelo servidor após login; segredo nunca exposto. */
async function financeiro02Fetch(input, init) {
  const request = new Request(input, init);
  const target = new URL(request.url);
  const proxied = /^\/rest\/v1\/|^\/storage\/v1\/object\//.test(target.pathname);
  if(target.origin !== SUPABASE_URL || !proxied) return fetch(request);
  if(!usuarioLogado||portalSessaoExpirando)return new Response(JSON.stringify({code:"PORTAL_FINANCEIRO02",message:"Faça login para acessar o portal."}),{status:401,headers:{"Content-Type":"application/json"}});
  const headers = new Headers(request.headers);
  ["apikey","authorization","x-client-info"].forEach(name => headers.delete(name));
  const body = /^(GET|HEAD)$/i.test(request.method) ? undefined : await request.arrayBuffer();
  const response=await fetch("/api/integracoes?action=portal-data&path="+encodeURIComponent(target.pathname+target.search),{
    method:request.method,headers,body,credentials:"same-origin",cache:"no-store"
  });
  if(response.status===400&&target.pathname.startsWith('/rest/v1/')){
    // Sem parâmetros, mensagens do banco, conteúdo ou credenciais.
    const recurso=target.pathname.split('/')[3];
    response.clone().json().then(d=>{
      const codigo=String(d?.code||'');
      console.warn('[Portal HTTP 400]',request.method,/^[a-z_][a-z0-9_]{0,63}$/i.test(recurso)?recurso:'REST',
        /^(PGRST\d{3}|[0-9A-Z]{5})$/.test(codigo)?codigo:'sem código');
    }).catch(()=>{});
  }
  if(response.status===401&&usuarioLogado&&!portalSessaoExpirando){portalSessaoExpirando=true;localStorage.removeItem("usuarioLogado");if(monitoramentoPerfilIntervalo)clearInterval(monitoramentoPerfilIntervalo);sessionStorage.setItem("sf02SessaoExpirada","1");location.reload()}
  return response;
}
let registroNotificacaoMobile = null;
let monitoramentoPerfilIntervalo = null;
let ultimaNotificacaoPerfilId = null;
let monitoramentoPerfilPreparado = false;
let monitoramentoUltimaConsultaV557=0, monitoramentoBloqueadoAteV557=0, relatorioPendenteV557=false;
function telaFinanceiraV557(){return ['dashboard','relatorios','historico'].some(id=>document.getElementById(id)?.style.display==='block')}


async function prepararNotificacaoMobile(){
  if(!("serviceWorker" in navigator)) return null;

  try{
    registroNotificacaoMobile=await navigator.serviceWorker.register(
      "/service-worker-notificacoes.js?v=2",
      {scope:"/"}
    );

    await registroNotificacaoMobile.update();
    registroNotificacaoMobile=await navigator.serviceWorker.ready;

    console.log("Service Worker de notificações ativo:",registroNotificacaoMobile.scope);
    return registroNotificacaoMobile;
  }catch(erro){
    console.warn("Não foi possível registrar o Service Worker de notificações:",erro);
    return null;
  }
}

let realtimeNotificacoesIniciado = false;
let notificacoesSistema = [];


let promessaCarregarSupabase = null;

function carregarSupabase(){
  if(banco){
    window.banco = banco;
    return Promise.resolve(banco);
  }

  if(promessaCarregarSupabase){
    return promessaCarregarSupabase;
  }

  promessaCarregarSupabase = new Promise((resolve, reject) => {
    const finalizar = () => {
      try{
        if(!banco){
          banco = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {global:{fetch:financeiro02Fetch}});
        }
        window.banco = banco;
        resolve(banco);
      }catch(erro){
        promessaCarregarSupabase = null;
        reject(erro);
      }
    };

    if(window.supabase){
      finalizar();
      return;
    }

    let script = document.querySelector('script[data-supabase-sdk="true"]');

    if(!script){
      script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      script.async = true;
      script.dataset.supabaseSdk = "true";
      document.head.appendChild(script);
    }

    script.addEventListener("load", () => {
      if(window.supabase){
        finalizar();
      }else{
        promessaCarregarSupabase = null;
        reject(new Error("Supabase não carregou"));
      }
    }, {once:true});

    script.addEventListener("error", () => {
      promessaCarregarSupabase = null;
      reject(new Error("Falha ao carregar Supabase"));
    }, {once:true});

    setTimeout(() => {
      if(!banco){
        promessaCarregarSupabase = null;
        reject(new Error("Tempo limite ao carregar Supabase"));
      }
    }, 15000);
  });

  return promessaCarregarSupabase;
}

function bancoPronto(){
  if(banco) return true;
  alert("O sistema ainda está conectando. Aguarde alguns segundos e tente novamente.");
  return false;
}

function mostrarCarregando(texto){
  const box = document.getElementById("carregandoSistema");
  if(!box) return;
  box.innerHTML = texto || "Carregando...";
  box.style.display = "block";
}

function esconderCarregando(){
  const box = document.getElementById("carregandoSistema");
  if(box) box.style.display = "none";
}

let usuarioLogado = null;
let grafico = null;
let listaBancos = [];
let todosBoletos = [];
let filtroDashboard = "data";
let filtroHistorico = "semana";
let dataDashboardEspecifica = formatarDataInput(new Date());
let dataDashboardInicio = formatarDataInput(new Date());
let dataDashboardFim = formatarDataInput(new Date());
let dataHistoricoEspecifica = "";
let filtroNomeHistorico = "";
let sistemaJaCarregado = false;
let timerAtualizacaoTempoReal = null;
let intervaloSincronizacao = null;
let bancosJaCarregados = false;
let notificacoesRecebidas = new Set();
let atualizacaoPendenteEnquantoEdita = false;
let formularioRelatorioAlterado = false;

function usuarioEhVendedoraRastreio(){ return usuarioLogado?.tipo === "vendedora_rastreio"; }
function usuarioEhGerenteRastreio(){ return usuarioLogado?.tipo === "gerente_rastreio"; }
function usuarioEhComercialRastreio(){ return usuarioEhVendedoraRastreio() || usuarioEhGerenteRastreio(); }
function usuarioPodeGerarRelatorioEmail(){ return !!usuarioLogado && ["financeiro","admin","vendedora_rastreio"].includes(usuarioLogado.tipo); }

// V62: resolve a carteira da vendedora de forma tolerante a cadastros antigos/duplicados.
function idsVendedoraUsuario(){
  if(!usuarioEhVendedoraRastreio()) return new Set();
  const ids=new Set();
  const idDireto=String(usuarioLogado?.vendedora_id||"").trim();
  if(idDireto) ids.add(idDireto);

  const norm=v=>normalizarNomeEmail(String(v||""));
  const nomeUsuario=norm(usuarioLogado?.nome_exibicao||usuarioLogado?.login||"");
  const emailsUsuario=new Set([
    String(usuarioLogado?.email_recebimento||"").trim().toLowerCase(),
    String(usuarioLogado?.email_remetente||"").trim().toLowerCase()
  ].filter(Boolean));

  let referencia=(emailVendedoras||[]).find(v=>String(v.id)===idDireto);
  const nomeRef=norm(referencia?.nome||nomeUsuario);
  const emailRef=String(referencia?.email||"").trim().toLowerCase();
  if(emailRef) emailsUsuario.add(emailRef);

  (emailVendedoras||[]).forEach(v=>{
    const vn=norm(v?.nome||"");
    const ve=String(v?.email||"").trim().toLowerCase();
    const mesmoNome=!!nomeRef && vn===nomeRef;
    const nomeLogin=!!nomeUsuario && vn===nomeUsuario;
    const mesmoEmail=!!ve && emailsUsuario.has(ve);
    if(mesmoNome||nomeLogin||mesmoEmail) ids.add(String(v.id));
  });
  return ids;
}
function clientePertenceVendedoraUsuario(cliente){
  if(!usuarioEhVendedoraRastreio()) return true;
  const ids=idsVendedoraUsuario();
  return ids.has(String(cliente?.vendedora_id||""));
}
function nomesClientesVendedoraUsuario(){
  return new Set((emailClientes||[]).filter(clientePertenceVendedoraUsuario).map(c=>normalizarNomeEmail(c?.nome||"")).filter(Boolean));
}
function usuarioPodeModuloEmail(){ return !!usuarioLogado && ["financeiro","admin","vendedora_rastreio","gerente_rastreio"].includes(usuarioLogado.tipo); }
function emailRecebimentoUsuario(){
  if(usuarioLogado?.email_recebimento) return String(usuarioLogado.email_recebimento).trim();
  const v=(emailVendedoras||[]).find(x=>String(x.id)===String(usuarioLogado?.vendedora_id||""));
  return String(v?.email||"").trim();
}
function emailRemetenteUsuario(){
  if(usuarioLogado?.email_remetente) return String(usuarioLogado.email_remetente).trim();
  if(usuarioLogado?.tipo === "financeiro") return "faturamento@sofisticatto1.com.br";
  const v=(emailVendedoras||[]).find(x=>String(x.id)===String(usuarioLogado?.vendedora_id||""));
  if(usuarioEhComercialRastreio()) return String(v?.email||"").trim();
  return String(v?.email || "faturamento@sofisticatto1.com.br").trim();
}
function nomeRemetenteUsuario(){
  if(usuarioLogado?.nome_exibicao) return String(usuarioLogado.nome_exibicao).trim();
  const v=(emailVendedoras||[]).find(x=>String(x.id)===String(usuarioLogado?.vendedora_id||""));
  return String(v?.nome || usuarioLogado?.login || "Sofisticatto Cosméticos").trim();
}
function atualizarRemetenteAtualEmail(){
  const box=document.getElementById("emailRemetenteAtual");
  if(!box) return;
  const email=emailRemetenteUsuario();
  const nome=nomeRemetenteUsuario();
  box.innerHTML=email
    ? `<b>Remetente deste login:</b> ${escaparHtmlEmail(nome)} &lt;${escaparHtmlEmail(email)}&gt;`
    : `<b>Remetente deste login:</b> <span style="color:#c0392b">não cadastrado. Peça ao administrador para informar o e-mail remetente no usuário.</span>`;
}
function configurarCadastroClientesPorPerfil(){
  const sel=document.getElementById("emailClienteVendedora");
  const imp=document.getElementById("importadorClienteVendedora");
  if(usuarioEhVendedoraRastreio()){
    if(sel){ sel.value=String(usuarioLogado?.vendedora_id||""); sel.disabled=true; }
    if(imp){ imp.value=String(usuarioLogado?.vendedora_id||""); imp.disabled=true; }
  }else{
    if(sel) sel.disabled=false;
    if(imp) imp.disabled=false;
  }
  atualizarEmailVendedoraAutomatico?.();
}
// V509 — perfil Cobrança: emissão individual e acompanhamento, sem permissões administrativas.
function usuarioEhCobrancaV293(){ return usuarioLogado?.tipo === "cobranca"; }
function cobrancaJaEmitidaV293(x){
  const st=String(x?.status||'');
  const bc=typeof codigoBancoCobranca==='function'?codigoBancoCobranca(x?.banco_nome||x?.banco||''):String(x?.banco||'').toLowerCase();
  if(!['aberto','pago','vencido','cancelado'].includes(st)) return false;
  if(bc==='bb') return !!String(x?.nosso_numero||'').trim();
  if(bc==='bradesco') return !!(String(x?.linha_digitavel||'').trim()||String(x?.nosso_numero||'').trim()||String(x?.bradesco_nosso_numero||'').trim());
  return false;
}
function negarOperacaoCobrancaV293(){
  if(!usuarioEhCobrancaV293()) return false;
  alert('Perfil Cobrança: esta operação não é permitida. Este usuário pode consultar, atualizar status, imprimir boletos já emitidos e gerar relatórios.');
  return true;
}
function configurarIntegracaoPerfilCobrancaV293(){
  if(!usuarioEhCobrancaV293()) return;
  const abaEmissao=document.getElementById('cobTabEmissao');if(abaEmissao)abaEmissao.style.display='inline-flex';
  ['cobTabMassa','cobTabCredenciais','cobTabRegularizacao'].forEach(id=>{const e=document.getElementById(id);if(e)e.style.display='none';});
  const pend=document.querySelector('#cobFiltroStatus option[value="pendente_integracao"]'); if(pend) pend.remove();
  const aviso=document.querySelector('.cobranca-integracao-aviso');
  if(aviso) aviso.textContent='Perfil Cobrança: emissão individual, consulta bancária, segunda via e atualização de status por título ou em lotes BB/Bradesco. Alterações contratuais, baixas, emissão em massa e credenciais continuam restritas.';
  mostrarAbaIntegracaoBancaria('historico');
}

function podeJornada619(){return ["admin","financeiro","cobranca","banco"].includes(usuarioLogado?.tipo);}
function configurarInterfacePorPerfil(){
  const jornada=document.getElementById('btnJornada');
  if(jornada)jornada.style.display=podeJornada619()?'flex':'none';
  const reg530=document.getElementById("cobTabRegularizacao");if(reg530)reg530.style.display=["admin","financeiro"].includes(usuarioLogado?.tipo)?"inline-flex":"none";
  const cd=document.getElementById("btnCentralDocumentos");if(cd)cd.style.display=usuarioLogado?"block":"none";
  const pf=document.getElementById("btnProdutosFaltas");if(pf)pf.style.display=usuarioLogado&&usuarioLogado.tipo!=="entregador"?"block":"none";
  const cp=document.getElementById("btnContasPagar");if(cp)cp.style.display=["admin","financeiro","banco"].includes(usuarioLogado?.tipo)?"block":"none";
  configurarAbasBancoV562();
  const comercial=usuarioEhComercialRastreio();
  const entregador=usuarioLogado?.tipo==="entregador";
  const cobranca=usuarioEhCobrancaV293();
  if(cobranca){
    ["btnDashboard","btnRelatorios","btnHistoricoFinanceiro","btnCorridas","btnEnvioDocumentos","btnSefazFiscal","btnAdmin"].forEach(id=>{const e=document.getElementById(id);if(e)e.style.display="none";});
    const bi=document.getElementById("btnIntegracaoBancaria"); if(bi)bi.style.display="block";
    const notif=document.querySelector(".notificacao-box"); if(notif)notif.style.display="none";
    setTimeout(configurarIntegracaoPerfilCobrancaV293,0);
    return;
  }
  ["btnDashboard","btnRelatorios","btnHistoricoFinanceiro"].forEach(id=>{const e=document.getElementById(id);if(e)e.style.display=(comercial||entregador)?"none":"block"});
  const btnFiscal=document.getElementById("btnSefazFiscal");
  if(btnFiscal)btnFiscal.style.display=["admin","financeiro"].includes(usuarioLogado?.tipo)?"block":"none";
  const btnCorridas=document.getElementById("btnCorridas");
  if(btnCorridas) btnCorridas.style.display=(usuarioLogado?.tipo==="admin"||usuarioLogado?.tipo==="financeiro"||entregador)?"block":"none";
  const dashCorr=document.getElementById("dashboardCorridasBox");
  if(dashCorr) dashCorr.style.display=entregador?"none":"block";
  const notif=document.querySelector(".notificacao-box");
  if(notif) notif.style.display=entregador?"none":"block";
  if(entregador) document.querySelectorAll(".corridas-admin-only").forEach(e=>e.style.display="none");
  document.querySelectorAll(".corridas-driver-only").forEach(e=>{
    if(!entregador){ e.style.display="none"; return; }
    // V143: a classe possui display:none no CSS. Limpar o inline não a torna visível.
    // Exibe somente os BOTÕES das três abas; o conteúdo é aberto por mostrarAbaCorridas().
    e.style.display = e.tagName === "BUTTON" ? "inline-flex" : "none";
  });
  const btnDoc=document.getElementById("btnEnvioDocumentos");
  if(btnDoc) btnDoc.style.display=usuarioPodeModuloEmail()?"block":"none";
  if(entregador) return;
  if(usuarioLogado?.tipo==="admin"){
    // Todas as abas operacionais do menu, sem exibir áreas exclusivas do motorista.
    document.querySelectorAll('.menu button[onclick^="mostrarSecao("]').forEach(e=>{e.hidden=false;e.style.display="block";});
    document.querySelectorAll('#envioDocumentos button[onclick^="mostrarAbaEmail("]').forEach(e=>{e.hidden=false;e.style.display="inline-flex";});
    return;
  }
  if(!comercial) return;
  // V236: a gerente de vendas também pode acessar o Relatório de Faturas dos Correios.
  // Vendedoras continuam sem acesso à aba Correios.
  const permitidas=new Set(["Coletas","Preparar","Clientes","Historico"]);
  if(usuarioEhGerenteRastreio()) permitidas.add("Correios");
  // Gerador de documentos permitido para a vendedora, sem liberar cadastros financeiros.
  if(usuarioEhVendedoraRastreio()) permitidas.add("Gerador");
  ["Logistica","Preparar","Gerador","Etiquetas","Envelope","Correios","CobrancaBancaria","Cotacoes","Coletas","Integracoes","Clientes","Vendedoras","Assinaturas","Historico"].forEach(n=>{
    const b=document.getElementById("emailAba"+n); if(b)b.style.display=permitidas.has(n)?"inline-flex":"none";
  });
  ["Nova","Historico","Entradas","Transportadoras","Modelos"].forEach(n=>{const b=document.getElementById("coletaTab"+n);if(b)b.style.display="none"});
  ["Rodonaves","Saidas","Entregues"].forEach(n=>{const b=document.getElementById("coletaTab"+n);if(b)b.style.display="inline-flex"});
}

let loginEmAndamentoV614=false;
async function entrar(){
  if(loginEmAndamentoV614)return;
  const login=document.getElementById("login").value.trim();
  const senha=document.getElementById("senha").value;
  if(!login || !senha){alert("Preencha login e senha");return;}
  const botao=document.getElementById("btnEntrarV614");
  loginEmAndamentoV614=true;
  if(botao){botao.disabled=true;botao.textContent="Entrando...";}
  try{
    const response=await fetch("/api/integracoes?action=portal-auth",{
      method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({login,senha})
    });
    const data=await response.json();
    if(!response.ok || !data.ok || !data.usuario){
      alert(data.erro||"Login ou senha inválidos");return;
    }
    definirBancoFinanceiroOrigem(data.bancoUrl);
    usuarioLogado=data.usuario;
    localStorage.setItem("usuarioLogado",JSON.stringify(usuarioLogado));
    document.getElementById("senha").value="";
    iniciarSistema();
    verificarBancosNoLoginV557();
  }catch(e){
    console.error("Login Financeiro02:",e.message);
    alert("Não foi possível validar o login no Financeiro02.");
  }finally{
    loginEmAndamentoV614=false;
    if(botao){botao.disabled=false;botao.textContent="Entrar";}
  }
}

async function verificarBancosNoLoginV557(){
 // Sessão já autenticada. A checagem não bloqueia a entrada, não recebe senha.
 try{
  const r=await fetch('/api/integracoes?action=portal-auth&health=1',{credentials:'same-origin',cache:'no-store'});
  if(!r.ok)return;
  const j=await r.json();
  if(Array.isArray(j.bancos)){window.statusBancosV557=j.bancos;console.info('Disponibilidade dos bancos (login)',j.bancos);}
 }catch(e){console.warn('Verificação de bancos indisponível; sessão preservada.')}
}
function iniciarSistema(){
  document.getElementById("loginTela").style.display = "none";
  document.getElementById("usuarioInfo").innerHTML = "Usuário: <b>" + usuarioLogado.login + "</b><br>Tipo: <b>" + usuarioLogado.tipo + "</b>";
  atualizarBotaoNotificacao();
  document.getElementById("btnAdmin").style.display = usuarioLogado.tipo === "admin" ? "block" : "none";
  document.getElementById("btnEtiquetasTerceirizados").style.display = ["admin","financeiro"].includes(usuarioLogado.tipo) ? "block" : "none";
  document.getElementById("btnEnvioDocumentos").style.display = usuarioPodeModuloEmail() ? "block" : "none";
  const btnIntegracaoBancaria=document.getElementById("btnIntegracaoBancaria");
  if(btnIntegracaoBancaria) btnIntegracaoBancaria.style.display = ["financeiro","banco","admin","cobranca"].includes(usuarioLogado.tipo) ? "block" : "none";
  document.getElementById("boxNovoRelatorio").style.display = usuarioLogado.tipo === "banco" ? "none" : "block";
  configurarInterfacePorPerfil();
  iniciarRealtime();iniciarRealtimeNotificacoes();iniciarMonitoramentoPerfilFallback();
  if(["admin","financeiro","banco","cobranca","entregador","vendedora_rastreio","gerente_rastreio"].includes(usuarioLogado.tipo))carregarNotificacoesPersistentes();
  if(usuarioLogado.tipo==="entregador"){ mostrarSecao("corridas"); setTimeout(()=>mostrarAbaCorridas("minhas"),30); }
  else if(usuarioEhCobrancaV293()){ mostrarSecao("integracaoBancaria"); setTimeout(configurarIntegracaoPerfilCobrancaV293,30); }
  else if(usuarioEhComercialRastreio()){ mostrarSecao("envioDocumentos"); mostrarAbaEmail("coletas"); setTimeout(()=>mostrarPainelColeta("rodonaves"),50); }
  else { mostrarDashboardHoje(); mostrarSecao("dashboard"); }
  if(["admin","financeiro","banco"].includes(usuarioLogado.tipo)) carregarRelatorios();
  carregarUsuarios();
  if(["admin","financeiro","entregador"].includes(usuarioLogado.tipo)){
    setTimeout(()=>carregarModuloCorridas?.(),80);
  }

  if(usuarioLogado.tipo === "financeiro"){
    carregarVendedorasEmail().then(() => { atualizarRemetenteAtualEmail(); return carregarClientesEmail(); }).catch(erro => {
      console.error("Não foi possível carregar a lista rápida de clientes:", erro);
    });
  }
}

function mostrarSecao(secao){
  const jornada619=document.getElementById('jornada');
  if(jornada619)jornada619.style.display='none';
  if(secao==='jornada'&&!podeJornada619()){alert('Acesso restrito.');return;}
  const cd=document.getElementById("centralDocumentos");if(cd)cd.style.display="none";
  const pf=document.getElementById("produtosFaltas");if(pf)pf.style.display="none";
  if(secao==="produtosFaltas"&&(!usuarioLogado||usuarioLogado.tipo==="entregador")){alert("Acesso restrito.");secao="dashboard";}
  if(secao==="centralDocumentos"&&!usuarioLogado){alert("Acesso restrito.");secao="dashboard";}
  const cp=document.getElementById("contasPagar");if(cp)cp.style.display="none";
  if(secao==="contasPagar"&&!["admin","financeiro","banco"].includes(usuarioLogado?.tipo)){alert("Acesso restrito ao Financeiro, Banco e Administração.");secao="dashboard";}
  document.getElementById("dashboard").style.display = "none";
  document.getElementById("relatorios").style.display = "none";
  document.getElementById("historico").style.display = "none";
  document.getElementById("admin").style.display = "none";
  document.getElementById("envioDocumentos").style.display = "none";
  const secFiscal=document.getElementById("sefazFiscal");if(secFiscal)secFiscal.style.display="none";
  const integracaoBancariaSec=document.getElementById("integracaoBancaria"); if(integracaoBancariaSec)integracaoBancariaSec.style.display="none";
  const corridasSec=document.getElementById("corridas"); if(corridasSec)corridasSec.style.display="none";
  const tercSec=document.getElementById("etiquetasTerceirizados");if(tercSec)tercSec.style.display="none";

  if(usuarioLogado?.tipo==="entregador" && !["corridas","centralDocumentos"].includes(secao)){
    secao="corridas";
  }
  if(secao==="etiquetasTerceirizados" && !["admin","financeiro"].includes(usuarioLogado?.tipo)){alert("Acesso restrito.");secao="dashboard";}
  if(secao==="sefazFiscal" && !["admin","financeiro"].includes(usuarioLogado?.tipo)){alert("Acesso restrito à área fiscal.");secao="dashboard";}
  if(usuarioEhCobrancaV293() && !["integracaoBancaria","centralDocumentos","produtosFaltas","jornada"].includes(secao)){ secao="integracaoBancaria"; }
  if(secao === "envioDocumentos" && !usuarioPodeModuloEmail()){
    alert("Seu usuário não possui acesso a esta área.");
    secao = "dashboard";
  }
  if(secao === "integracaoBancaria" && !["financeiro","banco","admin","cobranca"].includes(usuarioLogado?.tipo)){
    alert("Seu usuário não possui acesso à Integração Bancária.");
    secao = "dashboard";
  }

  document.getElementById(secao).style.display = "block";
  if(telaFinanceiraV557()&&sistemaJaCarregado&&(relatorioPendenteV557||Date.now()-relatorioUltimaCargaV543>=120000)) sincronizarPerfilImediatamente(true,true);
  if(secao==="jornada"){
    const id=String(usuarioLogado.id||usuarioLogado.login);
    if(!jornada619.shadowRoot)jornada619.textContent='Abrindo Controle de Jornada…';
    import('./jornada-v619.js?v=622').then(m=>{
      if(podeJornada619()&&String(usuarioLogado.id||usuarioLogado.login)===id)
        m.abrir(jornada619,id,carregarBibliotecaJsPdfRelatorio);
    }).catch(()=>{jornada619.textContent='Falha ao abrir a jornada. Recarregue o portal.';});
  }
  if(secao==="contasPagar")window.contasPagarAbrir?.();
  if(secao==="centralDocumentos")window.centralDocumentosAbrir?.();
  if(secao==="produtosFaltas")window.produtosFaltasAbrir?.(String(usuarioLogado?.id||usuarioLogado?.login||""));
  if(secao==="sefazFiscal")abrirPainelFiscalV476("geral");
  if(secao === "envioDocumentos") carregarModuloEmail();
  if(secao === "integracaoBancaria"){
    if(!(emailClientes||[]).length && typeof carregarClientesEmail==="function"){
      carregarClientesEmail().catch(e=>console.warn("Integração Bancária: clientes:",e));
    }
    if(typeof carregarCobrancasBancarias==="function") carregarCobrancasBancarias();
    if(!usuarioEhCobrancaV293() && !usuarioEhBancoV562() && typeof carregarFilaCobrancaMassa==="function") carregarFilaCobrancaMassa();
    if(typeof aplicarPadraoBancoCobrancaManual==="function") aplicarPadraoBancoCobrancaManual();
    if(!usuarioEhBancoV562() && typeof carregarStatusBancoBB==="function") setTimeout(()=>carregarStatusBancoBB(),50);
  }
  if(secao === "etiquetasTerceirizados") listarEtiquetasTerc();
  if(secao === "corridas") carregarModuloCorridas?.();
}


/* V476: nenhuma operação no banco ou em API externa ao selecionar módulos fiscais */
const fiscalModulosV476={
 geral:["Visão geral","Central Fiscal da Indústria","Menu disponível","Reúne NF-e, manifestação, eventos, apuração e guias. GNRE e entradas aproveitam as telas existentes. Abrir o menu não consome Supabase."],
 nfe:["NF-e de entrada / XML","Notas recebidas e XMLs","Consulta real sob demanda","Distribuição DF-e por CNPJ e NSU, download incremental, conferência de fornecedor e vínculo com Entradas existentes.","entradas","https://www.nfe.fazenda.gov.br/portal/"],
 manifestacao:["Manifestação NF-e","Manifestação do Destinatário","Quatro eventos — validação individual","Notas recebidas por NSU ou chave, histórico, conferência fiscal e envio individual. Nenhuma manifestação ao abrir.",null,"https://www.nfe.fazenda.gov.br/portal/perguntasFrequentes.aspx"],
 eventos:["Eventos IBS / CBS","Eventos fiscais da reforma","Regras a validar","Eventos relacionados a bens, serviços, créditos e imobilização. Não transmitir somente por ter recebido uma mercadoria.",null,"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx"],
 cbs:["Apuração assistida CBS","Débitos e créditos da CBS","API v2 oficial disponível; integração pendente","Consulta incremental e assíncrona da Receita, com limites de chamadas, checkpoints e cache; não consultar ao abrir a tela.",null,"https://docs.receitafederal.gov.br/apuracao-cbs/"],
 ibs:["Apuração IBS","Apuração do IBS","Manual API oficial publicado; integração pendente","O CGIBS publicou manual de integração. A consulta autenticada exige habilitação e validação da API, separada da CBS.",null,"https://cgibs.gov.br/apuracao-assistida-do-ibs"],
 guias:["DARF / Guias","Guias e recolhimentos","Emissão real desativada","A Receita prevê endpoints RAD/PCONT na documentação da CBS. Emissão real depende da disponibilidade oficial, de credenciais e da conferência fiscal; separado de GNRE.",null,"https://docs.receitafederal.gov.br/apuracao-cbs/"],
 gnre:["GNRE existente","GNRE / DIFAL","Módulo existente; produção real não comprovada","Atalho para o módulo GNRE e alíquotas da Cotação de Fretes. Não copia tabelas, XMLs nem certificados.","gnre","https://www.sef.sc.gov.br/orientacoes/gnre-guia-nacional-de-recolhimento-de-tributos-estaduais"],
 consumo:["Integrações e consumo","Proteção do Supabase","Diagnóstico manual disponível","Projeto fiscal usará cache, NSU incremental, consulta sob demanda, deduplicação por chave, histórico compacto e credenciais exclusivamente no servidor.",null,"https://supabase.com/dashboard"]
};
function abrirPainelFiscalV476(id){
 if(!["admin","financeiro"].includes(usuarioLogado?.tipo))return;
 const menu=document.getElementById("sefazNavegacaoV476"),conteudo=document.getElementById("sefazConteudoV476");
 if(!menu||!conteudo)return;
 const chave=Object.prototype.hasOwnProperty.call(fiscalModulosV476,id)?id:"geral";
 menu.replaceChildren();
 Object.entries(fiscalModulosV476).forEach(([key,item])=>{
   const botao=document.createElement("button");botao.type="button";botao.textContent=item[0];
   botao.classList.toggle("ativo",key===chave);botao.setAttribute("aria-current",key===chave?"page":"false");
   botao.onclick=()=>abrirPainelFiscalV476(key);menu.appendChild(botao);
 });
 const item=fiscalModulosV476[chave],badge=document.createElement("span"),titulo=document.createElement("h2"),descricao=document.createElement("p"),acoes=document.createElement("div");
 badge.className="sefaz-chip-v476";badge.textContent=item[2];
 titulo.textContent=item[1];descricao.textContent=item[3];acoes.className="sefaz-acoes-v476";
 if(item[4]){
   const b=document.createElement("button");b.textContent=item[4]==="gnre"?"Abrir GNRE existente":"Abrir Entradas existentes";
   b.onclick=()=>acessarModuloFiscalExistenteV476(item[4]);acoes.appendChild(b);
 }
 if(item[5]){
   const link=document.createElement("a");link.textContent="Documentação / portal oficial";link.href=item[5];link.target="_blank";link.rel="noopener noreferrer";acoes.appendChild(link);
 }
 conteudo.replaceChildren(badge,titulo,descricao,acoes);
 if(chave==="geral"||chave==="consumo"){
  const bloco=document.createElement("div");bloco.className="sefaz-nota-v476";
  bloco.textContent="Auditoria consolidada dos 9 módulos: somente leitura, sem consultar a SEFAZ, emitir DARF/GNRE, transmitir eventos ou salvar registros.";
  const executar=document.createElement("button");executar.type="button";executar.className="btn roxo";executar.textContent="Verificar os 9 módulos (sem transmissão)";
  executar.onclick=()=>executarAuditoriaFiscalV481();
  const resultado=document.createElement("div");resultado.id="sefazAuditoriaResultadoV481";
  resultado.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:12px;font-size:13px;line-height:1.6";
  bloco.append(document.createElement("hr"),executar,resultado);conteudo.appendChild(bloco);
 }
 if(chave==="manifestacao"){montarManifestacaoFiscalV549(conteudo);}
 if(chave==="nfe"){
   const box=document.createElement("div");
   box.style.cssText="margin-top:18px;padding:14px;border:1px solid #e0d9f2;border-radius:13px;background:#fbfaff";
   const tituloConsulta=document.createElement("h3");
   tituloConsulta.textContent="Distribuição DF-e — NF-e destinadas à indústria";
   const aviso=document.createElement("p");
   aviso.textContent="Consulta real somente ao clicar. Até 50 documentos por chamada, com NSU incremental e bloqueio de repetição. O conteúdo é armazenado no servidor; nenhuma manifestação é transmitida.";
   const label=document.createElement("label");
   label.textContent="Ambiente: ";
   const sel=document.createElement("select");sel.id="sefazAmbienteV477";
   sel.style.cssText="width:auto;max-width:260px;display:inline-block";
   for(const [value,nome] of [["producao","Produção — NF-e reais"],["homologacao","Homologação — testes"]]){
     const op=document.createElement("option");op.value=value;op.textContent=nome;sel.appendChild(op);
   }
   label.appendChild(sel);
   const botoes=document.createElement("div");botoes.className="sefaz-acoes-v476";
   for(const [id,texto] of [["status","Verificar configuração"],["documentos","Listar documentos gravados"],["auditar-lacuna","Conferir lacunas e histórico NSU (sem consulta)"],["sincronizar-nsu","Sincronizar NSU"],["consultar","Consultar novas NF-e (1 lote)"]]){
     const b=document.createElement("button");b.type="button";b.textContent=texto;
     if(id==="consultar")b.id="sefazBtnConsultarV479";
     if(id==="sincronizar-nsu")b.id="sefazBtnSincronizarV545";
     b.onclick=()=>requisicaoDfeFiscalV477(id);botoes.appendChild(b);
   }
   const resultado=document.createElement("div");resultado.id="sefazResultadoV477";resultado.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:15px;font-size:13px";
   const coordenacao=document.createElement("div");
   coordenacao.style.cssText="margin:12px 0;padding:12px;border:1px solid #dfd6f1;border-radius:10px;background:#fff";
   coordenacao.innerHTML='<strong>Coordenação DF-e — C&S / Prestacon / Sofisticatto</strong><p style="margin:6px 0">Use um único coletor incremental por CNPJ. Se o C&S ou a contabilidade estiverem coletando, importe os XMLs já recebidos na seção abaixo, sem nova consulta oficial. Para consultar diretamente, combine uma janela exclusiva e confirme que os demais coletores DF-e estão pausados, inclusive os automáticos.</p><label style="display:flex;gap:8px;align-items:flex-start"><input id="sefazCoordenadoV576" type="checkbox" style="width:auto;margin-top:4px"> Confirmo a janela exclusiva de distribuição DF-e para o Sofisticatto (C&S e Prestacon não consultarão durante a janela e a proteção foi respeitada).</label><div id="sefazEstadoV576" style="white-space:pre-wrap;margin-top:8px;font-size:13px;line-height:1.5"></div><div id="sefazUltimaOperacaoV576" style="white-space:pre-wrap;margin-top:6px;font-size:12px"></div><p style="margin:8px 0 0;font-size:12px"><a href="https://help.cessistemas.com.br/artigo/FormEntradaMercadorias" target="_blank" rel="noopener noreferrer">Manual C&S — Manifestação do destinatário</a> · <a href="https://grupoprestacon.com.br/" target="_blank" rel="noopener noreferrer">Prestacon</a> · <a href="https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=P0U3lU1Fe40%3D" target="_blank" rel="noopener noreferrer">NT 2014.002</a></p>';
   coordenacao.querySelector("#sefazCoordenadoV576").onchange=atualizarEstadoConsultaFiscalV479;
   box.append(tituloConsulta,aviso,label,coordenacao,botoes,resultado);conteudo.appendChild(box);
   iniciarRelogioFiscalV576();
   sel.onchange=()=>{resultado.textContent="Ambiente alterado. Use Verificar configuração antes da consulta real.";atualizarEstadoConsultaFiscalV479();};
   atualizarEstadoConsultaFiscalV479();
   montarArquivoFiscalV550(conteudo);
 }
}


function montarArquivoFiscalV550(host){
 const box=document.createElement('section');box.style.cssText='margin-top:16px;padding:16px;border:1px solid #e0d9f2;border-radius:13px;background:#fbfaff';
 box.innerHTML='<h3>Consulta pontual e arquivo XML compartilhado</h3><p>Produção. Consultas individuais compartilham a proteção DF-e e não alteram o último NSU incremental. Importação e histórico não consultam a SEFAZ.</p><div class="sefaz-acoes-v476"><select data-p="mode" style="width:auto"><option value="consChNFe">Chave de acesso NF-e</option><option value="consNSU">NSU específico</option></select><input data-p="value" placeholder="Chave de 44 dígitos" style="max-width:100%;width:400px" inputmode="numeric"><button type="button" data-p="consult">Consultar individualmente</button><button type="button" data-p="batch">Recuperar NSUs pendentes (até 10)</button><button type="button" data-p="stop" disabled>Interromper sequência</button></div><p>Recuperação somente sob comando: até 10 tentativas por 65 minutos, sem repetição automática, com interrupção em qualquer rejeição ou resultado incerto.</p><div class="sefaz-acoes-v476"><label>Importar XMLs já baixados (C&S, Prestacon ou fornecedores) <input data-p="files" type="file" accept=".xml,text/xml,application/xml" multiple></label><button type="button" data-p="import">Arquivar XMLs selecionados</button><button type="button" data-p="list">Listar arquivo pontual</button></div><progress data-p="progress" hidden style="width:100%"></progress><p data-p="out" role="status" style="white-space:pre-wrap"></p><div data-p="docs"></div>';
 host.appendChild(box);const $=n=>box.querySelector('[data-p="'+n+'"]'),out=t=>$('out').textContent=t;let busy=false,stop=false;
 $('mode').onchange=()=>{$('value').value='';$('value').placeholder=$('mode').value==='consNSU'?'NSU de até 15 dígitos':'Chave de 44 dígitos'};
 async function call(op,body,extra=''){const key=await chaveAdminColeta();if(!key)throw Error('Autorização administrativa necessária.');const r=await fetch('/api/integracoes?action=sefaz-dfe&ambiente=producao&operacao=pontual-'+op+extra,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'x-integrations-admin-key':key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});if(op==='xml'&&r.ok)return r.blob();const j=await r.json();if(j.proxima_consulta_em){sefazProximaConsultaV479.producao=j.proxima_consulta_em;atualizarEstadoConsultaFiscalV479()}if(j.codigo_sefaz==='656'){revogarJanelaFiscalV576();registrarOperacaoFiscalV576('Consulta pontual: SEFAZ 656. '+(j.motivo||'')+' Confira a coordenação antes de retomar.')}else if(op==='consultar'&&j.codigo_sefaz){registrarOperacaoFiscalV576('Consulta pontual real: SEFAZ '+j.codigo_sefaz+' — '+(j.motivo||''))}if(!r.ok||!j.ok)throw Error([j.erro,j.codigo_sefaz?'SEFAZ '+j.codigo_sefaz:null,j.motivo,j.proxima_consulta_em?'Nova consulta após '+new Date(j.proxima_consulta_em).toLocaleString('pt-BR'):null].filter(Boolean).join(' | ')||'HTTP '+r.status);return j}
 async function run(fn){if(busy||sefazOperacaoV576)return;busy=true;sefazPontualOcupadoV576=true;atualizarEstadoConsultaFiscalV479();stop=false;for(const b of box.querySelectorAll('button,input,select'))b.disabled=true;$('progress').hidden=false;try{await fn()}catch(e){out(e.message)}finally{busy=false;sefazPontualOcupadoV576=false;$('progress').hidden=true;$('progress').removeAttribute('value');for(const b of box.querySelectorAll('button,input,select'))b.disabled=false;$('stop').disabled=true;atualizarEstadoConsultaFiscalV479()}}
 $('consult').onclick=()=>run(async()=>{if(!janelaFiscalConfirmadaV576())throw Error('Confirme primeiro a janela exclusiva no quadro Coordenação DF-e. A importação de XMLs permanece disponível.');const mode=$('mode').value,raw=$('value').value.trim().replace(/\s/g,''),v=mode==='consNSU'&&/^\d{1,15}$/.test(raw)?raw.padStart(15,'0'):raw;if(mode==='consChNFe'?!/^\d{44}$/.test(v):!/^\d{15}$/.test(v))throw Error('Informe chave ou NSU válido.');if(!confirm('Uma consulta REAL à SEFAZ. Confirme que o intervalo DF-e foi respeitado e que outras aplicações não estão consultando simultaneamente. Não altera o cursor incremental. Continuar?'))return;out('Consultando uma única vez…');const j=await call('consultar',{modo:mode,valor:v,confirmar:true});out('SEFAZ '+j.codigo_sefaz+' — '+j.motivo+'\nDocumentos retornados: '+j.recebidos+' | Aptos ao arquivo: '+j.arquivados+'\n'+j.aviso+'\nPróxima consulta: '+new Date(j.proxima_consulta_em).toLocaleString('pt-BR'));});
 $('stop').onclick=()=>{stop=true;$('stop').disabled=true;};
 $('batch').onclick=()=>run(async()=>{
   if(!janelaFiscalConfirmadaV576())throw Error('Confirme primeiro a janela exclusiva no quadro Coordenação DF-e. A importação de XMLs permanece disponível.');
   if(!confirm('Recuperar até 10 NSUs faltantes reais, em sequência e sem transmitir manifestações? Confirme que o contador e outros sistemas não estão consultando este CNPJ. A sequência para ao primeiro erro, sem repetir.'))return;
   const key=await chaveAdminColeta();if(!key)throw Error('Autorização administrativa necessária.');
   const chosen=sefazLacunaSelecionadaV563;const response=await fetch('/api/integracoes?action=sefaz-dfe&ambiente=producao&operacao=auditar-lacuna'+(chosen?'&intervalo='+encodeURIComponent(chosen.id)+'&inicio='+encodeURIComponent(chosen.inicio):''),{credentials:'same-origin',cache:'no-store',headers:{'x-integrations-admin-key':key}});
   const data=await response.json();if(!response.ok||!data.ok)throw Error(data.erro||'Auditoria indisponível.');
   const ids=(data.lacuna?.faltantes||[]).slice(0,10);if(!ids.length){out('Nenhuma posição faltante nesta página. Confira outros intervalos históricos sem consultar a SEFAZ.');return;}
   $('stop').disabled=false;$('progress').max=ids.length;$('progress').value=0;
   let done=0,archived=0;const lines=[];
   for(const v of ids){
    if(stop)break;
    try{
     out('Recuperando NSU '+v+' ('+(done+1)+'/'+ids.length+')…\n'+lines.join('\n'));
     const j=await call('consultar',{modo:'consNSU',valor:v,confirmar:true,recuperacao:true});
     done++;archived+=j.arquivados||0;$('progress').value=done;
     lines.push(v+' — '+(j.ja_arquivado?'já arquivado':('SEFAZ '+j.codigo_sefaz+' | '+(j.documentos||[]).map(d=>d.tipo+' NF '+Number(d.numero_nf)).join(', '))));
     if(!j.ja_arquivado&&!j.continuar){lines.push('Sequência interrompida. Próxima consulta: '+new Date(j.proxima_consulta_em).toLocaleString('pt-BR'));break;}
     if(!j.ja_arquivado&&done<ids.length&&!stop){
      const delay=Math.max(0,Date.parse(j.proxima_consulta_em)-Date.now()+500);
      if(!Number.isFinite(delay)||delay>15000){lines.push('Intervalo de proteção ativo.');break;}
      await new Promise(resolve=>setTimeout(resolve,delay));
     }
    }catch(e){lines.push(v+' — '+e.message);break;}
   }
   out('Sequência encerrada. '+done+' de '+ids.length+' posições processadas | '+archived+' documentos arquivados.\n'+lines.join('\n')+'\nNenhuma manifestação transmitida. Confira novamente a lacuna NSU.');
 });
 $('import').onclick=()=>run(async()=>{const files=[...$('files').files];if(!files.length||files.length>20)throw Error('Selecione de 1 a 20 XMLs por operação.');let ok=0,errors=[];$('progress').max=files.length;$('progress').value=0;for(const f of files){try{if(f.size>512000)throw Error('XML acima de 512 KB');await call('importar',{xml:await f.text()});ok++}catch(e){errors.push(f.name+': '+e.message)}$('progress').value++}out(ok+' arquivo(s) aceito(s) para arquivamento; duplicados ignorados. Nenhuma consulta SEFAZ.\n'+errors.join('\n'));$('progress').removeAttribute('value');});
 $('list').onclick=()=>run(async()=>{out('Lendo arquivo fiscal, sem consultar SEFAZ…');const j=await call('listar');$('docs').replaceChildren();for(const d of j.documentos||[]){const p=document.createElement('div');p.style.cssText='padding:9px;border-bottom:1px solid #ddd;overflow-wrap:anywhere';p.textContent='NF '+Number(d.chave_acesso.slice(25,34))+' | '+d.tipo_documento+' | '+d.origem+' | NSU '+(d.nsu||'não associado')+' | '+d.chave_acesso;const b=document.createElement('button');b.type='button';b.textContent='Baixar XML';b.onclick=()=>run(async()=>{const blob=await call('xml',null,'&id='+encodeURIComponent(d.id));const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='DFE_'+d.chave_acesso+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});p.appendChild(b);$('docs').appendChild(p)}out((j.documentos||[]).length+' registro(s) recentes no arquivo pontual. Importações não comprovam situação fiscal atual.');});
}

function montarManifestacaoFiscalV549(host){
 const box=document.createElement('section');box.style.cssText='margin-top:16px;padding:16px;border:1px solid #e0d9f2;border-radius:13px;background:#fbfaff';
 box.innerHTML='<h3>Manifestação do destinatário — produção</h3><p>Histórico local de notas recuperadas da SEFAZ. Confira os eventos no portal oficial antes de manifestar. A confirmação impede o cancelamento normal pelo fornecedor. Não há envio automático ou em massa.</p><div class="sefaz-acoes-v476"><button type="button" data-m="list">Listar notas e histórico</button><button type="button" data-m="diag">Diagnosticar conexão A1 (sem enviar)</button><button type="button" data-m="recover" disabled>Recuperar protocolo da nota selecionada (sem transmitir)</button><a href="https://www.nfe.fazenda.gov.br/portal/principal.aspx" target="_blank" rel="noopener noreferrer">Conferir eventos no Portal Nacional</a></div><div class="sefaz-acoes-v476"><input data-m="filter" placeholder="Número, chave ou CNPJ do fornecedor"><select data-m="status"><option value="">Todas</option><option value="pendente">Sem registro local</option><option value="registrado">Com evento/tentativa local</option></select></div><div data-m="docs" style="margin:12px 0"></div><p data-m="selected"></p><button type="button" data-m="review">Conferir selecionadas (somente leitura)</button><div data-m="preview" style="white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0"></div><label>Evento <select data-m="type"><option value="210200">Confirmação da Operação</option><option value="210210">Ciência da Emissão</option><option value="210220">Desconhecimento da Operação</option><option value="210240">Operação não Realizada</option></select></label><textarea data-m="just" maxlength="255" placeholder="Justificativa (15–255 caracteres)" hidden></textarea><label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" data-m="historyok" style="width:auto"> Conferi a consulta completa oficial com certificado; não existe evento conflitante ou impedimento.</label><label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" data-m="received" style="width:auto"> A operação ocorreu e a mercadoria foi recebida e conferida (obrigatório para confirmação).</label><button type="button" data-m="prepare" disabled>Conferir e assinar (sem enviar)</button><label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" data-m="ack" style="width:auto"> Autorizo o evento fiscal individual selecionado, de acordo com os fatos.</label><button type="button" data-m="send" disabled>Transmitir manifestação real</button><div data-m="out" role="status" style="white-space:pre-wrap;margin-top:12px"></div><h4>Histórico de manifestações e protocolos</h4><div data-m="history"></div>';
 host.appendChild(box);const $=n=>box.querySelector('[data-m="'+n+'"]'),out=t=>$('out').textContent=t;let data={documentos:[],eventos:[],eventos_externos:[]},selected=null,prepared=null,busy=false;const checks=new Set();
 const reset=()=>{prepared=null;$('ack').checked=false};
 const btns=()=>{$('list').disabled=busy;$('diag').disabled=busy;$('recover').disabled=busy||!selected||!data.eventos.some(e=>e.chave_acesso===selected&&e.estado==='resultado_incerto');$('review').disabled=busy||!checks.size;$('prepare').disabled=busy||!selected||!$('historyok').checked||($('type').value==='210200'&&!$('received').checked);$('send').disabled=busy||!prepared||!$('ack').checked;for(const e of box.querySelectorAll('input,select,textarea'))e.disabled=busy;for(const b of $('docs').querySelectorAll('button'))b.disabled=busy;$('selected').textContent=checks.size+' nota(s) marcadas para conferência em massa, sem envio.'};
 for(const n of ['type','just','historyok','received'])$ (n).onchange=()=>{reset();$('just').hidden=$('type').value!=='210240';btns()};
 $('ack').onchange=btns;
 async function call(op,body){const key=await chaveAdminColeta();if(!key)throw Error('Autorização administrativa necessária.');const r=await fetch('/api/integracoes?action=sefaz-dfe&ambiente=producao&operacao=manifestacao-'+op,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'x-integrations-admin-key':key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const j=await r.json();if(!r.ok||!j.ok)throw Error([j.erro,j.estado,j.codigo,j.motivo,j.aviso].filter(Boolean).join(' | ')||'HTTP '+r.status);return j}
 async function run(fn){if(busy)return;busy=true;btns();try{await fn()}catch(e){out(e.message)}finally{busy=false;btns()}}
 function fmt(j){const d=j.documento;const br=v=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),dt=v=>new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});return 'NF-e '+d.numero+' — '+d.emitente+' | '+br(d.valor)+'\nChave: '+d.chave+'\nEmissão: '+dt(d.emissao)+'\nAutorização: '+dt(d.autorizacao)+'\n'+(d.completo?'XML completo':'Resumo')+'\nLimite geral de ciência: '+new Date(d.limite_ciencia).toLocaleDateString('pt-BR')+' | conclusiva: '+new Date(d.limite_conclusiva).toLocaleDateString('pt-BR')+(d.dias>=90?' — fora do limite geral':d.dias>=80?' — atenção ao prazo':'')+'\nEventos locais: '+(j.eventos.map(e=>e.tipo_evento+' '+e.estado+' '+(e.protocolo||'')).join('; ')||'nenhum registrado')+'\nArquivos de eventos externos: '+(j.externos.map(e=>e.tipo_documento+' NSU '+(e.nsu||'—')).join('; ')||'nenhum arquivado (não comprova ausência)')+'\n'+(d.itens||[]).map(p=>p.codigo+' '+p.descricao+' | '+p.quantidade+' | R$ '+p.valor).join('\n')+'\n'+(d.parcelas||[]).map(p=>'Parcela '+p.numero+' | '+p.vencimento+' | R$ '+p.valor).join('\n')+'\n'+j.aviso}
 function render(){const f=$('filter').value.trim(),status=$('status').value;$('docs').replaceChildren();for(const d of data.documentos){const k=d.chave_acesso,n=String(Number(k.slice(25,34))),has=data.eventos.some(e=>e.chave_acesso===k);if(f&&!k.includes(f.replace(/[.\-\/\s]/g,''))&&!n.includes(f))continue;if(status==='pendente'&&has||status==='registrado'&&!has)continue;const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px;border-bottom:1px solid #ddd';const c=document.createElement('input');c.type='checkbox';c.style.width='auto';c.checked=checks.has(k);c.onchange=()=>{c.checked?checks.add(k):checks.delete(k);btns()};const t=document.createElement('span');t.textContent='NF-e '+n+' | CNPJ fornecedor '+k.slice(6,20)+' | '+d.tipo_documento+' | '+(has?'evento/tentativa local':'sem registro local');const b=document.createElement('button');b.type='button';b.textContent='Visualizar / selecionar';b.onclick=()=>run(async()=>{selected=null;reset();$('historyok').checked=false;$('received').checked=false;$('preview').textContent='';const j=await call('detalhar',{chave:k});selected=k;$('preview').textContent=fmt(j);out('Confira a nota, o histórico oficial e selecione o evento. Nenhuma transmissão.');});row.append(c,t,b);$('docs').appendChild(row)}btns()}
 $('filter').oninput=render;$('status').onchange=render;
 async function reload(){data=await call('listar');checks.clear();selected=null;reset();$('preview').textContent='';$('historyok').checked=false;$('received').checked=false;$('history').replaceChildren();for(const e of data.eventos){const p=document.createElement('p');p.textContent='NF-e '+Number(e.chave_acesso.slice(25,34))+' | '+e.tipo_evento+' | '+e.estado+' | '+(e.codigo_retorno||'')+' | '+(e.protocolo||'sem protocolo');$('history').appendChild(p)}for(const e of data.eventos_externos||[]){const p=document.createElement('p');p.textContent='Evento externo arquivado: NF-e '+Number(e.chave_acesso.slice(25,34))+' | '+e.tipo_documento;$('history').appendChild(p)}render();out(data.documentos.length+' nota(s) de origem oficial no histórico recente. Nenhuma consulta à SEFAZ.')}
 $('list').onclick=()=>run(reload);
 $('recover').onclick=()=>run(async()=>{if(!selected)return;reset();out('Conferindo os XMLs oficiais já arquivados. Nenhuma transmissão…');const j=await call('reconciliar',{chave:selected});if(j.reconciliado)await reload();out((j.protocolo?'Protocolo: '+j.protocolo+'\n':'')+j.aviso+'\nEventos transmitidos: 0');});
 $('diag').onclick=()=>run(async()=>{out('Testando GET WSDL com A1 — nenhum evento será enviado…');const j=await call('diagnostico');out('Diagnóstico V556\nA1 local: '+(j.a1?'OK':'falha')+'\nRaiz: '+(j.raiz||'não confirmada')+'\nIntermediário: '+(j.intermediario||'não confirmado')+'\n'+(j.detalhes_ca||[]).map(c=>c.label+': '+c.estado+(c.cn?' — '+c.cn:'')).join('\n')+'\nTLS servidor: '+(j.tls_confirmado?'OK':'não confirmado')+'\nHTTP: '+(j.http??'sem resposta')+'\nWSDL: '+(j.wsdl_identificado?'identificado':'não confirmado')+'\n'+(j.diagnostico?j.diagnostico.etapa+' / '+j.diagnostico.codigo:'')+'\n'+(j.observacao||'')+'\nEventos transmitidos: 0');});
 const style=document.createElement('style');style.textContent='[data-manifest-v552] button{background:#58469a;color:white;border:0;border-radius:9px;padding:10px 14px;cursor:pointer;margin:4px 2px}[data-manifest-v552] button:disabled{opacity:.45;cursor:not-allowed}';box.dataset.manifestV552='1';box.appendChild(style);
 $('review').onclick=()=>run(async()=>{selected=null;reset();$('historyok').checked=false;$('received').checked=false;const keys=[...checks];if(keys.length>10)throw Error('Marque no máximo 10 notas por conferência.');const arr=[];for(const chave of keys){try{arr.push(fmt(await call('detalhar',{chave})))}catch(e){arr.push(chave+': '+e.message)}}$('preview').textContent=arr.join('\n\n----------------\n\n');out('Conferência em massa concluída. Envio em massa bloqueado até validação real individual.');});
 $('prepare').onclick=()=>run(async()=>{reset();const p={chave:selected,tipo:$('type').value,justificativa:$('type').value==='210240'?$('just').value:'',historicoConferido:$('historyok').checked,recebimentoConfirmado:$('received').checked};const j=await call('preparar',p);prepared=p;out('Assinatura local conferida: '+j.descricao+' | NF-e '+j.documento.numero+' | '+(j.justificativa||'')+'\nNenhum evento enviado.');});
 $('send').onclick=()=>run(async()=>{if(!prepared||!$('ack').checked)return;const p=prepared;if(!confirm('Transmitir UM evento REAL '+p.tipo+' para NF-e '+Number(p.chave.slice(25,34))+'? Confira a situação fiscal. Não há reenvio automático.'))return;reset();selected=null;$('historyok').checked=false;$('received').checked=false;out('Transmitindo uma única manifestação…');const j=await call('enviar',{...p,confirmar:true,confirmacao:'EVENTO_REAL_'+p.tipo+'_'+p.chave});out('SEFAZ '+j.codigo+' | '+j.estado+' | Protocolo '+j.protocolo+'\n'+j.aviso+'\nClique em Listar notas e histórico para conferir.');});
 btns();
}

async function executarAuditoriaFiscalV481(){
 if(!["admin","financeiro"].includes(usuarioLogado?.tipo))return;
 const box=document.getElementById("sefazAuditoriaResultadoV481");if(!box)return;
 box.textContent="Conferindo requisitos locais e históricos existentes (nenhuma chamada à SEFAZ)...";
 try{
  const chave=await chaveAdminColeta();if(!chave){box.textContent="Autorização administrativa necessária.";return;}
  const resposta=await fetch("/api/integracoes?action=sefaz-dfe&operacao=auditoria&ambiente=producao",{
   method:"GET",credentials:"same-origin",cache:"no-store",headers:{"x-integrations-admin-key":chave}
  });
  const dados=await resposta.json();
  if(!resposta.ok||!dados.ok)throw Error(dados.erro||"Diagnóstico indisponível.");
  box.textContent=[
   "DIAGNÓSTICO ÚNICO — "+new Date().toLocaleString("pt-BR"),
   "A1: "+(dados.certificado?.valido?"válido até "+dados.certificado.validade:"não validado"),
   "Armazenamento DF-e: "+(dados.armazenamento_dfe==="fiscal_independente"?"Fiscal independente":"Financeiro02 (separação ainda não ativada)"),
   "Acessos aos bancos: "+Object.entries(dados.acessos_banco||{}).map(([k,v])=>k+"="+(v?"OK":"PENDENTE")).join(", "),
   "Conexão fiscal independente: "+(dados.conexao_fiscal_confirmada?"CONFIRMADA (8/8 tabelas)":"PENDENTE")+
    " | Cursor de produção: "+(dados.cursor_producao_preservado?"presente":"não confirmado"),
   ...Object.entries(dados.tabelas_fiscais||{}).map(([k,v])=>"   "+k+": "+(v?"OK":"PENDENTE")),
   ...dados.modulos.map((m,i)=>(i+1)+". "+(fiscalModulosV476[m.id]?.[0]||m.id)+" — "+m.situacao.replaceAll("_"," ")+"\n   "+m.detalhe+
    (m.id==="nfe"?"\n   Último NSU: "+(m.ultimo_nsu||"não registrado")+
    " | Máximo: "+(m.max_nsu||"não informado")+
    " | Bloqueio: "+(m.proxima_consulta_em?new Date(m.proxima_consulta_em).toLocaleString("pt-BR"):"nenhum registrado"):"")),
   "Consultas SEFAZ: 0 | Eventos transmitidos: 0 | Guias emitidas: 0."
  ].join("\n\n");
 }catch(e){box.textContent="⚠ Não foi possível concluir o diagnóstico: "+String(e.message||e);}
}
// V576: relógio apenas local; nenhuma requisição automática, nem liberação de bloqueio no servidor.
const sefazProximaConsultaV479={producao:null,homologacao:null};
const sefazCursorV545={producao:null,homologacao:null};
let sefazLacunaSelecionadaV563=null,sefazRelogioV576=null,sefazOperacaoV576=false,sefazPontualOcupadoV576=false;
function estadoFiscalV576(c,horario,agora,ambiente,coordenado,ocupado){
 const ms=Date.parse(horario||"");
 const restante=Number.isFinite(ms)?Math.max(0,Math.ceil((ms-agora)/1000)):0;
 const pendente=ambiente==="producao"&&!!c?.sincronizacao_nsu;
 const conhecido=!!c?.ultimo_nsu;
 return {restante,pendente,conhecido,podeConsultar:conhecido&&!pendente&&!restante&&!ocupado&&(ambiente!=="producao"||coordenado),podeSincronizar:pendente&&!restante&&!ocupado};
}
function janelaFiscalConfirmadaV576(){return !!document.getElementById("sefazCoordenadoV576")?.checked}
function revogarJanelaFiscalV576(){const el=document.getElementById("sefazCoordenadoV576");if(el)el.checked=false;atualizarEstadoConsultaFiscalV479()}
function registrarOperacaoFiscalV576(texto){const el=document.getElementById("sefazUltimaOperacaoV576");if(el)el.textContent="Última operação nesta tela ("+new Date().toLocaleString("pt-BR")+"): "+texto}
function iniciarRelogioFiscalV576(){
 if(sefazRelogioV576!==null)clearInterval(sefazRelogioV576);
 sefazRelogioV576=setInterval(()=>{if(!document.getElementById("sefazAmbienteV477")){clearInterval(sefazRelogioV576);sefazRelogioV576=null;return}atualizarEstadoConsultaFiscalV479()},1000);
}
function atualizarEstadoConsultaFiscalV479(){
 const sel=document.getElementById("sefazAmbienteV477"),btn=document.getElementById("sefazBtnConsultarV479");
 if(!sel||!btn)return;
 const horario=sefazProximaConsultaV479[sel.value],c=sefazCursorV545[sel.value],coordenado=janelaFiscalConfirmadaV576();
 const e=estadoFiscalV576(c,horario,Date.now(),sel.value,coordenado,sefazOperacaoV576||sefazPontualOcupadoV576);
 const sync=document.getElementById("sefazBtnSincronizarV545");if(sync){sync.hidden=sel.value!=="producao";sync.disabled=!e.podeSincronizar;sync.title=e.restante?"Proteção DF-e ainda ativa":e.pendente?"Atualiza apenas o cursor local, sem consultar a SEFAZ":"Nenhuma referência NSU pendente";}
 btn.disabled=!e.podeConsultar;
 btn.textContent=!e.conhecido?"Verifique a configuração primeiro":e.restante?"Consulta bloqueada até "+new Date(horario).toLocaleString("pt-BR"):e.pendente?"Sincronização NSU pendente":sel.value==="producao"&&!coordenado?"Confirme a janela exclusiva":"Consultar novas NF-e (1 lote)";
 btn.title="Somente consulta manual. A contagem não faz chamadas à SEFAZ nem comprova liberação externa.";
 const el=document.getElementById("sefazEstadoV576");
 if(el){
  const t=e.restante,rel=[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(n=>String(n).padStart(2,"0")).join(":");
  const hist=Array.isArray(c?.historico_sincronizacao_nsu)?c.historico_sincronizacao_nsu.at(-1):null;
  el.textContent=["Cursor local: "+(c?.ultimo_nsu||"verifique a configuração"),"Referência pendente: "+(c?.sincronizacao_nsu?.nsu||"nenhuma conhecida"),e.restante?"Proteção local: "+rel+" (até "+new Date(horario).toLocaleString("pt-BR")+")":"Proteção local: "+(e.conhecido?"sem bloqueio conhecido; respeite a janela dos outros sistemas":"não verificada"),...(hist?["Última sincronização local: "+hist.anterior+" → "+hist.novo+" (nenhuma consulta oficial nessa operação)"]:[]),e.pendente?"Confira as lacunas antes de sincronizar. A sincronização não recupera XMLs.":"",sel.value==="producao"&&!coordenado?"Modo compartilhado: importe XMLs sem consultar a SEFAZ.":""].filter(Boolean).join("\n");
 }
}
async function requisicaoDfeFiscalV477(operacao,intervalo="",inicio=""){
 if(usuarioLogado?.tipo!=="financeiro"&&usuarioLogado?.tipo!=="admin")return;
 const result=document.getElementById("sefazResultadoV477"),sel=document.getElementById("sefazAmbienteV477");
 if(!result||!sel||sefazOperacaoV576||sefazPontualOcupadoV576)return;
 let payload=null;
 if(operacao==="sincronizar-nsu"){
   const c=sefazCursorV545[sel.value],p=c?.sincronizacao_nsu;
   if(sel.value!=="producao"||!p){result.textContent="Verifique a configuração; nenhuma referência NSU pendente foi carregada.";return;}
   if(Date.parse(sefazProximaConsultaV479[sel.value]||"")>Date.now()){result.textContent="Proteção DF-e ativa. A sincronização local respeitará o horário.";return;}
   if(!confirm("NSU atual: "+c.ultimo_nsu+"\nNSU informado pela SEFAZ: "+p.nsu+"\nIntervalo a preservar no histórico: "+(BigInt(c.ultimo_nsu)+1n).toString().padStart(15,"0")+" até "+p.nsu+"\n\nA retomada não recupera automaticamente documentos anteriores. O intervalo ficará disponível para recuperação separada, sem afirmar que os XMLs já foram recebidos. O bloqueio atual será respeitado. Confirmar sincronização?"))return;
   payload={confirmar:true,nsu:p.nsu,anterior:c.ultimo_nsu,referencia:p.registrado_em};
 }
 if(operacao==="consultar"){
   if(sel.value==="producao"&&!janelaFiscalConfirmadaV576()){result.textContent="Confirme a janela exclusiva. Se outro coletor estiver ativo, importe os XMLs em vez de consultar a SEFAZ.";return;}
   if(!sefazCursorV545[sel.value]?.ultimo_nsu){result.textContent="Verifique a configuração primeiro.";return}
   if(sefazCursorV545[sel.value]?.sincronizacao_nsu){result.textContent="Sincronize o NSU pendente antes de consultar.";return}
   const ate=Date.parse(sefazProximaConsultaV479[sel.value]||"");
   if(Number.isFinite(ate)&&ate>Date.now()){
     result.textContent="Consulta suspensa até "+new Date(ate).toLocaleString("pt-BR")+". Use Verificar configuração para conferir sem consumir quota da SEFAZ.";
     atualizarEstadoConsultaFiscalV479();return;
   }
   if(!confirm("Atenção: isto fará UMA consulta REAL ao Ambiente Nacional da NF-e para o CNPJ da indústria.\n\nNSU de partida: "+sefazCursorV545[sel.value].ultimo_nsu+". Serão processados no máximo 50 documentos, sem transmitir manifestações. Prossiga somente com a janela exclusiva combinada e após respeitar a proteção DF-e de todos os coletores. Continuar?"))return;
 }
 sefazOperacaoV576=true;
 result.textContent="Verificando autorização e processando a operação solicitada…";
 const buttons=[...document.querySelectorAll("#sefazConteudoV476 button")];buttons.forEach(x=>x.disabled=true);
 try{
   if(typeof chaveAdminColeta!=="function")throw Error("A autorização administrativa não está disponível nesta tela.");
   const chave=await chaveAdminColeta();if(!chave)throw Error("É necessária autorização administrativa.");
   const ambiente=sel.value==="homologacao"?"homologacao":"producao";
   const url="/api/integracoes?action=sefaz-dfe&operacao="+encodeURIComponent(operacao)+"&ambiente="+ambiente+(operacao==="auditar-lacuna"?(intervalo?"&intervalo="+encodeURIComponent(intervalo):"")+(inicio?"&inicio="+encodeURIComponent(inicio):""):"");
   const mutacao=["consultar","sincronizar-nsu"].includes(operacao);
   const resposta=await fetch(url,{method:mutacao?"POST":"GET",credentials:"same-origin",cache:"no-store",
     headers:{"x-integrations-admin-key":chave,...(mutacao?{"Content-Type":"application/json"}:{})},
     body:mutacao?JSON.stringify({ambiente,...payload}):undefined
   });
   const dados=await resposta.json();
   if(dados.proxima_consulta_em)sefazProximaConsultaV479[ambiente]=dados.proxima_consulta_em;
   if(operacao==="consultar"&&(!resposta.ok||!dados.ok)){sefazCursorV545[ambiente]=null;revogarJanelaFiscalV576();registrarOperacaoFiscalV576("Consulta não concluída"+(dados.codigo_sefaz?" — SEFAZ "+dados.codigo_sefaz:"")+"; verifique a configuração sem reenviar. "+(dados.motivo||""));}
   if(!resposta.ok||!dados.ok)throw Error((dados.erro||dados.motivo||"Consulta indisponível")+(dados.codigo_sefaz?" (SEFAZ "+dados.codigo_sefaz+")":"")+(dados.motivo&&dados.erro?"\nMotivo oficial: "+dados.motivo:"")+
     (dados.nsu_reportado_sefaz?"\nÚltimo NSU informado pela SEFAZ: "+dados.nsu_reportado_sefaz+" (não altera o cursor local automaticamente)":"")+
     (dados.proxima_consulta_em?"\nNova consulta permitida após: "+new Date(dados.proxima_consulta_em).toLocaleString("pt-BR"):""));
   if(operacao==="sincronizar-nsu"){
     sefazCursorV545[ambiente]=dados.cursor;sefazProximaConsultaV479[ambiente]=dados.cursor.proxima_consulta_em||null;sefazLacunaSelecionadaV563=null;registrarOperacaoFiscalV576("Sincronização local — 0 consultas à SEFAZ.");result.textContent="NSU sincronizado: "+dados.cursor.ultimo_nsu+"\nNenhuma consulta à SEFAZ. Bloqueio preservado até: "+(dados.cursor.proxima_consulta_em?new Date(dados.cursor.proxima_consulta_em).toLocaleString("pt-BR"):"sem bloqueio registrado")+"\nIntervalo anterior preservado no histórico. Clique em Conferir lacunas e histórico NSU para recuperar separadamente. Nenhum documento anterior foi declarado recebido.";
   }else if(operacao==="status"){
     const c=dados.cursor||{};sefazCursorV545[ambiente]=c;
     sefazProximaConsultaV479[ambiente]=c.proxima_consulta_em||null;
     result.textContent=[
       "Configuração fiscal: "+(dados.cnpj_configurado?"CNPJ configurado":"CNPJ pendente"),
       "Banco DF-e: "+(dados.armazenamento_dfe==="fiscal_independente"?"Fiscal independente":"Financeiro02")+" — "+(dados.conexao_dfe_confirmada?"leitura confirmada":"pendente"),
       ...(ambiente==="producao"?["Cursor de produção: "+(dados.cursor_producao_preservado?"presente":"ausente — não consulte")]:[]),
       "A1: "+(dados.certificado?.valido?"válido até "+dados.certificado.validade:"indisponível ou vencido"),
       "Último NSU: "+(c.ultimo_nsu||"sem consulta registrada"),
       "Maior NSU: "+(c.max_nsu||"não informado"),
       ...(c.sincronizacao_nsu?["NSU informado pela SEFAZ: "+c.sincronizacao_nsu.nsu+" — sincronização pendente. Confira o histórico antes de confirmar."]:[]),
       "Próxima consulta: "+(c.proxima_consulta_em?new Date(c.proxima_consulta_em).toLocaleString("pt-BR"):"pode consultar sob demanda"),
       "Consultas à SEFAZ nesta verificação: 0"
     ].join("\n");
   }else if(operacao==="auditar-lacuna"){
     const a=dados.lacuna||{};result.replaceChildren();
     sefazLacunaSelecionadaV563=a.ativo?{id:a.intervalo.id,inicio:a.inicio}:null;
     const p=document.createElement('div');p.textContent=a.ativo?[
      'CONFERÊNCIA LOCAL — nenhuma consulta à SEFAZ',
      'Intervalo '+(a.intervalo.tipo==='pendente'?'pendente':'histórico')+': '+a.intervalo.anterior+' → '+a.intervalo.referencia+' | Total: '+a.intervalo.total,
      'Página: '+a.inicio+' a '+a.fim+' | Verificadas: '+a.verificados+' | Arquivadas: '+a.arquivados,
      'Posições sem documento local: '+(a.faltantes||[]).length,
      ...(a.truncado?['Intervalo parcial (até 1.000 posições).']:[]),
      (a.faltantes||[]).join(', '),dados.aviso||''
     ].join('\n'):'Não há lacunas de sincronização registradas.';result.appendChild(p);
     const history=document.createElement('div');history.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin-top:8px';
     for(const h of dados.intervalos||[]){const b=document.createElement('button');b.type='button';b.textContent=(h.tipo==='pendente'?'Pendente ':'Histórico ')+h.anterior+' → '+h.referencia+' ('+h.total+')';b.disabled=h.id===a.intervalo?.id;b.onclick=()=>requisicaoDfeFiscalV477('auditar-lacuna',h.id);history.appendChild(b)}
     for(const [label,start] of [['Página anterior',a.anterior_pagina],['Próxima página',a.proxima_pagina]])if(start){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>requisicaoDfeFiscalV477('auditar-lacuna',a.intervalo.id,start);history.appendChild(b)}
     if(a.ativo){const label=document.createElement('p');label.textContent='O botão Recuperar NSUs pendentes usa a página selecionada acima. Documentos antigos podem estar fora do prazo de disponibilidade.';history.appendChild(label)}result.appendChild(history);
     if(a.proximo){const b=document.createElement('button');b.type='button';b.textContent='Preparar próximo NSU faltante (sem enviar)';b.className='btn roxo';b.onclick=()=>{const m=document.querySelector('[data-p="mode"]'),v=document.querySelector('[data-p="value"]');if(m&&v){m.value='consNSU';m.dispatchEvent(new Event('change'));v.value=String(BigInt(a.proximo));v.focus();v.scrollIntoView({block:'center',behavior:'smooth'})}};result.appendChild(b)}
   }else if(operacao==="documentos"){
     const list=dados.documentos||[];
     result.replaceChildren();
     const resumo=document.createElement("p");resumo.textContent=list.length+" registro(s) recente(s), limitados aos 30 últimos NSUs.";
     result.appendChild(resumo);
     for(const d of list){
       const linha=document.createElement("div");linha.style.cssText="padding:9px;border-bottom:1px solid #dfd9ec";
       linha.textContent="NSU "+d.nsu+" · "+(d.tipo_documento||"Documento")+" · Chave: "+(d.chave_acesso||"resumo/evento sem chave")+" · "+new Date(d.recebido_em).toLocaleString("pt-BR");
       const botao=document.createElement("button");botao.type="button";botao.textContent="Baixar XML recebido";
       botao.style.cssText="width:auto;margin:0 0 0 10px;padding:6px 10px;border-radius:8px;border:0;background:#5a4fa3;color:white;cursor:pointer";
       botao.onclick=()=>baixarXmlFiscalV477(d.nsu,ambiente);
       linha.appendChild(botao);
       result.appendChild(linha);
     }
   }else{
     sefazCursorV545[ambiente]={...sefazCursorV545[ambiente],ultimo_nsu:dados.ultimo_nsu,max_nsu:dados.max_nsu,proxima_consulta_em:dados.proxima_consulta_em,sincronizacao_nsu:null};
     registrarOperacaoFiscalV576("Consulta real — SEFAZ "+dados.codigo_sefaz+"; "+dados.documentos_recebidos+" documento(s).");
     result.textContent=[
       "Consulta oficial concluída: "+dados.codigo_sefaz+" — "+dados.motivo,
       "Documentos retornados: "+dados.documentos_recebidos,
       "Último NSU: "+dados.ultimo_nsu,
       "Maior NSU: "+dados.max_nsu,
       "Próxima consulta após: "+new Date(dados.proxima_consulta_em).toLocaleString("pt-BR"),
       dados.fila_pendente?"Há mais documentos na fila; continue manualmente, um lote por vez.":"Aguarde o período de proteção antes de consultar novamente.",
       "Manifestação: não transmitida. Use 'Listar documentos gravados' para conferir."
     ].join("\n");
   }
 }catch(e){if(operacao==="consultar"){sefazCursorV545[sel.value]=null;revogarJanelaFiscalV576()}result.textContent="⚠ "+String(e.message||e)+(operacao==="consultar"?"\nUse Verificar configuração para carregar eventual referência NSU pendente. Não repita uma consulta de resultado incerto.":"")}
 finally{sefazOperacaoV576=false;buttons.forEach(x=>x.disabled=false);atualizarEstadoConsultaFiscalV479()}
}

async function baixarXmlFiscalV477(nsu,ambiente){
 if(!/^\d{15}$/.test(String(nsu||'')))return;
 try{
  const chave=await chaveAdminColeta();if(!chave)return;
  const response=await fetch("/api/integracoes?action=sefaz-dfe&operacao=xml&ambiente="+encodeURIComponent(ambiente)+"&nsu="+encodeURIComponent(nsu),{
   headers:{"x-integrations-admin-key":chave},credentials:"same-origin",cache:"no-store"
  });
  if(!response.ok){
   const dado=await response.json().catch(()=>({}));
   throw Error(dado.erro||"Documento indisponível");
  }
  const blob=await response.blob();
  if(blob.size>1048576)throw Error("XML acima do limite permitido");
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download="DFe_NSU_"+nsu+".xml";
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
 }catch(e){alert("Não foi possível baixar o XML: "+e.message)}
}

function acessarModuloFiscalExistenteV476(tipo){
 if(!["admin","financeiro"].includes(usuarioLogado?.tipo))return alert("Acesso restrito ao Financeiro e à Administração.");
 if(typeof mostrarAbaEmail!=="function")return alert("Módulo de documentos não disponível.");
 mostrarSecao("envioDocumentos");
 mostrarAbaEmail(tipo==="gnre"?"cotacoes":"coletas");
 if(tipo==="gnre"&&typeof mostrarPainelFrete==="function")mostrarPainelFrete("aliquotas");
 if(tipo==="entradas"&&typeof mostrarPainelColeta==="function")mostrarPainelColeta("entradas");
}

function sair(){ localStorage.removeItem("usuarioLogado"); fetch("/api/integracoes?action=portal-auth",{method:"DELETE",credentials:"same-origin"}).finally(()=>location.reload()); }

async function carregarBancos(){
  if(!["admin","financeiro","banco","cobranca"].includes(usuarioLogado?.tipo))return;
  const resposta = await banco.from("bancos").select("*").order("nome",{ascending:true});
  if(resposta.error) return;
  listaBancos = resposta.data || [];
  bancosJaCarregados = true;
  const tabela = document.getElementById("tabelaBancos");
  if(!tabela) return;
  tabela.innerHTML = "";
  listaBancos.forEach(item => {
    tabela.innerHTML += `<tr><td>${item.nome || ""}</td><td><div class="cor-box" style="background:${item.cor || "#5a4fa3"}"></div></td><td><button class="btn vermelho" onclick="excluirBanco('${item.id}')">Excluir</button></td></tr>`;
  });
}

// V543: sincronização não deve destruir escolhas ainda não salvas.
let relatorioCargaV543=0, relatorioCargaAtivaV543=0, relatorioUltimaCargaV543=0, relatorioSalvandoV543=false, relatorioMonitorV543=false;
function bloquearAtualizacaoRelatoriosV543(){
 return relatorioSalvandoV543||bancosRelatoriosAlterados.size>0||checksBancosRelatorio().some(c=>c.checked)||usuarioEstaEditandoRelatorio();
}
function avisoAtualizacaoRelatoriosV543(pendente){
 atualizacaoPendenteEnquantoEdita=pendente;
 const e=document.getElementById('avisoAtualizacaoRelatoriosV543');
 if(e)e.textContent=pendente?'Atualização automática adiada: suas seleções e alterações estão protegidas. Salve os bancos ou limpe a seleção para liberar a atualização.':'';
}
function capturarSelecaoRelatoriosV543(){
 const selecionados=new Set(checksBancosRelatorio().filter(c=>c.checked).map(c=>String(c.dataset.id))),rascunhos=new Map(),edicoes=new Map();
 for(const id of bancosRelatoriosAlterados){
  const b=document.getElementById('banco_'+id),o=document.getElementById('obs_'+id);
  if(b)rascunhos.set(String(id),{banco:b.value,obs:o?.value??''});
 }
 for(const e of document.querySelectorAll('#tabela input[id^="edit_nome_"],#tabela input[id^="edit_valor_"]')){
  if(e.value!==e.defaultValue)edicoes.set(e.id,e.value);
 }
 return {selecionados,rascunhos,edicoes};
}
function restaurarSelecaoRelatoriosV543(s){
 const invalidos=[];
 for(const id of bancosRelatoriosAlterados){
  const b=document.getElementById('banco_'+id),o=document.getElementById('obs_'+id),v=s.rascunhos.get(String(id));
  if(!b||!v){bancosRelatoriosAlterados.delete(id);invalidos.push(id);continue}
  // Não reintroduzir banco removido do cadastro nem reabrir boleto já emitido.
  if(v.banco&&!Array.from(b.options).some(opt=>opt.value===v.banco)){bancosRelatoriosAlterados.delete(id);invalidos.push(id);continue}
  b.value=v.banco;if(o)o.value=v.obs;
  document.getElementById('linha_relatorio_'+id)?.classList.add('relatorio-alterado');
 }
 for(const c of checksBancosRelatorio()){
  c.checked=s.selecionados.has(String(c.dataset.id));
  document.getElementById('linha_relatorio_'+c.dataset.id)?.classList.toggle('relatorio-selecionado',c.checked);
 }
 for(const [id,v] of s.edicoes){const e=document.getElementById(id);if(e)e.value=v;}
 if(invalidos.length)mostrarToastSistema('Relatórios alterados no servidor',invalidos.length+' alteração(ões) local(is) não puderam ser reaplicadas. Confira os registros atualizados.');
}

async function carregarRelatorios(silencioso = false){
  if(!["admin","financeiro","banco"].includes(usuarioLogado?.tipo))return;
  if(silencioso&&bloquearAtualizacaoRelatoriosV543()){avisoAtualizacaoRelatoriosV543(true);return}
  if(silencioso&&relatorioCargaAtivaV543)return;
  const ticket=++relatorioCargaV543;relatorioCargaAtivaV543=ticket;
  try{
    if(!silencioso) mostrarCarregando("Atualizando dados...");

    if(!bancosJaCarregados){
      await carregarBancos();
    }

    const resposta = await banco.from("boletos").select("*").order("id",{ascending:false});
    if(resposta.error){
      console.error("Erro ao carregar boletos:", resposta.error);
      mostrarToastSistema("Erro ao carregar", "Não foi possível buscar os relatórios agora. Tente novamente.");
      return;
    }

    if(ticket!==relatorioCargaV543)return;
    if(silencioso&&bloquearAtualizacaoRelatoriosV543()){avisoAtualizacaoRelatoriosV543(true);return}
    await carregarParcelasRelatoriosFinanceiro();
    if(ticket!==relatorioCargaV543)return;
    if(silencioso&&bloquearAtualizacaoRelatoriosV543()){avisoAtualizacaoRelatoriosV543(true);return}
    todosBoletos = resposta.data || [];
    montarTabela();
    relatorioUltimaCargaV543=Date.now();
    relatorioPendenteV557=false;
    avisoAtualizacaoRelatoriosV543(false);
    montarHistorico();
    atualizarDashboard();
    carregarNotificacoes();
    sistemaJaCarregado = true;
  }catch(erro){
    console.error("Erro geral ao carregar relatórios:", erro);
    mostrarToastSistema("Erro no carregamento", "Confira sua internet e tente abrir novamente.");
  }finally{
    if(relatorioCargaAtivaV543===ticket)relatorioCargaAtivaV543=0;
    if(!silencioso) esconderCarregando();
  }
}

function relatorioPossuiBoletoEmitidoV376(rel){
  if(!rel)return false;
  return cobrancasDoRelatorioV261(rel,parcelasRelatoriosFinanceiro).some(x=>{
    const st=String(x.status||"").toLowerCase();
    return ["aberto","pago","vencido"].includes(st) ||
      !!String(x.nosso_numero||x.bradesco_nosso_numero||x.linha_digitavel||"").trim();
  });
}
function montarSelectBanco(id, bancoAtual){
  const rel=(todosBoletos||[]).find(x=>String(x.id)===String(id));
  if(relatorioPossuiBoletoEmitidoV376(rel))
    return '<span class="status" style="display:inline-block;background:#e7f5e9;color:#246a36;padding:8px 12px;border-radius:10px;font-weight:700" title="Banco bloqueado após emissão confirmada">✓ Boleto emitido</span>';
  let html = `<select id="banco_${id}" onchange="marcarBancoRelatorioAlterado('${id}')"><option value="">Selecione</option>`;
  listaBancos.forEach(b => html += `<option value="${b.nome}" ${b.nome === bancoAtual ? "selected" : ""}>${b.nome}</option>`);
  html += `</select>`;
  return html;
}

let parcelasRelatoriosFinanceiro=[];
async function carregarParcelasRelatoriosFinanceiro(){
  if(!["financeiro","banco","admin"].includes(String(usuarioLogado?.tipo||""))){parcelasRelatoriosFinanceiro=[];return;}
  try{
    const r=await banco.from("cobrancas_bancarias").select("*").neq("status","cancelado").order("parcela_numero",{ascending:true});
    parcelasRelatoriosFinanceiro=r.error?[]:(r.data||[]);
  }catch(e){parcelasRelatoriosFinanceiro=[];console.warn("Parcelas no relatório:",e)}
}
// V261 — concilia relatório com cobranças já emitidas mesmo quando o registro antigo
// não recebeu relatorio_id. Usa banco + NF/Título como chave segura de fallback.
// V262 — consolida parcelas do mesmo relatório sem duplicar preparação + boleto emitido.
// Para a mesma parcela (número/vencimento/valor), o registro confirmado pelo banco tem
// prioridade sobre uma preparação pendente antiga. Nenhum boleto emitido é apagado.
function prioridadeCobrancaV262(x){
  const st=String(x?.status||'');
  if(['pago','vencido','aberto'].includes(st))return 30;
  if(st==='pendente_integracao')return 10;
  return 20;
}
function consolidarParcelasRelatorioV262(rows){
  const mapa=new Map();
  for(const x of (rows||[])){
    if(!x||x.status==='cancelado')continue;
    const n=Number(x.parcela_numero||0);
    // V264: dentro do mesmo relatório/pedido, o número da parcela é a identidade.
    // Se o valor total foi corrigido, não exibimos a versão antiga + a nova como duas parcelas.
    // Um boleto já confirmado pelo banco sempre prevalece sobre preparação pendente.
    const k=n>0?`PARCELA:${n}`:`SEMNUM:${String(x.vencimento||'')}|${Math.round(Number(x.valor||0)*100)}`;
    const atual=mapa.get(k);
    const px=prioridadeCobrancaV262(x), pa=prioridadeCobrancaV262(atual);
    const tx=String(x.atualizado_em||x.updated_at||x.created_at||x.criado_em||'');
    const ta=String(atual?.atualizado_em||atual?.updated_at||atual?.created_at||atual?.criado_em||'');
    if(!atual||px>pa||(px===pa&&tx>ta))mapa.set(k,x);
  }
  return [...mapa.values()].sort((a,b)=>Number(a.parcela_numero||0)-Number(b.parcela_numero||0)||String(a.vencimento||'').localeCompare(String(b.vencimento||'')));
}
function cobrancasDoRelatorioV261(rel,fonte){
  if(!rel)return [];
  const rows=(fonte||[]).filter(x=>x&&x.status!=="cancelado");
  let ps=rows.filter(x=>String(x.relatorio_id||"")===String(rel.id||""));
  if(ps.length)return consolidarParcelasRelatorioV262(ps);
  const nf=String(rel.numero_nf||"").replace(/\s+/g,"").toUpperCase();
  const bc=codigoBancoCobranca(rel.banco);
  if(!nf||!bc)return [];
  ps=rows.filter(x=>String(x.banco||"")===bc && String(x.numero_nf||"").replace(/\s+/g,"").toUpperCase()===nf);
  return consolidarParcelasRelatorioV262(ps);
}
function relatorioTotalmenteEmitidoV262(rel){
  const ps=cobrancasDoRelatorioV261(rel,parcelasRelatoriosFinanceiro);
  return !!ps.length&&ps.every(x=>['aberto','pago','vencido'].includes(String(x.status||'')));
}
function resumoParcelasRelatorioFinanceiro(relatorioId){
  const rel=(todosBoletos||[]).find(x=>String(x.id)===String(relatorioId));
  const ps=cobrancasDoRelatorioV261(rel,parcelasRelatoriosFinanceiro);
  if(!ps.length){
    const prev=Array.isArray(rel?.parcelas_json)?rel.parcelas_json:[];
    if(!prev.length)return '<span class="rel-parcelas-vazio">—</span>';
    const cond=rel?.condicao_pagamento||"Personalizado";
    return `<div class="rel-parcelas-resumo"><b>${escaparHtmlEmail(cond)} • ${prev.length} parcela(s)</b>${prev.map((x,i)=>`<span>${Number(x.numero||i+1)}/${Number(x.total||prev.length)} • ${x.vencimento?new Date(x.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'} • ${cobMoeda(x.valor)}</span>`).join('')}</div>`;
  }
  const cond=ps[0]?.condicao_pagamento||"Personalizado";
  const linhas=ps.map((x,i)=>{
    const dt=x.vencimento?new Date(x.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—';
    const st=x.status==='aberto'?' • emitido':x.status==='pago'?' • pago':'';
    return `<span>${Number(x.parcela_numero||i+1)}/${Number(x.parcela_total||ps.length)} • ${dt} • ${cobMoeda(x.valor)}${st}</span>`;
  }).join('');
  return `<div class="rel-parcelas-resumo"><b>${escaparHtmlEmail(cond)} • ${ps.length} parcela(s)</b>${linhas}</div>`;
}

function montarTabela(){
  const tabela = document.getElementById("tabela");
  const selecaoV543=capturarSelecaoRelatoriosV543();
  tabela.innerHTML = "";

  const podeSalvarEmLote = usuarioLogado && (usuarioLogado.tipo === "banco" || usuarioLogado.tipo === "admin");
  const cabecalhoSelecao = document.getElementById("cabecalhoSelecionarBanco");
  const barraLote = document.getElementById("barraSalvarBancosLote");
  if(cabecalhoSelecao) cabecalhoSelecao.style.display = podeSalvarEmLote ? "" : "none";
  if(barraLote) barraLote.classList.toggle("ativa", podeSalvarEmLote);

  const cabecalhoAcao=document.getElementById("cabecalhoAcaoRelatorios");
  const ocultarAcaoBanco=usuarioLogado && usuarioLogado.tipo==="banco";
  if(cabecalhoAcao) cabecalhoAcao.style.display=ocultarAcaoBanco ? "none" : "";
  const cabecalhoParcelas=document.getElementById("cabecalhoParcelasRelatorios");
  const mostrarParcelas=usuarioLogado?.tipo==="financeiro";
  if(cabecalhoParcelas)cabecalhoParcelas.style.display=mostrarParcelas?"":"none";

  const andamento = todosBoletos
    .filter(item => item.status !== "Finalizado")
    .sort((a,b) => valorParaNumero(b.valor || 0) - valorParaNumero(a.valor || 0));

  andamento.forEach(item => {
    let bancoCampo = item.banco || "";
    let observacaoCampo = item.observacao || "";
    let botoes = "";
    let nomeCampo = item.nome || "";
    let valorCampo = "R$ " + valorParaNumero(item.valor || 0).toLocaleString("pt-BR");

    if(usuarioLogado.tipo === "financeiro"){
      nomeCampo = `<input id="edit_nome_${item.id}" value="${item.nome || ""}" oninput="marcarEdicaoRelatorio()">`;
      valorCampo = `<input type="text" id="edit_valor_${item.id}" value="${valorParaInput(item.valor || 0)}" inputmode="decimal" oninput="mascaraValor(this);marcarEdicaoRelatorio()">`;
      botoes += `<button class="btn azul" onclick="editarRelatorio('${item.id}')">Editar</button>`;
      botoes += `<button class="btn azul" type="button" onclick="editarVencimentosRelatorioV375('${item.id}')">📅 Vencimentos</button>`;
      if(item.banco){
        if(bancoSuportaCobrancaIntegrada(item.banco)){
          const jaEmitido=relatorioTotalmenteEmitidoV262(item);
          const rotulo=jaEmitido?"✅ Boleto emitido":((codigoBancoCobranca(item.banco)==="bb"||codigoBancoCobranca(item.banco)==="bradesco")?"💳 Emitir boleto":"📝 Preparar cobrança");
          botoes += jaEmitido
            ? `<button class="btn verde" type="button" disabled title="Todas as parcelas deste lançamento já foram emitidas">${rotulo}</button>`
            : `<button class="btn verde" onclick="abrirEmissaoBoletoRelatorio('${item.id}')">${rotulo}</button>`;
        }
        botoes += `<button class="btn roxo" onclick="finalizar('${item.id}')">Finalizar</button>`;
      }
      botoes += `<button class="btn vermelho" onclick="excluir('${item.id}')">Excluir</button>`;
    }

    if(usuarioLogado.tipo === "banco"){
      bancoCampo = montarSelectBanco(item.id, item.banco || "");
      observacaoCampo = `<input id="obs_${item.id}" value="${item.observacao || ""}" placeholder="Observação" oninput="marcarBancoRelatorioAlterado('${item.id}')">`;
      botoes = "";
    }

    if(usuarioLogado.tipo === "admin"){
      nomeCampo = `<input id="edit_nome_${item.id}" value="${item.nome || ""}" oninput="marcarEdicaoRelatorio()">`;
      valorCampo = `<input type="text" id="edit_valor_${item.id}" value="${valorParaInput(item.valor || 0)}" inputmode="decimal" oninput="mascaraValor(this);marcarEdicaoRelatorio()">`;
      bancoCampo = montarSelectBanco(item.id, item.banco || "");
      observacaoCampo = `<input id="obs_${item.id}" value="${item.observacao || ""}" placeholder="Observação" oninput="marcarBancoRelatorioAlterado('${item.id}')">`;
      botoes += `<button class="btn azul" onclick="editarRelatorio('${item.id}')">Editar</button>`;
      botoes += `<button class="btn azul" type="button" onclick="editarVencimentosRelatorioV375('${item.id}')">📅 Vencimentos</button>`;
      if(item.banco){
        if(bancoSuportaCobrancaIntegrada(item.banco)){
          const jaEmitido=relatorioTotalmenteEmitidoV262(item);
          const rotulo=jaEmitido?"✅ Boleto emitido":((codigoBancoCobranca(item.banco)==="bb"||codigoBancoCobranca(item.banco)==="bradesco")?"💳 Emitir boleto":"📝 Preparar cobrança");
          botoes += jaEmitido
            ? `<button class="btn verde" type="button" disabled title="Todas as parcelas deste lançamento já foram emitidas">${rotulo}</button>`
            : `<button class="btn verde" onclick="abrirEmissaoBoletoRelatorio('${item.id}')">${rotulo}</button>`;
        }
        botoes += `<button class="btn roxo" onclick="finalizar('${item.id}')">Finalizar</button>`;
      }
      botoes += `<button class="btn vermelho" onclick="excluir('${item.id}')">Excluir</button>`;
    }

    const selecaoCampo = podeSalvarEmLote && !relatorioPossuiBoletoEmitidoV376(item)
      ? `<input type="checkbox" class="relatorio-check check-banco-lote" id="check_banco_${item.id}" data-id="${item.id}" onchange="atualizarSelecaoBancosRelatorio('${item.id}',this.checked)">`
      : "";

    tabela.innerHTML += `<tr id="linha_relatorio_${item.id}">
      <td style="${podeSalvarEmLote ? "" : "display:none;"}">${selecaoCampo}</td>
      <td>${nomeCampo}</td><td>${valorCampo}</td><td>${bancoCampo}</td><td>${observacaoCampo}</td>
      <td style="${usuarioLogado?.tipo==="financeiro"?"":"display:none;"}">${usuarioLogado?.tipo==="financeiro"?resumoParcelasRelatorioFinanceiro(item.id):""}</td>
      <td>${item.criado_por || ""}</td><td>${relatorioPossuiBoletoEmitidoV376(item) ? `<span class="status" style="display:inline-block;background:#e7f5e9;color:#246a36;padding:7px 12px;border-radius:12px;font-weight:700">✓ Boleto emitido${item.banco ? ` — ${String(item.banco).replace(/[&<>"\x27]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","\x27":"&#39;"}[c]))}` : ""}</span>` : `<span class="status andamento">Em andamento</span>`}</td>
      <td style="${usuarioLogado && usuarioLogado.tipo === "banco" ? "display:none;" : ""}">${botoes}</td>
    </tr>`;
  });

  restaurarSelecaoRelatoriosV543(selecaoV543);
  atualizarResumoRelatorios(andamento);
  atualizarContadorBancosLote();
}

function atualizarResumoRelatorios(andamento){
  const totalLancado = andamento.reduce((soma, item) => soma + valorParaNumero(item.valor || 0), 0);
  const totalLancadoEl = document.getElementById("totalLancadoRelatorio");
  const totalBancosEl = document.getElementById("totalAutorizadoBancos");

  if(totalLancadoEl) totalLancadoEl.innerHTML = formatarMoeda(totalLancado);
  if(!totalBancosEl) return;

  const totaisPorBanco = {};
  andamento.forEach(item => {
    if(item.banco){
      if(!totaisPorBanco[item.banco]) totaisPorBanco[item.banco] = 0;
      totaisPorBanco[item.banco] += valorParaNumero(item.valor || 0);
    }
  });

  const bancos = Object.keys(totaisPorBanco).sort();
  if(bancos.length === 0){
    totalBancosEl.innerHTML = `<div class="texto-vazio">Nenhum banco autorizado.</div>`;
    return;
  }

  totalBancosEl.innerHTML = `<ul>${bancos.map(nome => `<li><span>${nome}</span><b>${formatarMoeda(totaisPorBanco[nome])}</b></li>`).join("")}</ul>`;
}

function formatarValorDigitado(valor){
  valor = String(valor || "").replace(/R\$\s?/g, "").trim();
  valor = valor.replace(/[^0-9,]/g, "");

  const partes = valor.split(",");
  let inteiro = partes[0].replace(/\D/g, "");
  let centavos = partes.length > 1 ? partes.slice(1).join("").replace(/\D/g, "").slice(0, 2) : null;

  inteiro = inteiro.replace(/^0+(?=\d)/, "");
  inteiro = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  if(centavos !== null){
    return inteiro + "," + centavos;
  }

  return inteiro;
}

function mascaraValor(input){
  if(!input) return;
  input.value = formatarValorDigitado(input.value);
}

function valorParaNumero(valor){
  if(typeof valor === "number"){
    return isNaN(valor) ? 0 : valor;
  }

  let texto = String(valor || "")
    .replace(/R\$\s?/g, "")
    .trim();

  if(!texto) return 0;

  // Quando o usuário digita no padrão brasileiro: 797,20 ou 1.050,20
  if(texto.includes(",")){
    texto = texto.replace(/\./g, "").replace(",", ".");
  }else{
    // Quando vem como milhar: 1.050 / 10.000 / 100.000
    // Mas preserva números decimais do banco, como 797.2
    const pareceMilhar = /^-?\d{1,3}(\.\d{3})+$/.test(texto);
    if(pareceMilhar){
      texto = texto.replace(/\./g, "");
    }
  }

  const numero = Number(texto);
  return isNaN(numero) ? 0 : numero;
}

function valorParaInput(valor){
  return valorParaNumero(valor).toLocaleString("pt-BR", {minimumFractionDigits:2, maximumFractionDigits:2});
}

function formatarMoeda(valor){
  return "R$ " + valorParaNumero(valor).toLocaleString("pt-BR", {minimumFractionDigits:2, maximumFractionDigits:2});
}

function normalizarTexto(texto){
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function formatarDataInput(data){
  const d = new Date(data);
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2,"0");
  const dia = String(d.getDate()).padStart(2,"0");
  return `${ano}-${mes}-${dia}`;
}

function inicioDoDia(data){
  const d = data instanceof Date ? new Date(data) : new Date(String(data).includes("T") ? data : String(data) + "T00:00:00");
  d.setHours(0,0,0,0);
  return d;
}

function filtrarPorPeriodo(lista, filtro, dataEspecifica, dataInicio, dataFim){
  const hoje = inicioDoDia(new Date());
  return lista.filter(item => {
    if(!item.data_finalizacao) return false;
    const dataItem = inicioDoDia(item.data_finalizacao);

    if(filtro === "todos") return true;

    if(filtro === "semana"){
      const semanaAtras = new Date(hoje);
      semanaAtras.setDate(hoje.getDate() - 7);
      return dataItem >= semanaAtras && dataItem <= hoje;
    }

    if(filtro === "mes"){
      return dataItem.getMonth() === hoje.getMonth() && dataItem.getFullYear() === hoje.getFullYear();
    }

    if(filtro === "ano"){
      return dataItem.getFullYear() === hoje.getFullYear();
    }

    if(filtro === "data"){
      if(!dataEspecifica) return true;
      const dataDigitada = inicioDoDia(dataEspecifica);
      return dataItem.getTime() === dataDigitada.getTime();
    }

    if(filtro === "periodo"){
      if(!dataInicio || !dataFim) return true;
      const inicio = inicioDoDia(dataInicio);
      const fim = inicioDoDia(dataFim);
      return dataItem >= inicio && dataItem <= fim;
    }

    return true;
  });
}

function atualizarAbasFiltro(prefixo, filtroAtual){
  ["semana","mes","ano","todos"].forEach(tipo => {
    const botao = document.getElementById(prefixo + "_" + tipo);
    if(botao){
      botao.classList.remove("ativo");
      if(tipo === filtroAtual) botao.classList.add("ativo");
    }
  });
}

function preencherDatasDashboard(inicio, fim){
  const inputInicio = document.getElementById("dataDashboardInicio");
  const inputFim = document.getElementById("dataDashboardFim");
  if(inputInicio) inputInicio.value = inicio || "";
  if(inputFim) inputFim.value = fim || "";
}

function setFiltroDashboard(tipo){
  filtroDashboard = tipo;
  dataDashboardEspecifica = "";
  dataDashboardInicio = "";
  dataDashboardFim = "";
  preencherDatasDashboard("", "");
  atualizarAbasFiltro("dash", filtroDashboard);
  atualizarDashboard();
}

function mostrarDashboardHoje(){
  const hoje = formatarDataInput(new Date());
  filtroDashboard = "data";
  dataDashboardEspecifica = hoje;
  dataDashboardInicio = hoje;
  dataDashboardFim = hoje;
  preencherDatasDashboard(hoje, hoje);
  atualizarAbasFiltro("dash", "");
  atualizarDashboard();
}

function buscarPeriodoDashboard(){
  const inicio = document.getElementById("dataDashboardInicio").value;
  const fim = document.getElementById("dataDashboardFim").value;

  if(!inicio || !fim){ alert("Escolha a data inicial e a data final"); return; }
  if(inicioDoDia(inicio) > inicioDoDia(fim)){ alert("A data inicial não pode ser maior que a data final"); return; }

  dataDashboardInicio = inicio;
  dataDashboardFim = fim;

  if(inicio === fim){
    filtroDashboard = "data";
    dataDashboardEspecifica = inicio;
  }else{
    filtroDashboard = "periodo";
    dataDashboardEspecifica = "";
  }

  atualizarAbasFiltro("dash", "");
  atualizarDashboard();
}


function setFiltroHistorico(tipo){
  filtroHistorico = tipo;
  dataHistoricoEspecifica = "";
  document.getElementById("dataHistorico").value = "";
  atualizarAbasFiltro("hist", filtroHistorico);
  montarHistorico();
}

function buscarDataHistorico(){
  const data = document.getElementById("dataHistorico").value;
  if(!data){ alert("Escolha uma data para buscar"); return; }
  filtroHistorico = "data";
  dataHistoricoEspecifica = data;
  atualizarAbasFiltro("hist", "");
  montarHistorico();
}

function buscarNomeHistorico(){
  filtroNomeHistorico = normalizarTexto(document.getElementById("buscaNomeHistorico").value);
  montarHistorico();
}

function limparBuscaNomeHistorico(){
  filtroNomeHistorico = "";
  document.getElementById("buscaNomeHistorico").value = "";
  montarHistorico();
}

function atualizarResumoHistoricoClientes(finalizados){
  const box = document.getElementById("resumoHistoricoClientes");
  if(!box) return;

  if(!filtroNomeHistorico){
    box.innerHTML = `<div class="resumo-card"><p>Resumo por Cliente</p><div class="texto-vazio">Digite um nome ou parte do nome para ver o total individual dos clientes pesquisados.</div></div>`;
    return;
  }

  if(finalizados.length === 0){
    box.innerHTML = `<div class="resumo-card"><p>Resumo por Cliente</p><div class="texto-vazio">Nenhum cliente encontrado com essa pesquisa.</div></div>`;
    return;
  }

  const clientes = {};

  finalizados.forEach(item => {
    const nomeOriginal = String(item.nome || "Cliente sem nome").trim() || "Cliente sem nome";
    const chave = normalizarTexto(nomeOriginal);
    const valor = valorParaNumero(item.valor || 0);
    const nomeBanco = item.banco || "Sem banco";

    if(!clientes[chave]){
      clientes[chave] = {nome:nomeOriginal,total:0,bancos:{}};
    }

    clientes[chave].total += valor;
    if(!clientes[chave].bancos[nomeBanco]) clientes[chave].bancos[nomeBanco] = 0;
    clientes[chave].bancos[nomeBanco] += valor;
  });

  const listaClientes = Object.values(clientes).sort((a,b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const totalClientesHtml = listaClientes.map(cliente =>
    `<li><span>${cliente.nome}</span><b>${formatarMoeda(cliente.total)}</b></li>`
  ).join("");

  const totalBancosHtml = listaClientes.map(cliente => {
    const bancosHtml = Object.keys(cliente.bancos).sort().map(nomeBanco =>
      `<li><span>${nomeBanco}</span><b>${formatarMoeda(cliente.bancos[nomeBanco])}</b></li>`
    ).join("");

    return `<div style="margin-bottom:14px;"><b>${cliente.nome}</b><ul>${bancosHtml}</ul></div>`;
  }).join("");

  box.innerHTML = `
    <div class="resumo-card">
      <p>Total comprado por cliente pesquisado</p>
      <ul>${totalClientesHtml}</ul>
    </div>
    <div class="resumo-card">
      <p>Total por banco de cada cliente</p>
      ${totalBancosHtml}
    </div>
  `;
}

function montarHistorico(){
  const tabela = document.getElementById("tabelaHistorico");
  tabela.innerHTML = "";
  let finalizados = filtrarPorPeriodo(todosBoletos.filter(item => item.status === "Finalizado"), filtroHistorico, dataHistoricoEspecifica);

  if(filtroNomeHistorico){
    finalizados = finalizados.filter(item => normalizarTexto(item.nome).includes(filtroNomeHistorico));
  }

  atualizarResumoHistoricoClientes(finalizados);

  finalizados.forEach(item => {
    let botoes = "";
    if(usuarioLogado.tipo === "financeiro" || usuarioLogado.tipo === "admin"){
      botoes = `<button class="btn azul" onclick="editarHistorico('${item.id}')">Editar</button>`;
    }

    tabela.innerHTML += `<tr><td>${item.nome || ""}</td><td>${formatarMoeda(item.valor || 0)}</td><td>${item.banco || ""}</td><td>${item.observacao || ""}</td><td>${item.data_finalizacao ? new Date(item.data_finalizacao).toLocaleDateString("pt-BR") : ""}</td><td>${item.editado_por || ""}</td><td>${item.data_edicao ? new Date(item.data_edicao).toLocaleString("pt-BR") : ""}</td><td>${botoes}</td></tr>`;
  });

  atualizarAbasFiltro("hist", filtroHistorico);
}

function atualizarDashboard(){
  const finalizados = filtrarPorPeriodo(todosBoletos.filter(item => item.status === "Finalizado"), filtroDashboard, dataDashboardEspecifica, dataDashboardInicio, dataDashboardFim);
  let total = 0;
  let bancosGrafico = {};

  finalizados.forEach(item => {
    total += valorParaNumero(item.valor || 0);
    if(item.banco){
      if(!bancosGrafico[item.banco]) bancosGrafico[item.banco] = 0;
      bancosGrafico[item.banco] += valorParaNumero(item.valor || 0);
    }
  });

  let titulo = "Total Finalizado";
  if(filtroDashboard === "semana") titulo = "Total da Semana";
  if(filtroDashboard === "mes") titulo = "Total do Mês";
  if(filtroDashboard === "ano") titulo = "Total do Ano";
  if(filtroDashboard === "todos") titulo = "Total Geral Finalizado";
  if(filtroDashboard === "data") titulo = "Total de Hoje";
  if(filtroDashboard === "periodo") titulo = "Total do Período";

  document.getElementById("tituloTotal").innerHTML = titulo;
  document.getElementById("total").innerHTML = formatarMoeda(total);

  const labels = Object.keys(bancosGrafico);
  const valores = Object.values(bancosGrafico);
  const cores = labels.map(nomeBanco => {
    const encontrado = listaBancos.find(b => b.nome === nomeBanco);
    return encontrado?.cor || "#5a4fa3";
  });

  montarGraficoFallback(labels, valores, cores);

  if(typeof Chart === "undefined"){
    const canvas = document.getElementById("grafico");
    if(canvas) canvas.style.display = "none";
    atualizarAbasFiltro("dash", filtroDashboard);
    return;
  }

  const canvas = document.getElementById("grafico");
  if(canvas) canvas.style.display = "block";

  if(grafico) grafico.destroy();

  grafico = new Chart(document.getElementById("grafico"), {
    type:"bar",
    data:{labels:labels,datasets:[{label:"Total por banco",data:valores,backgroundColor:cores,borderColor:cores,borderWidth:1}]},
    options:{responsive:true,maintainAspectRatio:false}
  });

  atualizarAbasFiltro("dash", filtroDashboard);
}

function montarGraficoFallback(labels, valores, cores = []){
  const boxGrafico = document.querySelector(".grafico-box");
  if(!boxGrafico) return;

  let fallback = document.getElementById("graficoFallback");
  if(!fallback){
    fallback = document.createElement("div");
    fallback.id = "graficoFallback";
    fallback.className = "grafico-fallback";
    boxGrafico.appendChild(fallback);
  }

  if(labels.length === 0){
    fallback.innerHTML = `<div class="texto-vazio">Nenhum valor finalizado nesse período.</div>`;
    return;
  }

  const maior = Math.max(...valores, 1);
  fallback.innerHTML = labels.map((nome, i) => {
    const valor = valores[i] || 0;
    const largura = Math.max(4, Math.round((valor / maior) * 100));
    const cor = cores[i] || "#5a4fa3";
    return `<div class="grafico-linha"><div class="grafico-nome">${nome}</div><div class="grafico-barra"><div class="grafico-preenchido" style="width:${largura}%;background:${cor}"></div></div><div class="grafico-valor">${formatarMoeda(valor)}</div></div>`;
  }).join("");
}


function atualizarBotaoNotificacao(){
  const botao=document.getElementById("btnNotificacao");
  if(!botao) return;

  const ativo=
    "Notification" in window &&
    Notification.permission==="granted" &&
    localStorage.getItem("sofisticatto_notificacoes_ativas")==="1";

  botao.textContent=ativo ? "Notificação ativada ✅" : "Ativar notificação";
  botao.classList.toggle("ativo",ativo);
}

async function solicitarPermissaoNotificacao(){
  if(!("Notification" in window)){
    alert("Este navegador não suporta notificações.");
    return;
  }

  try{
    const permissao=await Notification.requestPermission();

    if(permissao!=="granted"){
      localStorage.removeItem("sofisticatto_notificacoes_ativas");
      alert("A permissão de notificações não foi concedida.");
      atualizarBotaoNotificacao();
      return;
    }

    localStorage.setItem("sofisticatto_notificacoes_ativas","1");

    const registro=await prepararNotificacaoMobile();

    if(registro && registro.showNotification){
      await registro.showNotification("Sofisticatto Financeiro",{
        body:"Notificações ativadas neste dispositivo.",
        tag:"sofisticatto-teste",
        renotify:true,
        data:{url:"/"}
      });
    }else{
      new Notification("Sofisticatto Financeiro",{
        body:"Notificações ativadas neste dispositivo.",
        tag:"sofisticatto-teste"
      });
    }

    mostrarBalaoSistema(
      "Notificações ativadas",
      "Uma notificação de teste foi enviada para este dispositivo."
    );

    alert(
      "Notificações ativadas. Uma mensagem de teste foi enviada. " +
      "Caso ela não apareça, confira nas configurações do Android se o Chrome pode mostrar notificações."
    );

    atualizarBotaoNotificacao();
  }catch(erro){
    console.error("Erro ao ativar notificações:",erro);
    alert("Não foi possível ativar notificações neste dispositivo: "+(erro.message || erro));
  }
}

function mostrarBalaoSistema(titulo, mensagem){
  const container = document.getElementById("toastContainer");
  if(!container) return;

  const item = document.createElement("div");
  item.className = "toast-notificacao";
  item.innerHTML = `<b>🔔 ${titulo}</b><span>${mensagem}</span><br><small>Agora</small>`;
  container.appendChild(item);

  setTimeout(() => {
    item.style.opacity = "0";
    item.style.transform = "translateY(15px)";
    item.style.transition = ".25s";
    setTimeout(() => item.remove(), 300);
  }, 7000);
}

function mostrarToastSistema(titulo, mensagem){
  mostrarBalaoSistema(titulo, mensagem);
}

async function notificarChrome(titulo,mensagem){
  if(!("Notification" in window)) return;
  if(Notification.permission!=="granted") return;
  if(localStorage.getItem("sofisticatto_notificacoes_ativas")!=="1") return;

  try{
    const registro=
      registroNotificacaoMobile ||
      await prepararNotificacaoMobile();

    if(registro && registro.showNotification){
      await registro.showNotification(titulo,{
        body:mensagem,
        tag:`sofisticatto-${Date.now()}`,
        renotify:true,
        data:{url:"/"}
      });
      return;
    }

    const notificacao=new Notification(titulo,{
      body:mensagem,
      tag:`sofisticatto-${Date.now()}`,
      renotify:true
    });

    notificacao.onclick=()=>{
      window.focus();
      mostrarSecao("relatorios");
      notificacao.close();
    };
  }catch(erro){
    console.warn("Não foi possível mostrar a notificação:",erro);
  }
}

function processarNotificacaoTempoReal(payload){
  if(!usuarioLogado || !sistemaJaCarregado || !payload || !payload.new) return;

  const novo = payload.new;
  const chaveEvento = `${payload.eventType}_${novo.id || "semid"}_${novo.status || ""}_${novo.banco || ""}_${novo.valor || ""}`;

  if(notificacoesRecebidas.has(chaveEvento)) return;
  notificacoesRecebidas.add(chaveEvento);
  setTimeout(() => notificacoesRecebidas.delete(chaveEvento), 30000);

  if(usuarioLogado.tipo === "banco"){
    if(payload.eventType === "INSERT" && novo.status !== "Finalizado" && !novo.banco){
      notificarChrome("Novo relatório lançado", `Cliente: ${novo.nome || "Sem nome"} | Valor: ${formatarMoeda(novo.valor || 0)}`);
    }

    if(payload.eventType === "UPDATE" && novo.status !== "Finalizado" && !novo.banco){
      notificarChrome("Relatório alterado", `Cliente: ${novo.nome || "Sem nome"} | Valor: ${formatarMoeda(novo.valor || 0)}`);
    }
  }

  if(usuarioLogado.tipo === "financeiro" || usuarioLogado.tipo === "admin"){
    if(payload.eventType === "UPDATE" && novo.status !== "Finalizado" && novo.banco){
      notificarChrome("Banco autorizado", `${novo.banco} autorizado para ${novo.nome || "cliente"} | Valor: ${formatarMoeda(novo.valor || 0)}`);
    }

    if(payload.eventType === "UPDATE" && novo.status === "Finalizado"){
      notificarChrome("Relatório finalizado", `${novo.nome || "cliente"} foi finalizado | Valor: ${formatarMoeda(novo.valor || 0)}`);
    }
  }
}


// V557: polling leve e incremental; nenhuma recarga completa em outras áreas.
async function sincronizarPerfilImediatamente(mostrarAvisos=true,aoAbrir=false){
 if(!banco||!usuarioLogado||!['banco','financeiro','admin'].includes(usuarioLogado.tipo)||relatorioMonitorV543||document.hidden)return;
 const agora=Date.now(),visivel=telaFinanceiraV557();
 if(agora<monitoramentoBloqueadoAteV557)return;
 if(agora-monitoramentoUltimaConsultaV557<(visivel?4000:30000)){
   if(aoAbrir&&visivel&&relatorioPendenteV557&&!relatorioCargaAtivaV543&&!bloquearAtualizacaoRelatoriosV543())await carregarRelatorios(true);
   return;
 }
 relatorioMonitorV543=true;monitoramentoUltimaConsultaV557=agora;
 const perfil=usuarioLogado.tipo==='admin'?'financeiro':usuarioLogado.tipo;
 try{
  let q=banco.from('notificacoes_sistema').select('id,titulo,mensagem').eq('destinatario_tipo',perfil);
  q=monitoramentoPerfilPreparado?q.gt('id',ultimaNotificacaoPerfilId||0).order('id',{ascending:true}).limit(20):q.order('id',{ascending:false}).limit(1);
  const resposta=await q;
  if(resposta.error){monitoramentoBloqueadoAteV557=Date.now()+60000;console.warn('Monitoramento: nova tentativa em 60s',resposta.error.message);return;}
  const registros=resposta.data||[];
  if(!monitoramentoPerfilPreparado){
   ultimaNotificacaoPerfilId=registros[0]?.id||0;
   monitoramentoPerfilPreparado=true;
  }else if(registros.length){
   ultimaNotificacaoPerfilId=registros[registros.length-1].id;
   relatorioPendenteV557=true;
   await carregarNotificacoesPersistentes();
   if(mostrarAvisos)for(const item of registros)await notificarChrome(item.titulo||'Sofisticatto Financeiro',item.mensagem||'Existe uma nova atualização.');
  }
  if(telaFinanceiraV557()&&sistemaJaCarregado&&(relatorioPendenteV557||atualizacaoPendenteEnquantoEdita||Date.now()-relatorioUltimaCargaV543>=120000)){
   if(!bloquearAtualizacaoRelatoriosV543())await carregarRelatorios(true);
   else avisoAtualizacaoRelatoriosV543(true);
  }
 }catch(e){monitoramentoBloqueadoAteV557=Date.now()+60000;console.warn('Monitoramento: nova tentativa em 60s',e.message)}
 finally{relatorioMonitorV543=false}
}

function iniciarMonitoramentoPerfilFallback(){
  if(!usuarioLogado) return;
  if(!["banco","financeiro","admin"].includes(usuarioLogado.tipo)) return;

  if(monitoramentoPerfilIntervalo){
    clearInterval(monitoramentoPerfilIntervalo);
  }

  monitoramentoPerfilPreparado=false;
  sincronizarPerfilImediatamente(false);

  monitoramentoPerfilIntervalo=setInterval(()=>{
    sincronizarPerfilImediatamente(true);
  },4000);
}

document.addEventListener("visibilitychange",()=>{
  if(!document.hidden && usuarioLogado){
    sincronizarPerfilImediatamente(true);
  }
});

window.addEventListener("focus",()=>{
  if(usuarioLogado){
    sincronizarPerfilImediatamente(true);
  }
});

async function carregarNotificacoesPersistentes(){
  if(!banco || !usuarioLogado) return;

  try{
    const resposta=await banco
      .from("notificacoes_sistema")
      .select("*")
      .eq("destinatario_tipo",usuarioLogado.tipo==="admin" ? "financeiro" : usuarioLogado.tipo)
      .order("created_at",{ascending:false})
      .limit(30);

    if(resposta.error){
      console.warn("Tabela notificacoes_sistema ainda não disponível:",resposta.error.message);
      notificacoesSistema=[];
      carregarNotificacoes();
      return;
    }

    notificacoesSistema=resposta.data || [];
    carregarNotificacoes();
  }catch(erro){
    console.warn("Não foi possível carregar notificações persistentes:",erro);
  }
}

async function marcarNotificacoesComoLidas(){
  if(!banco || !usuarioLogado) return;

  const ids=notificacoesSistema
    .filter(item=>!item.lida)
    .map(item=>item.id);

  if(ids.length){
    const resposta=await banco
      .from("notificacoes_sistema")
      .update({lida:true,lida_em:new Date().toISOString()})
      .in("id",ids);

    if(resposta.error){
      console.warn("Não foi possível marcar notificações como lidas:",resposta.error.message);
    }
  }

  notificacoesSistema=notificacoesSistema.map(item=>({
    ...item,
    lida:true,
    lida_em:item.lida_em || new Date().toISOString()
  }));

  carregarNotificacoes();
}

function abrirRelatoriosPelaNotificacao(){
  mostrarSecao("relatorios");
  marcarNotificacoesComoLidas();
}

function iniciarRealtimeNotificacoes(){
  // Realtime de notificações suspenso até a ativação de JWT de Auth.
  realtimeNotificacoesIniciado=true;
}


function carregarNotificacoes(){
  const lista=document.getElementById("listaNotificacoes");
  const contador=document.getElementById("contadorNotificacoes");
  if(!lista || !contador || !usuarioLogado) return;

  const naoLidas=notificacoesSistema.filter(item=>!item.lida);
  let totalPendentes=0;
  let resumo="";

  if(usuarioLogado.tipo==="banco"){
    const pendentes=todosBoletos.filter(item=>item.status!=="Finalizado" && !item.banco);
    totalPendentes=pendentes.length;
    resumo=totalPendentes>0
      ? `Existem <b>${totalPendentes}</b> boletos aguardando banco.`
      : "Nenhum boleto aguardando banco.";
  }

  if(usuarioLogado.tipo==="financeiro" || usuarioLogado.tipo==="admin"){
    const aguardando=todosBoletos.filter(item=>item.status!=="Finalizado" && item.banco);
    totalPendentes=aguardando.length;
    resumo=totalPendentes>0
      ? `Existem <b>${totalPendentes}</b> boletos aguardando finalização.`
      : "Nenhum boleto aguardando finalização.";
  }

  contador.textContent=naoLidas.length || totalPendentes;

  const recentes=naoLidas.slice(0,4).map(item=>`
    <div class="notificacao-item notificacao-nova" onclick="abrirRelatoriosPelaNotificacao()">
      <b>${escaparHtmlEmail(item.titulo || "Notificação")}</b>
      <span>${escaparHtmlEmail(item.mensagem || "")}</span>
      <small>${item.created_at ? new Date(item.created_at).toLocaleString("pt-BR") : "Agora"}</small>
    </div>
  `).join("");

  lista.innerHTML=`
    ${recentes}
    <div class="notificacao-item" onclick="abrirRelatoriosPelaNotificacao()">🔔 ${resumo}</div>
    ${naoLidas.length ? '<button type="button" class="btn-notificacao-lida" onclick="marcarNotificacoesComoLidas()">Marcar como lidas</button>' : ""}
  `;
}

function obterClientesParaSugestaoRelatorio(){
  return emailClientes
    .filter(item => item && item.nome)
    .sort((a,b) => String(a.nome).localeCompare(String(b.nome),"pt-BR"));
}

function mostrarSugestoesClienteRelatorio(){
  const input=document.getElementById("nome"),lista=document.getElementById("listaSugestoesClienteRelatorio");
  if(!input||!lista)return;
  const termo=normalizarNomeEmail(input.value),dig=String(input.value||"").replace(/\D/g,"");
  const encontrados=obterClientesParaSugestaoRelatorio().filter(item=>{
    const nome=normalizarNomeEmail(item.nome||item.razao_social||"");
    const doc=String(item.cpf_cnpj||item.cnpj||item.cpf||"").replace(/\D/g,"");
    return !termo||nome.includes(termo)||(dig&&doc.includes(dig));
  }).slice(0,15);
  if(!encontrados.length){lista.classList.remove("ativa");lista.innerHTML="";return;}
  lista.innerHTML=encontrados.map(item=>{
    const vendedora=emailVendedoras.find(v=>v.id===item.vendedora_id);
    const doc=item.cpf_cnpj||item.cnpj||item.cpf||"Documento não informado";
    const local=[item.cidade,item.uf].filter(Boolean).join("/");
    return `<div class="sugestao-item" onmousedown="selecionarSugestaoClienteRelatorio('${String(item.id).replace(/'/g,"\\'")}')"><b>${escaparHtmlEmail(item.nome||item.razao_social||"")}</b><small>${escaparHtmlEmail([doc,local,vendedora?.nome].filter(Boolean).join(" • "))}</small></div>`;
  }).join("");
  lista.classList.add("ativa");
}
function limparClienteSelecionadoRelatorio(){
  const hid=document.getElementById("relatorioClienteId"),box=document.getElementById("relatorioClienteSelecionado");
  if(hid)hid.value="";if(box){box.classList.remove("ok");box.textContent="Digite nome, CNPJ ou CPF para localizar o cadastro.";}
  esconderAvisoCadastroClienteRelatorio();
}
async function selecionarSugestaoClienteRelatorio(id,autoVerificar=true){
  const input=document.getElementById("nome"),lista=document.getElementById("listaSugestoesClienteRelatorio"),hid=document.getElementById("relatorioClienteId"),box=document.getElementById("relatorioClienteSelecionado");
  const c=(emailClientes||[]).find(x=>String(x.id)===String(id));if(!input||!c)return;
  input.value=c.nome||c.razao_social||"";if(hid)hid.value=c.id||"";
  if(box){box.classList.add("ok");box.innerHTML=`✓ <b>${escaparHtmlEmail(input.value)}</b> • ${escaparHtmlEmail(c.cpf_cnpj||c.cnpj||c.cpf||"sem CPF/CNPJ")}${c.cidade?` • ${escaparHtmlEmail(c.cidade)}${c.uf?"/"+escaparHtmlEmail(c.uf):""}`:""}`;}
  if(lista){lista.classList.remove("ativa");lista.innerHTML="";}
  if(!autoVerificar){renderizarAvisoCadastroClienteRelatorio(c,false);return;}
  const aviso=document.getElementById("relatorioClienteCadastroAviso");
  if(aviso){aviso.style.display="block";aviso.className="relatorio-cadastro-aviso amarelo";aviso.innerHTML="<div><b>🔎 Conferindo cadastro e CEP...</b><span>Vamos verificar se a UF e a cidade estão compatíveis com o CEP.</span></div>";}
  const v=await validarCadastroClienteParaBancosComCep(c);
  if(v.ok){
    renderizarAvisoCadastroClienteRelatorio(c,false);
    mostrarBalaoSistema?.("Cadastro conferido","Nome, endereço, CPF/CNPJ, CEP, UF e cidade estão prontos para a emissão bancária.");
  }else{
    renderizarAvisoCadastroClienteRelatorioComProblemas(c,v.problemas,true);
  }
}
function normalizarCadastroBancarioRelatorioValor(v){return String(v??"").trim();}
function somenteDigitosRelatorioCadastro(v){return String(v??"").replace(/\D/g,"");}
function validarCadastroClienteParaBancos(cliente){
  const c=cliente||{};
  const nome=normalizarCadastroBancarioRelatorioValor(c.nome||c.razao_social);
  const documento=somenteDigitosRelatorioCadastro(c.cpf_cnpj||c.cnpj||c.cpf);
  const endereco=normalizarCadastroBancarioRelatorioValor(c.endereco||c.logradouro);
  const numero=normalizarCadastroBancarioRelatorioValor(c.numero);
  const bairro=normalizarCadastroBancarioRelatorioValor(c.bairro);
  const cidade=normalizarCadastroBancarioRelatorioValor(c.cidade||c.municipio);
  const uf=normalizarCadastroBancarioRelatorioValor(c.uf).toUpperCase();
  const cep=somenteDigitosRelatorioCadastro(c.cep);
  const problemas=[];
  if(!nome) problemas.push("Nome / razão social não informado");
  if(![11,14].includes(documento.length)) problemas.push("CPF/CNPJ ausente ou com quantidade de dígitos inválida");
  if(!endereco) problemas.push("Endereço / logradouro não informado");
  // V276: nome e endereço são mantidos completos no cadastro. Não bloquear por quantidade de caracteres/linhas.
  if(!numero) problemas.push("Número do endereço não informado");
  if(!bairro) problemas.push("Bairro não informado");
  if(!cidade) problemas.push("Cidade / município não informado");
  if(!uf) problemas.push("UF não informada — será conferida/preenchida pelo CEP");
  else if(!/^[A-Z]{2}$/.test(uf)) problemas.push("UF deve ter exatamente 2 letras");
  if(cep.length!==8) problemas.push("CEP deve ter exatamente 8 dígitos");
  return {ok:problemas.length===0,problemas,dados:{nome,documento,endereco,numero,bairro,cidade,uf,cep}};
}
function normalizarTextoCepRelatorio(v){
  return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
}
async function consultarCepRelatorio(cep){
  const d=somenteDigitosRelatorioCadastro(cep);
  if(d.length!==8)return {ok:false,erro:"CEP deve ter exatamente 8 dígitos."};
  try{
    const r=await fetch(`https://viacep.com.br/ws/${d}/json/`,{headers:{Accept:"application/json"}});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const j=await r.json();
    if(j?.erro)return {ok:false,erro:"CEP não encontrado na base de CEP."};
    return {ok:true,cep:j.cep||d,logradouro:j.logradouro||"",bairro:j.bairro||"",cidade:j.localidade||"",uf:String(j.uf||"").toUpperCase(),ibge:j.ibge||""};
  }catch(e){
    return {ok:false,indisponivel:true,erro:"Não foi possível consultar o CEP agora."};
  }
}
async function validarCadastroClienteParaBancosComCep(cliente){
  const base=validarCadastroClienteParaBancos(cliente);
  const problemas=[...base.problemas],avisos=[];
  const cep=somenteDigitosRelatorioCadastro(cliente?.cep);
  let cepDados=null;
  // A consulta externa é informativa: CEP geral ou indisponibilidade da base não bloqueiam o relatório.
  if(cep.length===8){
    cepDados=await consultarCepRelatorio(cep);
    if(cepDados.ok){
      const cidade=normalizarTextoCepRelatorio(cliente?.cidade||cliente?.municipio);
      const cidadeCep=normalizarTextoCepRelatorio(cepDados.cidade);
      const uf=String(cliente?.uf||'').trim().toUpperCase();
      if(uf&&uf!==cepDados.uf)avisos.push(`UF diferente da consulta de CEP: cadastro ${uf}, consulta ${cepDados.uf}.`);
      if(cidade&&cidadeCep!==cidade)avisos.push(`Cidade diferente da consulta de CEP: cadastro “${cliente?.cidade||cliente?.municipio}”, consulta “${cepDados.cidade}”.`);
    }else avisos.push(`${cepDados.erro||'CEP não localizado.'} Confira o endereço; o CEP informado será mantido.`);
  }
  return {ok:problemas.length===0,problemas,avisos,dados:base.dados,cepConsulta:cepDados};
}
function formatarCepCadastroRelatorio(v){const d=somenteDigitosRelatorioCadastro(v).slice(0,8);return d.length>5?`${d.slice(0,5)}-${d.slice(5)}`:d;}
function renderizarAvisoCadastroClienteRelatorioComProblemas(cliente,problemas,abrirEditor=false){
  const box=document.getElementById("relatorioClienteCadastroAviso");if(!box)return false;
  const lista=Array.from(new Set((problemas||[]).filter(Boolean)));
  box.style.display="block";box.className=`relatorio-cadastro-aviso ${lista.length?"erro":"ok"}`;
  if(!lista.length){box.innerHTML=`<div><b>✅ Cadastro compatível para emissão bancária.</b><span>Os dados atuais atendem aos campos necessários para BB e Bradesco.</span></div>`;return true;}
  box.innerHTML=`<div><b>⚠️ Cadastro precisa de ajuste antes do envio.</b><span>Encontramos ${lista.length} item(ns) que precisam ser conferidos:</span><ul>${lista.map(x=>`<li>${escaparHtmlEmail(x)}</li>`).join("")}</ul></div><button type="button" class="btn roxo" onclick="abrirEdicaoCadastroClienteRelatorio()">✏️ Corrigir cadastro</button>`;
  if(abrirEditor)setTimeout(()=>abrirEdicaoCadastroClienteRelatorio(),60);
  return false;
}
function renderizarAvisoCadastroClienteRelatorio(cliente,abrirEditor=false){
  const v=validarCadastroClienteParaBancos(cliente);
  return renderizarAvisoCadastroClienteRelatorioComProblemas(cliente,v.problemas,abrirEditor);
}
function esconderAvisoCadastroClienteRelatorio(){const box=document.getElementById("relatorioClienteCadastroAviso");if(box){box.style.display="none";box.innerHTML="";box.className="relatorio-cadastro-aviso";}}
function atualizarClienteSelecionadoRelatorioAposEdicao(cliente){
  const input=document.getElementById("nome"),hid=document.getElementById("relatorioClienteId"),box=document.getElementById("relatorioClienteSelecionado");if(!cliente)return;
  if(input)input.value=cliente.nome||cliente.razao_social||"";if(hid)hid.value=cliente.id||"";
  if(box){box.classList.add("ok");box.innerHTML=`✓ <b>${escaparHtmlEmail(cliente.nome||cliente.razao_social||"")}</b> • ${escaparHtmlEmail(cliente.cpf_cnpj||cliente.cnpj||cliente.cpf||"sem CPF/CNPJ")}${cliente.cidade?` • ${escaparHtmlEmail(cliente.cidade)}${cliente.uf?"/"+escaparHtmlEmail(cliente.uf):""}`:""}`;}
}
async function abrirEdicaoCadastroClienteRelatorio(){
  if(!garantirFinanceiroEmail())return;
  const id=document.getElementById("relatorioClienteId")?.value||"",c=(emailClientes||[]).find(x=>String(x.id)===String(id));if(!c){alert("Selecione primeiro um cliente do cadastro.");return;}
  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.value=v??""};
  set("relatorioCadastroEditarId",c.id);set("relatorioCadastroEditarNome",c.nome||c.razao_social||"");set("relatorioCadastroEditarDocumento",c.cpf_cnpj||c.cnpj||c.cpf||"");set("relatorioCadastroEditarEndereco",c.endereco||c.logradouro||"");set("relatorioCadastroEditarNumero",c.numero||"");set("relatorioCadastroEditarComplemento",c.complemento||"");set("relatorioCadastroEditarBairro",c.bairro||"");set("relatorioCadastroEditarCep",formatarCepCadastroRelatorio(c.cep||""));set("relatorioCadastroEditarCidade",c.cidade||c.municipio||"");set("relatorioCadastroEditarUf",String(c.uf||"").toUpperCase());
  const out=document.getElementById("relatorioCadastroEditarAviso");if(out){out.className="relatorio-cadastro-editor-aviso";out.textContent="";}
  const modal=document.getElementById("modalEditarCadastroClienteRelatorio");if(modal)modal.style.display="flex";
  await atualizarCamposCepNoEditorCadastroRelatorio();
}
async function atualizarCamposCepNoEditorCadastroRelatorio(){
  const cep=document.getElementById("relatorioCadastroEditarCep")?.value||"";
  if(somenteDigitosRelatorioCadastro(cep).length!==8)return null;
  const out=document.getElementById("relatorioCadastroEditarAviso");
  if(out){out.className="relatorio-cadastro-editor-aviso amarelo";out.innerHTML="🔎 Consultando CEP...";}
  const j=await consultarCepRelatorio(cep);
  if(!j.ok){if(out){out.className="relatorio-cadastro-editor-aviso erro";out.textContent=j.erro||"Não foi possível consultar o CEP.";}return j;}
  const cidadeEl=document.getElementById("relatorioCadastroEditarCidade"),ufEl=document.getElementById("relatorioCadastroEditarUf");
  const cidadeAtual=String(cidadeEl?.value||"").trim(),ufAtual=String(ufEl?.value||"").trim().toUpperCase();
  const cidadeComp=normalizarTextoCepRelatorio(cidadeAtual)===normalizarTextoCepRelatorio(j.cidade);
  const ufComp=ufAtual===j.uf;
  if(cidadeEl&&!cidadeAtual)cidadeEl.value=j.cidade;
  if(ufEl&&!ufAtual)ufEl.value=j.uf;
  const problemas=[];
  if(cidadeAtual&&!cidadeComp)problemas.push(`Cidade do cadastro: “${cidadeAtual}”. CEP informa: “${j.cidade}”.`);
  if(ufAtual&&!ufComp)problemas.push(`UF do cadastro: “${ufAtual}”. CEP informa: “${j.uf}”.`);
  if(out){
    out.className=`relatorio-cadastro-editor-aviso ${problemas.length?"erro":"ok"}`;
    out.innerHTML=problemas.length?`<b>⚠️ Confira o endereço:</b><ul>${problemas.map(x=>`<li>${escaparHtmlEmail(x)}</li>`).join("")}</ul><span>O CEP retornou <b>${escaparHtmlEmail(j.cidade)}/${escaparHtmlEmail(j.uf)}</b>.</span>`:`✅ CEP conferido: <b>${escaparHtmlEmail(j.cidade)}/${escaparHtmlEmail(j.uf)}</b>${!cidadeAtual||!ufAtual?" — os campos vazios foram preenchidos automaticamente.":" — cidade e UF estão compatíveis."}`;
  }
  return j;
}
function fecharEdicaoCadastroClienteRelatorio(){const modal=document.getElementById("modalEditarCadastroClienteRelatorio");if(modal)modal.style.display="none";}
async function salvarEdicaoCadastroClienteRelatorio(){
  if(!garantirFinanceiroEmail())return;
  const id=document.getElementById("relatorioCadastroEditarId")?.value||"",c=(emailClientes||[]).find(x=>String(x.id)===String(id));if(!c){alert("Cliente não encontrado no cadastro.");return;}
  const dados={nome:document.getElementById("relatorioCadastroEditarNome").value.trim(),cpf_cnpj:document.getElementById("relatorioCadastroEditarDocumento").value.trim(),endereco:document.getElementById("relatorioCadastroEditarEndereco").value.trim(),numero:document.getElementById("relatorioCadastroEditarNumero").value.trim(),complemento:document.getElementById("relatorioCadastroEditarComplemento").value.trim(),bairro:document.getElementById("relatorioCadastroEditarBairro").value.trim(),cep:document.getElementById("relatorioCadastroEditarCep").value.trim(),cidade:document.getElementById("relatorioCadastroEditarCidade").value.trim(),uf:document.getElementById("relatorioCadastroEditarUf").value.trim().toUpperCase(),atualizado_em:new Date().toISOString()};
  const out=document.getElementById("relatorioCadastroEditarAviso");
  const cepConsulta=await consultarCepRelatorio(dados.cep);
  if(cepConsulta.ok){
    if(!dados.uf)dados.uf=cepConsulta.uf;
    if(!dados.cidade)dados.cidade=cepConsulta.cidade;
    document.getElementById("relatorioCadastroEditarUf").value=dados.uf;
    document.getElementById("relatorioCadastroEditarCidade").value=dados.cidade;
  }
  const validacao=await validarCadastroClienteParaBancosComCep({...c,...dados});
  if(!validacao.ok){if(out){out.className="relatorio-cadastro-editor-aviso erro";out.innerHTML=`<b>⚠️ Ainda falta corrigir:</b><ul>${validacao.problemas.map(x=>`<li>${escaparHtmlEmail(x)}</li>`).join("")}</ul>`;}return;}
  if(out&&validacao.avisos?.length){out.className="relatorio-cadastro-editor-aviso";out.innerHTML=`<b>⚠️ Aviso de CEP (não impede salvar):</b><ul>${validacao.avisos.map(x=>`<li>${escaparHtmlEmail(x)}</li>`).join("")}</ul>`;}
  const btn=document.getElementById("btnSalvarCadastroClienteRelatorio");if(btn){btn.disabled=true;btn.textContent="Salvando...";}
  try{
    const resposta=await banco.from("email_clientes").update(dados).eq("id",id);if(resposta.error)throw resposta.error;
    await carregarClientesEmail();const atualizado=(emailClientes||[]).find(x=>String(x.id)===String(id));if(!atualizado)throw new Error("O cadastro foi salvo, mas não foi possível recarregá-lo.");
    atualizarClienteSelecionadoRelatorioAposEdicao(atualizado);const ok=renderizarAvisoCadastroClienteRelatorio(atualizado,false);if(!ok)throw new Error("O cadastro foi salvo, mas ainda possui pendências bancárias.");
    fecharEdicaoCadastroClienteRelatorio();mostrarBalaoSistema("Cadastro atualizado","O cliente agora está compatível com a emissão bancária. Você pode continuar o relatório.");
  }catch(e){if(out){out.className="relatorio-cadastro-editor-aviso erro";out.textContent="❌ Não foi possível salvar o cadastro: "+(e?.message||e);}}
  finally{if(btn){btn.disabled=false;btn.textContent="💾 Salvar e continuar";}}
}
let relatorioClienteBuscaTimer=null;
function verificarCadastroClienteAoDigitarRelatorio(){
  clearTimeout(relatorioClienteBuscaTimer);const input=document.getElementById("nome");if(!input)return;
  relatorioClienteBuscaTimer=setTimeout(()=>{
    const valor=String(input.value||"").trim();if(valor.length<3)return;const normalizado=normalizarNomeEmail(valor),dig=somenteDigitosRelatorioCadastro(valor);
    const encontrados=(emailClientes||[]).filter(c=>{const n=normalizarNomeEmail(c.nome||c.razao_social||""),d=somenteDigitosRelatorioCadastro(c.cpf_cnpj||c.cnpj||c.cpf||"");return (normalizado&&n===normalizado)||(dig&&dig.length>=8&&d===dig);});
    if(encontrados.length!==1)return;selecionarSugestaoClienteRelatorio(encontrados[0].id,true);
  },260);
}
function alternarCondicaoPersonalizadaRelatorio(){
  const sel=document.getElementById("relatorioCondicaoPagamento"),box=document.getElementById("relatorioCondicaoPersonalizadaBox");
  if(box)box.style.display=sel?.value==="personalizado"?"block":"none";
}
function condicaoNovoRelatorio(){
  const v=document.getElementById("relatorioCondicaoPagamento")?.value||"";
  return v==="personalizado"?(document.getElementById("relatorioCondicaoPersonalizada")?.value.trim()||""):v;
}
function parcelasNovoRelatorio(){
  const cond=condicaoNovoRelatorio(),base=document.getElementById("relatorioDataBase")?.value||"",total=valorParaNumero(document.getElementById("valor")?.value||0);
  const prazos=cond.split("/").map(x=>Number(String(x).replace(/\D/g,""))).filter(x=>Number.isFinite(x)&&x>=0);
  if(!cond||!base||!(total>0)||!prazos.length)return [];
  const valores=dividirValorParcelasBoleto(total,prazos.length);
  return prazos.map((prazo,i)=>({numero:i+1,total:prazos.length,prazo_dias:prazo,vencimento:dataSomadaBoleto(base,prazo),valor:valores[i]}));
}
function atualizarParcelasNovoRelatorio(){
  const box=document.getElementById("relatorioParcelasPreview");if(!box)return;
  const ps=parcelasNovoRelatorio();
  if(!ps.length){box.textContent="Parcelas: definir depois.";return;}
  box.innerHTML=`<b>${escaparHtmlEmail(condicaoNovoRelatorio())} • ${ps.length} parcela(s)</b><br>`+ps.map(p=>`<span class="relatorio-parcela-chip">${p.numero}/${p.total} • ${new Date(p.vencimento+"T12:00:00").toLocaleDateString("pt-BR")} • ${formatarMoeda(p.valor)}</span>`).join("");
}
function abrirEmissaoMassaRelatorios(){
  if(usuarioEhBancoV562()){mostrarSecao("integracaoBancaria");mostrarAbaIntegracaoBancaria("historico");return;}
  mostrarSecao("integracaoBancaria");
  setTimeout(()=>{document.querySelector(".cobranca-massa-card")?.scrollIntoView({behavior:"smooth",block:"start"});carregarFilaCobrancaMassa?.();},120);
}

document.addEventListener("DOMContentLoaded",()=>{
  const dt=document.getElementById("relatorioDataBase");
  if(dt&&!dt.value){const h=new Date();dt.value=`${h.getFullYear()}-${String(h.getMonth()+1).padStart(2,"0")}-${String(h.getDate()).padStart(2,"0")}`;}
  atualizarParcelasNovoRelatorio?.();
});

document.addEventListener("click", evento => {
  const box = document.querySelector(".sugestoes-relatorio");
  const lista = document.getElementById("listaSugestoesClienteRelatorio");

  if(box && lista && !box.contains(evento.target)){
    lista.classList.remove("ativa");
  }
});

let salvandoRelatorioAgora=false;
async function salvarRelatorio(){
  if(salvandoRelatorioAgora)return;
  const botao=document.getElementById("btnSalvarRelatorio");
  const nome=document.getElementById("nome").value.trim(),valorTexto=document.getElementById("valor").value.trim(),valor=valorParaNumero(valorTexto);
  const clienteId=document.getElementById("relatorioClienteId")?.value||null;
  const cliente=(emailClientes||[]).find(x=>String(x.id)===String(clienteId))||null;
  const condicao=condicaoNovoRelatorio(),dataBase=document.getElementById("relatorioDataBase")?.value||null,numeroNf=String(document.getElementById("relatorioNumeroNf")?.value||"").trim();
  const parcelas=parcelasNovoRelatorio();
  if(!nome||!valorTexto){alert("Preencha cliente e valor");return;}
  const riscoV562=SegurancaEmissaoV562.motivo(valor,[numeroNf],parcelas);if(riscoV562)return alert(riscoV562);
  if(!numeroNf){alert("Informe o Nº da NF/Título. Todos os relatórios precisam de uma numeração para impedir cadastros duplicados.");return;}
  if(clienteId&&!cliente)return alert("O cliente selecionado não foi localizado no cadastro. Pesquise novamente.");
  if(cliente){
    const cadastro=await validarCadastroClienteParaBancosComCep(cliente);
    if(cadastro.avisos?.length)mostrarBalaoSistema("Aviso sobre CEP",cadastro.avisos.join(" "));
    if(!cadastro.ok){
      renderizarAvisoCadastroClienteRelatorioComProblemas(cliente,cadastro.problemas,true);
      alert('O relatório não pode continuar enquanto o cadastro do cliente tiver pendências bancárias. Corrija os itens indicados no cadastro.');
      return;
    }
  }
  if(condicao&&(!dataBase||!parcelas.length))return alert("Informe a data base para gerar as parcelas.");
  salvandoRelatorioAgora=true;if(botao){botao.disabled=true;botao.dataset.textoOriginal=botao.textContent;botao.textContent="Salvando...";}
  try{
    const existente=await banco.from("boletos").select("id,nome,numero_nf,status").eq("numero_nf",numeroNf).limit(1);
    if(existente.error)throw existente.error;
    if(existente.data?.length){const x=existente.data[0];alert(`RELATÓRIO NÃO SALVO — Nº NF/TÍTULO DUPLICADO.\n\nJá existe um relatório usando o Nº ${numeroNf}.\nCliente: ${x.nome||"—"}\nStatus: ${x.status||"—"}\n\nAbra o relatório existente para editar; o sistema não criará outro com a mesma numeração.`);return;}
    const payload={nome,valor,status:"Em andamento",banco:"",observacao:"",data_finalizacao:null,criado_por:usuarioLogado.login,cliente_id:clienteId,cliente_documento:cliente?.cpf_cnpj||cliente?.cnpj||cliente?.cpf||null,condicao_pagamento:condicao||null,data_base:dataBase,numero_nf:numeroNf,parcelas_json:parcelas.length?parcelas:null};
    const resposta=await banco.from("boletos").insert([payload]);
    if(resposta.error){
      if(String(resposta.error.code)==="23505"||/duplicate|unique|boletos_numero_nf_unique/i.test(String(resposta.error.message||"")))alert(`RELATÓRIO NÃO SALVO — Nº NF/TÍTULO DUPLICADO.\n\nO Nº ${numeroNf} já está cadastrado no sistema.`);
      else alert("Não foi possível salvar o relatório: "+resposta.error.message+"\n\nExecute também o SQL V176_TRAVA_DUPLICIDADE_RELATORIOS_NF.sql no Supabase.");
      return;
    }
    mostrarBalaoSistema("Relatório lançado",parcelas.length?`${parcelas.length} parcela(s) já definidas. O Banco poderá selecionar o banco e a emissão ficará pronta.`:"O usuário Banco receberá a notificação.");
    ["nome","valor","relatorioNumeroNf","relatorioClienteId","relatorioCondicaoPersonalizada"].forEach(id=>{const e=document.getElementById(id);if(e)e.value="";});
    const sel=document.getElementById("relatorioCondicaoPagamento");if(sel)sel.value="";const box=document.getElementById("relatorioCondicaoPersonalizadaBox");if(box)box.style.display="none";
    const dt=document.getElementById("relatorioDataBase");if(dt){const h=new Date();dt.value=`${h.getFullYear()}-${String(h.getMonth()+1).padStart(2,"0")}-${String(h.getDate()).padStart(2,"0")}`;}
    limparClienteSelecionadoRelatorio();atualizarParcelasNovoRelatorio();carregarRelatorios();
  }catch(e){alert("Não foi possível validar/salvar o relatório: "+(e?.message||e));}
  finally{salvandoRelatorioAgora=false;if(botao){botao.disabled=false;botao.textContent=botao.dataset.textoOriginal||"Salvar Relatório";}}
}


const bancosRelatoriosAlterados = new Set();

function marcarBancoRelatorioAlterado(id){
  marcarEdicaoRelatorio();
  bancosRelatoriosAlterados.add(String(id));

  const linha=document.getElementById("linha_relatorio_"+id);
  if(linha) linha.classList.add("relatorio-alterado");

  const check=document.getElementById("check_banco_"+id);
  if(check) check.checked=true;

  atualizarSelecaoBancosRelatorio(id,true);
}

function atualizarSelecaoBancosRelatorio(id,selecionado){
  const linha=document.getElementById("linha_relatorio_"+id);
  if(linha) linha.classList.toggle("relatorio-selecionado",!!selecionado);
  atualizarContadorBancosLote();
}

function checksBancosRelatorio(){
  return Array.from(document.querySelectorAll(".check-banco-lote"));
}

function atualizarContadorBancosLote(){
  const checks=checksBancosRelatorio();
  const selecionados=checks.filter(item=>item.checked).length;
  const contador=document.getElementById("quantidadeBancosSelecionados");
  const alterados=document.getElementById("quantidadeBancosAlterados");
  const marcarTodos=document.getElementById("marcarTodosBancos");
  const botao=document.getElementById("btnSalvarBancosLote");

  if(contador) contador.textContent=selecionados;
  if(alterados){
    alterados.textContent=bancosRelatoriosAlterados.size
      ? ` • ${bancosRelatoriosAlterados.size} alteração(ões) pendente(s)`
      : "";
  }
  if(marcarTodos){
    marcarTodos.checked=checks.length>0 && selecionados===checks.length;
    marcarTodos.indeterminate=selecionados>0 && selecionados<checks.length;
  }
  if(botao) botao.disabled=relatorioSalvandoV543||selecionados===0;
}

function alternarTodosBancosRelatorio(marcar){
  if(relatorioSalvandoV543)return;
  checksBancosRelatorio().forEach(check=>{
    check.checked=marcar;
    atualizarSelecaoBancosRelatorio(check.dataset.id,marcar);
  });
  atualizarContadorBancosLote();
}

function selecionarTodosBancosRelatorio(){
  alternarTodosBancosRelatorio(true);
}

function selecionarBancosAlterados(){
  if(relatorioSalvandoV543)return;
  checksBancosRelatorio().forEach(check=>{
    const marcar=bancosRelatoriosAlterados.has(String(check.dataset.id));
    check.checked=marcar;
    atualizarSelecaoBancosRelatorio(check.dataset.id,marcar);
  });
  atualizarContadorBancosLote();
}

function limparSelecaoBancosRelatorio(){
  alternarTodosBancosRelatorio(false);
}

async function salvarBancosSelecionados(){
  if(relatorioSalvandoV543)return;
  const selecionados=checksBancosRelatorio().filter(check=>check.checked);
  if(!selecionados.length){
    alert("Marque pelo menos um relatório.");
    return;
  }

  const registros=[];
  const semBanco=[];

  selecionados.forEach(check=>{
    const id=check.dataset.id;
    const rel=(todosBoletos||[]).find(x=>String(x.id)===String(id));
    if(relatorioPossuiBoletoEmitidoV376(rel))return;
    const bancoInput=document.getElementById("banco_"+id);
    const obsInput=document.getElementById("obs_"+id);
    const bancoSelecionado=bancoInput ? bancoInput.value : "";

    if(!bancoSelecionado){
      semBanco.push(id);
      return;
    }

    registros.push({
      id,
      banco:bancoSelecionado,
      observacao:obsInput ? obsInput.value : ""
    });
  });

  if(semBanco.length){
    alert(`${semBanco.length} relatório(s) selecionado(s) ainda estão sem banco. Selecione o banco antes de salvar.`);
    return;
  }

  const botao=document.getElementById("btnSalvarBancosLote");
  const textoOriginal=botao ? botao.textContent : "";
  if(botao){
    botao.disabled=true;
    botao.textContent=`Salvando ${registros.length}...`;
  }

  let salvos=0;
  const erros=[];
  relatorioSalvandoV543=true;
  // Invalida respostas de sincronização iniciadas antes do salvamento.
  ++relatorioCargaV543;
  const tabela=document.getElementById('tabela');if(tabela)tabela.inert=true;

  try{
    const resultados=await Promise.all(registros.map(async registro=>{
      const resposta=await banco
        .from("boletos")
        .update({banco:registro.banco,observacao:registro.observacao})
        .eq("id",registro.id);

      return {registro,erro:resposta.error};
    }));

    resultados.forEach(resultado=>{
      if(resultado.erro){
        erros.push({id:resultado.registro.id,mensagem:resultado.erro.message});
      }else{
        salvos++;
        const id=String(resultado.registro.id);
        bancosRelatoriosAlterados.delete(id);
        const check=document.getElementById('check_banco_'+id);if(check)check.checked=false;
        const linha=document.getElementById('linha_relatorio_'+id);linha?.classList.remove('relatorio-alterado','relatorio-selecionado');
      }
    });

    if(!bancosRelatoriosAlterados.size&&!capturarSelecaoRelatoriosV543().edicoes.size)limparEdicaoRelatorio();

    if(erros.length){
      mostrarBalaoSistema(
        "Salvamento concluído parcialmente",
        `${salvos} relatório(s) salvo(s) e ${erros.length} com erro.`
      );
      console.error("Erros ao salvar bancos em lote:",erros);
    }else{
      mostrarBalaoSistema(
        "Bancos salvos",
        `${salvos} relatório(s) foram atualizados com sucesso.`
      );
    }

    await carregarRelatorios();
  }catch(erro){
    console.error("Erro ao salvar bancos em lote:",erro);
    alert("Não foi possível salvar os bancos selecionados.");
  }finally{
    relatorioSalvandoV543=false;if(tabela)tabela.inert=false;
    if(botao){
      botao.disabled=false;
      botao.textContent=textoOriginal;
    }
    atualizarContadorBancosLote();
  }
}

async function salvarBanco(id){
  const rel=(todosBoletos||[]).find(x=>String(x.id)===String(id));
  if(relatorioPossuiBoletoEmitidoV376(rel)){alert("Boleto emitido: o banco não pode mais ser alterado.");return;}
  const campoBanco=document.getElementById("banco_" + id);
  if(!campoBanco)return;
  const bancoSelecionado = campoBanco.value;
  const observacao = document.getElementById("obs_" + id) ? document.getElementById("obs_" + id).value : "";

  if(!bancoSelecionado){ alert("Selecione um banco"); return; }

  await banco.from("boletos").update({banco:bancoSelecionado,observacao:observacao}).eq("id",id);
  limparEdicaoRelatorio();
  mostrarBalaoSistema("Banco salvo", "O financeiro já pode ver essa autorização.");
  carregarRelatorios();
}

async function finalizar(id){
  const item=todosBoletos.find(registro=>String(registro.id)===String(id));

  const resposta=await banco
    .from("boletos")
    .update({
      status:"Finalizado",
      data_finalizacao:new Date().toISOString(),
      editado_por:usuarioLogado?.login || null,
      data_edicao:new Date().toISOString()
    })
    .eq("id",id);

  if(resposta.error){
    alert("Não foi possível finalizar o boleto: "+resposta.error.message);
    return;
  }

  mostrarBalaoSistema(
    "Boleto finalizado",
    `${item?.nome || "Cliente"} foi finalizado e o usuário Banco será avisado.`
  );

  carregarRelatorios();
}

async function excluir(id){
  if(!confirm("Excluir relatório?")) return;
  await banco.from("boletos").delete().eq("id",id);
  carregarRelatorios();
}

async function editarRelatorio(id){
  const nomeInput = document.getElementById("edit_nome_" + id);
  const valorInput = document.getElementById("edit_valor_" + id);
  if(!nomeInput || !valorInput){ alert("Campos não encontrados"); return; }

  let dados = {nome:nomeInput.value,valor:valorParaNumero(valorInput.value)};

  if(usuarioLogado.tipo === "admin"){
    const bancoInput = document.getElementById("banco_" + id);
    const obsInput = document.getElementById("obs_" + id);
    if(bancoInput)dados.banco = bancoInput.value;
    if(obsInput)dados.observacao = obsInput.value;
  }

  const resultadoEdicao=await banco.from("boletos").update(dados).eq("id",id);
  if(resultadoEdicao.error){alert("Não foi possível salvar o relatório: "+resultadoEdicao.error.message);return}
  nomeInput.defaultValue=nomeInput.value;valorInput.defaultValue=valorInput.value;
  bancosRelatoriosAlterados.delete(String(id));
  const checkEdicao=document.getElementById("check_banco_"+id);if(checkEdicao)checkEdicao.checked=false;
  if(!bancosRelatoriosAlterados.size&&!capturarSelecaoRelatoriosV543().edicoes.size)limparEdicaoRelatorio();
  alert("Relatório atualizado!");
  carregarRelatorios();
}

// V375: edição segura de parcelas ainda não registradas. Boletos emitidos exigem alteração no banco.
async function editarVencimentosRelatorioV375(id){
  if(!['financeiro','admin'].includes(String(usuarioLogado?.tipo||'')))return alert('Sem permissão para editar vencimentos.');
  const rel=(todosBoletos||[]).find(x=>String(x.id)===String(id));
  if(!rel)return alert('Relatório não encontrado.');
  const emitidas=cobrancasDoRelatorioV261(rel,parcelasRelatoriosFinanceiro).filter(x=>['aberto','pago','vencido','cancelado'].includes(String(x.status||'').toLowerCase())||x.nosso_numero);
  if(emitidas.length)return alert('Este relatório possui boleto(s) registrado(s). O vencimento não pode ser alterado apenas no portal: é necessária confirmação da alteração no banco. Nenhuma data foi modificada.');
  const parcelas=Array.isArray(rel.parcelas_json)?rel.parcelas_json.map(x=>({...x})):[];
  if(!parcelas.length)return alert('Este relatório ainda não possui parcelas definidas. Defina as parcelas antes de editar seus vencimentos.');
  const novas=[];
  for(let i=0;i<parcelas.length;i++){
    const anterior=String(parcelas[i].vencimento||'').slice(0,10);
    const entrada=prompt(`Vencimento da parcela ${i+1}/${parcelas.length} (AAAA-MM-DD):`,anterior);
    if(entrada===null)return;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(entrada)||Number.isNaN(new Date(entrada+'T12:00:00').getTime())||new Date(entrada+'T12:00:00').toISOString().slice(0,10)!==entrada)return alert('Data inválida. Nenhuma alteração foi salva.');
    novas.push(entrada);
  }
  if(!confirm('Salvar as novas datas de vencimento das '+parcelas.length+' parcela(s) ainda não emitidas?'))return;
  parcelas.forEach((x,i)=>{x.vencimento=novas[i]});
  const {error}=await banco.from('boletos').update({parcelas_json:parcelas}).eq('id',id);
  if(error)return alert('Não foi possível salvar: '+error.message);
  alert('Vencimentos atualizados no relatório. Nenhum boleto bancário foi alterado.');
  carregarRelatorios();
}

async function editarHistorico(id){
  const item = todosBoletos.find(b => b.id == id);
  if(!item){ alert("Registro não encontrado"); return; }

  const novoNome = prompt("Nome do cliente:", item.nome || "");
  if(novoNome === null) return;
  const novoValor = prompt("Valor:", valorParaInput(item.valor || 0));
  if(novoValor === null) return;
  const novaObservacao = prompt("Observação:", item.observacao || "");
  if(novaObservacao === null) return;

  await banco.from("boletos").update({nome:novoNome,valor:valorParaNumero(novoValor),observacao:novaObservacao,editado_por:usuarioLogado.login,data_edicao:new Date()}).eq("id",id);
  alert("Histórico atualizado!");
  carregarRelatorios();
}

async function criarBanco(){
  const nome = document.getElementById("novoBanco").value.trim();
  const cor = document.getElementById("corBanco").value;
  if(!nome){ alert("Digite o nome do banco"); return; }

  await banco.from("bancos").insert([{nome:nome,cor:cor}]);
  document.getElementById("novoBanco").value = "";
  carregarRelatorios();
}

async function excluirBanco(id){
  if(!confirm("Excluir este banco?")) return;
  await banco.from("bancos").delete().eq("id",id);
  carregarRelatorios();
}

async function carregarVendedorasAdmin(){
  const sel=document.getElementById("novoUsuarioVendedora"); if(!sel||!banco)return;
  const r=await banco.from("email_vendedoras").select("id,nome,email").order("nome");
  const itens=r.error?[]:(r.data||[]);
  sel.innerHTML='<option value="">Vendedora vinculada (somente perfil vendedora)</option>'+itens.map(v=>`<option value="${v.id}" data-email="${escaparHtmlEmail(v.email||"")}">${escaparHtmlEmail(v.nome||"")}</option>`).join("");
  sel.onchange=()=>{const o=sel.selectedOptions[0];const e=document.getElementById("novoUsuarioEmail");if(o?.dataset?.email&&!e.value)e.value=o.dataset.email};
}
function atualizarCamposUsuarioComercial(){
  const tipo=document.getElementById("novoTipo")?.value||"";
  const sel=document.getElementById("novoUsuarioVendedora");
  if(sel)sel.disabled=tipo!=="vendedora_rastreio";
}

function obterChaveAdminSmtp(){
  let chave=sessionStorage.getItem("integrations_admin_key")||localStorage.getItem("integrations_admin_key")||"";
  if(chave) return chave;
  chave=prompt("Informe a chave administrativa INTEGRATIONS_ADMIN_KEY para configurar o remetente:")||"";
  chave=chave.trim();
  if(chave) sessionStorage.setItem("integrations_admin_key",chave);
  return chave;
}
async function apiSmtpUsuario(acao,{login="",email="",nome="",senha_app=""}={}){
  const chave=obterChaveAdminSmtp();
  if(!chave) throw new Error("Chave administrativa não informada.");
  const r=await fetch('/api/remetentes-smtp',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-key':chave},body:JSON.stringify({acao,login,email,nome,senha_app})});
  const d=await r.json().catch(()=>({}));
  if(r.status===401){sessionStorage.removeItem('integrations_admin_key');localStorage.removeItem('integrations_admin_key');}
  if(!r.ok||!d.ok) throw new Error(d.erro||'Não foi possível configurar o remetente.');
  return d;
}
async function configurarSmtpUsuario(login,email,nome){
  if(!email){alert('Cadastre primeiro o e-mail remetente deste usuário.');return;}
  const senha=prompt('Cole a senha de aplicativo do Google para '+email+' (os espaços podem ser mantidos):')||'';
  if(!senha.trim()) return;
  try{const d=await apiSmtpUsuario('salvar',{login,email,nome,senha_app:senha});alert(d.mensagem+'\n\nAgora clique em Testar.');carregarUsuarios();}
  catch(e){alert('SMTP: '+e.message);}
}
async function testarSmtpUsuario(login,email,nome){
  try{const d=await apiSmtpUsuario('testar',{login,email,nome});alert(d.mensagem);carregarUsuarios();}
  catch(e){alert('Teste SMTP: '+e.message);}
}
async function desativarSmtpUsuario(login,email){
  if(!confirm('Desativar este remetente? Os envios deste usuário deixarão de usar esta senha de aplicativo.')) return;
  try{const d=await apiSmtpUsuario('desativar',{login,email});alert(d.mensagem);carregarUsuarios();}
  catch(e){alert('SMTP: '+e.message);}
}
async function consultarStatusSmtpUsuario(id,login,email,nome){
  const el=document.getElementById('smtpStatus_'+id); if(el)el.textContent='Consultando...';
  try{const d=await apiSmtpUsuario('status',{login,email,nome});
    if(el) el.innerHTML=d.configurado?(d.ativo?'<span style="color:#16894a;font-weight:700">Configurado</span>':'<span style="color:#b77900;font-weight:700">Desativado</span>'):'<span style="color:#b3261e">Não configurado</span>';
  }catch(e){if(el)el.textContent='Erro';}
}

let usuariosAdminCache = [];

async function editarEmailsUsuario(id){
  const user=(usuariosAdminCache||[]).find(u=>String(u.id)===String(id));
  if(!user){ alert("Usuário não encontrado."); return; }
  const receber=prompt("E-mail para RECEBER mensagens/notificações:", user.email_recebimento||"");
  if(receber===null) return;
  const remetente=prompt("E-mail REMETENTE usado para enviar pelo portal:", user.email_remetente||"");
  if(remetente===null) return;
  const nome=prompt("Nome exibido do remetente:", user.nome_exibicao||user.login||"");
  if(nome===null) return;
  const rec=String(receber||"").trim()||null;
  const rem=String(remetente||"").trim()||null;
  const nomeFinal=String(nome||"").trim()||null;
  const antigoRem=String(user.email_remetente||"").trim().toLowerCase();
  const r=await banco.from("usuarios").update({email_recebimento:rec,email_remetente:rem,nome_exibicao:nomeFinal}).eq("id",user.id);
  if(r.error){ alert("Erro ao atualizar usuário: "+r.error.message); return; }
  if(user.vendedora_id && rec){
    const vr=await banco.from("email_vendedoras").update({email:rec}).eq("id",user.vendedora_id);
    if(vr.error) console.warn("Não foi possível sincronizar e-mail da vendedora:",vr.error);
  }
  let msg="E-mails atualizados com sucesso.";
  if(rem && antigoRem && antigoRem!==rem.toLowerCase()) msg += "\n\nO e-mail remetente mudou. Configure/teste novamente a senha de aplicativo para o novo endereço.";
  alert(msg);
  await carregarUsuarios();
  await carregarVendedorasEmail?.();
}

async function criarUsuario(){
  const login = document.getElementById("novoLogin").value.trim();
  const senha = document.getElementById("novaSenha").value.trim();
  const tipo = document.getElementById("novoTipo").value;
  const vendedora_id = document.getElementById("novoUsuarioVendedora")?.value || null;
  const email_recebimento = document.getElementById("novoUsuarioEmailRecebimento")?.value.trim() || null;
  const email_remetente = document.getElementById("novoUsuarioEmail")?.value.trim() || null;
  const nome_exibicao = document.getElementById("novoUsuarioNome")?.value.trim() || null;
  const entregador_id = document.getElementById("novoUsuarioEntregador")?.value || null;
  const senha_app = document.getElementById("novoUsuarioSenhaApp")?.value || "";
  if(!login || !senha){ alert("Preencha login e senha"); return; }
  if(tipo==="vendedora_rastreio"&&!vendedora_id){alert("Selecione a vendedora vinculada.");return;}
  if(tipo==="entregador"&&!entregador_id){alert("Selecione o entregador que ficará vinculado a este usuário.");return;}
  const r=await banco.from("usuarios").insert([{login,senha,tipo,vendedora_id:tipo==="vendedora_rastreio"?vendedora_id:null,entregador_id:tipo==="entregador"?entregador_id:null,email_recebimento,email_remetente,nome_exibicao}]);
  if(r.error){alert("Erro ao criar usuário: "+r.error.message);return;}
  if(tipo==="vendedora_rastreio" && vendedora_id && email_recebimento){
    const rv=await banco.from("email_vendedoras").update({email:email_recebimento}).eq("id",vendedora_id);
    if(rv.error) console.warn("Não foi possível sincronizar o e-mail de recebimento com a vendedora:",rv.error);
  }
  let msg="Usuário criado!";
  if(email_remetente && senha_app.trim()){
    try{
      const x=await apiSmtpUsuario('salvar',{login,email:email_remetente,nome:nome_exibicao||login,senha_app});
      msg += "\n\nSMTP: "+x.mensagem+" Use o botão Testar para validar o envio.";
    }catch(e){ msg += "\n\nUsuário salvo, mas a senha de aplicativo não foi configurada: "+e.message; }
  }else if(email_remetente){
    msg += "\n\nE-mail remetente salvo. Você pode configurar a senha de aplicativo depois na tabela de usuários.";
  }
  alert(msg);
  ["novoLogin","novaSenha","novoUsuarioEmailRecebimento","novoUsuarioEmail","novoUsuarioNome","novoUsuarioSenhaApp"].forEach(id=>{const e=document.getElementById(id);if(e)e.value=""});
  if(document.getElementById("novoUsuarioVendedora"))document.getElementById("novoUsuarioVendedora").value="";
  if(document.getElementById("novoUsuarioEntregador"))document.getElementById("novoUsuarioEntregador").value="";
  carregarUsuarios();
}
async function carregarUsuarios(){
  if(!usuarioLogado || usuarioLogado.tipo !== "admin") return;
  await carregarVendedorasAdmin(); atualizarCamposUsuarioComercial(); await carregarEntregadoresParaUsuario?.(); atualizarCamposUsuarioEntregador?.();
  const [resposta,rv,re]=await Promise.all([banco.from("usuarios").select("*").order("login",{ascending:true}),banco.from("email_vendedoras").select("id,nome"),banco.from("corridas_entregadores").select("id,nome")]);
  if(resposta.error) return;
  const mapa=new Map((rv.data||[]).map(v=>[String(v.id),v.nome]));
  const mapaEntregadores=new Map((re.data||[]).map(v=>[String(v.id),v.nome]));
  usuariosAdminCache = resposta.data || [];
  const tabela = document.getElementById("tabelaUsuarios"); tabela.innerHTML = "";
  resposta.data.forEach(user => {
    const email=user.email_remetente||"";
    const receber=user.email_recebimento||"";
    tabela.innerHTML += `<tr><td>${escaparHtmlEmail(user.login)}</td><td>${escaparHtmlEmail(user.tipo)}</td><td>${escaparHtmlEmail(mapa.get(String(user.vendedora_id||""))||"—")}</td><td>${escaparHtmlEmail(mapaEntregadores.get(String(user.entregador_id||""))||"—")}</td><td>${escaparHtmlEmail(receber||"—")}</td><td>${escaparHtmlEmail(email||"—")}</td><td>${escaparHtmlEmail(user.nome_exibicao||"—")}</td><td><button class="btn azul" onclick="editarEmailsUsuario('${String(user.id)}')">Editar e-mails</button></td><td>${email?`<div id="smtpStatus_${user.id}" style="font-size:12px;margin-bottom:6px">Não consultado</div><button class="btn azul" onclick="consultarStatusSmtpUsuario('${String(user.id)}','${escaparHtmlEmail(user.login)}','${escaparHtmlEmail(email)}','${escaparHtmlEmail(user.nome_exibicao||user.login)}')">Verificar</button> <button class="btn verde" onclick="configurarSmtpUsuario('${escaparHtmlEmail(user.login)}','${escaparHtmlEmail(email)}','${escaparHtmlEmail(user.nome_exibicao||user.login)}')">Configurar senha</button> <button class="btn azul" onclick="testarSmtpUsuario('${escaparHtmlEmail(user.login)}','${escaparHtmlEmail(email)}','${escaparHtmlEmail(user.nome_exibicao||user.login)}')">Testar</button> <button class="btn vermelho" onclick="desativarSmtpUsuario('${escaparHtmlEmail(user.login)}','${escaparHtmlEmail(email)}')">Desativar</button>`:"—"}</td><td>${email?`<div id="gmailStatus_${user.id}" style="font-size:12px;margin-bottom:6px">Opcional</div><button class="btn azul" onclick="consultarRemetenteGoogle('${String(user.id)}','${escaparHtmlEmail(email)}')">Verificar</button>`:"—"}</td></tr>`;
  });
}

function statusRemetenteGoogleTexto(status){
  return ({accepted:"Autorizado",pending:"Aguardando confirmação",nao_cadastrado:"Não cadastrado"})[status]||String(status||"Desconhecido");
}
async function apiRemetenteGoogle(acao,email,nome=""){
  const r=await fetch('/api/gmail-remetentes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao,email,nome})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok) throw new Error(d.erro||'Falha na integração com Google Workspace.');
  return d;
}
async function cadastrarRemetenteGoogle(email,nome,mostrar=true){
  const d=await apiRemetenteGoogle('cadastrar',email,nome);
  if(mostrar) alert((d.mensagem||'Remetente processado.')+'\nStatus: '+statusRemetenteGoogleTexto(d.status));
  return d;
}
async function consultarRemetenteGoogle(id,email){
  try{
    const d=await apiRemetenteGoogle('status',email);
    const el=document.getElementById('gmailStatus_'+id); if(el)el.textContent=statusRemetenteGoogleTexto(d.status);
    if(d.status==='pending' && confirm('Este endereço está aguardando confirmação. Deseja reenviar o e-mail de confirmação?')){
      const x=await apiRemetenteGoogle('reenviar',email); alert(x.mensagem||'Confirmação reenviada.');
    }
  }catch(e){alert('Google Workspace: '+e.message);}
}

function marcarEdicaoRelatorio(){
  formularioRelatorioAlterado = true;
}

function limparEdicaoRelatorio(){
  formularioRelatorioAlterado = false;
  atualizacaoPendenteEnquantoEdita = false;
}

function usuarioEstaEditandoRelatorio(){
  if(formularioRelatorioAlterado) return true;

  const ativo = document.activeElement;
  if(!ativo) return false;

  const id = ativo.id || "";
  const tag = (ativo.tagName || "").toLowerCase();

  // Protege principalmente o usuário banco enquanto ele está escolhendo banco/observação.
  if(id.startsWith("banco_") || id.startsWith("obs_") || id.startsWith("edit_nome_") || id.startsWith("edit_valor_")) return true;

  // Se estiver dentro da tabela de relatórios em andamento, não redesenha a tela no meio da digitação.
  const tabelaRelatorio = document.getElementById("tabela");
  if(tabelaRelatorio && tabelaRelatorio.contains(ativo) && (tag === "input" || tag === "select" || tag === "textarea")) return true;

  return false;
}

function deveAtualizarTelaPorTempoReal(payload){
  if(!usuarioLogado || !payload || !payload.new) return false;

  const novo = payload.new;
  const evento = payload.eventType;

  // Banco só precisa receber automaticamente quando o financeiro lançar um novo relatório
  // ou quando algum item sair/finalizar. Isso evita apagar o banco selecionado antes de salvar.
  if(usuarioLogado.tipo === "banco"){
    if(evento === "INSERT" && novo.status !== "Finalizado" && !novo.banco) return true;
    if(evento === "DELETE") return true;
    if(evento === "UPDATE" && novo.status === "Finalizado") return true;
    return false;
  }

  // Financeiro/admin precisa atualizar quando o banco salvar a autorização,
  // quando entrar relatório novo, finalizar, editar ou excluir.
  if(usuarioLogado.tipo === "financeiro" || usuarioLogado.tipo === "admin"){
    return evento === "INSERT" || evento === "UPDATE" || evento === "DELETE";
  }

  return false;
}

function atualizarTempoRealComDebounce(payload){
  if(!usuarioLogado) return;

  processarNotificacaoTempoReal(payload);

  if(!deveAtualizarTelaPorTempoReal(payload)) return;

  if(usuarioEstaEditandoRelatorio()){
    atualizacaoPendenteEnquantoEdita = true;
    mostrarBalaoSistema("Atualização recebida", "Tem alteração nova, mas a tela não foi atualizada para não apagar o que você está preenchendo.");
    return;
  }

  carregarRelatorios(true);
}

function iniciarSincronizacaoAutomatica(){
  // Desativado para não deixar o celular pesado.
  // A atualização instantânea fica pelo Realtime do Supabase.
}


function iniciarRealtime(){
  // Websocket suspenso até a migração do Auth; evita reconexões e tráfego excessivo.
  if(realtimeIniciado || !banco)return;
  realtimeIniciado=true;
}


/* =========================================================
   MÓDULO DE ENVIO DE DOCUMENTOS — SOMENTE FINANCEIRO
   ========================================================= */
let emailVendedoras = [];
let emailClientes = [];
let emailArquivosSelecionados = [];
let emailEnviosPreparados = [];
let emailModoAtual = "boleto";
let emailModuloCarregado = false;
let gerFormasPagamento = [];
let gerPrazosPagamento = [];
let gerRelatoriosSalvos = [];
let gerVencimentosCalculados = [];

let emailAssinaturas = [];
let emailAssinaturaAtiva = null;
let etiquetasHistorico = [];
let etiquetaPedidosFaixas = [];
let etiquetaQrInstancia = null;
const ETIQUETA_INSTAGRAM_URL = "https://www.instagram.com/sofisticatto.cosmeticos?igsh=NmFkdnRlaXZrMXNh";
let emailLogoTemporariaDataUrl = "";

function garantirFinanceiroEmail(){
  if(!usuarioPodeModuloEmail()){
    // V155: várias rotinas de e-mail/logística são consultadas em segundo plano no login.
    // Não exibe mais alerta fora da própria área, evitando o aviso indevido ao Financeiro/Banco.
    const area=document.getElementById("envioDocumentos");
    if(area && area.style.display!=="none"){
      alert("Seu usuário não possui acesso ao módulo de e-mails/logística.");
    }
    return false;
  }
  return true;
}

function normalizarNomeEmail(texto){
  return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim();
}

function escaparHtmlEmail(texto){
  return String(texto ?? "").replace(/[&<>"']/g, caractere => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[caractere]));
}

function separarEmailsEmail(texto){
  return [...new Set(String(texto || "").split(/[;,\n]+/).map(item => item.trim()).filter(Boolean))];
}

function nomeClienteDoArquivoEmail(arquivo){
  const semExtensao = arquivo.name.replace(/\.[^.]+$/,"").trim();
  return semExtensao.includes(" - ") ? semExtensao.split(" - ")[0].trim() : semExtensao;
}

// Modalidades documentais: apenas filtrar os anexos exibidos, sem excluir os originais.
const EMAIL_MODOS_V480=Object.freeze({
 boleto:{id:"emailModoBoleto",descricao:"Boleto",mensagem:"Segue em anexo Boleto, por favor, confirmar o recebimento deste."},
 completo:{id:"emailModoCompleto",descricao:"Boleto / Relatório / NF / XML",mensagem:"Segue em anexo Boleto, Relatório, NF e XML, por favor, confirmar o recebimento deste."},
 sem_boleto:{id:"emailModoSemBoleto",descricao:"Relatório / NF / XML",mensagem:"Segue em anexo Relatório, NF e XML, por favor, confirmar o recebimento deste."},
 boleto_romaneio:{id:"emailModoBoletoRomaneio",descricao:"Boleto / Romaneio / NF / XML",mensagem:"Segue em anexo Boleto, Romaneio, NF e XML, por favor, confirmar o recebimento deste."},
 relatorio_romaneio:{id:"emailModoRelatorioRomaneio",descricao:"Relatório / Romaneio / NF / XML",mensagem:"Segue em anexo Relatório, Romaneio, NF e XML, por favor, confirmar o recebimento deste."}
});
function arquivoCompativelModoEmail(arquivo){
 const nome=normalizarNomeEmail(arquivo?.name||"");
 const extensao=String(arquivo?.name||"").split(".").pop().toLowerCase();
 if(!["pdf","xml","doc","docx"].includes(extensao))return false;
 const relatorio=/RELATORIO/.test(nome),boleto=/BOLETO/.test(nome),romaneio=/ROMANEIO/.test(nome);
 const nota=/(^|[^A-Z])NF(?:E)?([^A-Z]|$)|NOTA FISCAL|XML/.test(nome);
 switch(emailModoAtual){
  case "boleto":return extensao==="pdf"&&(relatorio||(!nota&&!romaneio));
  case "completo":return true;
  case "sem_boleto":return !boleto&&!romaneio;
  case "boleto_romaneio":return !relatorio;
  case "relatorio_romaneio":return !boleto;
  default:return false;
 }
}

function obterSaudacaoAutomaticaEmail(){
  const hora = new Date().getHours();

  if(hora >= 6 && hora <= 11) return "Bom dia!";
  if(hora >= 12 && hora <= 17) return "Boa tarde!";
  return "Boa noite!";
}

function mensagemPadraoModoEmail(){
 return EMAIL_MODOS_V480[emailModoAtual]?.mensagem || EMAIL_MODOS_V480.boleto.mensagem;
}

function obterMensagemPrincipalEmail(){
  const campo = document.getElementById("emailMensagemPrincipal");
  const texto = campo ? campo.value.trim() : "";
  return texto || mensagemPadraoModoEmail();
}

function textoCorpoEmail(){
  const saudacao = obterSaudacaoAutomaticaEmail();
  const mensagem = obterMensagemPrincipalEmail();
  return `${saudacao}\n${mensagem}\nObrigado.`;
}

function atualizarPreviaMensagemEmail(){
  const previa = document.getElementById("emailPreviaMensagem");
  if(!previa) return;

  previa.innerHTML = `
    <div style="margin:0 0 10px 0;">${escaparHtmlEmail(obterSaudacaoAutomaticaEmail())}</div>
    <div style="margin:0 0 10px 0;white-space:pre-line;">${escaparHtmlEmail(obterMensagemPrincipalEmail())}</div>
    <div style="margin:0;">Obrigado.</div>
  `;
}

function atualizarMensagemEmail(){
  atualizarPreviaMensagemEmail();
  prepararEnviosEmail();
}

function restaurarMensagemPadraoEmail(){
  const campo = document.getElementById("emailMensagemPrincipal");
  if(campo) campo.value = mensagemPadraoModoEmail();
  atualizarMensagemEmail();
}

function descricaoModoEmail(){
 return EMAIL_MODOS_V480[emailModoAtual]?.descricao || EMAIL_MODOS_V480.boleto.descricao;
}

async function carregarModuloEmail(){
  if(!garantirFinanceiroEmail() || !bancoPronto()) return;
  if(usuarioEhComercialRastreio()){
    await carregarVendedorasEmail();
    await carregarClientesEmail();
    if(usuarioEhVendedoraRastreio())await carregarConfiguracoesRelatorio();
  }else{
    await Promise.all([carregarVendedorasEmail(), carregarClientesEmail(), carregarAssinaturasEmail(), carregarHistoricoEmail(), carregarConfiguracoesRelatorio(), carregarRelatoriosClientes()]);
  }
  emailModuloCarregado = true;

  const campoMensagem = document.getElementById("emailMensagemPrincipal");
  if(campoMensagem && !campoMensagem.value.trim()){
    campoMensagem.value = mensagemPadraoModoEmail();
  }

  atualizarPreviaMensagemEmail();
  prepararEnviosEmail();
}

function mostrarAbaEmail(aba){
  if(!garantirFinanceiroEmail()) return;
  if(usuarioEhComercialRastreio() &&
     !["coletas","preparar","clientes","historico","correios",
       ...(usuarioEhVendedoraRastreio()?["gerador"]:[])].includes(aba)){
    aba="coletas";
  }
  ["Logistica","Preparar","Gerador","Etiquetas","Envelope","Correios","Cotacoes","Coletas","Integracoes","Clientes","Vendedoras","Assinaturas","Historico"].forEach(nome => {
    document.getElementById("emailSub" + nome).classList.remove("ativa");
    document.getElementById("emailAba" + nome).classList.remove("ativo");
  });
  const mapa = {logistica:"Logistica",preparar:"Preparar",gerador:"Gerador",etiquetas:"Etiquetas",envelope:"Envelope",correios:"Correios",cotacoes:"Cotacoes",coletas:"Coletas",integracoes:"Integracoes",clientes:"Clientes",vendedoras:"Vendedoras",assinaturas:"Assinaturas",historico:"Historico"};
  const nome = mapa[aba];
  document.getElementById("emailSub" + nome).classList.add("ativa");
  document.getElementById("emailAba" + nome).classList.add("ativo");
  if(aba === "historico") carregarHistoricoEmail();
  if(aba === "assinaturas"){ carregarAssinaturasEmail(); atualizarPreviaAssinatura(); }
  if(aba === "gerador"){
    if(!usuarioPodeGerarRelatorioEmail()){
      mostrarAbaEmail("coletas");
      return;
    }
    carregarConfiguracoesRelatorio();
    carregarRelatoriosClientes();
    inicializarGeradorRelatorio();
    configurarGeradorRelatorioPorPerfil();
  }
  if(aba === "etiquetas"){
    inicializarModuloEtiquetas();
  }
  if(aba === "envelope" && typeof inicializarImpressaoEnvelopeSofisticatto === "function"){
    inicializarImpressaoEnvelopeSofisticatto();
  }
  if(aba === "correios"){
    inicializarModuloCorreios();
  }
  if(aba === "cotacoes" && typeof inicializarModuloFretes === "function"){
    inicializarModuloFretes();
  }
  if(aba === "logistica" && typeof carregarPainelLogistico === "function"){
    carregarPainelLogistico();
  }
  if(aba === "coletas" && typeof inicializarModuloColetas === "function"){
    inicializarModuloColetas();
  }
  if(aba === "integracoes" && typeof carregarIntegracoesTransportadoras === "function"){
    carregarIntegracoesTransportadoras();
  }
  if(aba === "clientes"){
    configurarCadastroClientesPorPerfil();
  }
  if(aba === "preparar"){
    atualizarRemetenteAtualEmail();
  }
}


let correiosHistorico=[];

let correiosItens=[{id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),conteudo:"COSMÉTICOS",quantidade:1,valor:""}];

function montarItensCorreios(){
  const lista=document.getElementById("corItensLista");
  if(!lista) return;

  lista.innerHTML=correiosItens.map((item,indice)=>`
    <div class="cor-item-linha">
      <div>
        <label class="relatorio-label">Conteúdo ${indice+1}</label>
        <input value="${escaparHtmlEmail(item.conteudo || "")}"
          oninput="atualizarItemCorreios('${item.id}','conteudo',this.value)">
      </div>
      <div>
        <label class="relatorio-label">Quantidade</label>
        <input type="number" min="1" value="${Number(item.quantidade || 1)}"
          oninput="atualizarItemCorreios('${item.id}','quantidade',this.value)">
      </div>
      <div>
        <label class="relatorio-label">Valor (R$)</label>
        <input inputmode="decimal" value="${escaparHtmlEmail(item.valor || "")}" placeholder="0,00"
          oninput="atualizarItemCorreios('${item.id}','valor',this.value)">
      </div>
      <button type="button" onclick="removerItemCorreios('${item.id}')">Excluir</button>
    </div>`).join("");
}

function adicionarItemCorreios(){
  correiosItens.push({
    id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()+Math.random()),
    conteudo:"",
    quantidade:1,
    valor:""
  });
  montarItensCorreios();
  atualizarCorreiosTudo();
}

function removerItemCorreios(id){
  if(correiosItens.length===1){
    correiosItens=[{id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),conteudo:"",quantidade:1,valor:""}];
  }else{
    correiosItens=correiosItens.filter(item=>item.id!==id);
  }
  montarItensCorreios();
  atualizarCorreiosTudo();
}

function atualizarItemCorreios(id,campo,valor){
  const item=correiosItens.find(item=>item.id===id);
  if(!item) return;
  item[campo]=campo==="quantidade" ? Math.max(1,Number(valor || 1)) : valor;
  atualizarCorreiosTudo();
}

function numeroCorreios(valor){
  const texto=String(valor || "").trim();
  if(!texto) return 0;
  return Number(texto.replace(/\./g,"").replace(",", ".")) || 0;
}

function totalCorreiosItens(){
  return correiosItens.reduce((total,item)=>total+(numeroCorreios(item.valor)*Number(item.quantidade || 1)),0);
}


const CORREIOS_AJUSTES_PADRAO={
  logo:0,qr:0,destino:0,endereco:0,bairro:0,cidade:0,cep:0,servico:0,remetente:0,declaracao:0
};
let correiosAjustesTamanho=carregarCorreiosTamanhos();

function carregarCorreiosTamanhos(){
  try{
    return {...CORREIOS_AJUSTES_PADRAO,...JSON.parse(localStorage.getItem("sofisticatto_correios_tamanhos") || "{}")};
  }catch{
    return {...CORREIOS_AJUSTES_PADRAO};
  }
}
function salvarCorreiosTamanhos(){
  localStorage.setItem("sofisticatto_correios_tamanhos",JSON.stringify(correiosAjustesTamanho));
}
function ajustarCorreiosTamanho(campo,delta){
  const limites={
    logo:[-80,120],qr:[-35,40],destino:[-8,20],endereco:[-6,16],bairro:[-6,16],
    cidade:[-6,16],cep:[-5,12],servico:[-12,30],remetente:[-5,15],declaracao:[-3,6]
  };
  const [min,max]=limites[campo] || [-20,20];
  correiosAjustesTamanho[campo]=Math.max(min,Math.min(max,Number(correiosAjustesTamanho[campo] || 0)+Number(delta)));
  salvarCorreiosTamanhos();
  montarItensCorreios();
  atualizarCorreiosValoresAjuste();
  atualizarCorreiosTudo();
}
function restaurarCorreiosTamanhos(){
  correiosAjustesTamanho={...CORREIOS_AJUSTES_PADRAO};
  salvarCorreiosTamanhos();
  atualizarCorreiosValoresAjuste();
  atualizarCorreiosTudo();
}
function atualizarCorreiosValoresAjuste(){
  const mapa={
    logo:"corAjLogo",qr:"corAjQr",destino:"corAjDestino",endereco:"corAjEndereco",
    bairro:"corAjBairro",cidade:"corAjCidade",cep:"corAjCep",servico:"corAjServico",
    remetente:"corAjRemetente",declaracao:"corAjDeclaracao"
  };
  Object.entries(mapa).forEach(([campo,id])=>{
    const el=document.getElementById(id);
    if(!el) return;
    const valor=Number(correiosAjustesTamanho[campo] || 0);
    el.textContent=valor===0 ? "Padrão" : `${valor>0?"+":""}${valor}`;
  });
}
function aplicarAjustesCorreiosEtiqueta(etiqueta,tipo){
  if(!etiqueta) return;
  const ajuste=correiosAjustesTamanho;

  const logo=etiqueta.querySelector(".cor-logo");
  if(logo){
    const largura=Math.max(120,220+Number(ajuste.logo || 0));
    const altura=Math.max(65,106+Math.round(Number(ajuste.logo || 0)*0.35));
    logo.style.setProperty("width",`${largura}px`,"important");
    logo.style.setProperty("max-width",`${largura}px`,"important");
    logo.style.setProperty("height",`${altura}px`,"important");
    logo.style.setProperty("max-height",`${altura}px`,"important");
    logo.style.setProperty("object-fit","contain","important");
  }

  const qr=etiqueta.querySelector(".etiqueta-qr");
  if(qr){
    const tamanho=Math.max(45,83+Number(ajuste.qr || 0));
    qr.style.setProperty("width",`${tamanho}px`,"important");
    qr.style.setProperty("height",`${tamanho}px`,"important");
    qr.style.setProperty("max-width",`${tamanho}px`,"important");
    qr.style.setProperty("max-height",`${tamanho}px`,"important");

    const qrImagem=qr.querySelector("canvas,img");
    if(qrImagem){
      qrImagem.style.setProperty("width",`${tamanho}px`,"important");
      qrImagem.style.setProperty("height",`${tamanho}px`,"important");
      qrImagem.style.setProperty("max-width",`${tamanho}px`,"important");
      qrImagem.style.setProperty("max-height",`${tamanho}px`,"important");
    }
  }

  const aplicarFonte=(seletor,base,campo,minimo=9)=>{
    const el=etiqueta.querySelector(seletor);
    if(!el) return;
    const tamanho=Math.max(minimo,base+Number(ajuste[campo] || 0));
    el.style.setProperty("font-size",`${tamanho}px`,"important");
  };

  aplicarFonte(".cor-destino",24,"destino",13);
  aplicarFonte(".cor-endereco",18,"endereco",11);
  aplicarFonte(".cor-bairro",18,"bairro",11);
  aplicarFonte(".cor-cidade",19,"cidade",11);
  aplicarFonte(".cor-cep",15,"cep",9);
  aplicarFonte(".cor-servico",72,"servico",36);
  aplicarFonte(".cor-rem-texto",23,"remetente",13);

  if(tipo==="declaracao"){
    const tamanho=Math.max(7,10+Number(ajuste.declaracao || 0));
    etiqueta.style.setProperty("font-size",`${tamanho}px`,"important");

    etiqueta.querySelectorAll(
      ".cor-dec-bens th,.cor-dec-bens td,.cor-dec-linha,.cor-dec-declaracao,.cor-dec-data,.cor-dec-texto-assinatura"
    ).forEach(item=>{
      item.style.setProperty("font-size","inherit","important");
    });
  }
}


function valorCampoCorreios(id){
  return document.getElementById(id)?.value.trim() || "";
}

function dadosCorreios(){
  return {
    cliente:valorCampoCorreios("corCliente"),
    endereco:valorCampoCorreios("corEndereco"),
    numero:valorCampoCorreios("corNumero"),
    complemento:valorCampoCorreios("corComplemento"),
    bairro:valorCampoCorreios("corBairro"),
    cep:valorCampoCorreios("corCep"),
    cidade:valorCampoCorreios("corCidade"),
    uf:valorCampoCorreios("corUf").toUpperCase(),
    documento:valorCampoCorreios("corDocumento"),
    servico:valorCampoCorreios("corServico") || "PAC",
    data_postagem:valorCampoCorreios("corData"),
    peso:valorCampoCorreios("corPeso"),
    rastreio:valorCampoCorreios("corRastreio").toUpperCase(),
    id_prepostagem:valorCampoCorreios("corIdPrePostagem"),
    numero_nf:valorCampoCorreios("corNumeroNF"),
    itens:correiosItens.map(item=>({...item})),
    conteudo:correiosItens.map(item=>item.conteudo).filter(Boolean).join(", "),
    quantidade:correiosItens.reduce((total,item)=>total+Number(item.quantidade || 0),0),
    valor_declarado:totalCorreiosItens(),
    remetente_nome:valorCampoCorreios("corRemNome"),
    remetente_endereco:valorCampoCorreios("corRemEndereco"),
    remetente_bairro:valorCampoCorreios("corRemBairro"),
    remetente_cep:valorCampoCorreios("corRemCep"),
    remetente_cidade:valorCampoCorreios("corRemCidade"),
    remetente_uf:valorCampoCorreios("corRemUf").toUpperCase(),
    remetente_documento:valorCampoCorreios("corRemDocumento")
  };
}

function montarLogoQrCorreios(container){
  container.innerHTML=`
    <img class="cor-logo" src="${escaparHtmlEmail(logoEtiquetaUrl() || "")}" alt="Sofisticatto" onerror="this.style.display='none'">

    <div class="etiqueta-qr-texto">
      <div class="insta-vertical">I<br>N<br>S<br>T<br>A</div>
      <div class="gram-horizontal">G&nbsp;R&nbsp;A&nbsp;M</div>
    </div>

    <div class="etiqueta-qr"></div>`;

  const alvo=container.querySelector(".etiqueta-qr");
  if(!alvo) return;

  // Usa exatamente a mesma função, o mesmo link, o mesmo tamanho
  // e o mesmo formato visual da aba Etiquetas.
  montarQrEtiqueta(alvo);
}

function montarEtiquetaDestinoCorreios(){
  const d=dadosCorreios();
  const box=document.getElementById("corEtiquetaDestino");
  if(!box) return;

  montarLogoQrCorreios(box);
  const enderecoBase=String(d.endereco || "").trim();
  const numeroLimpo=String(d.numero || "").trim();
  const enderecoJaTemNumero=numeroLimpo && enderecoBase.toUpperCase().includes(numeroLimpo.toUpperCase());
  const endereco=[enderecoBase,enderecoJaTemNumero ? "" : numeroLimpo].filter(Boolean).join(", ");
  const enderecoCompleto=[endereco,d.complemento].filter(Boolean).join(" - ");
  box.insertAdjacentHTML("beforeend",`
    <div class="cor-destino"><span class="cor-destino-label">DESTINO:</span> <span class="cor-destino-nome">${escaparHtmlEmail(d.cliente || "DESTINATÁRIO")}</span></div>
    <div class="cor-endereco">${escaparHtmlEmail(enderecoCompleto)}</div>
    <div class="cor-bairro">${d.bairro ? "BAIRRO: "+escaparHtmlEmail(d.bairro) : ""}</div>
    <div class="cor-cidade">${escaparHtmlEmail([d.cidade,d.uf].filter(Boolean).join("/"))}</div>
    <div class="cor-barcode-area">
      <svg class="cor-barcode"></svg>
      <div class="cor-cep">${d.cep ? "CEP: "+escaparHtmlEmail(formatarCepEtiqueta(d.cep)) : ""}</div>
    </div>
    <div class="cor-servico">${escaparHtmlEmail(d.servico)}</div>`);
  const barcodeDestino=box.querySelector(".cor-barcode");
  if(barcodeDestino && window.JsBarcode){
    JsBarcode(barcodeDestino,(d.cep || "").replace(/\D/g,"") || "00000000",{
      format:"CODE128",
      displayValue:false,
      margin:0,
      height:42,
      width:1.6,
      background:"#ffffff",
      lineColor:"#000000"
    });
    barcodeDestino.setAttribute("preserveAspectRatio","xMidYMid meet");
    barcodeDestino.setAttribute("width","204");
    barcodeDestino.setAttribute("height","38");
  }
  aplicarAjustesCorreiosEtiqueta(box,"destino");
}

function montarEtiquetaRemetenteCorreios(){
  const d=dadosCorreios();
  const box=document.getElementById("corEtiquetaRemetente");
  if(!box) return;

  montarLogoQrCorreios(box);
  box.insertAdjacentHTML("beforeend",`
    <div class="cor-rem-texto">
      <div class="cor-rem-label">REMETENTE:</div>
      <div>${escaparHtmlEmail(d.remetente_nome)}</div>
      <div>${escaparHtmlEmail(d.remetente_endereco)}</div>
      <div>${escaparHtmlEmail(d.remetente_bairro)}</div>
      <div>${escaparHtmlEmail([d.remetente_cidade,d.remetente_uf].filter(Boolean).join("/"))}</div>
    </div>
    <div class="cor-barcode-area">
      <svg class="cor-barcode"></svg>
      <div class="cor-cep">${d.remetente_cep ? "CEP: "+escaparHtmlEmail(formatarCepEtiqueta(d.remetente_cep)) : ""}</div>
    </div>
    <div class="cor-servico">${escaparHtmlEmail(d.servico)}</div>`);
  const barcodeRemetente=box.querySelector(".cor-barcode");
  if(barcodeRemetente && window.JsBarcode){
    JsBarcode(barcodeRemetente,(d.remetente_cep || "").replace(/\D/g,"") || "74550470",{
      format:"CODE128",
      displayValue:false,
      margin:0,
      height:42,
      width:1.6,
      background:"#ffffff",
      lineColor:"#000000"
    });
    barcodeRemetente.setAttribute("preserveAspectRatio","xMidYMid meet");
    barcodeRemetente.setAttribute("width","204");
    barcodeRemetente.setAttribute("height","38");
  }
  aplicarAjustesCorreiosEtiqueta(box,"remetente");
}

function dataExtensoCorreios(valor){
  const data=valor ? new Date(valor+"T12:00:00") : new Date();
  return {
    dia:String(data.getDate()).padStart(2,"0"),
    mes:data.toLocaleDateString("pt-BR",{month:"long"}),
    ano:String(data.getFullYear())
  };
}

function montarDeclaracaoCorreios(){
  const d=dadosCorreios();
  const box=document.getElementById("corDeclaracao");
  if(!box) return;

  const agora=new Date();
  const dataHora=agora.toLocaleString("pt-BR");
  const enderecoRem=String(d.remetente_endereco||"").trim();
  const enderecoDest=[d.endereco,d.numero,d.complemento].filter(Boolean).join(", ");
  const total=totalCorreiosItens();
  const chaveBarras=(d.rastreio || d.id_prepostagem || d.numero_nf || "SOFISTICATTO").replace(/\s+/g,"");
  const conteudoQr=d.rastreio
    ? `https://rastreamento.correios.com.br/app/index.php?objeto=${encodeURIComponent(d.rastreio)}`
    : JSON.stringify({
        tipo:"prepostagem",
        id:d.id_prepostagem||"",
        nf:d.numero_nf||"",
        destinatario:d.cliente||"",
        cep:String(d.cep||"").replace(/\D/g,"")
      });

  box.innerHTML=`
    <div class="cor-dace">
      <div class="cor-dace-cabecalho">
        <div class="cor-dace-titulo">
          <b>DECLARAÇÃO AUXILIAR<br>DE CONTEÚDO</b>
          <div class="cor-dace-id">ID PRÉ-POSTAGEM:<br><strong>${escaparHtmlEmail(d.id_prepostagem||"—")}</strong></div>
          <div>NF: <strong>${escaparHtmlEmail(d.numero_nf||"—")}</strong></div>
        </div>
        <div class="cor-dace-barra-topo">
          <svg class="cor-dace-barcode"></svg>
          <div class="cor-dace-chave">${escaparHtmlEmail(d.rastreio||d.id_prepostagem||"")}</div>
          <div class="cor-dace-meta">
            <span>Data emissão: <b>${escaparHtmlEmail(dataHora)}</b></span>
            <span>Modalidade de Transporte: <b>TRANSPORTE PELOS CORREIOS</b></span>
          </div>
        </div>
      </div>

      <div class="cor-dace-secao">
        <div class="cor-dace-secao-titulo">IDENTIFICAÇÃO DO REMETENTE</div>
        <div class="cor-dace-grid2">
          <div><b>CNPJ/CPF:</b> ${escaparHtmlEmail(d.remetente_documento||"")}</div>
          <div><b>NOME:</b> ${escaparHtmlEmail(d.remetente_nome||"")}</div>
          <div><b>CIDADE-UF:</b> ${escaparHtmlEmail([d.remetente_cidade,d.remetente_uf].filter(Boolean).join("-"))}</div>
          <div><b>ENDEREÇO:</b> ${escaparHtmlEmail(enderecoRem)} &nbsp; <b>CEP:</b> ${escaparHtmlEmail(formatarCepEtiqueta(d.remetente_cep||""))}</div>
          <div><b>BAIRRO:</b> ${escaparHtmlEmail(d.remetente_bairro||"")}</div>
          <div><b>COMPLEMENTO:</b></div>
        </div>
      </div>

      <div class="cor-dace-secao">
        <div class="cor-dace-secao-titulo">IDENTIFICAÇÃO DO DESTINATÁRIO</div>
        <div class="cor-dace-grid2">
          <div><b>CNPJ/CPF:</b> ${escaparHtmlEmail(d.documento||"")}</div>
          <div><b>NOME:</b> ${escaparHtmlEmail(d.cliente||"")}</div>
          <div><b>CIDADE-UF:</b> ${escaparHtmlEmail([d.cidade,d.uf].filter(Boolean).join("-"))}</div>
          <div><b>ENDEREÇO:</b> ${escaparHtmlEmail(enderecoDest)} &nbsp; <b>CEP:</b> ${escaparHtmlEmail(formatarCepEtiqueta(d.cep||""))}</div>
          <div><b>BAIRRO:</b> ${escaparHtmlEmail(d.bairro||"")}</div>
          <div><b>COMPLEMENTO:</b> ${escaparHtmlEmail(d.complemento||"")}</div>
        </div>
      </div>

      <div class="cor-dace-secao">
        <div class="cor-dace-secao-titulo">TRANSPORTADORA</div>
        <div class="cor-dace-grid2">
          <div><b>CNPJ:</b> 34.028.316/0001-03</div>
          <div><b>NOME:</b> EMPRESA BRASILEIRA DE CORREIOS E TELÉGRAFOS</div>
        </div>
      </div>

      <div class="cor-dace-secao">
        <div class="cor-dace-secao-titulo">IDENTIFICAÇÃO DOS BENS OU MERCADORIAS</div>
      </div>

      <table class="cor-dace-itens">
        <thead>
          <tr><th>ITEM</th><th>DESCRIÇÃO</th><th>QTDE</th><th>VALOR R$</th></tr>
        </thead>
        <tbody>
          ${d.itens.map((item,indice)=>`
            <tr>
              <td>${indice+1}</td>
              <td>${escaparHtmlEmail(item.conteudo||"")}</td>
              <td>${Number(item.quantidade||0)}</td>
              <td>${numeroCorreios(item.valor||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
            </tr>`).join("")}
          <tr class="cor-dace-total">
            <td colspan="3">VALOR TOTAL R$</td>
            <td>R$ ${total.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
          </tr>
        </tbody>
      </table>

      <div class="cor-dace-adicionais">
        <div class="cor-dace-secao-titulo">DADOS ADICIONAIS</div>
        <div class="cor-dace-info">
          <div><b>INFORMAÇÕES COMPLEMENTARES:</b></div>
          <div><b>INFORMAÇÕES ADICIONAIS</b></div>
        </div>
        <div class="cor-dace-rodape">
          <div class="cor-dace-qr-col">
            <div class="cor-dace-mini-titulo">QR-CODE</div>
            <div class="cor-dace-qr"></div>
            <div class="cor-dace-qr-legenda">${d.rastreio ? "Rastreamento do objeto" : "Dados da pré-postagem"}</div>
          </div>
          <div class="cor-dace-obs">
            <div class="cor-dace-mini-titulo">OBSERVAÇÕES</div>
            <p>É contribuinte de ICMS qualquer pessoa física ou jurídica que realize, com habitualidade ou em volume que caracterize intuito comercial, operações de circulação de mercadoria ou prestações de serviços de transportes interestadual e intermunicipal e de comunicação, conforme a legislação aplicável.</p>
            <p>Constitui crime contra a ordem tributária suprimir ou reduzir tributo ou contribuição social, inclusive quando houver obrigação de emissão de documento fiscal.</p>
            <p><b>Serviço:</b> ${escaparHtmlEmail(d.servico||"")} &nbsp; <b>Peso:</b> ${escaparHtmlEmail(d.peso||"")} kg</p>
          </div>
        </div>
      </div>
    </div>`;

  const barcode=box.querySelector(".cor-dace-barcode");
  if(barcode && window.JsBarcode){
    try{
      JsBarcode(barcode,chaveBarras,{
        format:"CODE128",
        displayValue:false,
        margin:0,
        height:54,
        width:1.45,
        lineColor:"#000000",
        background:"#ffffff"
      });
      barcode.setAttribute("preserveAspectRatio","xMidYMid meet");
    }catch(erro){
      console.warn("Código de barras da declaração:",erro);
    }
  }

  const qr=box.querySelector(".cor-dace-qr");
  if(qr && window.QRCode){
    try{
      qr.innerHTML="";
      new QRCode(qr,{
        text:conteudoQr,
        width:150,
        height:150,
        colorDark:"#000000",
        colorLight:"#ffffff",
        correctLevel:QRCode.CorrectLevel.M
      });
    }catch(erro){
      console.warn("QR Code da declaração:",erro);
      qr.innerHTML="<div style='padding:12px;text-align:center;'>QR Code indisponível</div>";
    }
  }

  aplicarAjustesCorreiosEtiqueta(box,"declaracao");
}

async function atualizarCorreiosTudo(){
  try{
    await carregarBibliotecasEtiqueta();
  }catch(erro){
    console.error("Não foi possível carregar as bibliotecas das etiquetas:",erro);
  }
  montarEtiquetaDestinoCorreios();
  montarEtiquetaRemetenteCorreios();
  montarDeclaracaoCorreios();
}

function mostrarPreviewCorreios(tipo){
  ["Destino","Remetente","Declaracao"].forEach(nome=>{
    document.getElementById("corPreview"+nome)?.classList.remove("ativo");
    document.getElementById("corTab"+nome)?.classList.remove("ativo");
  });
  const nome={destino:"Destino",remetente:"Remetente",declaracao:"Declaracao"}[tipo];
  document.getElementById("corPreview"+nome)?.classList.add("ativo");
  document.getElementById("corTab"+nome)?.classList.add("ativo");
}

function preencherListaClientesCorreios(){
  const lista=document.getElementById("corClientesLista");
  if(!lista) return;
  lista.innerHTML=emailClientes.map(item=>`<option value="${escaparHtmlEmail(item.nome || "")}"></option>`).join("");
}

function preencherCorreiosPeloCliente(){
  const nome=decodificarEntidadesXml(valorCampoCorreios("corCliente"));
  const nomeNormalizado=normalizarNomeEmail(nome);

  let cliente=emailClientes.find(item=>
    normalizarNomeEmail(decodificarEntidadesXml(item.nome || ""))===nomeNormalizado
  );

  if(!cliente){
    cliente=emailClientes.find(item=>{
      const cadastro=normalizarNomeEmail(decodificarEntidadesXml(item.nome || ""));
      return cadastro.includes(nomeNormalizado) || nomeNormalizado.includes(cadastro);
    });
  }

  if(!cliente){
    alert("Cliente não encontrado no cadastro. Verifique o nome digitado ou cadastre o cliente primeiro.");
    return;
  }

  document.getElementById("corCliente").value=decodificarEntidadesXml(cliente.nome || nome);
  document.getElementById("corEndereco").value=cliente.endereco || "";
  document.getElementById("corNumero").value=cliente.numero || "";
  document.getElementById("corComplemento").value=cliente.complemento || "";
  document.getElementById("corBairro").value=cliente.bairro || "";
  document.getElementById("corCep").value=formatarCepEtiqueta(cliente.cep || "");
  document.getElementById("corCidade").value=cliente.cidade || "";
  document.getElementById("corUf").value=(cliente.uf || "").toUpperCase();
  document.getElementById("corDocumento").value=cliente.cpf_cnpj || cliente.cnpj || cliente.cpf || "";

  atualizarCorreiosTudo();

  const possuiEndereco=!!(
    cliente.endereco || cliente.bairro || cliente.cep || cliente.cidade || cliente.uf
  );

  if(!possuiEndereco){
    alert("O cliente foi encontrado, mas ainda não possui endereço logístico cadastrado.");
  }else{
    mostrarAvisoEmail("Dados do cliente preenchidos com sucesso.",true);
  }
}

function carregarPrePostagemNoModuloCorreios(payload){
  if(!payload)return false;
  const set=(id,v)=>{const el=document.getElementById(id);if(el&&v!==undefined&&v!==null&&String(v)!=='')el.value=String(v);};
  set('corIdPrePostagem',payload.idPrePostagem);
  set('corRastreio',payload.codigoObjeto);
  set('corNumeroNF',payload.nf);
  set('corCliente',payload.cliente);
  set('corEndereco',payload.endereco);
  set('corNumero',payload.numero);
  set('corComplemento',payload.complemento);
  set('corBairro',payload.bairro);
  set('corCep',payload.cep);
  set('corCidade',payload.cidade);
  set('corUf',payload.uf);
  set('corDocumento',payload.documento);
  set('corPeso',payload.peso);
  const serv=String(payload.servico||payload.codigoServico||'').toUpperCase();
  const sel=document.getElementById('corServico');
  if(sel){
    if(serv.includes('SEDEX')||['03220','03158','03140','03204'].includes(String(payload.codigoServico)))sel.value='SEDEX';
    else if(serv.includes('PAC')||String(payload.codigoServico)==='03298')sel.value='PAC';
  }
  if(payload.idPrePostagem)statusCorreiosOficial('✅ Pré-postagem carregada do Painel de Coletas: '+payload.idPrePostagem,true);
  if(typeof atualizarCorreiosTudo==='function')atualizarCorreiosTudo();
  setTimeout(()=>verificarColetaAgendadaParaEtiquetaCorreios(true),40);
  return true;
}
function consumirPrePostagemCorreiosSalva(){
  try{
    const raw=localStorage.getItem('sofisticatto_prepostagem_correios_atual');
    if(!raw)return false;
    const p=JSON.parse(raw);
    if(!p?.idPrePostagem)return false;
    return carregarPrePostagemNoModuloCorreios(p);
  }catch{return false;}
}

function inicializarModuloCorreios(){
  preencherListaClientesCorreios();
  const data=document.getElementById("corData");
  if(data && !data.value) data.value=new Date().toISOString().slice(0,10);
  atualizarCorreiosValoresAjuste();
  atualizarCorreiosTudo();
  carregarHistoricoCorreios();
  consumirPrePostagemCorreiosSalva();

  // A assinatura, a logo e a biblioteca do QR podem carregar depois da abertura.
  setTimeout(atualizarCorreiosTudo,600);
}

function clonarElementoCorreiosParaImpressao(elemento){
  const clone=elemento.cloneNode(true);

  // Converte canvas em imagem para não desaparecer na impressão.
  const canvasesOriginais=elemento.querySelectorAll("canvas");
  const canvasesClone=clone.querySelectorAll("canvas");

  canvasesOriginais.forEach((canvas,indice)=>{
    const correspondente=canvasesClone[indice];
    if(!correspondente) return;

    try{
      const imagem=document.createElement("img");
      imagem.src=canvas.toDataURL("image/png");
      imagem.alt="QR Code";
      imagem.style.display="block";
      imagem.style.width="100%";
      imagem.style.height="100%";
      imagem.style.objectFit="contain";
      correspondente.replaceWith(imagem);
    }catch(erro){
      console.error("Erro ao preparar canvas para impressão:",erro);
    }
  });

  return clone;
}

function estilosImpressaoCorreios(tipo){
  const base=`
    *{box-sizing:border-box}
    html,body{
      margin:0!important;
      padding:0!important;
      background:#fff!important;
      color:#000!important;
      width:100%!important;
      min-height:100%!important;
      overflow:visible!important;
      -webkit-print-color-adjust:exact!important;
      print-color-adjust:exact!important;
    }
    body{
      display:block!important;
      visibility:visible!important;
    }
    body *{
      visibility:visible!important;
    }
    img,svg,canvas{
      visibility:visible!important;
      opacity:1!important;
    }
  `;

  if(tipo==="etiqueta"){
    return base+`
      @page{size:150mm 100mm;margin:0}
      body{width:150mm!important;height:100mm!important;min-height:100mm!important;}
      .correios-etiqueta{
        page-break-inside:avoid!important;
        break-inside:avoid!important;
        position:relative!important;
        display:block!important;
        width:150mm!important;
        height:100mm!important;
        min-width:150mm!important;
        min-height:100mm!important;
        max-width:150mm!important;
        max-height:100mm!important;
        margin:0!important;
        padding:0!important;
        overflow:hidden!important;
        background:#fff!important;
        color:#000!important;
        font-family:Arial,sans-serif!important;
        transform:none!important;
        box-shadow:none!important;
        border-radius:0!important;
      }
      .cor-logo{
        position:absolute!important;
        left:48mm!important;
        top:5mm!important;
        width:58mm!important;
        height:28mm!important;
        object-fit:contain!important;
      }
      /* Mesmo conjunto visual utilizado na aba Etiquetas. */
      .etiqueta-qr-texto{
        position:absolute!important;
        right:14mm!important;
        top:7mm!important;
        width:31mm!important;
        height:27mm!important;
        font-weight:900!important;
        color:#000!important;
        line-height:1!important;
        z-index:7!important;
        pointer-events:none!important;
      }
      .insta-vertical{
        position:absolute!important;
        left:0!important;
        top:0!important;
        width:6mm!important;
        font-size:4mm!important;
        line-height:1.08!important;
        text-align:center!important;
        letter-spacing:0!important;
      }
      .gram-horizontal{
        position:absolute!important;
        left:0!important;
        bottom:0!important;
        width:31mm!important;
        font-size:4mm!important;
        line-height:1!important;
        letter-spacing:1.05mm!important;
        text-align:left!important;
        white-space:nowrap!important;
      }
      .etiqueta-qr{
        position:absolute!important;
        right:16mm!important;
        top:8mm!important;
        width:22mm!important;
        height:22mm!important;
        overflow:hidden!important;
        background:#fff!important;
        z-index:6!important;
      }
      .etiqueta-qr img,.etiqueta-qr canvas{
        width:100%!important;
        height:100%!important;
        display:block!important;
        object-fit:contain!important;
      }
      .cor-destino{
        font-size:4.7mm!important;
        position:absolute!important;
        left:7mm!important;
        top:34mm!important;
        width:133mm!important;
        min-height:7mm!important;
        max-height:10mm!important;
        overflow:hidden!important;
        font-weight:900!important;
        line-height:1.08!important;
        white-space:normal!important;
        word-break:normal!important;
      }
      .cor-destino-label{
        font-weight:900!important;
        margin-right:1.5mm!important;
      }
      .cor-destino-nome{
        font-weight:900!important;
      }
      .cor-endereco{
        position:absolute!important;
        left:7mm!important;
        top:44mm!important;
        width:133mm!important;
        max-height:9mm!important;
        overflow:hidden!important;
        font-size:4.2mm!important;
        font-weight:700!important;
        line-height:1.04!important;
        white-space:normal!important;
        word-break:break-word!important;
      }
      .cor-bairro{
        position:absolute!important;
        left:7mm!important;
        top:54mm!important;
        width:133mm!important;
        max-height:6mm!important;
        overflow:hidden!important;
        font-size:4.2mm!important;
        font-weight:700!important;
        line-height:1.08!important;
        white-space:nowrap!important;
        text-overflow:ellipsis!important;
      }
      .cor-cidade{
        position:absolute!important;
        left:7mm!important;
        top:60mm!important;
        width:133mm!important;
        max-height:6mm!important;
        overflow:hidden!important;
        font-size:4.2mm!important;
        font-weight:700!important;
        line-height:1.05!important;
        white-space:nowrap!important;
        text-overflow:ellipsis!important;
      }
      .cor-rem-texto{
        position:absolute!important;
        left:8mm!important;
        top:34mm!important;
        width:87mm!important;
        max-height:43mm!important;
        font-size:6mm!important;
        line-height:1.45!important;
        overflow:hidden!important;
      }
      .cor-rem-label{font-size:4mm!important;font-weight:700!important}
      .cor-barcode-area{
        position:absolute!important;
        left:3mm!important;
        right:auto!important;
        bottom:3mm!important;
        width:57mm!important;
        height:17mm!important;
        display:flex!important;
        flex-direction:column!important;
        align-items:flex-start!important;
        justify-content:flex-end!important;
        background:#fff!important;
        z-index:6!important;
        overflow:visible!important;
      }
      .cor-barcode{
        position:static!important;
        display:block!important;
        width:54mm!important;
        height:10mm!important;
        max-width:54mm!important;
        max-height:10mm!important;
        margin:0!important;
        background:#fff!important;
        overflow:visible!important;
      }
      .cor-cep{
        font-size:3.8mm!important;
        position:static!important;
        width:54mm!important;
        margin-top:1mm!important;
        text-align:center!important;
        font-weight:900!important;
        line-height:1!important;
        white-space:nowrap!important;
      }
      .cor-servico{
        font-size:14mm!important;
        position:absolute!important;
        right:3mm!important;
        left:auto!important;
        bottom:8mm!important;
        width:auto!important;
        min-width:46mm!important;
        max-width:72mm!important;
        padding:0 1mm!important;
        text-align:right!important;
        font-weight:900!important;
        line-height:1!important;
        z-index:3!important;
        white-space:nowrap!important;
        overflow:visible!important;
      }
    `;
  }

  return base+`
    @page{size:A4 portrait;margin:8mm}
    body{width:210mm!important;min-height:297mm!important;}
    .correios-declaracao{
      page-break-inside:avoid!important;
      break-inside:avoid!important;
      display:block!important;
      width:194mm!important;
      max-width:194mm!important;
      min-height:281mm!important;
      margin:0 auto!important;
      padding:5mm!important;
      overflow:hidden!important;
      background:#fff!important;
      color:#000!important;
      font-family:Arial,sans-serif!important;
      box-shadow:none!important;
      border-radius:0!important;
      transform:none!important;
    }
    .correios-declaracao h1{
      text-align:center!important;
      border:2px solid #111!important;
      padding:8px!important;
      margin:0 0 6px!important;
      font-size:20px!important;
    }
    .cor-dec-duplo{
      display:grid!important;
      grid-template-columns:1fr 1fr!important;
    }
    .cor-dec-box{border:2px solid #111!important;padding:0!important}
    .cor-dec-box+.cor-dec-box{border-left:0!important}
    .cor-dec-titulo{
      text-align:center!important;
      font-weight:900!important;
      letter-spacing:4px!important;
      border-bottom:1px solid #111!important;
      padding:5px!important;
    }
    .cor-dec-linha{
      min-height:23px!important;
      border-bottom:1px solid #111!important;
      padding:5px!important;
    }
    .cor-dec-linha:last-child{border-bottom:0!important}
    .cor-dec-bens{
      width:100%!important;
      max-width:100%!important;
      table-layout:fixed!important;
      border-collapse:collapse!important;
      margin-top:6px!important;
    }
    .cor-dec-bens th,.cor-dec-bens td{
      border:1px solid #111!important;
      padding:3px 2px!important;
      height:24px!important;
      font-size:inherit!important;
      line-height:1.1!important;
      overflow:hidden!important;
      word-break:break-word!important;
      white-space:normal!important;
    }
    .cor-dec-bens th{text-align:center!important}
    .cor-dec-declaracao{
      border:2px solid #111!important;
      margin-top:6px!important;
      padding:10px!important;
      line-height:1.35!important;
      text-align:justify!important;
    }
    .cor-dec-assinatura{
      display:grid!important;
      grid-template-columns:1fr 1fr!important;
      gap:20px!important;
      margin-top:28px!important;
      align-items:start!important;
    }
    .cor-dec-data{text-align:left!important;padding-top:2px!important}
    .cor-dec-assinar{text-align:center!important}
    .cor-dec-linha-assinatura{
      border-top:1px solid #111!important;
      width:100%!important;
      margin-bottom:4px!important;
    }
    .cor-dec-texto-assinatura{
      font-size:9px!important;
      line-height:1.2!important;
    }
  `;
}

async function esperarImagensCorreios(container){
  const imagens=Array.from(container.querySelectorAll("img"));
  await Promise.all(imagens.map(imagem=>{
    if(imagem.complete && imagem.naturalWidth>0) return Promise.resolve();

    return new Promise(resolve=>{
      const finalizar=()=>resolve();
      imagem.addEventListener("load",finalizar,{once:true});
      imagem.addEventListener("error",finalizar,{once:true});
      setTimeout(finalizar,3000);
    });
  }));
}

async function abrirJanelaImpressaoCorreios(elemento,tipo,titulo){
  const janela=window.open("","_blank","width=1050,height=780");
  if(!janela){
    alert("Permita pop-ups para imprimir.");
    return;
  }

  const clone=clonarElementoCorreiosParaImpressao(elemento);
  const css=estilosImpressaoCorreios(tipo);

  janela.document.open();
  janela.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${titulo}</title>
  <style>${css}</style>
</head>
<body></body>
</html>`);
  janela.document.close();

  janela.document.body.appendChild(janela.document.importNode(clone,true));

  await esperarImagensCorreios(janela.document.body);
  await new Promise(resolve=>{
    janela.requestAnimationFrame(()=>{
      janela.requestAnimationFrame(()=>{
        setTimeout(resolve,900);
      });
    });
  });

  janela.focus();
  janela.print();
}

async function imprimirEtiquetaCorreios(tipo){
  await atualizarCorreiosTudo();

  const id=tipo==="destino" ? "corEtiquetaDestino" : "corEtiquetaRemetente";
  const elemento=document.getElementById(id);

  if(!elemento){
    alert("Não foi possível localizar a etiqueta para impressão.");
    return;
  }

  await abrirJanelaImpressaoCorreios(
    elemento,
    "etiqueta",
    tipo==="destino" ? "Etiqueta do Destinatário" : "Etiqueta do Remetente"
  );
}

async function imprimirDeclaracaoCorreios(){
  await atualizarCorreiosTudo();

  const elemento=document.getElementById("corDeclaracao");
  if(!elemento){
    alert("Não foi possível localizar a Declaração de Conteúdo.");
    return;
  }

  const declaracaoParaImprimir=elemento.cloneNode(true);
  const tamanhoAtual=Math.max(
    7,
    10 + Number(correiosAjustesTamanho.declaracao || 0)
  );

  declaracaoParaImprimir.style.fontSize=`${tamanhoAtual}px`;

  declaracaoParaImprimir.querySelectorAll(
    ".cor-dec-bens th,.cor-dec-bens td,.cor-dec-linha,.cor-dec-declaracao,.cor-dec-data,.cor-dec-texto-assinatura"
  ).forEach(item=>{
    item.style.fontSize="inherit";
  });

  await abrirJanelaImpressaoCorreios(
    declaracaoParaImprimir,
    "declaracao",
    "Declaração de Conteúdo"
  );
}

async function imprimirPacoteCorreios(){
  await imprimirEtiquetaCorreios("destino");
  await new Promise(resolve=>setTimeout(resolve,700));
  await imprimirEtiquetaCorreios("remetente");
  await new Promise(resolve=>setTimeout(resolve,700));
  await imprimirDeclaracaoCorreios();
}

async function salvarEnvioCorreios(){
  if(!bancoPronto()) return;
  const d=dadosCorreios();
  if(!d.cliente || !d.endereco || !d.cep || !d.cidade || !d.uf){
    alert("Preencha cliente, endereço, CEP, cidade e UF.");
    return;
  }
  const resposta=await banco.from("correios_envios").insert([{
    cliente_nome:d.cliente,endereco:d.endereco,numero:d.numero,complemento:d.complemento,
    bairro:d.bairro,cep:d.cep,cidade:d.cidade,uf:d.uf,cpf_cnpj:d.documento,
    servico:d.servico,data_postagem:d.data_postagem,peso_kg:d.peso ? Number(String(d.peso).replace(",",".")) : null,
    codigo_rastreio:d.rastreio,conteudo:d.conteudo,quantidade:d.quantidade,
    valor_declarado:d.valor_declarado ? Number(String(d.valor_declarado).replace(".","").replace(",",".")) : null,
    criado_por:usuarioAtual?.username || null
  }]).select().single();
  if(resposta.error){alert("Erro ao salvar postagem: "+resposta.error.message);return;}
  mostrarAvisoEmail("Postagem dos Correios salva com sucesso.",true);
  carregarHistoricoCorreios();
}

async function carregarHistoricoCorreios(){
  if(!bancoPronto()) return;
  const resposta=await banco.from("correios_envios").select("*").order("created_at",{ascending:false}).limit(200);
  if(resposta.error){console.error(resposta.error);return;}
  correiosHistorico=resposta.data || [];
  const tbody=document.getElementById("corTabelaHistorico");
  if(!tbody) return;
  tbody.innerHTML=correiosHistorico.length ? correiosHistorico.map(item=>`
    <tr>
      <td>${formatarDataHoraEmail(item.data_postagem || item.created_at)}</td>
      <td>${escaparHtmlEmail(item.cliente_nome || "")}</td>
      <td>${escaparHtmlEmail(item.cep || "")}</td>
      <td>${escaparHtmlEmail(item.servico || "")}</td>
      <td>${item.peso_kg ?? ""}</td>
      <td>${escaparHtmlEmail(item.codigo_rastreio || "")}</td>
      <td>
        <button class="btn azul" onclick="reutilizarEnvioCorreios('${item.id}')">Usar</button>
        <button class="btn vermelho" onclick="excluirEnvioCorreios('${item.id}')">Excluir</button>
      </td>
    </tr>`).join("") : '<tr><td colspan="7">Nenhuma postagem salva.</td></tr>';
}

function reutilizarEnvioCorreios(id){
  const item=correiosHistorico.find(reg=>reg.id===id);
  if(!item) return;
  const mapa={
    corCliente:item.cliente_nome,corEndereco:item.endereco,corNumero:item.numero,
    corComplemento:item.complemento,corBairro:item.bairro,corCep:item.cep,
    corCidade:item.cidade,corUf:item.uf,corDocumento:item.cpf_cnpj,
    corServico:item.servico,corData:item.data_postagem,corPeso:item.peso_kg,
    corRastreio:item.codigo_rastreio
  };
  Object.entries(mapa).forEach(([idCampo,valor])=>{const el=document.getElementById(idCampo);if(el)el.value=valor ?? "";});
  correiosItens=[{
    id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    conteudo:item.conteudo || "COSMÉTICOS",
    quantidade:Number(item.quantidade || 1),
    valor:item.valor_declarado ? Number(item.valor_declarado).toLocaleString("pt-BR",{minimumFractionDigits:2}) : ""
  }];
  montarItensCorreios();
  atualizarCorreiosTudo();
  window.scrollTo({top:0,behavior:"smooth"});
}

async function excluirEnvioCorreios(id){
  if(!confirm("Excluir esta postagem do histórico?")) return;
  const resposta=await banco.from("correios_envios").delete().eq("id",id);
  if(resposta.error){alert(resposta.error.message);return;}
  carregarHistoricoCorreios();
}

function limparCorreios(){
  ["corCliente","corEndereco","corNumero","corComplemento","corBairro","corCep","corCidade","corUf",
   "corDocumento","corPeso","corRastreio","corValor"].forEach(id=>{const el=document.getElementById(id);if(el)el.value="";});
  document.getElementById("corServico").value="PAC";
  correiosItens=[{id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),conteudo:"COSMÉTICOS",quantidade:1,valor:""}];
  montarItensCorreios();
  document.getElementById("corData").value=new Date().toISOString().slice(0,10);
  atualizarCorreiosTudo();
}

function selecionarModoEmail(modo){
 if(!Object.prototype.hasOwnProperty.call(EMAIL_MODOS_V480,modo))return;
 emailModoAtual=modo;
 Object.values(EMAIL_MODOS_V480).forEach(item=>document.getElementById(item.id)?.classList.remove("ativo"));
 document.getElementById(EMAIL_MODOS_V480[modo].id)?.classList.add("ativo");
 const campo=document.getElementById("emailMensagemPrincipal");
 if(campo)campo.value=mensagemPadraoModoEmail();
 atualizarPreviaMensagemEmail();
 prepararEnviosEmail();
}

async function carregarVendedorasEmail(){
  if(!garantirFinanceiroEmail()) return;
  const resposta = await banco.from("email_vendedoras").select("*").order("nome",{ascending:true});
  if(resposta.error){
    console.error("Erro ao carregar vendedoras:", resposta.error);
    return;
  }
  emailVendedoras = resposta.data || [];
  montarTabelaVendedorasEmail();
  montarSelectVendedorasEmail();
  if(typeof preencherSelectVendedoraImportacao==="function") preencherSelectVendedoraImportacao();
  configurarCadastroClientesPorPerfil();
  atualizarRemetenteAtualEmail();
}

function montarTabelaVendedorasEmail(){
  const tabela = document.getElementById("emailTabelaVendedoras");
  if(!tabela) return;
  tabela.innerHTML = emailVendedoras.length ? emailVendedoras.map(item => `
    <tr>
      <td>${escaparHtmlEmail(item.nome)}</td>
      <td>${escaparHtmlEmail(item.email)}</td>
      <td>${escaparHtmlEmail(item.whatsapp || "")}</td>
      <td>
        <button class="btn azul" onclick="editarVendedoraEmail('${item.id}')">Editar</button>
        <button class="btn vermelho" onclick="excluirVendedoraEmail('${item.id}')">Excluir</button>
      </td>
    </tr>`).join("") : `<tr><td colspan="4">Nenhuma vendedora cadastrada.</td></tr>`;
}

function montarSelectVendedorasEmail(){
  const select = document.getElementById("emailClienteVendedora");
  if(!select) return;
  const atual = select.value;
  select.innerHTML = `<option value="">Selecione a vendedora</option>` + emailVendedoras.map(item =>
    `<option value="${item.id}">${escaparHtmlEmail(item.nome)}</option>`
  ).join("");
  if(emailVendedoras.some(item => item.id === atual)) select.value = atual;
  atualizarEmailVendedoraAutomatico();
}

function atualizarEmailVendedoraAutomatico(){
  const item = emailVendedoras.find(v => v.id === document.getElementById("emailClienteVendedora").value);
  document.getElementById("emailVendedoraAutomatico").value = item?.email || "";
}

async function salvarVendedoraEmail(){
  if(!garantirFinanceiroEmail()) return;
  const id = document.getElementById("emailVendedoraId").value;
  const nome = document.getElementById("emailVendedoraNome").value.trim();
  const email = document.getElementById("emailVendedoraEmail").value.trim();
  const whatsapp = document.getElementById("emailVendedoraWhatsapp").value.trim();

  if(!nome){ alert("Informe o nome da vendedora."); return; }

  const dados = {nome,email,whatsapp,atualizado_em:new Date().toISOString()};
  const resposta = id
    ? await banco.from("email_vendedoras").update(dados).eq("id",id)
    : await banco.from("email_vendedoras").insert([{...dados,criado_por:usuarioLogado.login}]);

  if(resposta.error){ alert("Erro ao salvar vendedora: " + resposta.error.message); return; }
  cancelarEdicaoVendedoraEmail();
  await carregarVendedorasEmail();
  await carregarClientesEmail();
}

function editarVendedoraEmail(id){
  if(!garantirFinanceiroEmail()) return;
  const item = emailVendedoras.find(v => v.id === id);
  if(!item) return;
  document.getElementById("emailVendedoraId").value = item.id;
  document.getElementById("emailVendedoraNome").value = item.nome || "";
  document.getElementById("emailVendedoraEmail").value = item.email || "";
  document.getElementById("emailVendedoraWhatsapp").value = item.whatsapp || "";
  document.getElementById("emailCancelarVendedora").style.display = "inline-block";
  mostrarAbaEmail("vendedoras");
}

function cancelarEdicaoVendedoraEmail(){
  document.getElementById("emailVendedoraId").value = "";
  document.getElementById("emailVendedoraNome").value = "";
  document.getElementById("emailVendedoraEmail").value = "";
  document.getElementById("emailVendedoraWhatsapp").value = "";
  document.getElementById("emailCancelarVendedora").style.display = "none";
}

async function excluirVendedoraEmail(id){
  if(!garantirFinanceiroEmail() || !confirm("Excluir esta vendedora?")) return;
  const resposta = await banco.from("email_vendedoras").delete().eq("id",id);
  if(resposta.error){
    alert("Não foi possível excluir. Verifique se existem clientes vinculados a esta vendedora.");
    return;
  }
  await carregarVendedorasEmail();
}

async function carregarClientesEmail(){
  if(!garantirFinanceiroEmail()) return;

  const tamanhoPagina=1000;
  let inicio=0;
  let todos=[];

  while(true){
    const resposta=await banco
      .from("email_clientes")
      .select("*")
      .order("nome",{ascending:true})
      .range(inicio,inicio+tamanhoPagina-1);

    if(resposta.error){
      console.error("Erro ao carregar clientes de e-mail:",resposta.error);
      mostrarBalaoSistema?.(
        "Erro ao carregar clientes",
        resposta.error.message || "Não foi possível buscar a lista completa."
      );
      return;
    }

    const pagina=resposta.data || [];
    todos.push(...pagina);

    if(pagina.length<tamanhoPagina) break;

    inicio+=tamanhoPagina;

    // Evita uma consulta infinita em caso de resposta inesperada.
    if(inicio>=100000) break;
  }

  // Remove IDs repetidos caso um registro seja alterado durante a paginação.
  const porId=new Map();
  todos.forEach(cliente=>porId.set(String(cliente.id),cliente));

  emailClientes=[...porId.values()].sort((a,b)=>
    String(a.nome||"").localeCompare(String(b.nome||""),"pt-BR")
  );
  if(usuarioEhVendedoraRastreio()){
    const idsPermitidos=idsVendedoraUsuario();
    emailClientes=emailClientes.filter(c=>idsPermitidos.has(String(c.vendedora_id||"")));
  }

  montarTabelaClientesEmail();

  if(typeof montarClientesFrete==="function"){
    montarClientesFrete();
  }

  prepararEnviosEmail();

  const contador=document.getElementById("freteClientesCarregados");
  if(contador){
    contador.textContent=`${emailClientes.length.toLocaleString("pt-BR")} clientes disponíveis`;
  }
}

function montarTabelaClientesEmail(lista = emailClientes){
  const tabela = document.getElementById("emailTabelaClientes");
  if(!tabela) return;

  tabela.innerHTML = lista.length ? lista.map(item => {
    const vendedora = emailVendedoras.find(v => v.id === item.vendedora_id);
    return `<tr>
      <td>${escaparHtmlEmail(item.nome)}</td>
      <td>${escaparHtmlEmail(item.cpf_cnpj || "")}</td>
      <td>${(item.emails || []).map(escaparHtmlEmail).join("<br>")}</td>
      <td>${escaparHtmlEmail([item.cidade,item.uf].filter(Boolean).join("/"))}</td>
      <td>${escaparHtmlEmail(vendedora?.nome || "")}</td>
      <td>${escaparHtmlEmail(vendedora?.email || "")}</td>
      <td>
        <button class="btn azul" onclick="editarClienteEmail('${item.id}')">Editar</button>
        <button class="btn vermelho" onclick="excluirClienteEmail('${item.id}')">Excluir</button>
      </td>
    </tr>`;
  }).join("") : `<tr><td colspan="7">Nenhum cliente encontrado.</td></tr>`;
}

function filtrarTabelaClientesEmail(){
  const busca = normalizarNomeEmail(document.getElementById("emailBuscaCliente")?.value || "");

  if(!busca){
    montarTabelaClientesEmail(emailClientes);
    return;
  }

  const filtrados = emailClientes.filter(item => {
    const vendedora = emailVendedoras.find(v => v.id === item.vendedora_id);
    const texto = [
      item.nome,
      item.cpf_cnpj || "",
      ...(item.emails || []),
      item.endereco || "",
      item.numero || "",
      item.complemento || "",
      item.bairro || "",
      item.cep || "",
      item.cidade || "",
      item.uf || "",
      item.transportadora_preferencial || "",
      item.observacao_logistica || "",
      vendedora?.nome || "",
      vendedora?.email || ""
    ].join(" ");

    return normalizarNomeEmail(texto).includes(busca);
  });

  montarTabelaClientesEmail(filtrados);
}

function limparBuscaClienteEmail(){
  const campo = document.getElementById("emailBuscaCliente");
  if(campo) campo.value = "";
  montarTabelaClientesEmail(emailClientes);
}

async function salvarClienteEmail(){
  if(!garantirFinanceiroEmail()) return;
  const id = document.getElementById("emailClienteId").value;
  const nome = document.getElementById("emailClienteNome").value.trim();
  const cpf_cnpj = document.getElementById("emailClienteCpfCnpj")?.value.trim() || "";
  const emails = separarEmailsEmail(document.getElementById("emailClienteEmails").value);
  let vendedora_id = document.getElementById("emailClienteVendedora").value;
  if(usuarioEhVendedoraRastreio()) vendedora_id=String(usuarioLogado?.vendedora_id||"");

  if(!nome || !vendedora_id){
    alert("Preencha o nome e selecione a vendedora. O e-mail do cliente pode ficar vazio.");
    return;
  }

  const endereco = document.getElementById("emailClienteEndereco")?.value.trim() || "";
  const numero = document.getElementById("emailClienteNumero")?.value.trim() || "";
  const complemento = document.getElementById("emailClienteComplemento")?.value.trim() || "";
  const bairro = document.getElementById("emailClienteBairro")?.value.trim() || "";
  const cep = document.getElementById("emailClienteCep")?.value.trim() || "";
  const cidade = document.getElementById("emailClienteCidade")?.value.trim() || "";
  const uf = document.getElementById("emailClienteUf")?.value.trim().toUpperCase() || "";
  const transportadora_preferencial = document.getElementById("emailClienteTransportadora")?.value.trim() || "";
  const observacao_logistica = document.getElementById("emailClienteObservacaoLogistica")?.value.trim() || "";

  const dados = {
    nome,cpf_cnpj,emails,vendedora_id,...EnderecoV524.separar(endereco,numero),complemento,bairro,cep,cidade,uf,
    transportadora_preferencial,observacao_logistica,
    ativo:true,atualizado_em:new Date().toISOString()
  };
  const resposta = id
    ? await banco.from("email_clientes").update(dados).eq("id",id)
    : await banco.from("email_clientes").insert([{...dados,criado_por:usuarioLogado.login}]);

  if(resposta.error){ alert("Erro ao salvar cliente: " + resposta.error.message); return; }
  cancelarEdicaoClienteEmail();
  await carregarClientesEmail();
}

function editarClienteEmail(id){
  if(!garantirFinanceiroEmail()) return;
  const item = emailClientes.find(c => c.id === id);
  if(!item) return;
  if(usuarioEhVendedoraRastreio() && !idsVendedoraUsuario().has(String(item.vendedora_id||""))){
    alert("Você só pode editar clientes vinculados à sua vendedora.");
    return;
  }
  document.getElementById("emailClienteId").value = item.id;
  document.getElementById("emailClienteNome").value = item.nome || "";
  document.getElementById("emailClienteCpfCnpj").value = item.cpf_cnpj || "";
  document.getElementById("emailClienteEmails").value = (item.emails || []).join("; ");
  document.getElementById("emailClienteEndereco").value = item.endereco || "";
  document.getElementById("emailClienteNumero").value = item.numero || "";
  document.getElementById("emailClienteComplemento").value = item.complemento || "";
  document.getElementById("emailClienteBairro").value = item.bairro || "";
  document.getElementById("emailClienteCep").value = item.cep || "";
  document.getElementById("emailClienteCidade").value = item.cidade || "";
  document.getElementById("emailClienteUf").value = item.uf || "";
  document.getElementById("emailClienteTransportadora").value = item.transportadora_preferencial || "";
  document.getElementById("emailClienteObservacaoLogistica").value = item.observacao_logistica || "";
  document.getElementById("emailClienteVendedora").value = item.vendedora_id || "";
  atualizarEmailVendedoraAutomatico();
  document.getElementById("emailCancelarCliente").style.display = "inline-block";
  mostrarAbaEmail("clientes");
}

function cancelarEdicaoClienteEmail(){
  document.getElementById("emailClienteId").value = "";
  document.getElementById("emailClienteNome").value = "";
  document.getElementById("emailClienteCpfCnpj").value = "";
  document.getElementById("emailClienteEmails").value = "";
  ["emailClienteEndereco","emailClienteNumero","emailClienteComplemento","emailClienteBairro",
   "emailClienteCep","emailClienteCidade","emailClienteUf","emailClienteTransportadora",
   "emailClienteObservacaoLogistica"].forEach(id=>{
    const campo=document.getElementById(id);
    if(campo) campo.value="";
  });
  document.getElementById("emailClienteVendedora").value = "";
  document.getElementById("emailVendedoraAutomatico").value = "";
  document.getElementById("emailCancelarCliente").style.display = "none";
}

async function excluirClienteEmail(id){
  if(!garantirFinanceiroEmail() || !confirm("Excluir este cliente?")) return;
  const resposta = await banco.from("email_clientes").delete().eq("id",id);
  if(resposta.error){ alert("Erro ao excluir cliente: " + resposta.error.message); return; }
  await carregarClientesEmail();
}


async function carregarAssinaturasEmail(){
  if(!garantirFinanceiroEmail() || !banco) return;
  const resposta = await banco.from("email_assinaturas").select("*").order("created_at",{ascending:true});
  if(resposta.error){ console.error("Erro ao carregar assinaturas:",resposta.error); return; }
  emailAssinaturas = resposta.data || [];
  emailAssinaturaAtiva = emailAssinaturas.find(item => item.ativo) || emailAssinaturas[0] || null;
  montarTabelaAssinaturasEmail();
  if(emailAssinaturaAtiva && !document.getElementById("emailAssinaturaId").value){ preencherFormularioAssinatura(emailAssinaturaAtiva); }
  atualizarPreviaAssinatura();
}

function preencherFormularioAssinatura(item){
  document.getElementById("emailAssinaturaId").value=item?.id||"";
  document.getElementById("emailAssinaturaNome").value=item?.nome_remetente||"";
  document.getElementById("emailAssinaturaSetor").value=item?.setor||"";
  document.getElementById("emailAssinaturaTelefone1").value=item?.telefone_1||"";
  document.getElementById("emailAssinaturaTelefone2").value=item?.telefone_2||"";
  document.getElementById("emailAssinaturaWhatsapp").value=item?.whatsapp||"";
  document.getElementById("emailAssinaturaEmail").value=item?.email_exibido||"";
  document.getElementById("emailAssinaturaSite").value=item?.site||"";
  emailLogoTemporariaDataUrl=item?.logo_url||"";
  const img=document.getElementById("emailLogoAtual");
  if(emailLogoTemporariaDataUrl){img.src=emailLogoTemporariaDataUrl;img.style.display="block"}else{img.style.display="none"}
  atualizarPreviaAssinatura();
}

function previsualizarLogoAssinatura(evento){
  const arquivo=evento.target.files?.[0]; if(!arquivo)return;
  if(arquivo.size>2*1024*1024){alert("A logo deve ter no máximo 2 MB.");evento.target.value="";return;}
  const leitor=new FileReader(); leitor.onload=()=>{emailLogoTemporariaDataUrl=String(leitor.result);const img=document.getElementById("emailLogoAtual");img.src=emailLogoTemporariaDataUrl;img.style.display="block";atualizarPreviaAssinatura()}; leitor.readAsDataURL(arquivo);
}

async function enviarLogoAssinaturaStorage(){
  const arquivo=document.getElementById("emailAssinaturaLogo").files?.[0];
  if(!arquivo) return emailLogoTemporariaDataUrl || null;
  const extensao=(arquivo.name.split(".").pop()||"png").toLowerCase();
  const caminho=`assinatura/logo-${Date.now()}.${extensao}`;
  const envio=await banco.storage.from("email-assinaturas").upload(caminho,arquivo,{upsert:false,contentType:arquivo.type});
  if(envio.error) throw new Error("Erro ao enviar logo: "+envio.error.message);
  return banco.storage.from("email-assinaturas").getPublicUrl(caminho).data.publicUrl.replace(SUPABASE_URL,bancoFinanceiroOrigem);
}

function dadosFormularioAssinatura(){return{
  nome_remetente:document.getElementById("emailAssinaturaNome").value.trim(),setor:document.getElementById("emailAssinaturaSetor").value.trim(),telefone_1:document.getElementById("emailAssinaturaTelefone1").value.trim(),telefone_2:document.getElementById("emailAssinaturaTelefone2").value.trim(),whatsapp:document.getElementById("emailAssinaturaWhatsapp").value.trim(),email_exibido:document.getElementById("emailAssinaturaEmail").value.trim(),site:document.getElementById("emailAssinaturaSite").value.trim()};}

async function salvarAssinaturaEmail(){
  if(!garantirFinanceiroEmail())return;
  const id=document.getElementById("emailAssinaturaId").value; const dados=dadosFormularioAssinatura();
  if(!dados.nome_remetente){alert("Informe o nome de quem está enviando.");return;}
  try{
    dados.logo_url=await enviarLogoAssinaturaStorage(); dados.atualizado_em=new Date().toISOString();
    if(!emailAssinaturas.length) dados.ativo=true;
    const resposta=id?await banco.from("email_assinaturas").update(dados).eq("id",id):await banco.from("email_assinaturas").insert([{...dados,ativo:!emailAssinaturas.length,criado_por:usuarioLogado.login}]);
    if(resposta.error)throw resposta.error;
    alert("Assinatura salva com sucesso."); cancelarEdicaoAssinaturaEmail(); await carregarAssinaturasEmail();
  }catch(erro){alert("Erro ao salvar assinatura: "+(erro.message||erro));}
}

function montarTabelaAssinaturasEmail(){
  const tabela=document.getElementById("emailTabelaAssinaturas");if(!tabela)return;
  tabela.innerHTML=emailAssinaturas.length?emailAssinaturas.map(item=>`<tr><td>${item.ativo?'<span class="status finalizado">Ativa</span>':'—'}</td><td>${escaparHtmlEmail(item.nome_remetente||"")}</td><td>${escaparHtmlEmail(item.setor||"")}</td><td>${[item.telefone_1,item.telefone_2,item.whatsapp].filter(Boolean).map(escaparHtmlEmail).join("<br>")}</td><td>${!item.ativo?`<button class="btn verde" onclick="ativarAssinaturaEmail('${item.id}')">Ativar</button>`:""}<button class="btn azul" onclick="editarAssinaturaEmail('${item.id}')">Editar</button><button class="btn vermelho" onclick="excluirAssinaturaEmail('${item.id}')">Excluir</button></td></tr>`).join(""):'<tr><td colspan="5">Nenhuma assinatura cadastrada.</td></tr>';
}

async function ativarAssinaturaEmail(id){if(!garantirFinanceiroEmail())return;await banco.from("email_assinaturas").update({ativo:false}).neq("id",id);const r=await banco.from("email_assinaturas").update({ativo:true}).eq("id",id);if(r.error)alert(r.error.message);await carregarAssinaturasEmail();}
function editarAssinaturaEmail(id){const item=emailAssinaturas.find(x=>x.id===id);if(!item)return;preencherFormularioAssinatura(item);document.getElementById("emailCancelarAssinatura").style.display="inline-block";mostrarAbaEmail("assinaturas")}
async function excluirAssinaturaEmail(id){if(!confirm("Excluir esta assinatura?"))return;const item=emailAssinaturas.find(x=>x.id===id);if(item?.ativo){alert("Ative outra assinatura antes de excluir esta.");return;}const r=await banco.from("email_assinaturas").delete().eq("id",id);if(r.error)alert(r.error.message);await carregarAssinaturasEmail()}
function cancelarEdicaoAssinaturaEmail(){document.getElementById("emailAssinaturaId").value="";["emailAssinaturaNome","emailAssinaturaSetor","emailAssinaturaTelefone1","emailAssinaturaTelefone2","emailAssinaturaWhatsapp","emailAssinaturaEmail","emailAssinaturaSite"].forEach(id=>document.getElementById(id).value="");document.getElementById("emailAssinaturaLogo").value="";emailLogoTemporariaDataUrl="";document.getElementById("emailLogoAtual").style.display="none";document.getElementById("emailCancelarAssinatura").style.display="none";atualizarPreviaAssinatura()}

function assinaturaFormularioOuAtiva(){const d=dadosFormularioAssinatura();return{...emailAssinaturaAtiva,...d,logo_url:emailLogoTemporariaDataUrl||emailAssinaturaAtiva?.logo_url||""}}
function htmlAssinaturaEmail(assinatura=emailAssinaturaAtiva){if(!assinatura)return"";const linha=v=>v?`<div style="line-height:1.5;color:#222;">${escaparHtmlEmail(v)}</div>`:"";return`<div style="margin-top:28px;font-family:Arial,sans-serif;color:#222;">${assinatura.logo_url?`<img src="${escaparHtmlEmail(assinatura.logo_url)}" alt="Sofisticatto Cosméticos" style="display:block;max-width:220px;max-height:110px;object-fit:contain;margin:0 0 22px 0;">`:""}<div style="font-size:20px;font-weight:700;color:#111;">${escaparHtmlEmail(assinatura.nome_remetente||"")}</div>${assinatura.setor?`<div style="margin:3px 0 9px;color:#222;">${escaparHtmlEmail(assinatura.setor)}</div>`:""}${linha(assinatura.telefone_1)}${linha(assinatura.telefone_2)}${assinatura.whatsapp?linha("WhatsApp: "+assinatura.whatsapp):""}${linha(assinatura.email_exibido)}${linha(assinatura.site)}</div>`}
function montarHtmlCompletoEmail(corpo){
  const linhas = String(corpo || "").split("\n");
  const saudacao = linhas.shift() || obterSaudacaoAutomaticaEmail();
  const agradecimento = linhas.pop() || "Obrigado.";
  const mensagem = linhas.join("\n").trim();

  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;line-height:1.45;">
    <div style="margin:0 0 10px 0;">${escaparHtmlEmail(saudacao)}</div>
    <div style="margin:0 0 10px 0;white-space:pre-line;">${escaparHtmlEmail(mensagem)}</div>
    <div style="margin:0;">${escaparHtmlEmail(agradecimento)}</div>
    ${htmlAssinaturaEmail()}
  </div>`;
}
function atualizarPreviaAssinatura(){const box=document.getElementById("emailPreviaAssinatura");if(!box)return;box.innerHTML=`<div style="margin-bottom:22px;">Bom dia!<br><br>Segue em anexo Boleto, por favor, confirmar o recebimento deste.<br><br>Obrigado.</div>${htmlAssinaturaEmail(assinaturaFormularioOuAtiva())||'<div style="color:#999;">Preencha os dados para visualizar a assinatura.</div>'}`}

function chaveArquivoEmail(arquivo){
  return `${normalizarNomeEmail(arquivo.name)}_${arquivo.size}_${arquivo.lastModified || 0}`;
}

function adicionarArquivosEmail(novosArquivos){
  const mapa = new Map();

  emailArquivosSelecionados.forEach(arquivo => {
    mapa.set(chaveArquivoEmail(arquivo),arquivo);
  });

  [...novosArquivos].forEach(arquivo => {
    mapa.set(chaveArquivoEmail(arquivo),arquivo);
  });

  emailArquivosSelecionados = [...mapa.values()];
  prepararEnviosEmail();
}

// V324 — identificação inteligente + conferência/edição na Prévia dos envios.
function emailNomeComparacaoV324(v){
  return normalizarNomeEmail(v||"")
    .replace(/\b(ltda|me|eireli|epp|sa|s a|comercio|comercial)\b/g," ")
    .replace(/\s+/g," ").trim();
}
function emailDiceV324(a,b){
  a=emailNomeComparacaoV324(a); b=emailNomeComparacaoV324(b);
  if(!a||!b)return 0;if(a===b)return 1;
  const bg=x=>{const m=new Map();for(let i=0;i<x.length-1;i++){const z=x.slice(i,i+2);m.set(z,(m.get(z)||0)+1)}return m};
  const A=bg(a),B=bg(b);let inter=0,total=0;
  A.forEach(v=>total+=v);B.forEach(v=>total+=v);
  A.forEach((v,k)=>inter+=Math.min(v,B.get(k)||0));
  return total?2*inter/total:0;
}
function emailAliasV324(){
  try{return JSON.parse(localStorage.getItem("sof_email_alias_cliente_v324")||"{}")||{}}catch{return{}}
}
function emailSalvarAliasV324(nome,id){
  try{const m=emailAliasV324();m[normalizarNomeEmail(nome)]=String(id);localStorage.setItem("sof_email_alias_cliente_v324",JSON.stringify(m))}catch{}
}
function localizarClienteInteligenteEmailV324(nome){
  const ativos=emailClientes.filter(c=>c.ativo!==false);
  const alias=emailAliasV324()[normalizarNomeEmail(nome)];
  if(alias){const c=ativos.find(x=>String(x.id)===String(alias));if(c)return {cliente:c,score:1,fonte:"confirmado"};}
  const exato=ativos.find(c=>normalizarNomeEmail(c.nome)===normalizarNomeEmail(nome));
  if(exato)return {cliente:exato,score:1,fonte:"exato"};
  const rank=ativos.map(c=>({cliente:c,score:emailDiceV324(nome,c.nome)})).sort((a,b)=>b.score-a.score);
  if(rank[0]&&rank[0].score>=0.88&&(rank[0].score-(rank[1]?.score||0))>=0.06)return {...rank[0],fonte:"provavel"};
  return {cliente:null,score:rank[0]?.score||0,fonte:"nao_confirmado"};
}
function atualizarItemEnvioV324(item,cliente){
  item.cliente=cliente||null;
  item.vendedora=cliente?emailVendedoras.find(v=>String(v.id)===String(cliente.vendedora_id)):null;
  item.para=(cliente?.emails||[]).length?[...(cliente.emails||[])]:item.vendedora?.email?[item.vendedora.email]:[];
  item.cc=(cliente?.emails||[]).length&&item.vendedora?.email?[item.vendedora.email]:[];
  item.somenteVendedora=!!cliente&&!(cliente.emails||[]).length&&!!item.vendedora?.email;
  item.status=cliente&&((cliente.emails||[]).length||item.vendedora?.email)&&(!usuarioEhComercialRastreio()||!!emailRemetenteUsuario())?"pronto":"pendente";
}
function prepararEnviosEmail(){
  const tabela=document.getElementById("emailTabelaPrevia");if(!tabela)return;
  atualizarRemetenteAtualEmail();
  const arquivosValidos=emailArquivosSelecionados.filter(arquivoCompativelModoEmail),grupos=new Map();
  arquivosValidos.forEach(arquivo=>{const nome=nomeClienteDoArquivoEmail(arquivo),chave=normalizarNomeEmail(nome);if(!grupos.has(chave))grupos.set(chave,{nome,arquivos:[]});grupos.get(chave).arquivos.push(arquivo)});
  emailEnviosPreparados=[...grupos.values()].map(grupo=>{
    const achado=localizarClienteInteligenteEmailV324(grupo.nome),cliente=achado.cliente;
    const item={clienteNome:grupo.nome,cliente:null,vendedora:null,para:[],cc:[],assunto:grupo.nome,corpo:textoCorpoEmail(),arquivos:grupo.arquivos,status:"pendente",somenteVendedora:false,identificacaoFonte:achado.fonte,identificacaoScore:achado.score};
    atualizarItemEnvioV324(item,cliente);return item;
  });
  document.getElementById("emailQtdSelecionados").innerHTML=emailArquivosSelecionados.length+" arquivo(s)";
  document.getElementById("emailKpiArquivos").innerHTML=arquivosValidos.length;
  document.getElementById("emailKpiClientes").innerHTML=emailEnviosPreparados.length;
  document.getElementById("emailKpiProntos").innerHTML=emailEnviosPreparados.filter(i=>i.status==="pronto").length;
  document.getElementById("emailKpiPendentes").innerHTML=emailEnviosPreparados.filter(i=>i.status!=="pronto").length;
  tabela.innerHTML=emailEnviosPreparados.length?emailEnviosPreparados.map((item,indice)=>{
    const cpf=item.cliente?.cpf_cnpj||"—";
    const ident=item.cliente?(item.identificacaoFonte==="provavel"?`<small style="color:#9a6b00;">⚠ identificação provável</small>`:`<small style="color:#17854a;">✓ cadastro identificado</small>`):`<small style="color:#b42318;">⚠ confirme o cliente</small>`;
    return `<tr>
      <td><b>${escaparHtmlEmail(item.cliente?.nome||item.clienteNome)}</b><br>${ident}<br><small>Arquivo: ${escaparHtmlEmail(item.clienteNome)}</small></td>
      <td><b>${escaparHtmlEmail(cpf)}</b></td>
      <td>${item.para.length?item.para.map(escaparHtmlEmail).join("<br>"):"—"}</td>
      <td>${item.cc.length?item.cc.map(escaparHtmlEmail).join("<br>"):"—"}</td>
      <td class="email-arquivos">${item.arquivos.map(a=>`• ${escaparHtmlEmail(a.name)} <small>(${(a.size/1024).toFixed(0)} KB)</small>`).join("<br>")}</td>
      <td class="${item.status==="pronto"?"email-status-ok":"email-status-erro"}">${item.status==="pronto"?(item.somenteVendedora?"Pronto — somente vendedora":"Pronto"):"Cliente/e-mail não cadastrado"}</td>
      <td><button class="btn azul" onclick="abrirConferenciaEmailV324(${indice})">✏️ Conferir / editar</button>${item.status==="pronto"?`<button class="btn verde" onclick="enviarEmailIndividual(${indice},this)">Enviar</button>`:""}</td>
    </tr>`}).join(""):`<tr><td colspan="7">Nenhum arquivo compatível com o tipo escolhido.</td></tr>`;
}
function candidatosEmailV324(q){
  const busca=String(q||"").trim(),dig=busca.replace(/\D/g,""),norm=normalizarNomeEmail(busca);
  return emailClientes.filter(c=>c.ativo!==false).map(c=>{
    let score=emailDiceV324(busca,c.nome);
    if(dig&&String(c.cpf_cnpj||"").replace(/\D/g,"").includes(dig))score=2;
    if(norm&&normalizarNomeEmail(c.nome).includes(norm))score=Math.max(score,1.5);
    return {c,score};
  }).filter(x=>!busca||x.score>.28).sort((a,b)=>b.score-a.score).slice(0,12);
}
function renderCandidatosEmailV324(){
  const box=document.getElementById("emailV324Candidatos"),q=document.getElementById("emailV324Busca")?.value||"";
  if(!box)return;
  const arr=candidatosEmailV324(q);
  box.innerHTML=arr.length?arr.map(({c})=>`<button type="button" onclick="selecionarClienteEmailV324('${c.id}')" style="display:block;width:100%;text-align:left;padding:10px;margin:5px 0;border:1px solid #ddd;border-radius:9px;background:#fff;cursor:pointer;"><b>${escaparHtmlEmail(c.nome)}</b><br><small>CPF/CNPJ: ${escaparHtmlEmail(c.cpf_cnpj||"não informado")} • ${(c.emails||[]).map(escaparHtmlEmail).join("; ")||"sem e-mail"}</small></button>`).join(""):`<div style="padding:10px;color:#777;">Nenhum cliente encontrado. Pesquise por nome, CPF ou CNPJ.</div>`;
}
function selecionarClienteEmailV324(id){
  const c=emailClientes.find(x=>String(x.id)===String(id));if(!c)return;
  document.getElementById("emailV324ClienteId").value=c.id;
  document.getElementById("emailV324Nome").textContent=c.nome||"";
  document.getElementById("emailV324Cpf").textContent=c.cpf_cnpj||"Não informado";
  document.getElementById("emailV324Emails").value=(c.emails||[]).join("; ");
  const v=emailVendedoras.find(x=>String(x.id)===String(c.vendedora_id));
  const sel=document.getElementById("emailV326VendSelect");
  if(sel)sel.value=v?.id||"";
  selecionarVendedoraEmailV326();
}
// V326: escolha explícita da vendedora, carregada do cadastro existente.
function selecionarVendedoraEmailV326(){
  const id=document.getElementById("emailV326VendSelect")?.value||"";
  const v=emailVendedoras.find(x=>String(x.id)===String(id));
  document.getElementById("emailV324VendedoraId").value=v?.id||"";
  document.getElementById("emailV324VendEmail").value=v?.email||"";
}
function fecharConferenciaEmailV324(){document.getElementById("emailModalV324")?.remove()}
function abrirConferenciaEmailV324(indice){
  const item=emailEnviosPreparados[indice];if(!item)return;
  fecharConferenciaEmailV324();
  const d=document.createElement("div");d.id="emailModalV324";d.dataset.indice=indice;
  d.style.cssText="position:fixed;inset:0;background:#0008;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;";
  d.innerHTML=`<div style="background:#fff;border-radius:16px;width:min(760px,96vw);max-height:90vh;overflow:auto;padding:22px;box-shadow:0 18px 55px #0004;">
    <h2 style="margin-top:0;">Conferir cliente e e-mails</h2>
    <div style="background:#f6f3ff;padding:10px;border-radius:9px;margin-bottom:12px;"><b>Nome encontrado no arquivo:</b> ${escaparHtmlEmail(item.clienteNome)}</div>
    <label><b>Pesquisar outro cliente por nome, CPF ou CNPJ</b></label>
    <input id="emailV324Busca" oninput="renderCandidatosEmailV324()" placeholder="Digite nome, CPF ou CNPJ" style="width:100%;padding:11px;margin:6px 0 8px;box-sizing:border-box;">
    <div id="emailV324Candidatos" style="max-height:190px;overflow:auto;margin-bottom:14px;"></div>
    <input type="hidden" id="emailV324ClienteId"><input type="hidden" id="emailV324VendedoraId">
    <div style="border-top:1px solid #ddd;padding-top:12px;"><b>Cliente selecionado:</b> <span id="emailV324Nome">—</span><br><b>CPF/CNPJ:</b> <span id="emailV324Cpf">—</span></div>
    <label style="display:block;margin-top:10px;"><b>E-mail(s) do cliente</b></label><textarea id="emailV324Emails" rows="2" style="width:100%;box-sizing:border-box;padding:9px;"></textarea>
    <label style="display:block;margin-top:12px;"><b>Vendedora vinculada ao cliente</b></label>
    <select id="emailV326VendSelect" onchange="selecionarVendedoraEmailV326()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #ddd;border-radius:9px;">
      <option value="">Selecione uma vendedora</option>
      ${emailVendedoras.filter(v=>v.ativo!==false).map(v=>`<option value="${escaparHtmlEmail(String(v.id))}">${escaparHtmlEmail(v.nome||'Sem nome')}</option>`).join('')}
    </select>
    <label style="display:block;margin-top:6px;"><b>E-mail da vendedora / CC</b></label><input id="emailV324VendEmail" style="width:100%;box-sizing:border-box;padding:9px;">
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;"><button class="btn" onclick="fecharConferenciaEmailV324()">Cancelar</button><button class="btn verde" onclick="salvarConferenciaEmailV324()">Salvar no cadastro</button></div>
  </div>`;
  document.body.appendChild(d);
  if(item.cliente)selecionarClienteEmailV324(item.cliente.id);
  document.getElementById("emailV324Busca").value=item.cliente?.nome||item.clienteNome;
  renderCandidatosEmailV324();
}
async function salvarConferenciaEmailV324(){
  const modal=document.getElementById("emailModalV324"),indice=Number(modal?.dataset.indice),item=emailEnviosPreparados[indice];
  const id=document.getElementById("emailV324ClienteId")?.value,c=emailClientes.find(x=>String(x.id)===String(id));
  if(!item||!c)return alert("Selecione o cliente correto antes de salvar.");
  const emails=separarEmailsEmail(document.getElementById("emailV324Emails").value),vendId=document.getElementById("emailV324VendedoraId").value,vendEmail=document.getElementById("emailV324VendEmail").value.trim();
  if(!vendId)return alert("Selecione a vendedora correta antes de salvar.");
  if(usuarioEhVendedoraRastreio() && !idsVendedoraUsuario().has(String(vendId)))return alert("Você só pode vincular clientes à sua vendedora.");
  const rc=await banco.from("email_clientes").update({emails,vendedora_id:vendId,atualizado_em:new Date().toISOString()}).eq("id",c.id);
  if(rc.error)return alert("Erro ao salvar e-mail do cliente: "+rc.error.message);
  if(vendId){
    const rv=await banco.from("email_vendedoras").update({email:vendEmail,atualizado_em:new Date().toISOString()}).eq("id",vendId);
    if(rv.error)return alert("Cliente salvo, mas houve erro ao salvar o e-mail da vendedora: "+rv.error.message);
  }
  emailSalvarAliasV324(item.clienteNome,c.id);
  fecharConferenciaEmailV324();
  await carregarVendedorasEmail();await carregarClientesEmail();
  alert("Cadastro atualizado. A associação deste nome de arquivo com o cliente também foi confirmada neste computador.");
}

function cadastrarClientePendenteEmail(nomeCodificado){
  mostrarAbaEmail("clientes");
  document.getElementById("emailClienteNome").value = decodeURIComponent(nomeCodificado);
  document.getElementById("emailClienteEmails").focus();
}

function limparArquivosEmail(){
  emailArquivosSelecionados = [];
  document.getElementById("emailArquivos").value = "";
  prepararEnviosEmail();
}

function arquivoParaBase64Email(arquivo){
  return new Promise((resolve,reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1]);
    leitor.onerror = reject;
    leitor.readAsDataURL(arquivo);
  });
}

async function montarPayloadEmail(item){
  const remetente=emailRemetenteUsuario();
  if(usuarioEhComercialRastreio() && !remetente){
    throw new Error("Este usuário ainda não possui e-mail remetente cadastrado. Peça ao administrador para configurar o campo E-mail remetente no cadastro do usuário.");
  }
  return {
    remetente,
    nome_remetente:nomeRemetenteUsuario(),
    para:item.para,
    cc:item.cc,
    assunto:item.assunto,
    texto:item.corpo,
    html:montarHtmlCompletoEmail(item.corpo),
    cliente_id:item.cliente?.id || null,
    enviado_por:usuarioLogado.login,
    tipo_envio:emailModoAtual,
    anexos:await Promise.all(item.arquivos.map(async arquivo => ({
      nome:arquivo.name,
      tipo:arquivo.type || "application/octet-stream",
      conteudo_base64:await arquivoParaBase64Email(arquivo)
    })))
  };
}

async function registrarHistoricoEmail(item,status,erro=""){
  const resposta = await banco.from("email_envios").insert([{
    cliente_id:item.cliente?.id || null,
    cliente_nome:item.clienteNome,
    tipo_envio:emailModoAtual,
    assunto:item.assunto,
    corpo_email:item.corpo,
    destinatarios:item.para,
    copia:item.cc,
    quantidade_anexos:item.arquivos.length,
    nomes_arquivos:item.arquivos.map(arquivo => arquivo.name),
    status,
    erro:erro || null,
    enviado_por:usuarioLogado.login,
    enviado_em:status === "enviado" ? new Date().toISOString() : null
  }]).select().single();

  if(resposta.error) console.error("Erro ao registrar histórico de e-mail:",resposta.error);
}

// V414: confirmação mascarada, sem window.prompt que expõe caracteres.
function solicitarSenhaEmailProtegida(){
  return new Promise((resolve)=>{
    const fundo=document.createElement('div');
    fundo.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.65);z-index:2147483002;display:flex;align-items:center;justify-content:center;padding:20px';
    const painel=document.createElement('div');
    painel.style.cssText='background:#fff;border-radius:14px;padding:24px;width:min(420px,100%);box-shadow:0 20px 60px #0004;color:#202536';
    const titulo=document.createElement('h3');titulo.textContent='Confirmar envio de documentos';titulo.style.margin='0 0 12px';
    const instr=document.createElement('p');instr.textContent='Digite a senha do seu usuário do portal para autorizar o envio.';
    const form=document.createElement('form');
    const campo=document.createElement('input');campo.type='password';campo.required=true;campo.autocomplete='current-password';campo.placeholder='Senha do portal';campo.style.cssText='width:100%;box-sizing:border-box;padding:12px;border:1px solid #aaa;border-radius:8px;margin:8px 0 18px';
    const botoes=document.createElement('div');botoes.style.cssText='display:flex;justify-content:flex-end;gap:10px';
    const cancelar=document.createElement('button');cancelar.type='button';cancelar.textContent='Cancelar';cancelar.style.cssText='padding:10px 16px;border:1px solid #bbb;border-radius:8px;background:#eee';
    const confirmar=document.createElement('button');confirmar.type='submit';confirmar.textContent='Confirmar';confirmar.style.cssText='padding:10px 16px;border:0;border-radius:8px;background:#5145a4;color:#fff';
    let finalizado=false;
    function concluir(valor){if(finalizado)return;finalizado=true;document.removeEventListener('keydown',tecla);fundo.remove();resolve(valor)}
    function tecla(e){if(e.key==='Escape'){e.preventDefault();concluir(null)}}
    cancelar.onclick=()=>concluir(null);
    form.onsubmit=(e)=>{e.preventDefault();const valor=campo.value;campo.value='';concluir(valor)};
    botoes.append(cancelar,confirmar);form.append(campo,botoes);painel.append(titulo,instr,form);fundo.append(painel);document.body.append(fundo);document.addEventListener('keydown',tecla);campo.focus();
  });
}
// V348: o login legado usa usuarios, não Supabase Auth. Revalidação restrita ao envio.
let senhaEmailV348='';
async function executarEnvioEmail(item,avisarEtapa=()=>{}){
  if(!senhaEmailV348){
    const senha=await solicitarSenhaEmailProtegida();
    if(!senha) throw new Error('Envio cancelado: confirmação de senha necessária.');
    senhaEmailV348=senha;
  }
  const credenciais={login:String(usuarioLogado?.login||''),senha:senhaEmailV348};
  const tamanhoTotal=item.arquivos.reduce((s,a)=>s+(Number(a.size)||0),0);
  if(tamanhoTotal>22*1024*1024) throw new Error('Os anexos excedem 22 MB no total. Divida em dois envios.');
  const identificador=(globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const anexos_storage=[];
  let indice=0;
  try{
    // Dividir arquivos grandes em blocos abaixo do limite HTTP da Vercel.
    const BLOCO_EMAIL=2*1024*1024;
    let arquivoAtual=0;
    for(const arquivo of item.arquivos){
      arquivoAtual++;
      avisarEtapa('Preparando anexo '+arquivoAtual+' de '+item.arquivos.length+'...');
      const partes=[];
      const quantidade=Math.ceil(arquivo.size/BLOCO_EMAIL);
      if(!quantidade) throw new Error(`O arquivo ${arquivo.name} está vazio.`);
      for(let parte=0;parte<quantidade;parte++){
        avisarEtapa('Carregando anexo '+arquivoAtual+'/'+item.arquivos.length+' (parte '+(parte+1)+'/'+quantidade+')...');
        const pedaco=arquivo.slice(parte*BLOCO_EMAIL,Math.min((parte+1)*BLOCO_EMAIL,arquivo.size));
        const conteudo_base64=await arquivoParaBase64Email(pedaco);
        const resp=await fetch('/api/email-anexo-upload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...credenciais,lote:identificador,indice:indice++,nome:arquivo.name,tipo:'application/octet-stream',conteudo_base64})});
        const dados=await resp.json().catch(()=>({}));
        if(!resp.ok||!dados.ok){if(resp.status===401)senhaEmailV348='';throw new Error(dados.erro||`Falha no upload de ${arquivo.name} (${resp.status}).`);}
        partes.push(dados.caminho);
      }
      anexos_storage.push({caminhos:partes,nome:arquivo.name,tipo:arquivo.type||'application/octet-stream'});
    }
    avisarEtapa('Anexos preparados. Aguardando confirmação do servidor de e-mail...');
    const payload={...credenciais,remetente:emailRemetenteUsuario(),nome_remetente:nomeRemetenteUsuario(),para:item.para,cc:item.cc,assunto:item.assunto,texto:item.corpo,html:montarHtmlCompletoEmail(item.corpo),cliente_id:item.cliente?.id||null,enviado_por:usuarioLogado.login,tipo_envio:emailModoAtual,anexos_storage};
    // Quando o HTTP perde a resposta depois do POST, o provedor pode ter
    // aceitado o e-mail. Marcar resultado incerto e bloquear o restante da fila.
    let resposta;
    try{
      resposta=await fetch('/api/enviar-email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    }catch(erro){
      const e=new Error('Resposta do servidor indisponível; não reenviar sem conferir a pasta Enviados.');
      e.envioIncerto=true;
      throw e;
    }
    const dados=await resposta.json().catch(()=>({}));
    if(!resposta.ok||!dados.ok){
      if(resposta.status===401)senhaEmailV348='';
      const erro=new Error(dados.erro||`Falha no serviço de envio (${resposta.status}).`);
      // Erro 5xx ou resposta 2xx inválida não comprovam rejeição SMTP.
      // Interromper a fila e exigir conferência da pasta Enviados, sem retry automático.
      erro.envioIncerto=resposta.status>=500||(resposta.ok&&!dados.ok);
      throw erro;
    }
    return dados;
  }catch(erro){
    if(anexos_storage.length && erro?.envioIncerto!==true){
      try{await fetch('/api/email-anexo-limpar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...credenciais,caminhos:anexos_storage.flatMap(a=>a.caminhos||[a.caminho])})});}catch(_e){}
    }
    throw erro;
  }
}

function mostrarAvisoEmail(mensagem,sucesso=false){
  const aviso = document.getElementById("emailAvisoEnvio");
  aviso.innerHTML = escaparHtmlEmail(mensagem);
  aviso.className = "email-aviso" + (sucesso ? " email-sucesso" : "");
  aviso.style.display = "block";
}

async function enviarEmailIndividual(indice,botao){
  if(!garantirFinanceiroEmail()) return;
  const item = emailEnviosPreparados[indice];
  if(!item || item.status !== "pronto") return;

  const textoOriginal = botao.innerHTML;
  botao.disabled = true;
  botao.innerHTML = "Enviando...";

  try{
    await executarEnvioEmail(item);
    await registrarHistoricoEmail(item,"enviado");
    item.status = "enviado";
    botao.innerHTML = "Enviado";
    botao.className = "btn verde";
    mostrarAvisoEmail(`E-mail de ${item.clienteNome} enviado com sucesso.`,true);
    carregarHistoricoEmail();
  }catch(erro){
    await registrarHistoricoEmail(item,"erro",erro.message);
    botao.disabled = false;
    botao.innerHTML = textoOriginal;
    mostrarAvisoEmail(`Erro ao enviar para ${item.clienteNome}: ${erro.message}`);
  }
}

// V463: limite estrito de 2 trabalhadores; cada item é retirado da fila uma única vez.
// Não faz novas tentativas, nem inicia itens pendentes após falha de autenticação.
async function processarFilaEmailsLimitadaV463(itens,processar,deveParar=()=>false){
  const lista=Array.isArray(itens)?itens:[];
  let proximo=0;
  const totalTrabalhadores=Math.min(2,lista.length);
  const trabalhadores=Array.from({length:totalTrabalhadores},async()=>{
    while(!deveParar()){
      const indice=proximo++;
      if(indice>=lista.length)return;
      await processar(lista[indice],indice);
    }
  });
  await Promise.all(trabalhadores);
}
let envioTodosEmailsV460EmCurso=false;
async function enviarTodosEmails(){
  if(envioTodosEmailsV460EmCurso)return;
  if(!garantirFinanceiroEmail()) return;
  const prontos=emailEnviosPreparados.filter(item=>item.status==="pronto");
  if(!prontos.length){mostrarAvisoEmail("Nenhum envio está pronto.");return;}
  const autorizou=typeof window.sofConfirmarLoteV460==='function'
    ?await window.sofConfirmarLoteV460({
      titulo:'Confirmar envio de boletos por e-mail',
      mensagem:'Enviar '+prontos.length+' e-mail(s) agora? Confira destinatários, vendedora e anexos na prévia.',
      confirmar:'Enviar '+prontos.length+' e-mail(s)'
     })
    :confirm('Enviar '+prontos.length+' e-mail(s) agora?');
  if(!autorizou)return;
  envioTodosEmailsV460EmCurso=true;
  const botaoTodos=document.querySelector('[onclick="enviarTodosEmails()"]');
  if(botaoTodos)botaoTodos.disabled=true;
  // V462: a senha precisa ser solicitada ANTES do balão de progresso.
  // Do contrário, o balão cobre o diálogo da senha e trava o primeiro envio em 0/N.
  if(!senhaEmailV348){
    try{
      const senha=await solicitarSenhaEmailProtegida();
      if(!senha){
        mostrarAvisoEmail('Envio cancelado: confirmação de senha não realizada.');
        return;
      }
      senhaEmailV348=senha;
    }catch(erro){
      mostrarAvisoEmail('Não foi possível confirmar a autorização para envio.');
      console.error('Autorização de envio de documentos:',erro);
      return;
    }finally{
      // A liberação ocorre somente se o envio foi cancelado:
      // enquanto estiver ativo, o bloqueio é restaurado após o prompt.
      if(!senhaEmailV348){
        envioTodosEmailsV460EmCurso=false;
        if(botaoTodos)botaoTodos.disabled=false;
      }
    }
  }
  const progresso=typeof window.sofProgressoLoteV460==='function'
    ?window.sofProgressoLoteV460({titulo:'Enviando boletos por e-mail',total:prontos.length,
      nota:'Não feche esta página enquanto os envios estiverem em andamento.'}):null;
  let enviados=0,processados=0;
  const erros=[];
  const atualizar=(etapa,finalizado=false)=>{
    const dados={concluidos:processados,sucessos:enviados,erros:erros.length,etapa,
      extras:{'Enviados':String(enviados).padStart(2,'0')+'/'+String(prontos.length).padStart(2,'0')}};
    if(finalizado)progresso?.finalizar(dados);else progresso?.atualizar(dados);
  };
  atualizar('Preparando o primeiro envio...');
  let interrompido=false;
  try{
    // Cada trabalhador envia, confirma e registra um cliente por vez.
    // Não abre 22 sessões SMTP de uma vez e não reenvia títulos automaticamente.
    await processarFilaEmailsLimitadaV463(prontos,async(item)=>{
      const nome=String(item.clienteNome||'cliente');
      atualizar('Enviando para '+nome+' (até 2 envios simultâneos)...');
      try{
        await executarEnvioEmail(item,(etapa)=>atualizar(nome+': '+etapa));
        item.status="enviado";
        enviados++;
        atualizar('Servidor confirmou o envio a '+nome+'.');
        try{await registrarHistoricoEmail(item,"enviado");}
        catch(e){console.warn('Envio confirmado, mas histórico não pôde ser gravado:',e);}
      }catch(erro){
        const incerto=erro?.envioIncerto===true;
        const mensagem=String(erro?.message||erro);
        erros.push(nome+': '+mensagem);
        if(incerto){
          item.status='resultado_incerto';
          interrompido=true;
          atualizar('Resultado de envio incerto. Confira o Gmail antes de tentar novamente.');
        }else{
          try{await registrarHistoricoEmail(item,"erro",mensagem);}
          catch(e){console.warn('Histórico de e-mail:',e);}
        }
        if(!senhaEmailV348)interrompido=true;
      }finally{
        processados++;
        atualizar('Processados '+processados+' de '+prontos.length+' e-mail(s).');
      }
    },()=>interrompido||!senhaEmailV348);
    prepararEnviosEmail();
    carregarHistoricoEmail();
    mostrarAvisoEmail(interrompido
      ?'Envio interrompido para conferência. '+enviados+' confirmado(s), '+erros.length+
        ' erro(s) ou resultado(s) incerto(s), '+(prontos.length-processados)+
        ' não iniciado(s). Confira o Gmail antes de novo envio. '+erros.join(' | ')
      :erros.length
        ?enviados+' enviado(s). Falhas: '+erros.join(' | ')
        :enviados+' e-mail(s) enviado(s) com sucesso.',!interrompido&&erros.length===0);
  }catch(erro){
    mostrarAvisoEmail('A operação foi interrompida: '+String(erro.message||erro));
  }finally{
    atualizar('Envio finalizado: '+enviados+' enviado(s), '+erros.length+' erro(s).',true);
    envioTodosEmailsV460EmCurso=false;
    if(botaoTodos)botaoTodos.disabled=false;
  }
}

async function carregarHistoricoEmail(){
  if(!garantirFinanceiroEmail() || !banco) return;
  let consultaHistorico=banco.from("email_envios").select("*").order("created_at",{ascending:false}).limit(500);
  const resposta = await consultaHistorico;
  if(resposta.error){
    console.error("Erro ao carregar histórico de e-mails:",resposta.error);
    return;
  }

  const tabela = document.getElementById("emailTabelaHistorico");
  if(!tabela) return;
  let historicoVisivel=resposta.data || [];
  // O gateway aplica o escopo comercial antes de devolver qualquer registro.
  tabela.innerHTML = historicoVisivel.length ? historicoVisivel.map(item => `
    <tr>
      <td>${new Date(item.created_at).toLocaleString("pt-BR")}</td>
      <td>${escaparHtmlEmail(item.cliente_nome || "")}</td>
      <td>${escaparHtmlEmail(item.tipo_envio || "")}</td>
      <td>${(item.destinatarios || []).map(escaparHtmlEmail).join("<br>")}</td>
      <td>${(item.copia || []).map(escaparHtmlEmail).join("<br>")}</td>
      <td class="email-arquivos">${(item.nomes_arquivos || []).map(nome => "• " + escaparHtmlEmail(nome)).join("<br>")}</td>
      <td class="${item.status === "enviado" ? "email-status-ok" : "email-status-erro"}">${escaparHtmlEmail(item.status || "")}${item.erro ? "<br><small>"+escaparHtmlEmail(item.erro)+"</small>" : ""}</td>
      <td>${escaparHtmlEmail(item.enviado_por || "")}</td>
    </tr>`).join("") : `<tr><td colspan="8">Nenhum envio registrado.</td></tr>`;
}

/* Seleção e arraste de arquivos */
document.addEventListener("change",evento => {
  if(evento.target && evento.target.id === "emailArquivos"){
    adicionarArquivosEmail(evento.target.files);
    evento.target.value = "";
  }
});

document.addEventListener("DOMContentLoaded",() => {
  const area = document.getElementById("emailDrop");
  if(!area) return;

  ["dragenter","dragover"].forEach(nomeEvento => area.addEventListener(nomeEvento,evento => {
    evento.preventDefault();
    evento.stopPropagation();
    area.classList.add("arrastando");
  }));

  ["dragleave","drop"].forEach(nomeEvento => area.addEventListener(nomeEvento,evento => {
    evento.preventDefault();
    evento.stopPropagation();
    area.classList.remove("arrastando");
  }));

  area.addEventListener("drop",evento => {
    adicionarArquivosEmail(evento.dataTransfer.files);
  });
});



/* =========================================================
   GERADOR PROFISSIONAL DE RELATÓRIOS
   ========================================================= */
function dataHojeInputRelatorio(){
  return formatarDataInput(new Date());
}

function formatarDataBrRelatorio(valor){
  if(!valor) return "";
  const data = new Date(valor + (String(valor).includes("T") ? "" : "T12:00:00"));
  return isNaN(data) ? "" : data.toLocaleDateString("pt-BR");
}

function inicializarGeradorRelatorio(){
  const emissao = document.getElementById("gerDataEmissao");
  const saida = document.getElementById("gerDataSaida");
  if(emissao && !emissao.value) emissao.value = dataHojeInputRelatorio();
  if(saida && !saida.value) saida.value = dataHojeInputRelatorio();
  atualizarPreviaRelatorio();
  calcularVencimentosRelatorio();
}

function sincronizarTotalRelatorio(){
  const pedido = document.getElementById("gerValorPedido");
  const total = document.getElementById("gerValorTotal");
  if(total && pedido && !total.dataset.editadoManualmente){
    total.value = pedido.value;
  }
}

function normalizarDiasPrazoRelatorio(texto){
  return [...new Set(String(texto || "")
    .split(/[\/,;|\s-]+/)
    .map(item => parseInt(item,10))
    .filter(item => Number.isFinite(item) && item >= 0))]
    .sort((a,b) => a-b);
}

function calcularVencimentosRelatorio(){
  const dataSaida = document.getElementById("gerDataSaida")?.value;
  const prazoPersonalizado = document.getElementById("gerPrazoPersonalizado")?.value || "";
  const prazoId = document.getElementById("gerPrazo")?.value;
  const prazo = gerPrazosPagamento.find(item => item.id === prazoId);
  const dias = prazoPersonalizado.trim()
    ? normalizarDiasPrazoRelatorio(prazoPersonalizado)
    : (prazo?.dias || []);

  gerVencimentosCalculados = [];
  if(dataSaida && dias.length){
    const base = new Date(dataSaida + "T12:00:00");
    gerVencimentosCalculados = dias.map(dia => {
      const data = new Date(base);
      data.setDate(data.getDate() + Number(dia));
      return {dias:Number(dia),data:formatarDataInput(data)};
    });
  }

  const box = document.getElementById("gerVencimentos");
  if(box){
    box.innerHTML = gerVencimentosCalculados.length
      ? gerVencimentosCalculados.map(item => `<span class="relatorio-vencimento-chip">${item.dias} dias: ${formatarDataBrRelatorio(item.data)}</span>`).join("")
      : "Informe a data de saída e o prazo.";
  }
  atualizarPreviaRelatorio();
}

function aplicarFormaPagamentoRelatorio(){
  const id = document.getElementById("gerFormaPagamento")?.value;
  const forma = gerFormasPagamento.find(item => item.id === id);
  const campo = document.getElementById("gerFormaPersonalizada");
  if(campo && forma) campo.value = forma.descricao || forma.nome || "";
  atualizarPreviaRelatorio();
}

function aplicarPrazoRelatorio(){
  const id = document.getElementById("gerPrazo")?.value;
  const prazo = gerPrazosPagamento.find(item => item.id === id);
  const campo = document.getElementById("gerPrazoPersonalizado");
  if(campo) campo.value = prazo ? (prazo.dias || []).join("/") : "";
  calcularVencimentosRelatorio();
}

function obterSaudacaoRelatorio(){
  return obterSaudacaoAutomaticaEmail();
}

function escaparComQuebrasRelatorio(texto){
  return escaparHtmlEmail(texto || "").replace(/\n/g,"<br>");
}


function numeroPorExtensoRelatorio(numero){
  const unidades = ["ZERO","UM","DOIS","TRÊS","QUATRO","CINCO","SEIS","SETE","OITO","NOVE","DEZ",
    "ONZE","DOZE","TREZE","QUATORZE","QUINZE","DEZESSEIS","DEZESSETE","DEZOITO","DEZENOVE","VINTE",
    "VINTE E UM","VINTE E DOIS","VINTE E TRÊS","VINTE E QUATRO","VINTE E CINCO","VINTE E SEIS",
    "VINTE E SETE","VINTE E OITO","VINTE E NOVE","TRINTA","QUARENTA E CINCO","SESSENTA","NOVENTA"];
  const especiais = {30:"TRINTA",45:"QUARENTA E CINCO",60:"SESSENTA",90:"NOVENTA"};
  return especiais[numero] || unidades[numero] || String(numero);
}

function calcularDescontoRelatorio(){
  const total = valorParaNumero(document.getElementById("gerValorTotal")?.value || 0);
  const percentual = Number(document.getElementById("gerDescontoPercentual")?.value || 0);
  const complementos = complementosGeradorRelatorio();
  const comDesconto = complementos.filter(x=>x.incluir_desconto).reduce((t,x)=>t+x.valor,0);
  const semDesconto = complementos.filter(x=>!x.incluir_desconto).reduce((t,x)=>t+x.valor,0);
  const base = total + comDesconto;
  const valorComDesconto = (percentual > 0 ? base - (base * percentual / 100) : base) + semDesconto;
  const campo = document.getElementById("gerValorComDesconto");
  if(campo) campo.value = percentual > 0 ? valorParaInput(valorComDesconto) : "";
  atualizarPreviaRelatorio();
}

function mensagemPagamentoAutomaticaRelatorio(d){
  const forma = (d.forma_pagamento || "").trim();
  const dias = normalizarDiasPrazoRelatorio(d.prazo_texto);
  const vencimentos = gerVencimentosCalculados.map(x => formatarDataBrRelatorio(x.data));
  const formaMinuscula = normalizarTexto(forma);
  const formaDescricao = forma || "depósito, transferência bancária ou PIX";

  let linha1 = "";
  if(vencimentos.length === 1){
    linha1 = `Data limite para pagamento: ${vencimentos[0]} via ${formaDescricao}. Contas bancárias listadas abaixo.`;
  }else if(vencimentos.length > 1){
    linha1 = `Datas limite para pagamento: ${vencimentos.join(" - ")} via ${formaDescricao}.`;
  }else{
    linha1 = `Forma de pagamento: ${formaDescricao}.`;
  }

  let linha2 = "";
  if(d.desconto_percentual > 0 && dias.length){
    const maiorPrazo = Math.max(...dias);
    linha2 = `Favor observar a data limite para pagamento, pois pedidos com desconto de ${String(d.desconto_percentual).replace(".",",")}% à vista têm no máximo ${maiorPrazo} (${numeroPorExtensoRelatorio(maiorPrazo)}) dias para pagamento após a data de saída da mercadoria.`;
  }else if(dias.length === 1){
    linha2 = `Favor observar a data limite para pagamento: o prazo é de ${dias[0]} (${numeroPorExtensoRelatorio(dias[0])}) dias após a data de saída da mercadoria.`;
  }else if(dias.length > 1){
    linha2 = `Favor observar as datas de vencimento correspondentes aos prazos de ${dias.join("/")} dias após a data de saída da mercadoria.`;
  }else if(formaMinuscula.includes("vista")){
    linha2 = "Favor observar a data limite para pagamento à vista.";
  }

  return {linha1, linha2};
}

function numeroPedidoExibidoRelatorio(d){
 const numeros=String(d.numero_pedido||"").split("/").map(x=>x.trim()).filter(Boolean);
 const vistos=new Set(numeros);
 (d.complementos||[]).forEach(c=>String(c.descricao||"").split("/").map(x=>x.trim()).filter(Boolean).forEach(n=>{if(!vistos.has(n)){vistos.add(n);numeros.push(n);}}));
 return numeros.join("/")||"—";
}
function adicionarComplementoRelatorio(descricao="",valor="",incluirDesconto=false){
 const lista=document.getElementById("gerComplementosLista");if(!lista)return;
 const linha=document.createElement("div");linha.className="ger-complemento-linha";
 linha.style.cssText="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;padding:10px;border:1px solid #e4dcf4;border-radius:10px";
 const desc=document.createElement("input");desc.placeholder="Pré-venda(s) / descrição (ex.: 123/456)";desc.value=descricao;desc.className="ger-complemento-prevenda";desc.style.flex="2 1 180px";
 const quantia=document.createElement("input");quantia.placeholder="Valor R$";quantia.inputMode="decimal";quantia.value=valor;quantia.style.flex="1 1 110px";
 const excluir=document.createElement("button");excluir.type="button";excluir.textContent="Excluir";excluir.className="btn vermelho";
 const opcao=document.createElement("label");opcao.style.cssText="display:flex;align-items:center;gap:8px;flex:1 1 100%;font-size:13px;cursor:pointer";
 const caixa=document.createElement("input");caixa.type="checkbox";caixa.className="ger-complemento-desconto";caixa.checked=Boolean(incluirDesconto);caixa.style.cssText="width:18px;height:18px;flex:none;accent-color:#6a1b9a";
 const legenda=document.createElement("span");
 const atualizarLegenda=()=>{const n=Array.from(lista.children).indexOf(linha)+1;legenda.textContent="Aplicar desconto ao complemento "+n+(desc.value.trim()?" ("+desc.value.trim()+")":"")+"?";};
 const atualizar=()=>{atualizarLegenda();calcularDescontoRelatorio();};
 desc.oninput=atualizar;quantia.oninput=()=>{mascaraValor(quantia);atualizar();};caixa.onchange=atualizar;
 excluir.onclick=()=>{linha.remove();Array.from(lista.children).forEach(l=>l.querySelector(".ger-complemento-desconto")?.dispatchEvent(new Event("change")));calcularDescontoRelatorio();};
 opcao.append(caixa,legenda);linha.append(desc,quantia,excluir,opcao);lista.appendChild(linha);atualizar();
}
function complementosGeradorRelatorio(){
 return Array.from(document.querySelectorAll("#gerComplementosLista .ger-complemento-linha")).map(l=>{
  const campos=l.querySelectorAll('input:not([type="checkbox"])');
  return {descricao:campos[0].value.trim(),valor:valorParaNumero(campos[1].value||0),incluir_desconto:!!l.querySelector(".ger-complemento-desconto")?.checked};
 }).filter(x=>x.descricao||x.valor>0);
}
function preencherComplementosGeradorRelatorio(itens){
 const lista=document.getElementById("gerComplementosLista");if(!lista)return;
 lista.replaceChildren();
 (Array.isArray(itens)?itens:[]).forEach(x=>adicionarComplementoRelatorio(x.descricao||"",valorParaInput(x.valor||0),x.incluir_desconto===true));
 calcularDescontoRelatorio();
}
function htmlComplementosRelatorio(itens){
 if(!itens?.length)return "";
 return itens.map((x,i)=>`<li><strong>Complemento ${i+1}:</strong> ${formatarMoeda(x.valor)} ${x.incluir_desconto?"(com desconto)":"(sem desconto)"}</li>`).join("");
}
function tituloValorDescontoRelatorio(d){
 const pct=String(d.desconto_percentual).replace(".",",");
 const complementos=(d.complementos||[]).filter(x=>x.valor>0);
 if(!complementos.length)return `Valor Total com ${pct}% de desconto para pagamento à vista`;
 const marcados=complementos.filter(x=>x.incluir_desconto).length;
 if(!marcados)return `Valor Total do pedido com ${pct}% de desconto + Complemento para pagamento à vista`;
 if(marcados===complementos.length)return `Valor Total do pedido + complemento com ${pct}% de desconto para pagamento à vista`;
 return `Valor Total do pedido + complementos selecionados com ${pct}% de desconto + complementos sem desconto para pagamento à vista`;
}
function dadosGeradorRelatorio(){
  const formaSelecionada = gerFormasPagamento.find(x => x.id === document.getElementById("gerFormaPagamento")?.value);
  const prazoSelecionado = gerPrazosPagamento.find(x => x.id === document.getElementById("gerPrazo")?.value);
  return {
    id:document.getElementById("gerRelatorioId")?.value || null,
    cliente:document.getElementById("gerCliente")?.value.trim() || "",
    numero_nf:document.getElementById("gerNumeroNf")?.value.trim() || "",
    numero_pedido:document.getElementById("gerNumeroPedido")?.value.trim() || "",
    valor_pedido:valorParaNumero(document.getElementById("gerValorPedido")?.value || 0),
    valor_total:valorParaNumero(document.getElementById("gerValorTotal")?.value || 0),
    complementos:complementosGeradorRelatorio(),
    desconto_percentual:Number(document.getElementById("gerDescontoPercentual")?.value || 0),
    valor_com_desconto:valorParaNumero(document.getElementById("gerValorComDesconto")?.value || 0),
    data_emissao:document.getElementById("gerDataEmissao")?.value || null,
    data_saida:document.getElementById("gerDataSaida")?.value || null,
    transportadora:document.getElementById("gerTransportadora")?.value.trim() || "",
    forma_pagamento_id:formaSelecionada?.id || null,
    forma_pagamento:document.getElementById("gerFormaPersonalizada")?.value.trim() || formaSelecionada?.nome || "",
    prazo_id:prazoSelecionado?.id || null,
    prazo_texto:document.getElementById("gerPrazoPersonalizado")?.value.trim() || (prazoSelecionado?.dias || []).join("/"),
    vencimentos:gerVencimentosCalculados.map(x => x.data),
    texto_introducao:document.getElementById("gerTextoIntroducao")?.value.trim() || "",
    observacao_pagamento:document.getElementById("gerObservacaoPagamento")?.value.trim() || "",
    dados_bancarios:document.getElementById("gerDadosBancarios")?.value || "",
    criado_por:usuarioLogado?.login || ""
  };
}

const RELATORIO_LOGO_OFICIAL_V478 = "/assets/sofisticatto-logo.jpeg";
function atualizarPreviaRelatorio(){
  const folha = document.getElementById("gerFolhaRelatorio");
  if(!folha) return;

  const d = dadosGeradorRelatorio();
  const assinatura = emailAssinaturaAtiva || null;
  const vencimentosTexto = gerVencimentosCalculados.length
    ? gerVencimentosCalculados.map(x => formatarDataBrRelatorio(x.data)).join(" - ")
    : "A definir";

  const forma = d.forma_pagamento || "A definir";
  const prazo = d.prazo_texto ? ` (${escaparHtmlEmail(d.prazo_texto)} dias)` : "";
  const mensagemAutomatica = mensagemPagamentoAutomaticaRelatorio(d);
  const observacaoManual = d.observacao_pagamento || "";
  // Marca oficial local: independente de links antigos do Storage após a migração.
  const logo = `<img class="relatorio-folha-logo" src="${RELATORIO_LOGO_OFICIAL_V478}" alt="Sofisticatto Cosméticos">`;

  const assinaturaHtml = assinatura ? `
    <div class="relatorio-assinatura-doc">
      <p>Atenciosamente,</p>
      <strong>${escaparHtmlEmail(assinatura.nome_remetente || "")}</strong>
      ${assinatura.setor ? `<br>${escaparHtmlEmail(assinatura.setor)}` : ""}
      ${assinatura.telefone_1 ? `<br>Contato: ${escaparHtmlEmail(assinatura.telefone_1)}${assinatura.telefone_2 ? " ou "+escaparHtmlEmail(assinatura.telefone_2) : ""}` : ""}
      ${assinatura.whatsapp ? `<br>WhatsApp: ${escaparHtmlEmail(assinatura.whatsapp)}` : ""}
      ${assinatura.email_exibido ? `<br>E-mail: ${escaparHtmlEmail(assinatura.email_exibido)}` : ""}
      ${assinatura.site ? `<br>Site: ${escaparHtmlEmail(assinatura.site)}` : ""}
    </div>` : "";

  folha.innerHTML = `
    ${logo}
    <p><strong>${escaparHtmlEmail(obterSaudacaoRelatorio())} (${escaparHtmlEmail(d.cliente || "NOME DO CLIENTE")})</strong></p>
    <p>${escaparHtmlEmail(d.texto_introducao || "Segue em anexo Pedido e Nota Fiscal da compra efetuada.")}</p>
    <ul>
      <li><strong>Número da Nota Fiscal:</strong> ${escaparHtmlEmail(d.numero_nf || "—")}</li>
      <li><strong>Número do Pedido:</strong> ${escaparHtmlEmail(numeroPedidoExibidoRelatorio(d))}</li>
      <li><strong>Valor do Pedido:</strong> ${formatarMoeda(d.valor_pedido)}</li>
      <li><strong>Valor Total dos Pedidos:</strong> ${formatarMoeda(d.valor_total)}</li>
      ${htmlComplementosRelatorio(d.complementos)}
      ${d.desconto_percentual > 0 ? `<li><strong>${tituloValorDescontoRelatorio(d)}:</strong> ${formatarMoeda(d.valor_com_desconto)}</li>` : ""}
      <li><strong>Data de Faturamento:</strong> ${formatarDataBrRelatorio(d.data_emissao) || "—"}</li>
      <li><strong>Data da saída:</strong> ${formatarDataBrRelatorio(d.data_saida) || "—"}</li>
      <li><strong>Transportadora:</strong> ${escaparHtmlEmail(d.transportadora || "—")}</li>
      <li><strong>Forma de pagamento:</strong> ${escaparHtmlEmail(forma)}${prazo}</li>
      <li>${escaparHtmlEmail(mensagemAutomatica.linha1)}</li>
      ${mensagemAutomatica.linha2 ? `<li>${escaparHtmlEmail(mensagemAutomatica.linha2)}</li>` : ""}
      ${observacaoManual ? `<li>${escaparHtmlEmail(observacaoManual)}</li>` : ""}
    </ul>
    <h3>BANCOS / CONTAS PARA DEPÓSITO:</h3>
    <div>${escaparComQuebrasRelatorio(d.dados_bancarios)}</div>
    ${assinaturaHtml}
  `;
}

function mostrarSugestoesGerador(){
  const input = document.getElementById("gerCliente");
  const lista = document.getElementById("gerSugestoesClientes");
  if(!input || !lista) return;
  const termo = normalizarNomeEmail(input.value);
  const encontrados = emailClientes
    .filter(x => !termo || normalizarNomeEmail(x.nome).includes(termo))
    .slice(0,15);

  if(!encontrados.length){
    lista.innerHTML = "";
    lista.classList.remove("ativa");
    return;
  }
  lista.innerHTML = encontrados.map(item => `
    <div class="relatorio-sugestao" onmousedown="selecionarClienteGerador('${encodeURIComponent(item.nome)}')">
      <b>${escaparHtmlEmail(item.nome)}</b>
      <small>${(item.emails || []).map(escaparHtmlEmail).join("; ") || "Sem e-mail cadastrado"}</small>
    </div>`).join("");
  lista.classList.add("ativa");
}

function selecionarClienteGerador(nome){
  const input = document.getElementById("gerCliente");
  const lista = document.getElementById("gerSugestoesClientes");
  input.value = decodeURIComponent(nome);
  lista.classList.remove("ativa");
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  atualizarPreviaRelatorio();
}

document.addEventListener("click", evento => {
  const box = document.querySelector("#emailSubGerador .relatorio-sugestoes");
  if(box && !box.contains(evento.target)){
    document.getElementById("gerSugestoesClientes")?.classList.remove("ativa");
  }
});

// Vendedora usa apenas as opções já cadastradas pelo Financeiro; gravação permanece restrita.
function configurarGeradorRelatorioPorPerfil(){
  const restrita=usuarioEhVendedoraRastreio();
  const aba=document.getElementById("emailSubGerador");
  if(!aba)return;
  const salvar=aba.querySelector('.relatorio-toolbar button[onclick="salvarRelatorioCliente()"]');
  if(salvar)salvar.style.display=restrita?"none":"";
  const cadastro=document.getElementById("gerNovaFormaNome")?.closest(".card");
  if(cadastro)cadastro.style.display=restrita?"none":"";
  const historico=document.getElementById("gerTabelaHistorico")?.closest(".card");
  if(historico)historico.style.display=restrita?"none":"";
  let aviso=document.getElementById("gerPermissaoVendedora");
  if(restrita && !aviso){
    aviso=document.createElement("p");aviso.id="gerPermissaoVendedora";
    aviso.style.cssText="padding:9px 12px;border-radius:10px;background:#f3effc;color:#504184;font-size:13px;margin:12px 0;";
    aviso.textContent="Vendedora: gere, imprima ou envie relatórios. Cadastros e histórico compartilhado permanecem com o Financeiro.";
    aba.querySelector(".relatorio-toolbar")?.insertAdjacentElement("afterend",aviso);
  }
  if(aviso)aviso.style.display=restrita?"block":"none";
}
async function carregarConfiguracoesRelatorio(){
  if(!banco || !usuarioPodeGerarRelatorioEmail()) return;
  const [formas,prazos] = await Promise.all([
    banco.from("email_formas_pagamento").select("*").eq("ativo",true).order("nome"),
    banco.from("email_prazos_pagamento").select("*").eq("ativo",true).order("nome")
  ]);

  if(!formas.error) gerFormasPagamento = formas.data || [];
  if(!prazos.error) gerPrazosPagamento = prazos.data || [];

  montarSelectsConfiguracaoRelatorio();
}

function montarSelectsConfiguracaoRelatorio(){
  const forma = document.getElementById("gerFormaPagamento");
  const prazo = document.getElementById("gerPrazo");
  if(forma){
    const atual = forma.value;
    forma.innerHTML = `<option value="">Selecione...</option>` + gerFormasPagamento.map(x => `<option value="${x.id}">${escaparHtmlEmail(x.nome)}</option>`).join("");
    if(gerFormasPagamento.some(x => x.id === atual)) forma.value = atual;
  }
  if(prazo){
    const atual = prazo.value;
    prazo.innerHTML = `<option value="">Selecione...</option>` + gerPrazosPagamento.map(x => `<option value="${x.id}">${escaparHtmlEmail(x.nome)}</option>`).join("");
    if(gerPrazosPagamento.some(x => x.id === atual)) prazo.value = atual;
  }

  const listaFormas = document.getElementById("gerListaFormas");
  const listaPrazos = document.getElementById("gerListaPrazos");
  if(listaFormas) listaFormas.innerHTML = gerFormasPagamento.map(x => `<span class="badge" style="margin:3px;">${escaparHtmlEmail(x.nome)}</span>`).join("") || "Nenhuma forma cadastrada.";
  if(listaPrazos) listaPrazos.innerHTML = gerPrazosPagamento.map(x => `<span class="badge" style="margin:3px;">${escaparHtmlEmail(x.nome)}</span>`).join("") || "Nenhum prazo cadastrado.";
}

async function cadastrarFormaPagamentoRelatorio(){
  const nome = document.getElementById("gerNovaFormaNome").value.trim();
  const descricao = document.getElementById("gerNovaFormaDescricao").value.trim();
  if(!nome){ alert("Informe o nome da forma de pagamento."); return; }
  const r = await banco.from("email_formas_pagamento").insert([{nome,descricao,ativo:true,criado_por:usuarioLogado.login}]);
  if(r.error){ alert("Erro ao cadastrar: "+r.error.message); return; }
  document.getElementById("gerNovaFormaNome").value = "";
  document.getElementById("gerNovaFormaDescricao").value = "";
  await carregarConfiguracoesRelatorio();
}

async function cadastrarPrazoRelatorio(){
  const nome = document.getElementById("gerNovoPrazoNome").value.trim();
  const dias = normalizarDiasPrazoRelatorio(document.getElementById("gerNovoPrazoDias").value);
  if(!nome || !dias.length){ alert("Informe o nome e pelo menos um número de dias."); return; }
  const r = await banco.from("email_prazos_pagamento").insert([{nome,dias,ativo:true,criado_por:usuarioLogado.login}]);
  if(r.error){ alert("Erro ao cadastrar: "+r.error.message); return; }
  document.getElementById("gerNovoPrazoNome").value = "";
  document.getElementById("gerNovoPrazoDias").value = "";
  await carregarConfiguracoesRelatorio();
}

async function salvarRelatorioCliente(){
  const d = dadosGeradorRelatorio();
  if(!d.cliente){ alert("Informe o nome do cliente."); return; }
  if(!d.data_saida){ alert("Informe a data de saída."); return; }

  const payload = {...d,atualizado_em:new Date().toISOString()};
  delete payload.id;
  const id = document.getElementById("gerRelatorioId").value;
  const r = id
    ? await banco.from("email_relatorios_clientes").update(payload).eq("id",id)
    : await banco.from("email_relatorios_clientes").insert([payload]);

  if(r.error){ alert("Erro ao salvar relatório: "+r.error.message); return; }
  alert("Relatório salvo com sucesso!");
  document.getElementById("gerRelatorioId").value = "";
  await carregarRelatoriosClientes();
}

async function carregarRelatoriosClientes(){
  if(!banco || !["admin","financeiro"].includes(usuarioLogado?.tipo)) return;
  const r = await banco.from("email_relatorios_clientes").select("*").order("created_at",{ascending:false}).limit(300);
  if(r.error){
    console.error("Erro ao carregar relatórios:",r.error);
    return;
  }
  gerRelatoriosSalvos = r.data || [];
  const tabela = document.getElementById("gerTabelaHistorico");
  if(!tabela) return;
  tabela.innerHTML = gerRelatoriosSalvos.length ? gerRelatoriosSalvos.map(x => `
    <tr>
      <td>${new Date(x.created_at).toLocaleString("pt-BR")}</td>
      <td>${escaparHtmlEmail(x.cliente)}</td>
      <td>${escaparHtmlEmail(x.numero_nf || "")}</td>
      <td>${escaparHtmlEmail(x.numero_pedido || "")}</td>
      <td>${formatarMoeda(x.valor_total || 0)}</td>
      <td>${formatarDataBrRelatorio(x.data_saida)}</td>
      <td>${(x.vencimentos || []).map(formatarDataBrRelatorio).join("<br>")}</td>
      <td class="relatorio-historico-acoes">
        <button class="btn azul" onclick="editarRelatorioCliente('${x.id}')">Editar</button>
        <button class="btn vermelho" onclick="excluirRelatorioCliente('${x.id}')">Excluir</button>
      </td>
    </tr>`).join("") : `<tr><td colspan="8">Nenhum relatório salvo.</td></tr>`;
}

function editarRelatorioCliente(id){
  const x = gerRelatoriosSalvos.find(item => item.id === id);
  if(!x) return;
  document.getElementById("gerRelatorioId").value = x.id;
  document.getElementById("gerCliente").value = x.cliente || "";
  document.getElementById("gerNumeroNf").value = x.numero_nf || "";
  document.getElementById("gerNumeroPedido").value = x.numero_pedido || "";
  document.getElementById("gerNumeroPedido").dataset.complementosSufixo = "";
  document.getElementById("gerValorPedido").value = valorParaInput(x.valor_pedido || 0);
  document.getElementById("gerValorTotal").value = valorParaInput(x.valor_total || 0);
  document.getElementById("gerDescontoPercentual").value = x.desconto_percentual || "";
  document.getElementById("gerValorComDesconto").value = x.desconto_percentual > 0 ? valorParaInput(x.valor_com_desconto || 0) : "";
  document.getElementById("gerDataEmissao").value = x.data_emissao || "";
  document.getElementById("gerDataSaida").value = x.data_saida || "";
  document.getElementById("gerTransportadora").value = x.transportadora || "";
  document.getElementById("gerFormaPagamento").value = x.forma_pagamento_id || "";
  document.getElementById("gerPrazo").value = x.prazo_id || "";
  document.getElementById("gerFormaPersonalizada").value = x.forma_pagamento || "";
  document.getElementById("gerPrazoPersonalizado").value = x.prazo_texto || "";
  document.getElementById("gerTextoIntroducao").value = x.texto_introducao || "";
  document.getElementById("gerObservacaoPagamento").value = x.observacao_pagamento || "";
  document.getElementById("gerDadosBancarios").value = x.dados_bancarios || "";
  preencherComplementosGeradorRelatorio(x.complementos);
  calcularVencimentosRelatorio();
  atualizarPreviaRelatorio();
  window.scrollTo({top:0,behavior:"smooth"});
}

async function excluirRelatorioCliente(id){
  if(!confirm("Excluir este relatório salvo?")) return;
  const r = await banco.from("email_relatorios_clientes").delete().eq("id",id);
  if(r.error){ alert("Erro ao excluir: "+r.error.message); return; }
  carregarRelatoriosClientes();
}

function limparGeradorRelatorio(){
  preencherComplementosGeradorRelatorio([]);
  document.getElementById("gerRelatorioId").value = "";
  ["gerCliente","gerNumeroNf","gerNumeroPedido","gerValorPedido","gerValorTotal","gerDescontoPercentual","gerValorComDesconto","gerTransportadora","gerFormaPersonalizada","gerPrazoPersonalizado"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("gerFormaPagamento").value = "";
  document.getElementById("gerPrazo").value = "";
  document.getElementById("gerDataEmissao").value = dataHojeInputRelatorio();
  document.getElementById("gerDataSaida").value = dataHojeInputRelatorio();
  gerVencimentosCalculados = [];
  calcularVencimentosRelatorio();
  atualizarPreviaRelatorio();
}

function nomeArquivoRelatorio(){
  const cliente = (document.getElementById("gerCliente")?.value || "relatorio")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-zA-Z0-9]+/g,"_").replace(/^_+|_+$/g,"");
  return `RELATORIO_${cliente || "CLIENTE"}`;
}

async function carregarBibliotecaJsPdfRelatorio(){
  if(window.jspdf?.jsPDF) return;

  await new Promise((resolve,reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Não foi possível carregar a biblioteca de PDF."));
    document.head.appendChild(script);
  });
}

async function imagemUrlParaDataUrlRelatorio(url){
  if(!url) return "";

  try{
    const resposta = await fetch(url,{cache:"no-store"});
    if(!resposta.ok) throw new Error("Imagem não encontrada");
    const blob = await resposta.blob();

    return await new Promise((resolve,reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result);
      leitor.onerror = reject;
      leitor.readAsDataURL(blob);
    });
  }catch(erro){
    console.warn("Não foi possível incorporar a logo:",erro);
    return "";
  }
}

function conteudoTextoRelatorioExportacao(){
  atualizarPreviaRelatorio();

  const d = dadosGeradorRelatorio();
  const assinatura = emailAssinaturaAtiva || null;
  const mensagem = mensagemPagamentoAutomaticaRelatorio(d);
  const linhas = [];

  linhas.push(`${obterSaudacaoRelatorio()} (${d.cliente || "NOME DO CLIENTE"})`);
  linhas.push("");
  linhas.push(d.texto_introducao || "Segue em anexo Pedido e Nota Fiscal da compra efetuada.");
  linhas.push("");
  linhas.push(`Número da Nota Fiscal: ${d.numero_nf || "—"}`);
  linhas.push(`Número do Pedido: ${numeroPedidoExibidoRelatorio(d)}`);
  linhas.push(`Valor do Pedido: ${formatarMoeda(d.valor_pedido)}`);
  linhas.push(`Valor Total dos Pedidos: ${formatarMoeda(d.valor_total)}`);
  d.complementos.forEach((x,i)=>linhas.push(`Complemento ${i+1}: ${formatarMoeda(x.valor)} (${x.incluir_desconto?"com desconto":"sem desconto"})`));


  if(d.desconto_percentual > 0){
    linhas.push(`${tituloValorDescontoRelatorio(d)}: ${formatarMoeda(d.valor_com_desconto)}`);
  }

  linhas.push(`Data de Faturamento: ${formatarDataBrRelatorio(d.data_emissao) || "—"}`);
  linhas.push(`Data da saída: ${formatarDataBrRelatorio(d.data_saida) || "—"}`);
  linhas.push(`Transportadora: ${d.transportadora || "—"}`);
  linhas.push(`Forma de pagamento: ${d.forma_pagamento || "A definir"}${d.prazo_texto ? ` (${d.prazo_texto} dias)` : ""}`);
  linhas.push(mensagem.linha1);

  if(mensagem.linha2) linhas.push(mensagem.linha2);
  if(d.observacao_pagamento) linhas.push(d.observacao_pagamento);

  linhas.push("");
  linhas.push("BANCOS / CONTAS PARA DEPÓSITO:");
  linhas.push("");
  String(d.dados_bancarios || "").split("\n").forEach(linha => linhas.push(linha));

  if(assinatura){
    linhas.push("");
    linhas.push("");
    linhas.push("Atenciosamente,");
    linhas.push(assinatura.nome_remetente || "");
    if(assinatura.setor) linhas.push(assinatura.setor);

    const contatos = [assinatura.telefone_1,assinatura.telefone_2].filter(Boolean);
    if(contatos.length) linhas.push(`Contatos: ${contatos.join(" ou ")}`);
    if(assinatura.whatsapp) linhas.push(`WhatsApp: ${assinatura.whatsapp}`);
    if(assinatura.email_exibido) linhas.push(`E-mail: ${assinatura.email_exibido}`);
    if(assinatura.site) linhas.push(`Site: ${assinatura.site}`);
  }

  return {dados:d,assinatura,linhas};
}

function htmlRelatorioExportacao(logoDataUrl=""){
  const {dados:d,assinatura} = conteudoTextoRelatorioExportacao();
  const mensagem = mensagemPagamentoAutomaticaRelatorio(d);

  const logoHtml = logoDataUrl
    ? `<img src="${logoDataUrl}" style="display:block;max-width:145px;max-height:56px;object-fit:contain;margin:0 auto 12px;">`
    : `<div style="text-align:center;color:#5a4fa3;font-size:28px;font-style:italic;margin-bottom:28px;">Sofisticatto<br><span style="font-size:10px;letter-spacing:5px;">COSMÉTICOS</span></div>`;

  const assinaturaHtml = assinatura ? `
    <div style="margin-top:12px;page-break-inside:avoid;">
      <p style="margin:0 0 4px;">Atenciosamente,</p>
      <strong style="font-size:10pt;">${escaparHtmlEmail(assinatura.nome_remetente || "")}</strong>
      ${assinatura.setor ? `<br>${escaparHtmlEmail(assinatura.setor)}` : ""}
      ${(assinatura.telefone_1 || assinatura.telefone_2) ? `<br>Contatos: ${[assinatura.telefone_1,assinatura.telefone_2].filter(Boolean).map(escaparHtmlEmail).join(" ou ")}` : ""}
      ${assinatura.whatsapp ? `<br>WhatsApp: ${escaparHtmlEmail(assinatura.whatsapp)}` : ""}
      ${assinatura.email_exibido ? `<br>E-mail: ${escaparHtmlEmail(assinatura.email_exibido)}` : ""}
      ${assinatura.site ? `<br>Site: ${escaparHtmlEmail(assinatura.site)}` : ""}
    </div>` : "";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>@page{size:A4;margin:8mm}body{margin:0;background:#fff;color:#171717;font-family:Arial,Helvetica,sans-serif;font-size:9pt;line-height:1.2;overflow-wrap:break-word}p{margin:3px 0}ul{padding-left:18px;margin:6px 0}li{margin:2px 0}h3{font-size:10pt;text-decoration:underline;margin:10px 0 5px}.folha{page-break-inside:avoid}</style>
</head>
<body>
<table class="folha" role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:4px solid #c69af5;border-collapse:separate;box-sizing:border-box;background:#ffffff;"><tr><td style="padding:15px 18px;vertical-align:top;overflow-wrap:break-word;">
  ${logoHtml}
  <p><strong>${escaparHtmlEmail(obterSaudacaoRelatorio())} (${escaparHtmlEmail(d.cliente || "NOME DO CLIENTE")})</strong></p>
  <p>${escaparHtmlEmail(d.texto_introducao || "Segue em anexo Pedido e Nota Fiscal da compra efetuada.")}</p>
  <ul>
    <li><strong>Número da Nota Fiscal:</strong> ${escaparHtmlEmail(d.numero_nf || "—")}</li>
    <li><strong>Número do Pedido:</strong> ${escaparHtmlEmail(numeroPedidoExibidoRelatorio(d))}</li>
    <li><strong>Valor do Pedido:</strong> ${formatarMoeda(d.valor_pedido)}</li>
    <li><strong>Valor Total dos Pedidos:</strong> ${formatarMoeda(d.valor_total)}</li>
    ${htmlComplementosRelatorio(d.complementos)}
    ${d.desconto_percentual > 0 ? `<li><strong>${tituloValorDescontoRelatorio(d)}:</strong> ${formatarMoeda(d.valor_com_desconto)}</li>` : ""}
    <li><strong>Data de Faturamento:</strong> ${formatarDataBrRelatorio(d.data_emissao) || "—"}</li>
    <li><strong>Data da saída:</strong> ${formatarDataBrRelatorio(d.data_saida) || "—"}</li>
    <li><strong>Transportadora:</strong> ${escaparHtmlEmail(d.transportadora || "—")}</li>
    <li><strong>Forma de pagamento:</strong> ${escaparHtmlEmail(d.forma_pagamento || "A definir")}${d.prazo_texto ? ` (${escaparHtmlEmail(d.prazo_texto)} dias)` : ""}</li>
    <li>${escaparHtmlEmail(mensagem.linha1)}</li>
    ${mensagem.linha2 ? `<li>${escaparHtmlEmail(mensagem.linha2)}</li>` : ""}
    ${d.observacao_pagamento ? `<li>${escaparHtmlEmail(d.observacao_pagamento)}</li>` : ""}
  </ul>
  <h3>BANCOS / CONTAS PARA DEPÓSITO:</h3>
  <div style="white-space:pre-line;">${escaparHtmlEmail(d.dados_bancarios || "")}</div>
  ${assinaturaHtml}
</td></tr></table>
</body>
</html>`;
}

async function gerarDocumentoPdfRelatorio(){
  // V507: A4 retrato em uma folha, sem assinatura com logo duplicada.
  // Todo texto e preservado; em documentos extraordinariamente longos,
  // o gerador avisa em vez de cortar nomes ou imprimir pagina incompleta.
  await carregarBibliotecaJsPdfRelatorio();
  const {jsPDF} = window.jspdf;
  const {linhas} = conteudoTextoRelatorioExportacao();
  const doc = new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
  const logoDataUrl = await imagemUrlParaDataUrlRelatorio(RELATORIO_LOGO_OFICIAL_V478);
  const margemX=18, larguraTexto=174, inicioTexto=37, limiteInferior=278;
  const entradas=[];
  let brancoAnterior=false;
  for(const original of linhas){
    const texto=String(original??"").trim();
    if(!texto){
      if(!brancoAnterior && entradas.length)entradas.push({texto:""});
      brancoAnterior=true;
      continue;
    }
    brancoAnterior=false;
    entradas.push({texto,negrito:/^(BANCOS \/ CONTAS|Número da|Valor |Data |Transportadora|Forma de pagamento|Atenciosamente)/i.test(texto)});
  }
  while(entradas.length&&!entradas[entradas.length-1].texto)entradas.pop();

  function preparar(fonte){
    const passo=fonte*0.352778*1.20;
    const itens=[];
    let usado=0;
    for(let i=0;i<entradas.length;i++){
      const item=entradas[i];
      if(!item.texto){
        // Os espaços entre bancos e assinatura são reduzidos no PDF.
        const distancia=1.5;
        usado+=distancia;itens.push({distancia});
        continue;
      }
      const negrito=item.negrito || (i>0 && entradas[i-1].texto==="Atenciosamente,");
      doc.setFont("helvetica",negrito?"bold":"normal");
      doc.setFontSize(fonte);
      const partes=doc.splitTextToSize(item.texto,larguraTexto);
      const distancia=partes.length*passo + (item.texto==="BANCOS / CONTAS PARA DEPÓSITO:"?1.3:0);
      usado+=distancia;itens.push({partes,distancia,negrito});
    }
    return {itens,usado,passo,fonte};
  }

  let desenho=null;
  for(let fonte=10.5;fonte>=8.0;fonte-=0.25){
    const candidato=preparar(fonte);
    if(inicioTexto+candidato.usado<=limiteInferior){desenho=candidato;break;}
  }
  if(!desenho)throw new Error("O relatório excede uma folha A4 mesmo com fonte compacta. Revise os textos adicionais para evitar cortes.");

  doc.setDrawColor(198,154,245);
  doc.setLineWidth(1.1);
  doc.rect(6,6,198,285);
  if(logoDataUrl){
    const formato=String(logoDataUrl).startsWith("data:image/png")?"PNG":"JPEG";
    const dim=doc.getImageProperties(logoDataUrl);
    const fator=Math.min(49/dim.width,19/dim.height);
    const w=dim.width*fator,h=dim.height*fator;
    doc.addImage(logoDataUrl,formato,105-w/2,10+(19-h)/2,w,h,undefined,"FAST");
  }else{
    doc.setFont("helvetica","italic");
    doc.setTextColor(90,79,163);doc.setFontSize(21);
    doc.text("Sofisticatto",105,20,{align:"center"});
    doc.setFontSize(8);doc.text("COSMÉTICOS",105,26,{align:"center"});
  }
  doc.setTextColor(20,20,20);
  let y=inicioTexto;
  for(const item of desenho.itens){
    if(!item.partes){y+=item.distancia;continue;}
    doc.setFont("helvetica",item.negrito?"bold":"normal");
    doc.setFontSize(desenho.fonte);
    doc.text(item.partes,margemX,y+desenho.passo*0.78,{lineHeightFactor:1.20});
    y+=item.distancia;
  }
  return doc;
}

async function baixarRelatorioPDF(){
  try{
    const doc = await gerarDocumentoPdfRelatorio();
    doc.save(nomeArquivoRelatorio()+".pdf");
  }catch(erro){
    console.error("Erro ao gerar PDF:",erro);
    alert("Não foi possível gerar o PDF: "+erro.message);
  }
}

async function adicionarRelatorioAoEnvio(){
  try{
    const cliente = document.getElementById("gerCliente")?.value.trim() || "";
    if(!cliente){
      alert("Informe o nome do cliente antes de adicionar o relatório ao envio.");
      return;
    }

    const doc = await gerarDocumentoPdfRelatorio();
    const blob = doc.output("blob");

    const numeroPedido = document.getElementById("gerNumeroPedido")?.value.trim();
    const numeroNf = document.getElementById("gerNumeroNf")?.value.trim();

    let descricao = "Relatorio";
    if(numeroPedido) descricao += `_Pedido_${numeroPedido}`;
    if(numeroNf) descricao += `_NF_${numeroNf}`;

    const nomeArquivo = `${cliente} - ${descricao}.pdf`;
    const arquivoPdf = new File([blob],nomeArquivo,{type:"application/pdf",lastModified:Date.now()});

    const chaveArquivo = chaveArquivoEmail(arquivoPdf);
    const jaExiste = emailArquivosSelecionados.some(item => chaveArquivoEmail(item) === chaveArquivo);

    if(!jaExiste){
      adicionarArquivosEmail([arquivoPdf]);
    }else{
      prepararEnviosEmail();
    }

    mostrarAbaEmail("preparar");

    mostrarAvisoEmail(
      jaExiste
        ? `O relatório de ${cliente} já estava na preparação de envio.`
        : `Relatório de ${cliente} adicionado à preparação de envio. Agora você pode acrescentar outros arquivos; eles serão unidos ao mesmo cliente.`,
      true
    );

    document.getElementById("emailSubPreparar")?.scrollIntoView({behavior:"smooth",block:"start"});
  }catch(erro){
    console.error("Erro ao adicionar relatório ao envio:",erro);
    alert("Não foi possível adicionar o relatório ao envio: "+erro.message);
  }
}

async function baixarRelatorioWord(){
  try{
    atualizarPreviaRelatorio();

    const assinatura = emailAssinaturaAtiva || null;
    const logoDataUrl = await imagemUrlParaDataUrlRelatorio(RELATORIO_LOGO_OFICIAL_V478);
    const conteudo = htmlRelatorioExportacao(logoDataUrl);

    const blob = new Blob(["\ufeff",conteudo],{
      type:"application/msword;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeArquivoRelatorio()+".doc";
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url),3000);
  }catch(erro){
    console.error("Erro ao gerar Word:",erro);
    alert("Não foi possível gerar o Word: "+erro.message);
  }
}

function imprimirRelatorioCliente(){
  const folha=document.getElementById("gerFolhaRelatorio");
  if(!folha){alert("Prévia do relatório não encontrada.");return;}
  const janela=window.open("","_blank","width=950,height=850");
  if(!janela){alert("Permita janelas pop-up para imprimir o relatório.");return;}
  // A janela de impressão precisa de CSS próprio: sem isso a logo cresce
  // para o tamanho original e o texto usa a fonte padrão do navegador.
  const css=`
    @page{size:A4 portrait;margin:8mm}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:#fff;color:#171717;font-family:Arial,Helvetica,sans-serif;font-size:9pt;line-height:1.2;print-color-adjust:exact;-webkit-print-color-adjust:exact}
    .relatorio-moldura-impressao{display:none;pointer-events:none}
    .relatorio-folha{box-sizing:border-box;width:100%;max-width:188mm;min-height:0;margin:0 auto;padding:6mm 7mm;border:0;box-shadow:none;background:#fff;overflow-wrap:break-word;word-break:normal}
    .relatorio-folha-logo{display:block;width:auto;height:auto;max-width:44mm;max-height:18mm;object-fit:contain;margin:0 auto 4mm}
    .relatorio-folha p{margin:1.3mm 0}
    .relatorio-folha ul{margin:1.7mm 0 3mm;padding-left:6mm}
    .relatorio-folha li{margin:.7mm 0;break-inside:avoid}
    .relatorio-folha h3{font-size:10pt;text-decoration:underline;margin:3.5mm 0 1.5mm;break-after:avoid}
    .relatorio-assinatura-doc{margin-top:4mm;break-inside:avoid}
    .relatorio-assinatura-doc strong{font-size:9.5pt}
    img{max-width:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}
    @media screen{body{padding:8mm;background:#eee}.relatorio-folha{background:white;border:1.1mm solid #c69af5;padding:8mm;box-shadow:0 2px 14px #bbb}}
    @media print{html,body{width:auto;background:#fff}.relatorio-moldura-impressao{display:block;position:fixed;inset:0;border:1.1mm solid #c69af5;z-index:2}.relatorio-folha{padding:5mm 7mm!important;border:0!important;box-shadow:none!important}}
  `;
  janela.document.open();
  janela.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>'+nomeArquivoRelatorio()+'</title><style>'+css+'</style></head><body><div class="relatorio-moldura-impressao" aria-hidden="true"></div><main class="relatorio-folha">'+folha.innerHTML+'</main></body></html>');
  janela.document.close();
  // Aguarda a logo e as fontes carregarem antes de abrir a impressão.
  const preparar=async()=>{
    try{
      await Promise.all(Array.from(janela.document.images).map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
      if(janela.document.fonts?.ready)await janela.document.fonts.ready;
      janela.focus();
      janela.print();
    }catch(erro){console.error("Falha ao preparar impressão do relatório:",erro);}
  };
  if(janela.document.readyState==="complete")preparar();
  else janela.addEventListener("load",preparar,{once:true});
}


/* =========================================================
   ETIQUETAS DE ENTREGA 150 × 100 MM
   ========================================================= */
async function carregarBibliotecasEtiqueta(){
  const promessas = [];

  if(!window.QRCode){
    promessas.push(new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
      script.onload=resolve;
      script.onerror=()=>reject(new Error("Falha ao carregar QR Code."));
      document.head.appendChild(script);
    }));
  }

  if(!window.JsBarcode){
    promessas.push(new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js";
      script.onload=resolve;
      script.onerror=()=>reject(new Error("Falha ao carregar código de barras."));
      document.head.appendChild(script);
    }));
  }

  if(!window.html2canvas){
    promessas.push(new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
      script.onload=resolve;
      script.onerror=()=>reject(new Error("Falha ao carregar gerador de imagem."));
      document.head.appendChild(script);
    }));
  }

  if(!window.jspdf?.jsPDF){
    promessas.push(new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
      script.onload=resolve;
      script.onerror=()=>reject(new Error("Falha ao carregar gerador de PDF."));
      document.head.appendChild(script);
    }));
  }

  await Promise.all(promessas);
}

async function inicializarModuloEtiquetas(){
  if(!garantirFinanceiroEmail()) return;

  try{
    await carregarBibliotecasEtiqueta();
    await carregarHistoricoEtiquetas();
    montarListaFaixasPedidoEtiqueta();
    atualizarValoresAjustesEtiqueta();
    atualizarPreviewEtiqueta();
  }catch(erro){
    console.error("Erro no módulo de etiquetas:",erro);
    alert(erro.message);
  }
}


const ETQ_AJUSTES_PADRAO={
  destino:0,endereco:0,bairro:0,cep:0,cidade:0,nf:0,volume:0,chave:0,
  logo:0,qr:0,barcodeLargura:0,barcodeAltura:0
};
let etqAjustesTamanho=carregarTamanhosEtiqueta();

function carregarTamanhosEtiqueta(){
  try{
    return {...ETQ_AJUSTES_PADRAO,...JSON.parse(localStorage.getItem("sofisticatto_etiqueta_tamanhos") || "{}")};
  }catch{
    return {...ETQ_AJUSTES_PADRAO};
  }
}

function salvarTamanhosEtiqueta(){
  localStorage.setItem("sofisticatto_etiqueta_tamanhos",JSON.stringify(etqAjustesTamanho));
}

function ajustarTamanhoEtiqueta(campo,delta){
  const limites={
    destino:[-10,24],endereco:[-10,24],bairro:[-10,24],cep:[-10,24],
    cidade:[-10,24],nf:[-10,24],volume:[-10,24],chave:[-5,12],
    logo:[-100,100],qr:[-35,40],barcodeLargura:[-160,120],barcodeAltura:[-20,50]
  };
  const [min,max]=limites[campo] || [-50,50];
  etqAjustesTamanho[campo]=Math.max(min,Math.min(max,Number(etqAjustesTamanho[campo] || 0)+Number(delta)));
  salvarTamanhosEtiqueta();
  atualizarValoresAjustesEtiqueta();
  atualizarPreviewEtiqueta();
}

function restaurarTamanhosEtiqueta(){
  etqAjustesTamanho={...ETQ_AJUSTES_PADRAO};
  salvarTamanhosEtiqueta();
  atualizarValoresAjustesEtiqueta();
  atualizarPreviewEtiqueta();
}

function atualizarValoresAjustesEtiqueta(){
  const mapa={
    destino:"etqValDestino",endereco:"etqValEndereco",bairro:"etqValBairro",
    cep:"etqValCep",cidade:"etqValCidade",nf:"etqValNf",volume:"etqValVolume",
    chave:"etqValChave",logo:"etqValLogo",qr:"etqValQr",
    barcodeLargura:"etqValBarcodeLargura",barcodeAltura:"etqValBarcodeAltura"
  };
  Object.entries(mapa).forEach(([campo,id])=>{
    const el=document.getElementById(id);
    if(!el) return;
    const valor=Number(etqAjustesTamanho[campo] || 0);
    el.textContent=valor===0 ? "Padrão" : `${valor>0?"+":""}${valor}`;
  });

  const transp=document.getElementById("etqValTransportadora");
  const seletorTransp=document.getElementById("etqTransportadoraFonte");
  if(transp && seletorTransp){
    transp.textContent=seletorTransp.value==="auto" ? "Automático" : seletorTransp.value;
  }
}

function aplicarAjustesTamanhoEtiqueta(etiqueta,ajustes=etqAjustesTamanho){
  if(!etiqueta) return;

  const campos=[
    ["destino",".etiqueta-destino",23],
    ["endereco",".etiqueta-endereco",18],
    ["bairro",".etiqueta-bairro",18],
    ["cep",".etiqueta-cep",17],
    ["cidade",".etiqueta-cidade",18],
    ["nf",".etiqueta-nf",22],
    ["volume",".etiqueta-volume",22],
    ["chave",".etiqueta-chave",10]
  ];

  campos.forEach(([campo,seletor,tamanhoPadrao])=>{
    const elemento=etiqueta.querySelector(seletor);
    if(!elemento) return;

    // Usa sempre o tamanho padrão fixo como base.
    // Isso impede que o ajuste seja somado novamente toda vez que
    // qualquer outro botão atualizar a prévia.
    const ajuste=Number(ajustes[campo] || 0);
    elemento.style.fontSize=`${Math.max(7,tamanhoPadrao+ajuste)}px`;
  });

  const logo=etiqueta.querySelector(".etiqueta-logo");
  if(logo){
    const base=264;
    const largura=Math.max(120,base+Number(ajustes.logo || 0));
    logo.style.width=`${largura}px`;
    logo.style.maxWidth=`${largura}px`;
    logo.style.height="117px";
    logo.style.maxHeight="117px";
    logo.style.objectFit="contain";
  }

  const qr=etiqueta.querySelector(".etiqueta-qr");
  if(qr){
    const tamanho=Math.max(45,83+Number(ajustes.qr || 0));
    qr.style.width=`${tamanho}px`;
    qr.style.height=`${tamanho}px`;
    const imagem=qr.querySelector("canvas,img");
    if(imagem){
      imagem.style.width=`${tamanho}px`;
      imagem.style.height=`${tamanho}px`;
    }
  }

  const barcode=etiqueta.querySelector(".etiqueta-barcode");
  if(barcode){
    const larguraBase=454;
    const largura=Math.max(250,Math.min(490,larguraBase+Number(ajustes.barcodeLargura || 0)));
    const altura=Math.max(16,34+Number(ajustes.barcodeAltura || 0));

    barcode.style.width=`${largura}px`;
    barcode.style.height=`${altura}px`;

    // Centraliza o código de barras dentro da área útil da etiqueta.
    const larguraEtiqueta=etiqueta.getBoundingClientRect().width || 567;
    const areaUtilEsquerda=19;   // aproximadamente 5 mm
    const areaUtilDireita=95;    // reserva para a transportadora
    const centroUtil=(areaUtilEsquerda + (larguraEtiqueta-areaUtilDireita))/2;

    barcode.style.left=`${Math.max(0,centroUtil-(largura/2))}px`;
    barcode.style.right="auto";

    const chave=etiqueta.querySelector(".etiqueta-chave");
    if(chave){
      chave.style.width=`${largura}px`;
      chave.style.left=barcode.style.left;
      chave.style.right="auto";
    }
  }
}

function dadosEtiquetaFormulario(){
  return {
    cliente:document.getElementById("etqCliente")?.value.trim() || "",
    endereco:document.getElementById("etqEndereco")?.value.trim().toUpperCase() || "",
    bairro:document.getElementById("etqBairro")?.value.trim().toUpperCase() || "",
    cep:document.getElementById("etqCep")?.value.trim() || "",
    cidade:document.getElementById("etqCidade")?.value.trim().toUpperCase() || "",
    uf:document.getElementById("etqUf")?.value.trim().toUpperCase() || "",
    numero_nf:document.getElementById("etqNf")?.value.trim() || "",
    quantidade_volumes:Math.max(1,parseInt(document.getElementById("etqVolumes")?.value || "1",10) || 1),
    transportadora:document.getElementById("etqTransportadora")?.value.trim().toUpperCase() || "",
    transportadora_duas_linhas:document.getElementById("etqTransportadoraDuasLinhas")?.checked || false,
    transportadora_fonte:document.getElementById("etqTransportadoraFonte")?.value || "auto",
    pedidos_faixas:etiquetaPedidosFaixas.map(item=>({...item})),
    ajustes_tamanho:{...etqAjustesTamanho},
    chave_nfe:(document.getElementById("etqChave")?.value || "").replace(/\D/g,"").slice(0,44)
  };
}

function formatarCepEtiquetaCampo(campo){
  const numeros=String(campo.value || "").replace(/\D/g,"").slice(0,8);
  campo.value=numeros.length>5 ? `${numeros.slice(0,5)}-${numeros.slice(5)}` : numeros;
}

function formatarCepEtiqueta(valor){
  const numeros=String(valor || "").replace(/\D/g,"").slice(0,8);
  return numeros.length===8 ? `${numeros.slice(0,5)}-${numeros.slice(5)}` : (valor || "");
}

function formatarNfEtiqueta(valor){
  const numero=String(valor || "").replace(/\D/g,"");
  if(!numero) return "—";
  return numero.replace(/\B(?=(\d{3})+(?!\d))/g,".");
}

function formatarVolumeEtiqueta(atual,total){
  const tamanho=Math.max(2,String(total).length);
  return `${String(atual).padStart(tamanho,"0")} / ${String(total).padStart(tamanho,"0")}`;
}

function logoEtiquetaUrl(){
  // Etiquetas da Sofisticatto utilizam a marca local oficial.
  // A antiga assinatura de e-mail pode apontar para Storage de um Supabase já desativado.
  return "/assets/sofisticatto-logo.jpeg";
}

function montarQrEtiqueta(elemento){
  if(!window.QRCode || !elemento) return;
  elemento.innerHTML="";
  new QRCode(elemento,{
    text:ETIQUETA_INSTAGRAM_URL,
    width:112,
    height:112,
    colorDark:"#000000",
    colorLight:"#ffffff",
    correctLevel:QRCode.CorrectLevel.M
  });
}

function montarBarcodeEtiqueta(elemento,chave){
  if(!window.JsBarcode || !elemento) return;
  elemento.innerHTML="";
  if(!chave){
    elemento.setAttribute("viewBox","0 0 500 80");
    elemento.innerHTML='<text x="250" y="45" text-anchor="middle" font-size="22">CHAVE DA NF-E</text>';
    return;
  }
  JsBarcode(elemento,chave,{
    format:"CODE128",
    displayValue:false,
    margin:0,
    height:38,
    width:1.12,
    background:"#ffffff",
    lineColor:"#000000"
  });
}

function quebrarTransportadoraEmDuasLinhas(texto){
  const nome=String(texto || "").trim();
  if(!nome) return [""];

  const palavras=nome.split(/\s+/);
  if(palavras.length===1){
    const meio=Math.ceil(nome.length/2);
    return [nome.slice(0,meio),nome.slice(meio)];
  }

  let melhor=[nome,""];
  let menorDiferenca=Infinity;

  for(let i=1;i<palavras.length;i++){
    const primeira=palavras.slice(0,i).join(" ");
    const segunda=palavras.slice(i).join(" ");
    const diferenca=Math.abs(primeira.length-segunda.length);

    if(diferenca<menorDiferenca){
      menorDiferenca=diferenca;
      melhor=[primeira,segunda];
    }
  }

  return melhor;
}

function tamanhoFonteTransportadora(texto,duasLinhas){
  const tamanho=String(texto || "").replace(/\s+/g,"").trim().length;

  if(duasLinhas){
    if(tamanho>32) return "3.8mm";
    if(tamanho>24) return "4.5mm";
    if(tamanho>18) return "5.2mm";
    if(tamanho>12) return "6mm";
    return "7mm";
  }

  if(tamanho<=5) return "8.5mm";
  if(tamanho<=7) return "6.2mm";
  if(tamanho<=9) return "5.1mm";
  if(tamanho<=12) return "4.1mm";
  if(tamanho<=16) return "3.4mm";
  if(tamanho<=22) return "2.9mm";
  return "2.5mm";
}

function fonteTransportadoraEscolhida(texto,duasLinhas,fonte){
  const seletor=document.getElementById("etqTransportadoraFonte");
  const valor=fonte??seletor?.value??"auto";

  if(valor!=="auto"){
    const n=parseFloat(valor);if(Number.isFinite(n))return `${Math.max(12,Math.min(72,n))}px`;
  }

  return tamanhoFonteTransportadora(texto,duasLinhas);
}

function ajustarFonteTransportadora(delta){
  const seletor=document.getElementById("etqTransportadoraFonte");
  if(!seletor) return;

  let atual;
  if(seletor.value==="auto"){
    const automatico=tamanhoFonteTransportadora(
      document.getElementById("etqTransportadora")?.value || "",
      document.getElementById("etqTransportadoraDuasLinhas")?.checked || false
    );
    atual=Math.round(parseFloat(automatico) * 3.7795275591);
  }else{
    atual=parseFloat(seletor.value);
  }

  atual=Math.max(12,Math.min(72,atual+delta));
  atual=Math.round(atual);

  let opcao=[...seletor.options].find(item=>parseFloat(item.value)===atual);
  if(!opcao){
    opcao=document.createElement("option");
    opcao.value=`${atual}px`;
    opcao.textContent=`${atual}px`;
    seletor.appendChild(opcao);
  }

  seletor.value=opcao.value;
  atualizarPreviewEtiqueta();
}


function pedidoParaVolumeEtiqueta(volume,faixas=etiquetaPedidosFaixas){
  const numero=Number(volume);
  return (faixas || []).find(item=>numero>=Number(item.inicio) && numero<=Number(item.fim)) || null;
}

function fonteAutomaticaPedidoEtiqueta(texto){
  const tamanho=String(texto || "").length;
  return tamanho>18 ? 13 : tamanho>14 ? 15 : tamanho>10 ? 17 : 20;
}

function ajustarFontePedidoEtiqueta(elemento,texto,fonte="auto"){
  if(!elemento) return;
  const tamanhoPx=fonte && fonte!=="auto"
    ? Math.max(12,Math.min(72,Number(fonte) || 24))
    : fonteAutomaticaPedidoEtiqueta(texto);
  elemento.style.fontSize=`${tamanhoPx}px`;
}

function definirOpcaoFontePedido(select,valor){
  if(!select) return;
  const normalizado=valor==="auto" ? "auto" : String(Math.max(12,Math.min(72,Number(valor) || 24)));
  let opcao=[...select.options].find(item=>item.value===normalizado);
  if(!opcao && normalizado!=="auto"){
    opcao=document.createElement("option");
    opcao.value=normalizado;
    opcao.textContent=`${normalizado}px`;
    select.appendChild(opcao);
  }
  select.value=normalizado;
}

function ajustarFonteNovaFaixaPedido(delta){
  const select=document.getElementById("etqPedidoFonte");
  if(!select) return;
  let atual=select.value==="auto"
    ? fonteAutomaticaPedidoEtiqueta(document.getElementById("etqPedidoNome")?.value || "")
    : Number(select.value);
  atual=Math.max(12,Math.min(72,atual+delta));
  definirOpcaoFontePedido(select,atual);
}

function ajustarFonteFaixaPedido(id,delta){
  const item=etiquetaPedidosFaixas.find(faixa=>faixa.id===id);
  if(!item) return;
  let atual=item.fonte==="auto" || !item.fonte
    ? fonteAutomaticaPedidoEtiqueta(item.nome)
    : Number(item.fonte);
  atual=Math.max(12,Math.min(72,atual+delta));
  item.fonte=String(atual);
  montarListaFaixasPedidoEtiqueta();
  atualizarPreviewEtiqueta();
}

function montarListaFaixasPedidoEtiqueta(){
  const lista=document.getElementById("etqPedidosLista");
  if(!lista) return;

  lista.innerHTML=etiquetaPedidosFaixas.length
    ? etiquetaPedidosFaixas
        .slice()
        .sort((a,b)=>a.inicio-b.inicio)
        .map(item=>`
          <div class="etiqueta-pedido-item">
            <strong>${escaparHtmlEmail(item.nome)}</strong>
            <span>VOL ${String(item.inicio).padStart(2,"0")}–${String(item.fim).padStart(2,"0")}</span>
            <span>${item.fonte && item.fonte!=="auto" ? escaparHtmlEmail(item.fonte)+"px" : "Automático"}</span>
            <div class="pedido-fonte-acoes">
              <button type="button" onclick="ajustarFonteFaixaPedido('${item.id}',-2)">A−</button>
              <button type="button" onclick="ajustarFonteFaixaPedido('${item.id}',2)">A+</button>
            </div>
            <button type="button" onclick="removerFaixaPedidoEtiqueta('${item.id}')">Excluir</button>
          </div>`).join("")
    : '<small style="color:#7d73bd;">Nenhuma identificação adicionada.</small>';
}

function adicionarFaixaPedidoEtiqueta(){
  const nome=(document.getElementById("etqPedidoNome")?.value || "").trim().toUpperCase();
  const inicio=parseInt(document.getElementById("etqPedidoInicio")?.value || "0",10);
  const fim=parseInt(document.getElementById("etqPedidoFim")?.value || "0",10);
  const fonte=document.getElementById("etqPedidoFonte")?.value || "auto";
  const total=Math.max(1,parseInt(document.getElementById("etqVolumes")?.value || "1",10));

  if(!nome){
    alert("Informe o nome ou a identificação do pedido.");
    return;
  }
  if(!inicio || !fim || inicio<1 || fim<inicio){
    alert("Informe uma faixa de volumes válida. Exemplo: do volume 1 até o volume 5.");
    return;
  }
  if(fim>total){
    alert(`O volume final não pode ser maior que a quantidade total de volumes (${total}).`);
    return;
  }

  const conflito=etiquetaPedidosFaixas.find(item=>inicio<=item.fim && fim>=item.inicio);
  if(conflito){
    alert(`Essa faixa coincide com ${conflito.nome}, volumes ${conflito.inicio} a ${conflito.fim}.`);
    return;
  }

  etiquetaPedidosFaixas.push({
    id:`faixa_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    nome,
    inicio,
    fim,
    fonte
  });

  document.getElementById("etqPedidoNome").value="";
  document.getElementById("etqPedidoInicio").value="";
  document.getElementById("etqPedidoFim").value="";
  document.getElementById("etqPedidoFonte").value="auto";
  montarListaFaixasPedidoEtiqueta();
  atualizarPreviewEtiqueta();
}

function removerFaixaPedidoEtiqueta(id){
  etiquetaPedidosFaixas=etiquetaPedidosFaixas.filter(item=>item.id!==id);
  montarListaFaixasPedidoEtiqueta();
  atualizarPreviewEtiqueta();
}


function atualizarPreviewsFaixasEtiqueta(){
  const secao=document.getElementById("etqFaixasPreview");
  const grid=document.getElementById("etqFaixasPreviewGrid");
  if(!secao || !grid) return;

  const d=dadosEtiquetaFormulario();
  const faixas=(d.pedidos_faixas || []).slice().sort((a,b)=>Number(a.inicio)-Number(b.inicio));

  if(!faixas.length){
    secao.style.display="none";
    grid.innerHTML="";
    return;
  }

  secao.style.display="block";
  grid.innerHTML="";

  faixas.forEach(faixa=>{
    const volume=Math.max(1,Number(faixa.inicio) || 1);
    const card=document.createElement("div");
    card.className="etiqueta-faixa-card";

    const titulo=document.createElement("div");
    titulo.className="etiqueta-faixa-titulo";
    titulo.textContent=`${faixa.nome} — volumes ${String(faixa.inicio).padStart(2,"0")} a ${String(faixa.fim).padStart(2,"0")}`;

    const wrap=document.createElement("div");
    wrap.className="etiqueta-mini-wrap";
    wrap.appendChild(criarElementoEtiqueta(d,volume));

    card.appendChild(titulo);
    card.appendChild(wrap);
    grid.appendChild(card);
  });
}



let enderecoXmlPendenteEtiqueta=null;
let resolverEscolhaEnderecoEtiqueta=null;

function formatarEnderecoEscolhaEtiqueta(dados){
  const enderecoNumero=[dados.endereco,dados.numero].filter(Boolean).join(", ");
  const enderecoCompleto=[enderecoNumero,dados.complemento].filter(Boolean).join(" - ");
  return [
    enderecoCompleto,
    dados.bairro ? `Bairro: ${dados.bairro}` : "",
    dados.cep ? `CEP: ${formatarCepEtiqueta(dados.cep)}` : "",
    [dados.cidade,dados.uf].filter(Boolean).join("/")
  ].filter(Boolean).map(escaparHtmlEmail).join("<br>") || "Endereço não informado.";
}

function cadastroPossuiEnderecoLogistico(cliente){
  return !!(cliente && (cliente.endereco || cliente.bairro || cliente.cep || cliente.cidade || cliente.uf));
}

// V467 — busca de CEP exclusivamente para "Cadastrar outro endereço".
// O resultado é uma sugestão editável; número/complemento nunca são preenchidos
// nem modificados pela consulta. Nenhum dado é gravado sem escolha do usuário.
let novoEtqCepSequenciaV467=0;
let novoEtqCepTimerV467=null;
let novoEtqCepAbortV467=null;
let novoEtqCepUltimoV467='';
const novoEtqCepAutoV467={};
function cancelarConsultaCepNovoEnderecoEtiqueta(){
  novoEtqCepSequenciaV467++;
  if(novoEtqCepTimerV467!==null){clearTimeout(novoEtqCepTimerV467);novoEtqCepTimerV467=null;}
  if(novoEtqCepAbortV467){novoEtqCepAbortV467.abort();novoEtqCepAbortV467=null;}
}
function statusCepNovoEnderecoEtiqueta(msg,erro=false){
  const el=document.getElementById('novoEtqCepStatus');
  if(!el)return;
  el.textContent=msg;
  el.style.color=erro?'#a72236':'#64558a';
}
function limparNovoEnderecoEtiqueta(){
  cancelarConsultaCepNovoEnderecoEtiqueta();
  novoEtqCepUltimoV467='';
  Object.keys(novoEtqCepAutoV467).forEach(k=>delete novoEtqCepAutoV467[k]);
  ["novoEtqEndereco","novoEtqNumero","novoEtqComplemento","novoEtqBairro",
   "novoEtqCep","novoEtqCidade","novoEtqUf"].forEach(id=>{
    const campo=document.getElementById(id);
    if(campo) campo.value="";
  });
  statusCepNovoEnderecoEtiqueta('Informe um CEP para preencher rua, bairro, cidade e UF.');
}
function agendarBuscaCepNovoEnderecoEtiqueta(){
  cancelarConsultaCepNovoEnderecoEtiqueta();
  const cep=String(document.getElementById('novoEtqCep')?.value||'').replace(/\D/g,'');
  if(cep.length!==8){
    novoEtqCepUltimoV467='';
    statusCepNovoEnderecoEtiqueta('Informe os 8 dígitos do CEP. Os campos podem ser preenchidos manualmente.');
    return;
  }
  if(cep===novoEtqCepUltimoV467){statusCepNovoEnderecoEtiqueta('Endereço consultado. Você pode editar qualquer campo.');return;}
  statusCepNovoEnderecoEtiqueta('Consultando CEP...');
  novoEtqCepTimerV467=setTimeout(()=>{
    novoEtqCepTimerV467=null;
    consultarCepNovoEnderecoEtiqueta();
  },350);
}
async function consultarCepNovoEnderecoEtiqueta(){
  const campoCep=document.getElementById('novoEtqCep');
  const cep=String(campoCep?.value||'').replace(/\D/g,'');
  if(cep.length!==8)return;
  if(document.querySelector('input[name="enderecoEtiquetaEscolhido"]:checked')?.value!=='novo')return;
  if(cep===novoEtqCepUltimoV467)return;
  cancelarConsultaCepNovoEnderecoEtiqueta();
  const sequencia=novoEtqCepSequenciaV467;
  const controller=new AbortController();
  novoEtqCepAbortV467=controller;
  const ids=['novoEtqEndereco','novoEtqBairro','novoEtqCidade','novoEtqUf'];
  const antes=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)?.value||'']));
  statusCepNovoEnderecoEtiqueta('Consultando CEP...');
  try{
    const res=await fetch('https://viacep.com.br/ws/'+cep+'/json/',{
      signal:controller.signal,headers:{Accept:'application/json'}
    });
    if(!res.ok)throw Error('Serviço de CEP indisponível');
    const dados=await res.json();
    // Não aplicar respostas atrasadas de outro CEP ou de um modal fechado.
    if(sequencia!==novoEtqCepSequenciaV467 ||
       String(campoCep?.value||'').replace(/\D/g,'')!==cep ||
       document.getElementById('modalEscolherEnderecoEtiqueta')?.style.display==='none' ||
       document.querySelector('input[name="enderecoEtiquetaEscolhido"]:checked')?.value!=='novo')return;
    if(dados?.erro===true || dados?.erro==='true'){
      statusCepNovoEnderecoEtiqueta('CEP não encontrado. Confira os números ou preencha manualmente.',true);
      return;
    }
    const encontrados={
      novoEtqEndereco:String(dados?.logradouro||'').trim(),
      novoEtqBairro:String(dados?.bairro||'').trim(),
      novoEtqCidade:String(dados?.localidade||'').trim(),
      novoEtqUf:String(dados?.uf||'').trim().toUpperCase()
    };
    for(const id of ids){
      const el=document.getElementById(id),valor=encontrados[id];
      if(!el || !valor)continue; // CEP geral pode não trazer rua/bairro.
      const atual=el.value;
      // Mantém qualquer preenchimento manual, inclusive feito durante o fetch.
      if(atual!==antes[id] || (atual.trim() && atual!==novoEtqCepAutoV467[id]))continue;
      el.value=valor;
      novoEtqCepAutoV467[id]=valor;
    }
    novoEtqCepUltimoV467=cep;
    statusCepNovoEnderecoEtiqueta('CEP localizado. Confira o número e edite o que precisar.');
  }catch(e){
    if(e?.name!=='AbortError' && sequencia===novoEtqCepSequenciaV467)
      statusCepNovoEnderecoEtiqueta('Não foi possível consultar agora. Preencha manualmente ou tente novamente.',true);
  }finally{
    if(novoEtqCepAbortV467===controller)novoEtqCepAbortV467=null;
  }
}

function alternarNovoEnderecoEtiqueta(){
  const opcao=document.querySelector('input[name="enderecoEtiquetaEscolhido"]:checked')?.value;
  const box=document.getElementById("novoEnderecoEtiquetaBox");
  if(box) box.style.display=opcao==="novo" ? "block" : "none";
  if(opcao!=="novo")cancelarConsultaCepNovoEnderecoEtiqueta();
}

function dadosNovoEnderecoEtiqueta(){
  return {
    endereco:document.getElementById("novoEtqEndereco")?.value.trim() || "",
    numero:document.getElementById("novoEtqNumero")?.value.trim() || "",
    complemento:document.getElementById("novoEtqComplemento")?.value.trim() || "",
    bairro:document.getElementById("novoEtqBairro")?.value.trim() || "",
    cep:document.getElementById("novoEtqCep")?.value.trim() || "",
    cidade:document.getElementById("novoEtqCidade")?.value.trim() || "",
    uf:document.getElementById("novoEtqUf")?.value.trim().toUpperCase() || ""
  };
}

function abrirEscolhaEnderecoEtiqueta(cliente,dadosXml){
  return new Promise(resolve=>{
    enderecoXmlPendenteEtiqueta={cliente,dadosXml};
    resolverEscolhaEnderecoEtiqueta=resolve;

    document.getElementById("enderecoCadastradoPrevia").innerHTML=
      formatarEnderecoEscolhaEtiqueta({
        endereco:cliente.endereco || "",
        numero:cliente.numero || "",
        complemento:cliente.complemento || "",
        bairro:cliente.bairro || "",
        cep:cliente.cep || "",
        cidade:cliente.cidade || "",
        uf:cliente.uf || ""
      });

    document.getElementById("enderecoXmlPrevia").innerHTML=
      formatarEnderecoEscolhaEtiqueta(dadosXml);

    document.querySelectorAll('input[name="enderecoEtiquetaEscolhido"]').forEach(item=>{
      item.checked=item.value==="cadastrado";
    });

    limparNovoEnderecoEtiqueta();
    alternarNovoEnderecoEtiqueta();
    document.getElementById("modalEscolherEnderecoEtiqueta").style.display="flex";
  });
}

function cancelarEscolhaEnderecoEtiqueta(){
  cancelarConsultaCepNovoEnderecoEtiqueta();
  document.getElementById("modalEscolherEnderecoEtiqueta").style.display="none";
  if(resolverEscolhaEnderecoEtiqueta) resolverEscolhaEnderecoEtiqueta(null);
  resolverEscolhaEnderecoEtiqueta=null;
  enderecoXmlPendenteEtiqueta=null;
}

async function confirmarEscolhaEnderecoEtiqueta(substituirCadastro){
  const tipo=document.querySelector('input[name="enderecoEtiquetaEscolhido"]:checked')?.value || "cadastrado";
  const pendente=enderecoXmlPendenteEtiqueta;

  if(!pendente){
    cancelarEscolhaEnderecoEtiqueta();
    return;
  }

  let dadosEscolhidos;

  if(tipo==="cadastrado"){
    dadosEscolhidos={
      endereco:pendente.cliente.endereco || "",
      numero:pendente.cliente.numero || "",
      complemento:pendente.cliente.complemento || "",
      bairro:pendente.cliente.bairro || "",
      cep:pendente.cliente.cep || "",
      cidade:pendente.cliente.cidade || "",
      uf:pendente.cliente.uf || ""
    };
  }else if(tipo==="xml"){
    dadosEscolhidos={...pendente.dadosXml};
  }else{
    dadosEscolhidos=dadosNovoEnderecoEtiqueta();

    if(!dadosEscolhidos.endereco || !dadosEscolhidos.cidade || !dadosEscolhidos.uf){
      alert("Para cadastrar outro endereço, informe pelo menos Endereço, Cidade e UF.");
      return;
    }
  }

  if(substituirCadastro && tipo!=="cadastrado"){
    const resposta=await banco
      .from("email_clientes")
      .update({
        endereco:dadosEscolhidos.endereco || "",
        numero:dadosEscolhidos.numero || "",
        complemento:dadosEscolhidos.complemento || "",
        bairro:dadosEscolhidos.bairro || "",
        cep:dadosEscolhidos.cep || "",
        cidade:dadosEscolhidos.cidade || "",
        uf:dadosEscolhidos.uf || "",
        atualizado_em:new Date().toISOString()
      })
      .eq("id",pendente.cliente.id)
      .select()
      .single();

    if(resposta.error){
      alert("Não foi possível substituir o endereço cadastrado: "+resposta.error.message);
      return;
    }

    const posicao=emailClientes.findIndex(item=>item.id===pendente.cliente.id);
    if(posicao>=0) emailClientes[posicao]=resposta.data;
    montarTabelaClientesEmail();
  }

  cancelarConsultaCepNovoEnderecoEtiqueta();
  document.getElementById("modalEscolherEnderecoEtiqueta").style.display="none";

  if(resolverEscolhaEnderecoEtiqueta){
    resolverEscolhaEnderecoEtiqueta({
      tipo,
      dados:dadosEscolhidos,
      substituiu:!!substituirCadastro
    });
  }

  resolverEscolhaEnderecoEtiqueta=null;
  enderecoXmlPendenteEtiqueta=null;
}


// V465 — remove duplicação de número já incorporado ao xLgr na NF-e.
// Conserva outros números existentes (ex.: N701 = edifício) e não altera a NF.
function normalizarNumeroEtiquetaV465(valor){
 let s=String(valor??'').trim().replace(/\s+/g,' ');
 const prefix=/^(?:NRO|NR|NÚMERO|NUMERO|N[º°]|NO|N)\.?\s*[:#.-]?\s*(?=\d|(?:S\s*\/?\s*N|SEM\s+NUMERO)\b|(?:NR|NRO)\b)/i;
 for(let i=0;i<8&&prefix.test(s);i++)s=s.replace(prefix,'').trim();
 if(/^(?:S\s*\/?\s*N|SEM\s+N[ÚU]MERO|N[AÃ]O\s+INFORMADO)$/i.test(s))return 'S/N';
 return s;
}
function montarEnderecoEtiquetaSemDuplicarV465(logradouro,numero,complemento){
 let rua=String(logradouro??'').trim().replace(/\s+/g,' '),nr=normalizarNumeroEtiquetaV465(numero),comp=String(complemento??'').trim().replace(/\s+/g,' ');
 if(!rua)return '';
 // Only explicit house-number markers or comma-delimited numbers. Do not
 // treat street names such as RUA 04 or RUA 14 DE JULHO as house numbers.
 const marker='(?:NRO|NR|NÚMERO|NUMERO|N[º°]|NO|N)\\.?\\s*[:#.-]?\\s*';
 const sn='(?:S\\s*\\/?\\s*N|SEM\\s+N[ÚU]MERO)';
 const tailSn=new RegExp('(?:[,;\\s-]+)(?:'+marker+')*'+sn+'\\s*$','i');
 const explicit=new RegExp('(?:^|[\\s,;])(?:'+marker+')+(\\d+(?:\\.\\d{3})*(?:[-/]\\d+)?[A-Z]?)\\s*$','i');
 const bare=/,\s*(\d+(?:\.\d{3})*(?:[-/]\d+)?[A-Z]?)\s*$/i;
 const numeric=v=>/^\d+(?:\.\d{3})*(?:[-/]\d+)?[A-Z]?$/i.test(v||'');
 let hadSn=false;
 // Strip only redundant no-number suffixes; retain one if no actual number exists.
 for(let i=0;i<12&&tailSn.test(rua);i++){hadSn=true;rua=rua.replace(tailSn,'').trim().replace(/[,;]+$/,'').trim()}
 const declared=rua.match(explicit)||rua.match(bare);
 if(declared){
  // Preserve the actual number written in the address, including thousands separator.
  // If the XML explicitly gives a different number, keep both visible for review.
  const same=(x,y)=>x.replace(/\./g,'').toUpperCase()===y.replace(/\./g,'').toUpperCase();
  if(nr&&nr!=='S/N'&&!same(nr,declared[1]))rua+=', Nr. '+nr;
 }else if(nr&&nr!=='S/N')rua+=', Nr. '+nr;
 else if(nr==='S/N'||hadSn)rua+=', S/N';
 const cn=normalizarNumeroEtiquetaV465(comp);
 const norm=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[.,;]+/g,' ').replace(/\s+/g,' ').trim();
 // Compare a whole complement, not a substring (e.g. AP 1 vs AP 10).
 if(comp&&cn!=='S/N'&&!(numeric(cn)&&[nr,declared?.[1]].some(v=>v&&norm(v)===norm(cn)))&&!(' '+norm(rua)+' ').includes(' '+norm(comp)+' '))rua+=' - '+comp;
 return rua;
}
window.montarEnderecoEtiquetaSemDuplicarV465=montarEnderecoEtiquetaSemDuplicarV465;

function preencherEnderecoEtiquetaComCadastro(cliente){
  const enderecoCompleto=montarEnderecoEtiquetaSemDuplicarV465(cliente.endereco,cliente.numero,cliente.complemento);

  document.getElementById("etqEndereco").value=enderecoCompleto || "";
  document.getElementById("etqBairro").value=cliente.bairro || "";
  document.getElementById("etqCep").value=formatarCepEtiqueta(cliente.cep || "");
  document.getElementById("etqCidade").value=cliente.cidade || "";
  document.getElementById("etqUf").value=cliente.uf || "";
}

function preencherEnderecoEtiquetaComXml(dadosXml){
  const enderecoCompleto=montarEnderecoEtiquetaSemDuplicarV465(dadosXml.endereco,dadosXml.numero,dadosXml.complemento);

  document.getElementById("etqEndereco").value=enderecoCompleto || "";
  document.getElementById("etqBairro").value=dadosXml.bairro || "";
  document.getElementById("etqCep").value=formatarCepEtiqueta(dadosXml.cep || "");
  document.getElementById("etqCidade").value=dadosXml.cidade || "";
  document.getElementById("etqUf").value=dadosXml.uf || "";
}

function ajustarLinhasVisiveisEtiqueta(etiqueta,d){
  if(!etiqueta) return;

  const valores={
    ".etiqueta-endereco":d.endereco,
    ".etiqueta-bairro":d.bairro,
    ".etiqueta-cep":d.cep,
    ".etiqueta-cidade":[d.cidade,d.uf].filter(Boolean).join("/"),
    ".etiqueta-nf":d.numero_nf,
    ".etiqueta-chave":d.chave_nfe,
    ".etiqueta-barcode":d.chave_nfe,
    ".etiqueta-transportadora":d.transportadora
  };

  Object.entries(valores).forEach(([seletor,valor])=>{
    const elemento=etiqueta.querySelector(seletor);
    if(elemento) elemento.style.display=valor ? "" : "none";
  });

  let topo=44;
  [
    [".etiqueta-endereco",d.endereco,7],
    [".etiqueta-bairro",d.bairro,7],
    [".etiqueta-cep",d.cep,7],
    [".etiqueta-cidade",[d.cidade,d.uf].filter(Boolean).join("/"),8]
  ].forEach(([seletor,valor,espaco])=>{
    if(!valor) return;
    const elemento=etiqueta.querySelector(seletor);
    if(elemento){
      elemento.style.top=`${topo}mm`;
      topo+=espaco;
    }
  });

  const nf=etiqueta.querySelector(".etiqueta-nf");
  const volume=etiqueta.querySelector(".etiqueta-volume");
  if(nf) nf.style.top=`${topo}mm`;
  if(volume) volume.style.top=`${topo}mm`;
}

function atualizarPreviewEtiqueta(){
  const d=dadosEtiquetaFormulario();

  const logo=document.getElementById("etqLogo");
  if(logo){
    const url=logoEtiquetaUrl();
    logo.src=url || "";
    logo.style.display=url ? "block" : "none";
  }

  document.getElementById("etqPrevCliente").textContent=(d.cliente || "CLIENTE").toUpperCase();
  document.getElementById("etqPrevEndereco").textContent=d.endereco || "";
  document.getElementById("etqPrevBairro").textContent=d.bairro || "";
  document.getElementById("etqPrevCep").textContent=formatarCepEtiqueta(d.cep) || "";
  document.getElementById("etqPrevCidade").textContent=[d.cidade,d.uf].filter(Boolean).join("/") || "";
  document.getElementById("etqPrevNf").textContent=formatarNfEtiqueta(d.numero_nf);
  document.getElementById("etqPrevVolume").textContent=formatarVolumeEtiqueta(1,d.quantidade_volumes);
  document.getElementById("etqPrevChave").textContent=d.chave_nfe;

  const pedidoVolumeUm=pedidoParaVolumeEtiqueta(1,d.pedidos_faixas);
  const pedidoTag=document.getElementById("etqPrevPedidoTag");
  if(pedidoTag){
    let pedidoNomeTag=pedidoTag.querySelector(".pedido-nome");

    if(!pedidoNomeTag){
      pedidoTag.innerHTML='<span class="pedido-nome"></span>';
      pedidoNomeTag=pedidoTag.querySelector(".pedido-nome");
    }

    pedidoNomeTag.textContent=pedidoVolumeUm?.nome || "";
    pedidoTag.classList.toggle("vazia",!pedidoVolumeUm);

    ajustarFontePedidoEtiqueta(
      pedidoNomeTag,
      pedidoVolumeUm?.nome || "",
      pedidoVolumeUm?.fonte || "auto"
    );
  }

  const destino=document.querySelector("#etqPreview .etiqueta-destino");
  const endereco=document.querySelector("#etqPreview .etiqueta-endereco");
  const bairro=document.querySelector("#etqPreview .etiqueta-bairro");
  const cidade=document.querySelector("#etqPreview .etiqueta-cidade");
  if(destino) destino.style.fontSize=(d.cliente.length>30 ? "5mm" : d.cliente.length>24 ? "5.6mm" : "6.2mm");
  if(endereco) endereco.style.fontSize=(d.endereco.length>38 ? "3.8mm" : d.endereco.length>30 ? "4.2mm" : "4.8mm");
  if(bairro) bairro.style.fontSize=(d.bairro.length>22 ? "4mm" : "4.8mm");
  const cidadeUf=[d.cidade,d.uf].filter(Boolean).join("/");
  if(cidade) cidade.style.fontSize=(cidadeUf.length>24 ? "5.8mm" : cidadeUf.length>18 ? "6.2mm" : "6.8mm");

  const transp=document.getElementById("etqPrevTransportadora");
  transp.classList.toggle("vazia",!d.transportadora);
  transp.classList.toggle("duas-linhas",!!d.transportadora_duas_linhas);
  transp.style.fontSize=fonteTransportadoraEscolhida(d.transportadora,d.transportadora_duas_linhas);

  if(d.transportadora_duas_linhas && d.transportadora){
    const linhas=quebrarTransportadoraEmDuasLinhas(d.transportadora);
    transp.innerHTML=`<span>${escaparHtmlEmail(linhas[0])}</span><span>${escaparHtmlEmail(linhas[1] || "")}</span>`;
  }else{
    transp.textContent=d.transportadora || "";
  }

  if(window.QRCode) montarQrEtiqueta(document.getElementById("etqQr"));
  if(window.JsBarcode) montarBarcodeEtiqueta(document.getElementById("etqBarcode"),d.chave_nfe);

  aplicarAjustesTamanhoEtiqueta(document.getElementById("etqPreview"));
  ajustarLinhasVisiveisEtiqueta(document.getElementById("etqPreview"),d);
  window.sofAjustarLayoutEtiqueta?.(document.getElementById("etqPreview"));
  atualizarValoresAjustesEtiqueta();
  atualizarPreviewsFaixasEtiqueta();

  const resumo=document.getElementById("etqResumoVolumes");
  if(resumo){
    resumo.innerHTML=Array.from({length:d.quantidade_volumes},(_,i)=>
      `<span class="etiqueta-mini">VOL ${formatarVolumeEtiqueta(i+1,d.quantidade_volumes)}</span>`
    ).join("");
  }
}


function clienteEtiquetaJaCadastrado(nome){
  const normalizado=normalizarNomeEmail(nome || "");
  return emailClientes.find(item=>normalizarNomeEmail(item.nome || "")===normalizado) || null;
}

function preencherVendedorasModalClienteEtiqueta(){
  const select=document.getElementById("modalClienteEtiquetaVendedora");
  if(!select) return;

  select.innerHTML='<option value="">Selecione a vendedora</option>' +
    emailVendedoras
      .filter(item=>item.ativo!==false)
      .sort((a,b)=>(a.nome || "").localeCompare(b.nome || "","pt-BR"))
      .map(item=>`<option value="${item.id}">${escaparHtmlEmail(item.nome || "")} — ${escaparHtmlEmail(item.email || "")}</option>`)
      .join("");
}

function abrirModalClienteEtiqueta(nome){
  preencherVendedorasModalClienteEtiqueta();

  document.getElementById("modalClienteEtiquetaNomeOriginal").value=nome || "";
  document.getElementById("modalClienteEtiquetaNome").value=nome || "";
  document.getElementById("modalClienteEtiquetaEmails").value="";
  document.getElementById("modalClienteEtiquetaVendedora").value="";

  const modal=document.getElementById("modalClienteEtiqueta");
  modal.style.display="flex";
}

function fecharModalClienteEtiqueta(){
  const modal=document.getElementById("modalClienteEtiqueta");
  if(modal) modal.style.display="none";
}

async function salvarClienteRapidoEtiqueta(){
  if(!bancoPronto()) return;

  const nome=document.getElementById("modalClienteEtiquetaNome")?.value.trim() || "";
  const emailsTexto=document.getElementById("modalClienteEtiquetaEmails")?.value.trim() || "";
  const vendedora_id=document.getElementById("modalClienteEtiquetaVendedora")?.value || "";

  if(!nome){
    alert("Informe o nome do cliente.");
    return;
  }
  if(!emailsTexto){
    alert("Informe pelo menos um e-mail do cliente.");
    return;
  }
  if(!vendedora_id){
    alert("Selecione a vendedora.");
    return;
  }

  const emails=emailsTexto
    .split(/[;,\n]+/)
    .map(item=>item.trim())
    .filter(Boolean);

  const invalidos=emails.filter(email=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if(invalidos.length){
    alert("Verifique estes e-mails inválidos:\n"+invalidos.join("\n"));
    return;
  }

  const existente=clienteEtiquetaJaCadastrado(nome);
  if(existente){
    alert("Esse cliente já está cadastrado.");
    fecharModalClienteEtiqueta();
    return;
  }

  const dadosEtiqueta=dadosEtiquetaFormulario();

  const resposta=await banco.from("email_clientes").insert([{
    nome,
    emails,
    vendedora_id,
    endereco:dadosEtiqueta.endereco || "",
    numero:"",
    complemento:"",
    bairro:dadosEtiqueta.bairro || "",
    cep:dadosEtiqueta.cep || "",
    cidade:dadosEtiqueta.cidade || "",
    uf:dadosEtiqueta.uf || "",
    transportadora_preferencial:dadosEtiqueta.transportadora || "",
    observacao_logistica:"",
    ativo:true,
    atualizado_em:new Date().toISOString()
  }]).select().single();

  if(resposta.error){
    alert("Erro ao cadastrar cliente: "+resposta.error.message);
    return;
  }

  emailClientes.unshift(resposta.data);
  montarTabelaClientesEmail();
  fecharModalClienteEtiqueta();
  mostrarAvisoEmail(`Cliente ${nome} cadastrado com sucesso para futuros envios de boletos.`,true);
}

function verificarCadastroClienteEtiqueta(){
  const nome=document.getElementById("etqCliente")?.value.trim() || "";
  if(!nome) return;

  if(!clienteEtiquetaJaCadastrado(nome)){
    abrirModalClienteEtiqueta(nome);
  }
}

function mostrarSugestoesEtiqueta(){
  const input=document.getElementById("etqCliente");
  const lista=document.getElementById("etqSugestoesClientes");
  if(!input || !lista) return;

  const termo=normalizarNomeEmail(input.value);
  const encontrados=emailClientes
    .filter(item=>!termo || normalizarNomeEmail(item.nome).includes(termo))
    .slice(0,15);

  if(!encontrados.length){
    lista.innerHTML="";
    lista.classList.remove("ativa");
    return;
  }

  lista.innerHTML=encontrados.map(item=>`
    <div class="etiqueta-sugestao" onmousedown="selecionarClienteEtiqueta('${item.id}')">
      <b>${escaparHtmlEmail(item.nome)}</b>
      <small>${escaparHtmlEmail([item.cidade,item.uf].filter(Boolean).join("/") || "Cidade/UF não cadastrada")}</small>
    </div>`).join("");
  lista.classList.add("ativa");
}

function selecionarClienteEtiqueta(id){
  const item=emailClientes.find(x=>x.id===id);
  if(!item) return;
  document.getElementById("etqCliente").value=item.nome || "";

  const enderecoNumero=[item.endereco,item.numero].filter(Boolean).join(", ");
  const enderecoCompleto=[enderecoNumero,item.complemento].filter(Boolean).join(" - ");

  document.getElementById("etqEndereco").value=enderecoCompleto || "";
  document.getElementById("etqBairro").value=item.bairro || "";
  document.getElementById("etqCep").value=formatarCepEtiqueta(item.cep || "");
  document.getElementById("etqCidade").value=item.cidade || "";
  document.getElementById("etqUf").value=item.uf || "";
  document.getElementById("etqTransportadora").value=item.transportadora_preferencial || "";
  document.getElementById("etqSugestoesClientes").classList.remove("ativa");
  atualizarPreviewEtiqueta();
}

document.addEventListener("click",evento=>{
  const box=document.querySelector("#emailSubEtiquetas .etiqueta-sugestoes");
  if(box && !box.contains(evento.target)){
    document.getElementById("etqSugestoesClientes")?.classList.remove("ativa");
  }
});


function decodificarEntidadesXml(valor){
  let texto=String(valor || "");

  // Decodifica entidades comuns e também casos duplamente codificados,
  // como &amp;amp;H, sem alterar o caractere & correto.
  for(let tentativa=0;tentativa<3;tentativa++){
    const textarea=document.createElement("textarea");
    textarea.innerHTML=texto;
    const decodificado=textarea.value;

    if(decodificado===texto) break;
    texto=decodificado;
  }

  return texto
    .replace(/\u00A0/g," ")
    .replace(/\s+/g," ")
    .trim();
}


function normalizarTextoColetaEtiqueta(v){
  return String(v||"")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}
function somenteDigitosColetaEtiqueta(v){return String(v||"").replace(/\D/g,"");}

async function localizarColetaPeloXmlEtiqueta({chave,numeroNf,cnpjDestino,cliente}){
  try{
    const r=await banco.from("coleta_agendamentos")
      .select("id,numero_nf,chave_nfe,cliente_nome,transportadora_id,status,dados,created_at")
      .order("created_at",{ascending:false})
      .limit(700);
    if(r.error)throw r.error;

    const chaveAlvo=somenteDigitosColetaEtiqueta(chave);
    const nfAlvo=String(numeroNf||"").trim();
    const cnpjAlvo=somenteDigitosColetaEtiqueta(cnpjDestino);
    const nomeAlvo=normalizarTextoColetaEtiqueta(cliente);

    let melhor=null,melhorScore=0;
    const nfExatos=[];
    for(const a of (r.data||[])){
      const d=a.dados||{};
      const chaveLinha=somenteDigitosColetaEtiqueta(a.chave_nfe||d.chave_nfe||d.chave_nf);
      const nfLinha=String(a.numero_nf||d.numero_nf||d.numero_nfe||"").trim();
      const cnpjLinha=somenteDigitosColetaEtiqueta(d.cnpj_destino||d.cpf_cnpj_destino);
      const nomeLinha=normalizarTextoColetaEtiqueta(a.cliente_nome||d.razao_destino);

      let score=0;
      if(chaveAlvo.length===44 && chaveLinha===chaveAlvo)score+=1000;
      const nfIgual=!!(nfAlvo && String(nfLinha).replace(/^0+/,'')===String(nfAlvo).replace(/^0+/,''));
      if(nfIgual){score+=250;nfExatos.push(a);}
      if(cnpjAlvo && cnpjLinha===cnpjAlvo)score+=300;
      if(nomeAlvo && nomeLinha && (nomeLinha===nomeAlvo||nomeLinha.includes(nomeAlvo)||nomeAlvo.includes(nomeLinha)))score+=60;

      if(score>melhorScore){melhor=a;melhorScore=score;}
    }

    // V117: a NF sozinha também identifica a coleta quando existe um único
    // agendamento com aquele número. Isso restaura a conferência automática
    // usada ao preparar a etiqueta, mesmo sem XML/chave/CNPJ preenchidos.
    const nfUnicos=[...new Map(nfExatos.map(x=>[String(x.id),x])).values()];
    if(nfAlvo && nfUnicos.length===1) return nfUnicos[0];

    // Chave é suficiente; ou NF + CNPJ; como último recurso NF + nome.
    const confirmado=melhor && (
      melhorScore>=1000 ||
      melhorScore>=550 ||
      (melhorScore>=310 && nfAlvo)
    );
    return confirmado?melhor:null;
  }catch(e){
    console.warn("V94: não foi possível verificar coleta pelo XML:",e);
    return null;
  }
}

function escolherCanalColetaEtiqueta(){
  const opcoes=[
    ["portal_transportadora","Portal/site da transportadora"],
    ["whatsapp","WhatsApp"],
    ["telefone","Telefone"],
    ["email","E-mail"],
    ["comercial_vendedora","Comercial / vendedora"],
    ["portal_sofisticatto","Portal Sofisticatto"],
    ["outro","Outro"]
  ];
  const texto=opcoes.map((x,i)=>`${i+1} - ${x[1]}`).join("\n");
  const resp=prompt(
    "Onde esta coleta foi marcada?\n\n"+texto+
    "\n\nDigite o número da opção:"
  );
  if(resp===null)return null;
  const n=Number(String(resp).trim());
  if(n>=1&&n<=opcoes.length)return {codigo:opcoes[n-1][0],label:opcoes[n-1][1]};
  alert("Opção inválida. A coleta não será registrada.");
  return null;
}

async function localizarTransportadoraEtiqueta(nomeXml){
  const r=await banco.from("frete_transportadoras").select("id,nome,ativa").order("nome");
  if(r.error)throw r.error;
  const lista=(r.data||[]).filter(t=>t.ativa!==false);
  if(!lista.length){alert("Não há transportadoras ativas cadastradas.");return null;}

  // V431: escolha explícita com busca, sem selecionar a primeira transportadora
  // por padrão nem aceitar coincidências parciais como decisão automática.
  return await new Promise(resolve=>{
    const overlay=document.createElement("div");
    overlay.style.cssText="position:fixed;inset:0;background:rgba(20,18,45,.58);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px";
    const painel=document.createElement("div");
    painel.style.cssText="width:min(530px,100%);max-height:90vh;overflow:auto;background:white;color:#222;border-radius:16px;padding:22px;box-shadow:0 14px 48px #0005;font-family:inherit";
    const titulo=document.createElement("h3");titulo.textContent="Selecionar transportadora da coleta";titulo.style.margin="0 0 10px";
    const ajuda=document.createElement("p");ajuda.style.cssText="font-size:13px;margin:0 0 12px";
    ajuda.textContent=nomeXml?`Transportadora informada na NF-e: ${nomeXml}. Confirme ou escolha outra.`:"A NF-e não informou a transportadora. Pesquise e selecione a utilizada na coleta.";
    const busca=document.createElement("input");busca.type="search";busca.placeholder="Pesquisar transportadora pelo nome...";busca.setAttribute("aria-label","Pesquisar transportadora");
    busca.style.cssText="width:100%;box-sizing:border-box;padding:12px;border:1px solid #b8b3d5;border-radius:9px;font:inherit;margin-bottom:10px";
    const select=document.createElement("select");select.size=7;select.setAttribute("aria-label","Transportadoras disponíveis");
    select.style.cssText="width:100%;box-sizing:border-box;min-height:175px;border:1px solid #b8b3d5;border-radius:9px;padding:5px;font:inherit";
    const dica=document.createElement("p");dica.style.cssText="font-size:12px;color:#625d73;margin:7px 0 14px";dica.textContent="Selecione uma transportadora para habilitar a confirmação.";
    const botoes=document.createElement("div");botoes.style.cssText="display:flex;gap:9px;justify-content:flex-end;flex-wrap:wrap";
    const cancelar=document.createElement("button");cancelar.type="button";cancelar.textContent="Cancelar";
    const confirmar=document.createElement("button");confirmar.type="button";confirmar.textContent="Confirmar transportadora";confirmar.disabled=true;
    for(const btn of [cancelar,confirmar])btn.style.cssText="border:0;border-radius:9px;padding:11px 14px;font:inherit;cursor:pointer";
    confirmar.style.background="#5a4fa3";confirmar.style.color="white";cancelar.style.background="#ece9f5";
    let selecionada=null;
    const norm=v=>normalizarTextoColetaEtiqueta(v);
    function filtrar(){
      const termo=norm(busca.value);
      const visiveis=lista.filter(t=>norm(t.nome).includes(termo));
      select.replaceChildren();selecionada=null;confirmar.disabled=true;
      for(const t of visiveis){const opt=document.createElement("option");opt.value=String(t.id);opt.textContent=t.nome;select.appendChild(opt);}
      select.selectedIndex=-1;
      dica.textContent=visiveis.length?`${visiveis.length} transportadora(s) encontrada(s). Selecione uma opção.`:"Nenhuma transportadora encontrada.";
    }
    function selecionar(){const id=select.value;selecionada=lista.find(t=>String(t.id)===id)||null;confirmar.disabled=!selecionada;}
    let encerrado=false;
    function fechar(valor){if(encerrado)return;encerrado=true;document.removeEventListener("keydown",tecla);overlay.remove();resolve(valor);}
    function tecla(e){if(e.key==="Escape"){e.preventDefault();fechar(null);}}
    busca.addEventListener("input",filtrar);select.addEventListener("change",selecionar);select.addEventListener("click",selecionar);
    select.addEventListener("dblclick",()=>{selecionar();if(selecionada)fechar(selecionada);});
    cancelar.addEventListener("click",()=>fechar(null));confirmar.addEventListener("click",()=>{if(selecionada)fechar(selecionada);});
    overlay.addEventListener("click",e=>{if(e.target===overlay)fechar(null);});
    botoes.append(cancelar,confirmar);painel.append(titulo,ajuda,busca,select,dica,botoes);overlay.appendChild(painel);document.body.appendChild(overlay);
    document.addEventListener("keydown",tecla);
    // A NF-e sugere o nome no campo de pesquisa, sem escolher automaticamente.
    const alvo=norm(nomeXml);
    if(alvo){
      const exata=lista.find(t=>norm(t.nome)===alvo);
      if(exata)busca.value=exata.nome;
      else busca.value=nomeXml;
    }
    filtrar();busca.focus();
  });
}

async function localizarClienteEtiquetaParaColeta({cnpjDestino,cliente}){
  try{
    const cnpj=somenteDigitosColetaEtiqueta(cnpjDestino);
    if(cnpj){
      const r=await banco.from("email_clientes").select("id,nome,cpf_cnpj").limit(5000);
      if(!r.error){
        const achou=(r.data||[]).find(x=>somenteDigitosColetaEtiqueta(x.cpf_cnpj)===cnpj);
        if(achou)return achou;
      }
    }
    const nome=normalizarTextoColetaEtiqueta(cliente);
    return (emailClientes||[]).find(x=>normalizarTextoColetaEtiqueta(x.nome)===nome)||null;
  }catch{return null;}
}

async function registrarColetaExternaPeloXmlEtiqueta(info){
  const canal=escolherCanalColetaEtiqueta();
  if(!canal)return null;

  const transportadora=await localizarTransportadoraEtiqueta(info.transportadoraCompleta||info.transportadoraPrimeiroNome);
  if(!transportadora){
    alert("Transportadora não selecionada. A etiqueta continuará normalmente, mas a coleta não foi registrada.");
    return null;
  }

  // V431: a seleção explícita também preenche a transportadora da etiqueta,
  // inclusive quando a NF-e não possui transportadora. O campo permanece editável.
  const campoTransportadoraEtiqueta=document.getElementById("etqTransportadora");
  if(campoTransportadoraEtiqueta){
    campoTransportadoraEtiqueta.value=transportadora.nome;
    if(typeof atualizarPreviewEtiqueta==="function")atualizarPreviewEtiqueta();
  }

  const clienteCadastro=await localizarClienteEtiquetaParaColeta(info);
  const agora=new Date().toISOString();

  const dados={
    solicitante:usuarioLogado?.login||"Etiqueta XML",
    telefone_origem:"(62) 3293-0035",
    tipo_frete:"REMETENTE (CIF)",
    cnpj_origem:"05.451.985/0001-95",
    razao_origem:"SOFISTICATTO COSMÉTICOS",
    cep_origem:"74550-470",
    endereco_origem:"Rua 03, Qd.35, Lt.14E, Nº217, Vila Abajá - Goiânia/GO",
    cnpj_destino:info.cnpjDestino||"",
    razao_destino:info.cliente||"",
    cep_destino:info.cep||"",
    cidade_destino:[info.cidade,info.uf].filter(Boolean).join("/"),
    endereco_destino:info.logradouro||"",
    numero_destino:info.numeroEndereco||"",
    complemento_destino:info.complemento||"",
    bairro_destino:info.bairro||"",
    volumes:Number(info.quantidadeVolumes||0)||null,
    peso:Number(info.pesoTotal||0)||null,
    valor_nf:Number(info.valorNf||0)||null,
    numero_nf:info.numeroNf||"",
    numero_nfe:info.numeroNf||"",
    chave_nfe:somenteDigitosColetaEtiqueta(info.chave).slice(0,44),
    transportadora_nome:transportadora.nome,
    origem_externa:true,
    origem_etiqueta_xml:true,
    canal_solicitacao:canal.codigo,
    canal_solicitacao_label:canal.label,
    xml_importado_em:agora
  };

  const payload={
    cotacao_id:null,
    resposta_cotacao_id:null,
    cliente_id:clienteCadastro?.id||null,
    cliente_nome:info.cliente||clienteCadastro?.nome||"Cliente do XML",
    transportadora_id:transportadora.id,
    modelo_id:null,
    tipo_frete:"CIF",
    dados,
    mensagem:`Coleta registrada pela aba Etiqueta. Marcada via ${canal.label}.`,
    volumes:Number(info.quantidadeVolumes||0)||null,
    peso:Number(info.pesoTotal||0)||null,
    numero_nf:info.numeroNf||null,
    chave_nfe:somenteDigitosColetaEtiqueta(info.chave).slice(0,44)||null,
    protocolo_cotacao:null,
    data_programada:null,
    origem:"etiqueta_xml_externo",
    observacao:`Coleta já havia sido marcada fora do fluxo automático. Canal: ${canal.label}. Registro criado ao importar XML na aba Etiqueta.`,
    status:"solicitado",
    criado_por:usuarioLogado?.login||null,
    atualizado_em:agora
  };

  const r=await banco.from("coleta_agendamentos").insert([payload]).select("id,cliente_nome,status").single();
  if(r.error)throw r.error;

  try{
    await banco.from("coleta_status_eventos").insert([{
      agendamento_id:r.data.id,
      status_anterior:null,
      status_novo:"solicitado",
      origem:"etiqueta_xml_registro_externo",
      detalhes:{
        canal:canal.codigo,
        canal_label:canal.label,
        numero_nf:info.numeroNf||null,
        chave_nfe:somenteDigitosColetaEtiqueta(info.chave).slice(0,44)||null,
        transportadora:transportadora.nome
      },
      usuario:usuarioLogado?.login||"sistema"
    }]);
  }catch(e){console.warn("V94 evento da coleta externa:",e);}

  if(typeof mostrarBalaoSistema==="function"){
    mostrarBalaoSistema("Coleta registrada",`${transportadora.nome} • ${canal.label}`);
  }
  return {agendamento:r.data,transportadora,canal};
}

async function verificarERegistrarColetaDoXmlEtiqueta(info){
  if(!info?.numeroNf && somenteDigitosColetaEtiqueta(info?.chave).length!==44)return null;

  const existente=await localizarColetaPeloXmlEtiqueta(info);
  if(existente){
    if(typeof mostrarBalaoSistema==="function"){
      mostrarBalaoSistema("Coleta já localizada",`NF ${info.numeroNf||"—"} já está no Painel de Coletas.`);
    }
    return {existente:true,agendamento:existente};
  }

  const quer=confirm(
    `A NF ${info.numeroNf||"—"}${info.cliente?` de ${info.cliente}`:""} não foi localizada no Painel de Coletas.\n\n`+
    "Deseja registrar esta coleta agora?"
  );
  if(!quer)return null;

  try{
    return await registrarColetaExternaPeloXmlEtiqueta(info);
  }catch(e){
    console.error("V94 registrar coleta pelo XML:",e);
    alert("Não foi possível registrar a coleta: "+(e.message||e));
    return null;
  }
}

async function lerXmlEtiqueta(evento){
  const arquivo=evento.target.files?.[0];
  if(!arquivo) return;

  try{
    const texto=await arquivo.text();
    const xml=new DOMParser().parseFromString(texto,"application/xml");
    if(xml.querySelector("parsererror")) throw new Error("XML inválido.");

    const textoNo=(seletores)=>{
      for(const seletor of seletores){
        const no=xml.querySelector(seletor);
        if(no?.textContent?.trim()){
          return decodificarEntidadesXml(no.textContent);
        }
      }
      return "";
    };

    const chave=textoNo(["protNFe infProt chNFe","infNFe"]).replace(/^NFe/,"");
    const numeroNf=textoNo(["ide nNF"]);
    const cliente=decodificarEntidadesXml(textoNo(["dest xNome"]));
    const cnpjDestino=textoNo(["dest CNPJ","dest CPF"]);
    const valorNf=textoNo(["total ICMSTot vNF"]);
    const pesoBrutoTexto=textoNo(["transp vol pesoB","vol pesoB"]);
    const pesoLiquidoTexto=textoNo(["transp vol pesoL","vol pesoL"]);
    const pesoTotal=parseFloat(String(pesoBrutoTexto||pesoLiquidoTexto||"0").replace(",", "."))||0;
    const logradouro=textoNo(["dest enderDest xLgr"]);
    const numeroEndereco=textoNo(["dest enderDest nro"]);
    const complemento=textoNo(["dest enderDest xCpl"]);
    const bairro=textoNo(["dest enderDest xBairro"]);
    const cep=textoNo(["dest enderDest CEP"]);
    const cidade=textoNo(["dest enderDest xMun"]);
    const uf=textoNo(["dest enderDest UF"]);
    const transportadoraCompleta=textoNo(["transp transporta xNome","transporta xNome"]);
    const transportadoraPrimeiroNome=transportadoraCompleta.trim().split(/\s+/)[0] || "";
    const endereco=[logradouro,numeroEndereco].filter(Boolean).join(", ") + (complemento ? ` - ${complemento}` : "");

    // Quantidade de volumes: primeiro tenta qVol; se não existir,
    // conta os blocos <vol>; por último tenta nVol quando vier numérico.
    let quantidadeVolumes=0;
    const qVolTexto=textoNo(["transp vol qVol","vol qVol"]);
    if(qVolTexto){
      quantidadeVolumes=parseInt(String(qVolTexto).replace(/\D/g,""),10) || 0;
    }

    if(!quantidadeVolumes){
      const blocosVol=xml.querySelectorAll("transp vol, vol");
      if(blocosVol.length) quantidadeVolumes=blocosVol.length;
    }

    if(!quantidadeVolumes){
      const nVolTexto=textoNo(["transp vol nVol","vol nVol"]);
      const numeroExtraido=String(nVolTexto || "").match(/\d+/);
      if(numeroExtraido) quantidadeVolumes=parseInt(numeroExtraido[0],10) || 0;
    }

    if(cliente) document.getElementById("etqCliente").value=cliente;
    if(transportadoraPrimeiroNome) document.getElementById("etqTransportadora").value=transportadoraPrimeiroNome.toUpperCase();
    if(numeroNf) document.getElementById("etqNf").value=numeroNf;
    if(quantidadeVolumes>0) document.getElementById("etqVolumes").value=quantidadeVolumes;
    if(chave) document.getElementById("etqChave").value=chave.replace(/\D/g,"").slice(0,44);

    const dadosEnderecoXml={
      endereco:logradouro || "",
      numero:numeroEndereco || "",
      complemento:complemento || "",
      bairro:bairro || "",
      cep:cep || "",
      cidade:cidade || "",
      uf:uf || ""
    };

    const cadastroEncontrado=cliente ? clienteEtiquetaJaCadastrado(cliente) : null;
    const rodape=EnderecoEntregaV572.deNfe(xml.querySelector('infNFe'));
    const escolhaEntrega=await EnderecoEntregaV572.escolher(rodape,dadosEnderecoXml);
    atualizarPendenciaNumeroEtiquetaV575(chave.replace(/\D/g,'').slice(0,44),!!escolhaEntrega?.numero_pendente);
    document.getElementById('etqCep').dataset.entregaNfeV572=escolhaEntrega?.dados||escolhaEntrega?.manual?chave.replace(/\D/g,'').slice(0,44):'';
    if(escolhaEntrega?.manual){preencherEnderecoEtiquetaComXml({endereco:'',numero:'',complemento:'',bairro:'',cep:'',cidade:'',uf:''});atualizarPreviewEtiqueta();evento.target.value='';return;}
    if(escolhaEntrega?.dados){preencherEnderecoEtiquetaComXml(escolhaEntrega.dados);}
    else if(cadastroEncontrado && cadastroPossuiEnderecoLogistico(cadastroEncontrado)){
      const escolha=await abrirEscolhaEnderecoEtiqueta(cadastroEncontrado,dadosEnderecoXml);

      if(escolha===null){
        evento.target.value="";
        return;
      }

      preencherEnderecoEtiquetaComXml(escolha.dados);
    }else{
      preencherEnderecoEtiquetaComXml(dadosEnderecoXml);
    }

    atualizarPreviewEtiqueta();

    // V94: ao importar o XML, verifica automaticamente se a NF já está no
    // Painel de Coletas. Se não estiver, permite registrar uma coleta externa
    // sem disparar nova solicitação para a transportadora.
    if(!escolhaEntrega?.dados)await verificarERegistrarColetaDoXmlEtiqueta({
      chave,
      numeroNf,
      cliente,
      cnpjDestino,
      logradouro,
      numeroEndereco,
      complemento,
      bairro,
      cep,
      cidade,
      uf,
      quantidadeVolumes,
      pesoTotal,
      valorNf:parseFloat(String(valorNf||"0").replace(",","."))||0,
      transportadoraCompleta,
      transportadoraPrimeiroNome
    });

    if(cliente){
      const cadastro=clienteEtiquetaJaCadastrado(cliente);

      if(!cadastro){
        if(!escolhaEntrega?.dados)setTimeout(()=>abrirModalClienteEtiqueta(cliente),250);
      }else{
        const atualizacao={};

        if(!cadastro.endereco && logradouro) atualizacao.endereco=logradouro;
        if(!cadastro.numero && numeroEndereco) atualizacao.numero=numeroEndereco;
        if(!cadastro.complemento && complemento) atualizacao.complemento=complemento;
        if(!cadastro.bairro && bairro) atualizacao.bairro=bairro;
        if(!cadastro.cep && cep) atualizacao.cep=cep;
        if(!cadastro.cidade && cidade) atualizacao.cidade=cidade;
        if(!cadastro.uf && uf) atualizacao.uf=uf;
        if(!cadastro.transportadora_preferencial && transportadoraPrimeiroNome){
          atualizacao.transportadora_preferencial=transportadoraPrimeiroNome.toUpperCase();
        }

        if(Object.keys(atualizacao).length){
          atualizacao.atualizado_em=new Date().toISOString();

          const resultado=await banco
            .from("email_clientes")
            .update(atualizacao)
            .eq("id",cadastro.id)
            .select()
            .single();

          if(!resultado.error && resultado.data){
            const posicao=emailClientes.findIndex(item=>item.id===cadastro.id);
            if(posicao>=0) emailClientes[posicao]=resultado.data;
            montarTabelaClientesEmail();
          }
        }

        alert("Dados da NF-e carregados. O endereço do cadastro foi completado quando havia informações faltando.");
      }
    }
  }catch(erro){
    alert("Não foi possível ler o XML: "+erro.message);
  }
}

// Fontes absolutas em px, específicas da nota. O mesmo renderer é usado no PDF.
function aplicarFontesEtiquetaV571(etiqueta,fontes){
 if(!fontes||typeof fontes!=='object')return;
 for(const campo of ['destino','endereco','bairro','cep','cidade','nf','volume','transportadora']){
  const n=Number(fontes[campo]);if(!Number.isFinite(n)||n<7||n>72)continue;
  const el=etiqueta.querySelector('.etiqueta-'+campo);if(!el)continue;
  el.style.fontSize=n+'px';
  if(campo==='transportadora'){
   // The vertical canvas needs enough cross-axis space for a 72px font.
   const largura=Math.max(el.classList.contains('duas-linhas')?84:68,n*(el.classList.contains('duas-linhas')?2:1)+6);
   el.style.width=largura+'px';
  }
 }
}
// V574: FINAL tem tamanho independente da identificação do volume.
function aplicarFonteFinalV574(tag,pedido,fonteFinal){
 if(!tag||!Number.isInteger(fonteFinal)||fonteFinal<10||fonteFinal>18)return;
 const m=String(pedido?.nome||'').match(/^(FINAL:\d{2})(?:\n([\s\S]+))?$/);
 if(!m)return;
 tag.style.fontSize=fonteFinal+'px';
 tag.style.lineHeight='1';
 if(!m[2])return;
 // Duas linhas no quadro existente; a segunda usa tamanho compacto para caber.
 const final=document.createElement('span'),nome=document.createElement('span');
 final.textContent=m[1];nome.textContent=m[2];
 final.style.cssText='display:block;white-space:nowrap;line-height:1;font-size:'+fonteFinal+'px';
 nome.style.cssText='display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.05;font-size:'+Math.min(m[2].length>16?10:m[2].length>10?12:14,pedido.fonte==='auto'?14:Math.max(12,Number(pedido.fonte)||14))+'px';
 tag.replaceChildren(final,nome);
}

function criarElementoEtiqueta(d,volumeAtual){
  const etiqueta=document.createElement("div");
  etiqueta.className="etiqueta-papel";
  const pedidoVolume=pedidoParaVolumeEtiqueta(volumeAtual,d.pedidos_faixas);
  etiqueta.innerHTML=`
    <div class="etiqueta-pedido-tag ${pedidoVolume ? "" : "vazia"}">
      <span class="pedido-nome">${pedidoVolume ? escaparHtmlEmail(pedidoVolume.nome) : ""}</span>
    </div>
    <img class="etiqueta-logo" alt="Logo Sofisticatto">
    <div class="etiqueta-qr-texto">
                <div class="insta-vertical">I<br>N<br>S<br>T<br>A</div>
                <div class="gram-horizontal">G&nbsp;R&nbsp;A&nbsp;M</div>
              </div>
    <div class="etiqueta-qr"></div>
    <span class="etq-moldura-linha etq-moldura-topo" aria-hidden="true"></span>
    <span class="etq-moldura-linha etq-moldura-esquerda" aria-hidden="true"></span>
    <span class="etq-moldura-linha etq-moldura-direita" aria-hidden="true"></span>
    <span class="etq-moldura-linha etq-moldura-base" aria-hidden="true"></span>
    <div class="etiqueta-destino">DESTINO: <b>${escaparHtmlEmail((d.cliente || "CLIENTE").toUpperCase())}</b></div>
    <div class="etiqueta-endereco">ENDEREÇO: <b>${escaparHtmlEmail(d.endereco || "ENDEREÇO")}</b></div>
    <div class="etiqueta-bairro">BAIRRO: <b>${escaparHtmlEmail(d.bairro || "BAIRRO")}</b></div>
    <div class="etiqueta-cep">CEP: <b>${escaparHtmlEmail(formatarCepEtiqueta(d.cep) || "CEP")}</b></div>
    <div class="etiqueta-cidade">CIDADE: <b>${escaparHtmlEmail([d.cidade,d.uf].filter(Boolean).join("/") || "CIDADE/UF")}</b></div>
    <div class="etiqueta-nf">NF: ${escaparHtmlEmail(formatarNfEtiqueta(d.numero_nf))}</div>
    <div class="etiqueta-volume">VOL: ${escaparHtmlEmail(formatarVolumeEtiqueta(volumeAtual,d.quantidade_volumes))}</div>
    <svg class="etiqueta-barcode"></svg>
    <div class="etiqueta-chave">${escaparHtmlEmail(d.chave_nfe)}</div>
    <div class="etiqueta-transportadora ${d.transportadora ? "" : "vazia"} ${d.transportadora_duas_linhas ? "duas-linhas" : ""}"></div>`;

  const pedidoTag=etiqueta.querySelector(".etiqueta-pedido-tag");
  const pedidoNomeTag=pedidoTag?.querySelector(".pedido-nome");
  ajustarFontePedidoEtiqueta(pedidoNomeTag,pedidoVolume?.nome || "",pedidoVolume?.fonte || "auto");
  aplicarFonteFinalV574(pedidoNomeTag,pedidoVolume,d.final_cnpj_fonte_v574);

  const destino=etiqueta.querySelector(".etiqueta-destino");
  const endereco=etiqueta.querySelector(".etiqueta-endereco");
  const bairro=etiqueta.querySelector(".etiqueta-bairro");
  const cidade=etiqueta.querySelector(".etiqueta-cidade");
  destino.style.fontSize=(d.cliente.length>30 ? "5mm" : d.cliente.length>24 ? "5.6mm" : "6.2mm");
  endereco.style.fontSize=(d.endereco.length>38 ? "3.8mm" : d.endereco.length>30 ? "4.2mm" : "4.8mm");
  bairro.style.fontSize=(d.bairro.length>22 ? "4mm" : "4.8mm");
  const cidadeUf=[d.cidade,d.uf].filter(Boolean).join("/");
  cidade.style.fontSize=(cidadeUf.length>24 ? "5.8mm" : cidadeUf.length>18 ? "6.2mm" : "6.8mm");

  const transportadora=etiqueta.querySelector(".etiqueta-transportadora");
  transportadora.style.fontSize=fonteTransportadoraEscolhida(d.transportadora,d.transportadora_duas_linhas,d.transportadora_fonte);

  if(d.transportadora_duas_linhas && d.transportadora){
    const linhas=quebrarTransportadoraEmDuasLinhas(d.transportadora);
    transportadora.innerHTML=`<span>${escaparHtmlEmail(linhas[0])}</span><span>${escaparHtmlEmail(linhas[1] || "")}</span>`;
  }else{
    transportadora.textContent=d.transportadora || "";
  }

  const logo=etiqueta.querySelector(".etiqueta-logo");
  const logoUrl=logoEtiquetaUrl();
  if(logoUrl) logo.src=logoUrl; else logo.style.display="none";

  montarQrEtiqueta(etiqueta.querySelector(".etiqueta-qr"));
  montarBarcodeEtiqueta(etiqueta.querySelector(".etiqueta-barcode"),d.chave_nfe);
  aplicarAjustesTamanhoEtiqueta(etiqueta,d.ajustes_tamanho||etqAjustesTamanho);
  ajustarLinhasVisiveisEtiqueta(etiqueta,d);
  // V464: mesmos deslocamentos/giro usados na prévia e na impressão/PDF.
  window.sofAjustarLayoutEtiqueta?.(etiqueta);
  // Arte gráfica compartilhada pela prévia, impressão térmica e PDF.
  window.sofAplicarArteEtiquetaV465?.(etiqueta);
  aplicarFontesEtiquetaV571(etiqueta,d.fontes_lote_v571);
  return etiqueta;
}

function atualizarPendenciaNumeroEtiquetaV575(chave,pendente){
 const c=document.getElementById('etqEndereco'),b=document.getElementById('etqNumeroEntregaV575');
 if(c)c.dataset.numeroPendenteV575=pendente?chave:'';
 if(b)b.hidden=!pendente;
}
function completarNumeroEtiquetaV575(){
 const e=document.getElementById('etqEndereco'),chave=document.getElementById('etqChave')?.value.replace(/\D/g,'');
 if(!e||!chave||e.dataset.numeroPendenteV575!==chave)return true;
 if(!e.value.trim()){alert('Informe o logradouro de entrega primeiro.');return false}
 const numero=EnderecoEntregaV572.pedirNumero({endereco:e.value,bairro:document.getElementById('etqBairro').value,cidade:document.getElementById('etqCidade').value,uf:document.getElementById('etqUf').value});
 if(!numero)return false;
 e.value=montarEnderecoEtiquetaSemDuplicarV465(e.value,numero,'');
 atualizarPendenciaNumeroEtiquetaV575(chave,false);atualizarPreviewEtiqueta();return true;
}
function validarEtiqueta(){
  if(!completarNumeroEtiquetaV575())return null;
  const d=dadosEtiquetaFormulario();
  if(!d.cliente){alert("Informe o nome do cliente.");return null}
  if(document.getElementById("etqCep")?.dataset.entregaNfeV572===d.chave_nfe&&d.chave_nfe&&(!d.endereco||!/^\d{5}-?\d{3}$/.test(d.cep||""))){alert("Confira endereço e CEP de entrega antes de imprimir.");return null}
  if(!d.cidade || !d.uf){alert("Informe a cidade e o estado.");return null}
  if(!d.numero_nf){alert("Informe o número da Nota Fiscal.");return null}
  if(d.chave_nfe.length!==44){alert("A chave da NF-e deve ter 44 dígitos.");return null}
  return d;
}

async function montarEtiquetasParaSaida(){
  const d=validarEtiqueta();
  if(!d) return null;
  await carregarBibliotecasEtiqueta();

  const container=document.getElementById("etiquetasImpressao");
  container.innerHTML="";
  container.style.display="block";
  for(let i=1;i<=d.quantidade_volumes;i++){
    container.appendChild(criarElementoEtiqueta(d,i));
  }
  await new Promise(resolve=>setTimeout(resolve,350));
  return {d,container};
}


async function converterSvgBarcodeParaCanvas(etiqueta){
  const svg=etiqueta.querySelector(".etiqueta-barcode");
  if(!svg) return;

  const rect=svg.getBoundingClientRect();
  if(!rect.width || !rect.height) return;

  const clone=svg.cloneNode(true);
  clone.setAttribute("xmlns","http://www.w3.org/2000/svg");
  clone.setAttribute("width",String(Math.max(1,Math.round(rect.width))));
  clone.setAttribute("height",String(Math.max(1,Math.round(rect.height))));

  const textoSvg=new XMLSerializer().serializeToString(clone);
  const blob=new Blob([textoSvg],{type:"image/svg+xml;charset=utf-8"});
  const url=URL.createObjectURL(blob);

  try{
    const imagem=new Image();
    await new Promise((resolve,reject)=>{
      imagem.onload=resolve;
      imagem.onerror=reject;
      imagem.src=url;
    });

    const escala=4;
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(rect.width*escala));
    canvas.height=Math.max(1,Math.round(rect.height*escala));
    canvas.className=svg.className.baseVal || "etiqueta-barcode";
    canvas.style.cssText=svg.style.cssText;

    const contexto=canvas.getContext("2d");
    contexto.scale(escala,escala);
    contexto.fillStyle="#fff";
    contexto.fillRect(0,0,rect.width,rect.height);
    contexto.drawImage(imagem,0,0,rect.width,rect.height);

    svg.replaceWith(canvas);
  }finally{
    URL.revokeObjectURL(url);
  }
}

function converterTransportadoraParaCanvas(etiqueta){
  const elemento=etiqueta.querySelector(".etiqueta-transportadora");
  if(!elemento || elemento.classList.contains("vazia")) return;

  const texto=(elemento.textContent || "").trim();
  if(!texto) return;

  // offsetWidth/Height não incluem transformações, evitando cortar texto
  // quando a transportadora for rotacionada no editor visual V464.
  const width=elemento.offsetWidth || elemento.getBoundingClientRect().width;
  const height=elemento.offsetHeight || elemento.getBoundingClientRect().height;
  if(!width || !height) return;
  const rect={width,height};

  const estilo=getComputedStyle(elemento);
  const escala=4;
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(width*escala));
  canvas.height=Math.max(1,Math.round(height*escala));
  canvas.className="etiqueta-transportadora-canvas";
  canvas.style.position="absolute";
  canvas.style.right=getComputedStyle(elemento).right;
  canvas.style.bottom=getComputedStyle(elemento).bottom;
  canvas.style.width=`${rect.width}px`;
  canvas.style.height=`${rect.height}px`;
  // Texto já foi pintado na orientação vertical original (-90 graus).
  // Reaplicar somente o giro adicional, não os 180 graus da escrita CSS.
  const dx=Math.max(-40,Math.min(40,Number(elemento.dataset.etqX)||0));
  const dy=Math.max(-40,Math.min(40,Number(elemento.dataset.etqY)||0));
  const giro=Math.max(-180,Math.min(180,Number(elemento.dataset.etqGiro)||0));
  canvas.style.transform='translate('+dx+'mm, '+dy+'mm) rotate('+giro+'deg)';
  canvas.style.transformOrigin="center center";
  canvas.style.writingMode="horizontal-tb";
  canvas.style.overflow="visible";

  const contexto=canvas.getContext("2d");
  contexto.scale(escala,escala);
  contexto.clearRect(0,0,rect.width,rect.height);
  contexto.fillStyle=estilo.color || "#000";
  contexto.font=`${estilo.fontWeight || "900"} ${estilo.fontSize || "32px"} Arial`;
  contexto.textAlign="center";
  contexto.textBaseline="middle";

  const duasLinhas=elemento.classList.contains("duas-linhas");
  if(duasLinhas){
    const linhas=[...elemento.querySelectorAll("span")]
      .map(item=>item.textContent.trim())
      .filter(Boolean);

    // V430: cada coluna tem a mesma leitura, de baixo para cima.
    // Desenhar diretamente no canvas evita que a impressão altere o writing-mode.
    const larguraColuna=rect.width/Math.max(1,linhas.length);
    linhas.forEach((linha,indice)=>{
      contexto.save();
      contexto.translate(larguraColuna*(indice+0.5),rect.height/2);
      contexto.rotate(-Math.PI/2);
      contexto.fillText(linha,0,0,Math.max(1,rect.height-4));
      contexto.restore();
    });
  }else{
    contexto.save();
    contexto.translate(rect.width/2,rect.height/2);
    contexto.rotate(-Math.PI/2);
    contexto.fillText(texto,0,0,rect.height-4);
    contexto.restore();
  }

  elemento.replaceWith(canvas);
}

async function esperarImagensEtiqueta(etiqueta){
  const imagens=[...etiqueta.querySelectorAll("img")];
  await Promise.all(imagens.map(imagem=>{
    if(imagem.complete) return Promise.resolve();
    return new Promise(resolve=>{
      imagem.addEventListener("load",resolve,{once:true});
      imagem.addEventListener("error",resolve,{once:true});
    });
  }));
}

function normalizarLogoParaCaptura(etiqueta){
  const logoGerada=etiqueta.querySelector(".etiqueta-logo");
  if(logoGerada){
    logoGerada.style.position="absolute";
    logoGerada.style.left="40mm";
    logoGerada.style.top="3mm";
    logoGerada.style.width="58mm";
    logoGerada.style.height="25mm";
    logoGerada.style.maxWidth="58mm";
    logoGerada.style.maxHeight="25mm";
    logoGerada.style.objectFit="contain";
    logoGerada.style.objectPosition="center";
    logoGerada.style.transform="none";
    logoGerada.style.zIndex="1";
  }

  const pedidoGerado=etiqueta.querySelector(".etiqueta-pedido-tag");
  if(pedidoGerado){
    pedidoGerado.style.position="absolute";
    pedidoGerado.style.left="7mm";
    pedidoGerado.style.top="8mm";
    pedidoGerado.style.width="31mm";
    pedidoGerado.style.height="13mm";
    pedidoGerado.style.maxWidth="31mm";
    pedidoGerado.style.padding="1.4mm 2mm";
    pedidoGerado.style.display=pedidoGerado.classList.contains("vazia") ? "none" : "flex";
    pedidoGerado.style.flexDirection="row";
    pedidoGerado.style.alignItems="center";
    pedidoGerado.style.justifyContent="center";
    pedidoGerado.style.whiteSpace="nowrap";
    pedidoGerado.style.overflow="hidden";
    pedidoGerado.style.zIndex="5";
  }

  // Organiza todas as linhas em áreas independentes.
  // A altura e o espaçamento maiores evitam que o html2canvas corte
  // letras ou crie faixas brancas sobre os textos.
  const configuracoes=[
    [".etiqueta-destino","36.5mm","7.5mm"],
    [".etiqueta-endereco","44.5mm","7mm"],
    [".etiqueta-bairro","52mm","7mm"],
    [".etiqueta-cep","59.5mm","7mm"],
    [".etiqueta-cidade","67mm","7mm"]
  ];

  configuracoes.forEach(([seletor,top,altura])=>{
    const elemento=etiqueta.querySelector(seletor);
    if(!elemento) return;

    elemento.style.top=top;
    elemento.style.height=altura;
    elemento.style.minHeight=altura;
    elemento.style.maxHeight=altura;
    elemento.style.lineHeight="1.25";
    elemento.style.display="block";
    elemento.style.overflow="visible";
    elemento.style.whiteSpace="nowrap";
    elemento.style.background="transparent";
    elemento.style.zIndex="3";
    elemento.style.paddingTop="0.4mm";
    elemento.style.paddingBottom="0.4mm";
    elemento.style.boxSizing="border-box";
  });

  const nf=etiqueta.querySelector(".etiqueta-nf");
  const volume=etiqueta.querySelector(".etiqueta-volume");

  [nf,volume].forEach(elemento=>{
    if(!elemento) return;
    elemento.style.top="74.5mm";
    elemento.style.height="7mm";
    elemento.style.minHeight="7mm";
    elemento.style.lineHeight="1.2";
    elemento.style.overflow="visible";
    elemento.style.background="transparent";
    elemento.style.zIndex="3";
    elemento.style.paddingTop="0.3mm";
    elemento.style.boxSizing="border-box";
  });
}

async function prepararEtiquetaParaCaptura(etiqueta){
  etiqueta.classList.add("etiqueta-preparada-impressao");
  normalizarLogoParaCaptura(etiqueta);
  await esperarImagensEtiqueta(etiqueta);
  await converterSvgBarcodeParaCanvas(etiqueta);
  converterTransportadoraParaCanvas(etiqueta);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
}

// V303 — impressão térmica baseada na rotina antiga estável, com folga física anti-quebra.
async function imprimirEtiquetas(){
  const d=validarEtiqueta();
  if(!d) return;

  try{
    await carregarBibliotecasEtiqueta();

    const janela=window.open("","_blank","width=980,height=760");
    if(!janela){
      alert("O navegador bloqueou a janela de impressão. Permita pop-ups para este site.");
      return;
    }

    janela.document.open();
    janela.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Etiquetas ${escaparHtmlEmail(d.cliente)}</title>
<style>
  @page{
    size:150mm 100mm;
    margin:0;
  }

  *{
    box-sizing:border-box;
  }

  html,
  body{
    width:150mm;
    margin:0 !important;
    padding:0 !important;
    background:#fff !important;
    overflow:visible;
  }

  #paginas{
    width:150mm;
    margin:0;
    padding:0;
  }

  .pagina{
    width:149mm !important;
    height:99mm !important;
    min-width:149mm !important;
    min-height:99mm !important;
    max-width:149mm !important;
    max-height:99mm !important;
    margin:0 !important;
    padding:0 !important;
    overflow:hidden !important;
    position:relative;
    display:block;
    page-break-after:always;
    break-after:page;
    page-break-inside:avoid;
    break-inside:avoid;
  }

  .pagina:last-child{
    page-break-after:auto;
    break-after:auto;
  }

  .pagina img{
    position:absolute;
    inset:0;
    display:block !important;
    width:149mm !important;
    height:99mm !important;
    min-width:149mm !important;
    min-height:99mm !important;
    max-width:149mm !important;
    max-height:99mm !important;
    margin:0 !important;
    padding:0 !important;
    border:0 !important;
    object-fit:fill !important;
  }

  @media print{
    html,
    body,
    #paginas{
      width:150mm !important;
      margin:0 !important;
      padding:0 !important;
    }

    .pagina{
      width:149mm !important;
      height:99mm !important;
      margin:0 !important;
      padding:0 !important;
      overflow:hidden !important;
    }
  }
</style>
</head>
<body><div id="paginas"></div></body>
</html>`);
    janela.document.close();

    const temporario=document.createElement("div");
    temporario.style.position="fixed";
    temporario.style.left="-10000px";
    temporario.style.top="0";
    temporario.style.background="#fff";
    temporario.style.zIndex="-1";
    document.body.appendChild(temporario);

    const paginas=janela.document.getElementById("paginas");

    for(let volume=1;volume<=d.quantidade_volumes;volume++){
      const etiqueta=criarElementoEtiqueta(d,volume);
      etiqueta.style.margin="0";
      etiqueta.style.boxShadow="none";
      etiqueta.style.borderRadius="0";
      etiqueta.style.transform="none";
      temporario.appendChild(etiqueta);

      await prepararEtiquetaParaCaptura(etiqueta);
      await new Promise(resolve=>setTimeout(resolve,120));

      const rectEtiqueta=etiqueta.getBoundingClientRect();
      const canvas=await html2canvas(etiqueta,{
        scale:4,
        useCORS:true,
        allowTaint:true,
        backgroundColor:"#ffffff",
        width:Math.round(rectEtiqueta.width),
        height:Math.round(rectEtiqueta.height),
        windowWidth:Math.round(rectEtiqueta.width),
        windowHeight:Math.round(rectEtiqueta.height),
        scrollX:0,
        scrollY:0,
        logging:false
      });

      const pagina=janela.document.createElement("div");
      pagina.className="pagina";
      const imagem=janela.document.createElement("img");
      imagem.src=canvas.toDataURL("image/png");
      pagina.appendChild(imagem);
      paginas.appendChild(pagina);

      etiqueta.remove();
    }

    temporario.remove();

    const imagensImpressao=[...janela.document.querySelectorAll(".pagina img")];

    await Promise.all(imagensImpressao.map(imagem=>{
      if(imagem.complete && imagem.naturalWidth>0) return Promise.resolve();

      return new Promise(resolve=>{
        const finalizar=()=>resolve();
        imagem.addEventListener("load",finalizar,{once:true});
        imagem.addEventListener("error",finalizar,{once:true});
        setTimeout(finalizar,2500);
      });
    }));

    await new Promise(resolve=>setTimeout(resolve,250));
    janela.focus();
    janela.print();
  }catch(erro){
    console.error("Erro ao imprimir etiquetas:",erro);
    alert("Não foi possível preparar a impressão: "+erro.message);
  }
}
async function baixarEtiquetasPDF(){
  try{
    const resultado=await montarEtiquetasParaSaida();
    if(!resultado) return;
    const {jsPDF}=window.jspdf;
    const etiquetas=[...resultado.container.querySelectorAll(".etiqueta-papel")];
    const pdf=new jsPDF({orientation:"landscape",unit:"mm",format:[150,100]});

    for(let i=0;i<etiquetas.length;i++){
      if(i>0) pdf.addPage([150,100],"landscape");
      etiquetas[i].style.boxShadow="none";
      etiquetas[i].style.borderRadius="0";
      etiquetas[i].style.margin="0";
      const canvas=await html2canvas(etiquetas[i],{
        scale:3,
        useCORS:true,
        allowTaint:true,
        backgroundColor:"#ffffff",
        width:etiquetas[i].scrollWidth,
        height:etiquetas[i].scrollHeight,
        windowWidth:etiquetas[i].scrollWidth,
        windowHeight:etiquetas[i].scrollHeight
      });
      pdf.addImage(canvas.toDataURL("image/png"),"PNG",0,0,150,100,undefined,"FAST");
    }

    pdf.save(`ETIQUETAS_${(resultado.d.cliente || "CLIENTE").replace(/[^a-z0-9]+/gi,"_")}_NF_${resultado.d.numero_nf}.pdf`);
    resultado.container.style.display="none";
  }catch(erro){
    console.error(erro);
    alert("Não foi possível gerar o PDF das etiquetas: "+erro.message);
  }
}

async function salvarHistoricoEtiqueta(){
  const d=validarEtiqueta();
  if(!d) return;

  const resposta=await banco.from("email_etiquetas").insert([{
    ...d,
    instagram_url:ETIQUETA_INSTAGRAM_URL,
    criado_por:usuarioLogado.login
  }]);

  if(resposta.error){
    alert("Erro ao salvar etiqueta: "+resposta.error.message);
    return;
  }

  alert("Etiqueta salva no histórico.");
  carregarHistoricoEtiquetas();
}

async function carregarHistoricoEtiquetas(){
  if(!banco || !["admin","financeiro"].includes(usuarioLogado?.tipo)) return;
  const resposta=await banco.from("email_etiquetas").select("*").order("created_at",{ascending:false}).limit(300);
  if(resposta.error){
    console.error("Erro ao carregar etiquetas:",resposta.error);
    return;
  }
  etiquetasHistorico=resposta.data || [];
  montarHistoricoEtiquetas(etiquetasHistorico);
}

function montarHistoricoEtiquetas(lista){
  const tabela=document.getElementById("etqTabelaHistorico");
  if(!tabela) return;
  tabela.innerHTML=lista.length ? lista.map(item=>`
    <tr>
      <td>${new Date(item.created_at).toLocaleString("pt-BR")}</td>
      <td>${escaparHtmlEmail(item.cliente)}</td>
      <td>${escaparHtmlEmail([item.cidade,item.uf].filter(Boolean).join("/"))}</td>
      <td>${escaparHtmlEmail(item.numero_nf || "")}</td>
      <td>${item.quantidade_volumes}</td>
      <td>${escaparHtmlEmail(item.transportadora || "")}</td>
      <td>
        <button class="btn azul" onclick="reutilizarEtiqueta('${item.id}')">Usar</button>
        <button class="btn vermelho" onclick="excluirEtiqueta('${item.id}')">Excluir</button>
      </td>
    </tr>`).join("") : `<tr><td colspan="7">Nenhuma etiqueta salva.</td></tr>`;
}

function filtrarHistoricoEtiquetas(){
  const termo=normalizarNomeEmail(document.getElementById("etqBuscaHistorico")?.value || "");
  if(!termo){montarHistoricoEtiquetas(etiquetasHistorico);return}
  montarHistoricoEtiquetas(etiquetasHistorico.filter(item=>
    normalizarNomeEmail([item.cliente,item.endereco,item.bairro,item.cep,item.numero_nf,item.transportadora,item.cidade,item.uf].join(" ")).includes(termo)
  ));
}

function reutilizarEtiqueta(id){
  const item=etiquetasHistorico.find(x=>x.id===id);
  if(!item) return;
  document.getElementById("etqCliente").value=item.cliente || "";
  document.getElementById("etqEndereco").value=item.endereco || "";
  document.getElementById("etqBairro").value=item.bairro || "";
  document.getElementById("etqCep").value=formatarCepEtiqueta(item.cep || "");
  document.getElementById("etqCidade").value=item.cidade || "";
  document.getElementById("etqUf").value=item.uf || "";
  document.getElementById("etqNf").value=item.numero_nf || "";
  document.getElementById("etqVolumes").value=item.quantidade_volumes || 1;
  document.getElementById("etqTransportadora").value=item.transportadora || "";
  document.getElementById("etqTransportadoraDuasLinhas").checked=!!item.transportadora_duas_linhas;
  document.getElementById("etqTransportadoraFonte").value=item.transportadora_fonte || "auto";
  etiquetaPedidosFaixas=Array.isArray(item.pedidos_faixas)
    ? item.pedidos_faixas.map((faixa,index)=>({
        id:faixa.id || `faixa_salva_${index}_${Date.now()}`,
        nome:String(faixa.nome || "").toUpperCase(),
        inicio:Number(faixa.inicio),
        fim:Number(faixa.fim),
        fonte:faixa.fonte || "auto"
      }))
    : [];
  montarListaFaixasPedidoEtiqueta();
  document.getElementById("etqChave").value=item.chave_nfe || "";
  atualizarPreviewEtiqueta();
  window.scrollTo({top:0,behavior:"smooth"});
}

async function excluirEtiqueta(id){
  if(!confirm("Excluir esta etiqueta do histórico?")) return;
  const resposta=await banco.from("email_etiquetas").delete().eq("id",id);
  if(resposta.error){alert("Erro ao excluir: "+resposta.error.message);return}
  carregarHistoricoEtiquetas();
}

function limparFormularioEtiqueta(){
  atualizarPendenciaNumeroEtiquetaV575('',false);
  ["etqCliente","etqEndereco","etqBairro","etqCep","etqCidade","etqUf","etqNf","etqTransportadora","etqChave"].forEach(id=>{
    const campo=document.getElementById(id);
    if(campo) campo.value="";
  });
  document.getElementById("etqVolumes").value=1;
  document.getElementById("etqTransportadoraDuasLinhas").checked=false;
  document.getElementById("etqTransportadoraFonte").value="auto";
  etiquetaPedidosFaixas=[];
  montarListaFaixasPedidoEtiqueta();
  document.getElementById("etqPedidoFonte").value="auto";
  ["etqPedidoNome","etqPedidoInicio","etqPedidoFim"].forEach(id=>{
    const campo=document.getElementById(id);
    if(campo) campo.value="";
  });
  document.getElementById("etqXml").value="";
  atualizarPreviewEtiqueta();
}

document.addEventListener("DOMContentLoaded", async function(){
  try{
    const modoPortalPublico=new URLSearchParams(location.search).has("integracao");

    if(!modoPortalPublico){
      mostrarCarregando("Conectando...");
    }

    await carregarSupabase();

    if(modoPortalPublico){
      esconderCarregando();
      return;
    }

    prepararNotificacaoMobile();
    esconderCarregando();

    // Sem sessão local, não disparar consultas nem gerar 401 de rotina.
    const salvo=localStorage.getItem("usuarioLogado");
    if(!salvo){if(sessionStorage.getItem("sf02SessaoExpirada")){sessionStorage.removeItem("sf02SessaoExpirada");mostrarBalaoSistema("Sessão expirada","Faça login novamente para continuar.")}return;}
    const resposta=await fetch("/api/integracoes?action=portal-auth",{method:"GET",credentials:"same-origin",cache:"no-store"});
    if(resposta.ok && salvo){
      const sessao=await resposta.json();
      const antigo=JSON.parse(salvo);
      if(sessao.usuario && sessao.usuario.id === antigo.id){
        definirBancoFinanceiroOrigem(sessao.bancoUrl);
        usuarioLogado={...antigo,...sessao.usuario};
        delete usuarioLogado.senha;
        localStorage.setItem("usuarioLogado",JSON.stringify(usuarioLogado));
        iniciarSistema();
        verificarBancosNoLoginV557();
      }else{localStorage.removeItem("usuarioLogado");atualizarBotaoNotificacao();}
    }else{localStorage.removeItem("usuarioLogado");atualizarBotaoNotificacao();if(resposta.status===401)mostrarBalaoSistema("Sessão expirada","Faça login novamente para continuar.");else if(resposta.status>=500)mostrarBalaoSistema("Falha ao validar sessão","Faça login novamente ou tente mais tarde.");}
  }catch(erro){
    console.error("Erro ao iniciar sistema:", erro);
    esconderCarregando();
    mostrarBalaoSistema("Erro de conexão", "Não foi possível conectar agora. Verifique a internet e atualize a página.");
  }
});

/* V117 — conferência da coleta pela NF antes da etiqueta Correios */
async function verificarColetaAgendadaParaEtiquetaCorreios(silencioso=true){
  const statusEl=document.getElementById('corColetaNfStatus');
  const numeroNf=String(valorCampoCorreios('corNumeroNF')||'').trim();
  if(!numeroNf){
    if(statusEl){statusEl.textContent='';statusEl.style.display='none';}
    return {verificado:false,semNf:true};
  }
  if(statusEl){statusEl.style.display='block';statusEl.style.color='#6f6799';statusEl.textContent='🔎 Verificando coleta agendada para a NF '+numeroNf+'...';}
  try{
    const existente=await localizarColetaPeloXmlEtiqueta({
      numeroNf,
      cliente:valorCampoCorreios('corCliente'),
      cnpjDestino:valorCampoCorreios('corDocumento'),
      chave:''
    });
    if(existente){
      const transp=existente?.frete_transportadoras?.nome||existente?.dados?.transportadora_nome||existente?.dados?.transportadora||'transportadora cadastrada';
      const st=String(existente.status||'').replace(/_/g,' ')||'agendada';
      if(statusEl){statusEl.style.color='#2e7d32';statusEl.textContent=`✅ Coleta localizada • NF ${numeroNf} • ${transp} • ${st}`;}
      if(!silencioso && typeof mostrarBalaoSistema==='function') mostrarBalaoSistema('Coleta localizada',`NF ${numeroNf} já está no Painel de Coletas.`);
      return {verificado:true,encontrada:true,agendamento:existente};
    }
    if(statusEl){statusEl.style.color='#b3261e';statusEl.textContent=`⚠️ Nenhuma coleta agendada foi localizada para a NF ${numeroNf}.`;}
    return {verificado:true,encontrada:false};
  }catch(e){
    console.warn('V117 verificar coleta da etiqueta Correios:',e);
    if(statusEl){statusEl.style.color='#b26a00';statusEl.textContent='⚠️ Não foi possível conferir a coleta agora.';}
    return {verificado:true,erro:e};
  }
}

async function confirmarColetaAntesDocumentoCorreios(){
  const numeroNf=String(valorCampoCorreios('corNumeroNF')||'').trim();
  if(!numeroNf)return true;
  const r=await verificarColetaAgendadaParaEtiquetaCorreios(true);
  if(r.encontrada || r.erro)return true;
  return confirm(`A NF ${numeroNf} não foi localizada no Painel de Coletas.\n\nDeseja continuar mesmo assim com a etiqueta/documento dos Correios?`);
}

/* V63 — Documentos oficiais Correios / Pré-Postagem */
function statusCorreiosOficial(msg,ok=true){
  const el=document.getElementById('corOficialStatus');
  if(el){el.textContent=msg||'';el.style.color=ok?'#2e7d32':'#b3261e';}
}
function parametrosCorreiosOficiais(){
  const d=dadosCorreios();
  return {
    idPrePostagem:valorCampoCorreios('corIdPrePostagem'),
    codigoObjeto:valorCampoCorreios('corRastreio').toUpperCase(),
    nf:valorCampoCorreios('corNumeroNF'),
    nome:d.cliente,
    cep:d.cep
  };
}
async function localizarPrePostagemSalvaNoPortal(p){
  try{
    const r=await banco.from('coleta_agendamentos').select('id,cliente_nome,numero_nf,protocolo_rastreio,dados,created_at').order('created_at',{ascending:false}).limit(300);
    if(r.error||!Array.isArray(r.data))return null;
    const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
    const dig=v=>String(v||'').replace(/\D/g,'');
    const alvoNome=norm(p.nome),alvoNf=dig(p.nf),alvoCep=dig(p.cep),alvoObj=String(p.codigoObjeto||'').toUpperCase().trim();
    let melhor=null;
    for(const row of r.data){
      const d=row.dados||{},pre=d.prepostagem_correios||{};
      if(!pre.idPrePostagem)continue;
      let score=0;
      if(alvoObj && String(pre.codigoObjeto||row.protocolo_rastreio||'').toUpperCase()===alvoObj)score+=900;
      if(alvoNf && dig(row.numero_nf||d.numero_nf)===alvoNf)score+=300;
      if(alvoCep && dig(d.cep_destino)===alvoCep)score+=100;
      const n=norm(row.cliente_nome||d.razao_destino);
      if(alvoNome&&n&&(n.includes(alvoNome)||alvoNome.includes(n)))score+=80;
      if(!alvoNome&&!alvoNf&&!alvoCep&&!alvoObj)score=1;
      if(score>0&&(!melhor||score>melhor.score))melhor={score,id:pre.idPrePostagem,codigoObjeto:pre.codigoObjeto||row.protocolo_rastreio||'',row,pre};
    }
    return melhor;
  }catch(e){console.warn('Busca local de pré-postagem:',e);return null;}
}
async function localizarPrePostagemCorreiosOficial(silencioso=false){
  const p=parametrosCorreiosOficiais();
  if(p.idPrePostagem){
    statusCorreiosOficial('Pré-postagem informada: '+p.idPrePostagem,true);
    return {ok:true,id:p.idPrePostagem,codigoObjeto:p.codigoObjeto||''};
  }
  const local=await localizarPrePostagemSalvaNoPortal(p);
  if(local?.id){
    const campo=document.getElementById('corIdPrePostagem');if(campo)campo.value=local.id;
    if(local.codigoObjeto&&!valorCampoCorreios('corRastreio'))document.getElementById('corRastreio').value=local.codigoObjeto;
    statusCorreiosOficial('✅ Pré-postagem localizada no Painel de Coletas: '+local.id,true);
    return {ok:true,id:local.id,idPrePostagem:local.id,codigoObjeto:local.codigoObjeto,origem:'portal'};
  }
  if(!silencioso)statusCorreiosOficial('Consultando as pré-postagens do seu contrato...',true);
  try{
    const qs=new URLSearchParams({action:'documentos-correios',modo:'localizar'});
    Object.entries(p).forEach(([k,v])=>{if(v)qs.set(k,v)});
    const r=await fetch('/api/integracoes?'+qs.toString(),{headers:{Accept:'application/json'}});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j.ok)throw new Error(j.erro||'Pré-postagem não localizada.');
    const id=j.id||j.idPrePostagem;
    if(id)document.getElementById('corIdPrePostagem').value=id;
    if(j.codigoObjeto && !valorCampoCorreios('corRastreio')) document.getElementById('corRastreio').value=j.codigoObjeto;
    statusCorreiosOficial(`✅ Pré-postagem localizada${j.codigoObjeto?' • '+j.codigoObjeto:''}`,true);
    return j;
  }catch(e){
    statusCorreiosOficial('⚠️ '+e.message,false);
    if(!silencioso)alert('Não foi possível localizar a pré-postagem dos Correios.\n\n'+e.message);
    return {ok:false,erro:e.message};
  }
}
async function abrirDocumentoCorreiosOficial(tipo){
  try{
    if(!(await confirmarColetaAntesDocumentoCorreios()))return;
    const pre=await localizarPrePostagemCorreiosOficial(true);
    const id=String(pre?.idPrePostagem||pre?.id||valorCampoCorreios('corIdPrePostagem')||'').trim();
    if(!id)throw new Error('Informe ou localize primeiro o ID da pré-postagem.');

    const rotulo=tipo==='rotulo' || tipo==='rotulo-l42';
    const dace=tipo==='dace';

    statusCorreiosOficial(
      tipo==='rotulo-l42'?'Conferindo risco aéreo e preparando rótulo L42-DT 100×150...':
      dace?'Gerando DACE completa oficial dos Correios...':
      (rotulo?'Gerando rótulo oficial...':'Gerando declaração oficial...'),
      true
    );

    const qs=new URLSearchParams({action:'documentos-correios',modo:tipo,idPrePostagem:id});
    if(rotulo){qs.set('tipoRotulo','P');qs.set('conferirPdf','1');}

    const chave=typeof chaveIntegracoesCotacao==='function'?chaveIntegracoesCotacao():'';
    const resp=await fetch('/api/integracoes?'+qs.toString(),{
      headers:chave?{'x-integrations-admin-key':chave}:{}
    });

    if(!resp.ok){
      const ct=resp.headers.get('content-type')||'';
      let detalhe='';
      if(ct.includes('application/json')){
        const j=await resp.json().catch(()=>({}));
        detalhe=j.erro||j.message||j.mensagem||JSON.stringify(j);
      }else{
        detalhe=await resp.text().catch(()=>`HTTP ${resp.status}`);
      }
      throw new Error(detalhe||`HTTP ${resp.status}`);
    }

    const revisaoAerea=rotulo&&resp.headers.get('X-Correios-Aereo-Status')==='SEM_095_INFORMADO';
    if(revisaoAerea&&!confirm('A API dos Correios não informou a lista de adicionais. O PDF oficial será aberto sem alterações para conferência. A ausência do símbolo não comprova liberação aérea. Confira a classificação real dos produtos antes de postar. Abrir PDF?')){statusCorreiosOficial('Conferência do PDF cancelada.',false);return;}
    const ct=(resp.headers.get('content-type')||'').toLowerCase();
    const dados=await resp.arrayBuffer();

    const inicioDocumento=new TextDecoder('utf-8').decode(dados.slice(0,512)).trimStart();
    const documentoHtml=!rotulo && !dace && (/^<!doctype html\b/i.test(inicioDocumento)||/^<html\b/i.test(inicioDocumento)||ct.includes('text/html'));
    if(documentoHtml){
      const html=new TextDecoder('utf-8').decode(dados);
      const blob=new Blob([html],{type:'text/html;charset=utf-8'});
      const url=URL.createObjectURL(blob);
      window.open(url,'_blank');
      setTimeout(()=>URL.revokeObjectURL(url),120000);
    }else{
      const mime=ct.includes('pdf')?'application/pdf':(ct||'application/octet-stream');
      const blob=new Blob([dados],{type:mime});
      if(mime.includes('pdf')) visualizarPdfLeveSofisticatto(blob,'Documento oficial dos Correios.pdf');
      else {const url=URL.createObjectURL(blob);window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),120000);}
    }

    statusCorreiosOficial(
      revisaoAerea?'PDF oficial disponível para conferência; classificação aérea não informada pela API.':tipo==='rotulo-l42'?'✅ Rótulo 100×150 pronto para a Elgin L42-DT.':
      dace?'✅ DACE completa oficial gerada pelos Correios.':
      (rotulo?'✅ Rótulo oficial gerado pelos Correios.':'✅ Declaração oficial aberta corretamente.'),
      true
    );
  }catch(erro){
    console.error('Documento oficial Correios:',erro);
    statusCorreiosOficial('⚠️ '+(erro?.message||erro),false);
    alert(
      'Não foi possível emitir o documento oficial dos Correios.\n\n'+
      (erro?.message||erro)+
      '\n\nSe for a DACE, confirme que a pré-postagem possui DC-e eletrônica emitida.'
    );
  }
}

// V97 COBRANCA BANCARIA
let cobrancasBancarias = [];
let cobClienteSelecionado = null;

// V138 — Instruções padrão do Banco do Brasil, conforme tela operacional da Sofisticatto.
// Campos que estavam SEM MARCA permanecem sem seleção (null).
const COBRANCA_PADRAO_BB = Object.freeze({
  abatimento:null,
  desconto:null,
  juros:{tipo:"percentual_mes",percentual:5},
  multa:{tipo:"percentual",percentual:2,dias_corridos_apos_vencimento:1},
  pagamento_parcial:null,
  protesto_negativacao:null
});

function instrucoesPadraoBancoCobranca(codigo){
  if(["bb","bradesco"].includes(String(codigo||"").toLowerCase())) return JSON.parse(JSON.stringify(COBRANCA_PADRAO_BB));
  return {abatimento:null,desconto:null,juros:null,multa:null,pagamento_parcial:null,protesto_negativacao:null};
}
function aplicarPadraoBancoCobrancaManual(){
  const cod=document.getElementById("cobBanco")?.value||"bb";
  const multa=document.getElementById("cobMulta"),juros=document.getElementById("cobJuros"),btn=document.getElementById("btnCobEmitirManual");
  if(cod==="bb"){if(multa)multa.value="2";if(juros)juros.value="5";if(btn)btn.textContent="💳 Emitir cobrança BB";}
  else if(cod==="bradesco"){if(multa)multa.value="2";if(juros)juros.value="5";if(btn)btn.textContent="💳 Emitir cobrança Bradesco";}
  else if(btn)btn.textContent="📝 Preparar cobrança";
}
function atualizarPainelInstrucoesBancoBoleto(){
  const box=document.getElementById("bolInstrucoesBancoPadrao");if(!box)return;
  const cod=document.getElementById("bolBancoCodigo")?.value||"";
  if(!["bb","bradesco"].includes(cod)){box.innerHTML="";return;}
  box.innerHTML=`<div class="bol-instrucoes-bb"><b>Padrão ${cod==="bb"?"Banco do Brasil":"Bradesco"}</b><span>Abatimento: sem marca</span><span>Desconto: sem marca</span><span>Juros: 5,00% ao mês</span><span>Multa: 2,00% • 1 dia corrido após o vencimento</span><span>Pagamento parcial: sem marca</span><span>Protesto/Negativação: sem marca</span></div>`;
}

function cobNum(v){
  if(typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v || '').trim();
  if(!s) return 0;
  if(s.includes(',')) s = s.replace(/\./g,'').replace(',','.');
  return Number(s) || 0;
}
function cobMoeda(v){ return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
function cobNorm(v){ return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }

function buscarClienteCobranca(){
  const el=document.getElementById('cobClienteBusca'), box=document.getElementById('cobClienteResultados');
  if(!el||!box)return;
  const q=cobNorm(el.value), dig=el.value.replace(/\D/g,'');
  if(q.length<2){box.classList.remove('ativo');return;}
  const lista=(emailClientes||[]).filter(c=>cobNorm(c.nome||'').includes(q)||(dig&&String(c.cpf_cnpj||'').replace(/\D/g,'').includes(dig))).slice(0,12);
  box.innerHTML=lista.length?lista.map(c=>`<button type="button" onclick="selecionarClienteCobranca('${c.id}')"><strong>${escaparHtmlEmail(c.nome||'')}</strong><span>${escaparHtmlEmail([c.cpf_cnpj,c.cidade,c.uf].filter(Boolean).join(' • '))}</span></button>`).join(''):'<div class="cobranca-sem-resultado">Nenhum cliente encontrado.</div>';
  box.classList.add('ativo');
}


/* V495: cadastro usado na emissão manual; sem envio bancário ao corrigir. */
function abrirEditorClienteCobrancaV495(){
 const cliente=cobClienteSelecionado;
 if(!cliente?.id){alert('Selecione um cliente cadastrado.');return}
 let modal=document.getElementById('modalClienteCobrancaV495');
 if(!modal){
  modal=document.createElement('div');modal.id='modalClienteCobrancaV495';
  modal.style.cssText='position:fixed;inset:0;background:#1d142e99;z-index:2147482500;display:none;align-items:center;justify-content:center;padding:12px';
  modal.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="cobEdTit" style="background:white;color:#252038;border-radius:14px;padding:20px;max-height:90vh;overflow:auto;width:min(660px,96vw);font:14px Segoe UI,Arial,sans-serif"><h3 id="cobEdTit" style="color:#5a4fa3;margin:0 0 8px">✏️ Corrigir cadastro do pagador</h3><p>Revise os dados utilizados pelos bancos. Nenhum boleto será emitido ao salvar.</p><div id="cobEdCampos" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px"></div><p id="cobEdMsg" role="status" style="color:#bd2944;white-space:pre-wrap"></p><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn azul" id="cobEdCancelar">Cancelar</button><button type="button" class="btn verde" id="cobEdSalvar">💾 Salvar cadastro</button></div></section>';
  const campos=[['nome','Nome'],['cpf_cnpj','CPF/CNPJ'],['cep','CEP'],['endereco','Endereço'],['numero','Número'],['complemento','Complemento'],['bairro','Bairro'],['cidade','Cidade'],['uf','UF']];
  const grid=modal.querySelector('#cobEdCampos');
  for(const item of campos){
   const field=document.createElement('label');field.style.cssText='display:flex;flex-direction:column;gap:5px;font-weight:600';
   const label=document.createElement('span');label.textContent=item[1];
   const input=document.createElement('input');input.dataset.campo=item[0];input.style.cssText='padding:9px;border:1px solid #d2cbe6;border-radius:8px;background:#faf9fd;font:inherit;min-width:0';
   if(item[0]==='uf'){input.maxLength=2;input.oninput=()=>{input.value=input.value.toUpperCase().replace(/[^A-Z]/g,'')}}
   if(item[0]==='cep')input.onblur=async()=>{
    if(String(input.value||'').replace(/\D/g,'').length!==8)return;
    const info=await consultarCepRelatorio(input.value);
    if(info?.ok)for(const pair of [['cidade',info.cidade],['uf',info.uf],['bairro',info.bairro],['endereco',info.logradouro]]){
     const field=modal.querySelector('[data-campo="'+pair[0]+'"]');
     if(field&&!field.value.trim()&&pair[1])field.value=pair[1];
    }
   };
   field.append(label,input);grid.append(field);
  }
  modal.querySelector('#cobEdCancelar').onclick=fecharEditorClienteCobrancaV495;
  modal.querySelector('#cobEdSalvar').onclick=salvarEditorClienteCobrancaV495;
  modal.addEventListener('click',e=>{if(e.target===modal)fecharEditorClienteCobrancaV495()});
  document.body.append(modal);
 }
 modal.dataset.clienteId=String(cliente.id);
 modal.querySelectorAll('[data-campo]').forEach(el=>{const k=el.dataset.campo;el.value=String(cliente[k]||(k==='endereco'?cliente.logradouro:'')||'')});
 modal.querySelector('#cobEdMsg').textContent='';
 modal.style.display='flex';modal.querySelector('[data-campo="uf"]').focus();
}
function fecharEditorClienteCobrancaV495(){const m=document.getElementById('modalClienteCobrancaV495');if(m)m.style.display='none'}
async function salvarEditorClienteCobrancaV495(){
 const m=document.getElementById('modalClienteCobrancaV495'),id=m?.dataset.clienteId;
 const c=(emailClientes||[]).find(x=>String(x.id)===String(id)),btn=m?.querySelector('#cobEdSalvar');
 if(!m||!c||String(cobClienteSelecionado?.id)!==String(id))return;
 const dados={};m.querySelectorAll('[data-campo]').forEach(e=>{dados[e.dataset.campo]=e.value.trim()});
 dados.uf=String(dados.uf||'').toUpperCase();
 const v=validarCadastroClienteParaBancos({...c,...dados});
 const aviso=m.querySelector('#cobEdMsg');
 if(!v.ok){aviso.textContent='Corrija:\n• '+v.problemas.join('\n• ');return}
 btn.disabled=true;
 try{
  const res=await banco.from('email_clientes').update({...dados,atualizado_em:new Date().toISOString()})
    .eq('id',id).select('*').single();
  if(res.error||!res.data)throw Error(res.error?.message||'Cadastro não retornou após salvar');
  const i=emailClientes.findIndex(x=>String(x.id)===String(id));if(i>=0)emailClientes[i]=res.data;
  cobClienteSelecionado=res.data;selecionarClienteCobranca(id);
  fecharEditorClienteCobrancaV495();
  if(typeof mostrarBalaoSistema==='function')mostrarBalaoSistema('Cadastro atualizado','Revise a cobrança e confirme novamente a emissão.');
 }catch(e){aviso.textContent='Falha ao salvar: '+String(e.message||e).slice(0,220)}
 finally{btn.disabled=false}
}

function selecionarClienteCobranca(id){
  cobClienteSelecionado=(emailClientes||[]).find(c=>String(c.id)===String(id))||null;
  if(!cobClienteSelecionado)return;
  document.getElementById('cobClienteId').value=id;
  document.getElementById('cobClienteBusca').value=cobClienteSelecionado.nome||'';
  document.getElementById('cobClienteResultados').classList.remove('ativo');
  const validacao=validarCadastroClienteParaBancos(cobClienteSelecionado);
  const falt=validacao.problemas;
  document.getElementById('cobClienteResumo').innerHTML=
    '<strong>'+escaparHtmlEmail(cobClienteSelecionado.nome||'')+'</strong>'+
    '<span>'+escaparHtmlEmail(cobClienteSelecionado.cpf_cnpj||'Documento não informado')+'</span>'+
    '<span>'+escaparHtmlEmail([cobClienteSelecionado.endereco||cobClienteSelecionado.logradouro,cobClienteSelecionado.numero,cobClienteSelecionado.bairro,cobClienteSelecionado.cidade,cobClienteSelecionado.uf,cobClienteSelecionado.cep].filter(Boolean).join(' • '))+'</span>'+
    (falt.length?'<div class="cobranca-alerta">⚠ Dados faltando: '+falt.map(escaparHtmlEmail).join(', ')+'</div>':'')+
    '<button type="button" class="btn azul" style="margin-top:8px" onclick="abrirEditorClienteCobrancaV495()">✏️ Corrigir cadastro</button>';
  if(falt.length)setTimeout(()=>{if(String(cobClienteSelecionado?.id)===String(id))abrirEditorClienteCobrancaV495()},60);
  previsualizarCobranca();
}

function dadosNovaCobranca(){
  return {
    cliente_id:document.getElementById('cobClienteId')?.value||null,
    cliente_nome:cobClienteSelecionado?.nome||document.getElementById('cobClienteBusca')?.value||'',
    cpf_cnpj:cobClienteSelecionado?.cpf_cnpj||'',
    endereco:cobClienteSelecionado?.endereco||cobClienteSelecionado?.logradouro||'',
    numero:cobClienteSelecionado?.numero||'', complemento:cobClienteSelecionado?.complemento||'', bairro:cobClienteSelecionado?.bairro||'',
    cep:cobClienteSelecionado?.cep||'', cidade:cobClienteSelecionado?.cidade||'', uf:cobClienteSelecionado?.uf||'', email:cobClienteSelecionado?.email||'',
    banco:document.getElementById('cobBanco')?.value||'bb', tipo:document.getElementById('cobTipo')?.value||'boleto_pix',
    valor:cobNum(document.getElementById('cobValor')?.value), vencimento:document.getElementById('cobVencimento')?.value||'',
    numero_nf:document.getElementById('cobNumeroNf')?.value||'', referencia:document.getElementById('cobReferencia')?.value||'',
    multa_percentual:cobNum(document.getElementById('cobMulta')?.value), juros_percentual:cobNum(document.getElementById('cobJuros')?.value),
    descricao:document.getElementById('cobDescricao')?.value||''
  };
}

/* V471 — parcelamento manual, alinhado ao relatório, sem emissão automática */
let cobrancaManualParcelasV471=[];
let cobrancaManualEmissaoEmAndamentoV471=false;
function condicaoManualCobrancaV471(){
 const sel=document.getElementById('cobCondicaoManualV471')?.value||'avista';
 return sel==='personalizado'?(document.getElementById('cobCondicaoCustomV471')?.value||'').trim():sel;
}

function prazosManualCobrancaV471(){
 const raw=condicaoManualCobrancaV471();
 if(raw==='avista')return [0];
 if(!/^[1-9]\d{0,2}(?:\/[1-9]\d{0,2}){0,11}$/.test(raw))return [];
 const parts=raw.split('/').map(Number);
 if(parts.some((n,i)=>n>365||(i>0&&n<=parts[i-1])))return [];
 return parts;
}

function atualizarParcelasManualCobrancaV471(){
 const sel=document.getElementById('cobCondicaoManualV471')?.value||'avista';
 const box=document.getElementById('cobCondicaoCustomBoxV471');
 if(box)box.style.display=sel==='personalizado'?'block':'none';
 const dataBase=document.getElementById('cobVencimento')?.value||'';
 const total=cobNum(document.getElementById('cobValor')?.value);
 const prazos=prazosManualCobrancaV471();
 cobrancaManualParcelasV471=[];
 if(prazos.length&&dataBase&&total>0){
  const valores=dividirValorParcelasBoleto(total,prazos.length);
  cobrancaManualParcelasV471=prazos.map((dias,i)=>({
   numero:i+1,total:prazos.length,prazo:dias,
   vencimento:sel==='avista'?dataBase:dataSomadaBoleto(dataBase,dias),
   valor:valores[i]
  }));
 }
 renderParcelasManualCobrancaV471();
}

function alterarParcelaManualCobrancaV471(indice,campo,valor){
 const item=cobrancaManualParcelasV471[indice];
 if(!item||!['valor','vencimento'].includes(campo))return;
 if(campo==='valor')item.valor=cobNum(valor);
 else item.vencimento=String(valor||'').slice(0,10);
 renderParcelasManualCobrancaV471();
}

function validarParcelasManualCobrancaV471(){
 const total=cobNum(document.getElementById('cobValor')?.value);
 const prazos=prazosManualCobrancaV471();
 const base=document.getElementById('cobVencimento')?.value||'';
 if(!prazos.length)return {ok:false,erro:'Informe uma condição válida: prazos positivos, crescentes e separados por / (até 12 parcelas, máximo 365 dias).'};
 if(!/^\d{4}-\d{2}-\d{2}$/.test(base))return {ok:false,erro:'Informe a data-base (ou vencimento, para à vista).'};
 if(!(total>0))return {ok:false,erro:'Informe o valor total da cobrança.'};
 if(cobrancaManualParcelasV471.length!==prazos.length)return {ok:false,erro:'Atualize a prévia das parcelas antes de emitir.'};
 if(cobrancaManualParcelasV471.some((p,i)=>p.prazo!==prazos[i]||!p.vencimento||!Number.isFinite(p.valor)||p.valor<=0))
  return {ok:false,erro:'Revise os prazos, valores e vencimentos de todas as parcelas.'};
 const soma=cobrancaManualParcelasV471.reduce((s,p)=>s+Math.round(p.valor*100),0);
 const esperado=Math.round(total*100);
 if(soma!==esperado)return {ok:false,erro:'A soma das parcelas ('+cobMoeda(soma/100)+') difere do total ('+cobMoeda(esperado/100)+').'};
 const escolha=document.getElementById('cobCondicaoManualV471')?.value||'avista';
 return {ok:true,parcelas:cobrancaManualParcelasV471.map(p=>({...p})),condicao:escolha==='avista'?'À vista':condicaoManualCobrancaV471(),data_base:base};
}

function renderParcelasManualCobrancaV471(){
 const box=document.getElementById('cobParcelasManualV471');
 if(!box)return;
 const sel=document.getElementById('cobCondicaoManualV471')?.value||'avista';
 const lbl=document.getElementById('cobDataBaseLabelV471');
 if(lbl)lbl.textContent=sel==='avista'?'Vencimento':'Data-base dos prazos';
 const estado=validarParcelasManualCobrancaV471();
 if(!cobrancaManualParcelasV471.length){
  box.innerHTML='<p style="font-size:12px;color:#716880;margin:7px 0">'+escaparHtmlEmail(estado.erro||'Preencha valor e data-base para visualizar as parcelas.')+'</p>';
  return;
 }
 const linhas=cobrancaManualParcelasV471.map((p,i)=>`<tr>
  <td style="padding:6px">${p.numero}/${p.total}</td><td style="padding:6px">${p.prazo?p.prazo+' dias':'À vista'}</td>
  <td style="padding:6px"><input type="date" aria-label="Vencimento parcela ${p.numero}" value="${escaparHtmlEmail(p.vencimento||'')}" onchange="alterarParcelaManualCobrancaV471(${i},'vencimento',this.value)" style="width:100%;min-width:125px"></td>
  <td style="padding:6px"><input type="text" inputmode="decimal" aria-label="Valor parcela ${p.numero}" value="${Number(p.valor||0).toFixed(2).replace('.',',')}" onchange="alterarParcelaManualCobrancaV471(${i},'valor',this.value)" style="width:100%;min-width:90px"></td></tr>`).join('');
 const soma=cobrancaManualParcelasV471.reduce((s,p)=>s+Math.round(p.valor*100),0)/100;
 box.innerHTML=`<div style="overflow:auto"><table style="width:100%;min-width:400px;font-size:12px;border-collapse:collapse"><thead><tr><th>Parcela</th><th>Prazo</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>${linhas}</tbody></table></div>
 <p role="status" style="font-size:12px;color:${estado.ok?'#256c37':'#bb1e36'};margin:9px 0"><b>Total das parcelas: ${cobMoeda(soma)}</b> ${estado.ok?'✓ Confere':escaparHtmlEmail(estado.erro)}</p>`;
}

function resumoManualCobrancaV471(){
 const estado=validarParcelasManualCobrancaV471();
 if(!estado.ok)return '<div style="margin-top:10px;color:#aa1d36">⚠ '+escaparHtmlEmail(estado.erro)+'</div>';
 return '<div style="margin-top:12px;border-top:1px solid #ddd;padding-top:9px"><b>Condição: '+escaparHtmlEmail(estado.condicao)+'</b>'+
  estado.parcelas.map(p=>'<div style="margin-top:5px">'+p.numero+'/'+p.total+' • '+escaparHtmlEmail(p.vencimento)+' • '+cobMoeda(p.valor)+'</div>').join('')+'</div>';
}

function previsualizarCobranca(){
  const d=dadosNovaCobranca(), b=document.getElementById('cobPreview'); if(!b)return;
  b.innerHTML=`<div class="cobranca-preview-doc"><div class="cobranca-preview-bank">${d.banco==='bb'?'BANCO DO BRASIL':'BRADESCO'}</div><div class="cobranca-preview-valor">${cobMoeda(d.valor)}</div><div><b>Pagador:</b> ${escaparHtmlEmail(d.cliente_nome||'—')}</div><div><b>Documento:</b> ${escaparHtmlEmail(d.cpf_cnpj||'—')}</div><div><b>${(document.getElementById('cobCondicaoManualV471')?.value||'avista')==='avista'?'Vencimento':'Data-base'}:</b> ${d.vencimento?new Date(d.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'}</div><div><b>NF:</b> ${escaparHtmlEmail(d.numero_nf||'—')}</div><div><b>Tipo:</b> ${d.tipo==='boleto_pix'?'Boleto + Pix':'Boleto'}</div><div><b>Multa:</b> ${d.multa_percentual}% • <b>Juros:</b> ${d.juros_percentual}% a.m.</div>${resumoManualCobrancaV471()}</div>`;
}

function seuNumeroBradescoOperacional(numeroNf,parcelaNumero=1,parcelaTotal=1){
  // V264: cada parcela precisa ter um Seu Nº (nuCliente) próprio no Bradesco.
  // O layout aceita até 10 caracteres. Ex.: 55976NF-01, 55976NF-02, 55976NF-03.
  const base=String(numeroNf||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  if(Number(parcelaTotal||1)<=1)return base.slice(0,10);
  const suf='-'+String(Number(parcelaNumero||1)).padStart(2,'0').slice(-2);
  return (base.slice(0,10-suf.length)+suf).slice(0,10);
}
function bradescoDetalheResposta(ret){
  const registro=ret?.registro||ret||{};
  let d=registro?.resposta_bradesco ?? ret?.resposta_bradesco ?? null;
  if(typeof d==='string'){try{d=JSON.parse(d)}catch(_){return d.slice(0,1800)}}
  if(!d || typeof d!=='object') return 'O Bradesco não retornou uma mensagem detalhada.';
  const partes=[];
  const chaves=['mensagem','message','descricao','detail','erro','error','motivo','causa','mensagemErro','mensagemRetorno','statusMensagem'];
  for(const k of chaves){
    const v=d?.[k];
    if(v!==undefined&&v!==null&&String(v).trim()&&typeof v!=='object') partes.push(String(v).trim());
  }
  const codigos=['codigo','codigoErro','codigoRetorno','code','status'];
  for(const k of codigos){
    const v=d?.[k];
    if(v!==undefined&&v!==null&&String(v).trim()&&!partes.some(x=>x.includes(String(v)))) partes.unshift(`${k}: ${v}`);
  }
  const listas=['erros','errors','errosValidacao','mensagens','messages'];
  for(const k of listas){
    const arr=d?.[k];
    if(Array.isArray(arr)){
      for(const item of arr.slice(0,12)){
        if(typeof item==='string'&&item.trim()) partes.push(item.trim());
        else if(item&&typeof item==='object'){
          const v=item.mensagem??item.message??item.descricao??item.detail??item.erro??item.error;
          if(v) partes.push(String(v).trim());
        }
      }
    }
  }
  return partes.length?[...new Set(partes)].join(' | '):JSON.stringify(d,null,2).slice(0,1800);
}

function bradescoRespostaBruta(ret){
  const d=ret?.registro?.resposta_bradesco ?? ret?.resposta_bradesco ?? null;
  if(d===null||d===undefined)return '';
  return typeof d==='string'?d:JSON.stringify(d,null,2);
}

async function bradescoReqProducao(action,body,_tentativa=0){
  const perfilCobranca=usuarioEhCobrancaV293()||usuarioEhBancoV562();
  const acoesCobranca=new Set(['preparar-emissao-producao-v248','emitir-cobranca-producao-v248','verificar-preparacao-sem-envio-v495','consultar-status-titulo','listar-pendencias-carteira','consultar-segunda-via-v389','sincronizar-status']);
  if(perfilCobranca&&!acoesCobranca.has(action))throw new Error('Operação Bradesco não permitida para o perfil Cobrança.');
  const chave=perfilCobranca?'':await garantirAutorizacaoIntegracoesV315(false);
  const r=await fetch(`/api/banco-bradesco?action=${encodeURIComponent(action)}&ambiente=producao`,{
    method:'POST',credentials:'same-origin',
    headers:{...(chave?{'x-integrations-admin-key':chave}:{}),'Content-Type':'application/json'},
    body:JSON.stringify({...body,ambiente:'producao'})
  });
  const j=await r.json().catch(()=>({}));
  if(r.status===401&&!perfilCobranca&&_tentativa===0){await garantirAutorizacaoIntegracoesV315(true);return bradescoReqProducao(action,body,1);}
  if(!r.ok||j.ok===false){const e=new Error(j.erro||j.mensagem||`Bradesco HTTP ${r.status}`);e.bradescoResponse=j;throw e;}
  return j;
}
function payloadBradescoDeCobranca(p,seuNumero){
  return {nome:String(p.cliente_nome||''),documento:String(p.cpf_cnpj||'').replace(/\D/g,''),valor:Number(p.valor||0),vencimento:String(p.vencimento||''),seuNumero:String(seuNumero||''),cep:String(p.cep||'').replace(/\D/g,''),logradouro:String(p.endereco||''),numero:String(p.numero||'SN'),complemento:String(p.complemento||''),bairro:String(p.bairro||''),municipio:String(p.cidade||''),uf:String(p.uf||'').toUpperCase(),especie:'2',mensagem:'COBRANCA SOFISTICATTO',email:p.email||null,juros_percentual:p.juros_percentual??5,multa_percentual:p.multa_percentual??2,numero_nf_original:String(p.numero_nf||''),registro_id:p.id||null,relatorio_id:p.relatorio_id||null,parcela_numero:Number(p.parcela_numero||1),parcela_total:Number(p.parcela_total||1),referencia:p.referencia||null};
}
async function emitirBradescoOperacional(p,{confirmar=true}={}){
  const seuNumero=seuNumeroBradescoOperacional(p.numero_nf,p.parcela_numero,p.parcela_total);
  if(!seuNumero)throw new Error('Informe a NF/pedido para gerar o Seu Nº do Bradesco.');
  const aviso627=alertaEncargosV627(p,'bradesco');if(aviso627)throw Error(aviso627);
  const body=payloadBradescoDeCobranca(p,seuNumero);
  const prev=await bradescoReqProducao('preparar-emissao-producao-v248',body),hash=prev?.preparacao?.hash;
  if(!hash)throw new Error('O Bradesco não retornou a confirmação da prévia. Nenhum boleto foi enviado.');
  if(confirmar){const ok=confirm(`EMISSÃO REAL BRADESCO\n\nCliente: ${body.nome}\nNF/Pedido: ${p.numero_nf}\nParcela: ${body.parcela_numero}/${body.parcela_total}\nSeu Nº: ${body.seuNumero}\nValor: ${cobMoeda(body.valor)}\nVencimento: ${body.vencimento}\n\nConfirma UMA tentativa de emissão?`);if(!ok)throw new Error('Emissão cancelada pelo usuário.');}
  return bradescoReqProducao('emitir-cobranca-producao-v248',{...body,preview_hash:hash,confirmacao:'EMITIR_PRODUCAO'});
}

function alertaEncargosV627(p,banco){
 const br=banco==='bradesco';
 for(const campo of ['juros','multa']){
  const s=String(p[campo+'_percentual']??'').trim().replace(',','.');
  if(!/^\d+(?:\.\d{1,4})?$/.test(s)||!(Number(s)>0)||Number(s)>(campo==='multa'?2:100)||(br&&/\.\d{2}\d*[1-9]/.test(s)))
   return 'Confira '+campo+' da NF '+(p.numero_nf||'em preparação')+'. Informe um percentual maior que zero, até '+(campo==='multa'?2:100)+'%'+(br?' com até duas casas decimais.':'.');
 }
 return '';
}
function pagamentoSalvoV627(r){
 if(r.bradesco_data_pagamento)return r.bradesco_data_pagamento;
 if(r.banco!=='bradesco'||r.status!=='pago'||!(Number(r.bradesco_valor_pago)>0))return null;
 const s=String(r.banco_resposta?.titulo?.dtPagto??'').padStart(8,'0');
 if(!/^\d{4}20\d{2}$/.test(s))return null;
 const d=s.slice(4)+'-'+s.slice(2,4)+'-'+s.slice(0,2),v=Date.parse(d+'T12:00:00Z');
 return Number.isFinite(v)&&new Date(v).toISOString().slice(0,10)===d&&d<=String(r.bradesco_ultima_consulta||'').slice(0,10)?d:null;
}
function encargosPagosV632(x){
 if(x.banco!=='bradesco'||x.status!=='pago')return '';
 const cents=v=>{
  if(!/^\d{1,13}(?:\.\d{1,2})?$/.test(String(v??'')))return null;
  const [i,d='']=String(v).split('.');
  return Number(i)*100+Number(d.padEnd(2,'0'));
 };
 const original=cents(x.valor),pago=cents(x.bradesco_valor_pago);
 if(!original||!pago)return '';
 const n=x.banco_resposta?.notificacaoPagamento;
 const nn=v=>/^\d{1,13}$/.test(String(v))?String(v).padStart(13,'0'):'';
 if(n&&nn(n.nossoNumero)&&nn(n.nossoNumero)===nn(x.nosso_numero)&&
    n.dataPagamento&&n.dataPagamento===pagamentoSalvoV627(x)&&n.dataVencimento===x.vencimento&&
    cents(n.valorBoleto)===original&&cents(n.valorPagamento)===pago){
  const j=cents(n.valorJuros),m=cents(n.valorMulta),a=cents(n.valorAbatimento),d=cents(n['valorDesc.']??n.valorDesconto);
  if([j,m,a,d].every(v=>v!==null)&&original+j+m-a-d===pago)
   return 'Juros pagos '+cobMoeda(j/100)+' • Multa paga '+cobMoeda(m/100);
 }
 return pago>original?'Acréscimo '+cobMoeda((pago-original)/100)+' • Juros e multa não discriminados':'';
}
function resumoEncargosV627(x){
 const local=Number(x.juros_percentual)>0&&Number(x.multa_percentual)>0;
 const parcial=[3,'Retorno incompleto. Conferir no banco.'];
 if(x.banco==='bb'){
  const e=x.banco_resposta?.encargosBB;
  if(e?.juros==null||e?.multa==null)return [3,'BB sem confirmação dos dois percentuais.'];
  const ok=local&&e.juros===Number(x.juros_percentual)&&e.multa===Number(x.multa_percentual);
  return [ok?4:1,(ok?'Percentuais conferem. ':'Revisar percentuais. ')+'Juros '+e.juros+'% e multa '+e.multa+'%.'];
 }
 const t=x.banco_resposta?.titulo;
 if(!t||['valPerm','valMulta','codComisPerm','codValMul','diasJuros','diasMulta'].some(k=>t[k]==null||!/^\d+$/.test(String(t[k]))))return parcial;
 const j=Number(t.valPerm),m=Number(t.valMulta);
 if(!j||!m)return [local?1:0,local?'Retorno zerado. Reconsultar antes de concluir.':'Encargos zerados no cadastro e no retorno.'];
 if(!local)return [1,'Banco informa encargos, cadastro local zerado ou incompleto.'];
 if(Number(t.diasJuros)!==1||Number(t.diasMulta)!==1||Number(t.codValMul)!==2||Number(t.qtdeCasMul)!==2||Number(t.qtdeCas)!==2||m!==Math.round(Number(x.multa_percentual)*100))
  return [1,'Conferir multa, casas decimais e início da cobrança.'];
 const taxa=Number(x.juros_percentual);
 const diario=Math.floor(Math.round(Number(x.valor)*100)*taxa/3000+1e-8);
 if(Number(t.codComisPerm)===1&&j===diario)return [4,'Valor diário compatível e multa conferida.'];
 if(Number(t.codComisPerm)===2&&j===Math.round(taxa*100)&&j!==diario)return [4,'Percentuais compatíveis com o cadastro.'];
 return [2,'Conferir modalidade dos juros com o Bradesco.'];
}
function conferirHistoricoV627(){
 const alvo=document.getElementById('resultadoEncargos627');
 if(!alvo)return;
 alvo.replaceChildren();
 const itens=(cobrancasBancarias||[]).filter(x=>['bradesco','bb'].includes(x.banco)&&x.emitido_em&&['aberto','vencido'].includes(x.status))
  .map(x=>({x,r:resumoEncargosV627(x)})).sort((a,b)=>a.r[0]-b.r[0]||String(a.x.vencimento).localeCompare(String(b.x.vencimento)));
 const legenda=document.createElement('p');
 legenda.textContent='Histórico carregado • '+itens.length+' ativos • '+itens.filter(i=>i.r[0]<3).length+' para revisar • '+itens.filter(i=>i.r[0]===3).length+' sem confirmação completa. Os retornos salvos podem ser anteriores à regularização. Verificar consulta apenas o título escolhido e atualiza o histórico local.';
 alvo.append(legenda);
 const tab=document.createElement('table');
 tab.style.cssText='width:100%;font-size:13px;text-align:left';
 const h=tab.createTHead().insertRow();
 for(const nome of ['Banco','NF / parcela','Vencimento','Última consulta salva','Encargos','Ação']){
  const th=document.createElement('th');th.textContent=nome;h.append(th);
 }
 const corpo=tab.createTBody();
 for(const {x,r} of itens){
  const linha=corpo.insertRow(),bb=x.banco==='bb',data=x[x.banco+'_ultima_consulta'];
  for(const v of [bb?'BB':'Bradesco',referenciaParcelaCobrancaV470(x),String(x.vencimento||'').slice(0,10).split('-').reverse().join('/'),data?new Date(data).toLocaleDateString('pt-BR'):'—',r[1]]){
   const td=linha.insertCell();td.textContent=v;td.style.padding='6px';
  }
  linha.cells[4].style.color=r[0]<3?'#992c1b':r[0]===4?'#006443':'#574d74';
  const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent='Verificar';
  btn.style.cssText=bb?'background:#ffeb00;color:#003399':'background:#cc092f;color:white';
  btn.setAttribute('data-verifica-'+x.banco,x.id);
  btn.onclick=async()=>{try{await (bb?verificarStatusBbV380:verificarStatusBradescoV277)(x.id)}finally{conferirHistoricoV627()}};
  linha.insertCell().append(btn);
 }
 alvo.append(tab);
}

async function emitirCobrancaBancaria(){
 // V509: cobrança pode emitir somente pela aba individual; outras operações mantêm restrição.
 if(usuarioEhCobrancaV293() && document.getElementById('cobAbaEmissao')?.style.display==='none')return alert('Acesso restrito à aba Emissão de boleto.');
 if(cobrancaManualEmissaoEmAndamentoV471)return;
 const d=dadosNovaCobranca(),st=document.getElementById('cobStatus'),btn=document.getElementById('btnCobEmitirManual');
 if(!d.cliente_id)return alert('Selecione um cliente cadastrado.');
 if(!d.cpf_cnpj)return alert('O cliente precisa ter CPF/CNPJ.');
 if(!d.cep)return alert('O cliente precisa ter CEP.');
 if(!(d.endereco&&d.numero)){abrirEditorClienteCobrancaV495();return}
 const cadastroV495=validarCadastroClienteParaBancos({...d,nome:d.cliente_nome});
 if(!cadastroV495.ok){abrirEditorClienteCobrancaV495();return}
 if(!(d.valor>0))return alert('Informe um valor válido.');
 const conf=validarParcelasManualCobrancaV471();
 if(!conf.ok)return alert(conf.erro);
 if(["bb","bradesco"].includes(d.banco)){const aviso=alertaEncargosV627(d,d.banco);if(aviso)return alert(aviso);}
 const numeroNf=String(d.numero_nf||'').trim();
 const riscoV562=SegurancaEmissaoV562.motivo(d.valor,[numeroNf,d.referencia],conf.parcelas);if(riscoV562)return alert(riscoV562);
 if(!numeroNf)return alert('Informe o Nº NF/Título para emitir as parcelas com segurança.');
 if(conf.parcelas.length>1&&/-\d{1,3}$/.test(numeroNf))return alert('Informe a NF sem o sufixo da parcela. O sistema acrescentará -01, -02... automaticamente.');
 if(numeroNf.length>(d.banco==='bradesco'?(conf.parcelas.length>1?7:10):(conf.parcelas.length>1?12:15)))
  return alert('O Nº da NF é longo para esta condição e carteira. Reduza a referência antes da emissão para evitar truncamento de identificadores.');
 const resumo=conf.parcelas.map(p=>p.numero+'/'+p.total+' • '+p.vencimento+' • '+cobMoeda(p.valor)
  +(d.banco==='bradesco'?' • Seu Nº Bradesco: '+seuNumeroBradescoOperacional(numeroNf,p.numero,p.total):'')).join('\n');
 if(!confirm('EMISSÃO BANCÁRIA REAL\n\nBanco: '+(d.banco==='bb'?'Banco do Brasil':'Bradesco')+'\nCliente: '+d.cliente_nome+'\nNF: '+numeroNf+'\nCondição: '+conf.condicao+'\nTotal: '+cobMoeda(d.valor)+'\n\n'+resumo+'\n\nConfirma emissão sequencial das '+conf.parcelas.length+' parcela(s)?'))return;
 cobrancaManualEmissaoEmAndamentoV471=true;
 if(btn){btn.disabled=true;btn.textContent='Conferindo e emitindo parcelas...';}
 let confirmadas=0;
 const emitidos=[];
 let etapa='';
 try{
  // Falhar fechado: se não for possível checar duplicidade, não iniciar emissão.
  etapa='Pré-checagem de duplicidade';
  const dup=await banco.from('cobrancas_bancarias').select(
    'id,numero_nf,cliente_id,cpf_cnpj,parcela_numero,parcela_total,status,nosso_numero,banco_nosso_numero,linha_digitavel,banco_linha_digitavel,codigo_barras,banco_codigo_barras,emitido_em,banco_payload,banco_resposta,origem,valor,vencimento,uf')
    .eq('banco',d.banco).eq('numero_nf',numeroNf).limit(50);
  if(dup.error)throw new Error('Não foi possível verificar duplicidade: '+dup.error.message);
  const encontrados=dup.data||[],reaproveitar=new Map();
  if(encontrados.length){
   if(d.banco!=='bradesco'||encontrados.length===50)throw new Error('Já existem cobranças desta NF neste banco. Consulte o Histórico.');
   for(const reg of encontrados){
    const parcela=conf.parcelas.find(x=>x.numero===Number(reg.parcela_numero));
    const semResultado=['nosso_numero','banco_nosso_numero','linha_digitavel','banco_linha_digitavel',
      'codigo_barras','banco_codigo_barras','emitido_em','banco_payload','banco_resposta'].every(k=>!reg[k]);
    const confere=parcela&&Number(reg.parcela_total)===conf.parcelas.length
      &&Math.round(Number(reg.valor||0)*100)===Math.round(parcela.valor*100)
      &&String(reg.vencimento||'').slice(0,10)===parcela.vencimento
      &&String(reg.cliente_id||'')===String(d.cliente_id||'')
      &&String(reg.cpf_cnpj||'').replace(/\D/g,'')===String(d.cpf_cnpj||'').replace(/\D/g,'');
    if(reg.status!=='pendente_integracao'||reg.origem!=='integracao_bancaria_manual'
       ||!semResultado||!confere||String(reg.uf||'').trim()
       ||reaproveitar.has(Number(reg.parcela_numero)))
       throw new Error('A NF '+numeroNf+' possui emissão, dados divergentes ou tentativa incerta. Bloqueio mantido; consulte o Histórico.');
    reaproveitar.set(Number(reg.parcela_numero),reg);
   }
   // O backend verifica o bloqueio real da API antes de reutilizar a preparação.
   for(const [numero,reg] of reaproveitar){
    const chk=await bradescoReqProducao('verificar-preparacao-sem-envio-v495',{id:reg.id});
    if(!chk?.reaproveitavel)throw new Error('Parcela '+numero+': '+(chk?.motivo||'emissão incerta; não repetir.'));
   }
  }
  const grupoId=crypto.randomUUID();
  const referencia=String(d.referencia||'SOF-'+Date.now()).trim();
  for(let i=0;i<conf.parcelas.length;i++){
   const p=conf.parcelas[i];
   etapa='Parcela '+p.numero+'/'+p.total;
   if(st)st.textContent='⏳ Emitindo '+etapa+' • '+cobMoeda(p.valor);
   const payload={...d,numero_nf:numeroNf,referencia,valor:p.valor,vencimento:p.vencimento,
    parcela_numero:p.numero,parcela_total:p.total,prazo_dias:p.prazo,
    grupo_id:grupoId,condicao_pagamento:conf.condicao,data_base:conf.data_base,valor_total_grupo:d.valor,
    instrucoes_banco:instrucoesPadraoBancoCobranca(d.banco),status:'pendente_integracao',
    origem:'integracao_bancaria_manual',criado_por:usuarioLogado?.login||null,atualizado_em:new Date().toISOString()};
   const antigo=reaproveitar.get(Number(p.numero));let registroParcela;
   if(antigo){
    // Reaproveita só a parcela 01 sem UF e sem tentativa registrada no banco.
    const corrigido={cliente_nome:d.cliente_nome,cpf_cnpj:d.cpf_cnpj,endereco:d.endereco,
      numero:d.numero,complemento:d.complemento,bairro:d.bairro,cep:d.cep,
      cidade:d.cidade,uf:d.uf,email:d.email||null,atualizado_em:new Date().toISOString()};
    const res=await banco.from('cobrancas_bancarias').update(corrigido).eq('id',antigo.id)
      .eq('status','pendente_integracao').is('nosso_numero',null).is('banco_resposta',null)
      .select('*').single();
    if(res.error||!res.data)throw new Error('A preparação foi alterada; não emitir sem nova conferência.');
    registroParcela=res.data;
   }else{
    const ins=await banco.from('cobrancas_bancarias').insert([payload]).select().single();
    if(ins.error)throw new Error('Falha ao preparar '+etapa+': '+ins.error.message);
    registroParcela=ins.data;
   }
   if(d.banco==='bradesco'){
    const ret=await emitirBradescoOperacional(registroParcela,{confirmar:false});
    const rr=ret?.registro||{};
    if(!(Number(rr.http_status)>=200&&Number(rr.http_status)<300))
      throw new Error('Bradesco não confirmou a emissão de '+etapa+'. HTTP '+(rr.http_status||'indefinido')+'. Confira antes de tentar novamente.');
    emitidos.push('Parcela '+p.numero+'/'+p.total+' • Nosso Nº '+(rr.nossoNumero_retornado||'confirmar no Histórico'));
   }else{
    const ret=await emitirParcelaBbReal(registroParcela);
    if(ret?.emissao?.avisoLocal)throw new Error(ret.emissao.avisoLocal);
    if(!ret?.emissao?.numeroTituloCliente)throw new Error('BB não retornou confirmação suficiente de '+etapa+'. Não reemita sem conferência.');
    emitidos.push('Parcela '+p.numero+'/'+p.total+' • Nosso Nº '+ret.emissao.numeroTituloCliente);
   }
   confirmadas++;
  }
  if(st)st.textContent='✅ '+confirmadas+' parcela(s) emitida(s) e confirmada(s). '+emitidos.join(' • ');
  if(typeof mostrarBalaoSistema==='function')mostrarBalaoSistema('Emissão bancária concluída',confirmadas+' parcela(s) registrada(s). Confira o Histórico.');
 }catch(e){
  const mensagem=(e.message||String(e));
  if(st)st.textContent='⚠ '+confirmadas+' parcela(s) confirmada(s). Falha/resultado pendente em '+etapa+': '+mensagem+' Não repita a emissão sem verificar o banco.';
  alert('Emissão interrompida por segurança.\n\n'+confirmadas+' parcela(s) confirmada(s).\n'+etapa+': '+mensagem+'\n\nNÃO reemita os títulos já confirmados nem as tentativas de resultado incerto.');
 }finally{
  cobrancaManualEmissaoEmAndamentoV471=false;
  if(btn){btn.disabled=false;aplicarPadraoBancoCobrancaManual();}
  if(confirmadas>0&&typeof atualizarHistoricoSomenteLeituraV469==='function')await atualizarHistoricoSomenteLeituraV469();
 }
}

// V278 — Status bancário composto: o indicador DESCONTADO nunca substitui
// a situação operacional do título (Aberto/Vencido/Pago). Assim um boleto
// pode aparecer, por exemplo, como "Aberto • Descontado".
let bradescoStatusSyncEmAndamentoV277=false;
function bradescoStatusExtraHtml(x){
  const extras=[];
  if(x?.bradesco_descontado)extras.push('<span class="cobranca-status-tag bradesco-descontado">Descontado</span>');
  if(x?.bradesco_status_detalhe && !x?.bradesco_descontado && !['PAGO','PAGO NO DIA','A VENCER / VENCIDO'].includes(String(x.bradesco_status_detalhe).toUpperCase())){
    extras.push(`<span class="cobranca-status-tag bradesco-detalhe">${escaparHtmlEmail(String(x.bradesco_status_detalhe))}</span>`);
  }
  return extras.join(' ');
}
let bbStatusSyncEmAndamentoV176=false;
let bbStatusUltimaSyncV176=0;
function bbStatusExtraHtml(x){
  const extras=[];
  if(x?.bb_descontado)extras.push('<span class="cobranca-status-tag bb-descontado">Descontado</span>');
  if([18,19].includes(Number(x?.bb_codigo_estado)))extras.push('<span class="cobranca-status-tag bb-parcial">Pago parcial</span>');
  if(x?.bb_status_detalhe && !(x?.status==='cancelado'&&Number(x?.bb_codigo_estado)===7) && !x?.bb_descontado && ![18,19].includes(Number(x?.bb_codigo_estado)) && !['Liquidado','Em aberto'].includes(String(x.bb_status_detalhe))){
    extras.push(`<span class="cobranca-status-tag bb-detalhe">${escaparHtmlEmail(x.bb_status_detalhe)}</span>`);
  }
  return extras.join(' ');
}
// V380 — consulta individual oficial BB, sem depender da janela da sincronização em lote.
async function verificarStatusBbV380(id){
 const reg=(cobrancasBancarias||[]).find(x=>String(x.id)===String(id));
 if(!reg||String(reg.banco||'').toLowerCase()!=='bb')return alert('Boleto BB não encontrado no Histórico.');
 const botoes=[...document.querySelectorAll('[data-verifica-bb="'+String(id).replace(/"/g,'')+'"]')];
 botoes.forEach(b=>b.disabled=true);
 try{
  const j=await bbReq('sincronizar-status',{method:'POST',body:{id:String(id),limite:1}});
  const r=j?.resumo||{};
  if(!r.concluidos||r.erros?.length)throw new Error(r.erros?.[0]?.erro||'O banco não confirmou a situação deste título.');
  const q=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(2000);
  if(q.error)throw q.error;
  cobrancasBancarias=q.data||[];renderHistoricoCobrancas();
  const atual=cobrancasBancarias.find(x=>String(x.id)===String(id));
  mostrarResultadoConsultaBancariaV469('bb','título confirmado pela API',[
   'NF/parcela: '+referenciaParcelaCobrancaV470(atual||reg),
   'Nosso Número: '+(atual?.nosso_numero||reg.nosso_numero||'não informado'),
   'Situação retornada: '+statusVisualCobrancaV470(atual)+(atual?.bb_descontado?' / Descontado':''),
   resumoEncargosV627({...reg,banco_resposta:{encargosBB:r.encargosAtuais}})[1],
   'Consulta individual autenticada e sincronizada no Histórico.'
  ]);
 }catch(e){
  const ultima=reg.bb_ultima_consulta?new Date(reg.bb_ultima_consulta).toLocaleString('pt-BR'):'não informada';
  mostrarResultadoConsultaBancariaV469('bb','consulta atual não confirmada',[
   'NF/parcela: '+referenciaParcelaCobrancaV470(reg),
   'Nosso Número: '+(reg.nosso_numero||'não informado'),
   'A API não confirmou a nova consulta. O status local NÃO foi alterado.',
   'Último status gravado: '+statusVisualCobrancaV470(reg)+(reg.bb_descontado?' / Descontado':''),
   'Última consulta confirmada registrada: '+ultima,
   'O PDF pode ser exibido usando o código de barras salvo, independentemente desta consulta.'
  ],[{numero_nf:referenciaParcelaCobrancaV470(reg),nosso_numero:reg.nosso_numero,erro:e?.message||e}]);
 }finally{botoes.forEach(b=>b.disabled=false);}
}

/* V469 — Resultado de consulta bancária sem dados sensíveis, visível no portal. */
function mensagemBancariaSeguraV469(v){
  return String(v??'')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi,'Bearer [oculto]')
    .replace(/(client_secret|access_token|api[_-]?key|senha|password)(\s*[:=]\s*)\S+/gi,'$1$2[oculto]')
    .slice(0,300);
}
function mostrarResultadoConsultaBancariaV469(banco,titulo,linhas=[],erros=[]){
  const anterior=document.getElementById('resultadoConsultaBancariaV469');
  if(anterior&&typeof anterior.__fechar==='function')anterior.__fechar();
  const anteriorFoco=document.activeElement;
  const fundo=document.createElement('div');
  fundo.id='resultadoConsultaBancariaV469';
  fundo.style.cssText='position:fixed;inset:0;z-index:2147483000;background:rgba(23,18,43,.60);display:flex;align-items:center;justify-content:center;padding:16px';
  const caixa=document.createElement('section');
  caixa.setAttribute('role','dialog');caixa.setAttribute('aria-modal','true');
  caixa.setAttribute('aria-labelledby','tituloConsultaBancariaV469');
  caixa.style.cssText='background:#fff;color:#252038;border-radius:16px;padding:22px;width:min(660px,96vw);max-height:87vh;overflow:auto;box-shadow:0 22px 65px #0005;font:14px Arial, sans-serif';
  const topo=document.createElement('div');topo.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px';
  const tituloEl=document.createElement('h3');tituloEl.id='tituloConsultaBancariaV469';
  tituloEl.style.cssText='margin:0;color:#5a4fa3;font-size:19px';
  tituloEl.textContent=(banco==='bb'?'Banco do Brasil':'Bradesco')+' — '+titulo;
  const fechar=document.createElement('button');fechar.type='button';fechar.textContent='Fechar';
  fechar.className='btn azul';fechar.style.cssText='white-space:nowrap';
  topo.append(tituloEl,fechar);caixa.append(topo);
  const horario=document.createElement('p');horario.style.cssText='font-size:12px;color:#666;margin:9px 0 14px';
  horario.textContent='Conferência: '+new Date().toLocaleString('pt-BR')+'. Resultados retornados pela integração bancária.';
  caixa.append(horario);
  const resumo=document.createElement('div');resumo.style.cssText='background:#f5f3fc;border:1px solid #d4ccea;border-radius:10px;padding:13px;display:grid;gap:7px';
  (Array.isArray(linhas)?linhas:[linhas]).forEach(l=>{const p=document.createElement('div');p.textContent=String(l);resumo.appendChild(p)});
  caixa.append(resumo);
  const prioridade=e=>['pago','cancelado'].includes(e.status_anterior)?2:/CBTT0929/.test(e.erro)?0:1;
  const lista=Array.isArray(erros)?[...erros].sort((a,b)=>prioridade(a)-prioridade(b)):[];
  const grupos=[
    ['Pendências para conferir',lista.filter(e=>!e.viaLista&&e.categoria!=='AGUARDA_LIQUIDACAO'&&!['pago','cancelado'].includes(e.status_anterior)),'#a02727'],
    ['Pago no dia • aguardando confirmação do Bradesco',lista.filter(e=>!e.viaLista&&e.categoria==='AGUARDA_LIQUIDACAO'&&!['pago','cancelado'].includes(e.status_anterior)),'#775418'],
    ['Status salvos mantidos • sem nova confirmação bancária',lista.filter(e=>!e.viaLista&&['pago','cancelado'].includes(e.status_anterior)),'#775418'],
    ['Pagamentos confirmados pela lista • avisos da consulta individual',lista.filter(e=>e.viaLista),'#146c51']
  ];
  for(const [rotulo,itens,cor] of grupos){
    if(!itens.length)continue;
    const historico=itens===grupos[2][1]||itens===grupos[3][1];
    const destino=historico?document.createElement('details'):caixa;
    if(historico)caixa.append(destino);
    const h=document.createElement(historico?'summary':'h4');h.style.cssText='cursor:pointer;font-weight:bold;margin:18px 0 8px';
    h.style.color=cor;h.textContent=rotulo+' ('+itens.length+')';destino.append(h);
    const area=document.createElement('div');area.style.cssText='border:1px solid #edcece;background:#fffafa;border-radius:10px;padding:10px;max-height:230px;overflow:auto';
    if(itens!==grupos[0][1]){area.style.background='#fafafa';area.style.borderColor='#ddd'}
    itens.forEach((e,i)=>{
      const p=document.createElement('p');p.style.cssText='padding:7px 0;margin:0;border-bottom:1px solid #f2dede;white-space:pre-wrap;overflow-wrap:anywhere';
      const referencia=[e.numero_nf?'NF '+referenciaParcelaCobrancaV470(e):'',e.nosso_numero?'Nosso Nº '+e.nosso_numero:''].filter(Boolean).join(' • ');
      p.textContent=(i+1)+'. '+(referencia||'Título não identificado')+' — '+mensagemBancariaSeguraV469(e.erro||e.mensagem||e);
      if(e.status_anterior)p.textContent+=' • Situação anterior: '+e.status_anterior+'.';
      if(e.viaLista)p.textContent+=' Pagamento conferido na lista de liquidações.';
      else if(/CBTT0929/.test(e.erro))p.textContent+=' Conferir a sequência do título com o Bradesco. Pagamento sem confirmação nesta consulta.';
      if(!e.viaLista&&/CBTT0552/.test(e.erro))p.textContent+=' Confira o título e o contrato no Bradesco. O histórico foi preservado.';
      area.appendChild(p);
    });

    destino.append(area);
  }
  const rodape=document.createElement('p');
  rodape.style.cssText='font-size:12px;color:#625d6c;margin:13px 0 0';
  rodape.textContent='Uma consulta não emite ou altera a cobrança no banco. A sincronização de status pode atualizar o Histórico local quando a resposta é reconhecida.';
  caixa.append(rodape);fundo.append(caixa);
  const sair=()=>{document.removeEventListener('keydown',tecla);fundo.remove();if(anteriorFoco&&typeof anteriorFoco.focus==='function')anteriorFoco.focus()};
  const tecla=e=>{if(e.key==='Escape')sair()};
  fundo.__fechar=sair;fechar.onclick=sair;
  fundo.addEventListener('click',e=>{if(e.target===fundo)sair()});
  document.addEventListener('keydown',tecla);document.body.append(fundo);fechar.focus();
}
function atualizarResumoPendenciasBancosV469(banco,texto){
  const id=banco==='bb'?'cobPendenciasResumoBbV469':'cobPendenciasResumoBradescoV469';
  let el=document.getElementById(id);
  if(!el){
    const btn=document.getElementById(banco==='bb'?'cobBtnPendenciasBb':'cobBtnPendenciasBradesco');
    if(!btn)return;
    el=document.createElement('div');el.id=id;el.setAttribute('role','status');el.setAttribute('aria-live','polite');
    el.style.cssText='flex-basis:100%;width:100%;font-size:12px;color:#554b77;padding:4px 0';
    btn.insertAdjacentElement('afterend',el);
  }
  el.textContent=String(texto||'');
}



/* V472 — todos os boletos em lotes curtos, com progresso, cancelamento e proteção entre abas. */
const syncCarteiraEstadoV472={bb:false,bradesco:false};
const syncCarteiraCancelarV472={bb:false,bradesco:false};
function travaSyncBancoV472(banco){
 const chave='sofisticatto:sincronizacao:'+banco;
 const token=(typeof crypto!=='undefined'&&crypto.randomUUID)?crypto.randomUUID():String(Date.now())+Math.random();
 try{
  const atual=JSON.parse(localStorage.getItem(chave)||'null');
  if(atual?.expira>Date.now())throw new Error('Já existe uma atualização deste banco em outra aba. Conclua ou feche a consulta anterior antes de repetir.');
  localStorage.setItem(chave,JSON.stringify({token,expira:Date.now()+120000}));
  if(JSON.parse(localStorage.getItem(chave)||'null')?.token!==token)throw new Error('Outra aba iniciou a sincronização deste banco.');
 }catch(e){if(/outra aba|outra aba|Já existe/i.test(e.message||''))throw e;}
 const renovar=()=>{try{const v=JSON.parse(localStorage.getItem(chave)||'null');if(v?.token===token)localStorage.setItem(chave,JSON.stringify({token,expira:Date.now()+120000}));else throw new Error('A sincronização foi assumida por outra aba; esta tentativa será interrompida.')}catch(e){if(/outra aba/i.test(e.message||''))throw e;}};
 const liberar=()=>{try{if(JSON.parse(localStorage.getItem(chave)||'null')?.token===token)localStorage.removeItem(chave)}catch(_){}};
 return {renovar,liberar};
}
async function solicitarLiquidacoesV628(id){
 const {resumo:r}=await bradescoReqProducao('sincronizar-status',{modo:'liquidacoes',...(id?{id}:{})});
 if(!Array.isArray(r?.conciliados)||!Array.isArray(r?.divergencias))throw Error('O serviço não confirmou a consulta de liquidações.');
 return r;
}
function linhasLiquidacoesV628(r){
 const data=s=>String(s).split('-').reverse().join('/');
 return ['Liquidações Bradesco de '+data(r.de)+' a '+data(r.ate)+' • até ontem',
  r.recebidos+' registros retornados • '+r.conferidos+' pagamentos já registrados • '+r.conciliados.length+' novos • '+r.divergencias.length+' para revisar',
  ...(r.detalhes||[]).map(x=>'NF '+referenciaParcelaCobrancaV470(x)+' • Seu Nº '+x.documento+
   ' • Original '+cobMoeda(x.original)+' • Abatimento '+cobMoeda(x.abatimento)+' • Pago '+cobMoeda(x.valor)+' em '+data(x.data)),
  ...r.conciliados.map(x=>'NF '+referenciaParcelaCobrancaV470(x)+' • Pago em '+data(x.data)+' • '+cobMoeda(x.valor))];
}
async function conciliarPagosV628(id){
 if(syncCarteiraEstadoV472.bradesco)return;
 syncCarteiraEstadoV472.bradesco=true;
 const btn=document.getElementById('conciliarBradesco628');
 let trava;
 try{
  trava=travaSyncBancoV472('bradesco');
  if(btn){btn.disabled=true;btn.textContent='Conferindo pagamentos…'}
  const r=await solicitarLiquidacoesV628(id);
  const linhas=linhasLiquidacoesV628(r);
  if(r.conciliados.length){
   try{
    const q=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(2000);
    if(q.error)throw q.error;
    cobrancasBancarias=q.data||[];renderHistoricoCobrancas();
   }catch{linhas.push('Pagamento gravado. Recarregue o Histórico para atualizar a tela.')}
  }
  mostrarResultadoConsultaBancariaV469('bradesco',r.divergencias.length?'conciliação com ressalvas':'conciliação de pagamentos',linhas,r.divergencias);
 }catch(e){
  mostrarResultadoConsultaBancariaV469('bradesco','conciliação não confirmada',['Recarregue o Histórico antes de repetir. Nenhuma cobrança foi enviada ao banco.'],[{erro:e.message}]);
 }finally{
  trava?.liberar();syncCarteiraEstadoV472.bradesco=false;
  if(btn){btn.disabled=false;btn.textContent='Conciliar pagos Bradesco'}
 }
}

async function executarSincronizacaoCompletaV472(banco,forcar=false,arquivo=false){
 const tipo=arquivo?'reconsulta de arquivados':forcar?'consulta completa':'consulta inteligente';
 const extra=document.getElementById('cobCompleta'+banco);
 if(syncCarteiraEstadoV472[banco])return;
 syncCarteiraEstadoV472[banco]=true;
 syncCarteiraCancelarV472[banco]=false;
 const bb=banco==='bb',nome=bb?'Banco do Brasil':'Bradesco';
 const btn=document.getElementById(bb?'cobBtnSyncBb':'cobBtnSyncBradesco');
 const info=document.getElementById(bb?'cobSyncBbInfo':'cobSyncBradescoInfo');
 const textoBotao=btn?.textContent||'Atualizar todos';
 const inicio=Date.now();
 let trava=null,interrompido=false,erroFinal=null,plano=null;
 const acumulado={novos_pagos:0,consultados:0,concluidos:0,atualizados:0,sem_alteracao:0,pagos:0,descontados:0,parciais:0,recuperados_transporte:0,erros:[],lotesFalhos:0};
 let cancelBtn=null,percorridos=0;
 const consultar=body=>bb?bbReq('sincronizar-status',{method:'POST',body}):bradescoReqProducao('sincronizar-status',body);
 const progresso=(total=0)=>{
  if(info)info.textContent='Atualizando '+nome+': '+percorridos+'/'+total+' títulos percorridos • '+acumulado.concluidos+' confirmados • '+acumulado.atualizados+' alterados • '+acumulado.sem_alteracao+' sem mudança • '+acumulado.erros.length+' erros'+(interrompido?' • INTERROMPIDO':'');
 };
 try{
  trava=travaSyncBancoV472(banco);
  if(extra)extra.disabled=true;
  if(!bb&&document.getElementById('conciliarBradesco628'))document.getElementById('conciliarBradesco628').disabled=true;
  if(btn){btn.disabled=true;btn.textContent='🔄 Consultando...';}
  if(info){
   cancelBtn=document.createElement('button');
   cancelBtn.type='button';cancelBtn.className='btn vermelho';
   cancelBtn.style.cssText='margin-left:10px;font-size:12px;padding:5px 9px';
   cancelBtn.textContent='Parar após este lote';
   cancelBtn.onclick=()=>{syncCarteiraCancelarV472[banco]=true;cancelBtn.disabled=true;cancelBtn.textContent='Interrompendo...'};
   info.insertAdjacentElement('afterend',cancelBtn);
  }
  const r=await consultar({modo:'planejar',forcar,...(arquivo?{arquivados:true}:{})});
  plano=r?.resumo;
  if(!Array.isArray(plano?.ids))throw new Error('O servidor não retornou um plano completo de títulos. Nenhuma sincronização em lote foi iniciada.');
  const ids=plano.ids, total=ids.length;
  progresso(total);
  const tamanho=20;
  for(let i=0;i<total;i+=tamanho){
   if(syncCarteiraCancelarV472[banco]){interrompido=true;break;}
   trava?.renovar();
   const lote=ids.slice(i,i+tamanho);
   let j;
   try{j=await consultar({modo:'lote',ids:lote})}
   catch(e){
    erroFinal=e;
    interrompido=true;
    acumulado.lotesFalhos++;
    acumulado.erros.push({erro:'O lote '+(Math.floor(i/tamanho)+1)+' não pôde ser concluído: '+String(e?.message||e).slice(0,220)});
    break; // Não forçar novas tentativas nem bombardear o banco quando um lote falha.
   }
   const t=j?.resumo||{};
   if(Number(t.consultados||0)>lote.length)throw new Error('Contagem de retorno bancário inconsistente. Sincronização interrompida.');
   for(const key of ['novos_pagos','consultados','concluidos','atualizados','sem_alteracao','pagos','descontados','parciais','recuperados_transporte'])
    acumulado[key]+=Number(t[key]||0);
   if(Array.isArray(t.erros))acumulado.erros.push(...t.erros);
   percorridos+=lote.length;
   progresso(total);
   if(acumulado.erros.length>=10 && acumulado.concluidos===0){interrompido=true;erroFinal=new Error('O banco rejeitou as primeiras consultas. Processo interrompido para evitar repetição de erros.');break;}
  }
  if(!interrompido && percorridos!==total){interrompido=true;erroFinal=new Error('Nem todos os títulos do plano foram percorridos.');}
  const linhasLista=[],revisaoLista=[],avisosLista=[];
  if(!arquivo&&!bb&&!interrompido&&!syncCarteiraCancelarV472[banco]&&(acumulado.descontados||acumulado.erros.some(e=>['aberto','vencido'].includes(e.status_anterior)||e.status_anterior==='pago'&&/CBTT0929|CBTT0552/.test(e.erro)))){
   if(info)info.textContent='Conferindo pagamentos na lista de liquidações do Bradesco…';
   trava?.renovar();
   try{
    const r=await solicitarLiquidacoesV628();
    const idsPagos=new Set(r.conciliados.map(x=>x.id));
    const comprovados=new Set(r.idsConfirmados||[]);
    for(const e of acumulado.erros){
     if(e.id&&comprovados.has(e.id)&&e.status_anterior==='pago'&&/CBTT0929|CBTT0552/.test(e.erro)){
      idsPagos.add(e.id);
      avisosLista.push({...e,viaLista:true});
     }
     if(idsPagos.has(e.id)&&e.status_anterior!=='pago')linhasLista.push('Recuperado pela lista • '+mensagemBancariaSeguraV469(e.erro));
    }
    const anteriores=acumulado.erros.length;
    acumulado.erros=acumulado.erros.filter(e=>!idsPagos.has(e.id));
    const recuperados=anteriores-acumulado.erros.length;
    acumulado.concluidos+=recuperados;
    acumulado.sem_alteracao+=avisosLista.length;
    acumulado.pagos+=avisosLista.length;
    acumulado.atualizados+=r.conciliados.length;
    acumulado.novos_pagos+=r.conciliados.length;
    acumulado.pagos+=r.conciliados.length;
    linhasLista.push(...linhasLiquidacoesV628(r));
    revisaoLista.push(...r.divergencias);
   }catch(e){
    linhasLista.push('A consulta complementar de liquidações não foi confirmada.');
    revisaoLista.push({erro:mensagemBancariaSeguraV469(e.message)});
   }
  }
  const aguardando=acumulado.erros.filter(e=>e.categoria==='AGUARDA_LIQUIDACAO').length;
  const historicas=acumulado.erros.filter(e=>['pago','cancelado'].includes(e.status_anterior)).length;
  const pagosSalvos=acumulado.erros.filter(e=>e.status_anterior==='pago').length;
  const canceladosSalvos=historicas-pagosSalvos;
  const sem=plano.sem_id_por_status;
  const semTexto=sem?'Sem identificação bancária • '+sem.verificar+' a verificar • '+sem.cancelados+' cancelados • '+sem.pagos+' pagos':plano.sem_identificador+' sem identificação bancária';
  const hora=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  if(info){
   info.textContent=(interrompido?'Consulta interrompida':'Última '+tipo)+' '+nome+' '+hora+
    ': '+acumulado.concluidos+'/'+total+' confirmados • '+acumulado.atualizados+' alterados • '+acumulado.sem_alteracao+' sem mudanças • '+(acumulado.erros.length-historicas-aguardando)+' a verificar • '+aguardando+' aguardando confirmação • '+historicas+' com status salvo mantido'+
    (avisosLista.length?' • '+avisosLista.length+' confirmados pela lista':'')+
    (plano.sem_identificador?' • '+semTexto:'')+(revisaoLista.length?' • '+revisaoLista.length+' ressalva(s) da lista':'');
  }
  if(bb)bbStatusUltimaSyncV176=Date.now();
  if(acumulado.atualizados>0){
   const novo=await bancoGlobalSyncV472().from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(2000);
   if(novo.error)throw novo.error;
   cobrancasBancarias=novo.data||[];renderHistoricoCobrancas();
  }
  mostrarResultadoConsultaBancariaV469(banco,interrompido?'consulta parcial/interrompida':tipo+(acumulado.erros.length||revisaoLista.length?' com ressalvas':''),[
   ...linhasLista,
   'Títulos identificados: '+(plano.total_registros-plano.sem_identificador),
   'Arquivados na carteira: '+(plano.arquivados||0),
   ...(!forcar?['Preservados sem nova consulta: '+(plano.preservados?.pagos||0)+' pagos há mais de 30 dias e '+(plano.preservados?.cancelados||0)+' cancelados']:[]),
   ...(plano.preservados?.conciliados?['Já conciliados pela lista: '+plano.preservados.conciliados]:[]),
   'Novas confirmações de pagamento: '+acumulado.novos_pagos,
   'Títulos percorridos: '+percorridos+' / '+total,
   'Consultas confirmadas pelo banco: '+acumulado.concluidos,
   'Registros com alterações gravadas: '+acumulado.atualizados,
   'Confirmados sem alteração: '+acumulado.sem_alteracao,
   'Falhas em títulos ativos ou a verificar: '+(acumulado.erros.length-historicas-aguardando),
   ...(aguardando?['Aguardando data e valor do Bradesco • sem baixa: '+aguardando]:[]),
   ...(plano.preservados?.hoje?['Pagamentos já conferidos hoje: '+plano.preservados.hoje]:[]),
   ...(historicas?['Sem nova confirmação • '+pagosSalvos+' pagos e '+canceladosSalvos+' cancelados mantidos no Histórico']:[]),
   ...(acumulado.recuperados_transporte?['Falhas temporárias de conexão recuperadas: '+acumulado.recuperados_transporte]:[]),
   'Pagos entre os títulos verificados: '+(acumulado.pagos+pagosSalvos)+' • Confirmação atual: '+acumulado.pagos+' • Histórico: '+pagosSalvos,
   'Descontados identificados nesta consulta: '+acumulado.descontados,
   ...(historicas?['A análise inclui os pagos preservados dentro dos filtros e exclui os cancelados.']:[]),
   ...(plano.sem_identificador?[semTexto]:[]),
   ...(interrompido?['Atenção: a carteira NÃO foi integralmente verificada nesta execução.']:[]),
   'Tempo decorrido: '+((Date.now()-inicio)/1000).toFixed(1)+' segundos'
  ],[...acumulado.erros,...revisaoLista,...avisosLista]);
 }catch(e){
  erroFinal=e;interrompido=true;
  if(info)info.textContent='Falha na sincronização completa '+nome+': '+mensagemBancariaSeguraV469(e?.message||e);
  mostrarResultadoConsultaBancariaV469(banco,'sincronização interrompida',[
   'Títulos percorridos: '+percorridos+' / '+(plano?.quantidade||'não determinado'),
   'Confirmados: '+acumulado.concluidos+' • Alterados: '+acumulado.atualizados,
   'A consulta poderá ser iniciada novamente; boletos não foram emitidos, baixados ou alterados no banco.'
  ],[...acumulado.erros,{erro:e?.message||e}]);
 }finally{
  syncCarteiraEstadoV472[banco]=false;syncCarteiraCancelarV472[banco]=false;
  trava?.liberar();cancelBtn?.remove();
  if(extra)extra.disabled=false;
  if(!bb&&document.getElementById('conciliarBradesco628'))document.getElementById('conciliarBradesco628').disabled=false;
  if(btn){btn.disabled=false;btn.textContent=textoBotao;}
 }
}
// Evita que a variável de banco do parâmetro se confunda com o cliente Supabase global.
function bancoGlobalSyncV472(){return banco}


async function sincronizarStatusBbV176(silencioso=false,forcar=false){
 if(bbStatusSyncEmAndamentoV176)return;
 bbStatusSyncEmAndamentoV176=true;
 try{
  if(!silencioso)return await executarSincronizacaoCompletaV472('bb',forcar);
  // Consulta de manutenção leve (a abertura da página não dispara a varredura completa).
  try{
   const j=await bbReq('sincronizar-status',{method:'POST',body:{limite:12,rotativo:true,offset:bbAutoOffsetV472}});
   const r=j?.resumo||{};
   bbAutoOffsetV472+=12;
   if(!Number(r.percorridos_rotativo??r.consultados))bbAutoOffsetV472=0;
   bbStatusUltimaSyncV176=Date.now();
   if(Number(r.atualizados||0)>0){
    const q=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(1000);
    if(!q.error){cobrancasBancarias=q.data||[];renderHistoricoCobrancas();}
   }
  }catch(e){console.warn('Consulta automática BB parcial não concluída:',mensagemBancariaSeguraV469(e?.message||e));}
 }finally{bbStatusSyncEmAndamentoV176=false;}
}
let bbAutoOffsetV472=0;

// V270 — BRADESCO: reconciliação manual do Histórico.
// Remove somente cópias locais com status "pendente_integracao" quando já existe
// uma emissão Bradesco confirmada para a mesma parcela. Nunca remove um boleto
// emitido, pago, vencido ou cancelado.
function seuNumeroBradescoHistoricoV271(x){
  if(!x)return '';
  const direto=String(x.seu_numero||x.seuNumero||'').trim();
  if(direto)return direto.toUpperCase();
  const nf=String(x.numero_nf||'').trim();
  const parcela=Number(x.parcela_numero||1);
  const total=Number(x.parcela_total||1);
  return nf ? String(seuNumeroBradescoOperacional(nf,parcela,total)||'').trim().toUpperCase() : '';
}
function chaveParcelaBradescoV270(x){
  const banco=String(x?.banco||'').toLowerCase();
  if(banco!=='bradesco')return '';
  // V271: o identificador principal da duplicidade é o mesmo Seu Nº
  // que aparece no boleto. Isso permite conciliar uma preparação antiga
  // mesmo quando ela pertence a outro relatório/reprocessamento local.
  const seu=seuNumeroBradescoHistoricoV271(x);
  if(seu)return `seu:${seu}`;
  const parcela=Number(x?.parcela_numero||1);
  if(x?.relatorio_id)return `rel:${x.relatorio_id}|p:${parcela}`;
  return `nf:${String(x?.numero_nf||'').trim()}|v:${String(x?.vencimento||'').slice(0,10)}|p:${parcela}|val:${Number(x?.valor||0).toFixed(2)}`;
}
async function verificarConciliarTituloBradescoV271(id){
  const reg=(cobrancasBancarias||[]).find(x=>String(x.id)===String(id));
  if(!reg)return alert('Cobrança Bradesco pendente não encontrada.');
  if(String(reg.banco||'').toLowerCase()!=='bradesco'||String(reg.status||'')!=='pendente_integracao')return alert('Este registro não está como Pendente integração no Bradesco.');
  const seu=seuNumeroBradescoHistoricoV271(reg);
  if(!seu)return alert('Não foi possível identificar o Seu Nº desta parcela.');
  const candidatos=(cobrancasBancarias||[]).filter(x=>
    String(x.id)!==String(reg.id) &&
    String(x.banco||'').toLowerCase()==='bradesco' &&
    ['aberto','pago','vencido'].includes(String(x.status||'')) &&
    seuNumeroBradescoHistoricoV271(x)===seu
  );
  if(!candidatos.length){
    return alert(`⚠️ O Seu Nº ${seu} não foi encontrado como boleto Bradesco já emitido no Histórico.\n\nPor segurança, esta pendência NÃO será excluída e nenhum novo boleto será emitido.`);
  }
  const emitido=candidatos[0];
  const confirma=confirm(`Boleto já emitido encontrado.\n\nSeu Nº: ${seu}\nCliente: ${emitido.cliente_nome||reg.cliente_nome||'—'}\nNF/Pedido: ${emitido.numero_nf||reg.numero_nf||'—'}\nParcela: ${emitido.parcela_numero||1}/${emitido.parcela_total||reg.parcela_total||1}\nSituação: ${cobStatus(emitido.status)}\nNosso Número: ${emitido.nosso_numero||'—'}\n\nO registro Pendente integração será tratado como duplicado e removido.\nO boleto já emitido será PRESERVADO.\n\nConfirma a conciliação?`);
  if(!confirma)return;
  const r=await banco.from('cobrancas_bancarias').delete().eq('id',reg.id).eq('status','pendente_integracao').select('id');
  if(r.error)throw r.error;
  if(!Array.isArray(r.data)||!r.data.length)return alert('O registro pendente não foi removido. Nenhum boleto emitido foi alterado.');
  await carregarCobrancasBancarias();
  alert(`✅ Duplicidade conciliada.\n\nSeu Nº ${seu} já estava emitido.\nApenas a cópia Pendente integração foi removida.\nO boleto emitido foi preservado.`);
}
async function limparPendenciasBradescoJaEmitidasV270(rows){
  const lista=Array.isArray(rows)?rows:[];
  const confirmadas=new Set();
  for(const x of lista){
    if(String(x?.banco||'').toLowerCase()!=='bradesco')continue;
    if(!['aberto','pago','vencido'].includes(String(x?.status||'')))continue;
    const chave=chaveParcelaBradescoV270(x);
    if(chave)confirmadas.add(chave);
  }
  const apagar=lista.filter(x=>{
    if(String(x?.banco||'').toLowerCase()!=='bradesco')return false;
    if(String(x?.status||'')!=='pendente_integracao')return false;
    const chave=chaveParcelaBradescoV270(x);
    return !!chave && confirmadas.has(chave);
  });
  if(!apagar.length)return {removidas:0,pendentes:0};
  let total=0;
  for(const x of apagar){
    const r=await banco.from('cobrancas_bancarias')
      .delete()
      .eq('id',x.id)
      .eq('status','pendente_integracao')
      .select('id');
    if(r.error){
      console.warn('V271: não foi possível remover preparação Bradesco antiga',x.id,r.error);
      continue;
    }
    if(Array.isArray(r.data) && r.data.length) total++;
    else console.warn('V271: exclusão não afetou nenhum registro',x.id);
  }
  return {removidas:total,pendentes:apagar.length};
}


async function sincronizarStatusBradescoV277(silencioso=false,forcar=false){
 if(bradescoStatusSyncEmAndamentoV277)return;
 bradescoStatusSyncEmAndamentoV277=true;
 try{
  if(!silencioso)return await executarSincronizacaoCompletaV472('bradesco',forcar);
  // Chamadas silenciosas legadas não iniciam varredura completa sem interação.
 }finally{bradescoStatusSyncEmAndamentoV277=false;}
}

async function verificarStatusBradescoV277(id){
  const reg=(cobrancasBancarias||[]).find(x=>String(x.id)===String(id));
  if(!reg)return alert('Boleto Bradesco não encontrado no Histórico.');
  if(String(reg.banco||'').toLowerCase()!=='bradesco')return alert('Este registro não é do Bradesco.');
  const btns=document.querySelectorAll('[data-verifica-bradesco="'+String(id).replace(/"/g,'')+'"]');
  btns.forEach(b=>b.disabled=true);
  try{
    let c={},falha=null,nota='';
    try{c=(await bradescoReqProducao('consultar-status-titulo',{id:String(id)}))?.consulta||{}}
    catch(e){falha=e}
    if((['aberto','vencido'].includes(reg.status)&&(falha||c.descontado&&['aberto','vencido'].includes(c.status_local)))||
       (reg.status==='pago'&&falha&&/CBTT0929|CBTT0552/.test(falha.message))){
     try{
      const r=await solicitarLiquidacoesV628(String(id)),ok=r.conciliados.find(x=>x.id===id);
      if(reg.status==='pago'&&r.idsConfirmados?.includes(String(id))){
       mostrarResultadoConsultaBancariaV469('bradesco','pagamento confirmado pela lista',linhasLiquidacoesV628(r),[{...reg,status_anterior:'pago',viaLista:true,erro:falha.message}]);
       return;
      }
      if(ok){
       nota='Pagamento confirmado pela lista de liquidações do Bradesco.';
       c={status:'Pago',descontado:reg.bradesco_descontado,data_pagamento:ok.data,valor_pago:ok.valor,viaLista:true};
       falha=null;
      }else nota=r.divergencias[0]?.erro||'Sem correspondência de pagamento nos 60 dias até ontem.';
     }catch(e){nota='Lista de liquidações não confirmada. '+mensagemBancariaSeguraV469(e.message)}
    }
    if(falha?.bradescoResponse?.categoria==='AGUARDA_LIQUIDACAO'){
     mostrarResultadoConsultaBancariaV469('bradesco','aguardando confirmação',[
      'NF/parcela: '+referenciaParcelaCobrancaV470(reg),falha.message,nota
     ].filter(Boolean));
     return;
    }
    if(falha)throw Error((falha.message||'Consulta não confirmada.')+' '+nota);
    const novo=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(2000);
    if(!novo.error)cobrancasBancarias=novo.data||[];
    renderHistoricoCobrancas();
    const atual=cobrancasBancarias.find(x=>String(x.id)===String(id))||reg;
    mostrarResultadoConsultaBancariaV469('bradesco','consulta individual confirmada',[
      'NF/parcela: '+referenciaParcelaCobrancaV470(atual),
      'Nosso Número: '+(atual.nosso_numero||'não informado'),
      'Status atual: '+(c.status||'não informado'),
      novo.error?'Recarregue o histórico para conferir.':'Status registrado no Histórico: '+cobStatus(atual.status)+(atual.bradesco_descontado?' / Descontado':''),
      ...(nota?[nota]:[]),
      ...(c.viaLista?[]:['Código bancário: '+(c.codStatus??'não informado'),resumoEncargosV627({...atual,banco_resposta:c.resposta})[1]]),
      ...(c.data_pagamento?['Data do pagamento: '+new Date(c.data_pagamento+'T12:00:00').toLocaleDateString('pt-BR')]:[]),
      ...(Number(c.valor_pago)>0?['Valor pago: '+cobMoeda(c.valor_pago)]:[]),
      ...(typeof encargosPagosV632==='function'&&encargosPagosV632(atual)?[encargosPagosV632(atual)]:[]),
      ...(c.consulta_recuperada?['A primeira conexão foi interrompida; consulta recuperada na segunda tentativa.']:[])
    ]);
  }catch(e){
    mostrarResultadoConsultaBancariaV469('bradesco','consulta individual não confirmada',[
      'NF/parcela: '+referenciaParcelaCobrancaV470(reg),
      'Nosso Número: '+(reg.nosso_numero||'não informado'),
      'O último status salvo foi preservado. Esta tentativa não comprova mudança de situação.'
    ],[{numero_nf:reg.numero_nf,parcela_numero:reg.parcela_numero,parcela_total:reg.parcela_total,status_anterior:reg.status,nosso_numero:reg.nosso_numero,erro:e?.message||e}]);
  }finally{btns.forEach(b=>b.disabled=false);}
}

/* V469 — clique azul Atualizar apenas recarrega dados locais, sem exclusões nem chamadas bancárias. */
async function atualizarHistoricoSomenteLeituraV469(){
  const btn=document.getElementById('cobBtnAtualizarHistorico');
  const fim=iniciarBotaoCarregandoV314(btn,'Atualizando Histórico');
  try{
    const r=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(1000);
    if(r.error)throw r.error;
    cobrancasBancarias=r.data||[];
    renderHistoricoCobrancas();
  }catch(e){
    alert('Não foi possível recarregar o Histórico: '+mensagemBancariaSeguraV469(e.message||e));
  }finally{if(fim)fim();}
}

async function carregarCobrancasBancarias(){
  const btn=document.getElementById('cobBtnAtualizarHistorico');const fimLoadingV314=iniciarBotaoCarregandoV314(btn,'Atualizando');
  try{
  const r=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(1000);
  cobrancasBancarias=r.error?[]:(r.data||[]);
  // V269: remove do histórico as cópias pendentes que ficaram para trás
  // quando a parcela já foi efetivamente aceita pelo Bradesco.
  if(!r.error){
    const reconciliacao=await limparPendenciasBradescoJaEmitidasV270(cobrancasBancarias);
    if(reconciliacao.removidas){
      const novo=await banco.from('cobrancas_bancarias').select('*').order('created_at',{ascending:false}).limit(1000);
      if(!novo.error)cobrancasBancarias=novo.data||[];
    }
  }
  renderHistoricoCobrancas();
  const temBbAberto=cobrancasBancarias.some(x=>(String(x.banco||'').toLowerCase()==='bb'||/banco do brasil/i.test(String(x.banco_nome||'')))&&x.nosso_numero&&x.status!=='cancelado');
  if(temBbAberto && Date.now()-bbStatusUltimaSyncV176>10*60*1000)setTimeout(()=>sincronizarStatusBbV176(true),350);
  }finally{if(fimLoadingV314)fimLoadingV314();}
}
function cobStatus(s){return {pendente_integracao:'Pendente integração',aberto:'Aberto',pago:'Pago',vencido:'Vencido',cancelado:'Cancelado'}[s]||s||'—';}
function dataEmissaoCobrancaV177(x){return String(x?.emitido_em||x?.created_at||'').slice(0,10);}
function limparFiltroDataEmissaoCobrancas(){const a=document.getElementById('cobDataEmissaoIni'),b=document.getElementById('cobDataEmissaoFim');if(a)a.value='';if(b)b.value='';renderHistoricoCobrancas();}
function limparFiltroHorarioCobrancas(){['cobHoraIni','cobHoraFim'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});renderHistoricoCobrancas();}
function horaEmissaoLocalCobrancaV351(x){
  const raw=x?.emitido_em||x?.created_at;
  if(!raw)return '';
  const dt=new Date(raw);
  if(Number.isNaN(dt.getTime()))return '';
  return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(dt);
}
function mostrarAbaTesteBancario(banco='bb'){
  const ehBB=banco==='bb';
  const pBB=document.getElementById('cobTestePainelBB');
  const pBr=document.getElementById('cobTestePainelBradesco');
  const tBB=document.getElementById('cobTesteTabBB');
  const tBr=document.getElementById('cobTesteTabBradesco');
  if(pBB)pBB.style.display=ehBB?'block':'none';
  if(pBr)pBr.style.display=ehBB?'none':'block';
  if(tBB)tBB.classList.toggle('ativa',ehBB);
  if(tBr)tBr.classList.toggle('ativa',!ehBB);
  if(ehBB){if(typeof carregarStatusBancoBB==='function')carregarStatusBancoBB(false);}
  else{if(typeof carregarStatusBradesco==='function')carregarStatusBradesco(false);}
}
function mostrarAbaIntegracaoBancaria(aba='historico'){
  if(aba==='analise'&&!Analise633.permitido(usuarioLogado?.tipo))aba='historico';
  if(usuarioEhBancoV562()&&!["historico","emissao","analise"].includes(aba))aba="historico";
  if(aba==='regularizacao'&&!['admin','financeiro'].includes(usuarioLogado?.tipo))aba='historico';
  if(aba!=='analise' && usuarioEhCobrancaV293() && !['historico','emissao','remessas'].includes(aba)) aba='historico';
  if(aba==='analise')Analise633.abrir();
  const mapa={analise:'cobAbaAnalise',historico:'cobAbaHistorico',emissao:'cobAbaEmissao',massa:'cobAbaMassa',remessas:'cobAbaRemessas',regularizacao:'cobAbaRegularizacao',credenciais:'cobAbaCredenciais'};
  Object.entries(mapa).forEach(([k,id])=>{const el=document.getElementById(id),bt=document.getElementById('cobTab'+k.charAt(0).toUpperCase()+k.slice(1));if(el)el.style.display=k===aba?(k==='emissao'?'grid':'block'):'none';if(bt)bt.classList.toggle('ativa',k===aba);});
  if(aba==='historico'&&typeof carregarCobrancasBancarias==='function')carregarCobrancasBancarias();
  if(aba==='remessas'&&typeof remessaRenderV357==='function')remessaRenderV357();
  if(aba==='massa'&&typeof carregarFilaCobrancaMassa==='function')carregarFilaCobrancaMassa();
  if(aba==='credenciais'){if(typeof carregarStatusBancoBB==='function')carregarStatusBancoBB(false);if(typeof carregarStatusBradesco==='function')carregarStatusBradesco(false);}
}
// V419 — filtro único para títulos do portal e títulos consultados diretamente nos bancos.
function filtroTextoBancarioV419(){return String(document.getElementById('cobBuscaHistorico')?.value||'').trim();}
function correspondeBuscaBancariaV419(x){
  const consulta=filtroTextoBancarioV419();if(!consulta)return true;
  const normal=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const texto=normal([x?.cliente_nome,x?.cliente,x?.nome_pagador,x?.nomePagador,x?.cpf_cnpj,x?.cpfCnpj,x?.numero_nf,referenciaParcelaCobrancaV470(x),x?.numero_pedido,x?.pedido,x?.referencia,x?.seu_numero,x?.nosso_numero].filter(Boolean).join(' '));
  return normal(consulta).split(/\s+/).every(t=>texto.includes(t));
}
function filtrarRelatorioBancarioV419(lista){
  const fb=document.getElementById('cobFiltroBanco')?.value||'';
  const sts=statusSelecionadosV294();
  const di=document.getElementById('cobDataEmissaoIni')?.value||'',df=document.getElementById('cobDataEmissaoFim')?.value||'';
  const hi=document.getElementById('cobHoraIni')?.value||'',hf=document.getElementById('cobHoraFim')?.value||'';
  return (Array.isArray(lista)?lista:[]).filter(x=>{
    if(!correspondeBuscaBancariaV419(x))return false;
    if(fb&&String(x.banco_codigo||codigoBancoCobranca(x.banco_nome||x.banco||''))!==fb)return false;
    if(sts.length&&!sts.some(t=>t===x.status||(t==='descontado'&&x.descontado)||(t==='parcial'&&x.status==='parcial')))return false;
    // Títulos somente do banco nem sempre trazem data/hora de emissão; não inventar datas.
    if(di||df||hi||hf){
      const emissao=String(x.emitido_em||x.created_at||'');
      if(!emissao)return false;
      const dia=emissao.slice(0,10),hora=horaEmissaoLocalCobrancaV351(x);
      if((di&&dia<di)||(df&&dia>df)||(hi&&(!hora||hora<hi))||(hf&&(!hora||hora>hf)))return false;
    }
    return true;
  });
}
function cobrancasFiltradasHistoricoV178(){
  const fs=statusSelecionadosV294(), fb=document.getElementById('cobFiltroBanco')?.value||'';
  const di=document.getElementById('cobDataEmissaoIni')?.value||'', df=document.getElementById('cobDataEmissaoFim')?.value||'';
  const vi=document.getElementById('cobDataVencIni')?.value||'', vf=document.getElementById('cobDataVencFim')?.value||'';
  const hi=document.getElementById('cobHoraIni')?.value||'', hf=document.getElementById('cobHoraFim')?.value||'';
  return (cobrancasBancarias||[]).filter(x=>{
    if(usuarioEhCobrancaV293() && !cobrancaJaEmitidaV293(x)) return false;
    const de=dataEmissaoCobrancaV177(x), ve=String(x?.vencimento||'').slice(0,10);
    const hora=horaEmissaoLocalCobrancaV351(x);
    if((hi||hf)&&(!hora||(hi&&hora<hi)||(hf&&hora>hf)))return false;
    return correspondeBuscaBancariaV419(x)&&(!fb||codigoBancoCobranca(x?.banco_nome||x?.banco||'')===fb)&&(fs.length===0||tituloCasaStatusV294(x,fs))&&(!di||de>=di)&&(!df||de<=df)&&(!vi||ve>=vi)&&(!vf||ve<=vf);
  });
}
async function imprimirBoletosFiltradosV178(){
  const di=document.getElementById('cobDataEmissaoIni')?.value||'', df=document.getElementById('cobDataEmissaoFim')?.value||'';
  const filtrados=cobrancasFiltradasHistoricoV178();
  const mapa=new Map();
  for(const x of filtrados){
    const bancoCod=codigoBancoCobranca(x?.banco_nome||x?.banco||'');
    const statusOk=['aberto','pago','vencido'].includes(String(x?.status||''));
    const bbOk=bancoCod==='bb'&&statusOk&&!!x?.nosso_numero;
    const brOk=bancoCod==='bradesco'&&statusOk&&!!String(x?.linha_digitavel||'').trim();
    if(!bbOk&&!brOk)continue;
    const chave=String(x.id||`${bancoCod}|${x.nosso_numero||x.linha_digitavel||''}|${x.numero_nf||''}|${x.parcela_numero||1}`);
    if(!mapa.has(chave))mapa.set(chave,x);
  }
  // V285: a unidade da ordenação é o BOLETO, não o cliente/pedido.
  // Vencimento é a chave principal; cliente e parcela servem apenas como desempate estável.
  const lista=[...mapa.values()].sort((a,b)=>{
    const va=String(a.vencimento||'9999-12-31'), vb=String(b.vencimento||'9999-12-31');
    const ca=String(a.cliente_nome||''), cb=String(b.cliente_nome||'');
    return va.localeCompare(vb)||ca.localeCompare(cb,'pt-BR',{sensitivity:'base'})||Number(a.parcela_numero||1)-Number(b.parcela_numero||1);
  });
  if(!lista.length)return alert('Nenhum boleto efetivamente emitido foi encontrado nos filtros atuais.\n\nEntram na impressão boletos Banco do Brasil com Nosso Número e boletos Bradesco com linha digitável armazenada. Registros pendentes ou cancelados não entram.');
  const qtdBb=lista.filter(x=>codigoBancoCobranca(x?.banco_nome||x?.banco||'')==='bb').length;
  const qtdBr=lista.filter(x=>codigoBancoCobranca(x?.banco_nome||x?.banco||'')==='bradesco').length;
  const fmt=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR'):'';
  const periodo=di||df?` entre ${fmt(di)||'o início'} e ${fmt(df)||'hoje'}`:' conforme os filtros atuais';
  if(!confirm(`Foram encontrados ${lista.length} boleto(s) emitido(s)${periodo}.\n\nBanco do Brasil: ${qtdBb}\nBradesco: ${qtdBr}\n\nSerá aberto UM ÚNICO PDF, ordenado boleto por boleto pela data de vencimento.\n\nDeseja continuar?`))return;
  try{
    const blobs=[];
    const falhas=[];
    for(let i=0;i<lista.length;i++){
      const r=lista[i], bancoCod=codigoBancoCobranca(r?.banco_nome||r?.banco||'');
      try{
        let blob=null;
        if(bancoCod==='bb') blob=await gerarPdfImpressaoNormalBb([r]);
        else if(bancoCod==='bradesco') blob=await gerarBlobVisualizacaoBradescoV281(r);
        if(!blob)throw new Error('PDF não pôde ser montado.');
        blobs.push(blob);
      }catch(e){
        falhas.push(`${fmt(String(r.vencimento||'').slice(0,10))||'sem vencimento'} • ${r.cliente_nome||'Cliente'} • ${bancoCod==='bb'?'BB':'Bradesco'}: ${e.message||e}`);
      }
    }
    if(!blobs.length)throw new Error('Nenhuma página pôde ser gerada.\n\n'+falhas.join('\n'));
    const blobFinal=await mesclarPdfsBb(blobs);
    visualizarPdfLeveSofisticatto(blobFinal,`Boletos filtrados - ordem por vencimento - ${di||'inicio'} a ${df||'hoje'}.pdf`);
    if(falhas.length)alert(`O PDF único foi gerado com ${blobs.length} boleto(s), mas ${falhas.length} boleto(s) não puderam ser incluídos.\n\nNenhum título foi reemitido.\n\n${falhas.slice(0,8).join('\n')}${falhas.length>8?'\n...':''}`);
  }catch(e){alert('Não foi possível gerar o PDF único dos boletos filtrados.\n\n'+(e.message||e));}
}

// V323 — Salvar PDF por filtro.
// Usa somente boletos já emitidos e os filtros atuais do Histórico.
// Parcelas do mesmo banco + cliente + pedido/NF são reunidas em um único PDF.
// V325 — padrão único de nomes de PDFs, sem alterar a emissão ou o conteúdo.
function nomePadraoBoletoV325(cliente,pedido,parcela,total){
  const nome=String(cliente||'CLIENTE').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[<>:"/\\|?*\x00-\x1F]/g,' ').replace(/\s+/g,' ').trim();
  const numero=String(pedido||'SEM NUMERO').replace(/[<>:"/\\|?*\x00-\x1F]/g,' ').trim();
  const sufixo=Number(total)>1&&Number(parcela)>0?` - ${String(parcela).padStart(2,'0')}de${String(total).padStart(2,'0')}`:'';
  return `${nome} - Boleto ${numero}${sufixo}.pdf`;
}
function nomeSeguroPdfV323(v){
  return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g,' ').replace(/\s+/g,' ').trim().slice(0,120)||'BOLETO';
}
function chavePedidoPdfV323(r){
  const banco=codigoBancoCobranca(r?.banco_nome||r?.banco||'');
  const cli=String(r?.cliente_id||r?.cpf_cnpj||r?.cliente_nome||'').replace(/\D/g,'')||cobNorm(r?.cliente_nome||'');
  const pedido=String(r?.numero_nf||r?.referencia||'SEM-PEDIDO').trim().toUpperCase();
  return `${banco}|${cli}|${pedido}`;
}
async function salvarPdfPorFiltroV323(){
  const btn=document.getElementById('cobBtnSalvarPdfFiltroV323'), texto=btn?.textContent||'💾 Salvar PDF por filtro';
  if(btn){btn.disabled=true;btn.textContent='Salvando PDFs...';}
  try{
    const mapa=new Map();
    for(const x of cobrancasFiltradasHistoricoV178()){
      const banco=codigoBancoCobranca(x?.banco_nome||x?.banco||''), ok=['aberto','pago','vencido'].includes(String(x?.status||''));
      const emitido=(banco==='bb'&&ok&&!!String(x?.nosso_numero||'').trim())||(banco==='bradesco'&&ok&&!!String(x?.linha_digitavel||'').trim());
      if(!emitido)continue;
      const k=String(x.id||`${banco}|${x.nosso_numero||x.linha_digitavel||''}|${x.numero_nf||''}|${x.parcela_numero||1}`);
      if(!mapa.has(k))mapa.set(k,x);
    }
    const lista=[...mapa.values()];
    if(!lista.length)return alert('Nenhum boleto já emitido foi encontrado nos filtros atuais.');

    const grupos=new Map();
    for(const r of lista){const k=chavePedidoPdfV323(r);if(!grupos.has(k))grupos.set(k,[]);grupos.get(k).push(r);}
    for(const regs of grupos.values())regs.sort((a,b)=>Number(a.parcela_numero||1)-Number(b.parcela_numero||1)||String(a.vencimento||'').localeCompare(String(b.vencimento||'')));

    if(!window.showDirectoryPicker)return alert('Use Google Chrome ou Microsoft Edge no computador para escolher a pasta e salvar vários PDFs.');
    const parcelados=[...grupos.values()].filter(g=>g.length>1).length;
    if(!confirm(`SALVAR PDF POR FILTRO\n\nBoletos encontrados: ${lista.length}\nArquivos que serão salvos: ${grupos.size}\nPedidos parcelados que serão agrupados: ${parcelados}\n\nAs parcelas do mesmo pedido serão reunidas em um único PDF.\nNenhum boleto será reemitido.\n\nContinuar?`))return;
    const pasta=await window.showDirectoryPicker({mode:'readwrite'});
    let salvos=0,boletos=0;const falhas=[];
    const painelPdf=typeof window.sofProgressoLoteV460==='function'
      ?window.sofProgressoLoteV460({titulo:'Salvando boletos em PDF',total:grupos.size,
        nota:'Os valores acompanham arquivos concluídos no seu computador.'}):null;
    // Progresso real por arquivo gravado, sem estimar downloads nem simular porcentagens.
    const progresso=document.createElement('div');
    progresso.id='cobSalvarPdfFiltroProgressoV429';
    progresso.setAttribute('role','status');
    progresso.setAttribute('aria-live','polite');
    progresso.style.cssText='margin:9px 0;padding:10px 12px;border:1px solid #d8cafa;border-radius:10px;background:#f8f5ff;max-width:450px;font:13px Arial,sans-serif;color:#4a3280';
    const descricao=document.createElement('div');
    descricao.style.cssText='margin-bottom:6px;font-weight:600';
    const barra=document.createElement('progress');
    barra.max=grupos.size;barra.value=0;
    barra.style.cssText='width:100%;height:14px;accent-color:#6554ad';
    const detalhes=document.createElement('div');
    detalhes.style.cssText='font-size:12px;margin-top:5px;overflow-wrap:anywhere';
    progresso.append(descricao,barra,detalhes);
    btn?.insertAdjacentElement('afterend',progresso);
    let processados=0;
    const atualizarProgresso=()=>{
      barra.value=processados;
      const percentual=Math.round(processados/grupos.size*100);
      descricao.textContent='Salvando PDFs: '+percentual+'% ('+processados+' de '+grupos.size+' arquivos)';
      detalhes.textContent=salvos+' salvos • '+falhas.length+' falha(s) • '+boletos+' boleto(s) incluído(s)';
      if(btn)btn.textContent='Salvando PDFs... '+percentual+'%';
      painelPdf?.atualizar({concluidos:processados,sucessos:salvos,erros:falhas.length,
        etapa:'Processados '+processados+' de '+grupos.size+' arquivo(s).',
        extras:{'Boletos incluídos':boletos}});
    };
    atualizarProgresso();
    for(const regs of grupos.values()){
      const base=regs[0], banco=codigoBancoCobranca(base?.banco_nome||base?.banco||''), blobs=[];
      try{
        for(const r of regs){
          const blob=banco==='bb'?await gerarPdfImpressaoNormalBb([r]):await gerarBlobVisualizacaoBradescoV281(r);
          if(!blob)throw new Error(`Não foi possível montar a parcela ${r.parcela_numero||1}.`);
          blobs.push(blob);
        }
        const final=blobs.length===1?blobs[0]:await mesclarPdfsBb(blobs);
        const cliente=nomeSeguroPdfV323(base.cliente_nome||'CLIENTE'), pedido=nomeSeguroPdfV323(base.numero_nf||base.referencia||'SEM PEDIDO');
        const nome=nomePadraoBoletoV325(base.cliente_nome,base.numero_nf||base.referencia);
        await salvarBlobNaPastaCobrancaMassa(pasta,nome,final);
        salvos++;boletos+=regs.length;
      }catch(e){falhas.push(`${base.cliente_nome||'Cliente'} • ${base.numero_nf||base.referencia||'sem pedido'}: ${e?.message||e}`);}
      finally{
        processados++;
        atualizarProgresso();
        // Permitir que o navegador pinte a barra antes de processar o próximo arquivo.
        await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
      }
    }
    descricao.textContent=falhas.length?'Salvamento concluído com '+falhas.length+' falha(s)':'Salvamento concluído: 100%';
    painelPdf?.finalizar({concluidos:processados,sucessos:salvos,erros:falhas.length,
      etapa:'Salvamento finalizado: '+salvos+' arquivo(s) salvos, '+falhas.length+' falha(s).',
      extras:{'Boletos incluídos':boletos}});
    if(!painelPdf)alert(`✅ SALVAR PDF POR FILTRO CONCLUÍDO\n\nArquivos salvos: ${salvos}\nBoletos incluídos: ${boletos}\nFalhas: ${falhas.length}${falhas.length?`\n\n${falhas.slice(0,8).join('\n')}`:''}`);
  }catch(e){if(e?.name!=='AbortError')alert('Não foi possível salvar os PDFs filtrados.\n\n'+(e?.message||e));}
  finally{if(btn){btn.disabled=false;btn.textContent=texto;}}
}

function bradescoCodigoBarras44DaLinha(linha){
  const d=String(linha||'').replace(/\D/g,'');
  if(d.length!==47)return '';
  // Linha digitável Febraban: campos 1/2/3 com DVs, campo 4 DV geral e campo 5 fator+valor.
  return d.slice(0,4)+d.slice(32,33)+d.slice(33,47)+d.slice(4,9)+d.slice(10,20)+d.slice(21,31);
}
// V536 — identificação visual e canhoto compartilhado, sem alteração bancária.
function documentoBoletoBradescoV536(r){
 if([r?.referencia,r?.seu_numero].some(v=>/^(BRADESCO-)?REL-/i.test(String(v||'').trim()))){
  const oficial=String(r?.banco_resposta?.titulo?.snumero||'').trim();
  if(/^[a-z0-9./_-]{1,30}$/i.test(oficial)&&!/^REL-/i.test(oficial))return oficial;
  return referenciaParcelaCobrancaV470(r);
 }
 const clean=v=>String(v??'').trim().replace(/^BRADESCO-/i,'');
 const ref=clean(r?.referencia),seu=clean(r?.seu_numero),nf=clean(r?.numero_nf||r?.numero_titulo);
 for(const v of [ref,seu,nf])if(/[-/]\d{1,3}$/.test(v))return v;
 const p=Number(r?.parcela_numero),total=Number(r?.parcela_total),base=nf||ref||seu;
 return base&&Number.isInteger(p)&&p>=1&&p<=999&&total!==1?base+'-'+String(p).padStart(2,'0'):ref||seu||nf||'—';
}
function reciboEntregaBradescoV536(d){
 const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const cell=(k,v)=>'<div class="re536-cell"><small>'+e(k)+'</small><b>'+e(v||'—')+'</b></div>';
 const motivos=['Mudou-se','Ausente','Não existe nº indicado','Não procurado','Recusado','Endereço insuficiente','Desconhecido','Falecido','Outros (anotar no verso)'];
 return '<section class="re536"><div class="re536-head"><div><img src="'+e(d.logoBanco)+'" alt="Bradesco"></div><div class="re536-bank">237-2</div><div class="re536-line">'+e(d.linha)+'</div><div class="re536-title">Recibo de Entrega</div><div><img src="'+e(d.logoEmpresa)+'" alt="Sofisticatto"></div></div>'+
 '<div class="re536-id">'+cell('Nome do Beneficiário / CNPJ / CPF',d.beneficiario)+cell('Agência / Código do Beneficiário',d.agencia)+'</div>'+
 '<div class="re536-id">'+cell('Pagador / CNPJ / CPF',[d.pagador,d.cpf].filter(Boolean).join(' — '))+cell('Nosso Número',d.nosso)+'</div>'+
 '<div class="re536-fin">'+cell(d.atualizado?'Vencimento / validade da 2ª via':'Data de Vencimento',d.vencimento)+cell('Nº Documento',d.documento)+cell('Espécie','DM')+cell('Moeda','R$')+cell(d.atualizado?'Valor atualizado do boleto':'Valor do Documento',d.valor)+'</div>'+
 '<div class="re536-ass"><div>Recebi(emos) o boleto com essas características.</div><div>Assinatura</div><div>Data da Entrega</div><div>Nome</div></div>'+
 '<div class="re536-mot"><b>COMPROVANTE DE ENTREGA — Motivos de não entrega (marcar)</b><div>'+motivos.map(m=>'<span><i></i>'+e(m)+'</span>').join('')+'</div></div>'+
 '<div class="re536-pay"><small>Local de Pagamento</small><b>'+e(d.localPagamento)+'</b></div></section>';
}
function cssReciboEntregaBradescoV536(){return '.re536{border:1px solid #333;break-inside:avoid;page-break-inside:avoid;color:#111;font:9px Arial,sans-serif}.re536-head,.re536-id,.re536-fin,.re536-ass{display:grid;border-bottom:1px solid #333}.re536-head{grid-template-columns:24% 10% minmax(0,32%) 15% 19%;min-height:34px;align-items:stretch}.re536-head>div{display:flex;align-items:center;justify-content:center;min-width:0;padding:2px 3px}.re536-head img{width:100%;height:29px;object-fit:contain}.re536-head>div:not(:last-child),.re536-id>div:not(:last-child),.re536-fin>div:not(:last-child),.re536-ass>div:not(:last-child){border-right:1px solid #333}.re536-bank{font-weight:800;font-size:16px;white-space:nowrap}.re536-line{font:bold 7.5px Arial,sans-serif;white-space:nowrap;letter-spacing:-.25px}.re536-title{font-weight:bold;font-size:9px;text-align:center}.re536-id{grid-template-columns:67% 33%}.re536-cell{min-width:0;padding:3px 5px;min-height:25px}.re536 small{display:block;font-size:7px;font-weight:normal;line-height:1.1}.re536-cell b{display:block;font-size:9px;line-height:1.15;overflow-wrap:anywhere}.re536-fin{grid-template-columns:20% 19% 11% 11% 39%}.re536-fin .re536-cell{min-height:29px}.re536-fin .re536-cell:not(:last-child) b{text-align:center}.re536-fin .re536-cell:last-child b{text-align:right;font-size:12px}.re536-ass{grid-template-columns:35% 28% 18% 19%}.re536-ass>div{min-height:28px;padding:5px;font-size:8px}.re536-mot{border-bottom:1px solid #333;padding:3px 5px}.re536-mot>b{font-size:8px}.re536-mot>div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px 5px;margin-top:3px}.re536-mot span{display:flex;align-items:center;gap:3px;font-size:7.5px;line-height:1.2}.re536-mot i{display:inline-block;border:1px solid #333;width:7px;height:7px;flex:none}.re536-pay{padding:3px 5px}.re536-pay b{font-size:9px;display:block}';}

function abrirBoletoBradescoRegistro(id){
  const x=(cobrancasBancarias||[]).find(r=>String(r.id)===String(id));
  if(!x)return alert('Boleto Bradesco não encontrado no Histórico.');
  const linha=String(x.linha_digitavel||'').trim();
  if(!linha)return alert('Este registro ainda não possui linha digitável armazenada. Não será feita nova emissão.');
  const barras44=String(x.codigo_barras||'').replace(/\D/g,'').length===44?String(x.codigo_barras).replace(/\D/g,''):bradescoCodigoBarras44DaLinha(linha);
  if(barras44.length!==44)return alert('O código de barras oficial deste boleto não está completo no Histórico. Nenhuma nova emissão será feita.');
  const w=window.open('','_blank'); if(!w)return alert('O navegador bloqueou a janela de impressão. Libere pop-ups para este site.');
  const esc=v=>String(v??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  const fmtData=v=>v?new Date(String(v).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR'):'—';
  const emissao=fmtData(x.emitido_em||x.created_at), venc=fmtData(x.vencimento);
  const doc=String(x.cpf_cnpj||'').replace(/\D/g,'');
  const docFmt=doc.length===14?doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):doc.length===11?doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4'):doc;
  const cep=String(x.cep||'').replace(/\D/g,'').replace(/^(\d{5})(\d{3})$/,'$1-$2');
  const endPag=[x.endereco,x.numero].filter(Boolean).join(' ');
  const cidPag=[cep,x.cidade,x.uf].filter(Boolean).join(' - ');
  // V256: o Histórico antigo pode não ter salvo nosso_numero, embora a linha digitável oficial tenha sido armazenada.
  // No Bradesco, o campo livre do código de barras contém: agência(4)+carteira(2)+nosso número base(11)+beneficiário(7)+0.
  // O DV do Nosso Número é módulo 11 sobre carteira + base, com pesos 2..7 da direita para a esquerda.
  function dvNossoNumeroBradesco(carteira2, base11){
    const src=String(carteira2||'').replace(/\D/g,'')+String(base11||'').replace(/\D/g,'');
    let soma=0,peso=2;
    for(let i=src.length-1;i>=0;i--){ soma+=Number(src[i])*peso; peso= peso===7 ? 2 : peso+1; }
    const v=11-(soma%11);
    return v===10?'P':(v===11?0:v);
  }
  function nossoNumeroBradescoExibicao(reg, barras){
    const salvo=String(reg?.nosso_numero||'').trim();
    // Se já houver um Nosso Número formatado/legado, preserva-o.
    if(salvo && salvo!=='—'){
      const dig=salvo.replace(/\D/g,'');
      if(dig.length>=11){
        // nuTituloGerado da API pode vir apenas com a base de 11 dígitos.
        const base=dig.slice(-11), cart='09';
        return `${cart} / ${base}-${dvNossoNumeroBradesco(cart,base)}`;
      }
      return salvo;
    }
    const b=String(barras||'').replace(/\D/g,'');
    if(b.length===44){
      const cart=b.slice(23,25), base=b.slice(25,36);
      if(/^\d{2}$/.test(cart)&&/^\d{11}$/.test(base)) return `${cart} / ${base}-${dvNossoNumeroBradesco(cart,base)}`;
    }
    return 'Não identificado';
  }
  const nosso=nossoNumeroBradescoExibicao(x,barras44);
  const linhaFmt=linha.replace(/\s+/g,' ').trim();
  const valor=esc(cobMoeda(x.valor));
  // V455: apresentação estimada dos encargos na impressão local. A segunda via
  // bancária é a fonte oficial; não inferimos confirmação de encargos em títulos antigos.
  // No título 56534, o Bradesco mostrou R$ 0,92/dia e multa R$ 11,14.
  const nominalCentavos=Math.round(Number(x.valor)*100);
  const truncarCentavos=v=>Math.floor(v+1e-8);
  const encargoValido=Number.isSafeInteger(nominalCentavos)&&nominalCentavos>0&&/^\d{4}-\d{2}-\d{2}/.test(String(x.vencimento||''));
  const moedaEncargo=centavos=>(centavos/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const taxaJurosLocal=x.juros_percentual==null?null:Number(x.juros_percentual);
  const taxaMultaLocal=x.multa_percentual==null?null:Number(x.multa_percentual);
  const taxasCadastradas=Number.isFinite(taxaJurosLocal)&&taxaJurosLocal>=0&&taxaJurosLocal<=100&&
    Number.isFinite(taxaMultaLocal)&&taxaMultaLocal>=0&&taxaMultaLocal<=2;
  const multaPrevista=encargoValido&&taxasCadastradas?moedaEncargo(truncarCentavos(nominalCentavos*taxaMultaLocal/100)):null;
  const jurosDiaPrevisto=encargoValido&&taxasCadastradas?moedaEncargo(truncarCentavos(nominalCentavos*taxaJurosLocal/100/30)):null;
  const instrucoesEncargos=encargoValido&&taxasCadastradas?
    `JUROS ESTIMADOS POR DIA ........ R$ ${jurosDiaPrevisto} (cadastro: ${taxaJurosLocal.toFixed(2).replace('.',',')}% a.m.)<br>MULTA ESTIMADA ........ R$ ${multaPrevista} (cadastro: ${taxaMultaLocal.toFixed(2).replace('.',',')}%)<br><small>Cadastro local não comprova encargos registrados. Confira na segunda via oficial do Bradesco.</small>`:
    'Encargos não confirmados no cadastro; consulte a segunda via oficial do Bradesco.';
  const beneficiario='SOFISTICATTO COSMETICOS', cnpjBenef='05.451.985/0001-95';
  const agenciaCed='2274-8 / 0280052-7', carteira='09';
  const endBenef='RUA 4 N 217 QD 35 LOTE 14E - VILA ABAJA', cidBenef='74550-470 - GOIANIA - GO';
  // V265: o Nº do Documento exibido deve refletir o Seu Nº (nuCliente) enviado ao Bradesco.
  // Mantemos numero_nf sem sufixo para agrupar/imprimir todas as parcelas do mesmo pedido.
  // Para históricos anteriores, reconstruímos o identificador pela parcela (ex.: 56002-01 / 56002-02).
  const refBradesco=String(x.referencia||'').match(/^BRADESCO-(.+)$/i);
  const numeroDoc=documentoBoletoBradescoV536(x);
  const logo=`<img class="logo-bradesco" src="/bradesco-logo.png" alt="Bradesco">`;
  const cab=()=>`<div class="cab">${logo}<div class="banco">237-2</div><div class="ld">${esc(linhaFmt)}</div></div>`;
  const canhoto=reciboEntregaBradescoV536({logoBanco:'/bradesco-logo.png',logoEmpresa:'/assets/sofisticatto-logo.jpeg',linha:linhaFmt,beneficiario:beneficiario+' - CNPJ: '+cnpjBenef,agencia:agenciaCed,pagador:x.cliente_nome,cpf:docFmt,nosso,documento:numeroDoc,vencimento:venc,valor:cobMoeda(x.valor),localPagamento:'Pagável preferencialmente na Rede Bradesco e Bradesco Expresso'});
  const ficha=(titulo,comBarcode)=>`<section class="ficha">${cab()}<div class="tipo">${titulo}</div><div class="row"><div class="cell grow"><small>Local de Pagamento</small><b>Pagável preferencialmente na Rede Bradesco e Bradesco Expresso</b></div><div class="cell venc"><small>Vencimento</small><b>${esc(venc)}</b></div></div><div class="row"><div class="cell grow"><small>Beneficiário</small><b>${beneficiario} - CNPJ: ${cnpjBenef}</b></div><div class="cell venc"><small>Agência / Cód. Beneficiário</small><b>${agenciaCed}</b></div></div><div class="row"><div class="cell"><small>Data do documento</small><b>${esc(emissao)}</b></div><div class="cell"><small>Número do documento</small><b>${esc(numeroDoc)}</b></div><div class="cell"><small>Espécie Documento</small><b>DM</b></div><div class="cell"><small>Aceite</small><b>N</b></div><div class="cell"><small>Data Processamento</small><b>${esc(emissao)}</b></div><div class="cell venc"><small>Nosso Número</small><b>${esc(nosso||'—')}</b></div></div><div class="row"><div class="cell"><small>Uso do Banco</small>&nbsp;</div><div class="cell"><small>CIP</small>&nbsp;</div><div class="cell"><small>Carteira</small><b>${carteira}</b></div><div class="cell"><small>Espécie Moeda</small><b>R$</b></div><div class="cell grow"><small>Quantidade / Valor</small>&nbsp;</div><div class="cell venc"><small>1 (=) Valor do Documento</small><b>${valor}</b></div></div><div class="corpo"><div class="instr"><b>*** VALORES EXPRESSOS EM REAIS ***</b><div><b>${instrucoesEncargos}</b></div><div class="espaco"></div><div class="dados-pagador"><b>Pagador: ${esc(x.cliente_nome||'—')} - CPF/CNPJ: ${esc(docFmt||'—')}</b><br>${esc(endPag||'—')}<br>${esc(cidPag||'')}</div><div class="dados-beneficiario"><b>Beneficiário Final:</b> ${beneficiario} - CNPJ: ${cnpjBenef}<br>${endBenef}<br>${cidBenef}</div></div><div class="valores"><div>2 (-) Desconto / Abatimento</div><div>3 (-) Outras Deduções</div><div>4 (+) Mora Multa</div><div>5 (+) Outros Acréscimos</div><div>6 (=) Valor Cobrado</div></div></div>${comBarcode?`<div class="bar"><svg class="barcode"></svg></div><div class="rod">Autenticação Mecânica &nbsp;&nbsp; <b>Ficha de Compensação</b></div>`:`<div class="rod">Autenticação Mecânica</div>`}</section>`;
  const original=String(x.pdf_url||'').trim();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Boleto Bradesco ${esc(numeroDoc)}</title><style>@page{size:A4 portrait;margin:5mm}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:9px}.boleto-page{width:100%;max-width:200mm;margin:0 auto}.aviso,.acoes{max-width:195mm;margin:0 auto 4mm;padding:6px 8px;background:#f6f6f6;border:1px solid #ccc}.acoes{background:#fff;border:0;padding-left:0}.acoes button,.acoes a{display:inline-block;padding:7px 12px;margin-right:6px;border:1px solid #999;background:#fff;color:#111;text-decoration:none;cursor:pointer}.canhoto,.ficha{position:relative;max-width:200mm;margin:0 auto 2mm}.canhoto{border-bottom:1px dashed #555;padding-bottom:3mm}.sof-canhoto{height:9mm;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #777;padding:0 1mm}.sof-canhoto img{max-width:32mm;max-height:7mm;object-fit:contain}.sof-canhoto span{font-size:7px;font-weight:bold}.cab{height:10mm;display:flex;align-items:center;border-bottom:1.5px solid #111}.logo-bradesco{width:35mm;height:auto;max-height:8mm;object-fit:contain;object-position:left center;padding-right:3mm;border-right:1px solid #111}.banco{font-size:20px;font-weight:800;padding:0 12px;border-right:1px solid #111}.ld{font-size:12px;font-weight:800;flex:1;text-align:right;padding-right:3px}.tipo{position:absolute;right:3px;top:11mm;font-weight:bold;font-size:8px;background:#fff;padding-left:3px}.stubgrid{display:grid;grid-template-columns:2fr 1fr 2.4fr;border-bottom:1px solid #555}.stubgrid>div{padding:1.15mm 1.2mm;border-right:1px solid #555;border-bottom:1px solid #777;min-height:7.2mm;overflow:hidden}.stubgrid small,.cell small,.motivos small{display:block;font-size:6.5px;line-height:1.1}.stubgrid b,.cell b{display:block;font-size:8px;line-height:1.15;overflow-wrap:anywhere}.motivos{grid-row:1 / span 3;grid-column:3;display:flex;flex-direction:column;gap:1.2mm}.motivos span{font-size:6.5px;line-height:1.15}.recebe{padding:1.5mm 1mm;border-bottom:1px solid #555;white-space:normal}.local{padding:1.3mm 1mm;min-height:6mm}.local span{float:right}.row{display:flex;border-bottom:1px solid #555;min-height:7.7mm;align-items:stretch}.row .cell:not(.grow):not(.venc){flex:1 1 0;min-width:0}.cell{padding:1.2mm 1mm;border-right:1px solid #555;min-width:18mm;overflow:hidden}.cell:last-child{border-right:0}.cell.grow{flex:1;min-width:0}.cell.venc{width:52mm;flex:0 0 52mm}.corpo{display:flex;height:49mm;border-bottom:1px solid #555}.instr{flex:1;min-width:0;padding:1.5mm 1mm;line-height:1.3}.espaco{height:10mm}.dados-pagador{padding:1.8mm 1mm 2.2mm;border-bottom:1px solid #777}.dados-beneficiario{padding:2.2mm 1mm 0}.valores{width:52mm;flex:0 0 52mm;border-left:1px solid #555}.valores div{height:8mm;border-bottom:1px solid #555;padding:1.3mm 1mm}.bar{height:17mm;padding:1.5mm 4mm 0}.barcode{width:105mm;height:13mm}.rod{text-align:right;padding:2px;font-size:8px}.corte{max-width:200mm;margin:.7mm auto 1.2mm;border-top:1px dashed #555;text-align:right;font-size:7px;padding-top:1px}@media print{.aviso,.acoes{display:none!important}.boleto-page{width:200mm;height:286mm;max-height:286mm;overflow:hidden;margin:0 auto;break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}.boleto-page:last-of-type{break-after:auto;page-break-after:auto}.canhoto,.ficha{max-width:none}.corte{max-width:none}.bar,.barcode{break-inside:avoid;page-break-inside:avoid}}${cssReciboEntregaBradescoV536()}</style><script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script></head><body><div class="aviso"><b>V260 — boleto registrado no Bradesco.</b> Esta tela não realiza nova emissão. O layout usa os dados oficiais armazenados no Histórico. ${original?'Também existe um endereço de boleto/PDF retornado pelo banco.':'A resposta atual do banco não trouxe URL/PDF original; por isso a via abaixo é montada com os dados oficiais retornados.'}</div><main class="boleto-page">${canhoto}<div class="corte">✂ corte/destaque</div>${ficha('Recibo do Pagador',false)}<div class="corte">✂ corte/destaque</div>${ficha('Ficha de Compensação',true)}</main><div class="acoes"><button onclick="window.print()">🖨 Imprimir boleto completo</button>${original?`<a href="${esc(original)}" target="_blank" rel="noopener">🏦 Abrir boleto original retornado pelo Bradesco</a>`:''}</div><script>window.onload=function(){try{document.querySelectorAll('.barcode').forEach(function(el){JsBarcode(el,'${barras44}',{format:'ITF',displayValue:false,height:48,width:1.25,margin:0});});}catch(e){console.error(e)}}<\/script></body></html>`);
  w.document.close();
}


// V314 — feedback visual padronizado para ações bancárias demoradas.
function iniciarBotaoCarregandoV314(btn,texto){
  if(!btn||btn.dataset.busy==='1')return null;
  btn.dataset.busy='1';btn.disabled=true;
  const original=btn.textContent,base=texto||'Carregando';let pontos=0;
  btn.textContent=base+'...';
  const timer=setInterval(()=>{pontos=(pontos%3)+1;btn.textContent=base+'.'.repeat(pontos);},450);
  return ()=>{clearInterval(timer);btn.dataset.busy='0';btn.disabled=false;btn.textContent=original;};
}
function dataVencidaV314(v){
  const m=String(v||'').slice(0,10).match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return false;
  const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));const h=new Date();h.setHours(0,0,0,0);return d<h;
}
function statusDetalhadoRelatorioV314(x){
  const st=String(x?.status||''),det=String(x?.status_banco||'').trim().toUpperCase(),venceu=dataVencidaV314(x?.vencimento);
  let base=statusLabelV294(st);
  if((st==='aberto'||st==='vencido')&&venceu)base=/ATRAS/.test(det)?'Vencido / Em atraso':'Vencido / Em aberto';
  else if(st==='vencido')base=/ATRAS/.test(det)?'Vencido / Em atraso':'Vencido / Em aberto';
  else if(st==='aberto'&&/ATRAS/.test(det))base='Em aberto / Em atraso';
  if(x?.descontado&&!/DESCONTADO/i.test(base))base+=' / Descontado';
  return base;
}

// V294 — filtro múltiplo + consulta temporária de pendências diretamente nas carteiras bancárias.
function statusSelecionadosV294(){return [...document.querySelectorAll('#cobFiltroStatusMulti input[type="checkbox"]:checked')].map(e=>e.value);}
function statusLabelV294(s){return {pendente_integracao:'Pendente integração',aberto:'Em aberto',vencido:'Vencido',pago:'Pago',cancelado:'Cancelado/Baixado',descontado:'Descontado',parcial:'Pagamento parcial'}[s]||s;}
function tituloCasaStatusV294(x,sel){
  const b=codigoBancoCobranca(x?.banco_nome||x?.banco||'');
  return sel.some(s=>s===x.status||(s==='descontado'&&(b==='bb'?!!x.bb_descontado:!!x.bradesco_descontado))||(s==='parcial'&&b==='bb'&&[18,19].includes(Number(x.bb_codigo_estado))));
}
function limparStatusMultiV294(){document.querySelectorAll('#cobFiltroStatusMulti input[type="checkbox"]').forEach(e=>e.checked=false);renderHistoricoCobrancas();}
function boletoLocalChaveV294(x){return `${codigoBancoCobranca(x?.banco_nome||x?.banco||'')}|${String(x?.nosso_numero||'').replace(/\D/g,'')}`;}
async function consultarPendenciasCarteiraV294(banco,opcoes={}){
  banco=banco==='bradesco'?'bradesco':'bb';
  const btn=document.getElementById(banco==='bradesco'?'cobBtnPendenciasBradesco':'cobBtnPendenciasBb');
  const fimLoading=iniciarBotaoCarregandoV314(btn,'🏦 Buscando informações');
  if(btn&&!fimLoading)return false;
  try{
    let j;
    if(banco==='bb'){
      // V315: agência/conta operacionais ficam no backend; usuário Cobrança não precisa conhecê-las nem digitá-las.
      j=await bbReq('listar-pendencias-carteira',{method:'POST',body:{}});
    }else j=await bradescoReqProducao('listar-pendencias-carteira',{});
    const tit=Array.isArray(j?.titulos)?j.titulos:[];
    // V426: snapshot da resposta bancária bruta, distinto do relatório combinado com registros locais.
    if(banco==='bradesco'){window.bradescoRespostaBancariaV426={titulos:tit,consultadoEm:new Date().toISOString(),escopo:'listar-pendencias-carteira'};}
    const locaisBanco=(cobrancasBancarias||[]).filter(x=>codigoBancoCobranca(x?.banco_nome||x?.banco||'')===banco);
    const mapaLocal=new Map(locaisBanco.map(x=>[boletoLocalChaveV294(x),x]));
    const encontradosNoPortal=[],externos=[];
    tit.forEach(x=>{const k=`${banco}|${String(x.nosso_numero||'').replace(/\D/g,'')}`;if(mapaLocal.has(k))encontradosNoPortal.push({banco:x,local:mapaLocal.get(k)});else externos.push(x);});
    const pendExternas=externos.filter(x=>['aberto','vencido','parcial'].includes(x.status)||x.descontado);
    const chavesBanco=new Set(tit.map(x=>`${banco}|${String(x.nosso_numero||'').replace(/\D/g,'')}`));
    const pendLocais=locaisBanco.filter(x=>chavesBanco.has(boletoLocalChaveV294(x))&&['aberto','vencido'].includes(String(x.status||'')));
    const combinado=[
      ...pendLocais.map(x=>{const k=boletoLocalChaveV294(x),bx=tit.find(t=>`${banco}|${String(t.nosso_numero||'').replace(/\D/g,'')}`===k);return {vencimento:x.vencimento,status:x.status,descontado:banco==='bb'?!!x.bb_descontado:!!x.bradesco_descontado,status_banco:bx?.status_banco||'',cliente:x.cliente_nome||'',cpf_cnpj:x.cpf_cnpj||'',seu_numero:banco==='bradesco'?documentoBoletoBradescoV536(x):(x.numero_nf||x.referencia||''),referencia:banco==='bradesco'?documentoBoletoBradescoV536(x):x.referencia,numero_nf:x.numero_nf,parcela_numero:x.parcela_numero,parcela_total:x.parcela_total,nosso_numero:x.nosso_numero||'',valor:Number(x.valor||0),origem:'PORTAL'};}),
      ...pendExternas.map(x=>({...x,origem:'BANCO'}))
    ];
    window.carteiraExternaV294=window.carteiraExternaV294||{};window.carteiraExternaV294[banco]=pendExternas;
    window.carteiraCompletaV296=window.carteiraCompletaV296||{};window.carteiraCompletaV296[banco]=combinado;
    const resumoBB=banco==='bb'&&j?.resumo?`\n${Number(j.resumo.vencidos||0)} vencido(s) ainda pendente(s) no BB.\n${Number(j.resumo.a_vencer||0)} título(s) a vencer no BB.`:'';
    const errosDetalhe=tit.filter(x=>x.aviso_detalhe).map(x=>({nosso_numero:x.nosso_numero,numero_nf:x.seu_numero,erro:x.aviso_detalhe}));
    const incompleta=j?.paginacao_completa===false;
    const resumoTela=(banco==='bb'?'BB':'Bradesco')+': '+tit.length+' pendência(s) bancária(s), '+encontradosNoPortal.length+' vinculada(s) ao portal, '+externos.length+' sem vínculo, '+errosDetalhe.length+' aviso(s) de detalhe'+(incompleta?' • PÁGINAS INCOMPLETAS':'')+'.';
    atualizarResumoPendenciasBancosV469(banco,resumoTela);
    if(!opcoes.silencioso||opcoes.mostrarResultado){
      mostrarResultadoConsultaBancariaV469(banco,incompleta||errosDetalhe.length?'pendências consultadas com ressalvas':'pendências consultadas',[
        'Pendências retornadas pelo banco: '+tit.length,
        'Vinculadas a boletos do portal: '+encontradosNoPortal.length,
        'Sem vínculo no portal: '+externos.length,
        'Títulos no relatório: '+combinado.length,
        ...(resumoBB?[resumoBB.trim()]:[]),
        ...(incompleta?['ATENÇÃO: a paginação não foi concluída; a lista pode estar incompleta.']:[]),
        ...(errosDetalhe.length?['Detalhes de '+errosDetalhe.length+' título(s) não foram confirmados; confira as ocorrências abaixo.']:[]),
        'Nenhum boleto foi emitido ou alterado pela consulta.'
      ],errosDetalhe);
    }
    if(combinado.length&&opcoes.abrirRelatorio!==false)imprimirPendenciasConsolidadasV296(banco,combinado);
    return true;
  }catch(e){
    atualizarResumoPendenciasBancosV469(banco,'Falha ao consultar pendências: '+mensagemBancariaSeguraV469(e.message||e));
    if(!opcoes.silencioso||opcoes.mostrarResultado){
      mostrarResultadoConsultaBancariaV469(banco,'falha na consulta de pendências',['Não foi possível confirmar a carteira bancária nesta tentativa. Nenhum boleto foi emitido ou alterado.'],[{erro:e.message||e}]);
    }
    if(opcoes.silencioso)throw e;
    return false;
  }
  finally{if(fimLoading)fimLoading();}
}
// V316 — o período de vencimento da tela vale para todos os relatórios bancários.
function filtroVencimentoRelatoriosV316(lista){
  const ini=document.getElementById('cobDataVencIni')?.value||'';
  const fim=document.getElementById('cobDataVencFim')?.value||'';
  const filtrada=(Array.isArray(lista)?lista:[]).filter(x=>{
    const v=String(x?.vencimento||'').slice(0,10);
    if(!v)return !(ini||fim);
    return (!ini||v>=ini)&&(!fim||v<=fim);
  });
  return {lista:filtrada,ini,fim};
}
function textoPeriodoVencimentoV316(ini,fim){
  const fd=v=>{if(!v)return '';const s=String(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?new Date(s+'T12:00:00').toLocaleDateString('pt-BR'):s;};
  if(ini&&fim)return `Período de vencimento: ${fd(ini)} a ${fd(fim)}`;
  if(ini)return `Vencimento a partir de ${fd(ini)}`;
  if(fim)return `Vencimento até ${fd(fim)}`;
  return 'Todos os vencimentos';
}
// Prévia de relatórios HTML no mesmo balão dos canhotos, sem modificar CSS de impressão.
function visualizarRelatorioNoBalaoSofisticatto(nome,html,salvarPdf=null){
  const fundo=document.createElement('div'),painel=document.createElement('div'),barra=document.createElement('div'),frame=document.createElement('iframe');
  fundo.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#161126bb;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box';
  painel.style.cssText='background:white;border-radius:12px;overflow:hidden;width:min(1120px,100%);height:94vh;display:flex;flex-direction:column';
  barra.style.cssText='display:flex;gap:8px;align-items:center;padding:10px;background:#f3edf9;font:600 14px Arial';
  frame.style.cssText='width:100%;flex:1;border:0;background:white';frame.title=nome;
  const titulo=document.createElement('span');titulo.textContent=nome;titulo.style.cssText='flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  const botao=(t,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=t;b.style.cssText='border:0;border-radius:7px;padding:9px;background:#6446a5;color:#fff;cursor:pointer';b.onclick=fn;return b};
  const fechar=()=>{document.removeEventListener('keydown',tecla);fundo.remove()};
  const tecla=e=>{if(e.key==='Escape')fechar()};
  const imprimir=()=>{frame.contentWindow?.focus();frame.contentWindow?.print()};
  const baixar=()=>{const doc=frame.contentDocument;if(!doc)return;const conteudo=doc.documentElement.outerHTML;const blob=new Blob([conteudo],{type:'text/html;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=nome.replace(/\\.pdf$/i,'.html');a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)};
  const salvar=salvarPdf?botao('Salvar em PDF',async()=>{
    salvar.disabled=true;salvar.textContent='Gerando PDF…';
    try{await salvarPdf()}catch{alert('Não foi possível gerar o PDF. Tente novamente ou use Imprimir e selecione Salvar como PDF.')}
    finally{salvar.disabled=false;salvar.textContent='Salvar em PDF'}
  }):botao('Salvar relatório',baixar);
  barra.append(titulo,botao('Imprimir',imprimir),salvar,botao('Fechar',fechar));painel.append(barra,frame);fundo.appendChild(painel);document.body.appendChild(fundo);document.addEventListener('keydown',tecla);
  // srcdoc preserva @page e regras CSS do relatório, sem abrir aba externa.
  frame.srcdoc=html;fundo.onclick=e=>{if(e.target===fundo)fechar()};
}
function capturarRelatorioParaBalaoSofisticatto(nome){
  let html='';return {document:{write(v){html+=v},close(){visualizarRelatorioNoBalaoSofisticatto(nome,html)}}};
}
function imprimirPendenciasConsolidadasV296(banco,lista){
  const nome=banco==='bb'?'BANCO DO BRASIL':'BRADESCO',esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),fd=v=>{const s=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?new Date(s+'T12:00:00').toLocaleDateString('pt-BR'):String(v||'—')};
  // V311 — situação operacional detalhada. "Vencido" indica a data; "Em aberto" indica que o banco ainda mantém o título pendente.
  // Só exibimos "Em atraso" quando essa expressão vier efetivamente da situação devolvida pelo banco.
  const statusDetalhado=x=>statusDetalhadoRelatorioV314(x);
  // Pendências bancárias usam a busca própria da carteira, não os filtros do Histórico.
  // Mantém apenas o filtro explícito de vencimento deste relatório.
  const filtroV316=filtroVencimentoRelatoriosV316(lista); lista=filtroV316.lista;
  lista=[...lista].sort((a,b)=>String(a.vencimento||'9999').localeCompare(String(b.vencimento||'9999'))||String(a.cliente||'').localeCompare(String(b.cliente||''),'pt-BR'));
  if(!lista.length)return alert(`Nenhuma pendência do ${nome} encontrada com os filtros atuais.`);
  const periodoV316=textoPeriodoVencimentoV316(filtroV316.ini,filtroV316.fim);
  const rows=lista.map(x=>`<tr><td>${fd(x.vencimento)}</td><td><b>${esc(statusDetalhado(x))}</b></td><td>${esc(x.cliente||'—')}</td><td>${esc(x.cpf_cnpj||'—')}</td><td>${esc(x.seu_numero||'—')}</td><td>${esc(x.nosso_numero||'—')}</td><td style="text-align:right">${moeda(x.valor)}</td><td><b>${esc(x.origem||'BANCO')}</b></td></tr>`).join('');
  const qtdPortal=lista.filter(x=>x.origem==='PORTAL').length,qtdBanco=lista.filter(x=>x.origem==='BANCO').length,total=lista.reduce((a,x)=>a+Number(x.valor||0),0);
  const w=capturarRelatorioParaBalaoSofisticatto('Pendências '+nome);w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Pendências ${nome}</title><style>@page{size:A4 landscape;margin:9mm}body{font:9px Arial}h1{font-size:17px}.resumo{display:flex;gap:18px;margin:8px 0;font-size:11px}table{width:100%;border-collapse:collapse}th,td{padding:4px;border-bottom:1px solid #bbb;text-align:left}th{background:#eee}.cab-rel-v317{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #5a4fa3;padding-bottom:6px;margin:6px 0 8px}.logo-sof-v317{max-width:165px;max-height:52px;object-fit:contain}.marca-banco-v317 img{max-width:125px;max-height:38px;object-fit:contain}@media print{button{display:none}}</style></head><body><button onclick="print()">🖨 Imprimir / Salvar PDF</button>${cabecalhoLogosBancariosV317('separado',banco)}<h1>Sofisticatto Cosméticos — PENDÊNCIAS ${nome}</h1><p>Títulos pendentes encontrados no banco, consolidados com os registros do Portal Sofisticatto • Sem duplicidade • Ordem crescente de vencimento • Consulta somente leitura<br><b>${esc(periodoV316)}</b></p><div class="resumo"><b>${lista.length} pendência(s)</b><span>${qtdPortal} do PORTAL</span><span>${qtdBanco} somente do BANCO</span><span><b>Total ${moeda(total)}</b></span></div><table><thead><tr><th>Vencimento</th><th>Status</th><th>Cliente</th><th>CPF/CNPJ</th><th>Seu Nº</th><th>Nosso Número</th><th>Valor</th><th>Origem</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);w.document.close();
}
// Compatibilidade com chamadas antigas da V294.
function imprimirPendenciasExternasV294(banco,lista){return imprimirPendenciasConsolidadasV296(banco,lista);}

// V317 — apresentação profissional dos relatórios bancários.
function escolherFormatoRelatorioCompletoV317(){
  return new Promise(resolve=>{
    const old=document.getElementById('modalFormatoRelatorioV317'); if(old)old.remove();
    const box=document.createElement('div'); box.id='modalFormatoRelatorioV317';
    box.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:999999;display:flex;align-items:center;justify-content:center;padding:18px';
    box.innerHTML=`<div style="width:min(520px,96vw);background:#fff;border-radius:14px;box-shadow:0 18px 55px #0005;padding:22px;font-family:Arial,sans-serif"><h3 style="margin:0 0 8px;color:#332a72">Relatório Bancário Completo</h3><p style="margin:0 0 18px;color:#444;line-height:1.45">Como deseja organizar Banco do Brasil e Bradesco?</p><div style="display:grid;gap:10px"><button data-v="misturado" style="padding:14px;border:0;border-radius:9px;background:#3949ab;color:#fff;font-weight:700;cursor:pointer">Misturados por vencimento</button><button data-v="separado" style="padding:14px;border:0;border-radius:9px;background:#5a4fa3;color:#fff;font-weight:700;cursor:pointer">Separados por banco</button><button data-v="cancelar" style="padding:10px;border:1px solid #bbb;border-radius:9px;background:#fff;cursor:pointer">Cancelar</button></div><p style="font-size:12px;color:#666;margin:14px 0 0">No modo separado, o segundo banco continua na mesma folha quando houver espaço; caso contrário, segue naturalmente para a próxima página.</p></div>`;
    document.body.appendChild(box);
    box.querySelectorAll('button').forEach(b=>b.onclick=()=>{const v=b.dataset.v;box.remove();resolve(v==='cancelar'?null:v);});
  });
}
function cabecalhoLogosBancariosV317(modo='misturado',banco=''){
  const bank=banco==='bb'?'<img src="/assets/bb-logo.png" alt="Banco do Brasil">':banco==='bradesco'?'<img src="/assets/bradesco-logo.png" alt="Bradesco">':'<span class="logos-bancos"><img src="/assets/bb-logo.png" alt="Banco do Brasil"><img src="/assets/bradesco-logo.png" alt="Bradesco"></span>';
  return `<div class="cab-rel-v317"><img class="logo-sof-v317" src="/assets/sofisticatto-logo.jpeg" alt="Sofisticatto Cosméticos"><div class="marca-banco-v317">${bank}</div></div>`;
}

// V313 — relatório bancário completo: une as últimas consultas completas do BB e Bradesco.
// Usa apenas dados já consultados pelas APIs nesta sessão; não altera nem grava títulos.
async function imprimirRelatorioBancarioCompletoV314(){
  const formatoV317=await escolherFormatoRelatorioCompletoV317(); if(!formatoV317)return;
  const btn=document.getElementById('cobBtnRelatorioCompleto');const fimLoading=iniciarBotaoCarregandoV314(btn,'📊 Consultando bancos');if(btn&&!fimLoading)return;
  try{
    await consultarPendenciasCarteiraV294('bb',{silencioso:true,abrirRelatorio:false});
    await consultarPendenciasCarteiraV294('bradesco',{silencioso:true,abrirRelatorio:false});
  }catch(e){if(fimLoading)fimLoading();return alert('Não foi possível atualizar os dois bancos antes de gerar o relatório:\n\n'+(e.message||e));}
  const cache=window.carteiraCompletaV296||{};
  const bb=Array.isArray(cache.bb)?cache.bb:null, br=Array.isArray(cache.bradesco)?cache.bradesco:null;
  const faltam=[]; if(!bb)faltam.push('Banco do Brasil'); if(!br)faltam.push('Bradesco');
  if(faltam.length){if(fimLoading)fimLoading();return alert(`Não foi possível obter a consulta de: ${faltam.join(' e ')}.`);}
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const fd=v=>{const x=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(x)?new Date(x+'T12:00:00').toLocaleDateString('pt-BR'):String(v||'—')};
  const status=x=>statusDetalhadoRelatorioV314(x);
  const mapa=new Map();
  const add=(arr,banco,nome)=>{for(const x of arr){const nn=String(x?.nosso_numero||'').replace(/\D/g,'');const k=nn?`${banco}|${nn}`:`${banco}|${x?.seu_numero||''}|${x?.vencimento||''}|${Number(x?.valor||0).toFixed(2)}`;if(!mapa.has(k))mapa.set(k,{...x,banco_codigo:banco,banco_nome_rel:nome});else if(mapa.get(k).origem==='BANCO'&&x?.origem==='PORTAL')mapa.set(k,{...x,banco_codigo:banco,banco_nome_rel:nome});}};
  add(bb,'bb','Banco do Brasil'); add(br,'bradesco','Bradesco');
  const filtroV316=filtroVencimentoRelatoriosV316(filtrarRelatorioBancarioV419([...mapa.values()]));
  const lista=[...filtroV316.lista].sort((a,b)=>String(a.vencimento||'9999').localeCompare(String(b.vencimento||'9999'))||String(a.banco_nome_rel).localeCompare(String(b.banco_nome_rel),'pt-BR')||String(a.cliente||'').localeCompare(String(b.cliente||''),'pt-BR'));
  if(!lista.length){if(fimLoading)fimLoading();return alert('Nenhuma pendência foi encontrada com os filtros atuais.');}
  const periodoV316=textoPeriodoVencimentoV316(filtroV316.ini,filtroV316.fim);
  const totalBanco=cod=>lista.filter(x=>x.banco_codigo===cod).reduce((a,x)=>a+Number(x.valor||0),0);
  const qtdBanco=cod=>lista.filter(x=>x.banco_codigo===cod).length;
  const vencidos=lista.filter(x=>dataVencidaV314(x.vencimento)), abertos=lista.filter(x=>!dataVencidaV314(x.vencimento));
  const total=lista.reduce((a,x)=>a+Number(x.valor||0),0);
  const linha=x=>`<tr><td>${fd(x.vencimento)}</td><td class="banco">${esc(x.banco_nome_rel)}</td><td class="status">${esc(status(x))}</td><td>${esc(x.cliente||'—')}</td><td>${esc(x.cpf_cnpj||'—')}</td><td>${esc(x.seu_numero||'—')}</td><td>${esc(x.nosso_numero||'—')}</td><td class="valor">${moeda(x.valor)}</td><td><b>${esc(x.origem||'BANCO')}</b></td></tr>`;
  const tabela=arr=>`<table><thead><tr><th>Vencimento</th><th>Banco</th><th>Status</th><th>Cliente</th><th>CPF/CNPJ</th><th>Seu Nº</th><th>Nosso Número</th><th>Valor</th><th>Origem</th></tr></thead><tbody>${arr.map(linha).join('')}</tbody></table>`;
  let corpoV317='';
  if(formatoV317==='separado'){
    const blocos=[['bb','Banco do Brasil'],['bradesco','Bradesco']].map(([cod,nome])=>{const arr=lista.filter(x=>x.banco_codigo===cod);if(!arr.length)return '';const subtotal=arr.reduce((a,x)=>a+Number(x.valor||0),0);return `<section class="sec-banco-v317"><div class="titulo-banco-v317">${cabecalhoLogosBancariosV317('separado',cod)}<div><h2>${esc(nome)}</h2><span>${arr.length} título(s) • ${moeda(subtotal)}</span></div></div>${tabela(arr)}</section>`;});
    corpoV317=blocos.join('');
  }else corpoV317=tabela(lista);
  const w=capturarRelatorioParaBalaoSofisticatto('Relatório Bancário Completo');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Relatório Bancário Completo</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}body{font:8.5px Arial,Helvetica,sans-serif;color:#111;margin:0}.acoes{margin-bottom:7px}.acoes button{padding:8px 14px;font-weight:700}.cab-rel-v317{display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:2px solid #5a4fa3;padding-bottom:6px;margin-bottom:7px;min-height:48px}.logo-sof-v317{max-width:165px;max-height:52px;object-fit:contain}.marca-banco-v317 img{max-width:125px;max-height:38px;object-fit:contain}.logos-bancos{display:flex;gap:18px;align-items:center}.logos-bancos img{max-width:105px;max-height:34px;object-fit:contain}h1{font-size:17px;margin:0 0 3px}.sub{margin:0 0 8px}.kpis{display:flex;gap:6px;margin:8px 0}.kpi{border:1px solid #bbb;padding:5px 7px;flex:1}.kpi b{display:block;font-size:10.5px;margin-top:2px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{padding:4px 3px;border-bottom:1px solid #bbb;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eee;border-top:1px solid #888}th:nth-child(1){width:8%}th:nth-child(2){width:10%}th:nth-child(3){width:12%}th:nth-child(4){width:20%}th:nth-child(5){width:13%}th:nth-child(6){width:10%}th:nth-child(7){width:13%}th:nth-child(8){width:8%}th:nth-child(9){width:6%}.valor{text-align:right;white-space:nowrap}.status,.banco{font-weight:700}.rod{margin-top:7px;border-top:2px solid #333;padding-top:5px;display:flex;justify-content:space-between}.sec-banco-v317{margin-top:12px}.titulo-banco-v317{display:flex;align-items:center;gap:14px;border:1px solid #ccc;border-radius:7px;padding:5px 8px;margin:0 0 4px;break-inside:avoid}.titulo-banco-v317 .cab-rel-v317{border:0;margin:0;padding:0;min-height:34px}.titulo-banco-v317 .logo-sof-v317{display:none}.titulo-banco-v317 h2{font-size:13px;margin:0}.titulo-banco-v317 span{font-size:9px}.sec-banco-v317+ .sec-banco-v317{margin-top:16px}@media print{.acoes{display:none}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}.sec-banco-v317{break-before:auto}.titulo-banco-v317{break-after:avoid}}</style></head><body><div class="acoes"><button onclick="print()">🖨 Imprimir / Salvar PDF</button></div>${cabecalhoLogosBancariosV317(formatoV317)}<h1>Sofisticatto Cosméticos — RELATÓRIO BANCÁRIO COMPLETO</h1><p class="sub">${formatoV317==='separado'?'Bancos organizados em seções':'Bancos misturados em ordem crescente de vencimento'} • Sem duplicidade • Consulta somente leitura<br><b>${esc(periodoV316)}</b></p><div class="kpis"><div class="kpi">Total geral<b>${lista.length} título(s) • ${moeda(total)}</b></div><div class="kpi">Banco do Brasil<b>${qtdBanco('bb')} • ${moeda(totalBanco('bb'))}</b></div><div class="kpi">Bradesco<b>${qtdBanco('bradesco')} • ${moeda(totalBanco('bradesco'))}</b></div><div class="kpi">Vencidos<b>${vencidos.length} • ${moeda(vencidos.reduce((a,x)=>a+Number(x.valor||0),0))}</b></div><div class="kpi">A vencer / Em aberto<b>${abertos.length} • ${moeda(abertos.reduce((a,x)=>a+Number(x.valor||0),0))}</b></div></div>${corpoV317}<div class="rod"><span>Gerado em ${new Date().toLocaleString('pt-BR')}</span><span>Total geral: <b>${moeda(total)}</b></span></div></body></html>`);w.document.close();if(fimLoading)fimLoading();
}
// Compatibilidade V313
function imprimirRelatorioBancarioCompletoV313(){return imprimirRelatorioBancarioCompletoV314();}



// V307 — conciliação segura de múltiplos retornos Bradesco CNAB 400.
// V367 — Consulta automática de carteira Bradesco sem upload .RET e sem alteração de títulos.
async function consultarCarteiraBradescoV367(){
  const btn=document.getElementById('btnConsultaAutomaticaBradescoV367');
  if(btn?.disabled)return;
  if(btn){btn.disabled=true;btn.textContent='🏦 Consultando Bradesco…';}
  try{
    const resp=await bradescoReqProducao('listar-pendencias-carteira',{});
    if(resp?.ok===false)throw new Error(resp?.mensagem||'Consulta recusada pelo Bradesco');
    const titulos=Array.isArray(resp?.titulos)?resp.titulos:[];
    const local=await banco.from('cobrancas_bancarias').select('*').eq('banco','bradesco').order('created_at',{ascending:false}).limit(5000);
    if(local.error)throw local.error;
    const normal=v=>String(v??'').replace(/\D/g,'').replace(/^0+/,'');
    const idx=new Map();
    for(const x of local.data||[]){const k=normal(x.nosso_numero);if(!k)continue;const arr=idx.get(k)||[];arr.push(x);idx.set(k,arr);}
    const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    let portal=0,externos=0,ambiguos=0;
    const rows=titulos.map(t=>{const nn=normal(t.nosso_numero),matches=idx.get(nn)||[];let origem='Banco (externo)';if(matches.length===1){origem='Portal';portal++;}else if(matches.length>1){origem='Conferir vínculo';ambiguos++;}else externos++;
      return `<tr><td>${esc(t.cliente||'—')}</td><td>${esc(t.seu_numero||'—')}</td><td>${esc(t.nosso_numero||'—')}</td><td>${esc(t.vencimento||'—')}</td><td>${moeda(t.valor)}</td><td>${esc(t.status_banco||t.status||'Não informado')}</td><td>${esc(origem)}</td></tr>`;}).join('');
    const w=window.open('','_blank');if(!w)throw new Error('Permita pop-ups para abrir o relatório.');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Consulta automática Bradesco</title><style>body{font:12px Arial;margin:20px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:7px;text-align:left}th{background:#eee}p{line-height:1.5}.alerta{padding:12px;background:#fff8e1;border-left:4px solid #d99b00}@media print{button{display:none}}</style></head><body><h1>Sofisticatto — Consulta automática Bradesco</h1><p><b>${titulos.length}</b> título(s) retornado(s) • ${portal} associado(s) ao Portal • ${externos} externo(s) • ${ambiguos} vínculo(s) ambíguo(s)</p><p class="alerta"><b>Consulta somente leitura.</b> Este relatório utiliza o recurso de pendências já integrado. Não comprova a inexistência de títulos pagos, cancelados ou baixados que deixaram a carteira de pendências. Nenhum boleto foi criado ou alterado. A consulta automática de liquidações históricas depende de recurso bancário adicional.</p><button onclick="print()">🖨 Imprimir</button><table><thead><tr><th>Cliente</th><th>Documento</th><th>Nosso Número</th><th>Vencimento</th><th>Valor</th><th>Status informado pelo banco</th><th>Origem</th></tr></thead><tbody>${rows||'<tr><td colspan="7">Nenhum título retornado.</td></tr>'}</tbody></table></body></html>`);w.document.close();
  }catch(e){alert('Falha na consulta automática do Bradesco.\n\n'+(e.message||e));}
  finally{if(btn){btn.disabled=false;btn.textContent='🏦 Consultar Bradesco automaticamente';}}
}
// Alteração isolada: somente o importador de retorno. Os arquivos continuam locais no navegador.
function abrirRetornoBradescoV301(){
  const i=document.getElementById('cobRetornoBradescoV301');
  if(!i)return alert('Seletor do retorno Bradesco não encontrado.');
  i.value=''; i.click();
}
function brRetFatV307(l,a,b){return String(l||'').slice(a-1,b).trim();}
function brRetNumV307(v){const n=Number(String(v||'').replace(/\D/g,''));return Number.isFinite(n)?n/100:0;}
function brRetDataV307(v){
  const s=String(v||'').replace(/\D/g,''); if(s.length!==6||/^0+$/.test(s))return '';
  const d=s.slice(0,2),m=s.slice(2,4),y=Number(s.slice(4,6)); return `${y>=70?'19':'20'}${String(y).padStart(2,'0')}-${m}-${d}`;
}
function brRetNossoV307(v){return String(v||'').replace(/\D/g,'').replace(/^0+/,'');}
function brRetOcorrenciaV307(c){
  const m={
    '02':['Entrada confirmada','info'],'03':['Entrada rejeitada','info'],'06':['Liquidação','pago'],
    '09':['Baixa','info'],'10':['Baixa solicitada (aguardar confirmação bancária)','info'],'11':['Títulos em carteira','info'],
    '12':['Abatimento concedido','info'],'13':['Abatimento cancelado','info'],'14':['Vencimento alterado','info'],
    '15':['Liquidação em cartório','pago'],'17':['Liquidação após baixa','pago'],'19':['Confirmação instrução protesto','info'],
    '20':['Confirmação sustação protesto','info'],'21':['Acerto do depositário','info'],'22':['Título com pagamento cancelado','info'],
    '23':['Entrada do título em cartório','info'],'24':['Entrada rejeitada por CEP irregular','info'],'27':['Baixa rejeitada','info'],
    '28':['Débito de tarifas/custas','info'],'30':['Alteração de outros dados rejeitada','info'],'32':['Instrução rejeitada','info']
  }; return m[String(c||'').padStart(2,'0')]||[`Ocorrência ${c||'—'}`,'info'];
}
function brRetParse400V307(linha,arquivo){
  if(String(linha||'').length!==400||String(linha)[0]!=='1')return null;
  // Layout Cobrança Bradesco 400: posições fixas do registro detalhe tipo 1.
  const codigo=brRetFatV307(linha,109,110), oc=brRetOcorrenciaV307(codigo);
  return {arquivo,codigo_ocorrencia:codigo,ocorrencia:oc[0],acao:oc[1],
    nosso_numero:brRetFatV307(linha,71,82),nosso_chave:brRetNossoV307(brRetFatV307(linha,71,82)),
    numero_documento:brRetFatV307(linha,117,126),data_ocorrencia:brRetDataV307(brRetFatV307(linha,111,116)),
    vencimento:brRetDataV307(brRetFatV307(linha,147,152)),valor_titulo:brRetNumV307(brRetFatV307(linha,153,165)),
    valor_pago:brRetNumV307(brRetFatV307(linha,254,266)),data_credito:brRetDataV307(brRetFatV307(linha,296,301)),linha};
}
function brRetChaveMovV307(x){return [x.nosso_chave,x.codigo_ocorrencia,x.data_ocorrencia,Number(x.valor_pago||0).toFixed(2),Number(x.valor_titulo||0).toFixed(2)].join('|');}
async function lerRetornoBradescoV301(input){
  const arquivos=Array.from(input?.files||[]); if(!arquivos.length)return;
  try{
    const resumoArquivos=[],movMap=new Map(); let totalRegistros=0,totalIrregulares=0,qtd400=0,qtd240=0,qtdOutro=0,detalhes400=0;
    for(const arq of arquivos){
      const texto=await arq.text(),linhas=texto.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.length);
      if(!linhas.length){resumoArquivos.push({nome:arq.name,linhas:0,tam:0,layout:'vazio',irreg:0});continue;}
      const tamanhos={};for(const l of linhas)tamanhos[l.length]=(tamanhos[l.length]||0)+1;
      const predominante=Object.entries(tamanhos).sort((a,b)=>b[1]-a[1])[0],tam=Number(predominante?.[0]||0),layout=tam===400?'CNAB 400':tam===240?'CNAB 240':'layout não identificado';
      if(tam===400)qtd400++;else if(tam===240)qtd240++;else qtdOutro++;
      const irreg=linhas.filter(l=>l.length!==tam).length;totalIrregulares+=irreg;totalRegistros+=linhas.length;resumoArquivos.push({nome:arq.name,linhas:linhas.length,tam,layout,irreg});
      if(tam===400)for(const linha of linhas){const x=brRetParse400V307(linha,arq.name);if(!x)continue;detalhes400++;const k=brRetChaveMovV307(x);if(!movMap.has(k))movMap.set(k,x);}
    }
    const movs=[...movMap.values()],duplicados=Math.max(0,detalhes400-movs.length);
    // Cruza SOMENTE com boletos Bradesco já existentes; não cria registros externos.
    const q=await banco.from('cobrancas_bancarias').select('*').eq('banco','bradesco').order('created_at',{ascending:false}).limit(5000);
    if(q.error)throw q.error; const locais=q.data||[];
    const idx=new Map();for(const b of locais){const k=brRetNossoV307(b.nosso_numero||'');if(k&&!idx.has(k))idx.set(k,b);}
    for(const x of movs){x.portal=idx.get(x.nosso_chave)||null;x.encontrado=!!x.portal;x.status_atual=x.portal?.status||'';}
    // V366: consulta somente leitura da carteira bancária já existente no Histórico.
    // A consulta de pendências não inclui necessariamente títulos liquidados.
    let consultaBancoErro='';let carteiraBanco=[];
    try{
      const resp=await bradescoReqProducao('listar-pendencias-carteira',{});
      carteiraBanco=Array.isArray(resp?.titulos)?resp.titulos:[];
    }catch(e){consultaBancoErro=String(e?.message||e);}
    const idxBanco=new Map();
    for(const t of carteiraBanco){
      const chave=brRetNossoV307(t.nosso_numero);
      if(chave){const a=idxBanco.get(chave)||[];a.push(t);idxBanco.set(chave,a);}
    }
    for(const x of movs){
      if(x.encontrado)continue;
      const candidatos=idxBanco.get(x.nosso_chave)||[];
      // Não associar números repetidos/ambíguos. Sem escrita no Supabase.
      if(candidatos.length===1){x.banco_externo=candidatos[0];x.encontrado_banco=true;}
      else if(candidatos.length>1)x.ambiguo_banco=true;
    }
    const encontrados=movs.filter(x=>x.encontrado),nao=movs.filter(x=>!x.encontrado),pagos=movs.filter(x=>x.acao==='pago'),baixados=movs.filter(x=>x.acao==='cancelado');
    const encontradosBanco=movs.filter(x=>x.encontrado_banco);

    window.retornoBradescoDiagnosticoV301={versao:'V307',arquivos:resumoArquivos,quantidade_arquivos:arquivos.length,registros_lidos:totalRegistros,movimentos_detalhe:detalhes400,movimentos_unicos:movs.length,registros_duplicados_ignorados:duplicados,linhas_irregulares:totalIrregulares,movimentos:movs};
    mostrarPreviaRetornoBradescoV307({arquivos,resumoArquivos,movs,encontrados,nao,pagos,baixados,duplicados,totalRegistros,totalIrregulares,qtd400,qtd240,qtdOutro,encontradosBanco,consultaBancoErro,carteiraBancoQtd:carteiraBanco.length});
  }catch(e){alert('Não foi possível ler os arquivos de retorno Bradesco.\n\n'+(e.message||e));}
  finally{if(input)input.value='';}
}
function mostrarPreviaRetornoBradescoV307(d){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),fd=v=>v?String(v).split('-').reverse().join('/'):'—';
  const rows=d.movs.map(x=>`<tr><td>${esc(x.arquivo)}</td><td>${esc(x.nosso_numero||'—')}</td><td>${esc(x.numero_documento||'—')}</td><td>${esc(x.codigo_ocorrencia)}</td><td><b>${esc(x.ocorrencia)}</b></td><td>${fd(x.data_ocorrencia)}</td><td style="text-align:right">${moeda(x.valor_pago||x.valor_titulo)}</td><td>${x.encontrado?'✅ Portal':x.encontrado_banco?'🏦 Banco (somente leitura)':x.ambiguo_banco?'⚠️ Ambíguo':'⚠️ Não encontrado'}</td><td>${esc(x.status_atual||'—')}</td></tr>`).join('');
  const w=window.open('','_blank');if(!w)return alert('Libere pop-ups para abrir a prévia do retorno Bradesco.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Prévia retorno Bradesco</title><style>body{font:12px Arial;margin:18px}h1{font-size:20px}.cards{display:flex;gap:8px;flex-wrap:wrap}.c{border:1px solid #ccc;border-radius:8px;padding:8px 12px}.av{background:#fff8e1;padding:10px;border-left:4px solid #f9a825;margin:12px 0}table{width:100%;border-collapse:collapse;font-size:10px}th,td{padding:5px;border-bottom:1px solid #ddd;text-align:left}th{background:#eee;position:sticky;top:0}.ok{background:#1976d2;color:#fff;border:0;border-radius:6px;padding:10px 14px;font-weight:bold;cursor:pointer}.sec{background:#eee;border:0;border-radius:6px;padding:10px 14px;cursor:pointer}@media print{button{display:none}}</style></head><body><h1>Sofisticatto — Prévia do retorno Bradesco</h1><div class="cards"><div class="c"><b>${d.arquivos.length}</b><br>arquivos</div><div class="c"><b>${d.movs.length}</b><br>movimentações únicas</div><div class="c"><b>${d.duplicados}</b><br>duplicadas ignoradas</div><div class="c"><b>${d.encontrados.length}</b><br>encontradas no portal</div><div class="c"><b>${d.nao.length}</b><br>não encontradas</div><div class="c"><b>${d.pagos.length}</b><br>liquidações</div><div class="c"><b>${d.baixados.length}</b><br>baixas</div></div><div class="av"><b>V366 — Consulta bancária:</b> ${d.encontradosBanco?.length||0} movimento(s) associado(s) à carteira de pendências do Bradesco (somente leitura); ${d.carteiraBancoQtd||0} título(s) consultado(s). ${d.consultaBancoErro?"Consulta indisponível: "+esc(d.consultaBancoErro)+". ":""}Títulos pagos podem não constar da consulta de pendências. <b>Nenhuma alteração foi feita ainda.</b> O botão Aplicar atualizações seguras só atualiza títulos já encontrados pelo Nosso Número. Não cria boletos e não salva os arquivos RET.</div><p><button class="ok" onclick="opener.aplicarRetornoBradescoV307();this.disabled=true;this.textContent='Processando…'">✅ Aplicar atualizações seguras</button> <button class="sec" onclick="print()">🖨 Imprimir prévia</button></p><table><thead><tr><th>Arquivo</th><th>Nosso Número</th><th>Documento</th><th>Cód.</th><th>Ocorrência</th><th>Data</th><th>Valor</th><th>Portal</th><th>Status atual</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);w.document.close();
}
async function aplicarRetornoBradescoV307(){
  const d=window.retornoBradescoDiagnosticoV301,movs=d?.movimentos||[];if(!movs.length)return alert('Importe os arquivos de retorno Bradesco primeiro.');
  const aplicaveis=movs.filter(x=>x.encontrado&&(x.acao==='pago'||x.acao==='cancelado'));
  if(!aplicaveis.length)return alert('Nenhuma liquidação/baixa encontrada para títulos existentes no Portal. Nenhum registro foi alterado.');
  if(!confirm(`Foram encontradas ${aplicaveis.length} atualização(ões) seguras em títulos Bradesco existentes.\n\nAplicar agora?`))return;
  let ok=0,iguais=0,erros=0;
  for(const x of aplicaveis){
    const novo=x.acao==='pago'?'pago':'cancelado',reg=x.portal;if(String(reg.status||'')===novo){iguais++;continue;}
    const upd={status:novo,atualizado_em:new Date().toISOString()};
    // Somente campos que já existem no projeto são alterados. Nenhum arquivo RET é persistido.
    const r=await banco.from('cobrancas_bancarias').update(upd).eq('id',reg.id).eq('banco','bradesco');if(r.error)erros++;else ok++;
  }
  alert(`Retorno Bradesco processado.\n\nAtualizados: ${ok}\nJá estavam corretos: ${iguais}\nErros: ${erros}\n\nOs arquivos RET não foram salvos no Supabase.`);await carregarCobrancasBancarias();
}

// V290 — Relatórios bancários separados por banco, sempre em ordem de vencimento.
function limparFiltroVencimentoV290(){
  const a=document.getElementById('cobDataVencIni'),b=document.getElementById('cobDataVencFim');
  if(a)a.value=''; if(b)b.value=''; renderHistoricoCobrancas();
}
// V304 — correção isolada do relatório BB. Não altera status, sincronização,
// emissão, etiquetas ou qualquer outro módulo. Se o próprio BB já registrou o
// título como baixado (estado 7 / detalhe Baixado), o relatório respeita esse
// estado mesmo que o campo local `status` ainda esteja como aberto.
function statusEfetivoRelatorioBancoV304(x){
  const bancoCod=codigoBancoCobranca(x?.banco_nome||x?.banco||'');
  if(bancoCod==='bb'){
    const estado=Number(x?.bb_codigo_estado||0);
    const detalhe=String(x?.bb_status_detalhe||'').toLowerCase();
    if(estado===7 || /baixad|cancelad/.test(detalhe)) return 'cancelado';
    if([6,10,11,12,16].includes(estado) || /liquidad|pago/.test(detalhe)) return 'pago';
  }
  return String(x?.status||'');
}
function statusRelatorioBancoV290(x){
  const statusEfetivo=statusEfetivoRelatorioBancoV304(x);
  const base=(statusEfetivo==='cancelado'&&codigoBancoCobranca(x?.banco_nome||x?.banco||'')==='bb'&&Number(x?.bb_codigo_estado)===7)?'Baixado no BB':({aberto:'Em aberto',vencido:'Vencido',pago:'Pago',cancelado:'Cancelado/Baixado',pendente_integracao:'Pendente integração'}[statusEfetivo]||cobStatus(statusEfetivo));
  const bancoCod=codigoBancoCobranca(x?.banco_nome||x?.banco||'');
  const cancelado=statusEfetivo==='cancelado';
  const desc=!cancelado && (bancoCod==='bb'?!!x?.bb_descontado:!!x?.bradesco_descontado);
  const parcial=!cancelado && bancoCod==='bb'&&[18,19].includes(Number(x?.bb_codigo_estado));
  return [base,desc?'Descontado':'',parcial?'Pagamento parcial':''].filter(Boolean).join(' / ');
}
function imprimirRelatorioBancoV290(bancoCod){
  bancoCod=bancoCod==='bradesco'?'bradesco':'bb';
  const bancoNome=bancoCod==='bb'?'BANCO DO BRASIL':'BRADESCO';
  // V305 — correção isolada do filtro do Relatório BB.
  // O filtro precisa considerar o status efetivo do BB (V304), e não o status local antigo.
  // Bradesco e os demais módulos continuam usando exatamente o fluxo anterior.
  let baseRelatorio;
  if(bancoCod==='bb'){
    const fs=statusSelecionadosV294();
    const di=document.getElementById('cobDataEmissaoIni')?.value||'', df=document.getElementById('cobDataEmissaoFim')?.value||'';
    const vi=document.getElementById('cobDataVencIni')?.value||'', vf=document.getElementById('cobDataVencFim')?.value||'';
    baseRelatorio=(cobrancasBancarias||[]).filter(x=>{
      if(usuarioEhCobrancaV293() && !cobrancaJaEmitidaV293(x)) return false;
      if(codigoBancoCobranca(x?.banco_nome||x?.banco||'')!=='bb') return false;
      const de=dataEmissaoCobrancaV177(x), ve=String(x?.vencimento||'').slice(0,10);
      if(!correspondeBuscaBancariaV419(x)) return false;
      if((di&&de<di)||(df&&de>df)||(vi&&ve<vi)||(vf&&ve>vf)) return false;
      if(!fs.length) return true;
      const st=statusEfetivoRelatorioBancoV304(x);
      const desc=st!=='cancelado'&&!!x?.bb_descontado;
      const parcial=st!=='cancelado'&&[18,19].includes(Number(x?.bb_codigo_estado));
      return fs.some(f=>f===st||(f==='descontado'&&desc)||(f==='parcial'&&parcial));
    });
  }else{
    baseRelatorio=cobrancasFiltradasHistoricoV178().filter(x=>codigoBancoCobranca(x?.banco_nome||x?.banco||'')===bancoCod);
  }
  const lista=baseRelatorio.sort((a,b)=>{
    const va=String(a?.vencimento||'9999-12-31'),vb=String(b?.vencimento||'9999-12-31');
    return va.localeCompare(vb)||String(a?.cliente_nome||'').localeCompare(String(b?.cliente_nome||''),'pt-BR',{sensitivity:'base'})||Number(a?.parcela_numero||1)-Number(b?.parcela_numero||1);
  });
  if(!lista.length)return alert(`Nenhum título do ${bancoNome} encontrado com os filtros atuais.`);
  const fmtData=v=>{if(!v)return '—';const d=String(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?new Date(d+'T12:00:00').toLocaleDateString('pt-BR'):'—';};
  const esc=v=>String(v??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]));
  const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const statusEfetivo=x=>bancoCod==='bb'?statusEfetivoRelatorioBancoV304(x):String(x?.status||'');
  const abertos=lista.filter(x=>statusEfetivo(x)==='aberto'), vencidos=lista.filter(x=>statusEfetivo(x)==='vencido'), pagos=lista.filter(x=>statusEfetivo(x)==='pago'), cancelados=lista.filter(x=>statusEfetivo(x)==='cancelado');
  const descontados=lista.filter(x=>statusEfetivo(x)!=='cancelado' && (bancoCod==='bb'?x.bb_descontado:x.bradesco_descontado));
  const total=lista.reduce((a,x)=>a+Number(x.valor||0),0);
  const filtros=[];
  const ei=document.getElementById('cobDataEmissaoIni')?.value,ef=document.getElementById('cobDataEmissaoFim')?.value,vi=document.getElementById('cobDataVencIni')?.value,vf=document.getElementById('cobDataVencFim')?.value;
  const sts=statusSelecionadosV294(),busca=document.getElementById('cobBuscaHistorico')?.value||'';
  if(ei||ef)filtros.push(`Emissão: ${fmtData(ei)} a ${fmtData(ef)}`); if(vi||vf)filtros.push(`Vencimento: ${fmtData(vi)} a ${fmtData(vf)}`); if(sts.length)filtros.push(`Status: ${sts.map(statusLabelV294).join(', ')}`); if(busca)filtros.push(`Busca: ${esc(busca)}`);
  const linhas=lista.map(x=>`<tr><td>${fmtData(x.vencimento)}</td><td class="status">${esc(statusRelatorioBancoV290(x))}</td><td>${esc(x.cliente_nome||'—')}</td><td>${esc(x.cpf_cnpj||'—')}</td><td>${esc(referenciaParcelaCobrancaV470(x))}</td><td>${esc((x.parcela_numero||1)+'/'+(x.parcela_total||1))}</td><td>${esc(x.nosso_numero||'—')}</td><td class="valor">${moeda(x.valor)}</td></tr>`).join('');
  const w=window.open('','_blank'); if(!w)return alert('O navegador bloqueou a janela do relatório. Libere pop-ups para este site e tente novamente.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Relatório ${bancoNome}</title><style>@page{size:A4 landscape;margin:9mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;font-size:9px}.acoes{margin:0 0 8px}.acoes button{padding:8px 14px;font-weight:700}.cab{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #333;padding-bottom:7px;margin-bottom:8px}.cab h1{font-size:17px;margin:0}.cab h2{font-size:12px;margin:3px 0 0}.meta{text-align:right;font-size:8px}.filtros{border:1px solid #bbb;padding:5px 7px;margin-bottom:7px}.kpis{display:flex;gap:6px;margin-bottom:8px}.kpi{border:1px solid #bbb;padding:5px 7px;flex:1}.kpi b{display:block;font-size:11px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border-bottom:1px solid #bbb;padding:4px 3px;vertical-align:top;overflow-wrap:anywhere}th{background:#eee;border-top:1px solid #888;text-align:left}th:nth-child(1){width:9%}th:nth-child(2){width:14%}th:nth-child(3){width:22%}th:nth-child(4){width:14%}th:nth-child(5){width:8%}th:nth-child(6){width:7%}th:nth-child(7){width:15%}th:nth-child(8){width:11%}.valor{text-align:right;white-space:nowrap}.status{font-weight:700}.rodape{margin-top:8px;border-top:2px solid #333;padding-top:6px;display:flex;justify-content:space-between;font-size:8px}@media print{.acoes{display:none}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}}</style></head><body><div class="acoes"><button onclick="window.print()">🖨 Imprimir / Salvar PDF</button></div><div class="cab"><div><h1>Sofisticatto Cosméticos</h1><h2>RELATÓRIO DE TÍTULOS — ${bancoNome}</h2></div><div class="meta">Gerado em ${new Date().toLocaleString('pt-BR')}<br>Ordenação: vencimento crescente</div></div><div class="filtros"><b>Filtros:</b> ${filtros.length?filtros.join(' • '):'Todos os títulos deste banco'}</div><div class="kpis"><div class="kpi">Títulos<b>${lista.length}</b></div><div class="kpi">Em aberto<b>${abertos.length}</b></div><div class="kpi">Vencidos<b>${vencidos.length}</b></div><div class="kpi">Pagos<b>${pagos.length}</b></div><div class="kpi">Descontados<b>${descontados.length}</b></div><div class="kpi">Cancelados/Baixados<b>${cancelados.length}</b></div><div class="kpi">Valor total<b>${moeda(total)}</b></div></div><table><thead><tr><th>Vencimento</th><th>Status</th><th>Cliente</th><th>CPF/CNPJ</th><th>NF</th><th>Parcela</th><th>Nosso Número</th><th>Valor</th></tr></thead><tbody>${linhas}</tbody></table><div class="rodape"><span>${bancoNome} • ${lista.length} título(s)</span><span>Valor total: <b>${moeda(total)}</b></span></div></body></html>`);
  w.document.close();
}


/* V470 — Identificação visual da parcela e do título bancário.
   Não modifica NF, Nosso Número ou qualquer registro persistido. */
function referenciaParcelaCobrancaV470(x){
  const original=String(x?.numero_nf||'').trim();
  if(!original)return '—';
  // V537: parcela única comprovada não recebe sufixo artificial.
  // Preservar referências legadas já gravadas e não deduzir total pela lista filtrada.
  if(/-\d{2,3}$/.test(original))return original;
  const parcela=Number(x?.parcela_numero),total=Number(x?.parcela_total);
  if(total===1&&(!Number.isInteger(parcela)||parcela<=1))return original;
  const numero=Number.isInteger(parcela)&&parcela>0&&parcela<=999?parcela:null;
  if(numero===null)return original;
  if(total>1||numero>1)return original+'-'+String(numero).padStart(2,'0');
  // Total desconhecido: só exibir sufixo quando a própria referência o confirma.
  const ref=String(x?.referencia||'').trim().replace(/^BRADESCO-/i,'');
  const seu=String(x?.seu_numero||'').trim();
  const esperado=original+'-'+String(numero).padStart(2,'0');
  return ref===esperado||seu===esperado?esperado:original;
}
function chaveMesmoBoletoComercialV470(x){
  const original=String(x?.numero_nf||'').trim().toUpperCase().replace(/-\d{2,3}$/,'');
  if(!original)return '';
  const pSuf=String(x?.numero_nf||'').match(/-(\d{2,3})$/);
  const parcela=Number(x?.parcela_numero)||Number(pSuf?.[1])||1;
  const cliente=String(x?.cliente_id||x?.cpf_cnpj||x?.cliente_nome||'').trim().toUpperCase();
  return [String(x?.banco||'').trim().toLowerCase(),cliente,original,parcela].join('|');
}
function mapearBoletosPorParcelaV470(lista){
  const grupos=new Map();
  for(const x of lista||[]){
    const chave=chaveMesmoBoletoComercialV470(x);
    const nosso=String(x?.nosso_numero||x?.banco_nosso_numero||'').trim();
    if(!chave||!nosso)continue;
    if(!grupos.has(chave))grupos.set(chave,new Set());
    grupos.get(chave).add(nosso);
  }
  return grupos;
}
function statusVisualCobrancaV470(x){
  if(String(x?.banco||'').toLowerCase()==='bb' &&
      x?.status==='cancelado' && Number(x?.bb_codigo_estado)===7){
    return 'Baixado no BB';
  }
  return cobStatus(x?.status);
}
function dataCreditoBancoValidaV470(data){
  const dataIso=String(data||'').slice(0,10);
  if(!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(dataIso))return false;
  const d=new Date(dataIso+'T12:00:00Z');
  return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===dataIso;
}

function renderHistoricoCobrancas(){
  if(document.getElementById('conferencia627')?.open)conferirHistoricoV627();
  const tb=document.getElementById('cobHistoricoTabela'); if(!tb)return;
  const lista=cobrancasFiltradasHistoricoV178();
  const boletosPorParcela=mapearBoletosPorParcelaV470(cobrancasBancarias||[]);
  Analise633.resumo(lista);
  tb.innerHTML=lista.length?lista.map(x=>{
    const emitido=['aberto','pago','vencido'].includes(x.status)&&x.banco==='bb'&&x.nosso_numero;
    const bradescoEmitido=['aberto','pago','vencido'].includes(x.status)&&x.banco==='bradesco'&&x.linha_digitavel;
    const nossoNumeroVisivel=String(x.nosso_numero||x.banco_nosso_numero||'').trim();
    const quantidadeTitulos=boletosPorParcela.get(chaveMesmoBoletoComercialV470(x))?.size||0;
    const nfVisual='<strong>'+escaparHtmlEmail(referenciaParcelaCobrancaV470(x))+'</strong>'+
      (nossoNumeroVisivel?'<small style="display:block;color:#625b78;font-size:11px;white-space:normal;overflow-wrap:anywhere">Nosso Nº: '+escaparHtmlEmail(nossoNumeroVisivel)+'</small>':'')+
      (quantidadeTitulos>1?'<small style="display:block;color:#915700;font-size:11px" title="Boletos distintos registrados para a mesma NF e parcela; confira pelo Nosso Número">⚠ '+quantidadeTitulos+' boletos para esta parcela</small>':'');
    const creditoValido=dataCreditoBancoValidaV470(x.bb_data_credito);
    const creditoHtml=creditoValido?'<div class="bb-status-meta">Crédito: '+new Date(String(x.bb_data_credito).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR')+
      (x.bb_valor_pago!=null&&Number(x.bb_valor_pago)>0?' • Pago '+cobMoeda(x.bb_valor_pago):'')+'</div>':'';
    const acoes=bradescoEmitido
      ?`<button class="btn azul" onclick="abrirBoletoBradescoRegistro('${x.id}')">🖨 Visualizar boleto</button> <button class="btn" style="background:#7b3f9e;color:#fff" onclick="abrirSegundaViaBradescoHistoricoV400('${x.id}')">📅 2ª via atualizada</button> <button class="btn verde" onclick="imprimirPedidoBradescoV264('${x.id}')">📄 Imprimir pedido</button> <button class="btn" style="background:#c62828;color:#fff;" data-verifica-bradesco="${x.id}" onclick="verificarStatusBradescoV277('${x.id}')">🔄 Verificar Bradesco</button> <button class="btn" onclick="abrirBaixaSubstituicaoV352('${x.id}')">🔁 Baixar / substituir</button>`
      :(x.banco==='bradesco'&&x.status==='pendente_integracao'
        ?`<button class="btn vermelho" onclick="verificarConciliarTituloBradescoV271('${x.id}')">🔎 Verificar Bradesco</button> <button class="btn azul" onclick="editarCobrancaBancaria('${x.id}')">Editar</button>`
        :(emitido
      ?`<button class="btn azul" onclick="abrirImpressaoNormalBbRegistro('${x.id}')">🖨 Impressão Normal</button> <button class="btn verde" onclick="abrirBoletoOficialBbRegistro('${x.id}')">🏦 2ª via BB</button> <button class="btn" style="background:#1565c0;color:#fff" data-verifica-bb="${x.id}" onclick="verificarStatusBbV380('${x.id}')">🔄 Verificar BB</button> <button class="btn" onclick="abrirBaixaSubstituicaoV352('${x.id}')">🔁 Baixar / substituir</button>`
        :(x.banco==='bb'&&x.status==='pendente_integracao'
          ?`<button class="btn verde" onclick="verificarConciliarTituloBb('${x.id}')">🔎 Verificar no BB</button> <button class="btn azul" onclick="editarCobrancaBancaria('${x.id}')">Editar</button>`
          :`<button class="btn azul" onclick="editarCobrancaBancaria('${x.id}')">Editar</button> <button class="btn vermelho" onclick="cancelarCobrancaBancaria('${x.id}')">Cancelar</button>`)));
    return `<tr><td>${escaparHtmlEmail(x.cliente_nome||'')}</td><td>${nfVisual}</td><td>${x.banco==='bb'?'Banco do Brasil':'Bradesco'}</td><td>${cobMoeda(x.valor)}</td><td>${dataEmissaoCobrancaV177(x)?new Date(dataEmissaoCobrancaV177(x)+'T12:00:00').toLocaleDateString('pt-BR'):'—'}</td><td>${x.vencimento?new Date(x.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'}</td><td><span class="cobranca-status-tag ${x.status}">${((x.status==='aberto'||x.status==='vencido')&&dataVencidaV314(x.vencimento))?'Vencido / Em aberto':statusVisualCobrancaV470(x)}</span> ${bbStatusExtraHtml(x)} ${bradescoStatusExtraHtml(x)}${creditoHtml}${encargosPagosV632(x)?`<div class="bb-status-meta">${escaparHtmlEmail(encargosPagosV632(x))}</div>`:''}${pagamentoSalvoV627(x)?`<div class="bb-status-meta">Pagamento: ${new Date(pagamentoSalvoV627(x)+'T12:00:00').toLocaleDateString('pt-BR')}${x.bradesco_valor_pago!=null?' • Pago '+cobMoeda(x.bradesco_valor_pago):''}</div>`:''}</td><td>${acoes}</td></tr>`;
  }).join(''):'<tr><td colspan="8">Nenhuma cobrança encontrada.</td></tr>';
}


// V264 — impressão agrupada por CLIENTE + PEDIDO/NF.
// Cada parcela continua em uma página A4, mas todas as parcelas do mesmo pedido
// são abertas em uma única janela de impressão. Pedidos diferentes nunca são misturados.
function registrosPedidoBradescoV264(id){
  const base=(cobrancasBancarias||[]).find(r=>String(r.id)===String(id));
  if(!base)return [];
  const nf=String(base.numero_nf||'').replace(/\s+/g,'').toUpperCase();
  const cli=String(base.cliente_id||base.cpf_cnpj||base.cliente_nome||'').replace(/\s+/g,'').toUpperCase();
  return (cobrancasBancarias||[]).filter(r=>{
    if(codigoBancoCobranca(r.banco)!=='bradesco'||!['aberto','pago','vencido'].includes(String(r.status||'')))return false;
    const rnf=String(r.numero_nf||'').replace(/\s+/g,'').toUpperCase();
    const rcli=String(r.cliente_id||r.cpf_cnpj||r.cliente_nome||'').replace(/\s+/g,'').toUpperCase();
    return rnf===nf&&rcli===cli;
  }).sort((a,b)=>Number(a.parcela_numero||0)-Number(b.parcela_numero||0)||String(a.vencimento||'').localeCompare(String(b.vencimento||'')));
}
function capturarHtmlBoletoBradescoV264(id){
  let html='';
  const originalOpen=window.open, originalAlert=window.alert;
  try{
    window.alert=()=>{};
    window.open=()=>({document:{write:t=>{html+=String(t||'')},close:()=>{}},focus:()=>{}});
    abrirBoletoBradescoRegistro(id);
  }finally{window.open=originalOpen;window.alert=originalAlert;}
  return html;
}
function imprimirPedidoBradescoV264(id){
  const regs=registrosPedidoBradescoV264(id);
  if(!regs.length)return alert('Nenhum boleto Bradesco emitido foi encontrado para este pedido.');
  const partes=[];let css='';
  for(const r of regs){
    const html=capturarHtmlBoletoBradescoV264(r.id);if(!html)continue;
    const doc=new DOMParser().parseFromString(html,'text/html');
    if(!css)css=Array.from(doc.querySelectorAll('style')).map(x=>x.textContent||'').join('\n');
    const main=doc.querySelector('main.boleto-page');if(!main)continue;
    // Cada página recebe o código de barras correspondente à própria parcela.
    const linha=String(r.linha_digitavel||'');
    const barras=String(r.codigo_barras||'').replace(/\D/g,'').length===44?String(r.codigo_barras).replace(/\D/g,''):bradescoCodigoBarras44DaLinha(linha);
    main.querySelectorAll('.barcode').forEach(el=>el.setAttribute('data-barcode',barras));
    partes.push(main.outerHTML);
  }
  if(!partes.length)return alert('Não foi possível montar os boletos deste pedido. Nenhuma nova emissão foi feita.');
  const base=regs[0], nf=String(base.numero_nf||'PEDIDO');
  const w=window.open('','_blank');if(!w)return alert('Libere pop-ups para imprimir os boletos deste pedido.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Boletos Bradesco - ${nf}</title><style>${css}\n@media print{.pedido-acoes{display:none!important}.boleto-page{break-after:page!important;page-break-after:always!important}.boleto-page:last-of-type{break-after:auto!important;page-break-after:auto!important}}</style><script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script></head><body><div class="pedido-acoes" style="max-width:195mm;margin:4mm auto;padding:8px"><b>${regs.length} boleto(s) do pedido ${nf}</b> — cada parcela ficará em uma página A4. <button onclick="window.print()">🖨 Imprimir / Salvar PDF único</button></div>${partes.join('')}<script>window.onload=function(){document.querySelectorAll('.barcode[data-barcode]').forEach(function(el){try{JsBarcode(el,el.getAttribute('data-barcode'),{format:'ITF',displayValue:false,height:48,width:1.25,margin:0})}catch(e){console.error(e)}})}<\/script></body></html>`);
  w.document.close();
}

async function verificarConciliarTituloBb(id){
  const reg=(cobrancasBancarias||[]).find(x=>String(x.id)===String(id));
  if(!reg)return alert('Cobrança pendente não encontrada.');
  const titulo=numeroTituloParcelaBb(reg);
  if(!titulo)return alert('Não foi possível montar o Nº do Título/NF desta parcela.');
  try{
    const j=await bbReq('verificar-titulo',{method:'POST',body:{numero_titulo:titulo}});
    if(!j?.confirmado){
      const msg=j?.inconclusivo
        ?`⚠️ O título ${titulo} está reservado no portal, mas ainda não há confirmação segura de emissão no Banco do Brasil.

Por segurança, não emita novamente até a situação ser conciliada.`
        :`❌ O título ${titulo} não foi localizado entre as emissões confirmadas do portal.

${j?.motivo||''}`;
      return alert(msg);
    }
    const consulta=j.consulta||{};
    const nn=String(j.nosso_numero||localizarCampoBbV176(consulta,['numeroTituloCliente','numeroBoletoBB','nossoNumero'])||'').trim();
    const linha=localizarCampoBbV176(consulta,['linhaDigitavel','linha_digitavel']);
    const barra=localizarCampoBbV176(consulta,['codigoBarraNumerico','codigoBarras','codigoBarra']);
    const url=localizarUrlImagemBoletoBb(consulta)||null;
    const irmao=(cobrancasBancarias||[]).find(x=>String(x.id)!==String(reg.id)&&x.banco==='bb'&&String(x.numero_nf||'').trim()===String(reg.numero_nf||'').trim()&&Number(x.parcela_numero||1)===Number(reg.parcela_numero||1)&&x.nosso_numero);
    if(irmao){
      await banco.from('cobrancas_bancarias').update({status:'cancelado',atualizado_em:new Date().toISOString()}).eq('id',reg.id);
    }else{
      const upd={status:'aberto',nosso_numero:nn||reg.nosso_numero||null,linha_digitavel:linha||reg.linha_digitavel||null,codigo_barras:barra||reg.codigo_barras||null,pdf_url:url||reg.pdf_url||null,emitido_em:reg.emitido_em||new Date().toISOString(),atualizado_em:new Date().toISOString()};
      let r=await banco.from('cobrancas_bancarias').update(upd).eq('id',reg.id);
      if(r.error&&/pdf_url/i.test(String(r.error.message||''))){delete upd.pdf_url;r=await banco.from('cobrancas_bancarias').update(upd).eq('id',reg.id);}
      if(r.error)throw r.error;
    }
    await carregarCobrancasBancarias();
    alert(`✅ Confirmado no Banco do Brasil.

Título: ${titulo}
Nosso Número: ${nn||'confirmado pelo BB'}

${irmao?'A linha pendente duplicada foi conciliada e retirada dos títulos em aberto.':'O registro pendente foi atualizado para Aberto.'}
Nenhum novo boleto foi emitido.`);
  }catch(e){
    alert(`Não foi possível confirmar este título no Banco do Brasil.\n\n${e?.message||e}\n\nNão emita novamente enquanto a situação estiver incerta.`);
  }
}
function localizarCampoBbV176(obj,chaves){
  const alvo=(chaves||[]).map(x=>String(x).toLowerCase()),vistos=new Set();
  function rec(v){if(!v||typeof v!=='object'||vistos.has(v))return null;vistos.add(v);for(const [k,val] of Object.entries(v)){if(alvo.includes(String(k).toLowerCase())&&val!=null&&val!=='')return val;}for(const val of Object.values(v)){const r=rec(val);if(r!=null)return r;}return null;}return rec(obj);
}

async function editarCobrancaBancaria(id){
  if(negarOperacaoCobrancaV293()) return;
  const x=cobrancasBancarias.find(a=>String(a.id)===String(id)); if(!x)return;
  const v=prompt('Novo valor:',String(x.valor||'')); if(v===null)return;
  const dt=prompt('Novo vencimento (AAAA-MM-DD):',x.vencimento||''); if(dt===null)return;
  const r=await banco.from('cobrancas_bancarias').update({valor:cobNum(v),vencimento:dt,atualizado_em:new Date().toISOString()}).eq('id',id); if(r.error)return alert(r.error.message); carregarCobrancasBancarias();
}
async function cancelarCobrancaBancaria(id){
  if(negarOperacaoCobrancaV293()) return;
  if(!confirm('Cancelar esta cobrança no Portal?'))return;
  const r=await banco.from('cobrancas_bancarias').update({status:'cancelado',atualizado_em:new Date().toISOString()}).eq('id',id); if(r.error)return alert(r.error.message); carregarCobrancasBancarias();
}



// ============================================================
// V98 — EMISSÃO DE BOLETO DIRETO DO RELATÓRIO
// Financeiro lança -> Banco escolhe banco -> Financeiro emite
// ============================================================
let boletoRelatorioAtual=null;
let boletoClienteAtual=null;
let boletoCobrancaAtual=null;
let boletoParcelasAtuais=[];

function normalizarBoleto(v){
  return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
}
function soDigitosBoleto(v){return String(v||"").replace(/\D/g,"");}
function bancoSuportaCobrancaIntegrada(nome){
  const n=normalizarBoleto(nome);
  return /\bbanco do brasil\b|\bbb\b|bradesco/.test(n);
}
function codigoBancoCobranca(nome){
  const n=normalizarBoleto(nome);
  if(/bradesco/.test(n))return "bradesco";
  if(/\bbanco do brasil\b|\bbb\b/.test(n))return "bb";
  return "";
}
function nomeBancoCobranca(nome){
  const c=codigoBancoCobranca(nome);
  return c==="bb"?"Banco do Brasil":c==="bradesco"?"Bradesco":String(nome||"");
}
function valorBoletoModal(id){
  const el=document.getElementById(id);
  return typeof numeroCobranca==="function"?numeroCobranca(el?.value):valorParaNumero(el?.value||0);
}
function formatarCpfCnpjBoleto(v){
  const d=soDigitosBoleto(v);
  if(d.length===14)return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,"$1.$2.$3/$4-$5");
  if(d.length===11)return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,"$1.$2.$3-$4");
  return v||"";
}
function camposClienteBoleto(c){
  return {
    nome:c?.nome||c?.razao_social||"",
    cpf_cnpj:c?.cpf_cnpj||c?.cnpj||c?.cpf||"",
    email:Array.isArray(c?.emails)?c.emails[0]||"":c?.email||c?.emails||"",
    telefone:c?.telefone||c?.whatsapp||"",
    ...EnderecoV524.separar(c?.endereco||c?.logradouro||"",c?.numero||""),
    complemento:c?.complemento||"",
    bairro:c?.bairro||"",
    cep:c?.cep||"",
    cidade:c?.cidade||"",
    uf:c?.uf||""
  };
}
function localizarClientesDoRelatorio(nome){
  const alvo=normalizarBoleto(nome);
  if(!alvo)return [];
  return (emailClientes||[]).map(c=>{
    const n=normalizarBoleto(c.nome||c.razao_social||"");
    let score=0;
    if(n===alvo)score=100;
    else if(n&&alvo&&(n.includes(alvo)||alvo.includes(n)))score=70;
    else{
      const palavras=alvo.split(" ").filter(x=>x.length>=3);
      score=palavras.filter(x=>n.includes(x)).length*8;
    }
    return {c,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).map(x=>x.c);
}
async function procurarCobrancaDoRelatorio(relatorioId){
  try{
    const r=await banco.from("cobrancas_bancarias").select("*").eq("relatorio_id",relatorioId).order("created_at",{ascending:false}).limit(1);
    return r.error?null:r.data?.[0]||null;
  }catch{return null;}
}
async function abrirEmissaoBoletoRelatorio(relatorioId){
  const item=(todosBoletos||[]).find(x=>String(x.id)===String(relatorioId));
  if(!item)return alert("Relatório não encontrado.");
  if(!item.banco)return alert("O usuário Banco ainda não selecionou o banco deste lançamento.");
  if(!bancoSuportaCobrancaIntegrada(item.banco)){
    return alert(`O banco "${item.banco}" ainda não possui integração de cobrança configurada.`);
  }

  boletoRelatorioAtual=item;
  boletoCobrancaAtual=await procurarCobrancaDoRelatorio(item.id);

  const candidatos=localizarClientesDoRelatorio(item.nome);
  boletoClienteAtual=(emailClientes||[]).find(c=>String(c.id)===String(item.cliente_id||""))||candidatos[0]||null;

  document.getElementById("bolRelatorioId").value=item.id;
  document.getElementById("bolBanco").value=nomeBancoCobranca(item.banco);
  document.getElementById("bolBancoCodigo").value=codigoBancoCobranca(item.banco);
  const btnEmitirModal=document.getElementById("btnBolSalvarEmitir");
  if(btnEmitirModal)btnEmitirModal.textContent=codigoBancoCobranca(item.banco)==="bb"?"💳 Salvar parcelas e emitir BB":"💳 Emitir boleto(s) no Bradesco";
  document.getElementById("bolValor").value=valorParaInput(boletoCobrancaAtual?.valor_total_grupo??item.valor_total??item.valor??0);
  document.getElementById("bolNumeroNf").value=boletoCobrancaAtual?.numero_nf||item.numero_nf||"";
  document.getElementById("bolDescricao").value=boletoCobrancaAtual?.descricao||`Cobrança ${item.nome||""}`;
  const bancoCodigoAtual=codigoBancoCobranca(item.banco);
  const multaPadrao=["bb","bradesco"].includes(bancoCodigoAtual)?2:0;
  const jurosPadrao=["bb","bradesco"].includes(bancoCodigoAtual)?5:0;
  document.getElementById("bolMulta").value=String(boletoCobrancaAtual?.multa_percentual??multaPadrao).replace(".",",");
  document.getElementById("bolJuros").value=String(boletoCobrancaAtual?.juros_percentual??jurosPadrao).replace(".",",");
  atualizarPainelInstrucoesBancoBoleto();

  const hoje=new Date();
  const bolDataBaseEl=document.getElementById("bolDataBase");
  if(bolDataBaseEl){
    bolDataBaseEl.value=
      boletoCobrancaAtual?.data_base||item.data_base||
      `${hoje.getFullYear()}-${String(hoje.getMonth()+1).padStart(2,"0")}-${String(hoje.getDate()).padStart(2,"0")}`;
  }

  const bolCondicaoEl=document.getElementById("bolCondicaoPagamento");
  const bolCondicaoPersonalizadaEl=document.getElementById("bolCondicaoPersonalizada");
  const bolCondicaoBoxEl=document.getElementById("bolCondicaoPersonalizadaBox");
  if(bolCondicaoEl)bolCondicaoEl.value=boletoCobrancaAtual?.condicao_pagamento||item.condicao_pagamento||"";
  if(bolCondicaoPersonalizadaEl)bolCondicaoPersonalizadaEl.value="";
  if(bolCondicaoBoxEl)bolCondicaoBoxEl.style.display="none";

  preencherClienteModalBoleto(boletoClienteAtual);
  montarSugestoesClienteBoleto(candidatos);
  atualizarAvisosBoleto();

  if(boletoCobrancaAtual?.grupo_id){
    await carregarParcelasExistentesBoleto(boletoCobrancaAtual.grupo_id);
  }else if(Array.isArray(item.parcelas_json)&&item.parcelas_json.length){
    boletoParcelasAtuais=item.parcelas_json.map((x,i)=>({numero:i+1,total:item.parcelas_json.length,prazo:Number(x.prazo_dias??x.prazo??0),vencimento:x.vencimento,valor:Number(x.valor||0)}));renderParcelasBoleto();
  }else if(boletoCobrancaAtual?.condicao_pagamento||item.condicao_pagamento){
    gerarParcelasBoleto();
  }else{boletoParcelasAtuais=[];renderParcelasBoleto();}


  const modal=document.getElementById("modalEmissaoBoletoRelatorio");
  modal.style.display="flex";
}
function fecharEmissaoBoletoRelatorio(){
  document.getElementById("modalEmissaoBoletoRelatorio").style.display="none";
  boletoRelatorioAtual=null;boletoClienteAtual=null;boletoCobrancaAtual=null;boletoParcelasAtuais=[];
}
function preencherClienteModalBoleto(c){
  const d=camposClienteBoleto(c);
  document.getElementById("bolClienteId").value=c?.id||"";
  document.getElementById("bolClienteNome").value=d.nome||boletoRelatorioAtual?.nome||"";
  document.getElementById("bolCpfCnpj").value=formatarCpfCnpjBoleto(d.cpf_cnpj);
  document.getElementById("bolEmail").value=d.email;
  document.getElementById("bolTelefone").value=d.telefone;
  document.getElementById("bolEndereco").value=d.endereco;
  document.getElementById("bolNumero").value=d.numero;
  document.getElementById("bolComplemento").value=d.complemento;
  document.getElementById("bolBairro").value=d.bairro;
  document.getElementById("bolCep").value=d.cep;
  document.getElementById("bolCidade").value=d.cidade;
  document.getElementById("bolUf").value=d.uf;
  atualizarAvisosBoleto();
}
function montarSugestoesClienteBoleto(lista){
  const box=document.getElementById("bolClientesPossiveis");
  if(!box)return;
  if(!lista?.length){
    box.innerHTML=`<div class="bol-aviso amarelo">⚠ Cliente não localizado automaticamente. Pesquise abaixo ou complete os dados manualmente.</div>`;
    return;
  }
  if(lista.length===1){
    box.innerHTML=`<div class="bol-aviso verde">✓ Cliente localizado no cadastro: <b>${escaparHtmlEmail(lista[0].nome||"")}</b></div>`;
    return;
  }
  box.innerHTML=`<div class="bol-aviso amarelo">Encontramos mais de um cadastro parecido. Confirme o cliente:</div>`+
    lista.slice(0,5).map(c=>`<button type="button" class="bol-cliente-opcao" onclick="selecionarClienteBoletoPorId('${c.id}')"><b>${escaparHtmlEmail(c.nome||"")}</b><span>${escaparHtmlEmail(c.cpf_cnpj||"")}</span></button>`).join("");
}
function pesquisarClienteBoleto(){
  const q=normalizarBoleto(document.getElementById("bolPesquisaCliente").value);
  const doc=soDigitosBoleto(document.getElementById("bolPesquisaCliente").value);
  const lista=(emailClientes||[]).filter(c=>{
    const d=camposClienteBoleto(c);
    return normalizarBoleto(d.nome).includes(q)||(doc&&soDigitosBoleto(d.cpf_cnpj).includes(doc));
  }).slice(0,8);
  montarSugestoesClienteBoleto(lista);
}
function selecionarClienteBoletoPorId(id){
  const c=(emailClientes||[]).find(x=>String(x.id)===String(id));
  if(!c)return;
  boletoClienteAtual=c;
  preencherClienteModalBoleto(c);
  montarSugestoesClienteBoleto([c]);
}
function dadosClienteModalBoleto(){
  return {
    id:document.getElementById("bolClienteId").value||null,
    nome:document.getElementById("bolClienteNome").value.trim(),
    cpf_cnpj:document.getElementById("bolCpfCnpj").value.trim(),
    email:document.getElementById("bolEmail").value.trim(),
    telefone:document.getElementById("bolTelefone").value.trim(),
    endereco:document.getElementById("bolEndereco").value.trim(),
    numero:document.getElementById("bolNumero").value.trim(),
    complemento:document.getElementById("bolComplemento").value.trim(),
    bairro:document.getElementById("bolBairro").value.trim(),
    cep:document.getElementById("bolCep").value.trim(),
    cidade:document.getElementById("bolCidade").value.trim(),
    uf:document.getElementById("bolUf").value.trim().toUpperCase()
  };
}
function camposObrigatoriosBoleto(){
  const d=dadosClienteModalBoleto();
  const faltando=[];
  if(!d.nome)faltando.push("Nome/Razão social");
  if(![11,14].includes(soDigitosBoleto(d.cpf_cnpj).length))faltando.push("CPF/CNPJ");
  if(!d.endereco)faltando.push("Endereço");
  if(!d.numero)faltando.push("Número");
  if(!d.bairro)faltando.push("Bairro");
  if(soDigitosBoleto(d.cep).length!==8)faltando.push("CEP");
  if(!d.cidade)faltando.push("Cidade");
  if(d.uf.length!==2)faltando.push("UF");
  return faltando;
}
function atualizarAvisosBoleto(){
  const faltando=camposObrigatoriosBoleto();
  const box=document.getElementById("bolDadosAviso");if(!box)return;
  box.className="bol-aviso "+(faltando.length?"vermelho":"verde");
  box.innerHTML=faltando.length
    ?`⚠ <b>Cadastro incompleto para emissão.</b><br>Preencha: ${faltando.join(", ")}.`
    :"✓ Dados obrigatórios do pagador completos.";
}
async function salvarDadosClienteDoBoleto(){
  const d=dadosClienteModalBoleto();
  if(!d.id)return alert("Selecione primeiro um cliente cadastrado.");
  const payload={
    nome:d.nome,
    cpf_cnpj:d.cpf_cnpj,
    email:d.email||null,
    telefone:d.telefone||null,
    endereco:d.endereco||null,
    numero:d.numero||null,
    complemento:d.complemento||null,
    bairro:d.bairro||null,
    cep:d.cep||null,
    cidade:d.cidade||null,
    uf:d.uf||null,
    atualizado_em:new Date().toISOString()
  };
  // Faz fallback caso algumas colunas não existam no cadastro antigo.
  let r=await banco.from("email_clientes").update(payload).eq("id",d.id).select().single();
  if(r.error){
    const minimo={nome:d.nome,cpf_cnpj:d.cpf_cnpj,endereco:d.endereco,numero:d.numero,complemento:d.complemento,bairro:d.bairro,cep:d.cep,cidade:d.cidade,uf:d.uf,atualizado_em:new Date().toISOString()};
    r=await banco.from("email_clientes").update(minimo).eq("id",d.id).select().single();
  }
  if(r.error)return alert("Não foi possível atualizar o cadastro: "+r.error.message);
  const pos=(emailClientes||[]).findIndex(x=>String(x.id)===String(d.id));
  if(pos>=0)emailClientes[pos]=r.data;
  boletoClienteAtual=r.data;
  mostrarBalaoSistema?.("Cadastro atualizado","Os dados serão usados nas próximas cobranças.");
  atualizarAvisosBoleto();
}

function abrirCondicaoPersonalizadaBoleto(){
  const sel=document.getElementById("bolCondicaoPagamento");
  sel.value="personalizado";
  document.getElementById("bolCondicaoPersonalizadaBox").style.display="block";
  document.getElementById("bolCondicaoPersonalizada").focus();
  gerarParcelasBoleto();
}
function condicaoAtualBoleto(){
  const sel=document.getElementById("bolCondicaoPagamento")?.value||"";
  if(sel==="personalizado")return document.getElementById("bolCondicaoPersonalizada")?.value.trim()||"";
  return sel;
}
function prazosCondicaoBoleto(){
  return condicaoAtualBoleto()
    .split("/")
    .map(x=>Number(String(x).replace(/\D/g,"")))
    .filter(x=>Number.isFinite(x)&&x>=0);
}
function dataSomadaBoleto(dataBase,dias){
  const d=new Date(`${dataBase}T12:00:00`);
  if(Number.isNaN(d.getTime()))return "";
  d.setDate(d.getDate()+Number(dias||0));
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function dividirValorParcelasBoleto(total,quantidade){
  const qtd=Math.max(1,Math.trunc(Number(quantidade)||1));
  const centavos=Math.round(Number(total||0)*100);
  // V350: parcelas posteriores usam o valor mais próximo em centavos;
  // em empate exato de meio centavo, arredondam para baixo, reservando
  // a diferença para a PRIMEIRA parcela (ex.: 6710,81 / 2 -> 3355,41 + 3355,40).
  // O cálculo em inteiros evita diferenças de ponto flutuante.
  const quociente=Math.floor(centavos/qtd);
  const resto=centavos%qtd;
  const parcelaPadrao=quociente+(resto*2>=qtd?1:0);
  const valores=Array(qtd).fill(parcelaPadrao);
  valores[0]=centavos-parcelaPadrao*(qtd-1);
  return valores.map(v=>v/100);
}
function gerarParcelasBoleto(){
  const prazos=prazosCondicaoBoleto();
  const dataBase=document.getElementById("bolDataBase")?.value||"";
  const total=valorBoletoModal("bolValor");

  if(!prazos.length||!dataBase||!(total>0)){
    boletoParcelasAtuais=[];
    renderParcelasBoleto();
    return;
  }

  const valores=dividirValorParcelasBoleto(total,prazos.length);
  boletoParcelasAtuais=prazos.map((prazo,i)=>({
    numero:i+1,
    total:prazos.length,
    prazo,
    vencimento:dataSomadaBoleto(dataBase,prazo),
    valor:valores[i]
  }));
  renderParcelasBoleto();
}
function redistribuirParcelasBoleto(){
  gerarParcelasBoleto();
}
function renderParcelasBoleto(){
  const tb=document.getElementById("bolParcelasTabela");
  const totalEl=document.getElementById("bolParcelasTotal");
  const aviso=document.getElementById("bolParcelasAviso");
  if(!tb||!totalEl||!aviso)return;

  if(!boletoParcelasAtuais.length){
    tb.innerHTML='<tr><td colspan="5">Selecione uma condição de pagamento.</td></tr>';
    totalEl.textContent=formatarMoeda(0);
    aviso.className="bol-aviso amarelo";
    aviso.textContent="Selecione uma condição para gerar as parcelas.";
    return;
  }

  tb.innerHTML=boletoParcelasAtuais.map((p,i)=>`
    <tr>
      <td><b>${p.numero}/${p.total}</b></td>
      <td>${p.prazo} dias</td>
      <td><input type="date" value="${p.vencimento||""}" onchange="alterarVencimentoParcelaBoleto(${i},this.value)"></td>
      <td><input type="text" inputmode="decimal" value="${valorParaInput(p.valor)}" oninput="mascaraValor(this);alterarValorParcelaBoleto(${i},this.value)"></td>
      <td><button type="button" class="bol-remover-parcela" onclick="removerParcelaBoleto(${i})" title="Remover parcela">×</button></td>
    </tr>`).join("");

  validarTotalParcelasBoleto();
}
function alterarVencimentoParcelaBoleto(i,v){
  if(!boletoParcelasAtuais[i])return;
  boletoParcelasAtuais[i].vencimento=v;
}
function alterarValorParcelaBoleto(i,v){
  if(!boletoParcelasAtuais[i])return;
  boletoParcelasAtuais[i].valor=valorParaNumero(v);
  validarTotalParcelasBoleto();
}
function removerParcelaBoleto(i){
  if(boletoParcelasAtuais.length<=1)return alert("A cobrança precisa ter pelo menos uma parcela.");
  boletoParcelasAtuais.splice(i,1);
  boletoParcelasAtuais=boletoParcelasAtuais.map((p,idx)=>({...p,numero:idx+1,total:boletoParcelasAtuais.length}));
  renderParcelasBoleto();
}
function validarTotalParcelasBoleto(){
  const totalAlvo=valorBoletoModal("bolValor");
  const totalParcelas=boletoParcelasAtuais.reduce((s,p)=>s+Number(p.valor||0),0);
  const totalEl=document.getElementById("bolParcelasTotal");
  const aviso=document.getElementById("bolParcelasAviso");
  if(totalEl)totalEl.textContent=formatarMoeda(totalParcelas);

  const dif=Math.round((totalParcelas-totalAlvo)*100)/100;
  if(Math.abs(dif)<0.005){
    aviso.className="bol-aviso verde";
    aviso.innerHTML=`✓ Parcelas fecham com o valor total de <b>${formatarMoeda(totalAlvo)}</b>.`;
    return true;
  }
  aviso.className="bol-aviso vermelho";
  aviso.innerHTML=dif<0
    ?`⚠ Faltam <b>${formatarMoeda(Math.abs(dif))}</b> para fechar o valor total.`
    :`⚠ As parcelas excedem o total em <b>${formatarMoeda(dif)}</b>.`;
  return false;
}
async function carregarParcelasExistentesBoleto(grupoId){
  try{
    const r=await banco.from("cobrancas_bancarias")
      .select("*")
      .eq("grupo_id",grupoId)
      .order("parcela_numero",{ascending:true});
    if(r.error||!r.data?.length){gerarParcelasBoleto();return;}
    const rows=r.data;
    document.getElementById("bolCondicaoPagamento").value=rows[0].condicao_pagamento||"personalizado";
    if(![...document.getElementById("bolCondicaoPagamento").options].some(o=>o.value===rows[0].condicao_pagamento)){
      document.getElementById("bolCondicaoPagamento").value="personalizado";
      document.getElementById("bolCondicaoPersonalizadaBox").style.display="block";
      document.getElementById("bolCondicaoPersonalizada").value=rows[0].condicao_pagamento||"";
    }
    document.getElementById("bolDataBase").value=rows[0].data_base||document.getElementById("bolDataBase").value;
    boletoParcelasAtuais=rows.map((x,i)=>({
      id:x.id,numero:x.parcela_numero||i+1,total:x.parcela_total||rows.length,
      prazo:x.prazo_dias??0,vencimento:x.vencimento,valor:Number(x.valor||0)
    }));
    renderParcelasBoleto();
  }catch(e){
    console.warn("Parcelas existentes:",e);
    gerarParcelasBoleto();
  }
}
let boletoEmissaoEmAndamentoV175=false;
async function salvarPreparacaoBoletoRelatorio(){
  if(boletoEmissaoEmAndamentoV175){
    alert("A emissão/preparação deste boleto já está em andamento. Aguarde a conclusão para evitar duplicidade.");
    return;
  }
  boletoEmissaoEmAndamentoV175=true;
  try{
    return await salvarPreparacaoBoletoRelatorioV175();
  }finally{
    boletoEmissaoEmAndamentoV175=false;
  }
}
async function salvarPreparacaoBoletoRelatorioV175(){
  if(!boletoRelatorioAtual)return;
  // V266 — recuperação segura de emissão parcial.
  // BB continua bloqueando o grupo quando já existe título emitido.
  // Bradesco pode reabrir o pedido: as parcelas confirmadas são preservadas e
  // somente as parcelas ainda pendentes/rejeitadas serão enviadas novamente.
  if(codigoBancoCobranca(boletoRelatorioAtual.banco)==="bb"){
    const ja=await banco.from("cobrancas_bancarias").select("id,nosso_numero,status").eq("relatorio_id",boletoRelatorioAtual.id).eq("banco","bb").eq("status","aberto").limit(1);
    if(!ja.error&&ja.data?.length)return alert(`Este relatório já possui boleto(s) emitido(s) no Banco do Brasil. Para imprimir, use o Histórico da Integração Bancária. Uma nova emissão foi bloqueada para evitar duplicidade.`);
  }
  const faltando=camposObrigatoriosBoleto();
  if(faltando.length)return alert("Complete os dados obrigatórios antes de continuar:\n\n• "+faltando.join("\n• "));

  const cli=dadosClienteModalBoleto();
  const valorTotal=valorBoletoModal("bolValor");
  const dataBase=document.getElementById("bolDataBase").value;
  const condicao=condicaoAtualBoleto();

  if(!(valorTotal>0))return alert("Informe um valor válido.");
  const codigoBancoAtual=codigoBancoCobranca(boletoRelatorioAtual.banco);
  const numeroTituloBase=document.getElementById("bolNumeroNf").value.trim();
  if(codigoBancoAtual==="bb" && !numeroTituloBase)return alert("Informe o Nº do Título / NF. Esse número identifica a cobrança no Banco do Brasil.");
  if(numeroTituloBase.length>13 && boletoParcelasAtuais.length>1)return alert("Para cobranças parceladas, use um Nº do Título / NF com no máximo 13 caracteres, pois o sistema acrescentará -1, -2... em cada parcela.");

  // V175: trava preventiva pelo Nº do Título/NF + parcela antes de criar uma nova preparação.
  // A trava definitiva também existe no backend/SQL para impedir corrida entre usuários/abas.
  if(codigoBancoAtual==="bb"){
    const grupoAtual=String(boletoCobrancaAtual?.grupo_id||"");
    const dup=await banco.from("cobrancas_bancarias")
      .select("id,grupo_id,numero_nf,parcela_numero,parcela_total,nosso_numero,status,cliente_nome")
      .eq("banco","bb")
      .eq("numero_nf",numeroTituloBase)
      .neq("status","cancelado");
    if(!dup.error){
      const conflitos=(dup.data||[]).filter(x=>!grupoAtual || String(x.grupo_id||"")!==grupoAtual);
      if(conflitos.length){
        const c=conflitos[0];
        const titulo=numeroTituloParcelaBb({numero_nf:numeroTituloBase,parcela_numero:c.parcela_numero||1,parcela_total:c.parcela_total||1});
        const nosso=c.nosso_numero?`\nNosso Número: ${c.nosso_numero}`:"";
        return alert(`EMISSÃO BLOQUEADA PARA EVITAR DUPLICIDADE.\n\nJá existe uma cobrança do Banco do Brasil usando o Nº do Título / NF ${numeroTituloBase}.\nTítulo/parcela: ${titulo}${nosso}\nStatus local: ${c.status||"—"}.\n\nUse o Histórico para consultar/imprimir o boleto existente.`);
      }
    }
  }
  if(!dataBase)return alert("Informe a data base.");
  if(!condicao)return alert("Selecione uma condição de pagamento.");
  if(!boletoParcelasAtuais.length)return alert("Gere as parcelas antes de continuar.");
  if(!validarTotalParcelasBoleto())return alert("A soma das parcelas precisa ser igual ao valor total antes de emitir.");

  const invalidas=boletoParcelasAtuais.filter(p=>!p.vencimento||!(Number(p.valor)>0));
  if(invalidas.length)return alert("Todas as parcelas precisam ter vencimento e valor maior que zero.");

  if(document.getElementById("bolSalvarCadastro").checked && cli.id){
    await salvarDadosClienteDoBoleto();
  }

  const grupoId=boletoCobrancaAtual?.grupo_id||crypto.randomUUID();
  const comuns={
    relatorio_id:boletoRelatorioAtual.id,
    grupo_id:grupoId,
    cliente_id:cli.id,
    cliente_nome:cli.nome,
    cpf_cnpj:cli.cpf_cnpj,
    endereco:cli.endereco,
    numero:cli.numero,
    complemento:cli.complemento,
    bairro:cli.bairro,
    cep:cli.cep,
    cidade:cli.cidade,
    uf:cli.uf,
    email:cli.email,
    banco:codigoBancoCobranca(boletoRelatorioAtual.banco),
    banco_nome:boletoRelatorioAtual.banco,
    tipo:codigoBancoCobranca(boletoRelatorioAtual.banco)==="bradesco"?"boleto":"boleto_pix",
    numero_nf:numeroTituloBase||null,
    referencia:`REL-${boletoRelatorioAtual.id}`,
    descricao:document.getElementById("bolDescricao").value.trim()||null,
    multa_percentual:valorBoletoModal("bolMulta"),
    juros_percentual:valorBoletoModal("bolJuros"),
    instrucoes_banco:instrucoesPadraoBancoCobranca(codigoBancoCobranca(boletoRelatorioAtual.banco)),
    condicao_pagamento:condicao,
    data_base:dataBase,
    valor_total_grupo:valorTotal,
    status:"pendente_integracao",
    origem:"relatorio_financeiro",
    criado_por:usuarioLogado?.login||null,
    atualizado_em:new Date().toISOString()
  };

  if(['bb','bradesco'].includes(codigoBancoAtual)){
    const aviso=alertaEncargosV627(comuns,codigoBancoAtual);if(aviso)return alert(aviso);
  }
  // V260: uma preparação cancelada não pode gerar novos registros duplicados.
  // Antes de criar o grupo, removemos somente preparações LOCAIS ainda pendentes deste mesmo relatório/banco.
  // Registros abertos/pagos/vencidos/cancelados nunca são removidos aqui.
  try{
    await banco.from("cobrancas_bancarias")
      .delete()
      .eq("relatorio_id",boletoRelatorioAtual.id)
      .eq("banco",codigoBancoCobranca(boletoRelatorioAtual.banco))
      .eq("status","pendente_integracao");
  }catch{}

  const linhas=boletoParcelasAtuais.map((p,i)=>({
    ...comuns,
    valor:Number(p.valor),
    vencimento:p.vencimento,
    parcela_numero:i+1,
    parcela_total:boletoParcelasAtuais.length,
    prazo_dias:Number(p.prazo||0),
    referencia:`REL-${boletoRelatorioAtual.id}-${i+1}DE${boletoParcelasAtuais.length}`
  }));

  const codBanco=codigoBancoCobranca(boletoRelatorioAtual.banco);
  let linhasParaInserir=linhas;
  let bradescoJaConfirmadas=[];

  // V267: no Bradesco, identifica primeiro o que JÁ foi confirmado pelo banco e mostra o retorno detalhado das rejeições.
  // V266: no Bradesco, identifica primeiro o que JÁ foi confirmado pelo banco.
  // A identidade da parcela é relatorio_id + parcela_numero. Registros abertos,
  // pagos ou vencidos nunca são recriados nem reenviados.
  if(codBanco==="bradesco"){
    const existentes=await banco.from("cobrancas_bancarias")
      .select("id,status,parcela_numero,parcela_total,nosso_numero,linha_digitavel,codigo_barras")
      .eq("relatorio_id",boletoRelatorioAtual.id)
      .eq("banco","bradesco")
      .in("status",["aberto","pago","vencido"]);
    if(!existentes.error)bradescoJaConfirmadas=existentes.data||[];
    const numsConfirmados=new Set(bradescoJaConfirmadas.map(x=>Number(x.parcela_numero||1)));
    linhasParaInserir=linhas.filter(x=>!numsConfirmados.has(Number(x.parcela_numero||1)));

    if(!linhasParaInserir.length){
      document.getElementById("bolModalStatus").innerHTML=`✅ Todas as <b>${linhas.length}</b> parcelas deste pedido já estão emitidas no Bradesco. Nenhuma nova emissão foi feita.`;
      alert('Todas as parcelas deste pedido já estão emitidas. Use o Histórico para visualizar/imprimir.');
      return;
    }
    const lista=linhasParaInserir.map(x=>`${x.parcela_numero}/${x.parcela_total} • Seu Nº ${seuNumeroBradescoOperacional(x.numero_nf,x.parcela_numero,x.parcela_total)} • ${formatarMoeda(x.valor)} • ${x.vencimento?new Date(x.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'}`).join('\n');
    const preservadas=bradescoJaConfirmadas.length?`\n\n${bradescoJaConfirmadas.length} parcela(s) já emitida(s) serão PRESERVADAS e NÃO serão reenviadas.`:'';
    const confirmar=confirm(`RECUPERAÇÃO DE EMISSÃO BRADESCO\n\nSerão emitidas somente ${linhasParaInserir.length} parcela(s) pendente(s) para ${cli.nome}:\n\n${lista}${preservadas}\n\nDeseja continuar?`);
    if(!confirmar){
      document.getElementById("bolModalStatus").innerHTML=`ℹ️ Emissão cancelada. <b>Nenhum boleto foi enviado e os já emitidos foram preservados.</b>`;
      return;
    }
    const palavra=prompt(`CONFIRMAÇÃO FINAL\n\nDigite exatamente EMITIR PENDENTES para emitir somente ${linhasParaInserir.length} parcela(s) pendente(s):`);
    if(String(palavra||'').trim().toUpperCase()!=='EMITIR PENDENTES'){
      document.getElementById("bolModalStatus").innerHTML=`ℹ️ Emissão cancelada antes do envio. <b>Nenhum boleto pendente foi enviado.</b>`;
      return;
    }
  }

  // V413: reutilizar parcelas pendentes do mesmo relatório; não criar duplicatas.
  // Em especial, 56510-02 já existe como pendente_integracao e deve conservar seu ID.
  let pendentesExistentes=[];
  if(codBanco==="bradesco"){
    const consulta=await banco.from("cobrancas_bancarias").select("*")
      .eq("relatorio_id",boletoRelatorioAtual.id).eq("banco","bradesco")
      .eq("status","pendente_integracao");
    if(consulta.error)return alert("Não foi possível conferir parcelas pendentes: "+consulta.error.message);
    pendentesExistentes=consulta.data||[];
  }
  const numerosPendentes=new Set(pendentesExistentes.map(x=>Number(x.parcela_numero||1)));
  const paraCriar=codBanco==="bradesco"
    ?linhasParaInserir.filter(x=>!numerosPendentes.has(Number(x.parcela_numero||1)))
    :linhasParaInserir;
  let r={data:[],error:null};
  if(paraCriar.length){
    r=await banco.from("cobrancas_bancarias").insert(paraCriar).select();
    if(r.error && /instrucoes_banco/i.test(String(r.error.message||""))){
      const compativeis=paraCriar.map(({instrucoes_banco,...resto})=>resto);
      r=await banco.from("cobrancas_bancarias").insert(compativeis).select();
    }
    if(r.error)return alert("Não foi possível preparar os boletos: "+r.error.message);
  }
  const rows=codBanco==="bradesco"
    ?[...pendentesExistentes.filter(x=>linhasParaInserir.some(p=>Number(p.parcela_numero||1)===Number(x.parcela_numero||1))),...(r.data||[])]
      .sort((a,b)=>Number(a.parcela_numero||1)-Number(b.parcela_numero||1))
    :(r.data||[]);
  boletoCobrancaAtual=rows[0]||null;
  if(codBanco==="bradesco"){
    const statusEl=document.getElementById("bolModalStatus");
    if(statusEl)statusEl.innerHTML=`⏳ Enviando <b>${rows.length}</b> boleto(s) ao Bradesco. Não feche esta janela e não repita a operação.`;
    let ok=0,erros=[],jaEmitidos=bradescoJaConfirmadas.length;
    for(const p of rows){
      try{
        // V264: se esta parcela do mesmo relatório já foi confirmada anteriormente,
        // não cria uma segunda cobrança ao trocar o padrão do Seu Nº.
        if(p.relatorio_id){
          const existente=await banco.from('cobrancas_bancarias')
            .select('id,status,nosso_numero,linha_digitavel,codigo_barras')
            .eq('relatorio_id',p.relatorio_id)
            .eq('banco','bradesco')
            .eq('parcela_numero',Number(p.parcela_numero||1))
            .in('status',['aberto','pago','vencido'])
            .neq('id',p.id)
            .limit(1);
          if(!existente.error && existente.data?.length){
            jaEmitidos++;
            await banco.from('cobrancas_bancarias').delete().eq('id',p.id).eq('status','pendente_integracao');
            continue;
          }
        }
        const ret=await emitirBradescoOperacional(p,{confirmar:false});
        const rr=ret?.registro||{};
        const http=Number(rr.http_status||0);
        if(http>=200&&http<300){
          ok++;
          // V269: a emissão foi confirmada pelo Bradesco. As preparações antigas
          // da mesma parcela deixam de representar uma pendência e são removidas.
          if(p.relatorio_id){
            const antigas=await banco.from('cobrancas_bancarias')
              .select('id')
              .eq('relatorio_id',p.relatorio_id)
              .eq('banco','bradesco')
              .eq('parcela_numero',Number(p.parcela_numero||1))
              .eq('status','pendente_integracao')
              .neq('id',p.id);
            if(!antigas.error && antigas.data?.length){
              for(const antiga of antigas.data){
                await banco.from('cobrancas_bancarias').delete().eq('id',antiga.id).eq('status','pendente_integracao');
              }
            }
          }
        }else erros.push({parcela:`${p.parcela_numero||1}/${p.parcela_total||rows.length}`,seuNumero:String(rr.seuNumero||seuNumeroBradescoOperacional(p.numero_nf,p.parcela_numero,p.parcela_total)),http:http||'—',detalhe:bradescoDetalheResposta(ret),bruto:bradescoRespostaBruta(ret)});
      }catch(e){
        const j=e?.bradescoResponse||null;
        const rr=j?.registro||{};
        erros.push({parcela:`${p.parcela_numero||1}/${p.parcela_total||rows.length}`,seuNumero:String(rr.seuNumero||seuNumeroBradescoOperacional(p.numero_nf,p.parcela_numero,p.parcela_total)),http:Number(rr.http_status||j?.bradesco_http||0)||'—',detalhe:bradescoDetalheResposta(j||{}),bruto:bradescoRespostaBruta(j||{})||String(e.message||e)});
      }
    }
    const blocoErros=erros.length?`<div style="margin-top:12px;display:grid;gap:10px;">${erros.map((e,i)=>`<div style="border:1px solid #e3caca;background:#fff8f8;border-radius:10px;padding:12px;"><b>❌ Parcela ${escaparHtmlEmail(e.parcela)} — HTTP ${escaparHtmlEmail(String(e.http))}</b><div style="margin-top:5px;"><b>Seu Nº enviado:</b> ${escaparHtmlEmail(e.seuNumero)}</div><div style="margin-top:5px;"><b>Resposta do Bradesco:</b> ${escaparHtmlEmail(e.detalhe)}</div>${e.bruto?`<details style="margin-top:8px;"><summary>Ver resposta técnica completa</summary><pre style="margin:8px 0 0;white-space:pre-wrap;word-break:break-word;font-size:11px;max-height:260px;overflow:auto;">${escaparHtmlEmail(e.bruto)}</pre></details>`:''}</div>`).join('')}</div>`:'';
    if(statusEl)statusEl.innerHTML=`${erros.length?'⚠️':'✅'} Bradesco: <b>${ok}</b> nova(s) emissão(ões) confirmada(s)${jaEmitidos?` • <b>${jaEmitidos}</b> parcela(s) já emitida(s) preservada(s)`:''}.${erros.length?`<br><b>As parcelas rejeitadas NÃO foram reenviadas automaticamente.</b>${blocoErros}`:'<br>Emissão concluída. Use o Histórico para visualizar/imprimir.'}`;
    alert(erros.length?`Bradesco: ${ok} emissão(ões) confirmada(s). ${erros.length} parcela(s) foram rejeitada(s) pelo Bradesco. O sistema mostrou o Seu Nº e a resposta detalhada; não faça nova tentativa antes de analisar o motivo.`:`Bradesco: ${ok} nova(s) emissão(ões) concluída(s)${jaEmitidos?` e ${jaEmitidos} parcela(s) já emitida(s) preservada(s)`:''}.`);
  }else{
    const confirmar=confirm(`Serão registrados ${rows.length} boleto(s) REAIS no Banco do Brasil para ${cli.nome}, total de ${formatarMoeda(valorTotal)}.\n\nDeseja continuar?`);
    if(!confirmar){document.getElementById("bolModalStatus").innerHTML=`✅ Parcelas salvas. <b>Nenhum boleto foi emitido.</b> Você pode voltar depois e emitir.`;}
    else{await emitirGrupoBoletoRelatorioReal(rows,{rel:boletoRelatorioAtual,cliente:cli});}
  }
  await carregarParcelasRelatoriosFinanceiro();
  montarTabela();
  if(typeof carregarCobrancasBancarias==="function")await carregarCobrancasBancarias();
  if(typeof carregarFilaCobrancaMassa==="function")await carregarFilaCobrancaMassa();
}



// ============================================================
// V155 — EMISSÃO REAL BB + PDF/IMPRESSÃO + HISTÓRICO
// ============================================================
function bancoEmissaoRealDisponivel(nome){const c=codigoBancoCobranca(nome);return c==="bb"||c==="bradesco";}
function numeroTituloParcelaBb(p){
  const base=String(p?.numero_nf||p?.referencia||'').trim().slice(0,15);
  const total=Number(p?.parcela_total||1), n=Number(p?.parcela_numero||1);
  if(total<=1)return base.slice(0,15);
  // Novas emissões MANUAIS usam -01/-02 no identificador real do BB.
  // Emissões antigas do Relatório mantêm -1/-2 para preservar identidade.
  const sufixo=p?.origem==='integracao_bancaria_manual'?'-'+String(n).padStart(2,'0'):`-${n}`;
  return (base.slice(0,15-sufixo.length)+sufixo).slice(0,15);
}
function enderecoParcelaBb(p){
  return [p?.endereco,p?.numero,p?.complemento].map(v=>String(v||'').trim()).filter(Boolean).join(', ').slice(0,30);
}
function corpoEmissaoBbDaParcela(p){
  return {
    numeroTituloBeneficiario:numeroTituloParcelaBb(p),
    valorOriginal:Number(p?.valor||0),dataVencimento:p?.vencimento||'',numeroInscricao:p?.cpf_cnpj||'',
    nome:p?.cliente_nome||'',endereco:enderecoParcelaBb(p),bairro:p?.bairro||'',cidade:p?.cidade||'',uf:p?.uf||'',cep:p?.cep||'',email:p?.email||'',jurosPercentual:p?.juros_percentual??5,multaPercentual:p?.multa_percentual??2
  };
}
async function emitirParcelaBbReal(p){
  if(!p?.id)throw new Error('Parcela sem identificação local.');
  if(p.status==='aberto'&&p.nosso_numero)return {jaEmitido:true,emissao:{numeroTituloCliente:p.nosso_numero,numeroTituloBeneficiario:numeroTituloParcelaBb(p),linhaDigitavel:p.linha_digitavel,codigoBarraNumerico:p.codigo_barras,urlImagemBoleto:p.pdf_url||null,status:200}};
  const aviso627=alertaEncargosV627(p,'bb');if(aviso627)throw Error(aviso627);
  const body=corpoEmissaoBbDaParcela(p);
  if(!body.numeroTituloBeneficiario)throw new Error('Informe o Nº do Título / NF antes de emitir.');

  // V175: segunda barreira no navegador. Nunca chama o BB se outro registro local
  // já tiver o mesmo Nº do Título/NF + parcela com emissão confirmada.
  try{
    const q=await banco.from('cobrancas_bancarias')
      .select('id,numero_nf,parcela_numero,parcela_total,nosso_numero,status,cliente_nome')
      .eq('banco','bb')
      .eq('numero_nf',p.numero_nf)
      .eq('parcela_numero',Number(p.parcela_numero||1))
      .not('nosso_numero','is',null);
    if(!q.error){
      const outro=(q.data||[]).find(x=>String(x.id)!==String(p.id));
      if(outro){
        throw new Error(`Boleto já emitido. O Nº do Título ${body.numeroTituloBeneficiario} já está vinculado ao Nosso Número ${outro.nosso_numero}. A nova emissão foi bloqueada.`);
      }
    }
  }catch(e){
    if(/Boleto já emitido/i.test(String(e?.message||'')))throw e;
    console.warn('[V175] Não foi possível concluir a pré-checagem local de duplicidade:',e);
  }

  const j=await bbReq('emitir-boleto',{method:'POST',body:{...body,numero_nf:p.numero_nf||'',parcela_numero:Number(p.parcela_numero||1),parcela_total:Number(p.parcela_total||1),relatorio_id:p.relatorio_id||null}});
  const e=j.emissao||{};
  const upd={...(e.encargosRetornados?{banco_resposta:{encargosBB:e.encargosRetornados}}:{}),status:'aberto',emitido_em:new Date().toISOString(),nosso_numero:e.numeroTituloCliente||e.numeroBoletoBB||null,linha_digitavel:e.linhaDigitavel||null,codigo_barras:e.codigoBarraNumerico||null,pdf_url:e.urlImagemBoleto||null,atualizado_em:new Date().toISOString()};
  let r=await banco.from('cobrancas_bancarias').update(upd).eq('id',p.id).select().single();
  if(r.error&&/pdf_url/i.test(String(r.error.message||''))){
    const {pdf_url,...semPdfUrl}=upd;
    r=await banco.from('cobrancas_bancarias').update(semPdfUrl).eq('id',p.id).select().single();
  }
  if(r.error){
    console.error('BB emitido, mas falhou atualização local:',r.error);
    e.avisoLocal='Boleto emitido pelo BB, porém o histórico local não foi atualizado. Não emita novamente sem conferir no BB.';
  }
  return {emissao:e,registro:r.data||{...p,...upd}};
}
async function emitirGrupoBoletoRelatorioReal(rows,ctx={}){
  const st=document.getElementById('bolModalStatus');
  if(st)st.innerHTML='⏳ Emitindo boletos reais no Banco do Brasil...';
  const resultados=[];
  for(const p of rows){
    try{resultados.push({ok:true,p,...await emitirParcelaBbReal(p)});}catch(e){resultados.push({ok:false,p,erro:e});break;}
  }
  const ok=resultados.filter(x=>x.ok).length, erro=resultados.find(x=>!x.ok);
  if(st){
    st.innerHTML=`${erro?'⚠️':'✅'} <b>${ok} boleto(s)</b> confirmado(s) pelo Banco do Brasil.${erro?`<br>Falha na próxima parcela: ${escaparHtmlEmail(erro.erro?.message||'Erro desconhecido')}. <b>Não repita as parcelas já confirmadas.</b>`:''}`;
    const emitidos=resultados.filter(x=>x.ok);
    if(emitidos.length)st.innerHTML+=`<div class="bol-retorno-acoes"><button type="button" class="btn azul" onclick="imprimirResultadosBbUltimaEmissao()">🖨 Impressão Normal${emitidos.length>1?' • '+emitidos.length+' páginas':''}</button><button type="button" class="btn verde" onclick="abrirSegundasViasBbUltimaEmissao()">🏦 2ª via BB</button></div>`;
  }
  window.__bbUltimosResultados=resultados.filter(x=>x.ok);
  if(erro)alert(`${ok} boleto(s) foram confirmados antes da falha.\n\n${erro.erro?.message||erro.erro}\n\nNão tente novamente sem conferir no BB.`);
  else mostrarBalaoSistema?.('Emissão BB concluída',`${ok} boleto(s) registrado(s) com sucesso.`);
}
function registroParaBoletoVisual(reg,emissao={}){
  return {
    cliente_nome:reg?.cliente_nome||'',cpf_cnpj:reg?.cpf_cnpj||'',endereco:reg?.endereco||'',numero:reg?.numero||'',bairro:reg?.bairro||'',cidade:reg?.cidade||'',uf:reg?.uf||'',cep:reg?.cep||'',
    numero_titulo:numeroTituloParcelaBb(reg),nosso_numero:emissao.numeroTituloCliente||reg?.nosso_numero||'',linha_digitavel:emissao.linhaDigitavel||reg?.linha_digitavel||'',codigo_barras:emissao.codigoBarraNumerico||reg?.codigo_barras||'',url_boleto_oficial:emissao.urlImagemBoleto||reg?.pdf_url||'',
    valor:Number(reg?.valor||0),vencimento:reg?.vencimento||'',emitido_em:reg?.emitido_em||'',juros_percentual:reg?.juros_percentual??null,multa_percentual:reg?.multa_percentual??null,parcela_numero:reg?.parcela_numero||1,parcela_total:reg?.parcela_total||1
  };
}
function carregarScriptUmaVez(src,chave){
  if(window[chave])return Promise.resolve();
  return new Promise((resolve,reject)=>{const existente=document.querySelector(`script[data-lib="${chave}"]`);if(existente){existente.addEventListener('load',resolve,{once:true});return}const sc=document.createElement('script');sc.src=src;sc.dataset.lib=chave;sc.onload=resolve;sc.onerror=()=>reject(new Error('Não foi possível carregar '+chave));document.head.appendChild(sc)});
}
async function barcodePngBb(codigo){
  if(!codigo)throw new Error('O Banco do Brasil não retornou o código de barras deste boleto.');
  await carregarScriptUmaVez('https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js','JsBarcode');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  JsBarcode(svg,String(codigo).replace(/\D/g,''),{format:'ITF',displayValue:false,margin:0,width:2,height:70});
  const xml=new XMLSerializer().serializeToString(svg);const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));
  try{return await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=Math.max(900,img.width||900);c.height=Math.max(120,img.height||120);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);resolve(c.toDataURL('image/png'))};img.onerror=reject;img.src=url})}finally{URL.revokeObjectURL(url)}
}
function formatarLinhaDigitavelBb(v){
  const n=String(v||'').replace(/\D/g,'');
  if(n.length!==47)return String(v||'');
  return `${n.slice(0,5)}.${n.slice(5,10)} ${n.slice(10,15)}.${n.slice(15,21)} ${n.slice(21,26)}.${n.slice(26,32)} ${n.slice(32,33)} ${n.slice(33)}`;
}
function dataBrBoletoBb(v){
  if(!v)return '—';
  const s=String(v).slice(0,10);
  const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m)return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}
async function garantirAssinaturaAtivaBoleto(){
  if(emailAssinaturaAtiva?.logo_url)return emailAssinaturaAtiva;
  try{
    const r=await banco.from("email_assinaturas").select("*").eq("ativo",true).limit(1);
    if(!r.error&&r.data?.[0]){emailAssinaturaAtiva=r.data[0];return emailAssinaturaAtiva;}
    const r2=await banco.from("email_assinaturas").select("*").order("created_at",{ascending:true}).limit(1);
    if(!r2.error&&r2.data?.[0]){emailAssinaturaAtiva=r2.data[0];return emailAssinaturaAtiva;}
  }catch(e){console.warn("Não foi possível carregar a assinatura para o boleto:",e)}
  return emailAssinaturaAtiva||null;
}
async function gerarPdfBoletoBb(d,opt={}){
  if(!d?.linha_digitavel||!d?.codigo_barras)throw new Error('Ainda não há linha digitável/código de barras salvo. Atualize/consulte o boleto antes de gerar o PDF.');
  await carregarScriptUmaVez('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js','PDFLib');
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const pdf=await PDFDocument.create();
  const pg=pdf.addPage([595.28,841.89]); // A4
  const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const W=595.28,H=841.89;
  const L=28,R=28,CW=W-L-R;
  const black=rgb(0,0,0);
  const linhaFmt=formatarLinhaDigitavelBb(d.linha_digitavel);
  const venc=dataBrBoletoBb(d.vencimento), emissao=dataBrBoletoBb(d.emitido_em||new Date().toISOString());
  const moeda=cobMoeda(d.valor);
  const jurosTaxa=d.juros_percentual==null?null:Number(d.juros_percentual);
  const multaTaxa=d.multa_percentual==null?null:Number(d.multa_percentual);
  const jurosInfo=Number.isFinite(jurosTaxa)&&jurosTaxa>=0&&jurosTaxa<=100?jurosTaxa:null;
  const multaInfo=Number.isFinite(multaTaxa)&&multaTaxa>=0&&multaTaxa<=2?multaTaxa:null;
  const percentFmt=v=>v==null?'não confirmado':v.toFixed(2).replace('.',',')+'%';
  const jurosDiaPdf=jurosInfo==null?null:Number(d.valor||0)*jurosInfo/100/30;
  const instrucaoResumoPdf=jurosInfo==null||multaInfo==null?'Encargos: confira a segunda via oficial do BB.':
    'Cadastro local: multa '+percentFmt(multaInfo)+' + juros '+percentFmt(jurosInfo)+' ao mes; confira no BB.';
  const beneficiario='SOFISTICATTO INDUSTRIA COMERCIO E EXPORTACAO DE COSMETICOS LTDA';
  const cnpjBen='05.451.985/0001-95';
  const enderecoBen='RUA 4 QD.35 LT.14E, Nº 217 - VILA ABAJÁ - GOIÂNIA/GO - 74550-470';
  const agenciaCodigo='03483-5 / 19039-X';
  const carteira='17 / 027';
  const pagEndereco=[d.endereco,d.numero,d.bairro,d.cep,d.cidade,d.uf].filter(Boolean).join(' - ');
  // V166: StandardFonts do PDF-Lib usa WinAnsi. Dados vindos do cadastro/API podem
  // conter U+FFFD (�), emojis ou caracteres Unicode que fazem a geração inteira falhar.
  // Mantemos os acentos latinos suportados e convertemos apenas caracteres incompatíveis.
  const textoWinAnsiSeguro=(v)=>String(v??'')
    .replace(/\uFFFD/g,'-')
    .replace(/[–—−]/g,'-')
    .replace(/[‘’‚]/g,"'")
    .replace(/[“”„]/g,'"')
    .replace(/…/g,'...')
    .replace(/•/g,'-')
    .replace(/→/g,'->')
    .replace(/←/g,'<-')
    .replace(/[^\x20-\x7E\xA0-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]/g,' ');
  const only=(v)=>textoWinAnsiSeguro(v).replace(/\s+/g,' ').trim();
  const mm=v=>v*72/25.4;
  const drawTextFit=(text,x,y,maxW,size=7,f=font,align='left')=>{
    text=only(text);let sz=size;while(sz>4.0&&f.widthOfTextAtSize(text,sz)>maxW)sz-=.18;
    let xx=x;if(align==='right')xx=x+maxW-f.widthOfTextAtSize(text,sz);if(align==='center')xx=x+(maxW-f.widthOfTextAtSize(text,sz))/2;
    pg.drawText(text,{x:xx,y,size:sz,font:f,color:black,maxWidth:maxW});
  };
  const line=(x1,y1,x2,y2,w=.45,dashArray)=>pg.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:w,color:black,dashArray});
  const rect=(x,y,w,h,bw=.45)=>pg.drawRectangle({x,y,width:w,height:h,borderColor:black,borderWidth:bw});
  const cell=(x,y,w,h,label,value,opt={})=>{
    rect(x,y,w,h,opt.borderWidth??.45);
    drawTextFit(label,x+3,y+h-7,w-6,opt.labelSize||4.8,font);
    if(value!==undefined&&value!==null&&String(value)!=='')drawTextFit(value,x+3,y+4,w-6,opt.valueSize||7,opt.bold?bold:font,opt.align||'left');
  };

  // Logo da Sofisticatto: fica fora da área padronizada do boleto.
  const assinatura=await garantirAssinaturaAtivaBoleto();
  const logoUrl=assinatura?.logo_url||logoEtiquetaUrl?.()||'';
  const logoData=await imagemUrlParaDataUrlRelatorio(logoUrl);
  async function embedPngAsset(path){
    try{const u=new URL(path,window.location.href).href;const r=await fetch(u,{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status);return await pdf.embedPng(new Uint8Array(await r.arrayBuffer()));}
    catch(e){console.warn('Asset boleto não carregado:',path,e);return null}
  }
  const bbLogoAsset=await embedPngAsset('assets/bb-logo.png');
  async function embedJpgAsset(path){
    try{const u=new URL(path,window.location.href).href;const r=await fetch(u,{cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status);return await pdf.embedJpg(new Uint8Array(await r.arrayBuffer()));}
    catch(e){console.warn('Asset boleto não carregado:',path,e);return null}
  }
  const sofisticattoLogoAsset=await embedJpgAsset('assets/sofisticatto-logo.jpeg');
  async function drawLogoSofisticatto(x,y,w,h){
    if(logoData){
      try{const bytes=Uint8Array.from(atob(logoData.split(',')[1]),c=>c.charCodeAt(0));const im=logoData.startsWith('data:image/png')?await pdf.embedPng(bytes):await pdf.embedJpg(bytes);const sc=Math.min(w/im.width,h/im.height);pg.drawImage(im,{x:x+(w-im.width*sc)/2,y:y+(h-im.height*sc)/2,width:im.width*sc,height:im.height*sc});return true;}catch(e){console.warn('Logo boleto:',e)}
    }
    // Fallback confiável quando a assinatura aponta para Storage antigo.
    if(sofisticattoLogoAsset){
      const im=sofisticattoLogoAsset,sc=Math.min(w/im.width,h/im.height);
      pg.drawImage(im,{x:x+(w-im.width*sc)/2,y:y+(h-im.height*sc)/2,width:im.width*sc,height:im.height*sc});
      return true;
    }
    drawTextFit('Sofisticatto',x,y+h/2-4,w,15,bold,'center');drawTextFit('COSMÉTICOS',x,y+3,w,5,font,'center');return false;
  }
  function bankHeader(yTop){
    // Especificação BB: nome/logo da IF à esquerda; 001-9; linha digitável à direita.
    const h=mm(12.5);
    rect(L,yTop-h,CW,h,.75);
    const bankW=153,codeW=60;
    if(bbLogoAsset){
      const targetW=112,targetH=20,sc=Math.min(targetW/bbLogoAsset.width,targetH/bbLogoAsset.height);
      pg.drawImage(bbLogoAsset,{x:L+7,y:yTop-h+(h-bbLogoAsset.height*sc)/2,width:bbLogoAsset.width*sc,height:bbLogoAsset.height*sc});
    }else drawTextFit('BANCO DO BRASIL',L+8,yTop-h+12,bankW-16,12,bold);
    line(L+bankW,yTop-h,L+bankW,yTop,.75);
    drawTextFit('001-9',L+bankW+2,yTop-h+10,codeW-4,14,bold,'center');
    line(L+bankW+codeW,yTop-h,L+bankW+codeW,yTop,.75);
    drawTextFit(linhaFmt,L+bankW+codeW+5,yTop-h+11,CW-bankW-codeW-10,10.2,bold,'center');
    return yTop-h;
  }

  // ===========================
  // CABEÇALHO CORPORATIVO (fora do boleto)
  // ===========================
  let y=817;
  // Na Impressão Normal o boleto começa diretamente pelo padrão bancário,
  // sem logomarca/cabeçalho da Sofisticatto, como no BB Cobrança.
  if(!opt.impressaoNormal){
    await drawLogoSofisticatto(L,y-53,172,48);
    drawTextFit(beneficiario,L+190,y-18,CW-190,7.4,bold);
    drawTextFit('CNPJ: '+cnpjBen,L+190,y-32,CW-190,6,font);
    drawTextFit(enderecoBen,L+190,y-45,CW-190,5.5,font);
    line(L,y-58,L+CW,y-58,.65);
    y=747;
  }

  // ===========================
  // CANHOTO / RECIBO DE ENTREGA (V169)
  // Layout redesenhado para reproduzir a divisão solicitada:
  // cabeçalho bancário + título dentro da própria moldura,
  // duas linhas de identificação, linha financeira em 5 colunas,
  // linha de recebimento/assinatura/data/nome e faixa de pagamento.
  // ===========================
  if(opt.impressaoNormal){
    const top=y;
    const headH=42;
    const rowIdH=27;
    const rowFinH=31;
    const rowRecH=29;
    const payH=33;
    // V172: cabeçalho do canhoto com células independentes para Recibo de Entrega e logo Sofisticatto.
    const bankW=140, codeW=56, receiptTitleW=78, logoCellW=92;
    const linhaW=CW-bankW-codeW-receiptTitleW-logoCellW;

    rect(L,top-headH,CW,headH,.75);
    let hx=L;
    if(bbLogoAsset){
      const targetW=108,targetH=20,sc=Math.min(targetW/bbLogoAsset.width,targetH/bbLogoAsset.height);
      pg.drawImage(bbLogoAsset,{x:hx+8,y:top-headH+(headH-bbLogoAsset.height*sc)/2,width:bbLogoAsset.width*sc,height:bbLogoAsset.height*sc});
    }else drawTextFit('BANCO DO BRASIL',hx+8,top-headH+12,bankW-16,11.5,bold);
    hx+=bankW; line(hx,top-headH,hx,top,.75);
    drawTextFit('001-9',hx+3,top-headH+11,codeW-6,13.5,bold,'center');
    hx+=codeW; line(hx,top-headH,hx,top,.75);
    drawTextFit(linhaFmt,hx+5,top-headH+12,linhaW-10,9.8,bold,'center');
    hx+=linhaW; line(hx,top-headH,hx,top,.75);
    // Célula exclusiva do título.
    drawTextFit('Recibo de Entrega',hx+4,top-headH+14,receiptTitleW-8,8.2,bold,'center');
    hx+=receiptTitleW;
    // Linha vertical solicitada entre o nome do recibo e a identidade Sofisticatto.
    line(hx,top-headH,hx,top,.75);
    if(sofisticattoLogoAsset){
      const logoW=82, logoH=36;
      const sc=Math.min(logoW/sofisticattoLogoAsset.width,logoH/sofisticattoLogoAsset.height);
      const iw=sofisticattoLogoAsset.width*sc, ih=sofisticattoLogoAsset.height*sc;
      pg.drawImage(sofisticattoLogoAsset,{x:hx+(logoCellW-iw)/2,y:top-headH+(headH-ih)/2,width:iw,height:ih});
    }else{
      drawTextFit('Sofisticatto',hx+4,top-headH+18,logoCellW-8,11,bold,'center');
      drawTextFit('COSMÉTICOS',hx+4,top-headH+7,logoCellW-8,5.8,font,'center');
    }

    let ry=top-headH;
    const rightIdW=180;
    const leftIdW=CW-rightIdW;
    const xId=L+leftIdW;

    // Beneficiário / Agência.
    rect(L,ry-rowIdH,CW,rowIdH,.55);
    line(xId,ry-rowIdH,xId,ry,.5);
    drawTextFit('Nome do Beneficiário/CNPJ/CPF',L+6,ry-8,leftIdW-12,4.4,font);
    drawTextFit(`${beneficiario} - CNPJ: ${cnpjBen}`,L+6,ry-22,leftIdW-12,5.6,font);
    drawTextFit('Agência / Código do Beneficiário',xId+6,ry-8,rightIdW-12,4.4,font);
    drawTextFit(agenciaCodigo,xId+6,ry-22,rightIdW-12,6.2,font,'right');
    ry-=rowIdH;

    // Pagador / Nosso-Número.
    rect(L,ry-rowIdH,CW,rowIdH,.55);
    line(xId,ry-rowIdH,xId,ry,.5);
    drawTextFit('Pagador/CNPJ/CPF',L+6,ry-8,leftIdW-12,4.4,font);
    drawTextFit(`${d.cliente_nome||''} - CNPJ/CPF: ${d.cpf_cnpj||''}`,L+6,ry-22,leftIdW-12,5.8,font);
    drawTextFit('Nosso-Número',xId+6,ry-8,rightIdW-12,4.4,font);
    drawTextFit(d.nosso_numero||'—',xId+6,ry-22,rightIdW-12,6.4,font,'right');
    ry-=rowIdH;

    // Linha financeira: 5 células em toda a largura do canhoto.
    const finWidths=[108,96,66,58,CW-328];
    const finData=[
      ['Data de Vencimento',venc],
      ['Nr Documento',d.numero_titulo||'—'],
      ['Espécie','DM'],
      ['Moeda','R$'],
      ['Valor do Documento',moeda]
    ];
    rect(L,ry-rowFinH,CW,rowFinH,.55);
    let fx=L;
    finData.forEach((item,i)=>{
      const w=finWidths[i];
      if(i>0)line(fx,ry-rowFinH,fx,ry,.5);
      drawTextFit(item[0],fx+5,ry-9,w-10,4.7,font,i===4?'left':'center');
      drawTextFit(item[1],fx+5,ry-rowFinH+6,w-10,i===4?8.0:7.0,i===4?bold:font,i===4?'right':'center');
      fx+=w;
    });
    ry-=rowFinH;

    // Recebimento / assinatura / data / nome.
    const recWidths=[188,157,92,CW-437];
    const recLabels=[
      'Recebi(emos) o boleto com essas características.',
      'Assinatura',
      'Data da Entrega',
      'Nome'
    ];
    rect(L,ry-rowRecH,CW,rowRecH,.55);
    let rx=L;
    recLabels.forEach((label,i)=>{
      const w=recWidths[i];
      if(i>0)line(rx,ry-rowRecH,rx,ry,.5);
      drawTextFit(label,rx+6,ry-17,w-12,i===0?5.0:5.2,font,'left');
      rx+=w;
    });
    drawTextFit(instrucaoResumoPdf,L+6,ry-rowRecH+4,CW-12,5.1,font);
    ry-=rowRecH;

    // Faixa inferior — Local de Pagamento.
    rect(L,ry-payH,CW,payH,.55);
    drawTextFit('Local de Pagamento',L+7,ry-10,CW-14,5.0,font);
    drawTextFit('Pagável em qualquer banco.',L+7,ry-26,CW-14,7.4,bold);
    ry-=payH;

    // Linha de corte — somente abaixo do canhoto, sem texto lateral ou elementos sobrepostos.
    const cutStubY=ry-14;
    drawTextFit('Corte aqui',L+4,cutStubY+5,54,4.8,font);
    line(L+60,cutStubY,L+CW,cutStubY,.55,[6,5]);
    y=cutStubY-18;
  }

  // ===========================
  // RECIBO DO PAGADOR
  // Deve conter no mínimo beneficiário/endereço/CNPJ, pagador, nosso número,
  // número do documento, vencimento e valor. Também mantemos a linha digitável.
  // ===========================
  drawTextFit('Recibo do Pagador',L+CW-120,y+8,120,6.4,bold,'right');
  y=bankHeader(y);
  const reciboTop=y;
  const rightW=150,leftW=CW-rightW;
  const reciboH=151;
  rect(L,reciboTop-reciboH,CW,reciboH,.65);
  line(L+leftW,reciboTop-reciboH,L+leftW,reciboTop,.55);
  // V172: linhas horizontais na parte central para separar visualmente cada grupo de informações.
  const r1=31, r2=37, r3=29, r4=29;
  [r1,r1+r2,r1+r2+r3,r1+r2+r3+r4].forEach(off=>line(L,reciboTop-off,L+CW,reciboTop-off,.45));

  // Linha 1: pagamento / agência.
  drawTextFit('Local de Pagamento',L+5,reciboTop-9,leftW-10,5.1,font);
  drawTextFit('Pagável em qualquer banco.',L+5,reciboTop-24,leftW-10,7.8,bold);
  drawTextFit('Agência / Código do Beneficiário',L+leftW+5,reciboTop-9,rightW-10,5.0,font);
  drawTextFit(agenciaCodigo,L+leftW+5,reciboTop-24,rightW-10,7.5,bold,'right');

  // Linha 2: beneficiário / vencimento.
  const y2=reciboTop-r1;
  drawTextFit('Nome do Beneficiário/CNPJ/CPF',L+5,y2-9,leftW-10,5.0,font);
  drawTextFit(`${beneficiario} - CNPJ: ${cnpjBen}`,L+5,y2-25,leftW-10,6.0,bold);
  drawTextFit('Data de Vencimento',L+leftW+5,y2-9,rightW-10,5.0,font);
  drawTextFit(venc,L+leftW+5,y2-25,rightW-10,8.2,bold,'right');

  // Linha 3: endereço / valor.
  const y3=y2-r2;
  drawTextFit('Endereço do Beneficiário',L+5,y3-9,leftW-10,4.9,font);
  drawTextFit(enderecoBen,L+5,y3-23,leftW-10,5.5,font);
  drawTextFit('Valor do Documento',L+leftW+5,y3-9,rightW-10,5.0,font);
  drawTextFit(moeda,L+leftW+5,y3-24,rightW-10,8.6,bold,'right');

  // Linha 4: pagador / nosso número.
  const y4=y3-r3;
  drawTextFit('Pagador/CNPJ/CPF',L+5,y4-9,leftW-10,5.0,font);
  drawTextFit(`${d.cliente_nome||''} - CNPJ/CPF: ${d.cpf_cnpj||''}`,L+5,y4-23,leftW-10,6.0,bold);
  drawTextFit('Nosso-Número',L+leftW+5,y4-9,rightW-10,5.0,font);
  drawTextFit(d.nosso_numero||'—',L+leftW+5,y4-23,rightW-10,6.6,bold,'right');

  // Linha 5: documento + recibo/assinatura.
  const y5=y4-r4;
  const docW=190;
  line(L+docW,y5-(reciboH-r1-r2-r3-r4),L+docW,y5,.45);
  drawTextFit('Nr Documento',L+5,y5-8,72,4.8,font);
  drawTextFit(d.numero_titulo||'—',L+78,y5-9,docW-83,6.5,bold);
  drawTextFit('Recebi(emos) o boleto com essas características.',L+docW+5,y5-8,leftW-docW-10,4.7,font);
  drawTextFit('Assinatura / Data da Entrega / Nome',L+docW+5,reciboTop-reciboH+5,leftW-docW-10,4.8,font,'right');
  y=reciboTop-reciboH;
  drawTextFit('Autenticação Mecânica',L+CW-140,y-12,140,4.7,font,'right');

  // Linha pontilhada recomendada entre Recibo do Pagador e Ficha de Compensação.
  const cutY=374;
  line(L,cutY,L+CW,cutY,.55,[5,4]);
  drawTextFit('Corte aqui',L+3,cutY+6,58,4.7,font);

  // ===========================
  // FICHA DE COMPENSAÇÃO
  // Altura total: ~102 mm (dentro do intervalo oficial de 95 a 108 mm).
  // ===========================
  const fichaBottom=28;
  const fichaTop=fichaBottom+mm(108);
  y=bankHeader(fichaTop);
  const rw=145,lw=CW-rw;
  cell(L,y-22,lw,22,'Local de Pagamento','Pagável em qualquer banco.',{bold:true,valueSize:6.8});
  cell(L+lw,y-22,rw,22,'Data de Vencimento',venc,{bold:true,valueSize:7.7,align:'right'}); y-=22;
  cell(L,y-25,lw,25,'Nome do Beneficiário/CNPJ/CPF',`${beneficiario} - CNPJ: ${cnpjBen}`,{bold:true,valueSize:5.4});
  cell(L+lw,y-25,rw,25,'Agência / Código do Beneficiário',agenciaCodigo,{bold:true,valueSize:6.8,align:'right'}); y-=25;
  const widths=[86,80,62,50,lw-278]; let x=L;
  const vals=[['Data do Documento',emissao],['Nr Documento',d.numero_titulo||'—'],['Espécie DOC','DM'],['Aceite','N'],['Data Processamento',emissao]];
  vals.forEach((v,i)=>{cell(x,y-24,widths[i],24,v[0],v[1],{bold:i===1,valueSize:6.2});x+=widths[i]});
  cell(L+lw,y-24,rw,24,'Nosso-Número',d.nosso_numero||'—',{bold:true,valueSize:6.0,align:'right'}); y-=24;
  cell(L,y-22,76,22,'Uso do Banco','');
  cell(L+76,y-22,75,22,'Carteira',carteira,{valueSize:6.3});
  cell(L+151,y-22,58,22,'Espécie','R$',{valueSize:6.3});
  cell(L+209,y-22,lw-209,22,'Quantidade x Valor','');
  cell(L+lw,y-22,rw,22,'(=) Valor do Documento',moeda,{bold:true,valueSize:7.6,align:'right'}); y-=22;

  const instrH=58;
  rect(L,y-instrH,lw,instrH);
  drawTextFit('Instruções de Responsabilidade do Beneficiário',L+4,y-10,lw-8,5.5,bold);
  drawTextFit(opt.segundaVia?'Encargos de atraso: apurados pelo banco recebedor.':jurosInfo==null?'Juros: verificar a segunda via oficial do BB.':`Juros.....: ${percentFmt(jurosInfo)} ao mês - (${cobMoeda(jurosDiaPdf)} ao dia, estimado)`,L+7,y-25,lw-14,5.3,font);
  drawTextFit(opt.segundaVia?'Valor do documento: nominal, sem encargos de atraso.':multaInfo==null?'Multa: verificar a segunda via oficial do BB.':`Multa.....: ${percentFmt(multaInfo)} após 1 dia corrido do vencimento`,L+7,y-39,lw-14,5.3,font);
  drawTextFit('Instruções de responsabilidade do Beneficiário.',L+7,y-52,lw-14,4.8,font);
  cell(L+lw,y-19,rw,19,'(-) Desconto / Abatimento','—',{align:'right'});
  cell(L+lw,y-38,rw,19,'(+) Juros / Multa','—',{align:'right'});
  cell(L+lw,y-58,rw,20,'(=) Valor Cobrado',opt.segundaVia?'A apurar pelo banco':moeda,{bold:true,valueSize:7.6,align:'right'});
  y-=instrH;

  const pagH=43;
  rect(L,y-pagH,CW,pagH);
  drawTextFit('Nome do Pagador/CPF/CNPJ/Endereço',L+4,y-8,CW-8,4.4,font);
  drawTextFit(`${d.cliente_nome||''} - CNPJ/CPF: ${d.cpf_cnpj||''}`,L+4,y-21,CW-8,6.2,bold);
  drawTextFit(pagEndereco,L+4,y-33,CW-8,5.2,font);
  drawTextFit('Sacador / Avalista:',L+4,y-pagH+4,CW-8,4.2,font);
  y-=pagH;

  // Código de barras: 2 de 5 intercalado, 103 mm x 13 mm, com zona de silêncio de 5 mm.
  drawTextFit('Autenticação Mecânica - Ficha de Compensação',L+CW-205,y-10,205,4.5,font,'right');
  const png=await barcodePngBb(d.codigo_barras),img=await pdf.embedPng(png);
  const barW=mm(103),barH=mm(13),quiet=mm(5);
  const barX=L+quiet;
  const barY=fichaBottom+mm(8); // área reservada exclusivamente ao código de barras; não invade dados do pagador
  pg.drawImage(img,{x:barX,y:barY,width:barW,height:barH});
  drawTextFit(String(d.codigo_barras).replace(/\D/g,''),barX,barY-9,barW,4.8,bold);

  // Sem marca d'água e sem elementos decorativos dentro da ficha de compensação.
  // Isto facilita a validação no Validador de Layout BB.
  return new Blob([await pdf.save()],{type:'application/pdf'});
}

async function mesclarPdfsBb(blobs){
  await carregarScriptUmaVez('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js','PDFLib');
  const out=await PDFLib.PDFDocument.create();
  for(const blob of blobs){
    if(!blob)continue;
    const src=await PDFLib.PDFDocument.load(await blob.arrayBuffer());
    const pags=await out.copyPages(src,src.getPageIndices());
    pags.forEach(pg=>out.addPage(pg));
  }
  return new Blob([await out.save()],{type:'application/pdf'});
}
function registrosGrupoImpressaoNormalBb(reg){
  const todos=[...(cobrancasBancarias||[]),...(cobrancaMassaPreparadas||[])];
  const mapa=new Map();
  for(const x of todos){if(x?.id!=null)mapa.set(String(x.id),x)}
  const unicos=[...mapa.values()];
  let grupo=[];
  if(reg?.relatorio_id!=null&&String(reg.relatorio_id)!==''){
    grupo=unicos.filter(x=>String(x.relatorio_id)===String(reg.relatorio_id));
  }
  if(!grupo.length){
    const doc=String(reg?.cpf_cnpj||'').replace(/\D/g,''), nf=String(reg?.numero_nf||'').trim();
    grupo=unicos.filter(x=>String(x?.cpf_cnpj||'').replace(/\D/g,'')===doc&&String(x?.numero_nf||'').trim()===nf);
  }
  if(!grupo.length)grupo=[reg];
  return grupo.filter(x=>codigoBancoCobranca(x?.banco_nome||x?.banco||'bb')==='bb'&&x?.status!=='cancelado')
    .sort((a,b)=>Number(a.parcela_numero||1)-Number(b.parcela_numero||1));
}
async function gerarPdfImpressaoNormalBb(registros){
  const lista=(registros||[]).filter(Boolean).sort((a,b)=>Number(a.parcela_numero||1)-Number(b.parcela_numero||1));
  if(!lista.length)throw new Error('Nenhum boleto encontrado para impressão.');
  const blobs=[];
  for(const reg of lista){
    const d=reg?.registroParaVisual||registroParaBoletoVisual(reg,reg?.emissao||{});
    blobs.push(await gerarPdfBoletoBb(d,{impressaoNormal:true}));
  }
  return mesclarPdfsBb(blobs);
}
function nomePdfImpressaoNormalBb(registros){
  const r=(registros||[])[0]||{};
  return nomePadraoBoletoV325(r.cliente_nome,r.numero_nf||r.numero_titulo);
}


function visualizarPdfLeveSofisticatto(blob,nome='Boletos Sofisticatto.pdf'){
  if(!(blob instanceof Blob))throw new Error('Arquivo PDF inválido.');
  const url=URL.createObjectURL(blob),fundo=document.createElement('div'),painel=document.createElement('div'),barra=document.createElement('div'),iframe=document.createElement('iframe');
  fundo.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#161126bb;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box';
  painel.style.cssText='background:#fff;border-radius:12px;overflow:hidden;width:min(1120px,100%);height:94vh;display:flex;flex-direction:column';
  barra.style.cssText='display:flex;gap:8px;align-items:center;padding:10px;background:#f3edf9;font:600 14px Arial';
  iframe.src=url;iframe.title='Pré-visualização do PDF';iframe.style.cssText='width:100%;flex:1;border:0';
  const titulo=document.createElement('span');titulo.textContent=nome;titulo.style.cssText='flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  let fechado=false;
  const fechar=()=>{if(fechado)return;fechado=true;document.removeEventListener('keydown',tecla);fundo.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)};
  const tecla=e=>{if(e.key==='Escape')fechar()};
  const btn=(t,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=t;b.style.cssText='border:0;border-radius:7px;padding:9px;background:#6446a5;color:#fff;cursor:pointer';b.onclick=fn;return b};
  const baixar=()=>{const a=document.createElement('a');a.href=url;a.download=nome;document.body.appendChild(a);a.click();a.remove()};
  const imprimir=()=>{try{iframe.contentWindow.focus();iframe.contentWindow.print()}catch(e){alert('Use o botão de impressão do PDF ou baixe para imprimir.')}};
  barra.append(titulo,btn('Imprimir',imprimir),btn('Baixar PDF',baixar),btn('Fechar',fechar));
  painel.append(barra,iframe);fundo.appendChild(painel);fundo.onclick=e=>{if(e.target===fundo)fechar()};
  document.addEventListener('keydown',tecla);document.body.appendChild(fundo);
}

async function abrirImpressaoNormalBbRegistro(id){
  const x=(cobrancasBancarias||[]).find(a=>String(a.id)===String(id))||(cobrancaMassaPreparadas||[]).find(a=>String(a.id)===String(id));
  if(!x)return alert('Cobrança não encontrada.');
  try{
    const grupo=registrosGrupoImpressaoNormalBb(x);
    const blob=await gerarPdfImpressaoNormalBb(grupo);
    visualizarPdfLeveSofisticatto(blob,nomePdfImpressaoNormalBb(grupo));
  }catch(e){alert('Não foi possível gerar a Impressão Normal.\n\n'+e.message)}
}
function nomePdfBoletoBb(d){const n=String(d.cliente_nome||'CLIENTE').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9 _-]/g,'').trim().replace(/\s+/g,' ');return `${n||'CLIENTE'} - ${d.numero_titulo||d.nosso_numero||'boleto'}.pdf`;}
function localizarUrlImagemBoletoBb(obj){
  const vistos=new Set();
  function rec(v){
    if(!v||typeof v!=='object'||vistos.has(v))return '';
    vistos.add(v);
    for(const [k,val] of Object.entries(v)){
      if(['urlimagemboleto','url_imagem_boleto','urlboleto','linkboleto'].includes(String(k).toLowerCase())&&typeof val==='string'&&/^https?:\/\//i.test(val.trim()))return val.trim();
    }
    for(const val of Object.values(v)){const r=rec(val);if(r)return r;}
    return '';
  }
  return rec(obj);
}
async function obterUrlBoletoOficialBb(reg,emissao={}){
  let url=String(emissao?.urlImagemBoleto||reg?.pdf_url||'').trim();
  if(/^https?:\/\//i.test(url))return url;
  const nn=String(emissao?.numeroTituloCliente||reg?.nosso_numero||'').trim();
  if(!nn)throw new Error('Nosso Número ausente para consultar a segunda via oficial no BB.');
  const j=await bbReq('consultar-boleto',{method:'POST',body:{nosso_numero:nn}});
  url=localizarUrlImagemBoletoBb(j?.consulta||j);
  if(!url)return ''; // títulos antigos podem não devolver a URL no detalhamento; fluxo chamador abre a página oficial de 2ª via.
  if(reg?.id){
    try{await banco.from('cobrancas_bancarias').update({pdf_url:url,atualizado_em:new Date().toISOString()}).eq('id',reg.id)}catch(e){console.warn('Não foi possível salvar urlImagemBoleto localmente:',e)}
  }
  return url;
}
async function abrirBoletoOficialBbRegistro(id){
  const x=(cobrancasBancarias||[]).find(a=>String(a.id)===String(id))||(cobrancaMassaPreparadas||[]).find(a=>String(a.id)===String(id));
  if(!x)return alert('Cobrança não encontrada.');
  const w=window.open('about:blank','_blank');
  try{
    if(w){w.document.write('<p style="font-family:Arial;padding:24px">Consultando a segunda via oficial no Banco do Brasil...</p>');}
    const url=await obterUrlBoletoOficialBb(x);
    const destino=url||'https://boleto.apps.bb.com.br/segunda-via-final';
    if(w)w.location.replace(destino);else window.open(destino,'_blank');
    if(!url)alert('Este título foi emitido antes de o portal salvar a URL oficial retornada pelo BB. Abrimos a página oficial de 2ª via do Banco do Brasil.');
  }catch(e){if(w)w.close();alert('Não foi possível abrir o boleto oficial do Banco do Brasil.\n\n'+e.message)}
}
async function abrirBoletoPdfRegistro(id,baixar=false){
  const x=(cobrancasBancarias||[]).find(a=>String(a.id)===String(id))||(cobrancaMassaPreparadas||[]).find(a=>String(a.id)===String(id));if(!x)return alert('Cobrança não encontrada.');
  try{const d=registroParaBoletoVisual(x);const blob=await gerarPdfBoletoBb(d);const url=URL.createObjectURL(blob);if(baixar){const a=document.createElement('a');a.href=url;a.download=nomePdfBoletoBb(d);a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}else{URL.revokeObjectURL(url);visualizarPdfLeveSofisticatto(blob,nomePdfBoletoBb(d))}}catch(e){alert('Não foi possível gerar o boleto para impressão.\n\n'+e.message)}
}
async function imprimirResultadosBbUltimaEmissao(){
  const itens=(window.__bbUltimosResultados||[]).map(x=>{
    const reg=x.registro||x.p||{};
    return {...reg,emissao:x.emissao||{},registroParaVisual:registroParaBoletoVisual(reg,x.emissao||{})};
  });
  if(!itens.length)return alert('Nenhum boleto disponível para impressão.');
  try{
    const blob=await gerarPdfImpressaoNormalBb(itens);
    visualizarPdfLeveSofisticatto(blob,nomePdfImpressaoNormalBb(itens));
  }catch(e){alert('Não foi possível gerar a Impressão Normal.\n\n'+e.message)}
}
async function abrirSegundasViasBbUltimaEmissao(){
  const itens=(window.__bbUltimosResultados||[]);
  if(!itens.length)return alert('Nenhum boleto disponível.');
  // Abre uma página inicial imediatamente para evitar bloqueio de pop-up no primeiro título.
  for(let i=0;i<itens.length;i++){
    const x=itens[i],reg=x.registro||x.p;
    try{
      const url=await obterUrlBoletoOficialBb(reg,x.emissao||{});
      if(i===0)window.open(url||'https://boleto.apps.bb.com.br/segunda-via-final','_blank');
      else if(url)window.open(url,'_blank');
    }catch(e){alert('2ª via BB indisponível: '+e.message);break}
  }
}
async function salvarResultadosBbUltimaEmissao(){
  const itens=(window.__bbUltimosResultados||[]).map(x=>{
    const reg=x.registro||x.p||{};
    return {...reg,emissao:x.emissao||{},registroParaVisual:registroParaBoletoVisual(reg,x.emissao||{})};
  });
  if(!itens.length)return alert('Nenhum boleto disponível.');
  try{
    const blob=await gerarPdfImpressaoNormalBb(itens);
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=nomePdfImpressaoNormalBb(itens);a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }catch(e){alert('Não foi possível salvar a Impressão Normal.\n\n'+e.message)}
}
async function emitirBoletoBancoIntegradoV155(p,g){
  const bancoNome=g?.rel?.banco||p?.banco_nome||p?.banco||'';
  if(codigoBancoCobranca(bancoNome)!=='bb')throw new Error('A emissão real do Bradesco ainda está em configuração. Nenhum boleto foi registrado.');
  const r=await emitirParcelaBbReal(p);const reg=r.registro||p;const d=registroParaBoletoVisual(reg,r.emissao||{});
  let urlOficial='';try{urlOficial=await obterUrlBoletoOficialBb(reg,r.emissao||{})}catch{}
  // V165: blob de Impressão Normal, sem logomarca corporativa, para composição em PDF único.
  const blob=await gerarPdfBoletoBb(d,{impressaoNormal:true});return {...r.emissao,urlImagemBoleto:urlOficial||r.emissao?.urlImagemBoleto||null,blob,registro:reg};
}
window.emitirBoletoBancoIntegrado=emitirBoletoBancoIntegradoV155;

// ============================================================
// V138 — FILA DO RELATÓRIO + EMISSÃO EM MASSA
// ============================================================
let cobrancaMassaRelatorios=[];
let cobrancaMassaPreparadas=[];
let cobrancaMassaPastaHandle=null;
let cobrancaMassaArquivosEmitidos=[];
// V209 — trava contra preparação duplicada da fila em massa.
// carregarFilaCobrancaMassa pode ser chamado por mais de um fluxo da tela; sem esta trava,
// duas execuções simultâneas podiam consultar "zero parcelas" e inserir o mesmo lote duas vezes.
const cobrancaMassaPreparandoRelatoriosV209=new Set();

function chaveParcelaMassaV209(x){
  const rel=String(x?.relatorio_id||'');
  const n=Number(x?.parcela_numero||0);
  const venc=String(x?.vencimento||'');
  const valor=Math.round(Number(x?.valor||0)*100);
  return `${rel}|${n}|${venc}|${valor}`;
}
function deduplicarParcelasMassaV209(rows){
  const vistos=new Set();
  return (rows||[]).filter(x=>{
    const k=chaveParcelaMassaV209(x);
    if(vistos.has(k))return false;
    vistos.add(k);return true;
  });
}
async function limparDuplicidadesPendentesMassaV209(rows){
  // Remove SOMENTE cópias locais ainda não emitidas, sem nosso número.
  // Nunca toca em boleto confirmado/aberto/cancelado.
  const grupos=new Map();
  for(const x of (rows||[])){
    if(x?.status!=='pendente_integracao'||x?.nosso_numero)continue;
    const k=chaveParcelaMassaV209(x);
    if(!grupos.has(k))grupos.set(k,[]);
    grupos.get(k).push(x);
  }
  const apagar=[];
  for(const arr of grupos.values()){
    if(arr.length<2)continue;
    arr.sort((a,b)=>String(a.criado_em||a.created_at||a.id||'').localeCompare(String(b.criado_em||b.created_at||b.id||'')));
    apagar.push(...arr.slice(1).map(x=>x.id).filter(Boolean));
  }
  if(!apagar.length)return 0;
  for(const id of apagar){
    const r=await banco.from('cobrancas_bancarias').delete().eq('id',id).eq('status','pendente_integracao');
    if(r.error)console.warn('V209: não foi possível remover cópia pendente',id,r.error);
  }
  return apagar.length;
}

async function prepararRelatorioParaFilaMassaV176(rel){
  if(!rel||!rel.id||!rel.banco||!['bb','bradesco'].includes(codigoBancoCobranca(rel.banco)))return false;
  const trava=String(rel.id);
  if(cobrancaMassaPreparandoRelatoriosV209.has(trava))return false;
  cobrancaMassaPreparandoRelatoriosV209.add(trava);
  try{
  const existentes=(cobrancaMassaPreparadas||[]).filter(x=>String(x.relatorio_id)===String(rel.id)&&x.status!=='cancelado');
  if(existentes.length)return false;
  // V209: confirma novamente no Supabase imediatamente antes de preparar.
  // Isso evita duplicação quando a fila é recarregada enquanto outra chamada ainda está inserindo.
  const conf=await banco.from('cobrancas_bancarias').select('id,relatorio_id,status').eq('relatorio_id',rel.id).neq('status','cancelado').limit(1);
  if(!conf.error&&conf.data?.length)return false;
  const parcelas=Array.isArray(rel.parcelas_json)?rel.parcelas_json:[];
  if(!parcelas.length||!rel.cliente_id||!String(rel.numero_nf||'').trim())return false;
  const cli=(emailClientes||[]).find(c=>String(c.id)===String(rel.cliente_id));
  if(!cli||!(cli.cpf_cnpj||cli.cnpj||cli.cpf))return false;
  const numeroNf=String(rel.numero_nf).trim();
  const codBanco=codigoBancoCobranca(rel.banco);
  const ja=await banco.from('cobrancas_bancarias').select('id,relatorio_id,numero_nf,nosso_numero,status').eq('banco',codBanco).eq('numero_nf',numeroNf).neq('status','cancelado');
  if(!ja.error&&(ja.data||[]).some(x=>String(x.relatorio_id)!==String(rel.id)))return false;
  const grupoId=crypto.randomUUID();
  const comuns={relatorio_id:rel.id,grupo_id:grupoId,cliente_id:cli.id,cliente_nome:cli.nome||rel.nome,cpf_cnpj:cli.cpf_cnpj||cli.cnpj||cli.cpf||'',endereco:cli.endereco||cli.logradouro||'',numero:cli.numero||'',complemento:cli.complemento||'',bairro:cli.bairro||'',cep:cli.cep||'',cidade:cli.cidade||'',uf:cli.uf||'',email:cli.email||'',banco:codBanco,banco_nome:rel.banco,tipo:codBanco==='bb'?'boleto_pix':'boleto',numero_nf:numeroNf,descricao:`Cobrança ${rel.nome||''}`,multa_percentual:['bb','bradesco'].includes(codBanco)?2:0,juros_percentual:['bb','bradesco'].includes(codBanco)?5:0,condicao_pagamento:rel.condicao_pagamento||'Personalizado',data_base:rel.data_base||new Date().toISOString().slice(0,10),valor_total_grupo:valorParaNumero(rel.valor||0),status:'pendente_integracao',origem:'relatorio_financeiro',criado_por:usuarioLogado?.login||null,atualizado_em:new Date().toISOString()};
  const linhas=parcelas.map((x,i)=>({...comuns,valor:Number(x.valor||0),vencimento:x.vencimento,parcela_numero:i+1,parcela_total:parcelas.length,prazo_dias:Number(x.prazo_dias??x.prazo??0),referencia:`REL-${rel.id}-${i+1}DE${parcelas.length}`}));
  if(linhas.some(x=>!x.vencimento||!(x.valor>0)))return false;
  const r=await banco.from('cobrancas_bancarias').insert(linhas).select();
  if(r.error){console.warn('Preparação automática da fila em massa:',r.error);return false;}
  cobrancaMassaPreparadas.push(...(r.data||[]));
  return true;
  }finally{
    cobrancaMassaPreparandoRelatoriosV209.delete(trava);
  }
}

async function carregarFilaCobrancaMassa(){
  if(usuarioEhBancoV562())return;
  const tb=document.getElementById("cobMassaTabela");
  if(!(emailClientes||[]).length&&typeof carregarClientesEmail==="function"){try{await carregarClientesEmail();}catch(e){console.warn("Clientes para fila em massa:",e)}}
  if(tb)tb.innerHTML='<tr><td colspan="7">Carregando relatório financeiro...</td></tr>';
  try{
    const [rel,prep]=await Promise.all([
      banco.from("boletos").select("*").neq("status","Finalizado").order("valor",{ascending:false}),
      banco.from("cobrancas_bancarias").select("*").neq("status","cancelado").order("parcela_numero",{ascending:true})
    ]);
    if(rel.error)throw rel.error;
    cobrancaMassaRelatorios=rel.data||[];
    cobrancaMassaPreparadas=prep.error?[]:(prep.data||[]);
    // V209: corrige duplicidades antigas somente quando são cópias pendentes idênticas.
    // Depois, a tela trabalha com uma única ocorrência de cada parcela.
    if(!prep.error){
      const removidas=await limparDuplicidadesPendentesMassaV209(cobrancaMassaPreparadas);
      if(removidas){
        const novo=await banco.from('cobrancas_bancarias').select('*').neq('status','cancelado').order('parcela_numero',{ascending:true});
        if(!novo.error)cobrancaMassaPreparadas=novo.data||[];
      }
      cobrancaMassaPreparadas=deduplicarParcelasMassaV209(cobrancaMassaPreparadas);
    }
    // V176 revisão: relatórios criados com cliente + NF + parcelas ficam prontos para emissão em massa
    // assim que o usuário Banco seleciona Banco do Brasil. Apenas prepara localmente; não emite sem clique.
    for(const r of cobrancaMassaRelatorios){try{await prepararRelatorioParaFilaMassaV176(r);}catch(e){console.warn('Fila automática:',e)}}
    renderFilaCobrancaMassa();
  }catch(e){
    console.error("Fila cobrança em massa:",e);
    if(tb)tb.innerHTML=`<tr><td colspan="7">⚠ ${escaparHtmlEmail(e.message||String(e))}</td></tr>`;
  }
}
function parcelasDoRelatorioMassa(id){
  const rel=(cobrancaMassaRelatorios||[]).find(r=>String(r.id)===String(id));
  return deduplicarParcelasMassaV209(cobrancasDoRelatorioV261(rel,cobrancaMassaPreparadas));
}
function dadosGrupoCobrancaMassa(rel){
  const parcelas=parcelasDoRelatorioMassa(rel.id);
  const riscoV562=parcelas.length?SegurancaEmissaoV562.motivo(Number(rel.valor),[rel.numero_nf,...parcelas.map(p=>p.referencia)],parcelas):'';
  const pronto=Boolean(!riscoV562&&rel.banco&&bancoEmissaoRealDisponivel(rel.banco)&&parcelas.length&&parcelas.every(p=>p.status==='pendente_integracao'&&p.vencimento&&Number(p.valor)>0));
  const valorTotal=parcelas.length?parcelas.reduce((s,p)=>s+Number(p.valor||0),0):valorParaNumero(rel.valor||0);
  return {rel,parcelas,pronto,valorTotal,riscoV562,condicao:parcelas[0]?.condicao_pagamento||""};
}
function renderFilaCobrancaMassa(){
  const tb=document.getElementById("cobMassaTabela");if(!tb)return;
  const grupos=(cobrancaMassaRelatorios||[]).map(dadosGrupoCobrancaMassa).sort((a,b)=>b.valorTotal-a.valorTotal);
  tb.innerHTML=grupos.length?grupos.map(g=>{
    let situacao="";
    if(!g.rel.banco)situacao='<span class="cob-massa-status falta">Banco não definido</span>';
    else if(!bancoSuportaCobrancaIntegrada(g.rel.banco))situacao='<span class="cob-massa-status falta">Banco sem integração</span>';
    else if(!bancoEmissaoRealDisponivel(g.rel.banco))situacao='<span class="cob-massa-status falta">Banco ainda não liberado para emissão</span>';
    else if(!g.parcelas.length){
      const falt=[];if(!g.rel.cliente_id)falt.push('cliente');if(!g.rel.numero_nf)falt.push('NF/Título');if(!(Array.isArray(g.rel.parcelas_json)&&g.rel.parcelas_json.length))falt.push('parcelas');
      situacao=`<span class="cob-massa-status preparar">${falt.length?'Completar '+falt.join(', '):'Definir parcelas'}</span>`;
    }
    else if(g.parcelas.every(p=>['aberto','pago','vencido'].includes(p.status)))situacao=`<span class="cob-massa-status pronto">${codigoBancoCobranca(g.rel.banco)==='bradesco'?'Bradesco':'BB'} • já emitido</span>`;
    else if(g.parcelas.some(p=>p.status!=='pendente_integracao'))situacao='<span class="cob-massa-status falta">BB • lote parcialmente processado</span>';
    else if(g.riscoV562)situacao=`<span class="cob-massa-status falta">${escaparHtmlEmail(g.riscoV562)}</span>`;
    else situacao=`<span class="cob-massa-status pronto">${codigoBancoCobranca(g.rel.banco)==='bradesco'?'Bradesco':'BB'} • pronto para emissão real</span>`;
    const cond=g.parcelas.length?`${escaparHtmlEmail(g.condicao||"Personalizado")} • ${g.parcelas.length} boleto(s)`:'—';
    const acao=g.rel.banco&&bancoSuportaCobrancaIntegrada(g.rel.banco)
      ?`<button class="btn azul" onclick="abrirEmissaoBoletoRelatorio('${g.rel.id}')">${g.parcelas.length?'Editar parcelas':'Definir parcelas'}</button>`:'—';
    return `<tr><td>${g.pronto?`<input type="checkbox" class="cob-massa-check" data-id="${g.rel.id}" onchange="atualizarResumoCobrancaMassa()">`:''}</td><td><b>${escaparHtmlEmail(g.rel.nome||'')}</b></td><td>${escaparHtmlEmail(g.rel.banco||'—')}${codigoBancoCobranca(g.rel.banco)==='bradesco'&&g.pronto?`<br><small>Seu Nº Bradesco: ${g.parcelas.map(p=>seuNumeroBradescoOperacional(p.numero_nf,p.parcela_numero,p.parcela_total)).join(' · ')}</small>`:''}</td><td>${cobMoeda(g.valorTotal)}</td><td>${cond}</td><td>${situacao}</td><td>${acao}</td></tr>`;
  }).join(''):'<tr><td colspan="7">Nenhum lançamento em andamento no relatório.</td></tr>';
  atualizarResumoCobrancaMassa();
}
function checksCobrancaMassa(){return Array.from(document.querySelectorAll('.cob-massa-check'));}
function selecionarProntosCobrancaMassa(){
  // V258: seleciona BB e Bradesco quando a emissão real estiver disponível.
  checksCobrancaMassa().forEach(c=>{
    const rel=(cobrancaMassaRelatorios||[]).find(r=>String(r.id)===String(c.dataset.id));
    c.checked=Boolean(rel&&bancoEmissaoRealDisponivel(rel.banco));
  });
  atualizarResumoCobrancaMassa();
}
function gruposSelecionadosCobrancaMassa(){
  const ids=new Set(checksCobrancaMassa().filter(c=>c.checked).map(c=>String(c.dataset.id)));
  return (cobrancaMassaRelatorios||[]).filter(r=>ids.has(String(r.id))).map(dadosGrupoCobrancaMassa).filter(g=>g.pronto);
}
function atualizarResumoCobrancaMassa(){
  const grupos=gruposSelecionadosCobrancaMassa();
  const qtd=grupos.length,parc=grupos.reduce((s,g)=>s+g.parcelas.length,0),valor=grupos.reduce((s,g)=>s+g.valorTotal,0);
  const a=document.getElementById('cobMassaQtd'),b=document.getElementById('cobMassaParcelas'),c=document.getElementById('cobMassaValor');
  if(a)a.textContent=qtd;if(b)b.textContent=parc;if(c)c.textContent=cobMoeda(valor);
}
function ordemCobrancaMassa(grupos){
  return [...grupos].sort((a,b)=>b.valorTotal-a.valorTotal).map(g=>({...g,parcelas:[...g.parcelas].sort((a,b)=>Number(a.parcela_numero||0)-Number(b.parcela_numero||0))}));
}
function abrirOrdemImpressaoCobrancaMassa(){
  const selecionados=gruposSelecionadosCobrancaMassa();
  const base=selecionados.length?selecionados:(cobrancaMassaRelatorios||[]).map(dadosGrupoCobrancaMassa).filter(g=>g.pronto);
  if(!base.length)return alert('Não há cobranças preparadas para conferir.');
  const grupos=ordemCobrancaMassa(base);
  const w=window.open('','_blank','width=1100,height=800');if(!w)return alert('Permita pop-ups para abrir a conferência.');
  const linhas=grupos.map((g,gi)=>`<section><h2>${gi+1}. ${escaparHtmlEmail(g.rel.nome||'')} <small>${cobMoeda(g.valorTotal)} • ${escaparHtmlEmail(g.rel.banco||'')}</small></h2><table><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Referência</th></tr></thead><tbody>${g.parcelas.map(p=>`<tr><td><b>${p.parcela_numero||1}/${p.parcela_total||g.parcelas.length}</b></td><td>${p.vencimento?new Date(p.vencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'}</td><td>${cobMoeda(p.valor)}</td><td>${escaparHtmlEmail(p.referencia||'')}</td></tr>`).join('')}</tbody></table></section>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Ordem de impressão - Boletos</title><style>body{font-family:Arial;padding:24px;color:#222}h1{margin:0 0 6px}p{color:#666}section{break-inside:avoid;margin:22px 0;padding:15px;border:1px solid #ddd;border-radius:12px}h2{font-size:18px;margin:0 0 10px}h2 small{font-size:13px;font-weight:normal;color:#666;margin-left:10px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #eee;text-align:left}@media print{button{display:none}body{padding:0}section{border:0;border-bottom:1px solid #aaa;border-radius:0}}</style></head><body><button onclick="window.print()">🖨 Imprimir conferência</button><h1>Ordem dos boletos</h1><p>Clientes: maior valor total → menor. Parcelas do mesmo cliente permanecem juntas e em sequência.</p>${linhas}</body></html>`);w.document.close();
}
async function escolherPastaCobrancaMassa(){
  if(!window.showDirectoryPicker) return null;
  try{
    const h=await window.showDirectoryPicker({mode:'readwrite'});
    cobrancaMassaPastaHandle=h;
    const el=document.getElementById('cobMassaPasta');if(el)el.textContent=`Pasta selecionada: ${h.name}`;
    return h;
  }catch(e){if(e?.name==='AbortError')return null;throw e;}
}
async function salvarBlobNaPastaCobrancaMassa(handle,nome,blob){
  const arq=await handle.getFileHandle(nome,{create:true});const wr=await arq.createWritable();await wr.write(blob);await wr.close();
}
function localizarValorPdfBradescoMassa(obj){
  const vistos=new Set();
  const chaves=['pdfBase64','base64Pdf','boletoBase64','arquivoBase64','conteudoBase64','dadosBase64','base64','pdf','arquivo','conteudo'];
  function rec(v){
    if(!v||typeof v!=='object'||vistos.has(v))return null;
    vistos.add(v);
    for(const k of chaves){
      const val=v?.[k];
      if(typeof val==='string' && val.trim() && val.replace(/^data:application\/pdf;base64,/i,'').length>100)return val.trim();
    }
    for(const val of Object.values(v)){const r=rec(val);if(r)return r;}
    return null;
  }
  return rec(obj);
}
function localizarUrlBoletoBradescoMassa(obj){
  const vistos=new Set();
  const chaves=['urlBoleto','urlImagemBoleto','urlPdf','pdfUrl','pdf_url','linkBoleto','linkPdf'];
  function rec(v){
    if(!v||typeof v!=='object'||vistos.has(v))return '';
    vistos.add(v);
    for(const k of chaves){const val=v?.[k];if(typeof val==='string'&&/^https?:\/\//i.test(val.trim()))return val.trim();}
    for(const val of Object.values(v)){const r=rec(val);if(r)return r;}
    return '';
  }
  return rec(obj);
}
function blobPdfDeBase64Massa(valor){
  const limpo=String(valor||'').replace(/^data:application\/pdf;base64,/i,'').replace(/\s+/g,'');
  if(!limpo)return null;
  try{const bin=atob(limpo);const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);return new Blob([arr],{type:'application/pdf'});}catch(e){return null;}
}
async function obterBlobBoletoBradescoMassa(ret){
  const bruto=ret?.registro?.resposta_bradesco||ret?.resposta_bradesco||ret;
  const b64=localizarValorPdfBradescoMassa(bruto);
  if(b64){
    const blob=blobPdfDeBase64Massa(b64);
    if(blob)return blob;
  }
  const url=localizarUrlBoletoBradescoMassa(bruto)||String(ret?.registro?.pdf_url||'').trim();
  if(!/^https?:\/\//i.test(url))return null;
  try{
    const r=await fetch(url,{mode:'cors'});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const blob=await r.blob();
    if(blob.type==='application/pdf'||blob.type==='application/octet-stream')return blob;
    if(/^image\//i.test(blob.type)&&window.jspdf?.jsPDF){
      const data=await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(fr.result);fr.onerror=reject;fr.readAsDataURL(blob);});
      const img=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=data;});
      const {jsPDF}=window.jspdf;const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});const maxW=190,maxH=277;const ratio=Math.min(maxW/img.width,maxH/img.height);const w=img.width*ratio,h=img.height*ratio;pdf.addImage(data,'JPEG',(210-w)/2,10,w,h);return pdf.output('blob');
    }
  }catch(e){console.warn('PDF Bradesco em massa: não foi possível baixar a URL oficial.',e);}
  return null;
}
function nomeArquivoBoletoMassa(g,p){
  // Durante a emissão, cada parcela Bradesco é salva separadamente para
  // preservar o fluxo validado. O botão por filtro reúne as parcelas depois.
  return nomePadraoBoletoV325(g.rel.nome,p.numero_nf||g.rel.numero_nf||g.rel.numero_titulo||p.numero_titulo,p.parcela_numero,p.parcela_total||g.parcelas.length);
}

// V282 — gera automaticamente o MESMO boleto exibido pelo botão "Visualizar boleto"
// e o transforma em PDF para a pasta escolhida no lote. Esta etapa nunca reemite o título.
async function gerarBlobVisualizacaoBradescoV281(registro){
  if(!registro?.id) return null;
  if(typeof carregarBibliotecasEtiqueta==='function') await carregarBibliotecasEtiqueta();
  if(!window.html2canvas||!window.jspdf?.jsPDF) throw new Error('Bibliotecas de PDF indisponíveis.');
  const lista=Array.isArray(cobrancasBancarias)?cobrancasBancarias:[];
  // V320: durante a emissão em massa, a lista em memória pode ainda conter a versão
  // anterior do mesmo registro (sem linha digitável/código de barras), embora o
  // Histórico no Supabase já tenha sido atualizado pelo Bradesco. O botão verde
  // funciona depois porque a lista é recarregada. Para o salvamento automático,
  // usamos temporariamente o registro fresco recém-lido do Histórico e depois
  // restauramos a lista exatamente como estava. Isto NÃO reemite o boleto.
  const indiceExistente=lista.findIndex(x=>String(x.id)===String(registro.id));
  const registroAnterior=indiceExistente>=0?lista[indiceExistente]:null;
  if(indiceExistente>=0) lista[indiceExistente]=registro;
  else lista.push(registro);
  let html='';
  const openOriginal=window.open;
  try{
    window.open=()=>({document:{write:t=>{html+=String(t||'')},close:()=>{}},focus:()=>{},print:()=>{}});
    abrirBoletoBradescoRegistro(registro.id);
  }finally{
    window.open=openOriginal;
    if(indiceExistente>=0) lista[indiceExistente]=registroAnterior;
    else {const i=lista.findIndex(x=>x===registro);if(i>=0)lista.splice(i,1);}
  }
  if(!html) throw new Error('Não foi possível montar a visualização do boleto Bradesco.');
  // Retira ações/avisos e scripts externos; o código de barras é desenhado no documento principal.
  html=html.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<div class="aviso">[\s\S]*?<\/div>/i,'').replace(/<div class="acoes">[\s\S]*?<\/div>/i,'');
  const iframe=document.createElement('iframe');
  iframe.setAttribute('aria-hidden','true');
  iframe.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1200px;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);
  try{
    iframe.srcdoc=html;
    await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Tempo excedido ao montar o PDF Bradesco.')),8000);iframe.onload=()=>{clearTimeout(t);resolve();};});
    const doc=iframe.contentDocument, page=doc?.querySelector('.boleto-page');
    if(!page) throw new Error('Layout do boleto Bradesco não foi encontrado.');
    const linha=String(registro.linha_digitavel||'').trim();
    const barras=String(registro.codigo_barras||'').replace(/\D/g,'').length===44?String(registro.codigo_barras).replace(/\D/g,''):bradescoCodigoBarras44DaLinha(linha);
    if(barras.length===44 && window.JsBarcode){
      doc.querySelectorAll('.barcode').forEach(el=>{try{window.JsBarcode(el,barras,{format:'ITF',displayValue:false,height:48,width:1.25,margin:0});}catch(e){console.warn(e)}});
    }
    await new Promise(r=>setTimeout(r,120));
    const canvas=await window.html2canvas(page,{scale:2,useCORS:true,backgroundColor:'#ffffff',logging:false});
    const {jsPDF}=window.jspdf;
    const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
    const img=canvas.toDataURL('image/jpeg',0.96), maxW=200,maxH=287;
    const ratio=Math.min(maxW/canvas.width,maxH/canvas.height), w=canvas.width*ratio,h=canvas.height*ratio;
    pdf.addImage(img,'JPEG',(210-w)/2,5,w,h,undefined,'FAST');
    return pdf.output('blob');
  }finally{iframe.remove();}
}
async function marcarPdfLoteV281(p,status,erro=null){
  if(!p?.id)return;
  const payload={lote_pdf_status:status,lote_pdf_erro:erro?String(erro).slice(0,1800):null};
  try{const r=await banco.from('cobrancas_bancarias').update(payload).eq('id',p.id);if(r.error&&!/lote_pdf_|column|schema cache|does not exist/i.test(String(r.error.message||'')))console.warn('V281 PDF status:',r.error);Object.assign(p,payload);}catch(e){console.warn('V281 PDF status:',e)}
}

// V280 — fila transacional de emissão em massa com UUID nativo no Supabase.
// O estado do lote é separado do status bancário (aberto/pago/etc.).
function cobLoteIdV279(){
  // V280: lote_emissao_id no Supabase pode ser UUID. Nunca envie o rótulo LOTE-* para essa coluna.
  if(globalThis.crypto?.randomUUID)return crypto.randomUUID();
  // Fallback UUID v4 para navegadores antigos.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
    const r=Math.random()*16|0,v=c==='x'?r:(r&0x3|0x8);return v.toString(16);
  });
}
function cobLoteCodigoV280(loteId){
  const d=new Date(),pad=n=>String(n).padStart(2,'0');
  return `LOTE-${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${String(loteId||'').slice(0,8).toUpperCase()}`;
}
// V283 — procura dados oficiais do boleto em qualquer nível da resposta Bradesco.
// Algumas respostas de produção encapsulam linha/código em titulo, boleto, dados, retorno etc.
function localizarCampoBradescoV283(obj,chaves){
  const alvo=(chaves||[]).map(x=>String(x).toLowerCase().replace(/[^a-z0-9]/g,'')),vistos=new Set();
  function rec(v){
    if(v==null)return null;
    if(typeof v!=='object')return null;
    if(vistos.has(v))return null;vistos.add(v);
    for(const [k,val] of Object.entries(v)){
      const kk=String(k).toLowerCase().replace(/[^a-z0-9]/g,'');
      if(alvo.includes(kk)&&val!=null&&String(val).trim()!=='')return val;
    }
    for(const val of Object.values(v)){const r=rec(val);if(r!=null&&String(r).trim()!=='')return r;}
    return null;
  }
  return rec(obj);
}
async function completarDadosBoletoBradescoV283(ret,p,idHistorico){
  const fonte=ret||{};
  const linha=localizarCampoBradescoV283(fonte,['linhaDigitavel','linha_digitavel','linhaDig','linha']);
  const barras=localizarCampoBradescoV283(fonte,['codigoBarras','codigoBarra','codigo_barras','codigoBarraNumerico']);
  const pdf=localizarCampoBradescoV283(fonte,['urlBoleto','urlImagemBoleto','urlPdf','pdfUrl','pdf_url']);
  const nosso=localizarCampoBradescoV283(fonte,['nuTitulo','nossoNumero','numeroTitulo','nosso_numero']);
  const id=String(idHistorico||p?.id||'').trim();
  const upd={};
  if(linha)upd.linha_digitavel=String(linha).trim();
  if(barras)upd.codigo_barras=String(barras).replace(/\D/g,'');
  if(pdf)upd.pdf_url=String(pdf).trim();
  if(nosso)upd.nosso_numero=String(nosso).trim();
  if(id&&Object.keys(upd).length){
    upd.atualizado_em=new Date().toISOString();
    const r=await banco.from('cobrancas_bancarias').update(upd).eq('id',id).select().maybeSingle();
    if(r.error)console.warn('V283: emissão confirmada, mas não foi possível completar os dados do boleto no Histórico.',r.error);
    else if(r.data)return r.data;
  }
  return id?{...p,id,...upd,banco:'bradesco',status:'aberto'}:{...p,...upd,banco:'bradesco',status:'aberto'};
}

function mensagemErroV279(e){return String(e?.message||e||'Erro desconhecido').slice(0,1800)}
function erroSeguroParaNovaTentativaV279(e){
  // Somente rejeições HTTP 4xx explicitamente devolvidas pelo banco são consideradas
  // "não emitidas". Timeout, rede, 5xx e respostas sem HTTP são resultado incerto.
  const m=mensagemErroV279(e), nums=[...m.matchAll(/HTTP\s*(\d{3})/ig)].map(x=>Number(x[1]));
  return nums.some(n=>n>=400&&n<500&&![408,409,425,429].includes(n));
}
async function marcarFilaLoteV279(p,estado,loteId,extra={}){
  if(!p?.id)return {ok:false};
  const payload={lote_emissao_id:loteId,lote_estado:estado,lote_ultima_tentativa:new Date().toISOString(),...extra};
  try{
    const r=await banco.from('cobrancas_bancarias').update(payload).eq('id',p.id);
    if(r.error){
      // Se o SQL V279 ainda não foi executado, interrompe ANTES de qualquer POST bancário.
      if(/lote_|column|schema cache|does not exist/i.test(String(r.error.message||'')))throw new Error('SQL V279 ainda não foi aplicado no Supabase. A emissão em massa foi bloqueada antes de enviar ao banco.');
      throw r.error;
    }
    Object.assign(p,payload);return {ok:true};
  }catch(e){throw e}
}
async function incrementarTentativaLoteV279(p,loteId){
  const atual=Number(p?.lote_tentativas||0)+1;
  await marcarFilaLoteV279(p,'enviando',loteId,{lote_tentativas:atual,lote_erro:null});
  p.lote_tentativas=atual;
}
// V457 — acompanhamento visual local do lote, sem consultas adicionais ao banco.
function criarProgressoCobrancaMassaV457(total,comPasta){
  if(typeof window.sofProgressoLoteV460==='function'){
    const painel=window.sofProgressoLoteV460({titulo:'Emitindo boletos bancários',total,
      nota:'Não feche esta página durante a emissão. Resultado incerto exige conferência no banco antes de qualquer reenvio.'});
    const s={emitidos:0,salvos:0,erros:0,concluidos:0};
    const atualizar=(etapa)=>painel.atualizar({etapa:etapa||'Processando lote bancário...',
      concluidos:s.concluidos,sucessos:s.emitidos,erros:s.erros,
      extras:{'Emitidos':s.emitidos+'/'+total,'Salvos na pasta':comPasta?s.salvos+'/'+total:'Desativado'}});
    atualizar('Preparando lote...');
    return {s,atualizar,fechar:()=>painel.fechar()};
  }
  const el=document.createElement('div');el.id='progresso-cobranca-massa-v457';
  el.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#160b2999;display:flex;align-items:center;justify-content:center;padding:18px';
  el.innerHTML='<section role="status" aria-live="polite" style="background:white;color:#241737;border-radius:18px;box-shadow:0 12px 45px #0004;padding:26px;width:min(440px,95vw);font:15px Segoe UI,Arial,sans-serif"><h2 style="margin:0 0 12px;color:#6a1b9a">Emitindo boletos bancários</h2><div id="lote457etapa" style="margin-bottom:12px">Preparando lote...</div><progress id="lote457barra" max="100" value="0" style="width:100%;height:19px;accent-color:#6a1b9a"></progress><div id="lote457contadores" style="margin-top:15px;line-height:2"></div><small>Não feche esta página durante a emissão. Um resultado incerto interrompe o lote para evitar duplicidade.</small></section>';
  document.body.appendChild(el);
  const s={emitidos:0,salvos:0,erros:0,concluidos:0};
  const atualizar=(etapa)=>{
    const a=el.querySelector('#lote457etapa'),b=el.querySelector('#lote457barra'),d=el.querySelector('#lote457contadores');
    if(a)a.textContent=etapa||'Processando...';if(b)b.value=total?Math.round(100*s.concluidos/total):0;
    if(d)d.innerHTML=`Emitidos: <b>${s.emitidos}/${total}</b><br>Salvos na pasta: <b>${comPasta?s.salvos+'/'+total:'Desativado'}</b><br>Erros: <b>${s.erros}</b><br>Concluídos: <b>${s.concluidos}/${total}</b>`;
  };atualizar('Preparando lote...');return {s,atualizar,fechar:()=>el.remove()};
}
async function emitirBoletosEmMassa(){
  if(usuarioEhBancoV562())return alert("Emissão em massa restrita ao Financeiro e Administração.");
  if(negarOperacaoCobrancaV293()) return;
  const grupos=ordemCobrancaMassa(gruposSelecionadosCobrancaMassa());
  if(!grupos.length)return alert('Não há boletos selecionados e prontos para emissão.');
  for(const g of grupos)for(const p of g.parcelas){
    const aviso=alertaEncargosV627(p,codigoBancoCobranca(g.rel.banco));
    if(aviso)return alert(aviso+' O lote não foi iniciado.');
  }
  const totalBoletos=grupos.reduce((n,g)=>n+g.parcelas.length,0), totalValor=grupos.reduce((n,g)=>n+g.valorTotal,0);
  const qtdBB=grupos.filter(g=>codigoBancoCobranca(g.rel.banco)==='bb').reduce((n,g)=>n+g.parcelas.length,0);
  const qtdBR=grupos.filter(g=>codigoBancoCobranca(g.rel.banco)==='bradesco').reduce((n,g)=>n+g.parcelas.length,0);
  const bloqueados=grupos.flatMap(g=>g.parcelas).filter(p=>['enviando','resultado_incerto','emitido'].includes(String(p.lote_estado||'').toLowerCase()));
  if(bloqueados.length)return alert(`${bloqueados.length} parcela(s) possuem estado de lote que impede novo envio (ENVIANDO, RESULTADO INCERTO ou EMITIDO).\n\nAtualize a fila e confira esses títulos antes de continuar.`);
  const salvarPdfs=window.showDirectoryPicker?confirm('Deseja SALVAR OS PDFs NA PASTA durante a emissão?\n\nOK = emitir e salvar PDFs por cliente.\nCancelar = emitir somente no banco (mais rápido); os boletos continuam disponíveis no Histórico para impressão posterior.'):false;
  const pasta=salvarPdfs?await escolherPastaCobrancaMassa():null;
  if(salvarPdfs&&!pasta)return;
  if(!confirm(`EMISSÃO EM MASSA — CONFERÊNCIA FINAL\n\nEncargos padrão para ambos os bancos: multa 2% após vencimento e juros de mora 5% ao mês.\n\nClientes: ${grupos.length}\nBoletos: ${totalBoletos}\nBanco do Brasil: ${qtdBB}\nBradesco: ${qtdBR}\nTotal: ${cobMoeda(totalValor)}\n\nV279 registrará o estado de cada parcela antes e depois de falar com o banco. Continuar?`))return;
  const palavra=prompt('Digite exatamente EMITIR LOTE para confirmar a emissão real dos boletos selecionados:');
  if(String(palavra||'').trim().toUpperCase()!=='EMITIR LOTE')return alert('Emissão em massa cancelada. Nenhum novo envio foi iniciado.');
  const loteId=cobLoteIdV279();
  const loteCodigo=cobLoteCodigoV280(loteId);
  const btn=document.getElementById('btnEmitirMassa');if(btn){btn.disabled=true;btn.textContent='Emitindo lote...';}
  const resultados=[];
  const progresso457=criarProgressoCobrancaMassaV457(totalBoletos,!!pasta);
  try{
    // Primeiro grava o identificador do lote em TODAS as parcelas. Se o SQL não existir,
    // nada é enviado a BB/Bradesco.
    for(const g of grupos)for(const p of g.parcelas)await marcarFilaLoteV279(p,'aguardando',loteId,{lote_erro:null});
    for(const g of grupos){
      const cod=codigoBancoCobranca(g.rel.banco),blobsGrupo=[],okGrupo=[];
      for(const p of g.parcelas){
        progresso457.atualizar('Emitindo: '+String(g.rel.nome||'Cliente')+' — parcela '+String(p.parcela_numero||1));
        let iniciouPost=false;
        try{
          await incrementarTentativaLoteV279(p,loteId);
          iniciouPost=true;
          let ret,blob=null;
          if(cod==='bb'){
            if(typeof window.emitirBoletoBancoIntegrado!=='function')throw new Error('Motor Banco do Brasil indisponível.');
            ret=await window.emitirBoletoBancoIntegrado(p,g);blob=ret?.blob||null;
            if(!blob&&ret?.base64){const bin=atob(String(ret.base64).replace(/^data:application\/pdf;base64,/,''));const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);blob=new Blob([arr],{type:'application/pdf'});}
          }else if(cod==='bradesco'){
            ret=await emitirBradescoOperacional(p,{confirmar:false});
            const rr=ret?.registro||{};
            if(!(Number(rr.http_status)>=200&&Number(rr.http_status)<300)){
              // V321 — preserva a rejeição como segura, mas mostra o motivo real devolvido
              // pelo Bradesco para permitir corrigir somente o cadastro/campo recusado.
              const detalhe=String(ret?.detalhe_bradesco||rr?.detalhe_bradesco||bradescoDetalheResposta(rr?.resposta_bradesco)||'').trim();
              const erro=new Error(`Bradesco HTTP ${rr.http_status||'—'}${detalhe?` — ${detalhe}`:''}`);
              erro.bradescoResponse=rr?.resposta_bradesco||ret;
              throw erro;
            }
            if(pasta)blob=await obterBlobBoletoBradescoMassa(ret);
          }else throw new Error('Banco sem integração de emissão.');
          await marcarFilaLoteV279(p,'emitido',loteId,{lote_erro:null});
          // V281: emissão bancária terminou aqui. Qualquer falha de PDF abaixo NÃO altera o título para resultado incerto.
          let pdfErro=null;
          if(pasta&&cod==='bradesco'){
            try{
              // Primeiro tenta PDF/base64/URL oficial. Se o Bradesco não devolver arquivo,
              // gera automaticamente a mesma via usada pelo botão azul "Visualizar boleto".
              if(!blob){
                // V282: o endpoint Bradesco devolve o ID persistido em registro.historico.id,
                // e não em registro.id. Busca a linha já atualizada no Supabase para usar
                // exatamente os mesmos dados que alimentam o botão azul "Visualizar boleto".
                const rrBr=ret?.registro||{};
                const idHistorico=String(rrBr?.historico?.id||rrBr?.id_historico||p?.id||'').trim();
                // V283: primeiro extrai recursivamente linha digitável/código de barras do retorno
                // real do Bradesco e persiste no Histórico. Isto corrige respostas onde esses
                // campos vêm aninhados e a V282 não os encontrava.
                let reg=await completarDadosBoletoBradescoV283(ret,p,idHistorico);
                if(idHistorico){
                  const qHist=await banco.from('cobrancas_bancarias').select('*').eq('id',idHistorico).maybeSingle();
                  if(!qHist.error&&qHist.data)reg={...reg,...qHist.data};
                }
                if(!reg)throw new Error('Boleto Bradesco foi emitido, mas o registro atualizado do Histórico não pôde ser localizado para gerar o PDF.');
                if(!String(reg.linha_digitavel||'').trim()){
                  throw new Error('Boleto Bradesco emitido, porém a resposta bancária não trouxe a linha digitável necessária para montar a via. O título NÃO será reemitido; PDF marcado como pendente.');
                }
                blob=await gerarBlobVisualizacaoBradescoV281(reg);
              }
              if(!blob)throw new Error('Boleto emitido, mas não foi possível gerar o PDF automaticamente.');
              // V346: aguarda todas as parcelas para salvar um único PDF por cliente.
              // O status 'salvo' só será marcado depois da gravação efetiva do arquivo.

            }catch(ePdf){
              pdfErro=mensagemErroV279(ePdf);
              await marcarPdfLoteV281(p,'pendente',pdfErro);
              console.warn('V281: boleto Bradesco emitido; PDF pendente.',ePdf);
            }
          }
          if(blob)blobsGrupo.push(blob);const rr={ok:true,g,p,ret,blob,loteId,pdfErro};resultados.push(rr);okGrupo.push(rr);progresso457.s.emitidos++;progresso457.s.concluidos++;progresso457.atualizar('Boleto emitido: '+String(g.rel.nome||'Cliente'));
        }catch(e){
          const seguro=iniciouPost&&erroSeguroParaNovaTentativaV279(e);
          const estado=iniciouPost?(seguro?'erro_seguro':'resultado_incerto'):'erro_seguro';
          try{await marcarFilaLoteV279(p,estado,loteId,{lote_erro:mensagemErroV279(e)})}catch(e2){console.error('V279: falha ao registrar estado do lote',e2)}
          resultados.push({ok:false,g,p,erro:e,estado,loteId});progresso457.s.erros++;progresso457.s.concluidos++;progresso457.atualizar('Erro na parcela '+String(p.parcela_numero||1));
          // Resultado incerto é barreira de segurança: para o lote inteiro. Não avançamos
          // para novos títulos até o operador conferir o banco.
          if(estado==='resultado_incerto')throw Object.assign(new Error(`RESULTADO INCERTO em ${g.rel.nome}, parcela ${p.parcela_numero||1}. O lote foi interrompido para evitar duplicidade. Confira o banco antes de qualquer nova tentativa.`),{v279Interromper:true});
        }
      }
      // V346 — Bradesco: agrupar as parcelas emitidas deste relatório em um único PDF.
      // Em caso de falha de alguma parcela, preservar PDFs individuais e avisar;
      // nunca anunciar um arquivo parcial como se estivesse completo.
      if(pasta&&cod==='bradesco'&&okGrupo.length){
        const completos=okGrupo.every(x=>x.blob&&!x.pdfErro)&&okGrupo.length===g.parcelas.length;
        if(completos){
          try{
            const ordenados=[...okGrupo].sort((a,b)=>String(a.p.vencimento||'').localeCompare(String(b.p.vencimento||''))||Number(a.p.parcela_numero||0)-Number(b.p.parcela_numero||0));
            const combinado=await mesclarPdfsBb(ordenados.map(x=>x.blob));
            const nome=nomePadraoBoletoV325(g.rel.nome,g.rel.numero_nf||g.rel.numero_titulo||g.parcelas[0]?.numero_nf||'BOLETOS');
            await salvarBlobNaPastaCobrancaMassa(pasta,nome,combinado);
            for(const x of okGrupo){x.blobCombinado=combinado;await marcarPdfLoteV281(x.p,'salvo',null);progresso457.s.salvos++;progresso457.atualizar('PDF salvo na pasta');}
          }catch(eAgrupar){
            console.warn('V346: não foi possível agrupar Bradesco; salvando parcelas separadamente.',eAgrupar);
            for(const x of okGrupo){
              try{await salvarBlobNaPastaCobrancaMassa(pasta,nomeArquivoBoletoMassa(g,x.p),x.blob);await marcarPdfLoteV281(x.p,'salvo',null);progresso457.s.salvos++;progresso457.atualizar('PDF salvo na pasta');}
              catch(e){x.pdfErro=mensagemErroV279(e);await marcarPdfLoteV281(x.p,'pendente',x.pdfErro)}
            }
            alert(`Os boletos de ${g.rel.nome} foram emitidos, mas não puderam ser agrupados. As parcelas disponíveis foram salvas individualmente.\n\n${mensagemErroV279(eAgrupar)}`);
          }
        }else{
          for(const x of okGrupo.filter(x=>x.blob&&!x.pdfErro)){
            try{await salvarBlobNaPastaCobrancaMassa(pasta,nomeArquivoBoletoMassa(g,x.p),x.blob);await marcarPdfLoteV281(x.p,'salvo',null);progresso457.s.salvos++;progresso457.atualizar('PDF salvo na pasta');}
            catch(e){x.pdfErro=mensagemErroV279(e);await marcarPdfLoteV281(x.p,'pendente',x.pdfErro)}
          }
          alert(`Atenção: ${g.rel.nome} teve ${okGrupo.length} de ${g.parcelas.length} boleto(s) emitido(s) neste lote. PDFs disponíveis foram salvos separadamente; não foi gerado um PDF agrupado incompleto.`);
        }
      }
      if(pasta&&cod==='bb'&&blobsGrupo.length){const combinado=await mesclarPdfsBb(blobsGrupo);const nome=nomePdfImpressaoNormalBb(g.parcelas);await salvarBlobNaPastaCobrancaMassa(pasta,nome,combinado);okGrupo.forEach(x=>x.blobCombinado=combinado);}
    }
  }catch(e){
    if(!e?.v279Interromper)alert('O lote foi interrompido antes de continuar.\n\n'+mensagemErroV279(e));
    else alert(mensagemErroV279(e));
  }finally{
    progresso457.atualizar('Finalizando e atualizando o Histórico...');
    cobrancaMassaArquivosEmitidos=resultados.filter(x=>x.ok&&x.blob);
    const ok=resultados.filter(x=>x.ok).length;
    const seguros=resultados.filter(x=>!x.ok&&x.estado==='erro_seguro').length;
    const incertos=resultados.filter(x=>!x.ok&&x.estado==='resultado_incerto').length;
    const okBR=resultados.filter(x=>x.ok&&codigoBancoCobranca(x.g.rel.banco)==='bradesco').length,okBB=resultados.filter(x=>x.ok&&codigoBancoCobranca(x.g.rel.banco)==='bb').length;
    const arquivosBR=resultados.filter(x=>x.ok&&codigoBancoCobranca(x.g.rel.banco)==='bradesco'&&x.blob).length;
    const semArquivoBR=resultados.filter(x=>x.ok&&codigoBancoCobranca(x.g.rel.banco)==='bradesco'&&(!x.blob||x.pdfErro)).length;
    if(resultados.length)mostrarBalaoSistema?.('Lote bancário V279',`Lote ${loteCodigo}: ${ok} emitido(s) (${okBB} BB • ${okBR} Bradesco) • ${seguros} rejeitado(s) seguro(s) • ${incertos} resultado(s) incerto(s)${pasta?` • ${arquivosBR} Bradesco salvo(s) na pasta`:''}${semArquivoBR?` • ${semArquivoBR} Bradesco com PDF pendente`:''}.`);
    if(seguros||incertos){
      const msg=resultados.filter(x=>!x.ok).map(x=>`${x.estado==='resultado_incerto'?'⚠ RESULTADO INCERTO':'↻ ERRO SEGURO'} • ${x.g.rel.nome} • parcela ${x.p.parcela_numero||1}/${x.p.parcela_total||1}: ${mensagemErroV279(x.erro)}`).join('\n');
      alert(`RESUMO DO LOTE ${loteCodigo}\n\nEmitidos: ${ok}\nErros seguros para corrigir e tentar manualmente depois: ${seguros}\nResultados incertos (NÃO REEMITIR antes de conferir o banco): ${incertos}\n\n${msg.slice(0,3500)}`);
    }
    try{await carregarFilaCobrancaMassa();await carregarCobrancasBancarias();}catch(e){console.warn(e)}
    progresso457.atualizar('Lote finalizado');progresso457.fechar();
    if(btn){btn.disabled=false;btn.textContent='💳 Emitir em massa';}
  }
}

/* =========================================================
   V146 — BANCO DO BRASIL: CNPJ DO TITULAR + CERTIFICADO A1
   ========================================================= */
function bbAdminKey(){return sessionStorage.getItem('integrations_admin_key')||localStorage.getItem('integrations_admin_key')||''}
// V315 — autorização simples para perfis operacionais (inclusive Cobrança).
// Em um computador novo, pede somente a Senha Mestre uma vez e troca por um token de dispositivo.

function solicitarSenhaMestreBancariaProtegidaV522(){
  return new Promise(resolve=>{
    const focoAnterior=document.activeElement;
    const fundo=document.createElement('div');
    fundo.style.cssText='position:fixed;inset:0;z-index:2147483645;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(17,14,34,.66)';
    const caixa=document.createElement('form');
    caixa.setAttribute('role','dialog');
    caixa.setAttribute('aria-modal','true');
    caixa.setAttribute('aria-labelledby','tituloSenhaBancariaProtegida');
    caixa.style.cssText='box-sizing:border-box;background:#fff;color:#292337;border-radius:16px;box-shadow:0 15px 50px #0004;width:min(420px,100%);padding:26px;font-family:Arial,sans-serif';
    caixa.innerHTML=`<h3 id="tituloSenhaBancariaProtegida" style="color:#5a4fa3;margin:0 0 12px">🔐 Acesso aos relatórios bancários</h3><p style="font-size:14px;line-height:1.5">Digite a Senha Mestre de Integrações para autorizar este computador. A digitação fica oculta.</p><label for="senhaBancariaProtegida" style="display:block;font-weight:600;margin-bottom:8px">Senha mestre</label><input id="senhaBancariaProtegida" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required style="box-sizing:border-box;width:100%;font-size:16px;height:44px;padding:10px;border:1px solid #bbb1df;border-radius:8px"><div style="margin-top:20px;display:flex;gap:10px;justify-content:flex-end"><button type="button" data-cancelar style="padding:11px 16px;border:1px solid #ccc;background:white;border-radius:8px;cursor:pointer">Cancelar</button><button type="submit" style="padding:11px 16px;background:#5a4fa3;color:white;border:0;border-radius:8px;cursor:pointer">Autorizar</button></div>`;
    fundo.appendChild(caixa);
    const campo=caixa.querySelector('#senhaBancariaProtegida');
    function fechar(valor){
      document.removeEventListener('keydown',tecla);
      campo.value='';
      fundo.remove();
      if(focoAnterior && typeof focoAnterior.focus==='function')focoAnterior.focus();
      resolve(valor);
    }
    function tecla(e){if(e.key==='Escape'){e.preventDefault();fechar(null)}}
    caixa.addEventListener('submit',e=>{e.preventDefault();if(campo.value.trim())fechar(campo.value.trim());});
    caixa.querySelector('[data-cancelar]').addEventListener('click',()=>fechar(null));
    fundo.addEventListener('click',e=>{if(e.target===fundo)fechar(null)});
    document.addEventListener('keydown',tecla);
    document.body.appendChild(fundo);
    campo.focus();
  });
}

async function garantirAutorizacaoIntegracoesV315(forcar=false){
  if(!forcar&&bbAdminKey())return bbAdminKey();
  if(forcar){sessionStorage.removeItem('integrations_admin_key');localStorage.removeItem('integrations_admin_key');}
  const senha=String(await solicitarSenhaMestreBancariaProtegidaV522()||'').trim();
  if(!senha)throw new Error('Autorização bancária cancelada.');
  const r=await fetch('/api/integracoes?action=validar-chave',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':senha,'x-device-name':'Sofisticatto Financeiro - '+(navigator.userAgentData?.platform||navigator.platform||'computador')},body:JSON.stringify({device_name:'Sofisticatto Financeiro - '+(navigator.userAgentData?.platform||navigator.platform||'computador')})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||j.ok===false)throw new Error(j.erro||'Senha Mestre inválida.');
  const token=String(j.device_token||'').trim();
  if(!token)throw new Error('O servidor não retornou a autorização deste computador.');
  sessionStorage.setItem('integrations_admin_key',token);localStorage.setItem('integrations_admin_key',token);
  return token;
}
function bbSetAdminStatus(texto,tipo='pendente'){
  const e=document.getElementById('bbAdminKeyStatus');if(!e)return;
  e.textContent=texto;e.className=`bb-admin-status ${tipo}`;
}
async function salvarChaveAdminBancoBB(){
  const el=document.getElementById('bbIntegrationsAdminKey');const v=String(el?.value||'').trim();
  if(!v)return alert('Informe a Senha Mestre de Integrações ou use um dispositivo já autorizado.');
  bbSetAdminStatus('Validando…','pendente');
  try{
    const r=await fetch('/api/integracoes?action=validar-chave',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':v},body:'{}'});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||j.ok===false)throw new Error(j.erro||'Chave administrativa inválida ou não configurada no servidor.');
    const autorizado=j.device_token||v; sessionStorage.setItem('integrations_admin_key',autorizado); localStorage.setItem('integrations_admin_key',autorizado);
    bbSetAdminStatus('Validada','ok');
    await carregarStatusBancoBB(true);
  }catch(e){
    sessionStorage.removeItem('integrations_admin_key');
    bbSetAdminStatus('Inválida','erro');
    alert('Não foi possível validar a chave administrativa.\n\n'+e.message);
  }
}
function limparChaveAdminBancoBB(){
  sessionStorage.removeItem('integrations_admin_key');
  const el=document.getElementById('bbIntegrationsAdminKey');if(el)el.value='';
  bbSetAdminStatus('Não validada','pendente');
  bbAviso('Informe a chave administrativa das integrações para consultar e atualizar o Banco do Brasil.','alerta');
}
function bbAmbiente(){return document.getElementById('bbAmbiente')?.value==='teste'?'teste':'producao'}
function bbDiagSet(id,texto,tipo='pendente'){
  const e=document.getElementById(id);if(!e)return;
  e.textContent=texto;
  e.style.color=tipo==='ok'?'#16794a':tipo==='erro'?'#b3261e':tipo==='aviso'?'#8a6500':'#5f5871';
}
async function executarDiagnosticoBancoBB(){
  const btn=document.getElementById('btnBbDiagnostico');
  const det=document.getElementById('bbDiagDetalhe');
  const chave=bbAdminKey();
  const detalhes=[];
  if(btn){btn.disabled=true;btn.textContent='⏳ Verificando...';}
  ['bbDiagAdmin','bbDiagSupabase','bbDiagOAuth','bbDiagApi'].forEach(id=>bbDiagSet(id,'Verificando...','pendente'));
  try{
    // 1) Chave administrativa: testa exatamente o cabeçalho usado pelas rotas protegidas.
    if(!chave){
      bbDiagSet('bbDiagAdmin','CHAVE NÃO INFORMADA','erro');
      detalhes.push('• Chave administrativa: informe e valide a INTEGRATIONS_ADMIN_KEY nesta tela.');
    }else{
      try{
        const r=await fetch('/api/integracoes?action=validar-chave',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:'{}'});
        const x=await r.json().catch(()=>({}));
        if(!r.ok||x.ok===false)throw new Error(x.erro||`HTTP ${r.status}`); if(x.device_token){sessionStorage.setItem('integrations_admin_key',x.device_token);localStorage.setItem('integrations_admin_key',x.device_token);}
        bbDiagSet('bbDiagAdmin','OK','ok');
        bbSetAdminStatus('Validada','ok');
        detalhes.push('• Chave administrativa: OK.');
      }catch(e){
        bbDiagSet('bbDiagAdmin','ERRO','erro');
        detalhes.push('• Chave administrativa: '+e.message);
      }
    }

    // 2) Supabase: usa o SDK normal do portal (com apikey), não uma URL REST aberta manualmente.
    try{
      const cli=await carregarSupabase();
      const r=await cli.from('email_clientes').select('id').limit(1);
      if(r.error)throw new Error(r.error.message||'Falha na consulta Supabase.');
      bbDiagSet('bbDiagSupabase','OK','ok');
      detalhes.push('• Supabase: OK (SDK e chave pública funcionando).');
    }catch(e){
      bbDiagSet('bbDiagSupabase','ERRO','erro');
      detalhes.push('• Supabase: '+e.message);
    }

    // Os testes do BB dependem da chave administrativa.
    if(!chave){
      bbDiagSet('bbDiagOAuth','AGUARDANDO CHAVE','aviso');
      bbDiagSet('bbDiagApi','AGUARDANDO CHAVE','aviso');
    }else{
      try{
        const o=await bbReq('testar');
        if(!o?.teste?.token_recebido)throw new Error('OAuth respondeu sem access_token.');
        bbDiagSet('bbDiagOAuth','OK','ok');
        detalhes.push('• OAuth Banco do Brasil: OK.');
      }catch(e){
        bbDiagSet('bbDiagOAuth','ERRO','erro');
        detalhes.push('• OAuth Banco do Brasil: '+e.message);
      }
      try{
        const agencia=String(document.getElementById('bbTesteAgencia')?.value||'03483').replace(/\D/g,'');
        const conta=String(document.getElementById('bbTesteConta')?.value||'19039').replace(/\D/g,'');
        const a=await bbReq('testar-api',{method:'POST',body:{agencia,conta}});
        bbDiagSet('bbDiagApi',`OK • HTTP ${a?.teste?.status||200}`,'ok');
        detalhes.push(`• API Cobranças v2: OK${a?.teste?.status?' (HTTP '+a.teste.status+')':''}.`);
      }catch(e){
        bbDiagSet('bbDiagApi','ERRO','erro');
        detalhes.push('• API Cobranças v2: '+e.message);
      }
    }
  }finally{
    if(det)det.textContent=detalhes.join('\n')||'Diagnóstico concluído.';
    if(btn){btn.disabled=false;btn.textContent='🔎 Executar diagnóstico';}
  }
}
async function bbReq(action,{method='GET',body,raw=false,_tentativa=0}={}){
  const perfilCobranca=usuarioEhCobrancaV293()||usuarioEhBancoV562();
  const acoesCobranca=new Set(['emitir-boleto','verificar-titulo','consultar-boleto','sincronizar-status','listar-pendencias-carteira','diagnosticar-titulo-externo']);
  if(perfilCobranca && (!acoesCobranca.has(action)||method!=='POST'))throw new Error('Operação BB não permitida para o perfil Cobrança.');
  if(perfilCobranca&&action==='sincronizar-status'&&!body?.id&&!['planejar','lote'].includes(body?.modo))throw new Error('Perfil Cobrança: atualização permitida por título ou pelos lotes do botão Atualizar todos.');
  const chave=perfilCobranca?'':await garantirAutorizacaoIntegracoesV315(false);
  const amb=perfilCobranca?'producao':bbAmbiente();
  const r=await fetch(`/api/banco-bb?action=${encodeURIComponent(action)}&ambiente=${encodeURIComponent(amb)}`,{
    method,credentials:'same-origin',
    headers:{...(chave?{'x-integrations-admin-key':chave}:{}),...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify({...body,ambiente:amb}):undefined
  });
  if(r.status===401&&!perfilCobranca&&_tentativa===0){await garantirAutorizacaoIntegracoesV315(true);return bbReq(action,{method,body,raw,_tentativa:1});}
  if(raw){if(!r.ok){let j={};try{j=await r.json()}catch{}throw new Error(j.erro||`HTTP ${r.status}`)}return r}
  const j=await r.json().catch(()=>({}));if(!r.ok||j.ok===false)throw new Error(j.erro||`HTTP ${r.status}`);return j;
}
function bbFmtData(v){if(!v)return '—';const d=new Date(v);return isNaN(d)?'—':d.toLocaleDateString('pt-BR')}
function bbAviso(texto,tipo=''){const e=document.getElementById('bbAvisoCertificado');if(!e)return;e.className=`bb-cert-aviso ${tipo}`.trim();e.textContent=texto}
async function carregarStatusBancoBB(mostrarErro=false){
  const amb=bbAmbiente();
  const keyEl=document.getElementById('bbIntegrationsAdminKey');if(keyEl&&!keyEl.value&&bbAdminKey())keyEl.value=bbAdminKey();
  document.getElementById('bbAmbienteResumo')&&(document.getElementById('bbAmbienteResumo').textContent=amb==='teste'?'Teste':'Produção');
  if(!bbAdminKey()){bbSetAdminStatus('Não validada','pendente');bbAviso('Informe e valide a chave administrativa acima para consultar e atualizar o Banco do Brasil.','alerta');return}
  bbSetAdminStatus('Em uso','ok');
  try{
    const j=await bbReq('status');const c=j.certificado||{}, pend=j.certificado_pendente||{}, cred=j.credenciais||{};
    const status=document.getElementById('bbCertStatusResumo'), val=document.getElementById('bbCertValidadeResumo'), dias=document.getElementById('bbCertDiasResumo'), det=document.getElementById('bbCertDetalhes'), topo=document.getElementById('bbStatusTopo');
    if(status)status.textContent=c.configurado?(c.vencido?'Não exigido • A1 vencido':'Não exigido • A1 armazenado'):'Não exigido';if(val)val.textContent=bbFmtData(c.valido_ate);if(dias)dias.textContent=c.dias_restantes==null?'—':String(c.dias_restantes);
    if(det){let txt=c.configurado?`ATIVO\nTitular: ${c.titular||'—'}\nCNPJ: ${c.cnpj||'—'}\nEmissor: ${c.emissor||'—'}\nValidade: ${bbFmtData(c.valido_de)} até ${bbFmtData(c.valido_ate)}\nCadeia pública: ${c.quantidade_cadeia||'—'} certificado(s)`:'Nenhum certificado A1 ativo neste ambiente.';if(pend.configurado)txt+=`\n\nA1 ARMAZENADO (NÃO EXIGIDO PELA COBRANÇAS V2)\nTitular: ${pend.titular||'—'}\nValidade: ${bbFmtData(pend.valido_ate)}\nO Portal Developers BB informou que esta aplicação não exige mTLS.`;det.textContent=txt;}
    const scopes=document.getElementById('bbScopes');if(scopes&&!scopes.value&&cred.scopes)scopes.value=cred.scopes;
    if(pend.configurado){bbAviso(`✅ Credenciais OAuth podem ser testadas normalmente. A Cobranças v2 desta aplicação não exige mTLS; o A1 salvo fica apenas disponível no portal e não bloqueia a conexão.`,'ok');}
    else if(cred.configuradas){bbAviso(`✅ Credenciais OAuth cadastradas. Cobranças v2: mTLS não exigido. Pronto para testar a autenticação com o BB.`,'ok');if(topo){topo.className='cobranca-bank-status aberto';topo.textContent='BB • Produção Ativa'}}
    else if(c.vencido){bbAviso(`ℹ️ O A1 armazenado venceu em ${bbFmtData(c.valido_ate)}, mas a Cobranças v2 desta aplicação não exige mTLS. Isso não bloqueia o OAuth.`,'alerta');if(topo){topo.className='cobranca-bank-status pendente';topo.textContent='Banco do Brasil • salvar credenciais OAuth'}}
    else if(!cred.configuradas){bbAviso('Salve App Key, Client ID e Client Secret para testar a autenticação OAuth. O A1 não é obrigatório para a Cobranças v2 desta aplicação.','alerta');if(topo){topo.className='cobranca-bank-status pendente';topo.textContent='Banco do Brasil • credenciais pendentes'}}
    else {bbAviso('Configuração bancária carregada. Salve as credenciais OAuth para continuar.','alerta')}
  }catch(e){bbAviso('Não foi possível consultar a configuração: '+e.message,'erro');if(mostrarErro)alert(e.message)}
}
async function salvarCredenciaisBancoBB(){
  try{
    const body={app_key:document.getElementById('bbAppKey')?.value||'',client_id:document.getElementById('bbClientId')?.value||'',client_secret:document.getElementById('bbClientSecret')?.value||'',scopes:document.getElementById('bbScopes')?.value||''};
    if(!confirm(`Salvar/atualizar as credenciais do Banco do Brasil no ambiente de ${bbAmbiente()==='teste'?'TESTE':'PRODUÇÃO'}?`))return;
    const j=await bbReq('salvar-credenciais',{method:'POST',body});
    ['bbAppKey','bbClientId','bbClientSecret'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='' });
    bbAviso('✅ '+j.mensagem,'ok');await carregarStatusBancoBB();
  }catch(e){alert('Não foi possível salvar as credenciais do BB.\n\n'+e.message)}
}
function arquivoParaBase64(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||'').split(',').pop()||'');r.onerror=()=>reject(new Error('Não foi possível ler o arquivo A1.'));r.readAsDataURL(file)})}
async function atualizarCertificadoBancoBB(){
  const file=document.getElementById('bbCertArquivo')?.files?.[0];const senha=document.getElementById('bbCertSenha')?.value||'';
  if(!file)return alert('Selecione o novo certificado A1 (.pfx ou .p12).');if(!senha)return alert('Informe a senha do certificado A1.');
  if(!/\.(pfx|p12)$/i.test(file.name))return alert('Selecione um arquivo .pfx ou .p12.');
  if(!confirm(`Validar e substituir o certificado A1 do ambiente de ${bbAmbiente()==='teste'?'TESTE':'PRODUÇÃO'}?\n\nO sistema só gravará o novo certificado se a senha, validade e estrutura estiverem corretas.`))return;
  bbAviso('Validando o novo certificado A1...','');
  try{
    const base64=await arquivoParaBase64(file);const j=await bbReq('atualizar-certificado',{method:'POST',body:{pfx_base64:base64,senha,nome_arquivo:file.name}});
    document.getElementById('bbCertSenha').value='';document.getElementById('bbCertArquivo').value='';
    bbAviso(`✅ A1 validado e armazenado. Validade: ${bbFmtData(j.certificado?.valido_ate)}. Para a Cobranças v2 desta aplicação, o Portal Developers BB informou que mTLS não é exigido.`,'ok');await carregarStatusBancoBB();
  }catch(e){bbAviso('❌ O certificado atual não foi alterado. '+e.message,'erro');alert('Não foi possível substituir o A1.\n\n'+e.message)}
}
async function baixarCadeiaBancoBB(){
  try{
    const r=await bbReq('cadeia',{raw:true});const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`BB_CADEIA_${bbAmbiente().toUpperCase()}.pem`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    bbAviso('✅ Cadeia PEM pública gerada. Guarde-a para uso futuro caso alguma API do BB venha a exigir mTLS. Para a Cobranças v2 atual, o envio não é necessário.','ok');
  }catch(e){alert('Não foi possível baixar a cadeia pública.\n\n'+e.message)}
}
async function testarConexaoBancoBB(){
  if(!confirm(`Testar a autenticação OAuth do Banco do Brasil no ambiente de ${bbAmbiente()==='teste'?'TESTE':'PRODUÇÃO'}?

A Cobranças v2 desta aplicação não exige mTLS e este teste não emite boleto.`))return;
  bbAviso('Testando autenticação OAuth no Banco do Brasil...','');
  try{
    const j=await bbReq('testar',{method:'POST',body:{}});const t=j.teste||{};
    bbAviso(`✅ Conexão OAuth com o BB realizada. HTTP ${t.status||200}${t.expires_in?` • token válido por ${t.expires_in}s`:''}. Escopos: ${t.scope||'Cobranças v2'}. mTLS não exigido. Nenhum boleto foi emitido.`,'ok');
    const topo=document.getElementById('bbStatusTopo');if(topo){topo.className='cobranca-bank-status aberto';topo.textContent='Banco do Brasil • OAuth validado'}
  }catch(e){
    bbAviso('❌ Falha no teste OAuth com o Banco do Brasil: '+e.message,'erro');
    alert('Teste Banco do Brasil não concluído.\n\n'+e.message+'\n\nAs credenciais não foram apagadas. Confira a mensagem retornada pelo BB e tente novamente.');
  }
}


function bradescoAmbiente(){return document.getElementById('bradescoAmbiente')?.value==='producao'?'producao':'sandbox'}
function bradescoAviso(texto,tipo=''){const e=document.getElementById('bradescoAviso');if(!e)return;e.className=`bb-cert-aviso ${tipo}`.trim();e.textContent=texto}
async function bradescoReq(action,{method='GET',body}={}){
  const chave=bbAdminKey();if(!chave)throw new Error('Informe e valide a chave administrativa das integrações acima.');
  const amb=bradescoAmbiente();
  const r=await fetch(`/api/banco-bradesco?action=${encodeURIComponent(action)}&ambiente=${encodeURIComponent(amb)}`,{method,headers:{'x-integrations-admin-key':chave,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify({...body,ambiente:amb}):undefined});
  const j=await r.json().catch(()=>({}));if(!r.ok||j.ok===false)throw new Error(j.erro||`HTTP ${r.status}`);return j;
}
function lerArquivoTexto(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));r.readAsText(file)})}
function lerArquivoBase64(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||'').split(',').pop()||'');r.onerror=()=>reject(new Error('Não foi possível ler o arquivo P12/PFX.'));r.readAsDataURL(file)})}
async function carregarStatusBradesco(mostrarErro=false){
  const topo=document.getElementById('bradescoStatusTopo'),det=document.getElementById('bradescoCertDetalhes');
  if(!bbAdminKey()){bradescoAviso('Valide a chave administrativa acima para consultar o Bradesco.','alerta');return}
  try{
    const j=await bradescoReq('status'), c=j.credenciais||{}, m=j.mtls||{};
    carregarDadosBancariosBradesco(false).catch(()=>{});
    if(det)det.textContent=m.configurado?`mTLS ARMAZENADO\nOrigem: ${m.origem==='P12/PFX importado pelo portal'?'A1 P12/PFX — PEM extraído automaticamente pelo sistema':(m.origem||'PEM cadastrado')}\nValidade: ${bbFmtData(m.valido_de)} até ${bbFmtData(m.valido_ate)}\nDias restantes: ${m.dias_restantes??'—'}\nFingerprint SHA-256: ${m.fingerprint256||'—'}\nPEM: pronto no backend — nenhum arquivo PEM manual é necessário.`:'Nenhum par mTLS cadastrado neste ambiente.';
    if(c.configuradas&&m.configurado){bradescoAviso('✅ Client ID/Secret e par mTLS estão armazenados. Pronto para validar a configuração local.','ok');if(topo){topo.className='cobranca-bank-status aberto';topo.textContent=`Bradesco • ${bradescoAmbiente()==='producao'?'Produção':'Sandbox'} configurado`}}
    else {bradescoAviso(`Configuração pendente: ${c.configuradas?'credenciais OK':'salvar Client ID/Secret'} • ${m.configurado?'mTLS OK':'salvar certificado + chave privada'}.`,'alerta');if(topo){topo.className='cobranca-bank-status pendente';topo.textContent=`Bradesco • ${bradescoAmbiente()==='producao'?'Produção':'Sandbox'} em configuração`}}
  }catch(e){bradescoAviso('Não foi possível consultar o Bradesco: '+e.message,'erro');if(mostrarErro)alert(e.message)}
}
async function salvarCredenciaisBradesco(){
  try{
    const amb=bradescoAmbiente();
    const body={client_id:document.getElementById('bradescoClientId')?.value||'',client_secret:document.getElementById('bradescoClientSecret')?.value||''};
    if(!confirm(`Salvar/atualizar Client ID e Client Secret do Bradesco no ambiente ${amb==='producao'?'PRODUÇÃO':'SANDBOX'}?\n\nOs dados serão armazenados criptografados no backend.`))return;
    const j=await bradescoReq('salvar-credenciais',{method:'POST',body});
    ['bradescoClientId','bradescoClientSecret'].forEach(id=>{const e=document.getElementById(id);if(e)e.value=''});bradescoAviso('✅ '+j.mensagem,'ok');await carregarStatusBradesco();
  }catch(e){alert('Não foi possível salvar as credenciais Bradesco.\n\n'+e.message)}
}
function bradescoDadosAviso(texto,tipo=''){const e=document.getElementById('bradescoDadosAviso');if(!e)return;e.className=`bb-cert-aviso ${tipo}`.trim();e.textContent=texto}
async function carregarDadosBancariosBradesco(mostrarErro=false){
  if(!bbAdminKey()){bradescoDadosAviso('Valide a chave administrativa para consultar os dados bancários.','alerta');return}
  try{
    const j=await bradescoReq('obter-dados-bancarios'),d=j.dados_bancarios||{},c=d.campos||{};
    const nomes={cnpj:'CNPJ',agencia:'Agência',conta:'Conta',carteira:'Carteira',cedente:'Cedente',negociacao:'Negociação'};
    const resumo=Object.entries(c).filter(([,v])=>v).map(([k,v])=>`${nomes[k]||k}: ${v}`).join(' • ');
    bradescoDadosAviso(d.configurados?`✅ Dados bancários configurados no backend. ${resumo}`:`Configuração bancária ainda incompleta. ${resumo}`.trim(),d.configurados?'ok':'alerta');
  }catch(e){bradescoDadosAviso('❌ Não foi possível consultar: '+e.message,'erro');if(mostrarErro)alert(e.message)}
}
function preverNegociacaoBradesco(){
  const dig=v=>String(v||'').replace(/\D/g,'');
  const ag=dig(document.getElementById('bradescoCfgAgencia')?.value||'');
  const ct=dig(document.getElementById('bradescoCfgConta')?.value||'');
  const manual=dig(document.getElementById('bradescoCfgNegociacao')?.value||'');
  const out=document.getElementById('bradescoNegociacaoPreview'); if(!out)return;
  if(manual){out.textContent=manual.length===18?'Nº negociação: será usado o valor manual de 18 dígitos.':`Nº negociação manual: ${manual.length}/18 dígitos.`;return;}
  if(!ag&&!ct){out.textContent='Nº negociação será gerado automaticamente no backend quando agência e conta forem informadas.';return;}
  if(ag.length>4||ct.length>7){out.textContent='⚠ Agência deve ter até 4 números e conta até 7, ambas sem dígito verificador.';return;}
  if(!ag||!ct){out.textContent='Informe agência e conta, sem DV, para visualizar a composição.';return;}
  const n=ag.padStart(4,'0')+'0000000'+ct.padStart(7,'0');
  out.textContent=`Prévia: ${ag.padStart(4,'0')} + 0000000 + ${ct.padStart(7,'0')} = ${n} (18 dígitos)`;
}
async function salvarDadosBancariosBradesco(){
  if(!bbAdminKey())return alert('Valide a chave administrativa antes de salvar.');
  const get=id=>document.getElementById(id)?.value||'';
  const body={cnpj:get('bradescoCfgCnpj'),agencia:get('bradescoCfgAgencia'),conta:get('bradescoCfgConta'),carteira:get('bradescoCfgCarteira'),cedente:get('bradescoCfgCedente'),negociacao:get('bradescoCfgNegociacao')};
  const ag=String(body.agencia||'').replace(/\D/g,''),ct=String(body.conta||'').replace(/\D/g,''),neg=String(body.negociacao||'').replace(/\D/g,'');
  if(ag&&ag.length>4)return alert('Agência: informe somente os números sem o dígito verificador (máximo 4).');
  if(ct&&ct.length>7)return alert('Conta: informe somente os números sem o dígito verificador (máximo 7).');
  if(neg&&neg.length!==18)return alert('Se preencher Nº negociação manualmente, informe exatamente 18 números. Caso contrário, deixe vazio para o sistema gerar automaticamente.');
  if(!confirm(`Salvar/atualizar os dados bancários do contrato Bradesco em ${bradescoAmbiente()==='producao'?'PRODUÇÃO':'SANDBOX'}?`))return;
  try{
    const j=await bradescoReq('salvar-dados-bancarios',{method:'POST',body});
    ['bradescoCfgCnpj','bradescoCfgAgencia','bradescoCfgConta','bradescoCfgCarteira','bradescoCfgCedente','bradescoCfgNegociacao'].forEach(id=>{const e=document.getElementById(id);if(e)e.value=''});
    bradescoDadosAviso('✅ '+j.mensagem+' Os campos foram limpos por segurança.','ok');
    await carregarDadosBancariosBradesco();
  }catch(e){bradescoDadosAviso('❌ '+e.message,'erro');alert('Não foi possível salvar os dados bancários Bradesco.\n\n'+e.message)}
}
async function salvarMtlsBradescoP12(){
  const file=document.getElementById('bradescoP12')?.files?.[0], senha=document.getElementById('bradescoP12Senha')?.value||'';
  if(!file)return alert('Selecione o arquivo do certificado A1 (.p12 ou .pfx).');
  if(!senha)return alert('Informe a senha do certificado A1. Ela será usada somente para abrir o arquivo e não será armazenada.');
  if(file.size>1024*1024)return alert('O arquivo P12/PFX parece maior que o esperado. Confirme se selecionou o certificado A1 correto.');
  if(!confirm(`Importar e validar o certificado A1 do Bradesco em ${bradescoAmbiente()==='producao'?'PRODUÇÃO':'SANDBOX'}?\n\nA senha será usada somente nesta operação e não será armazenada.`))return;
  try{
    bradescoAviso('⏳ Validando o P12/PFX e conferindo certificado + chave privada...','');
    const p12_base64=await lerArquivoBase64(file);
    const j=await bradescoReq('salvar-mtls-p12',{method:'POST',body:{p12_base64,p12_senha:senha}});
    document.getElementById('bradescoP12').value='';document.getElementById('bradescoP12Senha').value='';
    bradescoAviso('✅ '+j.mensagem,'ok');await carregarStatusBradesco();
  }catch(e){
    const s=document.getElementById('bradescoP12Senha');if(s)s.value='';
    bradescoAviso('❌ O certificado A1 não foi alterado. '+e.message,'erro');alert('Não foi possível importar o certificado A1 Bradesco.\n\n'+e.message);
  }
}

async function salvarMtlsBradesco(){
  const cert=document.getElementById('bradescoCertPublico')?.files?.[0], key=document.getElementById('bradescoChavePrivada')?.files?.[0];
  if(!cert||!key)return alert('Selecione o certificado público e a chave privada correspondente.');
  if(!confirm(`Validar e armazenar o par mTLS do Bradesco em ${bradescoAmbiente()==='producao'?'PRODUÇÃO':'SANDBOX'}?\n\nA chave privada permanece criptografada no backend e não é devolvida ao navegador.`))return;
  try{
    const [cert_pem,key_pem]=await Promise.all([lerArquivoTexto(cert),lerArquivoTexto(key)]);const j=await bradescoReq('salvar-mtls',{method:'POST',body:{cert_pem,key_pem}});
    document.getElementById('bradescoCertPublico').value='';document.getElementById('bradescoChavePrivada').value='';bradescoAviso('✅ '+j.mensagem,'ok');await carregarStatusBradesco();
  }catch(e){bradescoAviso('❌ O par mTLS não foi alterado. '+e.message,'erro');alert('Não foi possível salvar o mTLS Bradesco.\n\n'+e.message)}
}
async function validarConfiguracaoBradesco(){
  bradescoAviso('Validando credenciais armazenadas e correspondência do certificado mTLS...','');
  try{const j=await bradescoReq('validar-configuracao',{method:'POST',body:{}});bradescoAviso('✅ '+j.mensagem+' A emissão real continua bloqueada.','ok');const topo=document.getElementById('bradescoStatusTopo');if(topo){topo.className='cobranca-bank-status aberto';topo.textContent='Bradesco • Sandbox pronto para teste da API'}}
  catch(e){bradescoAviso('❌ '+e.message,'erro');alert('Validação Bradesco não concluída.\n\n'+e.message)}
}
async function testarAutenticacaoBradesco(){
  const amb=bradescoAmbiente(), rotulo=amb==='producao'?'Produção':'Sandbox';
  const out=document.getElementById('bradescoTesteExternoStatus'), btn=document.getElementById('btnTesteExternoBradesco');
  if(!confirm(`Executar somente o teste de autenticação mTLS/OAuth no Bradesco ${rotulo}?\n\nEste teste chama somente o endpoint de token. Nenhum boleto será emitido, alterado, baixado ou consultado.`))return;
  if(out)out.innerHTML=`⏳ Conectando ao autorizador do Bradesco ${rotulo} via mTLS...`;if(btn)btn.disabled=true;
  try{const j=await bradescoReq('testar-autenticacao',{method:'POST',body:{}});const t=j.teste||{};if(out)out.innerHTML=`✅ <b>Autenticação Bradesco ${rotulo} aprovada.</b><br>HTTP ${t.http_status||200} • Token ${t.token_type||'Bearer'}${t.expires_in?` • validade ${t.expires_in}s`:''}${t.scope?` • escopo ${escaparHtmlEmail(String(t.scope))}`:''}<br><span class="bb-cert-ajuda">Somente OAuth/mTLS foi testado. Nenhum endpoint de cobrança foi chamado e o token não é exibido no navegador.</span>`;bradescoAviso(`✅ Comunicação mTLS/OAuth com o Bradesco ${rotulo} validada. Emissão continua bloqueada.`,'ok');}
  catch(e){if(out)out.innerHTML=`❌ <b>Falha no teste externo:</b> ${escaparHtmlEmail(e.message)}`;bradescoAviso(`❌ O Bradesco ${rotulo} não autenticou esta configuração. Nenhum boleto foi emitido.`,'erro');}
  finally{if(btn)btn.disabled=false}
}

async function consultarPendentesBradescoSandbox(){
  if(bradescoAmbiente()!=='sandbox')return alert('A consulta está liberada somente para o Sandbox.');
  const out=document.getElementById('bradescoConsultaPendentesStatus'),btn=document.getElementById('btnConsultarPendentesBradesco');
  if(!confirm('Consultar o recurso oficial de títulos pendentes no Bradesco Sandbox?\n\nSerá usado o payload demonstrativo publicado pelo próprio Swagger do Sandbox. Nenhum boleto será registrado, alterado ou baixado.'))return;
  if(out)out.innerHTML='⏳ Autenticando via mTLS/OAuth e consultando o recurso oficial de títulos pendentes...';if(btn)btn.disabled=true;
  try{
    const j=await bradescoReq('consultar-pendentes',{method:'POST',body:{}}),c=j.consulta||{};
    const qtd=c.qtdeTitulos==null?'—':c.qtdeTitulos,valor=c.vtotTitulos==null?'—':c.vtotTitulos;
    if(out)out.innerHTML=`✅ <b>API Cobrança Bradesco Sandbox respondeu HTTP ${c.http_status||200}.</b><br>${escaparHtmlEmail(String(c.mensagem||'Operação realizada com sucesso.'))}<br>Títulos retornados: <b>${escaparHtmlEmail(String(qtd))}</b> • Valor total informado: <b>${escaparHtmlEmail(String(valor))}</b>${c.pagina!=null?` • Página: ${escaparHtmlEmail(String(c.pagina))}`:''}<br><span class="bb-cert-ajuda">Consulta somente leitura. Nenhum boleto foi registrado, alterado ou baixado.</span>`;
    bradescoAviso('✅ Autenticação e API de títulos pendentes do Bradesco Sandbox validadas.','ok');
  }catch(e){
    let dica='';const m=String(e.message||'');if(/403|proibid|permiss/i.test(m))dica=' O Bradesco autenticou a chamada, mas o recurso pode não estar vinculado à credencial/aplicação usada.';else if(/401|token|mTLS|autentica/i.test(m))dica=' O Bradesco recusou a autenticação desta chamada: confira o vínculo da credencial, escopo e mTLS.';else if(/400|412|parâmetro|parametro|inválid|invalid/i.test(m))dica=' O endpoint foi alcançado; agora precisamos ajustar o payload conforme a validação retornada pelo próprio Bradesco Sandbox.';
    if(out)out.innerHTML=`❌ <b>Consulta não concluída:</b> ${escaparHtmlEmail(m)}${escaparHtmlEmail(dica)}<br><span class="bb-cert-ajuda">Nenhum boleto foi registrado, alterado ou baixado.</span>`;
    bradescoAviso('❌ A consulta do recurso de títulos pendentes não foi concluída.','erro');
  }finally{if(btn)btn.disabled=false}
}

async function testarApiCobrancasBB(){
  const agencia=String(document.getElementById('bbTesteAgencia')?.value||'').replace(/\D/g,'');
  const conta=String(document.getElementById('bbTesteConta')?.value||'').replace(/\D/g,'');
  const out=document.getElementById('bbTesteApiResultado');
  if(!agencia||!conta)return alert('Informe a agência e a conta beneficiária do convênio de cobrança do Banco do Brasil.');
  if(!confirm(`Fazer uma consulta segura na API Cobranças v2 em ${bbAmbiente()==='teste'?'TESTE':'PRODUÇÃO'}?\n\nO teste usa GET e não emite, altera nem baixa boletos.`))return;
  if(out){out.className='bb-cert-aviso';out.textContent='Consultando a API Cobranças v2 do Banco do Brasil...'}
  try{
    const j=await bbReq('testar-api',{method:'POST',body:{agencia,conta}});const t=j.teste||{};
    let extra=t.quantidade==null?'Consulta aceita pelo BB.':`${t.quantidade} boleto(s) retornado(s) para hoje.`;
    if(out){out.className='bb-cert-aviso ok';out.textContent=`✅ API Cobranças v2 respondeu HTTP ${t.status||200}. ${extra} Nenhum boleto foi emitido ou alterado.`}
    const topo=document.getElementById('bbStatusTopo');if(topo){topo.className='cobranca-bank-status aberto';topo.textContent='Banco do Brasil • API Cobranças v2 validada'}
  }catch(e){
    if(out){out.className='bb-cert-aviso erro';out.textContent='❌ A API respondeu, mas o teste não foi concluído: '+e.message}
    alert('Teste da API Cobranças v2 não concluído.\n\n'+e.message+'\n\nNenhum boleto foi emitido ou alterado.');
  }
}


let bbPilotoPreparoAtual=null;
let bbPilotoClienteBuscaTimer=null;
let bbPilotoClientePreenchendo=false;

function bbPilotoMostrarSequencial(seq){
  const hidden=document.getElementById('bbPilotoSequencial');
  const view=document.getElementById('bbPilotoSequencialExibicao');
  const v=String(seq||'').replace(/\D/g,'').padStart(10,'0');
  if(hidden)hidden.value=v&&v!=='0000000000'?v:'';
  if(view)view.value=v&&v!=='0000000000'?v:'Carregando...';
}
async function bbPilotoCarregarProximoNossoNumero(){
  try{
    const j=await bbReq('proximo-nosso-numero',{method:'GET'});
    bbPilotoMostrarSequencial(j?.sequencialNossoNumero||'');
  }catch(e){
    bbPilotoMostrarSequencial('');
    invalidarPreparoPilotoBB();
    const out=document.getElementById('bbPilotoResultado');
    if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Controle automático do Nosso Número indisponível: '+e.message}
    console.warn('Não foi possível consultar o próximo Nosso Número:',e);
  }
}

function bbPilotoLimitar(v,max){return String(v||"").trim().slice(0,max)}
function bbPilotoDocumentoNormalizado(v){return String(v||"").replace(/\D/g,"")}
function bbPilotoNomeNormalizado(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim()}
function bbPilotoPrimeiroEmail(c){return Array.isArray(c?.emails)?String(c.emails.find(Boolean)||""):String(c?.email||c?.emails||"")}
function bbPilotoEnderecoCliente(c){
  const partes=[c?.endereco||c?.logradouro||"",c?.numero||"",c?.complemento||""].map(v=>String(v||"").trim()).filter(Boolean);
  if(!partes.length)return "";
  const rua=partes[0];
  const resto=partes.slice(1).join(" - ");
  return bbPilotoLimitar(resto?`${rua}, ${resto}`:rua,30);
}
function bbPilotoPreencherCliente(c){
  if(!c)return false;
  bbPilotoClientePreenchendo=true;
  const f=(id,v)=>{const el=document.getElementById(id);if(el)el.value=v??""};
  f('bbPilotoDocumento',c.cpf_cnpj||c.cnpj||c.cpf||"");
  f('bbPilotoNome',bbPilotoLimitar(c.nome||c.razao_social||"",30));
  f('bbPilotoEndereco',bbPilotoEnderecoCliente(c));
  f('bbPilotoBairro',bbPilotoLimitar(c.bairro||"",30));
  f('bbPilotoCidade',bbPilotoLimitar(c.cidade||"",30));
  f('bbPilotoUf',bbPilotoLimitar(String(c.uf||"").toUpperCase(),2));
  f('bbPilotoCep',String(c.cep||"").replace(/\D/g,""));
  f('bbPilotoEmail',bbPilotoPrimeiroEmail(c));
  bbPilotoClientePreenchendo=false;
  invalidarPreparoPilotoBB();
  const aviso=document.getElementById('bbPilotoClienteBuscaAviso');
  if(aviso){aviso.style.background='#eefaf1';aviso.style.color='#246339';aviso.innerHTML=`✅ <b>Cliente encontrado no cadastro:</b> ${String(c.nome||c.razao_social||'').replace(/[<>&"]/g,'')} — dados preenchidos automaticamente.`}
  return true;
}
function bbPilotoMontarSugestoesClientes(termo=""){
  const nomeLista=document.getElementById('bbPilotoClientesLista');
  const docLista=document.getElementById('bbPilotoDocumentosLista');
  if(!nomeLista||!docLista)return;
  const tNome=bbPilotoNomeNormalizado(termo),tDoc=bbPilotoDocumentoNormalizado(termo);
  let lista=(emailClientes||[]);
  if(tNome||tDoc){lista=lista.filter(c=>{
    const n=bbPilotoNomeNormalizado(c.nome||c.razao_social||"");
    const d=bbPilotoDocumentoNormalizado(c.cpf_cnpj||c.cnpj||c.cpf||"");
    return (tDoc&&d.includes(tDoc))||(tNome&&n.includes(tNome));
  })}
  lista=lista.slice(0,40);
  nomeLista.innerHTML=lista.map(c=>`<option value="${String(c.nome||c.razao_social||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;')}">${String(c.cpf_cnpj||'').replace(/</g,'&lt;')}</option>`).join('');
  docLista.innerHTML=lista.map(c=>`<option value="${String(c.cpf_cnpj||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;')}">${String(c.nome||c.razao_social||'').replace(/</g,'&lt;')}</option>`).join('');
}
async function bbPilotoBuscarClienteCadastro(valor,tipo){
  const texto=String(valor||"").trim();if(!texto)return null;
  const doc=bbPilotoDocumentoNormalizado(texto),nome=bbPilotoNomeNormalizado(texto);
  let local=null;
  if(tipo==='documento'&&doc.length>=11){local=(emailClientes||[]).find(c=>bbPilotoDocumentoNormalizado(c.cpf_cnpj||c.cnpj||c.cpf||"")===doc)}
  if(tipo==='nome'&&nome.length>=3){local=(emailClientes||[]).find(c=>bbPilotoNomeNormalizado(c.nome||c.razao_social||"")===nome)}
  if(local)return local;
  try{
    if(!banco)return null;
    let r;
    if(tipo==='documento'&&doc.length>=8){
      const trecho=doc.slice(-8);
      r=await banco.from('email_clientes').select('*').ilike('cpf_cnpj',`%${trecho}%`).limit(20);
      if(!r.error){const ex=(r.data||[]).find(c=>bbPilotoDocumentoNormalizado(c.cpf_cnpj)===doc);if(ex)return ex}
    }else if(tipo==='nome'&&nome.length>=3){
      r=await banco.from('email_clientes').select('*').ilike('nome',texto).limit(10);
      if(!r.error){const ex=(r.data||[]).find(c=>bbPilotoNomeNormalizado(c.nome||c.razao_social||"")===nome);if(ex)return ex}
    }
  }catch(e){console.warn('Busca automática de cliente BB:',e)}
  return null;
}
function bbPilotoAgendarBuscaCliente(tipo){
  if(bbPilotoClientePreenchendo)return;
  clearTimeout(bbPilotoClienteBuscaTimer);
  const id=tipo==='documento'?'bbPilotoDocumento':'bbPilotoNome';
  const valor=document.getElementById(id)?.value||"";
  bbPilotoMontarSugestoesClientes(valor);
  const aviso=document.getElementById('bbPilotoClienteBuscaAviso');
  if(aviso){aviso.style.background='#eef8ff';aviso.style.color='#28566f';aviso.innerHTML='<b>🔎 Preenchimento automático:</b> procurando o cliente no cadastro…'}
  bbPilotoClienteBuscaTimer=setTimeout(async()=>{
    const cliente=await bbPilotoBuscarClienteCadastro(valor,tipo);
    if(cliente){bbPilotoPreencherCliente(cliente);return}
    if(aviso){aviso.style.background='#fff7d6';aviso.style.color='#6d5e21';aviso.innerHTML='<b>🔎 Cliente ainda não identificado.</b> Continue digitando ou selecione uma sugestão. Se não estiver cadastrado, os campos podem ser preenchidos manualmente.'}
  },300);
}
function configurarBuscaClientePilotoBB(){
  const nome=document.getElementById('bbPilotoNome'),doc=document.getElementById('bbPilotoDocumento');
  if(!nome||!doc||nome.dataset.bbClienteBusca==='1')return;
  nome.dataset.bbClienteBusca=doc.dataset.bbClienteBusca='1';
  nome.addEventListener('input',()=>bbPilotoAgendarBuscaCliente('nome'));
  nome.addEventListener('change',()=>bbPilotoAgendarBuscaCliente('nome'));
  doc.addEventListener('input',()=>bbPilotoAgendarBuscaCliente('documento'));
  doc.addEventListener('change',()=>bbPilotoAgendarBuscaCliente('documento'));
  bbPilotoMontarSugestoesClientes();
  if((emailClientes||[]).length===0 && typeof carregarClientesEmail==='function'){
    Promise.resolve(carregarClientesEmail()).then(()=>bbPilotoMontarSugestoesClientes()).catch(()=>{});
  }
}

function dadosBoletoPilotoBB(){
  const v=id=>String(document.getElementById(id)?.value||'').trim();
  return {numeroTituloBeneficiario:v('bbPilotoNumeroTitulo'),sequencialNossoNumero:v('bbPilotoSequencial'),valorOriginal:Number(v('bbPilotoValor')||0),dataVencimento:v('bbPilotoVencimento'),numeroInscricao:v('bbPilotoDocumento'),nome:v('bbPilotoNome'),endereco:v('bbPilotoEndereco'),bairro:v('bbPilotoBairro'),cidade:v('bbPilotoCidade'),uf:v('bbPilotoUf'),cep:v('bbPilotoCep'),email:v('bbPilotoEmail')};
}
function invalidarPreparoPilotoBB(){
  bbPilotoPreparoAtual=null;
  const btn=document.getElementById('btnBbEmitirPiloto');if(btn)btn.disabled=true;
}
async function previsualizarBoletoPilotoBB(){
  const body=dadosBoletoPilotoBB();const out=document.getElementById('bbPilotoResultado');
  if(bbAmbiente()!=='producao')return alert('Selecione o ambiente PRODUÇÃO para preparar a emissão piloto real.');
  if(out){out.className='bb-cert-aviso';out.textContent='Validando os dados e montando o Nosso Número, sem emitir boleto...'}
  try{
    const j=await bbReq('preparar-piloto',{method:'POST',body});const p=j.preparo||{};
    bbPilotoMostrarSequencial(p.sequencialNossoNumero||'');
    const bodyConfirmado=dadosBoletoPilotoBB();
    bbPilotoPreparoAtual={body:bodyConfirmado,numeroTituloCliente:p.numeroTituloCliente,numeroTituloBeneficiario:p.numeroTituloBeneficiario,sequencialNossoNumero:p.sequencialNossoNumero};
    const r=p.resumo||{}, cfg=p.configuracao||{};
    if(out){out.className='bb-cert-aviso ok';out.innerHTML=`✅ <b>Prévia validada — nenhum boleto emitido.</b><br>Convênio: ${cfg.numeroConvenio||'3054166'} • Carteira/Variação: ${cfg.numeroCarteira||'17'}/${cfg.numeroVariacaoCarteira||'027'} • Modalidade: ${cfg.codigoModalidade||1}<br><b>Nº do Título:</b> ${p.numeroTituloBeneficiario||'—'}<br><b>Nosso Número que será enviado:</b> ${p.numeroTituloCliente||'—'}<br>Pagador: ${r.pagador?.nome||'—'} • CPF/CNPJ: ${r.pagador?.numeroInscricao||'—'}<br>Valor: ${Number(r.valorOriginal||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} • Vencimento BB: ${r.dataVencimento||'—'}<br>Juros: 5% ao mês • Multa: 2% • Pagamento parcial: não.`}
    const btn=document.getElementById('btnBbEmitirPiloto');if(btn)btn.disabled=false;
  }catch(e){invalidarPreparoPilotoBB();if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Prévia não concluída: '+e.message}alert('Não foi possível preparar a emissão.\n\n'+e.message)}
}
async function emitirBoletoPilotoBB(){
  const body=dadosBoletoPilotoBB();const out=document.getElementById('bbPilotoResultado');
  if(!bbPilotoPreparoAtual)return alert('Primeiro clique em “Pré-visualizar emissão” e confira o Nosso Número.');
  if(JSON.stringify(body)!==JSON.stringify(bbPilotoPreparoAtual.body)){invalidarPreparoPilotoBB();return alert('Algum dado foi alterado depois da prévia. Gere a pré-visualização novamente antes de emitir.');}
  const nosso=bbPilotoPreparoAtual.numeroTituloCliente;
  const resumo=`ATENÇÃO: ESTA AÇÃO REGISTRA UM BOLETO REAL NO BANCO DO BRASIL.\n\nPagador: ${body.nome}\nCPF/CNPJ: ${body.numeroInscricao}\nValor: ${Number(body.valorOriginal||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}\nVencimento: ${body.dataVencimento?new Date(body.dataVencimento+'T12:00:00').toLocaleDateString('pt-BR'):'—'}\nConvênio: 3054166\nCarteira/Variação: 17/027\nModalidade: 1 — Simples\nNº do Título: ${body.numeroTituloBeneficiario||'—'}\nNosso Número: ${nosso}\n\nJuros: 5% ao mês\nMulta: 2% a partir do dia seguinte\nDesconto: nenhum\nPagamento parcial: não\n\nDeseja registrar este boleto REAL?`;
  if(!confirm(resumo))return;
  const confirmacao=prompt(`Para confirmar a emissão REAL do título ${body.numeroTituloBeneficiario||'—'} / Nosso Número ${nosso}, digite exatamente: EMITIR`);
  if(String(confirmacao||'').trim().toUpperCase()!=='EMITIR')return alert('Emissão cancelada. Nenhum boleto foi registrado.');
  if(out){out.className='bb-cert-aviso';out.textContent='Registrando UM boleto piloto no Banco do Brasil...'}
  try{
    const j=await bbReq('emitir-piloto',{method:'POST',body});const e=j.emissao||{};
    const avisoExtra=e.aviso?`\n\n⚠️ ${e.aviso}`:'';
    if(out){out.className='bb-cert-aviso ok';out.innerHTML=`✅ Boleto REAL confirmado pelo BB. HTTP ${e.status||201}. Nº do título: ${e.numeroTituloBeneficiario||body.numeroTituloBeneficiario||'—'} • Nosso número: ${e.numeroTituloCliente||'—'} • Próximo sequencial: ${e.proximoSequencialNossoNumero||'—'}${e.linhaDigitavel?` • Linha digitável: ${e.linhaDigitavel}`:''}.${e.aviso?' ⚠️ '+e.aviso:''}<div class="bol-retorno-acoes"><button class="btn azul" onclick="imprimirResultadosBbUltimaEmissao()">🖨 Impressão Normal</button><button class="btn verde" onclick="abrirSegundasViasBbUltimaEmissao()">🏦 2ª via BB</button></div>`}
    let regPiloto={...(e.encargosRetornados?{banco_resposta:{encargosBB:e.encargosRetornados}}:{}),cliente_nome:body.nome,cpf_cnpj:body.numeroInscricao,endereco:body.endereco,numero:'',bairro:body.bairro,cidade:body.cidade,uf:body.uf,cep:body.cep,email:body.email,banco:'bb',banco_nome:'BANCO DO BRASIL',tipo:'boleto',valor:body.valorOriginal,vencimento:body.dataVencimento,numero_nf:body.numeroTituloBeneficiario,referencia:'PILOTO-'+body.numeroTituloBeneficiario,status:'aberto',origem:'piloto_bb',juros_percentual:5,multa_percentual:2,parcela_numero:1,parcela_total:1,nosso_numero:e.numeroTituloCliente||null,linha_digitavel:e.linhaDigitavel||null,codigo_barras:e.codigoBarraNumerico||null,pdf_url:e.urlImagemBoleto||null,emitido_em:new Date().toISOString(),criado_por:usuarioLogado?.login||null,atualizado_em:new Date().toISOString()};
    try{const sr=await banco.from('cobrancas_bancarias').insert([regPiloto]).select().single();if(!sr.error)regPiloto=sr.data}catch(_){}
    window.__bbUltimosResultados=[{ok:true,p:regPiloto,registro:regPiloto,emissao:e}];
    if(typeof carregarCobrancasBancarias==='function')carregarCobrancasBancarias();
    invalidarPreparoPilotoBB();
    bbPilotoMostrarSequencial(e.proximoSequencialNossoNumero||'');
    bbPilotoCarregarProximoNossoNumero();
    alert('Boleto piloto confirmado pelo Banco do Brasil.\n\nNº do título: '+(e.numeroTituloBeneficiario||body.numeroTituloBeneficiario||'—')+'\nNosso número: '+(e.numeroTituloCliente||'—')+'\nPróximo sequencial: '+(e.proximoSequencialNossoNumero||'—')+avisoExtra+'\n\nConfira o boleto no BB antes de liberar a emissão em massa.');
  }catch(e){invalidarPreparoPilotoBB();if(out){out.className='bb-cert-aviso erro';out.textContent='❌ O boleto piloto NÃO foi confirmado como emitido: '+e.message}alert('Emissão piloto não concluída.\n\n'+e.message+'\n\nNão tente novamente sem conferir primeiro no BB se algum título foi registrado.');}
}
setTimeout(()=>{['bbPilotoNumeroTitulo','bbPilotoValor','bbPilotoVencimento','bbPilotoDocumento','bbPilotoNome','bbPilotoEndereco','bbPilotoBairro','bbPilotoCidade','bbPilotoUf','bbPilotoCep','bbPilotoEmail'].forEach(id=>{const el=document.getElementById(id);if(el&&!el.dataset.bbPreviewWatch){el.dataset.bbPreviewWatch='1';el.addEventListener('input',invalidarPreparoPilotoBB);el.addEventListener('change',invalidarPreparoPilotoBB)}});configurarBuscaClientePilotoBB();bbPilotoCarregarProximoNossoNumero()},0);


// V166 — Corrige caracteres incompatíveis com WinAnsi na Impressão Normal; PDF único e 2ª via BB preservados.

// V167 — Canhoto destacável (Recibo de Entrega) na Impressão Normal BB, preservando PDF único por parcelamento.
// V169 — Canhoto redesenhado em grade limpa: título dentro do cabeçalho, 5 colunas financeiras e campos sem sobreposição.
// V168 — Canhoto refeito com divisões fiéis ao modelo do BB Cobrança e correção de campos estreitos/desalinhados.

// V171 — Logo Sofisticatto adicionada exclusivamente ao canhoto da Impressão Normal; boleto bancário preservado.

// V172 — Divisor entre Recibo de Entrega e logo Sofisticatto; grade central do Recibo do Pagador e tipografia reforçada.

// V173 — Logo Sofisticatto ampliada no canhoto, com recorte de margens brancas para melhorar a legibilidade de 'cosméticos'.

// V176 — Sincronização BB: identifica liquidação/pagamento, pagamento parcial e modalidade descontada pela Cobranças v2.

// V178 — Impressão Normal em PDF único de todos os boletos BB efetivamente emitidos no filtro atual do Histórico.

// V186 — valida o vínculo/autorização do recurso de registro Bradesco sem dados suficientes para emitir boleto.
async function validarEndpointRegistroBradescoSandbox(){
  if(bradescoAmbiente()!=='sandbox')return alert('A validação está liberada somente para o Sandbox.');
  const out=document.getElementById('bradescoRegistroSandboxStatus'),btn=document.getElementById('btnValidarRegistroBradesco');
  if(!confirm('Validar o endpoint oficial de REGISTRO do Bradesco Sandbox sem emitir boleto?\n\nO backend enviará somente {}. Não serão enviados pagador, valor, vencimento, Nosso Número nem outros dados capazes de registrar um título.'))return;
  if(out)out.innerHTML='⏳ Autenticando via mTLS/OAuth e validando o endpoint de registro com corpo vazio...';if(btn)btn.disabled=true;
  try{
    const j=await bradescoReq('validar-endpoint-registro',{method:'POST',body:{}}),t=j.teste||{};
    if(!j.ok)throw new Error(j.mensagem||'Resposta inesperada do endpoint.');
    if(out)out.innerHTML=`✅ <b>Endpoint de registro Bradesco Sandbox alcançado.</b><br>HTTP ${escaparHtmlEmail(String(t.http_status||''))}${t.codigo?` • Código ${escaparHtmlEmail(String(t.codigo))}`:''}<br>${escaparHtmlEmail(String(t.mensagem||'Validação de campos acionada.'))}<br><span class="bb-cert-ajuda"><b>Nenhum boleto foi emitido.</b> O teste enviou somente {} e não enviou pagador, valor, vencimento ou Nosso Número.</span>`;
    bradescoAviso('✅ Endpoint de registro do Bradesco Sandbox validado. HTTP 422 é esperado para o teste sem dados.','ok');
  }catch(e){
    const m=String(e.message||'');
    if(/HTTP\s*422/i.test(m)){
      if(out)out.innerHTML=`✅ <b>Endpoint de registro Bradesco Sandbox alcançado.</b><br>HTTP 422 • O Bradesco recusou o corpo vazio como esperado.<br><span class="bb-cert-ajuda"><b>Nenhum boleto foi emitido.</b> mTLS + Bearer chegaram ao recurso e a validação negocial foi acionada.</span>`;
      bradescoAviso('✅ Endpoint de registro do Bradesco Sandbox alcançado. HTTP 422 esperado para o teste sem dados.','ok');
    }else{
      if(out)out.innerHTML=`❌ <b>Validação do endpoint de registro não concluída:</b> ${escaparHtmlEmail(m)}`;
      bradescoAviso('❌ O endpoint de registro ainda não foi validado. Nenhum boleto foi emitido.','erro');
    }
  }finally{/* V229: após uma tentativa, o botão permanece bloqueado nesta tela para evitar reenvio acidental. */}
}

function montarPreviaRegistroBradescoV187(){
  const nome=String(document.getElementById('brTesteNome')?.value||'').trim();
  const documento=String(document.getElementById('brTesteDocumento')?.value||'').replace(/\D/g,'');
  const valorTxt=String(document.getElementById('brTesteValor')?.value||'').trim().replace(/\./g,'').replace(',','.');
  const valor=Number(valorTxt), vencimento=String(document.getElementById('brTesteVencimento')?.value||''), seuNumero=String(document.getElementById('brTesteSeuNumero')?.value||'').trim();
  const out=document.getElementById('bradescoPreviaRegistroV187'), faltas=[];
  if(!nome)faltas.push('nome do pagador'); if(![11,14].includes(documento.length))faltas.push('CPF/CNPJ com 11 ou 14 dígitos'); if(!(valor>0))faltas.push('valor maior que zero'); if(!vencimento)faltas.push('vencimento'); if(faltas.length){if(out){out.style.display='block';out.textContent='⚠️ Complete antes da prévia: '+faltas.join(', ')+'.'}return;}
  const previa={ambiente:'SANDBOX',operacao:'PREVIA_LOCAL_NAO_ENVIADA',pagador:{nome,cpfCnpj:documento},titulo:{valor:Number(valor.toFixed(2)),vencimento,seuNumero},camposBancarios:{produto:'AGUARDANDO_CONFIRMACAO',negociacao:'AGUARDANDO_CONFIRMACAO',nossoNumero:'AGUARDANDO_CONFIRMACAO'},seguranca:'V187 mantém esta prévia somente no navegador; estes dados não são enviados ao endpoint de registro.'};
  if(out){out.style.display='block';out.textContent=JSON.stringify(previa,null,2);}
}


// V187 — diagnóstico seguro do Schema de registro Bradesco Sandbox.
async function diagnosticarPayloadMinimoBradescoV187(){
  if(bradescoAmbiente()!=='sandbox')return alert('O diagnóstico está liberado somente para o Sandbox.');
  const out=document.getElementById('bradescoDiagnosticoMinimoV187'),btn=document.getElementById('btnDiagnosticoMinimoBradesco');
  if(!confirm('Executar diagnóstico completo seguro no Bradesco Sandbox?\n\nOs dados preenchidos na prévia NÃO serão enviados. O backend usará somente dados sintéticos e identificadores bancários deliberadamente inválidos para descobrir as regras do Sandbox.'))return;
  if(out){out.className='bb-cert-aviso';out.textContent='⏳ Lendo a estrutura sanitizada da resposta do Bradesco...'} if(btn)btn.disabled=true;
  try{
    const j=await bradescoReq('diagnosticar-payload-minimo',{method:'POST',body:{}}),d=j.diagnostico||{};
    if(!j.ok)throw new Error(j.mensagem||'Diagnóstico não concluído.');
    const estrutura=d.estrutura??{}, resumo=d.resumo||{};
    const texto=JSON.stringify(estrutura,null,2);
    const ausentes=Array.isArray(resumo.campos_ausentes)?resumo.campos_ausentes:[];
    const rejeitados=Array.isArray(resumo.campos_rejeitados)?resumo.campos_rejeitados:[];
    const formatos=Array.isArray(resumo.erros_formato)?resumo.erros_formato:[];
    const regras=Array.isArray(resumo.regras)?resumo.regras:[];
    const resumoHtml=`<div style="margin-top:10px;padding:10px;background:#f7fff9;border:1px solid #c6e6ce;border-radius:8px;"><b>Resumo V199 — resultado principal</b><br>Mensagens únicas: ${Number(resumo.total_unicas||0)}<br><br><b>Campos não reconhecidos:</b><br>${rejeitados.length?rejeitados.map(x=>'❌ '+escaparHtmlEmail(x)).join('<br>'):'Nenhum.'}<br><br><b>Campos obrigatórios ausentes:</b><br>${ausentes.length?ausentes.map(x=>'⚠️ '+escaparHtmlEmail(x)).join('<br>'):'Nenhum entre os itens analisados.'}<br><br><b>Formato/valor inválido:</b><br>${formatos.length?formatos.map(x=>'⚠️ '+escaparHtmlEmail(x)).join('<br>'):'Nenhum reconhecido.'}<br><br><b>Outras regras:</b><br>${regras.length?regras.map(x=>escaparHtmlEmail(x)).join('<br>'):'Nenhuma regra adicional reconhecida.'}<br><br><b>Cenários internos do Sandbox ignorados:</b><br>${Number(resumo.cenarios_sandbox_ignorados||0)} mensagens de arquivos erro-*.json não foram usadas para classificar o boleto.</div>`;
    if(out){
      out.className='bb-cert-aviso ok';
      const concluida=!!d.validacao_estrutural_concluida;
      const etapa=concluida?`<div style="margin-top:10px;padding:12px;background:#eef8ff;border:1px solid #9bc9e8;border-radius:8px;"><b>✅ Validação estrutural concluída.</b><br>O HTTP 422 atual não aponta erro de campo: o payload sintético apenas não corresponde a uma massa/cenário fixo do Sandbox.<br><br><b>Próximo passo para homologação/produção:</b> usar somente os dados bancários oficiais fornecidos pelo Bradesco para o beneficiário — CPF/CNPJ do beneficiário, carteira (idProduto) e número da negociação (nuNegociacao). O sistema não tentará adivinhar esses valores.</div>`:'';
      out.innerHTML=`✅ <b>Estrutura sanitizada recebida — HTTP ${escaparHtmlEmail(String(d.http_status||''))}.</b><br>${d.codigo?`Código: ${escaparHtmlEmail(String(d.codigo))}<br>`:''}${escaparHtmlEmail(String(d.mensagem||'Validação acionada.'))}${etapa}${resumoHtml}<div style="margin-top:10px;max-height:420px;overflow:auto;background:#fff;border:1px solid #c6e6ce;border-radius:8px;padding:10px;"><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;">${escaparHtmlEmail(texto)}</pre></div><span class="bb-cert-ajuda">🔒 V199 reconhece o HTTP 422 de cenário fixo do Sandbox quando a estrutura já não apresenta erros. Mantém vlNominalTitulo com duas casas decimais e não tenta descobrir dados bancários por tentativa. Token, Client Secret, Authorization, certificado, chave privada, credenciais e o payload enviado não são retornados ao navegador.</span>`;
    }
  }catch(e){if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Diagnóstico não concluído: '+String(e.message||e)}}
  finally{if(btn)btn.disabled=false;}
}


// V224 — busca inteligente de cliente para a homologação Bradesco.
// Pesquisa localmente a lista já carregada por nome, CPF ou CNPJ e preenche o endereço cadastrado.
function somenteDigitosClienteBradesco(v){return String(v||'').replace(/\D/g,'');}
function documentoClienteBradesco(c){return c?.cpf_cnpj||c?.cnpj||c?.cpf||c?.documento||'';}
function buscarClienteBradescoInteligente(termo){
  const box=document.getElementById('brClienteSugestoes'); if(!box)return;
  const q=String(termo||'').trim().toLocaleLowerCase('pt-BR'), qd=somenteDigitosClienteBradesco(termo);
  const lista=(emailClientes||[]).filter(c=>{
    const nome=String(c?.nome||'').toLocaleLowerCase('pt-BR'), doc=somenteDigitosClienteBradesco(documentoClienteBradesco(c));
    return !q || nome.includes(q) || (qd && doc.includes(qd));
  }).slice(0,20);
  if(!lista.length){box.innerHTML='<div style="padding:10px;color:#6b6680;">Nenhum cliente encontrado.</div>';box.style.display='block';return;}
  box.innerHTML=lista.map(c=>{const doc=somenteDigitosClienteBradesco(documentoClienteBradesco(c));return `<button type="button" onclick="selecionarClienteBradesco('${String(c.id).replace(/'/g,"\\'")}')" style="display:block;width:100%;text-align:left;padding:9px 11px;border:0;border-bottom:1px solid #eee;background:#fff;cursor:pointer;"><b>${escaparHtmlEmail(String(c.nome||''))}</b><br><small>${escaparHtmlEmail(doc||'Sem CPF/CNPJ cadastrado')}</small></button>`}).join('');
  box.style.display='block';
}
function selecionarClienteBradesco(id){
  const c=(emailClientes||[]).find(x=>String(x.id)===String(id)); if(!c)return;
  const set=(id,v)=>{const e=document.getElementById(id);if(e)e.value=v??''};
  set('brTesteNome',c.nome||''); set('brTesteDocumento',somenteDigitosClienteBradesco(documentoClienteBradesco(c)));
  set('brTesteCep',somenteDigitosClienteBradesco(c.cep||'')); set('brTesteLogradouro',c.endereco||c.logradouro||''); set('brTesteNumero',c.numero||''); set('brTesteComplemento',c.complemento||''); set('brTesteBairro',c.bairro||''); set('brTesteMunicipio',c.cidade||c.municipio||''); set('brTesteUf',String(c.uf||'').toUpperCase());
  const box=document.getElementById('brClienteSugestoes');if(box)box.style.display='none';
}
document.addEventListener('click',e=>{const box=document.getElementById('brClienteSugestoes'),inp=document.getElementById('brTesteNome');if(box&&inp&&!box.contains(e.target)&&e.target!==inp)box.style.display='none';});

// V222 — preparação controlada de homologação Bradesco.
// Usa os dados reais do contrato armazenados no backend, mas NÃO chama o endpoint de registro.
function carregarProximoSeuNumeroBradesco(){ /* V227: removido — Seu Nº não é sequencial bancário. */ }
function dadosFormularioRegistroBradesco(){
  const get=id=>document.getElementById(id)?.value||'';
  const valorTxt=String(get('brTesteValor')).trim().replace(/\./g,'').replace(',','.');
  return {nome:String(get('brTesteNome')).trim(),documento:String(get('brTesteDocumento')).replace(/\D/g,''),valor:Number(valorTxt),vencimento:String(get('brTesteVencimento')).trim(),seuNumero:String(get('brTesteSeuNumero')).trim(),cep:String(get('brTesteCep')).replace(/\D/g,''),logradouro:String(get('brTesteLogradouro')).trim(),numero:String(get('brTesteNumero')).trim(),complemento:String(get('brTesteComplemento')).trim(),bairro:String(get('brTesteBairro')).trim(),municipio:String(get('brTesteMunicipio')).trim(),uf:String(get('brTesteUf')).trim().toUpperCase(),especie:String(get('brTesteEspecie')).trim()||'2',mensagem:String(get('brTesteMensagem')).trim()};
}
const bradescoSandboxSeuNumerosTentadosV230 = new Set();
async function verificarProntidaoProducaoBradescoV232(){
  const out=document.getElementById('bradescoProducaoV232Status'),btn=document.getElementById('btnProntidaoProducaoBradescoV232');
  if(!bbAdminKey())return alert('Informe e valide a chave administrativa das integrações acima.');
  if(btn)btn.disabled=true;if(out){out.className='bb-cert-aviso';out.textContent='Verificando somente a configuração de Produção... Nenhum boleto será enviado.';}
  try{
    const chave=bbAdminKey();
    const r=await fetch('/api/banco-bradesco?action=verificar-prontidao-producao&ambiente=producao',{headers:{'x-integrations-admin-key':chave}});
    const j=await r.json().catch(()=>({}));if(!r.ok||j.ok===false)throw new Error(j.erro||`HTTP ${r.status}`);
    const p=j.prontidao||{};
    if(out){out.className=`bb-cert-aviso ${p.pronto_para_configurar_emissao?'ok':'alerta'}`;out.innerHTML=`${p.pronto_para_configurar_emissao?'✅':'⚠️'} <b>Produção — verificação V233</b><br>${escaparHtmlEmail(String(j.mensagem||''))}<div style="margin-top:8px"><pre style="white-space:pre-wrap;word-break:break-word;margin:0">${escaparHtmlEmail(JSON.stringify(p,null,2))}</pre></div><span class="bb-cert-ajuda">A V233 não possui ação de POST de cobrança em Produção. Esta verificação apenas confere configuração/contrato/certificado e mantém a primeira emissão real bloqueada.</span>`;}
  }catch(e){if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Não foi possível verificar a Produção: '+String(e.message||e)};}
  finally{if(btn)btn.disabled=false;}
}

async function testarRegistroBradescoSandboxV230(){
  if(bradescoAmbiente()!=='sandbox')return alert('Este botão é exclusivo do Sandbox. Produção permanece bloqueada.');
  const body=dadosFormularioRegistroBradesco(), faltas=[];
  if(bradescoSandboxSeuNumerosTentadosV230.has(String(body.seuNumero||'').trim())) return alert('Este Seu Nº já teve uma tentativa de registro nesta tela. Use outro pedido/NF ou recarregue somente depois de analisar o retorno do Bradesco.');
  if(!body.nome)faltas.push('nome do pagador');if(![11,14].includes(body.documento.length))faltas.push('CPF/CNPJ');if(!(body.valor>0))faltas.push('valor');if(!body.vencimento)faltas.push('vencimento');if(!body.seuNumero||body.seuNumero.length>10)faltas.push('Seu Nº (NF/pedido, até 10 caracteres)');
  if(faltas.length)return alert('Complete antes do teste: '+faltas.join(', ')+'.');
  const doc=body.documento.length===11?body.documento.replace(/^(\d{3})\d+(\d{2})$/,'$1••••••$2'):body.documento.replace(/^(\d{2})\d+(\d{2})$/,'$1••••••••$2');
  const resumo=`ATENÇÃO — ESTE TESTE FARÁ UM POST REAL NO BRADESCO SANDBOX.\n\nCliente: ${body.nome}\nCPF/CNPJ: ${doc}\nSeu Nº (NF/Pedido): ${body.seuNumero}\nValor: R$ ${Number(body.valor).toFixed(2).replace('.',',')}\nVencimento: ${body.vencimento}\n\nNosso Nº (nuTitulo) NÃO será enviado; aguardaremos o retorno do Bradesco.\nNão haverá repetição automática.\n\nDeseja continuar?`;
  if(!confirm(resumo))return;
  const palavra=prompt('Confirmação final de segurança.\n\nDigite exatamente TESTAR SANDBOX para enviar esta cobrança ao endpoint de registro do Bradesco Sandbox:');
  if(String(palavra||'').trim().toUpperCase()!=='TESTAR SANDBOX')return alert('Teste cancelado. Nenhum dado foi enviado ao endpoint de registro.');
  const out=document.getElementById('bradescoRegistroRealV230Status'),btn=document.getElementById('btnRegistrarSandboxBradescoV230');
  if(out){out.className='bb-cert-aviso';out.textContent='⏳ Enviando UMA tentativa ao endpoint de registro do Bradesco Sandbox. Aguarde...';} if(btn)btn.disabled=true;
  try{
    bradescoSandboxSeuNumerosTentadosV230.add(String(body.seuNumero).trim());
    const j=await bradescoReq('registrar-cobranca-sandbox-controlada',{method:'POST',body:{...body,confirmacao:'TESTAR_SANDBOX'}}),r=j.registro||{};
    // V231: nunca considerar o título confirmado somente por HTTP 2xx. Exibir sempre a resposta do Bradesco.
    if(out){out.className='bb-cert-aviso alerta';out.innerHTML=`⚠️ <b>Resposta do Bradesco recebida — HTTP BRADESCO ${escaparHtmlEmail(String(r.http_status??'—'))}</b><br>${escaparHtmlEmail(String(j.mensagem||''))}<br><b>Status do título:</b> NÃO CONFIRMADO AUTOMATICAMENTE<div style="margin-top:10px;max-height:430px;overflow:auto;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px;"><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;">${escaparHtmlEmail(JSON.stringify(r,null,2))}</pre></div><span class="bb-cert-ajuda">V233: o HTTP acima é o retornado pelo Bradesco, não o HTTP da rota Vercel. Não clique novamente com o mesmo Seu Nº até analisar esta resposta. Produção continua bloqueada.</span>`;}
    bradescoAviso(`⚠️ Resposta recebida do Bradesco (HTTP ${r.http_status??'—'}). O título NÃO foi marcado como confirmado automaticamente. Confira o JSON abaixo antes de qualquer novo envio.`,'alerta');
    if(btn){btn.title='V233: outro Seu Nº pode ser testado; o mesmo Seu Nº fica bloqueado nesta sessão após uma tentativa.';}
  }catch(e){if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Teste de registro não concluído: '+String(e.message||e)};alert('Teste Bradesco Sandbox não concluído.\n\n'+String(e.message||e));}
  finally{if(btn)btn.disabled=false;}
}

async function prepararHomologacaoControladaBradesco(){
  if(bradescoAmbiente()!=='sandbox')return alert('A preparação controlada está liberada somente para o Sandbox.');
  const get=id=>document.getElementById(id)?.value||'';
  const nome=String(get('brTesteNome')).trim();
  const documento=String(get('brTesteDocumento')).replace(/\D/g,'');
  const valorTxt=String(get('brTesteValor')).trim().replace(/\./g,'').replace(',','.');
  const valor=Number(valorTxt),vencimento=String(get('brTesteVencimento')).trim(),seuNumero=String(get('brTesteSeuNumero')).trim();
  const faltas=[];
  if(!nome)faltas.push('nome do pagador');
  if(![11,14].includes(documento.length))faltas.push('CPF/CNPJ com 11 ou 14 dígitos');
  if(!(valor>0))faltas.push('valor maior que zero');
  if(!vencimento)faltas.push('vencimento');
  if(!seuNumero)faltas.push('Seu Nº (NF/pedido)');
  if(seuNumero.length>10)faltas.push('Seu Nº com no máximo 10 caracteres');
  
  if(faltas.length)return alert('Complete antes da preparação: '+faltas.join(', ')+'.');
  if(!confirm('Montar no backend uma prévia de homologação usando os dados bancários reais já armazenados?\n\nIMPORTANTE: esta ação NÃO envia a cobrança ao Bradesco e NÃO registra boleto.'))return;
  const out=document.getElementById('bradescoHomologacaoControladaStatus'),btn=document.getElementById('btnPrepararHomologacaoBradesco');
  if(out){out.className='bb-cert-aviso';out.textContent='⏳ Montando a prévia controlada no backend, sem chamar o endpoint de registro...'}
  if(btn)btn.disabled=true;
  try{
    const body={nome,documento,valor,vencimento,seuNumero,cep:String(get('brTesteCep')).replace(/\D/g,''),logradouro:String(get('brTesteLogradouro')).trim(),numero:String(get('brTesteNumero')).trim(),complemento:String(get('brTesteComplemento')).trim(),bairro:String(get('brTesteBairro')).trim(),municipio:String(get('brTesteMunicipio')).trim(),uf:String(get('brTesteUf')).trim().toUpperCase(),especie:String(get('brTesteEspecie')).trim()||'2',mensagem:String(get('brTesteMensagem')).trim()};
    const j=await bradescoReq('preparar-homologacao-controlada',{method:'POST',body});
    const p=j.previa||{};
    if(out){out.className='bb-cert-aviso ok';out.innerHTML=`✅ <b>Prévia controlada pronta — NENHUM BOLETO ENVIADO.</b><br>${escaparHtmlEmail(String(j.mensagem||''))}<div style="margin-top:10px;max-height:430px;overflow:auto;background:#fff;border:1px solid #c6e6ce;border-radius:8px;padding:10px;"><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;">${escaparHtmlEmail(JSON.stringify(p,null,2))}</pre></div><span class="bb-cert-ajuda">🔒 V233: Seu Nº e Nosso Nº permanecem separados; contrato e documentos sensíveis permanecem mascarados. O payload sanitizado é somente para revisão; o endpoint de registro continua bloqueado. Se houver pendências de endereço, elas aparecerão no resultado.</span>`}
    bradescoAviso('✅ Prévia de homologação preparada com o contrato armazenado. Nenhum boleto foi enviado.','ok');
  }catch(e){if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Não foi possível preparar a homologação: '+String(e.message||e)};alert('Preparação Bradesco não concluída.\n\n'+String(e.message||e));}
  finally{if(btn)btn.disabled=false;}
}

// V254 — emissão real Bradesco Produção com sanitização de texto e retentativa segura após HTTP 400; resposta persistida e HTTP 2xx copiado para Histórico com prévia congelada por hash,
// duas confirmações e bloqueio de reenvio automático do mesmo Seu Nº no backend.
let bradescoPreviewProducaoV248=null;
async function prepararEmissaoProducaoBradescoV248(){
  if(bradescoAmbiente()!=='producao')return alert('Selecione Produção no campo Ambiente antes de preparar a primeira emissão.');
  const body=dadosFormularioRegistroBradesco(), faltas=[];
  if(!body.nome)faltas.push('nome do pagador');if(![11,14].includes(body.documento.length))faltas.push('CPF/CNPJ');if(!(body.valor>0))faltas.push('valor');if(!body.vencimento)faltas.push('vencimento');if(!body.seuNumero||body.seuNumero.length>10)faltas.push('Seu Nº (NF/pedido, até 10 caracteres)');if(!body.cep||body.cep.length!==8)faltas.push('CEP');if(!body.logradouro)faltas.push('logradouro');if(!body.numero)faltas.push('número');if(!body.bairro)faltas.push('bairro');if(!body.municipio)faltas.push('município');if(!/^[A-Z]{2}$/.test(body.uf))faltas.push('UF');
  if(faltas.length)return alert('Complete os dados antes da conferência: '+faltas.join(', ')+'.');
  const out=document.getElementById('bradescoEmissaoProducaoV248Status'),btn=document.getElementById('btnPrepararEmissaoProducaoV248'),emit=document.getElementById('btnEmitirProducaoV248');
  bradescoPreviewProducaoV248=null;if(emit)emit.disabled=true;if(btn)btn.disabled=true;if(out){out.className='bb-cert-aviso';out.textContent='Montando conferência no backend... Nenhum endpoint de cobrança será chamado.';}
  try{
    const j=await bradescoReq('preparar-emissao-producao-v248',{method:'POST',body});const p=j.preparacao||{},r=p.resumo||{};
    bradescoPreviewProducaoV248={hash:p.hash,body};
    if(out){out.className='bb-cert-aviso alerta';out.innerHTML=`⚠️ <b>CONFERÊNCIA — AINDA NÃO ENVIADO</b><br><b>Cliente:</b> ${escaparHtmlEmail(String(r.pagador||''))}<br><b>CPF/CNPJ:</b> ${escaparHtmlEmail(String(r.documento||''))}<br><b>Seu Nº (NF/Pedido):</b> ${escaparHtmlEmail(String(r.seuNumero||''))}<br><b>Valor:</b> R$ ${Number(r.valor||0).toFixed(2).replace('.',',')}<br><b>Vencimento:</b> ${escaparHtmlEmail(String(r.vencimento||''))}<br><b>Endereço:</b> ${escaparHtmlEmail(String(r.endereco||''))}<br><b>Espécie:</b> ${escaparHtmlEmail(String(r.especie||''))}<br><b>Mensagem:</b> ${escaparHtmlEmail(String(r.mensagem||''))}<br><br><b>Contrato:</b> CNPJ ${escaparHtmlEmail(String(r.contrato?.cnpj||''))} • Carteira ${escaparHtmlEmail(String(r.contrato?.carteira||''))} • Negociação ${escaparHtmlEmail(String(r.contrato?.negociacao||''))}<br><span class="bb-cert-ajuda">Hash da prévia: ${escaparHtmlEmail(String(p.hash||'').slice(0,16))}… Qualquer alteração nos dados invalida esta conferência.</span>`;}
    if(emit)emit.disabled=false;
  }catch(e){if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Não foi possível preparar a conferência: '+String(e.message||e)};}
  finally{if(btn)btn.disabled=false;}
}
async function emitirCobrancaProducaoBradescoV248(){
  if(negarOperacaoCobrancaV293()) return;
  const prep=bradescoPreviewProducaoV248;if(!prep)return alert('Primeiro clique em “Conferir primeira emissão — NÃO ENVIAR”.');
  const atual=dadosFormularioRegistroBradesco();
  const resumo=`ATENÇÃO — AGORA SERÁ UMA EMISSÃO REAL NO BRADESCO PRODUÇÃO.\n\nCliente: ${atual.nome}\nSeu Nº (NF/Pedido): ${atual.seuNumero}\nValor: R$ ${Number(atual.valor||0).toFixed(2).replace('.',',')}\nVencimento: ${atual.vencimento}\n\nO sistema fará UMA tentativa. Não existe repetição automática.\n\nConfirma os dados acima?`;
  if(!confirm(resumo))return;
  const palavra=prompt('CONFIRMAÇÃO FINAL\n\nDigite exatamente EMITIR PRODUCAO para registrar este boleto real no Bradesco:');
  if(String(palavra||'').trim().toUpperCase()!=='EMITIR PRODUCAO')return alert('Emissão cancelada. Nenhum boleto foi enviado.');
  const out=document.getElementById('bradescoEmissaoProducaoV248Status'),btn=document.getElementById('btnEmitirProducaoV248'),prepBtn=document.getElementById('btnPrepararEmissaoProducaoV248');
  if(btn)btn.disabled=true;if(prepBtn)prepBtn.disabled=true;if(out){out.className='bb-cert-aviso';out.textContent='⏳ Enviando UMA tentativa ao Bradesco Produção. Não feche a página e não repita a operação...';}
  try{
    const j=await bradescoReq('emitir-cobranca-producao-v248',{method:'POST',body:{...atual,preview_hash:prep.hash,confirmacao:'EMITIR_PRODUCAO'}}),r=j.registro||{};
    bradescoPreviewProducaoV248=null;
    const ok=Number(r.http_status)>=200&&Number(r.http_status)<300;
    let historicoMsg='';
    if(ok){
      // V250: a primeira emissão real aceita pelo Bradesco também precisa virar um
      // registro operacional do portal. Assim ela não fica somente no log técnico
      // criptografado do backend e poderá ser localizada no Histórico para impressão.
      const d=r.resposta_bradesco||{};
      const achar=(...ks)=>{for(const k of ks){const v=d?.[k]??d?.titulo?.[k]??d?.boleto?.[k]??d?.dados?.[k];if(v!==undefined&&v!==null&&String(v)!=='')return v}return null};
      const linha=achar('linhaDigitavel','linha_digitavel','linhaDig','linha');
      const barras=achar('codigoBarras','codigoBarra','codigo_barras','codigoBarraNumerico');
      const urlPdf=achar('urlBoleto','urlImagemBoleto','urlPdf','pdfUrl','pdf_url');
      const regHist={cliente_nome:atual.nome,cpf_cnpj:atual.documento,endereco:atual.logradouro,numero:atual.numero||'',bairro:atual.bairro,cidade:atual.municipio,uf:atual.uf,cep:atual.cep,email:atual.email||null,banco:'bradesco',banco_nome:'BRADESCO',tipo:'boleto',valor:Number(atual.valor||0),vencimento:atual.vencimento,numero_nf:atual.seuNumero,referencia:'BRADESCO-'+atual.seuNumero,status:'aberto',origem:'primeira_emissao_bradesco_v249',parcela_numero:1,parcela_total:1,nosso_numero:r.nossoNumero_retornado||achar('nuTitulo','nossoNumero','numeroTitulo')||null,linha_digitavel:linha||null,codigo_barras:barras||null,pdf_url:urlPdf||null,emitido_em:new Date().toISOString(),criado_por:usuarioLogado?.login||null,atualizado_em:new Date().toISOString()};
      try{
        const ex=await banco.from('cobrancas_bancarias').select('id').eq('banco','bradesco').eq('numero_nf',atual.seuNumero).limit(1);
        let salvo=null;
        if(!ex.error&&ex.data?.length){salvo=ex.data[0];}
        else{
          let sr=await banco.from('cobrancas_bancarias').insert([regHist]).select().single();
          if(sr.error){
            // Compatibilidade com bancos que ainda não receberam todas as colunas novas.
            const compat={cliente_nome:regHist.cliente_nome,cpf_cnpj:regHist.cpf_cnpj,banco:regHist.banco,banco_nome:regHist.banco_nome,tipo:regHist.tipo,valor:regHist.valor,vencimento:regHist.vencimento,numero_nf:regHist.numero_nf,referencia:regHist.referencia,status:regHist.status,origem:regHist.origem,nosso_numero:regHist.nosso_numero,linha_digitavel:regHist.linha_digitavel,codigo_barras:regHist.codigo_barras,pdf_url:regHist.pdf_url,emitido_em:regHist.emitido_em,atualizado_em:regHist.atualizado_em};
            sr=await banco.from('cobrancas_bancarias').insert([compat]).select().single();
          }
          if(sr.error)throw sr.error; salvo=sr.data;
        }
        historicoMsg=`<br><b>Registro no portal:</b> ✅ salvo no Histórico${salvo?.id?' • ID '+escaparHtmlEmail(String(salvo.id)):''}.`;
        if(linha||barras||urlPdf)historicoMsg+=`<br><b>Impressão:</b> ✅ dados de boleto retornados pelo banco foram armazenados.`;
        else historicoMsg+=`<br><b>Impressão:</b> ⚠️ emissão registrada, mas a resposta inicial não trouxe linha digitável/código de barras/PDF. O registro ficou preservado para consulta posterior ao Bradesco.`;
      }catch(eHist){
        historicoMsg=`<br><b>Registro técnico:</b> ✅ resposta completa preservada no backend.<br><b>Histórico operacional:</b> ⚠️ não foi possível copiar automaticamente para cobrancas_bancarias (${escaparHtmlEmail(String(eHist.message||eHist))}). NÃO reemita o boleto; primeiro recupere a emissão já feita.`;
      }
    }
    if(out){out.className=`bb-cert-aviso ${ok?'ok':'alerta'}`;out.innerHTML=`${ok?'✅':'⚠️'} <b>Resposta do Bradesco Produção — HTTP ${escaparHtmlEmail(String(r.http_status??'—'))}</b><br>${escaparHtmlEmail(String(j.mensagem||''))}<br><b>Seu Nº:</b> ${escaparHtmlEmail(String(r.seuNumero||''))}<br><b>Nosso Nº retornado:</b> ${escaparHtmlEmail(String(r.nossoNumero_retornado||'não identificado'))}<br><b>Reenvio automático:</b> NÃO${historicoMsg}<div style="margin-top:10px;max-height:430px;overflow:auto;background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px;"><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;">${escaparHtmlEmail(JSON.stringify(r.resposta_bradesco||{},null,2))}</pre></div><span class="bb-cert-ajuda">V255: a tentativa fica registrada no backend e os dados retornados pelo Bradesco ficam disponíveis no Histórico para impressão. Se o Bradesco rejeitar com HTTP 400, uma nova prévia corrigida pode ser enviada manualmente; HTTP 2xx e resultados incertos permanecem bloqueados. Quando houver aceite, o portal salva a emissão no Histórico para consulta/impressão.</span>`;}
  }catch(e){bradescoPreviewProducaoV248=null;if(out){out.className='bb-cert-aviso erro';out.textContent='❌ Emissão não concluída: '+String(e.message||e)+' O sistema não fará repetição automática. Confira no Bradesco antes de qualquer nova tentativa.';}alert('A tentativa não foi repetida.\n\n'+String(e.message||e)+'\n\nConfira o Bradesco antes de tentar novamente.');}
  finally{if(prepBtn)prepBtn.disabled=false;}
}

// V295 — BB: enriquece títulos externos com dados completos; Bradesco: diagnóstico da exigência de Nosso Número.


// V297 — diagnóstico seguro/somente leitura de um título externo do Banco do Brasil.
async function diagnosticarTituloExternoBbV297(){
  try{
    const ext=(window.carteiraExternaV294?.bb||[])[0];
    const padrao=String(ext?.nosso_numero||'');
    const nosso=prompt('Nosso Número de um título externo BB para diagnóstico:',padrao)||'';
    if(!nosso.trim())return;
    const j=await bbReq('diagnosticar-titulo-externo',{method:'POST',body:{nosso_numero:nosso.trim()}});
    const candidatos=Array.isArray(j?.candidatos)?j.candidatos:[];
    const todos=Array.isArray(j?.campos)?j.campos:[];
    const linhas=(candidatos.length?candidatos:todos).map(x=>`${x.campo}: ${x.valor}`).join('\n');
    const w=window.open('','_blank');if(!w)return alert('Libere pop-ups para abrir o diagnóstico.');
    const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Diagnóstico BB ${esc(nosso)}</title><style>body{font:14px Arial;padding:20px;max-width:1100px;margin:auto}pre{white-space:pre-wrap;background:#f5f5f5;border:1px solid #ddd;padding:14px;border-radius:8px}h1{font-size:20px}.ok{background:#e8f5e9;padding:12px;border-radius:8px}</style></head><body><h1>Diagnóstico de título externo — Banco do Brasil</h1><div class="ok"><b>Somente leitura.</b> Nenhum boleto foi emitido, alterado ou salvo. Credenciais/tokens não são exibidos.</div><p><b>Nosso Número:</b> ${esc(nosso)} • <b>HTTP:</b> ${esc(j.http_status)} • <b>Campos encontrados:</b> ${esc(j.total_campos)}</p><p>Campos candidatos a Cliente / CPF-CNPJ / Seu Nº:</p><pre>${esc(linhas||'Nenhum campo candidato foi encontrado na resposta desta operação.')}</pre><p>Se Cliente/CPF-CNPJ/Seu Nº não aparecerem acima, esta consulta individual do BB não está devolvendo esses dados para esse título externo.</p></body></html>`);w.document.close();
  }catch(e){alert('Não foi possível executar o diagnóstico BB:\n\n'+e.message+'\n\nA consulta é somente leitura.');}
}

// V298 — mapeamento real BB externo: nomeSacadoCobranca, numeroInscricaoSacadoCobranca, numeroTituloCedenteCobranca, dataVencimentoTituloCobranca e valorOriginalTituloCobranca.

// V316 — filtro de vencimento aplicado aos relatórios completos e individuais BB/Bradesco.

// V352 — Preparação segura de baixa/substituição: NÃO executa baixa bancária
// enquanto endpoints, autorização e confirmação de status não estiverem validados.
function abrirBaixaSubstituicaoV352(id){
  if(negarOperacaoCobrancaV293())return;
  const x=(cobrancasBancarias||[]).find(r=>String(r.id)===String(id));
  if(!x)return alert('Título não encontrado.');
  if(!['aberto','vencido'].includes(String(x.status||'')))return alert('A operação está disponível apenas para boletos em aberto ou vencidos.');
  if(document.getElementById('modalBaixaV352'))document.getElementById('modalBaixaV352').remove();
  const modal=document.createElement('div');modal.id='modalBaixaV352';
  modal.style.cssText='position:fixed;inset:0;background:#0009;z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px';
  const escV=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  modal.innerHTML=`<section role="dialog" aria-modal="true" aria-label="Baixa ou substituição de boleto" style="width:min(560px,96vw);background:white;border-radius:14px;padding:22px;max-height:90vh;overflow:auto;font:14px Arial;color:#252525">
  <h2 style="margin:0 0 12px;color:#51459b">Baixar ou substituir boleto</h2>
  <p><b>${escV(x.cliente_nome)}</b> • ${escV(x.banco==='bb'?'Banco do Brasil':'Bradesco')}<br>Pedido: ${escV(x.numero_nf||'—')} • Nosso Número: ${escV(x.nosso_numero||'—')}<br>Valor atual: <b>${cobMoeda(x.valor)}</b> • Vencimento: ${escV(x.vencimento||'—')}</p>
  <label style="display:block;margin:12px 0"><input type="radio" name="baixaOpcaoV352" value="baixa" checked> Somente dar baixa no boleto</label>
  <label style="display:block;margin:12px 0"><input type="radio" name="baixaOpcaoV352" value="substituir"> Dar baixa e emitir outro com o valor correto</label>
  <div id="baixaNovosDadosV352" style="display:none;border:1px solid #ddd;padding:12px;border-radius:8px">
  <label>Valor correto (R$) <input id="baixaValorV352" type="text" inputmode="decimal" placeholder="600,37" style="width:100%;padding:10px;margin:5px 0 10px"></label>
  <label>Novo vencimento <input id="baixaVencV352" type="date" value="${escV(x.vencimento||'')}" style="width:100%;padding:10px;margin:5px 0"></label></div>
  <p style="background:#fff3d9;border-left:4px solid #e8a12b;padding:10px;line-height:1.45"><b>Baixa real Bradesco disponível somente após habilitação no servidor.</b> A baixa é irreversível e pode gerar tarifa. Banco do Brasil e emissão automática de substituição continuam indisponíveis. Confirme o retorno bancário antes de emitir outro boleto.</p>
  <div id="baixaResultadoV355" role="status" aria-live="polite" style="display:none;border:1px solid #ddd;background:#f8f9fc;padding:12px;border-radius:8px;margin:12px 0;line-height:1.5"></div>
  <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button type="button" id="baixaDiagnosticoV355" class="btn azul">Consultar situação da baixa</button><button type="button" id="baixaFecharV352" class="btn">Fechar</button><button type="button" id="baixaCopiarV352" class="btn azul">Copiar solicitação</button><button type="button" id="baixaRealV353" class="btn verde">Confirmar baixa no Bradesco</button></div></section>`;
  document.body.appendChild(modal);
  const dados=modal.querySelector('#baixaNovosDadosV352');
  modal.querySelectorAll('[name=baixaOpcaoV352]').forEach(el=>el.addEventListener('change',()=>dados.style.display=modal.querySelector('[name=baixaOpcaoV352]:checked').value==='substituir'?'block':'none'));
  modal.querySelector('#baixaFecharV352').onclick=()=>modal.remove();
  const btnReal=modal.querySelector('#baixaRealV353');
  const btnDiagnostico=modal.querySelector('#baixaDiagnosticoV355');
  const painelDiagnostico=modal.querySelector('#baixaResultadoV355');
  async function diagnosticarBaixaV355(){
    if(x.banco!=='bradesco')return;
    btnDiagnostico.disabled=true;
    painelDiagnostico.style.display='block';
    painelDiagnostico.textContent='Consultando registro da tentativa e situação oficial no Bradesco. Nenhuma baixa será enviada...';
    try{
      const r=await bradescoReqProducao('diagnosticar-baixa-v354',{id:x.id});
      const t=r.tentativa||{},c=r.consulta||{};
      const linhas=[r.tentativa_encontrada?'Tentativa anterior encontrada.':'Nenhuma tentativa V353 encontrada.',
        r.tentativa_encontrada?'Estado da tentativa: '+String(t.estado||'não informado'):'',
        t.http_status!=null?'HTTP da tentativa: '+String(t.http_status):'',
        t.possivel_eco_da_solicitacao?'A resposta armazenada parece conter os dados enviados, não uma confirmação explícita.':'',
        c.codigo_status!=null?'Código da consulta: '+String(c.codigo_status):'',
        c.descricao?'Situação no banco: '+String(c.descricao):'',
        c.baixado===true?'A consulta indica título baixado. Confirme com o banco antes de emitir outro.':c.pago===true?'O banco indica título pago. Não solicite baixa.':'',
        c.erro?'Consulta inconclusiva: '+String(c.erro):'',
        'Nova solicitação de baixa: BLOQUEADA até verificação bancária.'];
      painelDiagnostico.textContent=linhas.filter(Boolean).join('\n');
      painelDiagnostico.style.whiteSpace='pre-line';
      if(r.tentativa_encontrada){btnReal.disabled=true;btnReal.title='Tentativa anterior registrada; nenhuma nova baixa será enviada.';}
    }catch(e){painelDiagnostico.textContent='Não foi possível concluir o diagnóstico: '+e.message+'\nNão repita a baixa.';btnReal.disabled=true;}
    finally{btnDiagnostico.disabled=false;}
  }
  btnDiagnostico.onclick=diagnosticarBaixaV355;
  if(x.banco==='bradesco')void diagnosticarBaixaV355();

  if(x.banco!=='bradesco'){
    btnReal.disabled=true;btnReal.title='Baixa real do Banco do Brasil ainda não integrada';
  }
  btnReal.onclick=async()=>{
    if(x.banco!=='bradesco')return;
    const substituir=modal.querySelector('[name=baixaOpcaoV352]:checked').value==='substituir';
    const valor=modal.querySelector('#baixaValorV352').value.trim(),venc=modal.querySelector('#baixaVencV352').value;
    if(substituir&&(!(cobNum(valor)>0)||!/^\d{4}-\d{2}-\d{2}$/.test(venc)))return alert('Informe valor e vencimento do novo boleto.');
    if(!confirm(`ATENÇÃO — BAIXA REAL NO BRADESCO\n\nCliente: ${x.cliente_nome}\nNosso Número: ${x.nosso_numero}\nValor atual: ${cobMoeda(x.valor)}\n\nO boleto será CANCELADO NO BANCO. Pode haver tarifa.\n\n${substituir?'A nova emissão NÃO será automática. Após a baixa confirmada, emita o novo boleto pelo fluxo normal.':'Nenhum novo boleto será emitido.'}\n\nConfirma solicitar a baixa?`))return;
    const digitado=prompt('Para autorizar a baixa, digite exatamente: BAIXAR '+String(x.nosso_numero||''));
    if(digitado!==`BAIXAR ${x.nosso_numero}`)return alert('Confirmação não corresponde. Nada foi enviado.');
    btnReal.disabled=true;
    try{
      const out=await bradescoReqProducao('baixar-titulo-producao-v353',{id:x.id,nosso_numero:x.nosso_numero,confirmacao:'BAIXAR_TITULO_PRODUCAO'});
      if(!out.baixa_confirmada)throw new Error('Banco não confirmou a baixa.');
      modal.remove();if(typeof carregarCobrancasBancarias==='function')await carregarCobrancasBancarias();
      alert('Baixa confirmada pelo Bradesco. '+(substituir?'O NOVO BOLETO NÃO FOI EMITIDO. Use a emissão normal e confira o número único para não reutilizar o título antigo.':'Nenhum novo boleto foi emitido.'));
    }catch(e){alert('Baixa não concluída ou resultado não confirmado: '+e.message+'\nConsulte o Bradesco antes de repetir.');await diagnosticarBaixaV355();}
    finally{if(!painelDiagnostico.textContent.includes('Tentativa anterior encontrada.'))btnReal.disabled=false;}
  };
  modal.querySelector('#baixaCopiarV352').onclick=async()=>{
    const substituir=modal.querySelector('[name=baixaOpcaoV352]:checked').value==='substituir';
    const valor=modal.querySelector('#baixaValorV352').value.trim(),venc=modal.querySelector('#baixaVencV352').value;
    if(substituir&&(!(cobNum(valor)>0)||!/^\d{4}-\d{2}-\d{2}$/.test(venc)))return alert('Informe o valor correto e o novo vencimento.');
    const texto=['SOLICITAÇÃO PARA CONFERÊNCIA MANUAL — NÃO EXECUTADA',`Banco: ${x.banco}`,`Cliente: ${x.cliente_nome}`,`Pedido: ${x.numero_nf||''}`,`Nosso Número: ${x.nosso_numero||''}`,`Valor original: ${cobMoeda(x.valor)}`,`Ação: ${substituir?'Baixar e emitir novo':'Somente baixar'}`,...(substituir?[`Novo valor: ${cobMoeda(cobNum(valor))}`,`Novo vencimento: ${venc}`]:[]),'Verificar situação bancária e possíveis tarifas antes de executar.'].join('\n');
    try{await navigator.clipboard.writeText(texto);alert('Solicitação copiada. Nenhuma operação foi realizada no banco.')}catch(_){window.prompt('Copie a solicitação:',texto)}
  };
}


// V391 — Identificação de cada parcela no recibo de entrega (somente PDF local).
// Usa o número da parcela armazenado no título; não modifica o documento bancário.
function numeroDocumentoCanhotoV391(r){
  const bruto=String(r?.numero_nf||r?.numero_titulo||'').trim();
  if(!bruto)return '-';
  const numero=Number(r?.parcela_numero);
  const total=Number(r?.parcela_total);
  // Se já houver sufixo de parcela no próprio documento, não duplicar.
  if(/[-/]\d{1,3}$/.test(bruto))return bruto;
  // Não inventar a parcela quando o registro não a informa.
  if(!Number.isInteger(numero)||numero<1||numero>999)return bruto;
  // Identificar mesmo quando parcela_total estiver ausente (registro parcelado conhecido).
  if(Number.isInteger(total)&&total===1)return bruto;
  return `${bruto}-${String(numero).padStart(2,'0')}`;
}

// V382 - Canhotos fiéis ao layout da Impressão Normal, com logomarcas e CPF/CNPJ.
// Geração local, sem API bancária e sem modificar títulos.
async function imprimirCanhotosPorFiltroV381(){
  const botao=document.getElementById('cobBtnCanhotosFiltroV381');
  const texto=botao?.textContent||'Imprimir canhotos por filtro';
  const unicos=new Map();
  for(const r of cobrancasFiltradasHistoricoV178()){
    const banco=codigoBancoCobranca(r?.banco_nome||r?.banco||'');
    if(!['aberto','pago','vencido'].includes(String(r?.status||'')))continue;
    if(banco==='bb'&&!String(r?.nosso_numero||'').trim())continue;
    if(banco==='bradesco'&&!String(r?.linha_digitavel||'').trim())continue;
    if(!['bb','bradesco'].includes(banco))continue;
    const chave=String(r.id||`${banco}|${r.nosso_numero||r.linha_digitavel}|${r.numero_nf||''}|${r.parcela_numero||1}`);
    if(!unicos.has(chave))unicos.set(chave,{...r,_bancoCanhoto:banco});
  }
  // Agrupa BB primeiro, Bradesco depois; vencimento crescente dentro de cada banco.
  const lista=[...unicos.values()].sort((a,b)=>(a._bancoCanhoto==='bb'?0:1)-(b._bancoCanhoto==='bb'?0:1)||String(a.vencimento||'9999-12-31').localeCompare(String(b.vencimento||'9999-12-31'))||String(a.cliente_nome||'').localeCompare(String(b.cliente_nome||''),'pt-BR')||Number(a.parcela_numero||1)-Number(b.parcela_numero||1));
  if(!lista.length)return alert('Nenhum boleto emitido encontrado nos filtros atuais. Títulos cancelados e pendentes não entram.');
  if(!confirm(`Imprimir ${lista.length} canhoto(s) no modelo dos boletos completos, em um único PDF?\n\nOrdem: Banco do Brasil primeiro, depois Bradesco. Vencimento crescente em cada banco.\n\nBB: ${lista.filter(x=>x._bancoCanhoto==='bb').length} | Bradesco: ${lista.filter(x=>x._bancoCanhoto==='bradesco').length}\n\nSem nova emissão ou alteração bancária.`))return;
  try{
    if(botao){botao.disabled=true;botao.textContent='Montando canhotos originais...';}
    await carregarScriptUmaVez('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js','PDFLib');
    const {PDFDocument,StandardFonts,rgb}=PDFLib;
    const pdf=await PDFDocument.create(), normal=await pdf.embedFont(StandardFonts.Helvetica), bold=await pdf.embedFont(StandardFonts.HelveticaBold);
    const W=595.28,H=841.89,M=26,CW=W-2*M,CH=190,GAP=11,POR=4;
    const preto=rgb(.06,.06,.06),cinza=rgb(.36,.36,.36);
    const seguro=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\u2010-\u2015]/g,'-').replace(/[^\x20-\x7E]/g,' ').replace(/\s+/g,' ').trim();
    const fmtData=v=>{const a=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(a)?`${a.slice(8,10)}/${a.slice(5,7)}/${a.slice(0,4)}`:'-';};
    const fmtDoc=v=>{const d=String(v||'').replace(/\D/g,'');return d.length===11?d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'):d.length===14?d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5'):'';};
    const line=(pg,x,y,x2,y2,w=.55)=>pg.drawLine({start:{x,y},end:{x:x2,y:y2},thickness:w,color:preto});
    const rect=(pg,x,y,w,h)=>pg.drawRectangle({x,y,width:w,height:h,borderColor:preto,borderWidth:.65});
    const text=(pg,value,x,y,width,size=7,font=normal,align='left')=>{
      let t=seguro(value),sz=size;
      while(t.length&&sz>4.0&&font.widthOfTextAtSize(t,sz)>width)sz-=.2;
      while(t.length&&font.widthOfTextAtSize(t,sz)>width)t=t.slice(0,-1);
      const xx=align==='right'?x+width-font.widthOfTextAtSize(t,sz):align==='center'?x+(width-font.widthOfTextAtSize(t,sz))/2:x;
      pg.drawText(t,{x:xx,y,size:sz,font,color:preto});
    };
    const cell=(pg,x,top,w,h,label,value,opts={})=>{
      rect(pg,x,top-h,w,h);
      text(pg,label,x+5,top-9,w-10,opts.labelSize||5,normal);
      text(pg,value,x+5,top-h+6,w-10,opts.valueSize||7,opts.bold?bold:normal,opts.align||'left');
    };
    const loadImg=async(path,type)=>{
      try{const resp=await fetch(new URL(path,location.href).href,{cache:'force-cache'});if(!resp.ok)throw Error(String(resp.status));const bytes=new Uint8Array(await resp.arrayBuffer());return type==='png'?await pdf.embedPng(bytes):await pdf.embedJpg(bytes)}catch(e){console.warn('Logo canhoto indisponível:',path,e);return null}
    };
    const [bbLogo,bradescoLogo,sofLogo]=await Promise.all([loadImg('assets/bb-logo.png','png'),loadImg('assets/bradesco-logo.png','png'),loadImg('assets/sofisticatto-logo.jpeg','jpg')]);
    const drawImg=(pg,img,x,y,w,h)=>{if(!img)return false;const scale=Math.min(w/img.width,h/img.height);pg.drawImage(img,{x:x+(w-img.width*scale)/2,y:y+(h-img.height*scale)/2,width:img.width*scale,height:img.height*scale});return true;};
    for(let i=0;i<lista.length;i++){
      const r=lista[i],pg=i%POR===0?pdf.addPage([W,H]):pdf.getPages()[pdf.getPageCount()-1];
      const top=H-M-(i%POR)*(CH+GAP),left=M,bb=r._bancoCanhoto==='bb';
      const headH=32,rowH=22,finH=27,recH=24,payH=23,entregaH=38;
      const bankW=139,codeW=54,titleW=78,logoW=92,linhaW=CW-bankW-codeW-titleW-logoW;
      rect(pg,left,top-headH,CW,headH);
      const bankImg=bb?bbLogo:bradescoLogo;
      if(!drawImg(pg,bankImg,left+5,top-headH+6,bankW-10,headH-12))text(pg,bb?'BANCO DO BRASIL':'BRADESCO',left+7,top-headH+16,bankW-14,12,bold);
      let x=left+bankW;line(pg,x,top-headH,x,top);text(pg,bb?'001-9':'237-2',x+2,top-headH+12,codeW-4,13,bold,'center');
      x+=codeW;line(pg,x,top-headH,x,top);text(pg,r.linha_digitavel||'',x+3,top-headH+14,linhaW-6,8,bold,'center');
      x+=linhaW;line(pg,x,top-headH,x,top);text(pg,'Recibo de Entrega',x+3,top-headH+16,titleW-6,8,bold,'center');
      x+=titleW;line(pg,x,top-headH,x,top);
      if(!drawImg(pg,sofLogo,x+3,top-headH+3,logoW-6,headH-6))text(pg,'Sofisticatto',x+3,top-headH+16,logoW-6,10,bold,'center');
      let y=top-headH;const rightW=181,leftW=CW-rightW;
      cell(pg,left,y,leftW,rowH,'Nome do Beneficiario/CNPJ/CPF','SOFISTICATTO COSMETICOS - CNPJ: 05.451.985/0001-95',{valueSize:6});
      cell(pg,left+leftW,y,rightW,rowH,'Agencia / Codigo do Beneficiario',bb?'03483-5 / 19039-X':'2274-8 / 0280052-7',{valueSize:7});
      y-=rowH;
      const cpf=fmtDoc(r.cpf_cnpj||r.cliente_cpf_cnpj||r.documento_pagador||r.pagador_documento||'');
      cell(pg,left,y,leftW,rowH,'Pagador / CNPJ / CPF',`${r.cliente_nome||'-'}${cpf?' - '+cpf:''}`,{valueSize:7,bold:true});
      cell(pg,left+leftW,y,rightW,rowH,'Nosso Numero',r.nosso_numero||'-',{valueSize:8});
      y-=rowH;
      const widths=[110,102,60,58,CW-330];
      const vals=[['Data de Vencimento',fmtData(r.vencimento)],['Nr Documento',numeroDocumentoCanhotoV391(r)],['Especie','DM'],['Moeda','R$'],['Valor do Documento',cobMoeda(r.valor)]];
      let fx=left;vals.forEach((a,j)=>{cell(pg,fx,y,widths[j],finH,a[0],a[1],{valueSize:j===4?9:7,bold:j===4,align:j===4?'right':'center'});fx+=widths[j]});
      y-=finH;
      const recWidths=[189,153,95,CW-437],recLabels=['Recebi(emos) o boleto com essas caracteristicas.','Assinatura','Data da Entrega','Nome'];
      let rx=left;recLabels.forEach((label,j)=>{rect(pg,rx,y-recH,recWidths[j],recH);text(pg,label,rx+5,y-16,recWidths[j]-10,j===0?5:6);rx+=recWidths[j]});
      y-=recH;
      // V410: quadro completo de entrega do Bradesco, conservando 4 canhotos por A4.
      // Somente comprovante de entrega; nenhum dado bancario e modificado.
      if(!bb){
        rect(pg,left,y-entregaH,CW,entregaH);
        text(pg,'COMPROVANTE DE ENTREGA - Motivos de nao entrega (marcar)',left+5,y-10,CW-10,6,bold);
        const motivos=[
          'Mudou-se','Ausente','Nao existe N. indicado',
          'Nao procurado','Recusado','Endereco insuficiente',
          'Desconhecido','Falecido','Outros (anotar no verso)'
        ];
        const colW=(CW-12)/3;
        motivos.forEach((mot,j)=>{
          const col=j%3,row=Math.floor(j/3);
          const xx=left+5+col*colW, yy=y-20-row*8;
          rect(pg,xx,yy-1,5,5);
          text(pg,mot,xx+9,yy,colW-13,5.5);
        });
      }else{
        rect(pg,left,y-entregaH,CW,entregaH);
        text(pg,'COMPROVANTE DE ENTREGA',left+5,y-10,CW-10,6,bold);
        text(pg,'Observacoes: ______________________________________________________________',left+6,y-26,CW-12,6);
      }
      y-=entregaH;rect(pg,left,y-payH,CW,payH);text(pg,'Local de Pagamento',left+7,y-11,CW-14,5);text(pg,bb?'Pagavel em qualquer banco.':'Pagavel preferencialmente na Rede Bradesco e Bradesco Expresso',left+7,y-19,CW-14,7,bold);
      y-=payH;
      if(i%POR!==POR-1&&i!==lista.length-1){line(pg,left+42,y-9,left+CW,y-9,.45);text(pg,'Corte aqui',left,y-11,40,5,normal);}
    }
    const bytes=await pdf.save(),blob=new Blob([bytes],{type:'application/pdf'});
    visualizarPdfLeveSofisticatto(blob,'Canhotos originais por banco e vencimento.pdf');
  }catch(e){console.error('Canhotos V382',e);alert('Nao foi possivel gerar os canhotos: '+(e?.message||e));}
  finally{if(botao){botao.disabled=false;botao.textContent=texto;}}
}


// V400: histórico abre a consulta individual Bradesco, não o antigo atalho CAPTCHA.
function abrirSegundaViaBradescoHistoricoV400(id){
  const x=(cobrancasBancarias||[]).find(r=>String(r.id)===String(id));
  if(!x||String(x.banco||'').toLowerCase()!=='bradesco')return alert('Título Bradesco não encontrado.');
  if(['pago','cancelado'].includes(String(x.status||'').toLowerCase()))return alert('Título pago ou cancelado: segunda via para pagamento indisponível.');
  if(typeof window.sv388Abrir!=='function')return alert('Módulo de consulta individual indisponível. Atualize a página (Ctrl+F5).');
  window.sv388Abrir('bradesco',{
    ...x,cliente:x.cliente_nome,referencia:documentoBoletoBradescoV536(x),
    seu_numero:documentoBoletoBradescoV536(x),cpf_cnpj:x.cpf_cnpj,
    codigo_barras:x.codigo_barras,linha_digitavel:x.linha_digitavel
  });
  const consultar=document.querySelector('#sv388 [data-consultar]');
  if(consultar)consultar.click();
}

// V383 — Acesso assistido à 2ª via oficial Bradesco.
// Não simula o site, não contorna CAPTCHA, não altera valores/linhas digitáveis.
function abrirSegundaViaAtualizadaBradescoV383(id){
  const x=(cobrancasBancarias||[]).find(r=>String(r.id)===String(id));
  if(!x||String(x.banco||'').toLowerCase()!=='bradesco')return alert('Título Bradesco não encontrado.');
  if(['pago','cancelado'].includes(String(x.status||'').toLowerCase()))return alert('Este título está marcado como pago ou cancelado. Consulte o status bancário antes de solicitar outra via.');
  const soNumeros=v=>String(v||'').replace(/\D/g,'');
  const doc=soNumeros(x.cpf_cnpj||x.documento_pagador||'');
  const nosso=soNumeros(x.nosso_numero||'');
  const beneficiario='05451985000195'; // CNPJ Sofisticatto: conferir com cadastro bancário antes de usar
  const oficial='https://www.ib12.bradesco.com.br/ibpfsegundaviaboleto/segundaViaBoletoMontarCPFCNPJ.do';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const modal=document.createElement('div');
  modal.id='bradesco-segunda-via-v383';
  modal.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#0009;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<section role="dialog" aria-modal="true" aria-label="Segunda via atualizada Bradesco" style="background:white;color:#202020;border-radius:14px;padding:22px;width:min(620px,95vw);max-height:90vh;overflow:auto;box-shadow:0 12px 40px #0005;font:14px Arial"><h2 style="margin:0 0 12px">Bradesco — 2ª via atualizada</h2><p><b>Cliente:</b> ${esc(x.cliente_nome||'—')}<br><b>NF:</b> ${esc(x.numero_nf||'—')}<br><b>Vencimento original:</b> ${esc(x.vencimento||'—')}</p><p style="background:#fff3cd;padding:10px;border-radius:8px">A 2ª via oficial vencida é atualizada pelo banco para pagamento na data de emissão. Esta função <b>não altera o vencimento, o valor nem o boleto no Histórico</b>. O site exige CAPTCHA preenchido manualmente.</p><div style="display:grid;gap:9px">${[['CPF/CNPJ do pagador',doc],['CPF/CNPJ do beneficiário',beneficiario],['Nosso Número (confira no boleto)',nosso]].map(([nome,valor])=>`<label style="display:block"><b>${esc(nome)}</b><div style="display:flex;gap:8px;margin-top:4px"><input readonly value="${esc(valor)}" style="flex:1;min-width:0;padding:9px;border:1px solid #ccc;border-radius:6px"><button type="button" data-copiar="${esc(valor)}" style="padding:8px 12px;cursor:pointer">Copiar</button></div></label>`).join('')}</div><p style="font-size:12px;color:#555">Se o Nosso Número estiver incompleto ou ausente, consulte o boleto original. Confirme o CNPJ do beneficiário antes de continuar.</p><div style="display:flex;flex-wrap:wrap;gap:9px;justify-content:flex-end"><button type="button" data-fechar style="padding:10px;cursor:pointer">Fechar</button><button type="button" data-site style="padding:10px 14px;background:#a11b27;color:white;border:0;border-radius:6px;cursor:pointer">Abrir 2ª via oficial Bradesco ↗</button></div></section>`;
  document.body.appendChild(modal);
  modal.querySelector('[data-fechar]').onclick=()=>modal.remove();
  modal.addEventListener('click',e=>{if(e.target===modal)modal.remove();});
  modal.querySelectorAll('[data-copiar]').forEach(b=>b.onclick=async()=>{const valor=b.getAttribute('data-copiar');if(!valor)return alert('Dado indisponível no Histórico. Consulte o boleto original.');try{await navigator.clipboard.writeText(valor);b.textContent='Copiado ✓';}catch(e){alert('Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.');}});
  modal.querySelector('[data-site]').onclick=()=>{const w=window.open(oficial,'_blank','noopener,noreferrer');if(!w)alert('Libere pop-ups para abrir o site oficial do Bradesco.');};
}


/* V422 — Auditoria somente leitura de encargos Bradesco.
   Não atualiza o Supabase e não envia instruções ao banco. */
let auditoriaEncargosBradescoPortalDados=[];
async function auditarEncargosBradescoPortal(){
  const status=document.getElementById('auditoriaEncargosBradescoStatus');
  const area=document.getElementById('auditoriaEncargosBradescoResultado');
  if(!status||!area)return;
  if(typeof negarOperacaoCobrancaV293==='function'&&negarOperacaoCobrancaV293())return;
  status.textContent='Consultando registros locais do Bradesco...';
  area.textContent='';
  try{
    const todos=[];
    for(let inicio=0;inicio<10000;inicio+=500){
      const r=await banco.from('cobrancas_bancarias')
        .select('id,banco,status,cliente_nome,numero_nf,parcela_numero,nosso_numero,valor,vencimento,juros_percentual,multa_percentual,emitido_em')
        .eq('banco','bradesco').order('id',{ascending:true}).range(inicio,inicio+499);
      if(r.error)throw r.error;
      todos.push(...(r.data||[]));
      if((r.data||[]).length<500)break;
    }
    auditoriaEncargosBradescoPortalDados=todos.filter(x=>x.emitido_em&&['aberto','vencido'].includes(String(x.status||'').toLowerCase())&&(Number(x.juros_percentual||0)!==5||Number(x.multa_percentual||0)!==2));
    const pagos=todos.filter(x=>x.status==='pago').length;
    status.textContent=`${todos.length} títulos Bradesco encontrados; ${auditoriaEncargosBradescoPortalDados.length} emitidos e em aberto com encargos locais diferentes do padrão; ${pagos} pagos excluídos da lista. Consulta apenas do cadastro interno: não comprova o registro bancário.`;
    if(!auditoriaEncargosBradescoPortalDados.length){area.textContent='Nenhum título elegível encontrado no cadastro.';return;}
    const tabela=document.createElement('table');
    tabela.style.cssText='width:100%;border-collapse:collapse;font-size:12px';
    const cab=document.createElement('thead'),tr=document.createElement('tr');
    ['Documento','Nosso número','Vencimento original no cadastro','Valor','Juros %','Multa %','Situação'].forEach(t=>{const th=document.createElement('th');th.textContent=t;th.style.padding='6px';tr.appendChild(th);});
    cab.appendChild(tr);tabela.appendChild(cab);
    const corpo=document.createElement('tbody');
    auditoriaEncargosBradescoPortalDados.forEach(x=>{
      const linha=document.createElement('tr');
      [x.numero_nf||'',x.nosso_numero||'',String(x.vencimento||'').slice(0,10),Number(x.valor||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),String(x.juros_percentual??'não informado'),String(x.multa_percentual??'não informado'),x.status||''].forEach(v=>{const td=document.createElement('td');td.textContent=v;td.style.cssText='padding:6px;border-top:1px solid #ddd';linha.appendChild(td);});
      corpo.appendChild(linha);
    });
    tabela.appendChild(corpo);area.appendChild(tabela);
  }catch(e){status.textContent='Falha na auditoria: '+String(e.message||e);}
}
function exportarAuditoriaEncargosBradescoPortal(){
  if(!auditoriaEncargosBradescoPortalDados.length)return alert('Execute a consulta antes de exportar.');
  const col=['numero_nf','parcela_numero','nosso_numero','cliente_nome','vencimento','valor','juros_percentual','multa_percentual','status','emitido_em'];
  const csv=[col.join(';'),...auditoriaEncargosBradescoPortalDados.map(r=>col.map(k=>'"'+String(r[k]??'').replace(/"/g,'""')+'"').join(';'))].join('\r\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='auditoria-encargos-bradesco.csv';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}


/* V423: Prévia documental de regularização, SEM transmissão bancária.
   Os percentuais são intenções, nunca confirmação de registro. */
function prepararRegularizacaoBradescoPortal(){
  const area=document.getElementById('regularizacaoBradescoPrevia');
  if(!area)return;
  area.replaceChildren();
  if(!auditoriaEncargosBradescoPortalDados.length){
    area.textContent='Execute primeiro a consulta dos títulos em aberto.';return;
  }
  const titulo=document.createElement('p');
  titulo.textContent='Prévia de regularização: '+auditoriaEncargosBradescoPortalDados.length+' títulos candidatos. Nenhuma instrução foi enviada ao Bradesco.';
  area.appendChild(titulo);
  const aviso=document.createElement('p');
  aviso.textContent='IMPORTANTE: antes de transmitir, confirmar com o banco o layout de manutenção habilitado no convênio, os códigos de juros/multa e a aceitação de datas anteriores. Conferir também as condições contratuais. Os títulos pagos não integram esta prévia.';
  area.appendChild(aviso);
  const exemplo=auditoriaEncargosBradescoPortalDados.filter(x=>String(x.numero_nf||'').includes('55994'));
  const p=document.createElement('p');
  p.textContent=exemplo.length?'Exemplo 55994: '+exemplo.map(x=>String(x.numero_nf||'')+' / nosso nº '+String(x.nosso_numero||'')+' / vencimento '+String(x.vencimento||'').slice(0,10)).join('; '):'Título 55994 não localizado na lista atual.';
  area.appendChild(p);
  const botao=document.createElement('button');
  botao.type='button';botao.className='btn azul';botao.textContent='Baixar plano de manutenção (CSV, não é CNAB)';
  botao.addEventListener('click',()=>{
    const campos=['numero_nf','parcela_numero','nosso_numero','vencimento','valor','status'];
    const cab=[...campos,'juros_percentual_proposto','multa_percentual_proposta','inicio_juros_proposto','inicio_multa_proposto','situacao_instrucao'];
    const linhas=auditoriaEncargosBradescoPortalDados.map(x=>{
      const v=String(x.vencimento||'').slice(0,10);
      const inicio=/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T12:00:00Z'):null;
      if(inicio)inicio.setUTCDate(inicio.getUTCDate()+1);
      const data=inicio?inicio.toISOString().slice(0,10):'CONFERIR';
      return [...campos.map(k=>x[k]??''),5,2,data,data,'PENDENTE_VALIDACAO_BANCO'];
    });
    const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const csv=[cab.map(esc).join(';'),...linhas.map(row=>row.map(esc).join(';'))].join('\r\n');
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='plano-regularizacao-bradesco-nao-enviar-ao-banco.csv';
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  area.appendChild(botao);
}

function usuarioEhBancoV562(){return usuarioLogado?.tipo==='banco';}
function configurarAbasBancoV562(){
 Analise633.configurar();
 const restrito=usuarioEhBancoV562();
 for(const id of ['cobTabMassa','cobTabRemessas','cobTabCredenciais']){const e=document.getElementById(id);if(e)e.style.display=restrito?'none':'inline-flex';}
 for(const el of document.querySelectorAll('[onclick*="abrirEmissaoMassaRelatorios"]'))el.style.display=restrito?'none':'';
 if(restrito){const a=document.querySelector('.cobranca-integracao-aviso');if(a)a.textContent='Perfil Banco: Histórico, Análise de boletos e Emissão de boleto.';for(const id of ['cobAbaMassa','cobAbaRemessas','cobAbaCredenciais','cobAbaRegularizacao']){const e=document.getElementById(id);if(e)e.style.display='none';}const e=document.getElementById('cobAbaHistorico');if(e)e.style.display='block';}
 const b=document.getElementById('btnAuditoriaV562');if(b){b.hidden=usuarioLogado?.tipo!=='admin';b.style.display=b.hidden?'none':'inline-flex';}
}
function avisoSegurancaV562(){
 const v=document.getElementById('valor'),n=document.getElementById('relatorioNumeroNf'),a=document.getElementById('relatorioSegurancaV562');
 if(a&&v&&n){const msg=v.value.trim()?SegurancaEmissaoV562.motivo(valorParaNumero(v.value),[n.value],parcelasNovoRelatorio()):'';a.textContent=msg?'⚠ '+msg:'';}
 const b=document.getElementById('cobSegurancaV562');if(b&&document.getElementById('cobValor')?.value){const d=dadosNovaCobranca(),msg=SegurancaEmissaoV562.motivo(d.valor,[d.numero_nf,d.referencia],cobrancaManualParcelasV471);b.textContent=msg?'⚠ '+msg:'';}else if(b)b.textContent='';
}
document.addEventListener('input',e=>{if(['valor','relatorioNumeroNf','relatorioDataBase','relatorioCondicaoPagamento','relatorioCondicaoPersonalizada','cobValor','cobNumeroNf','cobReferencia','cobVencimento','cobCondicaoManualV471','cobCondicaoCustomV471'].includes(e.target?.id))avisoSegurancaV562();});
document.addEventListener('change',e=>{if(e.target?.closest('#boxNovoRelatorio,#cobAbaEmissao'))avisoSegurancaV562();});
async function abrirAuditoriaV562(){
 if(usuarioLogado?.tipo!=='admin')return;
 const box=document.getElementById('auditoriaV562');if(!box)return;box.hidden=false;box.textContent='Carregando últimas 50 tentativas...';
 try{const r=await banco.from('auditoria_bancaria_v562').select('criado_em,usuario_login,banco,referencia,cliente_nome,valor,estado,origem,finalidade,http_status,nosso_numero').order('criado_em',{ascending:false}).limit(50);if(r.error)throw r.error;const esc=escaparHtmlEmail;box.innerHTML='<h4>Auditoria de emissões — últimas 50 tentativas (V562)</h4><div style="overflow:auto"><table><thead><tr><th>Data/hora</th><th>Usuário</th><th>Banco</th><th>Referência</th><th>Cliente</th><th>Valor</th><th>Origem</th><th>Estado</th><th>Nosso nº</th></tr></thead><tbody>'+((r.data||[]).map(x=>'<tr>'+[new Date(x.criado_em).toLocaleString('pt-BR'),x.usuario_login,x.banco,x.referencia,x.cliente_nome,cobMoeda(x.valor),x.origem,x.estado,x.nosso_numero||'—'].map(v=>'<td>'+esc(String(v??''))+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="9">Nenhuma emissão auditada nesta versão.</td></tr>')+'</tbody></table></div>';}
 catch{box.textContent='Auditoria indisponível; não foi possível listar os registros.';}
}
