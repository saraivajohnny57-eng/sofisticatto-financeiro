const { gerarToken, listarPrepostagens, listaPrepostResposta, valorProfundo } = require('./_correios');
const portal=require('../portal/secure');
const aereoV577=require('./correios-aereo-v577');
const diagnosticoV581=require('./correios-diagnostico-v581');
const termicaV585=require('./correios-termica-v585');

function txt(v){ return String(v??'').trim(); }
function dig(v){ return txt(v).replace(/\D/g,''); }
function norm(v){ return txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim(); }
function idPre(item){
  return txt(valorProfundo(item,['id','idPrePostagem','idPrepostagem','codigoPrePostagem','prePostagemId','prepostagemId']));
}
function codigoObj(item){
  return txt(valorProfundo(item,['codigoObjeto','codObjeto','codigoRastreio','eticket'])).toUpperCase();
}
function nfItem(item){ return dig(valorProfundo(item,['numeroNotaFiscal','numeroNFe','numeroNfe','notaFiscal','nf'])); }
function cepItem(item){ return dig(valorProfundo(item,['cep','cepDestino','cepDestinatario'])); }
function nomeItem(item){ return norm(valorProfundo(item,['nomeDestinatario','nome','razaoSocial','destinatario'])); }

async function todosPrepost(ativosV584=null){
  const todos=[];
  for(const status of ['PREPOSTADO','PREATENDIDO','POSTADO']){
    for(let page=0;page<5;page++){
      try{
        const d=await listarPrepostagens({status,tipoObjeto:'REGISTRADO',page,size:100});
        const itens=listaPrepostResposta(d);
        todos.push(...itens);
        if(ativosV584&&['PREPOSTADO','PREATENDIDO'].includes(status))for(const item of itens)ativosV584.add(item);
        const next=Boolean(d?.hasNext ?? d?.temProximaPagina ?? (d?.page?.number < ((d?.page?.totalPages||1)-1)));
        if(itens.length<100 && !next) break;
      }catch(e){ break; }
    }
  }
  return todos;
}

