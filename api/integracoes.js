const financeiro=require('../lib/portal/financeiro-config');
/**
 * Sofisticatto Financeiro — API unificada de integrações V24.
 *
 * IMPORTANTE:
 * Todos os módulos são importados estaticamente para que a Vercel
 * os inclua corretamente no bundle da Serverless Function.
 */
const validarChave = require("../lib/integracoes/validar-chave");
const portalFinanceiro02Auth = require("../lib/portal/auth");
const portalFinanceiro02Data = require("../lib/portal/data");
const contasPagar = require("../lib/portal/contas-pagar");
const centralDocumentos = require("../lib/portal/central-documentos");
const consultaProdutosV539 = require("../lib/portal/consulta-produtos-v539");
const statusServidor = require("../lib/integracoes/status-servidor");
const salvarCredenciais = require("../lib/integracoes/salvar-credenciais");
const gestaoRodonavesV586 = require("../lib/integracoes/gestao-rodonaves-v586");
const gestaoTransportadorasV588 = require("../lib/integracoes/gestao-transportadoras-v588");
const statusCredenciais = require("../lib/integracoes/status-credenciais");
const testarHomologacao = require("../lib/integracoes/testar-homologacao");
const testarRodonavesAuth = require("../lib/integracoes/testar-rodonaves-auth");
const cotarRodonaves = require("../lib/integracoes/cotar-rodonaves");
const agendarColetaRodonaves = require("../lib/integracoes/agendar-coleta-rodonaves");
const agendarColetaRodonavesEndereco = require("../lib/integracoes/agendar-coleta-rodonaves-endereco");
const consultarColetaRodonaves = require("../lib/integracoes/consultar-coleta-rodonaves");
const atualizarStatus = require("../lib/integracoes/atualizar-status");
const consultarRastreioRodonaves = require("../lib/integracoes/consultar-rastreio-rodonaves");
const cotarAlfa = require("../lib/integracoes/cotar-alfa");
const consultarRastreioAlfa = require("../lib/integracoes/consultar-rastreio-alfa");
const atualizarRastreiosAlfa = require("../lib/integracoes/atualizar-rastreios-alfa");
const agendarColetaAccert = require("../lib/integracoes/agendar-coleta-accert");
const agendarColetaSSW = require("../lib/integracoes/agendar-coleta-ssw");
const cotarCorreios = require("../lib/integracoes/cotar-correios");
const consultarRastreioCorreios = require("../lib/integracoes/consultar-rastreio-correios");
const testarCorreios = require("../lib/integracoes/testar-correios");
const configuracaoCorreios = require("../lib/integracoes/configuracao-correios");
const faturasCorreios = require("../lib/integracoes/faturas-correios");
const consultarRastreioSSW = require("../lib/integracoes/consultar-rastreio-ssw");
const descobrirXmlSSW = require("../lib/integracoes/descobrir-xml-ssw");
const descobrirEntradasRodonaves = require("../lib/integracoes/descobrir-entradas-rodonaves");
const descobrirEntradasGmail = require("../lib/integracoes/descobrir-entradas-gmail");
const cotarSSW = require("../lib/integracoes/cotar-ssw");
const salvarRastreioLogistica = require("../lib/integracoes/salvar-rastreio-logistica");
const atualizarRastreiosGeral = require("../lib/integracoes/atualizar-rastreios-geral");
const documentosCorreios = require("../lib/integracoes/documentos-correios");
const cartaEnvelope = require("../lib/integracoes/carta-envelope");
const criarPrepostagemCorreios = require("../lib/integracoes/criar-prepostagem-correios");
const cancelarPrepostagemCorreios = require("../lib/integracoes/cancelar-prepostagem-correios");
const buscarCepCorreios = require("../lib/integracoes/buscar-cep-correios");
const verificarCobertura = require("../lib/integracoes/verificar-cobertura");
const testarBraspressAuth = require("../lib/integracoes/testar-braspress-auth");
const cotarBraspress = require("../lib/integracoes/cotar-braspress");
const rastrearBraspress = require("../lib/integracoes/rastrear-braspress");
const consultarRastreioBraspress = require("../lib/integracoes/consultar-rastreio-braspress");

