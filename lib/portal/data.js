// Gateway restrito ao Portal. Nenhuma chave service_role é enviada ao navegador.
const auth=require('./secure');
const regrasV562=require('../../seguranca-emissao-v562');
const centralV602=require('./integracoes-metadados-v602');
const BLOCKED=new Set([
  'contas_pagar_v1','contas_pagar_auditoria_v1','central_documentos_v1',
  'gnre_certificados','integracao_credenciais','integracao_configuracoes',
  'integracoes_bancarias_segredos','integracoes_bradesco_segredos','bradesco_put_controlado_v521','bradesco_put_controlado_v523','bradesco_put_controlado_v524','bradesco_put_controlado_v525','bradesco_put_controlado_v526','bradesco_put_controlado_v527','bradesco_put_controlado_v528','bradesco_put_controlado_v529','bradesco_regularizacao_v530',
  'email_remetentes_smtp','transportadora_endpoints',
  'sofisticatto_dfe_cursor','sofisticatto_dfe_documentos','gnre_homologacao_execucoes',
  'integracao_logs','integracao_convites','integracao_mensagens'
]);
const BANK=new Set([
  'bancos','boletos','notificacoes','notificacoes_sistema','cobrancas_bancarias',
  'integracoes_bancarias_titulos','condicoes_pagamento','email_clientes',
  'email_formas_pagamento','email_prazos_pagamento','email_relatorios_clientes'
]);
const DELIVERY=new Set([
  'corridas','corridas_entregadores','corridas_fechamentos','corridas_feriados',
  'coleta_agendamentos','coleta_status_eventos','coleta_locais',
  'logistica_rastreamentos','notificacoes_sistema'
]);
const TRACKING=new Set([
  'coleta_agendamentos','coleta_locais','coleta_modelos','coleta_pedidos_vinculados','coleta_status_eventos',
  'correios_envios','correios_remetentes','frete_cotacoes','frete_cotacao_respostas',
  'frete_cotacao_negociacoes','frete_icms_uf','frete_modelos','frete_transportadoras',
  'frete_transportadora_cobertura','logistica_rastreamentos',
  'painel_logistico_pendencias','rodonaves_cidades_cache','rodonaves_cotacoes_api',
  'ssw_ocorrencias_recebidas','transportadora_servicos','transportadora_integracoes',
  'email_clientes','email_vendedoras','notificacoes_sistema'
]);
const FUNCTIONS=new Set([
  'relatorio_atualizar_parcelas_v429','frete_cobertura_destino','frete_normalizar_texto',
  'fn_status_rastreio_rank','listar_rodonaves_cotacoes_seguras',
  'fn_deduplicar_rastreamento','bradesco_reservar_seu_numero',
  'fechar_corridas_entregador','excluir_fechamento_corridas'
]);
const ALLOWED_METHODS=new Set(['GET','HEAD','POST','PATCH','DELETE','PUT']);
function fail(res,status,message) {
  res.setHeader('Cache-Control','no-store');
  return res.status(status).json({code:'PORTAL_FINANCEIRO02',message});
}
function canReadOrWrite(user,table,method) {
  const role=String(user.tipo||'').toLowerCase();
  if(table==='auditoria_bancaria_v562')return role==='admin'&&['GET','HEAD'].includes(method);
  if(table==='usuarios') return role==='admin';
  if(BLOCKED.has(table)) return false;
  if(role==='admin') return true;
  if(role==='financeiro') return true;
  if(role==='banco') return BANK.has(table) && (method!=='DELETE' || table==='notificacoes');
  if(role==='cobranca') return BANK.has(table) && method!=='DELETE';
  if(role==='entregador') return DELIVERY.has(table);
  if(role==='gerente_rastreio') return TRACKING.has(table);
  // Somente leitura das listas de prazo e forma de pagamento para criar PDFs.
  // Nao libera escrita, historico financeiro ou gerenciamento de cadastros.
  if(role==='vendedora_rastreio' && ['email_formas_pagamento','email_prazos_pagamento'].includes(table))
    return ['GET','HEAD'].includes(method);
  if(role==='vendedora_rastreio') return TRACKING.has(table) && !['DELETE'].includes(method);
  return false;
}
function permitted(user, name, method, kind) {
  if(kind==='rpc') {
    if(!FUNCTIONS.has(name)) return false;
    if(name.includes('bradesco') || name.includes('relatorio_')) return ['admin','financeiro','banco'].includes(user.tipo);
    if(name.includes('corridas')) return ['admin','entregador','financeiro'].includes(user.tipo);
    return ['admin','financeiro','gerente_rastreio','vendedora_rastreio'].includes(user.tipo);
  }
  return canReadOrWrite(user,name,method);
}
const HIST_FIELDS='id,cliente_id,cliente_nome,tipo_envio,created_at,destinatarios,copia,nomes_arquivos,status,erro,enviado_por';
const commercial=u=>['vendedora_rastreio','gerente_rastreio'].includes(u.tipo);
const safeId=v=>/^[a-zA-Z0-9_-]{1,100}$/.test(String(v??''));
async function portalRows(table,params){const r=await auth.db('/rest/v1/'+table+'?'+new URLSearchParams(params));const rows=await r.json();if(!Array.isArray(rows))throw Error('Resposta inválida');return rows}
async function commercialUser(u){const rows=await portalRows('usuarios',{id:'eq.'+u.id,select:'id,login,tipo,ativo,vendedora_id',limit:'1'});const a=rows[0];return a&&a.ativo!==false&&a.login===u.login&&a.tipo===u.tipo?a:null}
function histAllowed(row,a,ids){return row.enviado_por===a.login||(row.cliente_id!=null&&ids.has(String(row.cliente_id)))}
async function histClientIds(a){const ids=new Set();if(a.tipo!=='vendedora_rastreio'||!safeId(a.vendedora_id))return ids;for(let offset=0;offset<10000;offset+=1000){const rows=await portalRows('email_clientes',{select:'id',vendedora_id:'eq.'+a.vendedora_id,order:'id.asc',limit:'1000',offset:String(offset)});for(const c of rows)if(safeId(c.id))ids.add(String(c.id));if(rows.length<1000)return ids}throw Object.assign(Error('Carteira excede limite de consulta'),{status:503})}
function histPayload(b,a){const fields=['cliente_id','cliente_nome','tipo_envio','assunto','corpo_email','destinatarios','copia','quantidade_anexos','nomes_arquivos','status','erro','enviado_em'];if(!b||typeof b!=='object'||Array.isArray(b))throw Object.assign(Error('Registro inválido'),{status:400});const p={};for(const k of fields)if(Object.hasOwn(b,k))p[k]=b[k];p.enviado_por=a.login;if(p.cliente_id!=null&&!safeId(p.cliente_id))throw Object.assign(Error('Cliente inválido'),{status:400});return p}
async function commercialHistory(req,res,u){
 if(!['GET','HEAD','POST'].includes(req.method))return fail(res,403,'Operação não autorizada no histórico comercial');
 const a=await commercialUser(u);if(!a)return fail(res,403,'Usuário sem autorização ativa');
 if(req.method==='HEAD'){res.setHeader('Cache-Control','no-store');return res.status(200).end()}
 if(req.method==='GET'){
  const ids=await histClientIds(a),byId=new Map(),params={select:HIST_FIELDS,order:'created_at.desc,id.desc',limit:'500'};
  const own=await portalRows('email_envios',{...params,enviado_por:'eq.'+a.login});for(const row of own)if(histAllowed(row,a,ids))byId.set(String(row.id),row);
  const arr=[...ids];for(let i=0;i<arr.length;i+=150){const rows=await portalRows('email_envios',{...params,cliente_id:'in.('+arr.slice(i,i+150).join(',')+')'});for(const row of rows)if(histAllowed(row,a,ids))byId.set(String(row.id),row)}
  const out=[...byId.values()].sort((x,y)=>String(y.created_at).localeCompare(String(x.created_at))||String(y.id).localeCompare(String(x.id))).slice(0,500);res.setHeader('Cache-Control','no-store');return res.status(200).json(out)
 }
 let b=req.body;if(typeof b==='string'||Buffer.isBuffer(b))b=JSON.parse(String(b));if(!b){b=JSON.parse((await collect(req)).toString('utf8'))}if(Array.isArray(b)){if(b.length!==1)return fail(res,400,'Envie somente um registro');b=b[0]}
 const p=histPayload(b,a);
 if(a.tipo==='vendedora_rastreio'&&p.cliente_id!=null){if(!safeId(a.vendedora_id))return fail(res,403,'Carteira não vinculada');const rows=await portalRows('email_clientes',{select:'id',id:'eq.'+p.cliente_id,vendedora_id:'eq.'+a.vendedora_id,limit:'1'});if(!rows.some(c=>String(c.id)===String(p.cliente_id)))return fail(res,403,'Cliente não vinculado à sua carteira')}
 const r=await auth.db('/rest/v1/email_envios?select='+HIST_FIELDS,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(p)});const rows=await r.json();if(!Array.isArray(rows)||rows.length!==1)throw Error('Registro não confirmado');res.setHeader('Cache-Control','no-store');return res.status(201).json(rows[0])
}