// Consulta a declaração gravada no portal por ID exato, nunca por nome/NF.
async function declaracoesPortalV577(ids){
 const encontrados=new Map();
 for(const id of ids){
  const q=new URLSearchParams({select:'dados',or:'(dados->prepostagem_correios->>idPrePostagem.eq.'+id+',dados->prepostagem_correios->prepostagens.cs.'+JSON.stringify([{idPrePostagem:id}])+')',limit:'20'});
  const r=await portal.db('/rest/v1/coleta_agendamentos?'+q.toString());
  const rows=await r.json();
  if(!Array.isArray(rows)||rows.length>=20)throw Error('Não foi possível confirmar a declaração local da pré-postagem.');
  const matches=rows.map(row=>{
   const pre=row.dados?.prepostagem_correios;
   const info=aereoV577.expectativa(pre,id);
   // Uma importação não contém declaração local. Nunca inferir risco ou substituir um diagnóstico existente.
   if(pre?.origem==='correios_externa'&&info?.esperado===null&&!info.incompleto&&!info.divergenciaAnterior)return null;
   return info;
  }).filter(Boolean);
  if(matches.length){
   const first=matches[0];
   encontrados.set(id,{...first,inconsistente:matches.some(m=>m.inconsistente||m.esperado!==first.esperado||(m.codigoObjeto&&first.codigoObjeto&&m.codigoObjeto!==first.codigoObjeto)),incompleto:matches.some(m=>m.incompleto),divergenciaAnterior:matches.some(m=>m.divergenciaAnterior)});
  }
 }
 return encontrados;
}
async function conferirAereoV577(ids){
 if(!ids.length||ids.length>30||ids.some(id=>!/^[A-Za-z0-9_-]{1,100}$/.test(id)))throw Object.assign(Error('Informe até 30 IDs válidos de pré-postagem.'),{httpStatus:400});
 let esperados;
 try{esperados=await declaracoesPortalV577(ids)}catch(e){throw Object.assign(Error('Não foi possível conferir a declaração no banco do portal. Nenhum rótulo foi solicitado; tente a conferência novamente.'),{httpStatus:503})}
 // Um único conjunto de consultas oficiais para todos os volumes conhecidos.
 const ativosV584=new Set();
 const oficiais=esperados.size?await todosPrepost(ativosV584):[];
 return ids.map(id=>{
  const local=esperados.get(id);
  if(!local)return {id,estado:'EXTERNA',mensagem:'Sem declaração vinculada no portal. Rótulo oficial preservado; confirme a classificação diretamente nos Correios.'};
  if(local.incompleto)return {id,estado:'PARCIAL',mensagem:'Remessa com volumes pendentes. Confira as pré-postagens existentes antes de continuar.'};
  if(local.inconsistente)return {id,estado:'PENDENTE',mensagem:'Declarações locais inconsistentes. Confira o conteúdo e os registros antes de imprimir.'};
  const registro=oficiais.find(x=>aereoV577.registroExato(x,id,local.codigoObjeto));
  const avaliacao=aereoV577.decidirRotulo(local.esperado,registro,local.divergenciaAnterior);
  const mensagem=avaliacao.estado==='DIVERGENTE'?(avaliacao.codigo095Gravado!==null&&avaliacao.codigo095Gravado!==local.esperado?'Divergência aérea: o adicional 095 gravado pelos Correios não corresponde à declaração enviada. Não imprima; confirme o conteúdo e solicite a regularização oficial.':'Há divergência aérea registrada anteriormente. A consulta atual não confirma uma divergência nova; mantenha a etiqueta bloqueada até a regularização oficial.'):avaliacao.estado==='SEM_095_INFORMADO'?'Registro oficial localizado; a API não informou a lista de adicionais. PDF oficial disponível para conferência. Isso não comprova liberação aérea: confira o conteúdo, a classificação dos produtos e a etiqueta sem alterar suas marcas.':avaliacao.estado==='PENDENTE'?'Classificação aérea não confirmada no registro oficial. Confira novamente sem criar outra pré-postagem.':'Classificação 095 conferida e coerente com a declaração; o rótulo oficial será preservado.';
  return {id,...avaliacao,registroLocalizado:!!registro,registroAtivoV584:!!registro&&ativosV584.has(registro),identidadeDuplaV584:!!registro&&!!local.codigoObjeto&&aereoV577.registroExato(registro,id,local.codigoObjeto),divergenciaAnterior:local.divergenciaAnterior===true,codigo095Enviado:local.esperado,codigoObjeto:registro?codigoObj(registro):null,mensagem};
 });
}
async function localizar({id,codigoObjeto,nf,nome,cep}={}){
  const idAlvo=txt(id), cod=txt(codigoObjeto).toUpperCase(), nfAlvo=dig(nf), nomeAlvo=norm(nome), cepAlvo=dig(cep);
  const itens=await todosPrepost();
  const candidatos=itens.map(item=>{
    const iid=idPre(item), icod=codigoObj(item), inf=nfItem(item), inome=nomeItem(item), icep=cepItem(item);
    let score=0;
    if(idAlvo && iid===idAlvo) score+=1000;
    if(cod && icod===cod) score+=900;
    if(nfAlvo && inf===nfAlvo) score+=300;
    if(cepAlvo && icep===cepAlvo) score+=80;
    if(nomeAlvo && inome && (inome.includes(nomeAlvo)||nomeAlvo.includes(inome))) score+=60;
    return {score,id:iid,codigoObjeto:icod,nf:inf,nome:inome,cep:icep,item};
  }).filter(x=>x.id && x.score>0).sort((a,b)=>b.score-a.score);
  if(!candidatos.length) return {ok:false,erro:'Nenhuma pré-postagem dos Correios corresponde aos dados informados.'};
  if(candidatos[1] && candidatos[1].score===candidatos[0].score && candidatos[0].score<900){
    return {ok:false,erro:'Mais de uma pré-postagem corresponde ao pedido. Informe o código de rastreio ou o ID da pré-postagem.',candidatos:candidatos.slice(0,5).map(x=>({id:x.id,codigoObjeto:x.codigoObjeto,nf:x.nf,nome:x.nome,score:x.score}))};
  }
  return {ok:true,...candidatos[0]};
}