const gnreCertificado = require("../lib/integracoes/gnre-certificado");
const gnreDiagnostico = require("../lib/integracoes/gnre-diagnostico");
const gnreV490 = require("../lib/integracoes/gnre-piloto-51185-preflight");
const gnreV491 = require("../lib/integracoes/gnre-producao-real-51185");
const gnreArquivo = require("../lib/integracoes/gnre-arquivo-guias");
const gnreFiscalV603 = require("../lib/integracoes/gnre-fiscal-v603");
const gnreConfigMultiUf = require("../lib/integracoes/gnre-config-multiuf");
const gnrePreEnvioMg = require("../lib/integracoes/gnre-preenvio-mg");
const gnreProducaoSe = require("../lib/integracoes/gnre-producao-se");
const gnreRelatorioUfs = require("../lib/integracoes/gnre-relatorio-ufs");
const diagnosticoDfeV445 = require("../lib/integracoes/diagnostico-dfe-v445");
const sefazDfeV477 = require("../lib/integracoes/sefaz-dfe");
const ROTAS = Object.freeze({
  "diagnostico-dfe-v445": diagnosticoDfeV445,
  "sefaz-dfe": sefazDfeV477,
  "gnre-diagnostico": gnreDiagnostico,
  "gnre-piloto-51185-preflight": gnreV490,
  "gnre-producao-real-51185": gnreV491,
  "gnre-arquivo-guias": gnreArquivo,
  "gnre-mg-fontes": require("../lib/integracoes/gnre-mg-fontes"),
  "gnre-fiscal-v603": gnreFiscalV603,
  "gnre-config-multiuf": gnreConfigMultiUf,
  "gnre-preenvio-mg": gnrePreEnvioMg,
  "gnre-producao-se": gnreProducaoSe,
  "gnre-relatorio-ufs": gnreRelatorioUfs,
  "gnre-certificado": gnreCertificado,
  "validar-chave": validarChave,
  "status-servidor": statusServidor,
  "salvar-credenciais": salvarCredenciais,
  "gestao-rodonaves-v586": gestaoRodonavesV586,
  "gestao-transportadoras-v588": gestaoTransportadorasV588,
  "status-credenciais": statusCredenciais,
  "testar-homologacao": testarHomologacao,
  "testar-rodonaves-auth": testarRodonavesAuth,
  "cotar-rodonaves": cotarRodonaves,
  "agendar-coleta-rodonaves": agendarColetaRodonaves,
  "agendar-coleta-rodonaves-endereco": agendarColetaRodonavesEndereco,
  "consultar-coleta-rodonaves": consultarColetaRodonaves,
  "atualizar-status": atualizarStatus,
  "consultar-rastreio-rodonaves": consultarRastreioRodonaves,
  "cotar-alfa": cotarAlfa,
  "consultar-rastreio-alfa": consultarRastreioAlfa,
  "atualizar-rastreios-alfa": atualizarRastreiosAlfa,
  "agendar-coleta-accert": agendarColetaAccert,
  "agendar-coleta-ssw": agendarColetaSSW,
  "cotar-correios": cotarCorreios,
  "consultar-rastreio-correios": consultarRastreioCorreios,
  "testar-correios": testarCorreios,
  "configuracao-correios": configuracaoCorreios,
  "faturas-correios": faturasCorreios,
  "consultar-rastreio-ssw": consultarRastreioSSW,
  "descobrir-xml-ssw": descobrirXmlSSW,
  "descobrir-entradas-rodonaves": descobrirEntradasRodonaves,
  "descobrir-entradas-gmail": descobrirEntradasGmail,
  "cotar-ssw": cotarSSW,
  "salvar-rastreio-logistica": salvarRastreioLogistica,
  "atualizar-rastreios-geral": atualizarRastreiosGeral,
  "documentos-correios": documentosCorreios,
  "carta-envelope": cartaEnvelope,
  "criar-prepostagem-correios": criarPrepostagemCorreios,
  "cancelar-prepostagem-correios": cancelarPrepostagemCorreios,
  "buscar-cep-correios": buscarCepCorreios,
  "verificar-cobertura": verificarCobertura,
  "testar-braspress-auth": testarBraspressAuth,
  "cotar-braspress": cotarBraspress,
  "rastrear-braspress": rastrearBraspress,
  "consultar-rastreio-braspress": consultarRastreioBraspress,
});