async function collect(req) {
  if(Buffer.isBuffer(req.body)) return req.body;
  if(typeof req.body==='string')return Buffer.from(req.body);
  if(req.body && typeof req.body==='object')return Buffer.from(JSON.stringify(req.body));
  const blocks=[];let length=0;
  for await (const chunk of req){
    length+=chunk.length;
    if(length>4*1024*1024)throw Object.assign(new Error('Corpo excede 4MB'),{status:413});
    blocks.push(chunk);
  }
  return Buffer.concat(blocks);
}
module.exports=async function handler(req,res) {
  try {
    if(!ALLOWED_METHODS.has(req.method))return fail(res,405,'Método inválido');
    if(!auth.sameOrigin(req))return fail(res,403,'Origem não autorizada');
    const user=await auth.activeUser(req);
    if(!user)return fail(res,401,'Sessão inválida ou expirada. Faça login novamente.');
    for(const h of ['accept-profile','content-profile'])if(req.headers[h]!==undefined&&String(req.headers[h])!=='public')return fail(res,403,'Perfil de dados não autorizado');
    const raw=String(req.query.path||'');
    if(!raw.startsWith('/') || raw.length>10000 || raw.startsWith('//'))return fail(res,400,'Caminho inválido');
    const activeOrigin=auth.config().url;
    const u=new URL(raw,activeOrigin);
    if(u.origin!==activeOrigin)return fail(res,403,'Destino inválido');
    const segments=u.pathname.split('/').filter(Boolean);
    const isTable=segments.length===3 && segments[0]==='rest' && segments[1]==='v1' && /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(segments[2]);
    const isRpc=segments.length===4 && segments[0]==='rest' && segments[1]==='v1' && segments[2]==='rpc' && /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(segments[3]);
    const isStorage=segments[0]==='storage' && segments[1]==='v1' && segments[2]==='object' && segments.length>=5 &&
      ((segments[3]==='email-assinaturas') || (segments[3]==='public' && segments[4]==='email-assinaturas'));
    if(!isTable && !isRpc && !isStorage) return fail(res,403,'Rota não autorizada');
    if(isStorage) {
      if(!['admin','financeiro'].includes(user.tipo))return fail(res,403,'Acesso a arquivos não autorizado');
      if(!['GET','HEAD','POST','PUT','DELETE'].includes(req.method))return fail(res,403,'Operação inválida');
    }else {
      const name=isRpc?segments[3]:segments[2];
      if(!isRpc&&name==='email_envios'&&commercial(user))return await commercialHistory(req,res,user);
      const plano=!isRpc?centralV602.plano(user,name,req.method,u.searchParams):null;
      if(plano){
        if(plano.status!==200)return fail(res,plano.status,'Operação restrita na Central de Integrações');
        // Revalidar o perfil ativo antes de entregar metadados e links de convites.
        const ativos=await portalRows('usuarios',{id:'eq.'+user.id,select:'id,login,tipo,ativo',limit:'1'});
        if(!ativos.some(x=>String(x.id)===String(user.id)&&x.login===user.login&&x.tipo===user.tipo&&x.ativo!==false))return fail(res,403,'Usuário sem autorização ativa');
        const rr=await auth.db(plano.path);
        if(!rr.ok)return fail(res,502,'Não foi possível consultar a Central de Integrações');
        res.setHeader('Cache-Control','no-store');
        if(req.method==='HEAD')return res.status(200).end();
        return res.status(200).json(centralV602.projetar(await rr.json(),plano));
      }
      if(!permitted(user,name,req.method,isRpc?'rpc':'table'))return fail(res,403,'Permissão insuficiente para esta operação');
      if(!isRpc && name==='usuarios' && req.method==='GET') {
        // Impede retorno da senha mesmo para o administrador.
        const select=u.searchParams.get('select');
        if(select==='*' || !select || select.includes('senha'))u.searchParams.set('select','id,login,tipo,nome_exibicao,ativo,vendedora_id,entregador_id,email_remetente,email_recebimento');
      }
      // Nunca permitir consultar credenciais por relacionamento com outra tabela.
      const queryDecode=decodeURIComponent(u.search);
      if(/auditoria_bancaria_v562|central_documentos_v1|bradesco_put_controlado_v521|bradesco_put_controlado_v523|bradesco_put_controlado_v524|bradesco_put_controlado_v525|bradesco_put_controlado_v526|bradesco_put_controlado_v527|bradesco_put_controlado_v528|bradesco_put_controlado_v529|bradesco_regularizacao_v530/i.test(queryDecode)||(commercial(user)&&/email_envios/i.test(queryDecode)))return fail(res,403,'Relacionamento restrito');
      if(/integracoes?_.*segredos|gnre_certificados|integracao_credenciais|email_remetentes_smtp|usuarios(?:\s*![^,(]*)?\s*\(/i.test(queryDecode))
        return fail(res,403,'Relacionamento não autorizado');
    }
    const {url,key}=auth.config();
    const forwardHeaders={apikey:key,Authorization:'Bearer '+key};
    for(const header of ['content-type','accept','prefer','range','accept-profile','content-profile','x-upsert']){
      if(req.headers[header])forwardHeaders[header]=req.headers[header];
    }
    let body=['GET','HEAD'].includes(req.method)?undefined:await collect(req);
    if(isTable&&segments[2]==='boletos'&&['POST','PATCH','PUT'].includes(req.method)){
      let data=JSON.parse(body.toString('utf8'));const arr=Array.isArray(data)?data:[data];
      for(const p of arr){
        if(!p||typeof p!=='object'||Array.isArray(p))return fail(res,400,'Dados do relatório inválidos');
        if(req.method==='POST'||Object.hasOwn(p,'valor')){
          const msg=regrasV562.motivo(p.valor,[p.numero_nf],p.parcelas_json);if(msg)return fail(res,422,msg);
        }
        if(req.method==='POST')p.criado_por=user.login;
        else{delete p.criado_por;p.editado_por=user.login;p.data_edicao=new Date().toISOString();}
      }
      body=Buffer.from(JSON.stringify(data));
    }
    const response=await fetch(url+u.pathname+u.search,{method:req.method,headers:forwardHeaders,body,cache:'no-store',signal:AbortSignal.timeout(20000)});
    for(const header of ['content-type','content-range','location','etag','preference-applied']){
      const value=response.headers.get(header);if(value)res.setHeader(header,value);
    }
    res.setHeader('Cache-Control','no-store');
    const rawData=Buffer.from(await response.arrayBuffer());
    if(isTable && segments[2]==='usuarios' && response.ok && rawData.length) {
      try {
        const parsed=JSON.parse(rawData.toString('utf8'));
        const remove=(u)=>{if(!u || typeof u!=='object')return u;return auth.publicUser(u);};
        return res.status(response.status).send(JSON.stringify(Array.isArray(parsed)?parsed.map(remove):remove(parsed)));
      }catch{return fail(res,502,'Não foi possível proteger a resposta de usuários');}
    }
    return res.status(response.status).send(rawData);
  }catch(e){
    console.error('[Financeiro02 portal-data]',e.status||500,String(e.name||'Error').slice(0,60));
    return fail(res,e.status||502,'Não foi possível acessar a API do Financeiro02');
  }
};
module.exports._test={canReadOrWrite,commercial,histAllowed,histPayload,safeId};