async function correiosRaw(url,opts={}){
  const t=await gerarToken('cartao');
  return fetch(url,{...opts,headers:{Authorization:`Bearer ${t}`,Accept:'*/*','Accept-Language':'pt-BR',...(opts.headers||{})}});
}
function documentoResposta(buf,ct,dados={}){
  const tipo=String(ct||'').toLowerCase();
  if(buf.slice(0,4).toString()==='%PDF' || /application\/pdf|octet-stream/.test(tipo)){
    return {buffer:buf,contentType:'application/pdf'};
  }
  const texto=buf.toString('utf8');
  let j=dados;
  if(!j || !Object.keys(j).length){
    try{j=JSON.parse(texto)}catch{j={}}
  }
  const candidatos=[
    j?.dados,j?.pdf,j?.pdfBase64,j?.base64,j?.arquivo,j?.arquivoBase64,
    j?.conteudo,j?.conteudoBase64,j?.data?.dados,j?.data?.pdfBase64,
    j?.resultado?.dados,j?.resultado?.pdfBase64
  ];
  for(const valor of candidatos){
    if(typeof valor==='string' && valor.length>300){
      const limpo=valor.replace(/^data:application\/pdf;base64,/,'').replace(/\s+/g,'');
      try{
        const b=Buffer.from(limpo,'base64');
        if(b.length>100 && b.slice(0,4).toString()==='%PDF') return {buffer:b,contentType:'application/pdf'};
      }catch{}
    }
  }
  if(/text\/html/i.test(tipo) || /^\s*<!doctype html|^\s*<html/i.test(texto)){
    return {buffer:buf,contentType:'text/html; charset=utf-8'};
  }
  return null;
}

async function emitirDaceOficial(ids){
  const lista=(Array.isArray(ids)?ids:String(ids||'').split(',')).map(x=>String(x).trim()).filter(Boolean);
  const url='https://api.correios.com.br/prepostagem/v1/prepostagens/dce/dace/impressao';
  const corpo={idsPrePostagens:lista,tipoDace:'C'};

  const r=await correiosRaw(url,{
    method:'POST',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify(corpo)
  });

  const buf=Buffer.from(await r.arrayBuffer());
  const texto=buf.toString('utf8');
  let d={};
  try{d=JSON.parse(texto)}catch{d={texto}}

  if(!r.ok){
    const mensagens=Array.isArray(d?.msgs)?d.msgs.join(' | '):'';
    throw Object.assign(
      new Error(mensagens||d.mensagem||d.message||d.erro||texto||`Correios HTTP ${r.status}`),
      {httpStatus:r.status,resposta:d}
    );
  }

  const b64=String(d?.dados||'').replace(/^data:application\/pdf;base64,/i,'').replace(/\s+/g,'');
  if(!b64){
    throw Object.assign(
      new Error('Os Correios responderam à solicitação da DACE, mas não retornaram os dados do PDF. Verifique se esta pré-postagem possui DC-e emitida.'),
      {httpStatus:422,resposta:d}
    );
  }

  const pdf=Buffer.from(b64,'base64');
  if(pdf.length<100 || pdf.slice(0,4).toString()!=='%PDF'){
    throw Object.assign(
      new Error('Os Correios retornaram dados para a DACE, porém o conteúdo não é um PDF válido.'),
      {httpStatus:502,resposta:{objetos:d?.objetos||[],tamanho:pdf.length}}
    );
  }

  return {buffer:pdf,contentType:'application/pdf',objetos:d?.objetos||[]};
}

async function emitirDeclaracao(id){
  const r=await correiosRaw(`https://api.correios.com.br/prepostagem/v1/prepostagens/declaracaoconteudo/${encodeURIComponent(id)}`);
  const buf=Buffer.from(await r.arrayBuffer());
  if(!r.ok){
    const s=buf.toString('utf8'); let d={}; try{d=JSON.parse(s)}catch{}
    throw Object.assign(new Error(d.mensagem||d.message||d.erro||s||`Correios HTTP ${r.status}`),{httpStatus:r.status});
  }
  return {buffer:buf,contentType:r.headers.get('content-type')||'text/html; charset=utf-8'};
}

