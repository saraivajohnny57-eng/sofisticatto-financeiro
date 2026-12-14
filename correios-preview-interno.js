/* Correios V585: impressão térmica 100×150 também com restrição oficial. */
(function(){
"use strict";
let busy=false,active=null;
const avisoAereo="A API dos Correios não informou a lista de adicionais. Confira o PDF oficial e a classificação real do conteúdo antes de postar. A ausência do símbolo não comprova liberação aérea.";
function solicitarDocumento(tipo,id,aceitarTerrestre=false){
  const qs=new URLSearchParams({action:"documentos-correios",modo:tipo,idPrePostagem:id});
  if(tipo==="rotulo"||tipo==="rotulo-l42"){qs.set("tipoRotulo","P");qs.set("conferirPdf","1");}
  if(aceitarTerrestre)qs.set("aceitarRestricaoTerrestre","1");
  const chave=typeof chaveIntegracoesCotacao==="function"?chaveIntegracoesCotacao():"";
  return fetch("/api/integracoes?"+qs.toString(),{credentials:"same-origin",cache:"no-store",headers:chave?{"x-integrations-admin-key":chave}:{}});
}
function precisaConferencia(resp){return resp.headers.get("X-Correios-Aereo-Status")==="SEM_095_INFORMADO";}
const avisoTerrestreV584="Os Correios registraram o adicional 095, embora você tenha declarado ausência de risco. O rótulo oficial conserva a restrição aérea. Utilize somente nas condições de transporte terrestre aceitas pelos Correios; não envie artigos proibidos. Se houver dúvida sobre a admissibilidade ou a rota, consulte os Correios antes de postar.";
async function abrirTerrestreV584(id,j){
  if(j?.codigo!=="CORREIOS_AEREO_V577"||j.terrestreDisponivelV584!==true)return false;
  if(!confirm(avisoTerrestreV584+"\n\nConfirma que vai respeitar a restrição oficial e deseja abrir o PDF original?")){if(typeof statusCorreiosOficial==="function")statusCorreiosOficial("Abertura cancelada.",false);return true;}
  const r=await solicitarDocumento("rotulo-l42",id,true);
  if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(err.erro||"Rótulo indisponível (HTTP "+r.status+").");}
  if(r.headers.get("X-Correios-Aereo-Status")!=="RESTRICAO_TERRESTRE_OFICIAL")throw Error("O registro oficial mudou. Confira novamente a pré-postagem.");
  const bytes=await r.arrayBuffer();
  if(!new TextDecoder().decode(bytes.slice(0,4)).startsWith("%PDF"))throw Error("PDF oficial inválido.");
  if(r.headers.get("X-Correios-Formato")!=="100x150")throw Error("O servidor não confirmou o formato térmico 100×150.");
  preview(new Blob([bytes],{type:"application/pdf"}),"Rotulo-Correios-restricao-terrestre-100x150.pdf",{rotulo:true,id,terrestreV584:true});
  if(typeof statusCorreiosOficial==="function")statusCorreiosOficial("PDF oficial aberto com restrição terrestre preservada.",true);
  return true;
}
window.abrirRotuloTerrestreV584=abrirTerrestreV584;
async function abrirDiagnosticoV581(id,j){
  if(j?.codigo!=="CORREIOS_AEREO_V577"||j.diagnosticoDisponivel!==true)return false;
  const msg="Os Correios registraram uma divergência na classificação aérea (095). A etiqueta para postagem continua bloqueada. Abrir somente uma cópia de diagnóstico, marcada NÃO POSTAR, para conferir o documento?";
  if(!confirm(msg)){statusCorreiosOficial("Divergência aérea — impressão bloqueada.",false);return true;}
  const r=await solicitarDocumento("rotulo-diagnostico",id);
  if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(err.erro||"Diagnóstico indisponível (HTTP "+r.status+").");}
  if(r.headers.get("X-Correios-Aereo-Status")!=="DIVERGENTE_DIAGNOSTICO")throw Error("Resposta inesperada: diagnóstico não confirmado.");
  const bytes=await r.arrayBuffer();
  if(!new TextDecoder().decode(bytes.slice(0,4)).startsWith("%PDF"))throw Error("Cópia de diagnóstico inválida.");
  preview(new Blob([bytes],{type:"application/pdf"}),"DIAGNÓSTICO — NÃO POSTAR",{diagnostico:true});
  statusCorreiosOficial("Divergência aérea — cópia de diagnóstico aberta. Impressão da etiqueta bloqueada.",false);
  return true;
}
function preview(blob,name,opcoes={}){
  if(active)active.close();
  const url=URL.createObjectURL(blob),modal=document.createElement("div");
  const urlsExtras=[];
  modal.style.cssText="position:fixed;inset:0;z-index:2147483000;background:#161126bb;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box";
  const panel=document.createElement("section");
  panel.style.cssText="width:min(1120px,100%);height:94vh;background:white;border-radius:14px;overflow:hidden;display:flex;flex-direction:column";
  const bar=document.createElement("header");
  bar.style.cssText="padding:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font:600 14px Arial";
  const title=document.createElement("span");title.textContent=name;title.style.flex="1";
  const frame=document.createElement("iframe");frame.title="Prévia de impressão Correios";frame.style.cssText="flex:1;width:100%;border:0;background:#eee";
  frame.src=opcoes.diagnostico?url+"#toolbar=0&navpanes=0":url;
  const btn=(t,fn)=>{const b=document.createElement("button");b.type="button";b.textContent=t;b.style.cssText="background:#6446a5;color:white;border:0;border-radius:8px;padding:10px 14px;cursor:pointer";b.onclick=fn;return b;};
  let closed=false;
  const close=()=>{if(closed)return;closed=true;modal.remove();document.removeEventListener("keydown",esc);setTimeout(()=>{URL.revokeObjectURL(url);urlsExtras.forEach(u=>URL.revokeObjectURL(u));},3000);if(active?.modal===modal)active=null;};
  const esc=e=>{if(e.key==="Escape")close();};
  document.addEventListener("keydown",esc);
  const print=btn("Imprimir",()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(e){console.warn(e);}});
  const download=btn("Baixar arquivo",()=>{const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();});
  // PDF original preservado: não converter em imagem, JPEG ou canvas,
  // pois isso suaviza os códigos de barras e as letras pequenas.
  if(opcoes.terrestreV584){
    const alta=btn("Imprimir 100×150 (nítido)",()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(e){alert("Use o botão Imprimir do visualizador.");}});
    alta.style.background="#17653c";bar.append(alta);
    const dica=document.createElement("small");
    dica.textContent="PDF 100×150 mm. Selecione papel 100×150 mm na impressora térmica e escala 100% (tamanho real).";
    dica.style.cssText="display:block;width:100%;font:12px Arial;color:#444";bar.append(dica);
    const originalBtn=btn("PDF oficial original",async()=>{
      try{
        originalBtn.disabled=true;
        const r=await solicitarDocumento("rotulo",opcoes.id,true);
        if(!r.ok||r.headers.get("X-Correios-Aereo-Status")!=="RESTRICAO_TERRESTRE_OFICIAL")throw Error("Confira novamente o registro oficial.");
        const bytes=await r.arrayBuffer();
        if(!new TextDecoder().decode(bytes.slice(0,4)).startsWith("%PDF"))throw Error("PDF inválido.");
        const u=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));urlsExtras.push(u);
        const a=document.createElement("a");a.href=u;a.download="Rotulo-oficial-Correios-original.pdf";document.body.appendChild(a);a.click();a.remove();
      }catch(e){alert(e.message)}finally{originalBtn.disabled=false}
    });bar.append(originalBtn);
  }
  if(opcoes.rotulo&&!opcoes.terrestreV584){
    const alta=btn("Imprimir 100×150 (nítido)",async()=>{
      try{
        alta.disabled=true;alta.textContent="Preparando PDF...";
        const resp=await solicitarDocumento("rotulo-l42",opcoes.id);
        if(!resp.ok){
          const j=await resp.json().catch(()=>({}));
          if(resp.status===409&&j.codigo==="CORREIOS_AEREO_V577"){
            close();
            if(await abrirTerrestreV584(opcoes.id,j))return;
            if(await abrirDiagnosticoV581(opcoes.id,j))return;
          }
          throw Error(j.erro||"Erro HTTP "+resp.status);
        }
        if(precisaConferencia(resp)&&!opcoes.revisaoAerea){
          if(!confirm(avisoAereo+"\n\nAbrir PDF oficial para conferência?"))return;
          opcoes.revisaoAerea=true;aviso.hidden=false;
        }
        const arquivo=await resp.blob();
        if(!arquivo.type.includes("pdf"))throw Error("Resposta não é PDF.");
        const u=URL.createObjectURL(arquivo);
        urlsExtras.push(u);
        // Exibe o PDF vetorial de 100x150 no próprio visualizador Sofisticatto.
        // Nenhuma nova guia, extensão Adobe ou conversão para imagem.
        frame.onload=()=>{alta.disabled=false;alta.textContent="Imprimir 100×150 (nítido)";};
        frame.src=u;
        title.textContent="Rótulo oficial Correios — 100×150 mm (alta definição)";
        alta.textContent="Imprimir 100×150 (nítido)";
        print.textContent="Imprimir PDF 100×150";
        print.onclick=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(e){alert("Use o ícone Imprimir no visualizador da etiqueta.");}};
        download.onclick=()=>{const a=document.createElement("a");a.href=u;a.download="Rotulo-Correios-100x150.pdf";document.body.appendChild(a);a.click();a.remove();};
      }catch(e){alert("Não foi possível preparar o PDF 100×150: "+e.message)}
      finally{alta.disabled=false;alta.textContent="Imprimir 100×150 (nítido)"}
    });
    alta.style.background="#17653c";
    bar.append(alta);
    const dica=document.createElement("small");
    dica.textContent="Na impressão: tamanho real (100%), papel 100×150 mm e modo alta qualidade; desative economia de toner.";
    dica.style.cssText="display:block;width:100%;font:12px Arial;color:#444";
    bar.append(dica);
  }
  const aviso=document.createElement("small");
  aviso.style.cssText="width:100%;font:13px Arial;color:#795500;background:#fff3cd;padding:8px;border-radius:6px;box-sizing:border-box";
  aviso.textContent=avisoAereo;
  aviso.hidden=!opcoes.revisaoAerea;
  if(opcoes.terrestreV584){
    aviso.hidden=false;aviso.textContent="RESTRIÇÃO AÉREA OFICIAL (095) — respeite o transporte terrestre. Formato térmico 100×150; conteúdo e sinalização oficial preservados. "+avisoTerrestreV584;
  }
  if(opcoes.rotulo)bar.append(aviso);
  if(opcoes.id&&typeof window.cancelarPrepostagemCorreiosV593==="function"){
    const cancelar=btn("Cancelar pré-postagem",()=>window.cancelarPrepostagemCorreiosV593({idPrePostagem:opcoes.id,aoCancelar:close}));cancelar.style.background="#b91c1c";bar.append(cancelar);
    bar.append(btn("Cancelar e refazer",()=>window.cancelarPrepostagemCorreiosV593({idPrePostagem:opcoes.id,refazer:true,aoCancelar:close})));
  }
  if(opcoes.diagnostico){
    aviso.hidden=false;aviso.style.background="#fce8e6";aviso.style.color="#a31515";
    aviso.textContent="DIVERGÊNCIA AÉREA (095) — SOMENTE CONFERÊNCIA. NÃO POSTAR. Confira os produtos e regularize a classificação com os Correios. Esta cópia não é uma etiqueta de transporte.";
    bar.append(aviso,title,btn("Fechar",close));
  }else bar.append(title,print,download,btn("Fechar",close));
  panel.append(bar,frame);modal.appendChild(panel);document.body.appendChild(modal);
  active={modal,close};
}
window.abrirDocumentoCorreiosOficial=async function(tipo){
  if(busy)return;
  busy=true;
  try{
    if(typeof confirmarColetaAntesDocumentoCorreios==="function"&&!(await confirmarColetaAntesDocumentoCorreios()))return;
    const p=parametrosCorreiosOficiais();
    // O retorno do POST oficial ja fornece o ID. Nao bloquear a emissao
    // por uma busca de listagem que pode retornar 404/405 indevidamente.
    // O endpoint de emissao dos Correios valida o status real do ID.
    const idSalvo=String(valorCampoCorreios("corIdPrePostagem")||"").trim();
    let id=idSalvo;
    if(!id){
      const pre=await localizarPrePostagemCorreiosOficial(true);
      id=String(pre?.idPrePostagem||pre?.id||"").trim();
    }
    if(!id)throw Error("Informe ou localize primeiro o ID da pré-postagem.");
    if(!/^PR[A-Za-z0-9]{10,40}$/.test(id))throw Error("ID de pré-postagem inválido. Confira o vínculo da coleta.");
    statusCorreiosOficial("Consultando o documento oficial pelo ID da pré-postagem...",true);
    const rotulo=tipo==="rotulo"||tipo==="rotulo-l42";
    const dace=tipo==="dace";
    statusCorreiosOficial("Gerando documento oficial dos Correios...",true);
    const resp=await solicitarDocumento(tipo,id);
    if(!resp.ok){
      const ct=resp.headers.get("content-type")||"";
      let detalhe="";
      if(ct.includes("json")){
        const j=await resp.json().catch(()=>({}));
        if(rotulo&&resp.status===409&&j.codigo==="CORREIOS_AEREO_V577"){
          if(active)active.close();
          if(await abrirTerrestreV584(id,j))return;
          if(await abrirDiagnosticoV581(id,j))return;
        }
        detalhe=j.erro||j.message||j.mensagem||JSON.stringify(j);
      }
      else detalhe=await resp.text().catch(()=>"");
      throw Error(detalhe||"Correios HTTP "+resp.status);
    }
    const revisaoAerea=rotulo&&precisaConferencia(resp);
    if(revisaoAerea&&!confirm(avisoAereo+"\n\nAbrir PDF oficial para conferência?")){
      statusCorreiosOficial("Abertura do PDF cancelada.",false);return;
    }
    const bytes=await resp.arrayBuffer();
    if(!bytes.byteLength)throw Error("Os Correios retornaram um documento vazio.");
    const ct=(resp.headers.get("content-type")||"").toLowerCase();
    if(ct.includes("json")){
      const texto=new TextDecoder("utf-8").decode(bytes);
      let j={};try{j=JSON.parse(texto);}catch(e){}
      const detalhe=j?.resposta?.resposta?.mensagem||j?.resposta?.mensagem||j?.erro||j?.message||texto.slice(0,500);
      if(/PPN-288|status igual a Cancelado/i.test(detalhe)){
        throw Error("Esta pré-postagem está CANCELADA nos Correios. Não é permitido emitir o rótulo oficial. Localize ou crie uma pré-postagem válida e tente novamente. Detalhe: "+detalhe);
      }
      throw Error(detalhe||"A API retornou JSON em vez do documento.");
    }
    const header=new TextDecoder().decode(bytes.slice(0,20)).trimStart();
    const pdf=header.startsWith("%PDF");
    const html=ct.includes("html")||/^<!doctype html|^<html/i.test(header);
    if(!pdf&&!html)throw Error("Os Correios retornaram um formato inesperado ("+(ct||"sem tipo")+").");
    const blob=new Blob([bytes],{type:pdf?"application/pdf":"text/html;charset=utf-8"});
    const nome=rotulo?"Rotulo-oficial-Correios-100x150.pdf":dace?"DACE-Correios.pdf":pdf?"Declaracao-Correios.pdf":"Declaracao-Correios.html";
    preview(blob,nome,{rotulo,id,revisaoAerea});
    statusCorreiosOficial(revisaoAerea?"PDF oficial aberto para conferência. Classificação aérea não informada pela API.":"✅ Documento oficial aberto para impressão dentro do sistema.",true);
  }catch(e){
    console.error("Correios documento oficial:",e);
    statusCorreiosOficial("⚠️ "+(e.message||e),false);
    alert("Não foi possível abrir o documento oficial dos Correios.\n\n"+(e.message||e));
  }finally{busy=false;}
};
})();