function responder(res, status, body) {
  return res.status(status).json(body);
}

function detalhesErro(erro) {
  return {
    nome: erro?.name || "Error",
    mensagem: erro?.message || String(erro),
    codigo: erro?.code || null,
    arquivo: erro?.requireStack?.[0] || null
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control','no-store');
  const action = String(req.query?.action || req.body?.action || "").trim();
  if(action === "central-vendas") return require("../lib/portal/central-vendas")(req,res);
  if(action === "portal-auth") return portalFinanceiro02Auth(req,res);
  if(action === "portal-data") return portalFinanceiro02Data(req,res);
  if(action === "contas-pagar") return contasPagar(req,res);
  if(action === "central-documentos") return centralDocumentos(req,res);
  if(action === "consulta-produtos-v539") return consultaProdutosV539(req,res);

  if (action === "health") {
    return responder(res, 200, {
      ok: true,
      servico: "sofisticatto-financeiro",
      modulo: "api-integracoes-unificada",
      versao: "53-v128-correios-consulta-registro-prepostagem",
      rotas_carregadas: Object.keys(ROTAS).length,
      node: process.version,
      ambiente: process.env.VERCEL_ENV || "local",
      variaveis: {
        integrations_admin_key: Boolean(process.env.INTEGRATIONS_ADMIN_KEY),
        integrations_encryption_key: Boolean(process.env.INTEGRATIONS_ENCRYPTION_KEY),
        supabase_url: Boolean(financeiro.raw().url),
        supabase_service_role_key: Boolean(financeiro.raw().key),
        cron_secret: Boolean(process.env.CRON_SECRET),
        alfa_api_key: Boolean(process.env.ALFA_API_KEY),
        accert_ssw: Boolean(
          (process.env.ACCERT_SSW_DOMINIO||process.env.ACCERT_DOMINIO||'ACC') &&
          (process.env.ACCERT_SSW_LOGIN||process.env.ACCERT_LOGIN||process.env.SSW_ACCERT_LOGIN) &&
          (process.env.ACCERT_SSW_SENHA||process.env.ACCERT_SENHA||process.env.SSW_ACCERT_SENHA)
        ),
        tg_ssw: Boolean(
          (process.env.TG_SSW_DOMINIO||process.env.TGT_SSW_DOMINIO||process.env.TG_DOMINIO||process.env.TGT_DOMINIO||'TGT') &&
          (process.env.TG_SSW_LOGIN||process.env.TGT_SSW_LOGIN||process.env.TG_LOGIN||process.env.TGT_LOGIN) &&
          (process.env.TG_SSW_SENHA||process.env.TGT_SSW_SENHA||process.env.TG_SENHA||process.env.TGT_SENHA)
        ),
        correios: Boolean(process.env.CORREIOS_USUARIO && process.env.CORREIOS_CODIGO_ACESSO)
      },
      data: new Date().toISOString()
    });
  }

  const executar = Object.hasOwn(ROTAS,action)?ROTAS[action]:null;
  if (!executar) {
    return responder(res, 404, {
      ok: false,
      erro: "Ação de integração não encontrada.",
      action: 'desconhecida'
    });
  }

  try {
    return await executar(req, res);
  } catch (erro) {
    const diagnostico = {nome:String(erro?.name||'Error').slice(0,60)};
    console.error("[API INTEGRACOES V33]", {
      action,
      method: req.method,
      diagnostico
    });

    if (res.headersSent) return;

    return responder(res, 500, {
      ok: false,
      erro: "Falha interna ao executar a integração.",
      action
    });
  }
};