async function emitirRotulo(ids,tipoRotulo='P'){
  const lista=(Array.isArray(ids)?ids:String(ids||'').split(',')).map(x=>String(x).trim()).filter(Boolean);
  const tipo=String(tipoRotulo||'P').toUpperCase()==='R'?'R':'P';

  // A API oficial dos Correios gera o rótulo em duas etapas:
  // 1) POST /rotulo/assincrono/pdf -> devolve idRecibo
  // 2) GET  /rotulo/download/assincrono/{idRecibo} -> devolve o PDF/base64
  const body=JSON.stringify({
    idsPrePostagem:lista,
    tipoRotulo:tipo,
    formatoRotulo:'ET',
    imprimeRemetente:'S',
    layoutImpressao:'PADRAO'
  });

  const solicitar=await correiosRaw(
    'https://api.correios.com.br/prepostagem/v1/prepostagens/rotulo/assincrono/pdf',
    {method:'POST',headers:{'Content-Type':'application/json'},body}
  );
  const sbuf=Buffer.from(await solicitar.arrayBuffer());
  const stext=sbuf.toString('utf8');
  let recibo={}; try{recibo=JSON.parse(stext)}catch{recibo={texto:stext}}

  if(!solicitar.ok){
    throw Object.assign(
      new Error(recibo.mensagem||recibo.message||recibo.erro||recibo.msgs?.[0]||stext||`Correios HTTP ${solicitar.status}`),
      {httpStatus:solicitar.status,resposta:recibo}
    );
  }

  // Em algumas respostas o PDF pode vir direto.
  const sct=solicitar.headers.get('content-type')||'';
  if(/pdf|octet-stream/i.test(sct) || sbuf.slice(0,4).toString()==='%PDF'){
    return {buffer:sbuf,contentType:sct||'application/pdf'};
  }

  const idRecibo=txt(
    recibo.idRecibo||
    recibo.recibo||
    recibo.id||
    recibo?.dados?.idRecibo||
    recibo?.data?.idRecibo
  );
  const b64direto=recibo.pdfBase64||recibo.base64||recibo.arquivoBase64||recibo.conteudoBase64||recibo.dados;
  if(!idRecibo && typeof b64direto==='string' && b64direto.length>500){
    return {buffer:Buffer.from(b64direto.replace(/^data:application\/pdf;base64,/,''),'base64'),contentType:'application/pdf'};
  }
  if(!idRecibo){
    throw Object.assign(new Error('Os Correios aceitaram a solicitação, mas não retornaram o ID do recibo do rótulo.'),{httpStatus:502,resposta:recibo});
  }

  let ultimo=null;
  // O processamento é assíncrono. Faz pequenas tentativas antes de devolver erro.
  for(let tentativa=0;tentativa<7;tentativa++){
    if(tentativa) await new Promise(r=>setTimeout(r,650));
    const baixar=await correiosRaw(
      `https://api.correios.com.br/prepostagem/v1/prepostagens/rotulo/download/assincrono/${encodeURIComponent(idRecibo)}`,
      {method:'GET'}
    );
    const buf=Buffer.from(await baixar.arrayBuffer());
    const ct=baixar.headers.get('content-type')||'';

    if(baixar.ok){
      if(/pdf|octet-stream/i.test(ct) || buf.slice(0,4).toString()==='%PDF'){
        return {buffer:buf,contentType:'application/pdf'};
      }
      const texto=buf.toString('utf8');
      let d={}; try{d=JSON.parse(texto)}catch{d={texto}}
      const b64=d.dados||d.pdfBase64||d.base64||d.arquivoBase64||d.conteudoBase64||d?.data?.dados;
      if(typeof b64==='string' && b64.length>100){
        const limpo=b64.replace(/^data:application\/pdf;base64,/,'');
        return {buffer:Buffer.from(limpo,'base64'),contentType:'application/pdf'};
      }
      ultimo={status:baixar.status,resposta:d};
      continue;
    }

    const texto=buf.toString('utf8');
    let d={}; try{d=JSON.parse(texto)}catch{d={texto}}
    ultimo={status:baixar.status,resposta:d};
    // 404/202 logo após criar o recibo normalmente significa que o arquivo ainda está sendo processado.
    if([202,404,409,425].includes(baixar.status)) continue;
    throw Object.assign(new Error(d.mensagem||d.message||d.erro||d.msgs?.[0]||texto||`Correios HTTP ${baixar.status}`),{httpStatus:baixar.status,resposta:d});
  }

  throw Object.assign(
    new Error('O rótulo foi solicitado aos Correios, mas o PDF ainda está sendo processado. Clique novamente em Rótulo oficial em alguns segundos.'),
    {httpStatus:202,resposta:{idRecibo,...(ultimo||{})}}
  );
}
async function converterRotuloL42(buffer){
  const { PDFDocument } = require('pdf-lib');
  const origem=await PDFDocument.load(buffer);
  const destino=await PDFDocument.create();
  const paginas=origem.getPages();
  if(!paginas.length) throw new Error('O PDF do rótulo oficial veio sem páginas.');

  const mm=72/25.4;
  const alvoW=100*mm, alvoH=150*mm;

  // V79: captura uma área um pouco maior que 100 mm do PDF oficial.
  // O rótulo dos Correios pode ultrapassar ligeiramente os 100 mm na página original
  // (principalmente a borda/logomarca do lado direito). Em vez de cortar, reduzimos
  // proporcionalmente todo o conteúdo para dentro de 100x150 mm.
  const capturaW=110*mm;
  const capturaH=160*mm;
  // Aproveita mais a largura da etiqueta sem rasterizar o PDF oficial.
  // A margem anterior de 2 mm em cada lado reduzia ainda mais textos finos.
  // Não alteramos as fontes/códigos do documento emitido pelos Correios.
  const margem=0.5*mm;
  const areaW=alvoW-(margem*2);
  const areaH=alvoH-(margem*2);

  for(const pg of paginas){
    const {width,height}=pg.getSize();
    const cropW=Math.min(width,capturaW);
    const cropH=Math.min(height,capturaH);
    const yBottom=Math.max(0,height-cropH);

    const emb=await destino.embedPage(pg,{
      left:0,
      bottom:yBottom,
      right:cropW,
      top:height
    });

    const out=destino.addPage([alvoW,alvoH]);
    const escala=Math.min(areaW/cropW,areaH/cropH);
    const w=cropW*escala;
    const h=cropH*escala;

    out.drawPage(emb,{
      x:(alvoW-w)/2,
      y:alvoH-margem-h,
      width:w,
      height:h
    });
  }
  return Buffer.from(await destino.save());
}


