const {json,exigirAdmin,supabaseRest}=require('./_utils');
const {obterCredenciaisIntegracao}=require('./carregar-credenciais');
const {validarDocumentoSSW,statusSSW,confirmaColetaSSW,extrairPrevisaoEntregaSSW}=require('./_ssw-validacao');

const CNPJ_PADRAO='05451985000195';
function norm(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function nomeNorm(v){return norm(v).replace(/[^a-z0-9]+/g,' ').trim();}
function statusPorTexto(v){return statusSSW(v)||null;}
function primeiro(obj,chaves){for(const k of chaves){if(obj&&obj[k]!==undefined&&obj[k]!==null&&String(obj[k]).trim()!=='')return obj[k];}return null;}
function objetos(obj,acc=[]){if(!obj||typeof obj!=='object')return acc;if(Array.isArray(obj)){for(const x of obj)objetos(x,acc);return acc;}acc.push(obj);for(const v of Object.values(obj))if(v&&typeof v==='object')objetos(v,acc);return acc;}

function parseDataSSW(v){
  const s=String(v||'').trim();
  if(!s)return 0;
  const iso=Date.parse(s);
  if(Number.isFinite(iso))return iso;
  // Compatibilidade com respostas no padrão brasileiro dd/mm/aaaa hh:mm[:ss].
  const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(!m)return 0;
  let ano=Number(m[3]); if(ano<100)ano+=2000;
  const dt=new Date(ano,Number(m[2])-1,Number(m[1]),Number(m[4]||0),Number(m[5]||0),Number(m[6]||0));
  return Number.isFinite(dt.getTime())?dt.getTime():0;
}
function listasTrackingSSW(d){
  const listas=[];
  if(Array.isArray(d?.tracking))listas.push(d.tracking);
  if(Array.isArray(d?.documento?.tracking))listas.push(d.documento.tracking);
  if(Array.isArray(d?.documentos)){
    for(const doc of d.documentos){
      if(Array.isArray(doc?.tracking))listas.push(doc.tracking);
      if(Array.isArray(doc?.documento?.tracking))listas.push(doc.documento.tracking);
    }
  }
  // Algumas versões/parceiros encapsulam a resposta em outras chaves. Procura
  // recursivamente arrays que realmente tenham campos típicos de ocorrência SSW.
  const vistos=new Set(listas);
  (function visitar(x){
    if(!x||typeof x!=='object')return;
    if(Array.isArray(x)){
      if(x.length&&x.some(o=>o&&typeof o==='object'&&(o.ocorrencia||o.descricao)&&(o.data_hora||o.data_hora_efetiva||o.cidade||o.filial))){
        if(!vistos.has(x)){vistos.add(x);listas.push(x);}
      }
      for(const v of x)visitar(v);
      return;
    }
    for(const v of Object.values(x))visitar(v);
  })(d);
  return listas;
}
function eventosTrackingSSW(d){
  const lista=listasTrackingSSW(d).flat().filter(o=>o&&typeof o==='object');
  return lista.map(o=>{
    const titulo=String(o.ocorrencia||o.status||o.situacao||'Ocorrência SSW').trim();
    const detalhe=String(o.descricao||o.complemento||'').trim();
    const local=[o.cidade,o.filial].filter(Boolean).join(' • ');
    return {titulo,descricao:detalhe||titulo,data:o.data_hora_efetiva||o.data_hora||o.data||o.dhEvento||null,local:local||null,codigo:o.codigo_ocorrencia||o.codigo||null,raw:o};
  }).sort((a,b)=>parseDataSSW(a.data)-parseDataSSW(b.data));
}

function eventoTrackingSSW(d){
  const lista=listasTrackingSSW(d).flat().filter(o=>o&&typeof o==='object');
  if(!lista.length)return null;
  const ordenada=lista.slice().sort((a,b)=>{
    const da=parseDataSSW(a?.data_hora_efetiva||a?.data_hora||a?.data||a?.dhEvento);
    const db=parseDataSSW(b?.data_hora_efetiva||b?.data_hora||b?.data||b?.dhEvento);
    return db-da;
  });
  const o=ordenada[0]||{};
  const titulo=String(o.ocorrencia||o.status||o.situacao||'Ocorrência SSW').trim();
  const detalhe=String(o.descricao||o.complemento||'').trim();
  const local=[o.cidade,o.filial].filter(Boolean).join(' • ');
  const data=o.data_hora_efetiva||o.data_hora||o.data||o.dhEvento||null;
  return {
    desc:[titulo,detalhe].filter(Boolean).join(' — '),
    titulo,
    detalhe,
    data,
    compl:local||null,
    raw:o,
    totalEventos:lista.length
  };
}

function eventoMaisUtil(d){
  const all=objetos(d,[]);
  const candidatos=all.map((o,idx)=>{
    const desc=primeiro(o,['ocorrencia','ocorrência','descricao_ocorrencia','desc_ocorrencia','descricao','descrição','evento','situacao','situação','status','desc']);
    const data=primeiro(o,['data_hora_efetiva','data_hora','dataHora','data_hora_evento','dataOcorrencia','data_ocorrencia','data','dhEvento','timestamp']);
    const compl=primeiro(o,['complemento','observacao','observação','detalhe','cidade','local','filial']);
    const temCaraEvento=Boolean(o&&(o.ocorrencia||o.descricao_ocorrencia||o.data_hora||o.data_hora_efetiva||o.cidade||o.filial));
    return {o,desc,data,compl,idx,temCaraEvento,ts:parseDataSSW(data)};
  }).filter(x=>x.desc);
  if(!candidatos.length)return null;
  candidatos.sort((a,b)=>{
    if(a.temCaraEvento!==b.temCaraEvento)return a.temCaraEvento?-1:1;
    if(a.ts!==b.ts)return b.ts-a.ts;
    return b.idx-a.idx;
  });
  const x=candidatos[0];
  return {desc:String(x.desc),data:x.data||null,compl:x.compl||null,raw:x.o,totalEventos:null};
}


function chaveFiscal(v,nf,emitente){
 const k=String(v||'').replace(/\D/g,'');
 if(!/^\d{44}$/.test(k)||k.slice(20,22)!=='55')return '';
 if(nf&&Number(k.slice(25,34))!==Number(nf))return '';
 if(emitente&&k.slice(6,20)!==emitente)return '';
 let soma=0,peso=2;
 for(let i=42;i>=0;i--){soma+=Number(k[i])*peso;peso=peso===9?2:peso+1;}
 const dv=11-soma%11;
 return Number(k[43])===(dv>=10?0:dv)?k:'';
}
async function recuperarChaveSSW(r,rest=supabaseRest){
 const nf=String(r.numero_nfe||'').trim(),saida=r.sentido==='saida';
 const emitente=saida?CNPJ_PADRAO:'';
 if(chaveFiscal(r.chave_nfe,nf,emitente))return {chave:String(r.chave_nfe).replace(/\D/g,''),fonte:'cadastro'};
 if(!/^\d{1,9}$/.test(nf))return {chave:'',fonte:''};
 const candidatos=new Map();let destinatario='';
 const add=(v,f)=>{const k=chaveFiscal(v,nf,emitente);if(k)candidatos.set(k,f);};
 if(r.coleta_agendamento_id){
  const rows=await rest('coleta_agendamentos',{query:'?select=numero_nf,chave_nfe,dados,transportadora_id&id=eq.'+encodeURIComponent(r.coleta_agendamento_id)+'&limit=1'});
  const a=rows?.[0],d=a?.dados||{};
  if(a&&String(a.transportadora_id||'')===String(r.transportadora_id||'')&&Number(a.numero_nf||d.numero_nf||d.numero_nfe)===Number(nf)){
   add(a.chave_nfe,'coleta vinculada');add(d.chave_nfe,'dados da coleta');add(d.chaveNFe,'dados da coleta');add(d.chaveAcesso,'dados da coleta');
   destinatario=String(d.cnpj_destino||'').replace(/\D/g,'');
  }
 }
 if(saida&&r.cliente_id){
  const rows=await rest('logistica_rastreamentos',{query:'?select=chave_nfe&sentido=eq.saida&numero_nfe=eq.'+encodeURIComponent(nf)+'&cliente_id=eq.'+encodeURIComponent(r.cliente_id)+'&chave_nfe=not.is.null&limit=10'});
  for(const a of rows||[])add(a.chave_nfe,'rastreio do mesmo cliente e NF');
 }
 if(saida&&destinatario.length===14){
  const pad=nf.padStart(9,'0');
  const rows=await rest('sofisticatto_dfe_documentos',{query:'?select=chave_acesso&emitente_cnpj=eq.'+CNPJ_PADRAO+'&destinatario_cnpj=eq.'+destinatario+'&chave_acesso=like.'+encodeURIComponent('******'+CNPJ_PADRAO+'55***'+pad+'**********')+'&limit=20'});
  for(const a of rows||[])add(a.chave_acesso,'documento fiscal do emitente e destinatário');
 }
 return candidatos.size===1?{chave:[...candidatos.keys()][0],fonte:[...candidatos.values()][0]}:{chave:'',fonte:candidatos.size>1?'ambigua':''};
}
function identidadeSemChaveSSW(d,r){
 const docs=[...(d?.documento?[d.documento]:[]),...(Array.isArray(d?.documentos)?d.documentos.map(x=>x?.documento||x):[]),...(d?.header?[d]:[])];
 if(docs.length!==1)return false;
 const h=docs[0]?.header||docs[0];
 const nf=String(h.nro_nf||h.numero_nf||h.numeroNf||h.numeroNFe||h.nNF||'');
 const cliente=nomeNorm(h.destinatario||h.nome_destinatario||h.nomeDestinatario||'');
 const alvo=nomeNorm(r.parceiro_nome);
 if(!/^\d+$/.test(nf)||Number(nf)!==Number(r.numero_nfe)||!cliente||cliente!==alvo)return false;
 const cnpj=String(h.cnpj_remetente||h.cnpjRemetente||'').replace(/\D/g,'');
 return !cnpj||cnpj===CNPJ_PADRAO;
}
function eventosConsolidadosSSW(d,anterior){
 const antigos=Array.isArray(anterior?._portalSSW?.eventos)?anterior._portalSSW.eventos:[];
 const { _portalSSW: ignorar,...raw}=anterior&&typeof anterior==='object'&&!Array.isArray(anterior)?anterior:{};
 const eventos=[...antigos,...eventosTrackingSSW(raw),...eventosTrackingSSW(d)];
 const unicos=new Map();
 for(const e of eventos){
  if(!e.titulo||!e.data)continue;
  const {raw:descartar,...v}=e;
  unicos.set(JSON.stringify([v.titulo,v.descricao,v.data,v.local,v.codigo]),v);
 }
 return [...unicos.values()].sort((a,b)=>parseDataSSW(a.data)-parseDataSSW(b.data)).slice(-200);
}


function nomeCarrier(v){return nomeNorm(v).replace(/\b(?:ltda|eireli|eire|sa|me|epp)\b/g,'').replace(/\s+/g,' ').trim();}
function nomesCarrierSSW(d){
 const campos=['transportadora','nome_transportadora','transportador','razao_social_transportadora','transportadora_nome','nomeTransportadora','transportadoraNome','empresa_transportadora','nomeTransportador','razaoSocialTransportadora'];
 const valores=objetos(d).flatMap(o=>campos.map(k=>typeof o[k]==='string'?o[k].trim():'').filter(Boolean));
 return [...new Map(valores.map(v=>[nomeCarrier(v),v]).filter(([k])=>k)).values()];
}
function respostaUtilSSW(d,r,porNumero){
 if(!d||d.success===false)return false;
 const msg=norm([d.message,d.mensagem,d.erro_msg,d.status,d.texto].filter(v=>typeof v==='string').join(' '));
 if(/nao localiz|senha.*inval|senha.*incorret|acesso.*negad|nao autorizado/.test(msg))return false;
 if(!validarDocumentoSSW(d,r).ok||!eventosTrackingSSW(d).length)return false;
 return !porNumero||identidadeSemChaveSSW(d,r);
}

async function buscarIntegracao(nome){
  const rows=await supabaseRest('transportadora_integracoes',{query:'?select=convite_id,transportadora_nome,integracao_tipo,api_versao,ambiente_atual&limit=500'});
  const alvo=nomeNorm(nome);
  // Nunca associar transportadoras apenas por palavras genéricas como TRANSPORTES.
  // A correspondência parcial exige tokens distintivos e resultado único.
  const genericos=new Set(['transportes','transporte','transportadora','transportadoras','logistica','log','cargas','carga','express','expresso','ltda','sa','me','eireli','grupo','de','da','do','dos','das']);
  const tokens=v=>nomeNorm(v).split(' ').filter(t=>t.length>=3&&!genericos.has(t));
  const exatos=(rows||[]).filter(x=>nomeNorm(x.transportadora_nome)===alvo);
  if(exatos.length===1)return exatos[0];
  if(exatos.length>1)return null;
  const base=tokens(alvo);
  if(!base.length)return null;
  const correspondencias=(rows||[]).filter(x=>{
    const ts=tokens(x.transportadora_nome);
    return ts.length>0&&(ts.every(t=>base.includes(t))||base.every(t=>ts.includes(t)));
  });
  return correspondencias.length===1?correspondencias[0]:null;
}
async function chamar(url,payload){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
  const txt=await r.text();let d;try{d=txt?JSON.parse(txt):{}}catch{d={texto:txt}}
  if(!r.ok)throw Object.assign(new Error(d?.mensagem||d?.message||d?.erro||`SSW HTTP ${r.status}`),{httpStatus:r.status,resposta:d});
  const erro=Number(d?.erro);
  if(Number.isFinite(erro)&&erro<0)throw Object.assign(new Error(d?.mensagem||`SSW retornou erro ${erro}`),{httpStatus:422,resposta:d});
  return d;
}
module.exports=async function(req,res){
  if(req.method!=='GET')return json(res,405,{ok:false,erro:'Método não permitido.'});
  if(!exigirAdmin(req,res))return;
  try{
    const registroId=String(req.query.registro_id||'').trim();
    if(!registroId)return json(res,400,{ok:false,erro:'registro_id é obrigatório.'});
    const rows=await supabaseRest('logistica_rastreamentos',{query:`?select=id,numero_nfe,chave_nfe,parceiro_nome,status,status_api,ultima_ocorrencia,finalizado_em,ultima_ocorrencia_em,previsao_entrega,coleta_agendamento_id,transportadora_id,sentido,cliente_id,consulta_api,metodo_consulta,frete_transportadoras(nome)&id=eq.${encodeURIComponent(registroId)}&limit=1`});
    const rast=rows?.[0];if(!rast)return json(res,404,{ok:false,erro:'Rastreio não encontrado.'});
    const nome=rast.frete_transportadoras?.nome||'';
    if(String(req.query.redespacho||'')==='1'){
      const chave=String(rast.chave_nfe||'').replace(/\D/g,'');
      if(chave.length!==44)return json(res,422,{ok:false,erro:'Chave NF-e obrigatória para consultar o redespacho.'});
      const integ=await buscarIntegracao(nome);
      if(!integ?.convite_id||!(/ssw/i.test(String(integ.api_versao||''))||String(integ.integracao_tipo||'').toLowerCase()==='webservice'))return json(res,422,{ok:false,erro:'Não há integração SSW específica cadastrada para esta transportadora.'});
      if(String(integ.ambiente_atual||'').toLowerCase()==='homologacao')return json(res,422,{ok:false,erro:'A integração da transportadora está em homologação.'});
      const cred=await obterCredenciaisIntegracao(integ.convite_id,'producao');
      const dominio=String(cred.ssw_dominio||'').trim().toUpperCase();
      if(!/^[A-Z0-9]{3}$/.test(dominio))return json(res,422,{ok:false,erro:'Cadastre a sigla SSW confirmada pela transportadora. Não será usada uma sigla presumida.'});
      const cnpj=String(cred.ssw_cnpj_rastreio||chave.slice(6,20)).replace(/\D/g,'');
      if(cnpj.length!==14)return json(res,422,{ok:false,erro:'CNPJ de consulta não configurado.'});
      const payload={cnpj,tipo_doc:'E',chave_nfe:chave,sigla_emp:dominio};
      if(cred.ssw_senha_rastreio)payload.senha=cred.ssw_senha_rastreio;
      // Não remover sigla nem recorrer à consulta geral: isso voltaria ao primeiro trecho.
      const dados=await chamar('https://ssw.inf.br/api/tracking',payload);
      const identidade=validarDocumentoSSW(dados,rast);
      if(!identidade.ok)return json(res,409,{ok:false,erro:'O documento devolvido não foi associado à NF consultada.'});
      const normal=v=>nomeNorm(v).replace(/\b(?:logistica|transportes|rodoviarios|ltda|eireli|eire)\b/g,'').replace(/\s/g,'');
      const campos=['transportadora','nome_transportadora','transportador','razao_social_transportadora','transportadora_nome','nomeTransportadora','transportadoraNome','empresa_transportadora','nomeTransportador','razaoSocialTransportadora'];
      const confirmados=objetos(dados).filter(o=>campos.some(k=>typeof o[k]==='string'&&normal(o[k])&&normal(o[k])===normal(nome)));
      if(!confirmados.length)return json(res,200,{ok:true,eventos:[],motivo:'A resposta não identificou expressamente a transportadora parceira. Não foi atribuída ao segundo trecho.'});
      const documentos=confirmados.filter(o=>listasTrackingSSW(o).length);
      const eventos=documentos.flatMap(eventosTrackingSSW).map(({raw,...e})=>e);
      const distintos=[...new Map(eventos.map(e=>[[e.titulo,e.data,e.descricao,e.local].join('|'),e])).values()];
      const previsoes=[...new Set(documentos.map(extrairPrevisaoEntregaSSW).filter(Boolean))];
      // Resposta atribuída a mais de um transportador é ambígua; não inferir data final.
      const outros=objetos(dados).some(o=>campos.some(k=>typeof o[k]==='string'&&normal(o[k])&&normal(o[k])!==normal(nome)));
      if(outros)return json(res,200,{ok:true,eventos:[],motivo:'Resposta contém transportadoras diferentes; a atribuição do trecho exige conferência.'});
      return json(res,200,{ok:true,eventos:distintos,previsaoEntrega:previsoes.length===1?previsoes[0]:null,motivo:distintos.length?'Ocorrências atribuídas à transportadora consultada; conferir o recebedor final.':'Transportadora identificada, sem ocorrências próprias confirmadas.'});
    }

    // V58: uma NF recém-agendada pode ainda não existir no tracking do SSW.
    // Antes de acusar "documento não localizado", verificamos a coleta vinculada.
    // Enquanto a coleta não tiver sido efetivamente realizada, o estado correto no
    // portal é "Aguardando coleta" e não um erro de rastreamento.
    if(rast.coleta_agendamento_id){
      try{
        const cs=await supabaseRest('coleta_agendamentos',{query:`?select=id,status,status_api,codigo_coleta,coletado_em,data_programada&id=eq.${encodeURIComponent(rast.coleta_agendamento_id)}&limit=1`});
        const coleta=cs?.[0]||null;
        const st=norm([coleta?.status_api,coleta?.status].filter(Boolean).join(' '));
        const coletada=Boolean(coleta?.coletado_em)||/coletad|em transito|transito|na filial|saiu.*entrega|entregue/.test(st);
        const encerrada=/cancelad|cancelamento/.test(st);
        const possuiDocumento=Boolean(String(rast.numero_nfe||'').trim() || String(rast.chave_nfe||'').replace(/\D/g,'').length===44);
        // V84: se já existe NF/chave, consulta o tracking SSW mesmo que a coleta
        // ainda esteja como "solicitada". O próprio tracking pode já conter
        // "COLETA REALIZADA (CARREGADA NO VEÍCULO)" e deve ser a fonte da verdade.
        if(coleta&&!coletada&&!encerrada&&!possuiDocumento&&!['entregue','recebido','cancelado'].includes(String(rast.status||'').toLowerCase())){
          const agora=new Date().toISOString();
          await supabaseRest('logistica_rastreamentos',{method:'PATCH',query:`?id=eq.${encodeURIComponent(registroId)}`,body:{
            status:'aguardando_coleta',status_api:'Coleta solicitada — aguardando coleta pela transportadora',
            ultima_ocorrencia:'Coleta solicitada — aguardando a transportadora coletar a mercadoria',
            metodo_consulta:'SSW / aguardando coleta',consultado_api_em:agora,sincronizacao_erro:null,atualizado_em:agora,atualizado_por:'v58_fluxo_pre_coleta'
          }});
          return json(res,200,{ok:true,status:'aguardando_coleta',statusBruto:'Coleta solicitada — aguardando coleta pela transportadora',metodoConsulta:'SSW / aguardando coleta',aguardandoColeta:true,codigoColeta:coleta.codigo_coleta||null,dataProgramada:coleta.data_programada||null,eventos:[]});
        }
      }catch(e){console.warn('V58: não foi possível verificar o estado da coleta antes do tracking SSW:',e.message)}
    }
    const integ=await buscarIntegracao(nome);
    const ambiente=String(integ?.ambiente_atual||'producao').toLowerCase()==='homologacao'?'homologacao':'producao';
    let cred={};
    if(integ?.convite_id){
      try{cred=await obterCredenciaisIntegracao(integ.convite_id,ambiente);}catch(e){console.warn('Credenciais do Portal SSW indisponíveis:',e.message)}
    }
    // Compatibilidade com instalações antigas que já guardavam ACCERT/TG na Vercel.
    // Para rastreio por NF a WebAPI usa CNPJ do remetente e, quando exigido pela
    // transportadora, a senha específica de rastreamento da opção 383.
    if(/accert/i.test(nome)){
      cred.ssw_dominio=cred.ssw_dominio||process.env.ACCERT_SSW_DOMINIO||'ACC';
      cred.username=cred.username||process.env.ACCERT_SSW_LOGIN||'';
      cred.password=cred.password||process.env.ACCERT_SSW_SENHA||'';
      cred.ssw_senha_rastreio=cred.ssw_senha_rastreio||process.env.ACCERT_SSW_SENHA_RASTREIO||'';
      cred.ssw_cnpj_rastreio=cred.ssw_cnpj_rastreio||process.env.ACCERT_SSW_CNPJ_RASTREIO||'';
    }else if(/(^|\s)tg(\s|$)|tg transportes/i.test(nome)){
      cred.ssw_dominio=cred.ssw_dominio||process.env.TG_SSW_DOMINIO||process.env.TGT_SSW_DOMINIO||'TGT';
      cred.username=cred.username||process.env.TG_SSW_LOGIN||process.env.TGT_SSW_LOGIN||'';
      cred.password=cred.password||process.env.TG_SSW_SENHA||process.env.TGT_SSW_SENHA||'';
      cred.ssw_senha_rastreio=cred.ssw_senha_rastreio||process.env.TG_SSW_SENHA_RASTREIO||process.env.TGT_SSW_SENHA_RASTREIO||'';
      cred.ssw_cnpj_rastreio=cred.ssw_cnpj_rastreio||process.env.TG_SSW_CNPJ_RASTREIO||process.env.TGT_SSW_CNPJ_RASTREIO||'';
    }
    // Recuperação restrita à mesma NF/cliente; nunca fabricar chave.
    let recuperada={chave:'',fonte:''};
    try{recuperada=await recuperarChaveSSW(rast);}catch(e){console.warn('SSW recuperação de chave indisponível:',e.message);}
    const chave=recuperada.chave;
    const rastValidacao={...rast,chave_nfe:chave};
    const nf=String(rast.numero_nfe||'').trim();
    let dados,metodo;

    // Pela chave da NF-e o SSW disponibiliza uma consulta específica que não exige senha de rastreio.
    if(chave.length===44){
      try{
        dados=await chamar('https://ssw.inf.br/api/trackingdanfe',{chave_nfe:chave});
        metodo='SSW Tracking DANFE';
        const situacao=norm([dados?.message,dados?.mensagem,dados?.status,dados?.erro_msg].filter(Boolean).join(' '));
        // O SSW pode retornar HTTP 200 com "documento não localizado".
        // Não encerrar consulta antes de tentar a WebAPI autorizada.
        if(dados?.success===false || /nenhum documento localizado|documento nao localizado|nf nao localiz|nao localiz/.test(situacao)){
          dados=null;metodo=null;
        }
      }catch(e){console.warn('trackingdanfe falhou; tentando tracking:',e.message)}
    }
    if(dados&&!respostaUtilSSW(dados,rastValidacao,false)){dados=null;metodo=null;}
    if(!dados){
      const semIntegracao=!integ?.convite_id && !/accert|(^|\s)tg(\s|$)/i.test(nome);
      const consultaNumeroSemSenha=semIntegracao&&rast.sentido==='saida'&&/transpress|sigmalog/i.test(nome)&&/^\d{1,9}$/.test(nf);
      if(semIntegracao&&!consultaNumeroSemSenha){
        return json(res,422,{ok:false,codigo:'SSW_INTEGRACAO_NAO_CONFIGURADA',erro:chave?'Consulta DANFE não confirmou ocorrências; integração SSW específica não cadastrada para '+nome+'.':'Chave NF-e ausente ou inválida; não há integração SSW específica para '+nome+'. Importe o XML da nota ou informe a chave.'});
      }
      if(!chave&&rast.sentido!=='saida')return json(res,422,{ok:false,codigo:'SSW_CHAVE_NECESSARIA',erro:'Para entradas, informe a chave NF-e para evitar consulta de outro emitente.'});
      if(ambiente==='homologacao')return json(res,422,{ok:false,codigo:'SSW_AMBIENTE_HOMOLOGACAO',erro:'Integração privada em homologação; consulta autenticada não executada.'});
      const senha=consultaNumeroSemSenha?'':String(cred.ssw_senha_rastreio||'').trim();
      const cnpj=consultaNumeroSemSenha?CNPJ_PADRAO:String(cred.ssw_cnpj_rastreio||(chave?chave.slice(6,20):CNPJ_PADRAO)).replace(/\D/g,'');
      if(cnpj.length!==14)return json(res,422,{ok:false,erro:'CNPJ usado no rastreio SSW deve possuir 14 dígitos.'});
      const payload={cnpj,tipo_doc:'E'};
      if(senha)payload.senha=senha;
      if(chave.length===44&&!consultaNumeroSemSenha)payload.chave_nfe=chave;else if(nf)payload.nro_nf=Number(nf)||nf;else return json(res,422,{ok:false,erro:'Informe número da NF ou chave NF-e para consultar no SSW.'});
      const dominio=String(cred.ssw_dominio||'').trim().toUpperCase();
      if(dominio)payload.sigla_emp=dominio;
      let ultimoErro=null;
      let porNumero=Boolean(payload.nro_nf);
      try{dados=await chamar('https://ssw.inf.br/api/tracking',payload);}catch(e){ultimoErro=e;}
      // Fallback por número somente para a saída do próprio emitente, com
      // a mesma autorização e domínio; jamais enviar senha a outro domínio.
      if(!porNumero&&rast.sentido==='saida'&&/^\d{1,9}$/.test(nf)&&!respostaUtilSSW(dados,rastValidacao,false)){
        const p={...payload,nro_nf:Number(nf)};delete p.chave_nfe;
        try{const alternativa=await chamar('https://ssw.inf.br/api/tracking',p);if(respostaUtilSSW(alternativa,rastValidacao,true)){dados=alternativa;porNumero=true;}else if(!dados){dados=alternativa;porNumero=true;}}catch(e){ultimoErro=e;}
      }
      if(porNumero&&dados&&!respostaUtilSSW(dados,rastValidacao,true)&&eventosTrackingSSW(dados).length)return json(res,409,{ok:false,codigo:'SSW_IDENTIDADE_NAO_CONFIRMADA',erro:'A consulta por número não confirmou a NF e o destinatário; nenhum evento foi aplicado.'});
      if(!dados && !senha){
        const detalhe=ultimoErro?.message?` Retorno do SSW: ${ultimoErro.message}`:'';
        return json(res,422,{ok:false,codigo:'SSW_SENHA_RASTREIO_NAO_CADASTRADA',erro:`O SSW não liberou a consulta por NF sem a senha de rastreamento de ${nome}. Solicite à transportadora a senha criada na opção 383.${detalhe}`,resposta:ultimoErro?.resposta||null});
      }
      if(!dados)throw ultimoErro||new Error('SSW não retornou dados de rastreio.');
      metodo='SSW Tracking WebAPI';
    }

    // O SSW pode responder HTTP 200 mesmo quando a consulta foi rejeitada.
    // Não devemos transformar "senha inválida" ou "documento não localizado" em um
    // falso status "Em trânsito".
    const textoResposta=norm([
      dados?.message,dados?.mensagem,dados?.erro_msg,dados?.descricao,dados?.status,
      typeof dados?.texto==='string'?dados.texto:''
    ].filter(Boolean).join(' '));
    if(/senha.*inval|senha.*incorret|acesso.*negad|nao autorizado|usuario.*inval/.test(textoResposta)){
      return json(res,422,{
        ok:false,codigo:'SSW_SENHA_RASTREIO_INVALIDA',
        erro:`O SSW recusou a senha de rastreamento de ${nome}. Cadastre a senha de rastreio/pagador criada na opção 383 da transportadora.`,
        resposta:dados
      });
    }
    if(/nenhum documento localizado|documento nao localizado|nota fiscal nao localizada|nf nao localizada|nao localiz/.test(textoResposta)){
      return json(res,404,{
        ok:false,codigo:'SSW_DOCUMENTO_NAO_LOCALIZADO',
        erro:`O SSW não localizou a NF/chave informada para ${nome}. Confira o número da NF, a chave NF-e e o CNPJ usado no rastreio.`,
        diagnostico:{etapa:metodo||'SSW',transportadora:nome,numeroNfe:nf,chaveNfeFinal:chave.slice(-8),chaveValida:chave.length===44,integracaoConfigurada:!!integ?.convite_id,documentoLocalizado:false,orientacao:'Confirmar NF-e, chave e CNPJ do remetente; verificar se o CT-e já foi emitido e vinculado no SSW.'},
        resposta:dados
      });
    }

    // Rejeita retorno válido da API que, porém, pertence a outra NF ou destinatário.
    const identidade=validarDocumentoSSW(dados,rastValidacao);
    if(!identidade.ok||(!chave&&!identidadeSemChaveSSW(dados,rast))){
      return json(res,409,{ok:false,codigo:identidade.codigo||'SSW_IDENTIDADE_NAO_CONFIRMADA',erro:identidade.motivo||'Consulta por número não confirmou exatamente a NF e o destinatário. Importe a chave NF-e.',
        diagnostico:{numeroNfeEsperado:nf,documentoNaoAssociado:true}});
    }
    const nomesSSW=nomesCarrierSSW(dados);
    // Não atribuir os eventos a uma transportadora expressamente diferente.
    if(nomesSSW.length===1&&nomeCarrier(nomesSSW[0])!==nomeCarrier(nome)){
      const informado=nomeCarrier(nomesSSW[0]),atual=nomeCarrier(nome);
      // Razão social expandida de uma sigla curta não comprova divergência.
      const alias=atual.length>=4&&(informado.startsWith(atual+' ')||atual.startsWith(informado+' '));
      if(!alias)return json(res,409,{ok:false,codigo:'SSW_TRANSPORTADORA_DIVERGENTE',erro:'A SSW informou outra transportadora. Confira o vínculo antes de aplicar o histórico.',sugestaoTransportadora:{nome:nomesSSW[0],fonte:'SSW — identificação explícita na resposta da NF',chaveConfirmada:metodo==='SSW Tracking DANFE'&&chave.length===44}});
    }
    if(nomesSSW.length>1)return json(res,409,{ok:false,codigo:'SSW_TRANSPORTADORA_AMBIGUA',erro:'A resposta contém várias transportadoras; possível redespacho. Confira os trechos antes de atualizar.'});
    // As previsões normalmente vêm na descrição "CT-e autorizado" (evento 71).
    const previsaoEntrega=extrairPrevisaoEntregaSSW(dados);
    const eventos=eventosConsolidadosSSW(dados,/SSW/i.test(rast.metodo_consulta||'')?rast.consulta_api:null);
    const ev=eventoTrackingSSW(dados);
    const dadosSalvos={...dados,_portalSSW:{eventos,fonteChave:recuperada.fonte,transportadora:nomesSSW.length===1?nomesSSW[0]:null}};
    const historicoPatch={consulta_api:dadosSalvos,metodo_consulta:metodo,consultado_api_em:new Date().toISOString(),atualizado_em:new Date().toISOString(),sincronizacao_erro:null};
    if(chave&&recuperada.fonte!=='cadastro'&&!rast.chave_nfe)historicoPatch.chave_nfe=chave;
    if(previsaoEntrega&&!rast.previsao_entrega)historicoPatch.previsao_entrega=previsaoEntrega;
    const persistirHistorico=async()=>{if(eventos.length)await supabaseRest('logistica_rastreamentos',{method:'PATCH',query:'?id=eq.'+encodeURIComponent(registroId),body:historicoPatch});};
    if(!ev){
      await persistirHistorico();
      const msg=String(dados?.message||dados?.mensagem||'Documento localizado, mas o SSW não retornou ocorrências de rastreamento.');
      if(previsaoEntrega && !rast.previsao_entrega){
        await supabaseRest('logistica_rastreamentos',{method:'PATCH',
          query:`?id=eq.${encodeURIComponent(registroId)}`,
          body:{previsao_entrega:previsaoEntrega,atualizado_em:new Date().toISOString()}
        });
      }
      return json(res,200,{ok:true,status:rast.status||'sem_informacao',statusBruto:msg,metodoConsulta:metodo,
        previsaoEntrega,dados,eventos:[],semOcorrencias:true,semAtualizacao:true});
    }
    const desc=String(ev.desc||'Ocorrência SSW');
    const etapa=statusSSW(ev.titulo,ev.detalhe);
    const status=etapa==='aguardando_coleta'&&['em_transito','na_filial','saiu_entrega'].includes(rast.status)?rast.status:etapa;
    if(!status){await persistirHistorico();return json(res,200,{ok:true,status:rast.status||'sem_informacao',statusBruto:desc,
      metodoConsulta:metodo,eventos,semAtualizacao:true,motivo:'Ocorrência não classificada sem evidência de movimentação'});}
    let quando=new Date().toISOString();
    const t=parseDataSSW(ev.data);if(t)quando=new Date(t).toISOString();
    const ultima=[desc,ev.compl].filter(Boolean).join(' — ');
    const anterior=Date.parse(rast.ultima_ocorrencia_em||'');
    const statusAnterior=String(rast.status||'').toLowerCase();
    const entregaRealAnterior=statusAnterior==='entregue'&&(Boolean(rast.finalizado_em)||
      statusSSW(rast.status_api,rast.ultima_ocorrencia)==='entregue');
    const encerrado=entregaRealAnterior||['entregue','recebido','cancelado'].includes(statusAnterior);
    const entregaSemComprovante=statusAnterior==='entregue'&&!rast.finalizado_em;
    if(encerrado || !t || (Number.isFinite(anterior) && t<=anterior)){
      await persistirHistorico();
      if(previsaoEntrega && !rast.previsao_entrega && !encerrado){
        await supabaseRest('logistica_rastreamentos',{method:'PATCH',
          query:`?id=eq.${encodeURIComponent(registroId)}`,
          body:{previsao_entrega:previsaoEntrega,atualizado_em:new Date().toISOString()}
        });
      }
      return json(res,200,{ok:true,status:rast.status,statusBruto:desc,metodoConsulta:metodo,eventos,previsaoEntrega,
        semAtualizacao:true,motivo:encerrado?'Entrega/encerramento registrado preservado':'Ocorrência não é mais recente'});
    }
    const patch={...historicoPatch,status,status_api:desc,ultima_ocorrencia:ultima,ultima_ocorrencia_em:quando,consulta_api:dadosSalvos,metodo_consulta:metodo,consultado_api_em:new Date().toISOString(),sincronizacao_erro:null,atualizado_em:new Date().toISOString(),atualizado_por:'api_ssw_tracking_previsao_v462'};
    if(previsaoEntrega)patch.previsao_entrega=previsaoEntrega;
    if(status==='entregue')patch.finalizado_em=quando;
    else patch.finalizado_em=null;
    await supabaseRest('logistica_rastreamentos',{method:'PATCH',query:`?id=eq.${encodeURIComponent(registroId)}&status=not.in.(entregue,recebido,cancelado)`,body:patch});

    // Qualquer ocorrência logística posterior à coleta confirma que a carga foi
    // retirada. Para o SSW, "COLETA REALIZADA / CARREGADA NO VEÍCULO" normalmente
    // é classificada como em_transito; sincronizamos a coleta vinculada imediatamente.
    if(rast.coleta_agendamento_id && confirmaColetaSSW(ev.titulo,ev.detalhe) && ['em_transito','na_filial','saiu_entrega','entregue'].includes(status)){
      const agoraSync=new Date().toISOString();
      let coletaAtual=null;
      try{
        const atuais=await supabaseRest('coleta_agendamentos',{
          query:`?select=id,status,status_api,coletado_em&id=eq.${encodeURIComponent(rast.coleta_agendamento_id)}&limit=1`
        });
        coletaAtual=atuais?.[0]||null;
      }catch{}
      const jaColetada=Boolean(coletaAtual?.coletado_em)||/coletad/i.test(String(coletaAtual?.status||""));
      await supabaseRest('coleta_agendamentos',{
        method:'PATCH',
        query:`?id=eq.${encodeURIComponent(rast.coleta_agendamento_id)}`,
        body:{
          status:'coletado',
          status_api:desc||coletaAtual?.status_api||'coletado',
          coletado_em:coletaAtual?.coletado_em||quando||agoraSync,
          sincronizado_em:agoraSync,
          sincronizacao_erro:null,
          atualizado_em:agoraSync
        }
      }).catch(()=>{});
      if(!jaColetada){
        await supabaseRest('coleta_status_eventos',{
          method:'POST',
          body:{
            agendamento_id:rast.coleta_agendamento_id,
            status_anterior:coletaAtual?.status||'solicitado',
            status_novo:'coletado',
            origem:'ssw_tracking_automatico_v90',
            detalhes:{descricao:desc,quando,metodo},
            usuario:'sistema'
          }
        }).catch(()=>{});
      }
    }

    return json(res,200,{ok:true,status,statusBruto:desc,ultimaOcorrencia:ultima,ultimaOcorrenciaEm:quando,previsaoEntrega:previsaoEntrega||rast.previsao_entrega||null,local:ev.compl||null,totalEventos:ev.totalEventos||eventos.length||null,metodoConsulta:metodo,dados,eventos});
  }catch(e){return json(res,e.httpStatus||502,{ok:false,codigo:e.httpStatus?'SSW_HTTP_EXTERNO':'SSW_CONSULTA_FALHOU',erro:e.message,diagnostico:{etapa:'consulta_ssw',httpExterno:e.httpStatus||null,orientacao:'Verificar conectividade e resposta do SSW; não enviar senhas em capturas de tela.'},resposta:e.resposta||null});}
};

module.exports._teste={chaveFiscal,recuperarChaveSSW,identidadeSemChaveSSW,eventosConsolidadosSSW,nomesCarrierSSW,respostaUtilSSW};