module.exports=async function handler(req,res){
  try{
    const acao=txt(req.query?.modo||req.body?.modo||'localizar');
    const p={...req.query,...req.body};
    if(acao==='coleta-v617')return require('./correios-vinculo-v617').handler(req,res);
    if(acao==='localizar'){
      const r=await localizar(p);
      return res.status(r.ok?200:404).json(r);
    }
    let id=txt(p.idPrePostagem||p.id);
    let loc=null;
    if(!id){ loc=await localizar(p); if(!loc.ok) return res.status(404).json(loc); id=loc.id; }
    const ids=id.split(',').map(x=>x.trim()).filter(Boolean);
    const primeiroId=ids[0]||id;
    if(acao==='declaracao'){
      const d=await emitirDeclaracao(primeiroId);
      res.setHeader('Content-Type',d.contentType);
      res.setHeader('Content-Disposition',`inline; filename="declaracao-correios-${id}.html"`);
      return res.status(200).send(d.buffer);
    }
    if(acao==='dace'){
      const d=await emitirDaceOficial(ids);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',`inline; filename="DACE-Completa-Correios-${primeiroId}${ids.length>1?'-multivolume':''}.pdf"`);
      return res.status(200).send(d.buffer);
    }
    if(acao==='conferir-aereo'||acao==='rotulo'||acao==='rotulo-l42'||acao==='rotulo-diagnostico'){
      if(!portal.session(req))return res.status(403).json({ok:false,erro:'Entre no Portal Sofisticatto para conferir ou imprimir o rótulo.'});
      const conferencias=await conferirAereoV577(ids);
      const impedimentos=conferencias.filter(x=>!['CONFIRMADA','EXTERNA','SEM_095_INFORMADO'].includes(x.estado));
      const revisao=conferencias.some(x=>x.estado==='SEM_095_INFORMADO');
      const diagnosticoDisponivel=diagnosticoV581.podeDiagnosticar(conferencias);
      const terrestreDisponivelV584=aereoV577.podeRotuloTerrestreV584(conferencias);
      if(acao==='conferir-aereo')return res.status(200).json({ok:true,liberado:!impedimentos.length&&!revisao,disponivelParaConferencia:!impedimentos.length,terrestreDisponivelV584,diagnosticoDisponivel,conferencias});
      if(acao==='rotulo-diagnostico'){
        if(!diagnosticoDisponivel)return res.status(409).json({ok:false,erro:'Diagnóstico disponível somente para um objeto ativo localizado com divergência aérea. A impressão permanece sujeita à conferência oficial.'});
        const original=await emitirRotulo(ids,'P');
        const copia=await diagnosticoV581.copiaDiagnostico(original.buffer);
        res.setHeader('Content-Type','application/pdf');
        res.setHeader('Content-Disposition','inline; filename="DIAGNOSTICO-NAO-POSTAR.pdf"');
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Correios-Aereo-Status','DIVERGENTE_DIAGNOSTICO');
        return res.status(200).send(copia);
      }
      // A confirmação não modifica a pré-postagem, o 095, nem a declaração.
      // O original continua disponível; no modo térmico, ajustar somente margens vazias, preservando todas as marcas.
      if(terrestreDisponivelV584&&p.aceitarRestricaoTerrestre==='1'&&['rotulo','rotulo-l42'].includes(acao)){
        const original=await emitirRotulo(ids,'P');
        if(!Buffer.isBuffer(original.buffer)||original.buffer.slice(0,4).toString()!=='%PDF')throw Object.assign(Error('Os Correios não retornaram um PDF oficial válido.'),{httpStatus:502});
        console.log('[CORREIOS V584 ROTULO COM RESTRICAO TERRESTRE]',{id:ids[0],codigoObjeto:conferencias[0].codigoObjeto,codigo095Enviado:false,codigo095Gravado:true});
        res.setHeader('Content-Type','application/pdf');
        res.setHeader('Content-Disposition','inline; filename="Rotulo-oficial-Correios-restricao-terrestre.pdf"');
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Correios-Aereo-Status','RESTRICAO_TERRESTRE_OFICIAL');
        if(acao==='rotulo-l42'){
          try{
            const termico=await termicaV585.ajustarRotuloTerrestre(original.buffer);
            res.setHeader('Content-Disposition','inline; filename="Rotulo-Correios-restricao-terrestre-100x150.pdf"');
            res.setHeader('X-Correios-Formato','100x150');
            return res.status(200).send(termico);
          }catch(e){
            // Não entregar arquivo recortado ou formato errado como se fosse térmico.
            console.warn('[CORREIOS V585 AJUSTE TERMICO INDISPONIVEL]',String(e?.name||'Error'));
            return res.status(422).json({ok:false,codigo:'CORREIOS_TERMICA_V585',erro:'Não foi possível ajustar o PDF oficial sem comprometer suas marcas. Abra o Rótulo oficial original para conferência.'});
          }
        }
        return res.status(200).send(original.buffer);
      }
      if(impedimentos.length)return res.status(409).json({ok:false,codigo:'CORREIOS_AEREO_V577',erro:impedimentos.map(x=>x.mensagem).join(' | '),terrestreDisponivelV584,diagnosticoDisponivel,conferencias});
      if(revisao&&p.conferirPdf!=='1')return res.status(409).json({ok:false,codigo:'CORREIOS_AEREO_CONFERIR_PDF',erro:'A API não informou os adicionais. Abra o rótulo pelo portal atualizado para conferir o PDF oficial, sem presumir liberação aérea.',conferencias});
      res.setHeader('X-Correios-Aereo-Status',revisao?'SEM_095_INFORMADO':'CONFERIDO');
      res.setHeader('Cache-Control','no-store');
      const d=await emitirRotulo(ids,p.tipoRotulo);
      const buffer=acao==='rotulo-l42' ? await converterRotuloL42(d.buffer) : d.buffer;
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',`inline; filename="${acao==='rotulo-l42'?'rotulo-l42-100x150':'rotulo-correios'}-${id}.pdf"`);
      return res.status(200).send(buffer);
    }
    return res.status(400).json({ok:false,erro:'Modo inválido.'});
  }catch(e){
    return res.status(Number(e.httpStatus)||500).json({ok:false,erro:e.message,resposta:e.resposta||null});
  }
};

module.exports.localizar=localizar;
