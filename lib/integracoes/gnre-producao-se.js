'use strict';
const crypto=require('node:crypto');
const {json,exigirAdmin,supabaseRest,criptografar,descriptografar}=require('./_utils');
const portal=require('../portal/secure');
const {credenciais}=require('./gnre-certificado');
const {guiaSimples}=require('./gnre-guia-simples-offline');
const {montarLoteGnre}=require('./gnre-lote-xml');
const {montarEnvelopeSoap12}=require('./gnre-envelope-soap12');
const {interpretarRetorno,textoTag,blocos}=require('./gnre-interpretar-resultado');
const {cnpjValido,cpfValido}=require('./gnre-documento-fiscal');
const {transporte}=require('./gnre-producao-real-51185');
const repo=require('./gnre-idempotencia-repo');
const TABLE='gnre_guias_arquivo',RECEITAS=['100102','100129'];
const CNPJ='05451985000195';
const S=v=>String(v??'').trim(),sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const money=v=>/^(0|[1-9]\d{0,9})\.\d{2}$/.test(v);
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
function validKey(k){if(!/^\d{44}$/.test(k))return false;let sum=0,w=2;for(let i=42;i>=0;i--){sum+=Number(k[i])*w;w=w===9?2:w+1}const r=11-sum%11;return Number(k[43])===(r>=10?0:r)}
function fail(message,status=422){throw Object.assign(Error(message),{public:true,status})}
function supported(uf,r){return uf==='SE'&&RECEITAS.includes(r)||['MG','PA','RJ'].includes(uf)&&r==='100102'}
function identity(k,r,uf='SE'){if(!validKey(k)||k.slice(0,2)!=='52'||k.slice(6,20)!==CNPJ||k.slice(20,22)!=='55'||!supported(uf,r))fail('Chave, UF ou receita não habilitada.');return 'gnre:producao:'+uf+':'+sha(k).slice(0,32)+':'+r}
function configRJ(row,r){
 const c=row?.inventario?.config,o=c?.obrigatoriedade||{};
 return r==='100102'&&row?.receita===r&&row.status_http===200&&row.codigo_gnre==='450'&&
  c?.ok===true&&c.uf_retorno==='RJ'&&c.receita_localizada===true&&c.versoes_xml_uf?.includes('2.00')&&
  c.tipos_gnre_uf?.some(x=>x.codigo==='0')&&c.tipos_documento_origem?.some(x=>x.codigo==='24')&&
  c.campos_adicionais?.some(x=>x.codigo==='117'&&x.obrigatorio==='S')&&
  c.campos_adicionais.every(x=>x.codigo==='117'||x.obrigatorio==='N')&&
  ['exigeContribuinteEmitente','exigeContribuinteDestinatario','exigeDocumentoOrigem','exigeDataVencimento','exigeDataPagamento','exigeCamposAdicionais','exigeValorFecp'].every(k=>o[k]==='S')&&
  ['exigeDetalhamentoReceita','exigeProduto','exigeParcela','exigePeriodoReferencia','exigeConvenio'].every(k=>o[k]==='N')&&
  [null,'N'].includes(o.exigePeriodoApuracao)&&o.valorExigido==='PO';
}
function confirmed(row,r,uf='SE'){if(uf==='RJ')return configRJ(row,r);if(uf==='PA'){const c=row?.inventario?.config,o=c?.obrigatoriedade||{};return r==='100102'&&row?.receita===r&&row.status_http===200&&row.codigo_gnre==='450'&&c?.ok===true&&c.uf_retorno==='PA'&&c.receita_localizada===true&&c.versoes_xml_uf?.includes('2.00')&&c.tipos_gnre_uf?.some(x=>x.codigo==='0')&&c.tipos_documento_origem?.some(x=>x.codigo==='10')&&c.campos_adicionais?.some(x=>x.codigo==='101')&&c.campos_adicionais?.every(x=>x.obrigatorio==='N'||(x.codigo==='101'&&x.obrigatorio==='S'))&&['exigeContribuinteEmitente','exigeContribuinteDestinatario','exigeDocumentoOrigem','exigePeriodoReferencia','exigeDataVencimento','exigeDataPagamento','exigeCamposAdicionais','exigeConvenio'].every(k=>o[k]==='S')&&['exigeDetalhamentoReceita','exigeProduto','exigeParcela','exigePeriodoApuracao','exigeValorFecp'].every(k=>o[k]==='N')&&o.valorExigido==='A';}if(uf==='MG'){const c=row?.inventario?.config,o=c?.obrigatoriedade||{};return r==='100102'&&row?.receita===r&&row.status_http===200&&row.codigo_gnre==='450'&&c?.ok===true&&c.uf_retorno==='MG'&&c.receita_localizada===true&&c.versoes_xml_uf?.includes('2.00')&&c.tipos_gnre_uf?.some(x=>x.codigo==='0')&&c.tipos_documento_origem?.some(x=>x.codigo==='10')&&['exigeContribuinteEmitente','exigeDocumentoOrigem','exigeDataVencimento','exigeDataPagamento'].every(k=>o[k]==='S')&&['exigeDetalhamentoReceita','exigeProduto','exigeParcela','exigePeriodoReferencia','exigeCamposAdicionais','exigeContribuinteDestinatario','exigeValorFecp'].every(k=>o[k]==='N')&&o.exigeConvenio==='S'&&o.valorExigido==='P'&&!c.campos_adicionais?.length;}if(uf!=='SE')return false;const c=row?.inventario?.config,o=c?.obrigatoriedade||{};return row?.receita===r&&row.status_http===200&&row.codigo_gnre==='450'&&c?.ok===true&&c.uf_retorno==='SE'&&c.receita_localizada===true&&c.versoes_xml_uf?.includes('2.00')&&c.tipos_gnre_uf?.some(x=>x.codigo==='0')&&c.tipos_documento_origem?.some(x=>x.codigo==='10')&&c.campos_adicionais?.filter(x=>x.obrigatorio==='S').length===1&&c.campos_adicionais?.some(x=>x.codigo==='77'&&x.obrigatorio==='S')&&['exigeContribuinteEmitente','exigeContribuinteDestinatario','exigeDocumentoOrigem','exigePeriodoReferencia','exigeDataVencimento','exigeDataPagamento','exigeCamposAdicionais'].every(k=>o[k]==='S')&&['exigeDetalhamentoReceita','exigeProduto','exigeParcela','exigePeriodoApuracao','exigeConvenio'].every(k=>o[k]==='N')&&o.valorExigido==='P'&&o.exigeValorFecp===(r==='100102'?'S':'N')}
function build(n,f,r){
 const uf=S(n.ufDestino),k=S(n.chave),num=S(n.numero),id=identity(k,r,uf),em=S(n.dataEmissao).slice(0,10),v=S(f.vencimento),p=S(f.pagamento);
 const checks=[['CNPJ emitente',n.cnpjEmitente===CNPJ&&cnpjValido(CNPJ)],['nNF',/^\d{1,9}$/.test(num)&&Number(k.slice(25,34))===Number(num)],['chNFe do protocolo',n.chaveProtocolo===k],['cStat',n.statusAutorizacao==='100'],['tpAmb NF-e',n.ambienteNfe==='1'],['tpAmb protocolo',n.ambienteProtocolo==='1'],['UF emitente',n.ufOrigem==='GO'],['UF destino',supported(uf,r)],['indFinal',n.consumidorFinal==='1'],['indIEDest',n.indIeDest==='9'],['tpNF',n.tipoOperacao==='1'],['idDest',n.destinoOperacao==='2'],['finNFe',n.finalidade==='1']];
 const divergencias=checks.filter(x=>!x[1]).map(x=>x[0]);if(divergencias.length)fail('NF-e incompatível com DIFAL por operação: '+divergencias.join(', ')+'. Confira o XML autorizado.');
 if(!date(em)||k.slice(2,6)!==em.slice(2,4)+em.slice(5,7)||!date(v)||!date(p)||v<em||p<today())fail('Confira emissão, vencimento legal e data de pagamento (não pode estar no passado).');
 if(f.obrigacaoConfirmada!==true||f.vencimentoConfirmado!==true)fail('Confirme a obrigação e o vencimento com o responsável fiscal.');
 if(v<today()&&f.atrasoCiente!==true)fail('Guia vencida: confirme encargos e vencimento original.');
 if(!money(S(n.valorDifal))||!money(S(n.valorFcp)))fail('Valores fiscais não informados ou inválidos; não utilizar estimativa da cotação.');
 const rj=uf==='RJ'?require('../../gnre-fiscal-v603').propostaRJ(n):null;
 if(uf==='RJ'){
  if(!rj)fail('Confira DIFAL, FECP e ST de todos os itens da NF-e do RJ.');
  if(f.fecpRjConfirmado!==true||f.valorFecpRj!==rj.fecp||f.baseFecpRj!==rj.base)fail('Confirme a base e o FECP de 2% da guia única RJ.');
 }
 if(uf==='PA'&&Number(n.valorFcp)>0)fail('FCP PA positivo: receita adicional ainda não validada. Consulte o fiscal antes de emitir.');
 const amount=r==='100102'?S(n.valorDifal):S(n.valorFcp);if(Number(amount)<=0)fail('Receita sem valor positivo na NF-e.');
 const cpf=S(n.cpfDestinatario),cnpj=S(n.cnpjDestinatario);
 if(!((/^\d{11}$/.test(cpf)&&cpfValido(cpf)&&!cnpj)||(/^\d{14}$/.test(cnpj)&&cnpjValido(cnpj)&&!cpf))||!(uf==='MG'?/^31\d{5}$/:uf==='RJ'?/^33\d{5}$/:uf==='PA'?/^15\d{5}$/:/^28\d{5}$/).test(S(n.municipioDestinatario))||!/^52\d{5}$/.test(S(n.municipioEmitente))||!/^\d{8}$/.test(S(n.cepEmitente)))fail('Identificação ou município IBGE/endereço inválidos.');
 const name=x=>{const s=S(x);if(!/^[^\x00-\x1f<>]{1,60}$/.test(s))fail('Nome/endereço inválido (máximo 60 caracteres).');return s};
 const common={ufFavorecida:uf,receita:r,valorPrincipal:amount,valorFecp:rj?.fecp,dataVencimento:v,dataPagamento:p,documentoOrigem:uf==='RJ'?k:num,tipoDocumentoOrigem:uf==='RJ'?'24':'10',contribuinte:{cnpj:CNPJ,razaoSocial:name(n.razaoSocialEmitente),endereco:name(n.enderecoEmitente),municipio:n.municipioEmitente.slice(2),uf:'GO',cep:n.cepEmitente}};
 const guia=guiaSimples(uf==='MG'?common:{...common,...(uf==='RJ'?{}:{referencia:{periodo:'0',mes:em.slice(5,7),ano:em.slice(0,4)}}),contribuinteDestinatario:{...(cpf?{cpf}:{cnpj}),razaoSocial:name(n.razaoSocialDestinatario),municipio:n.municipioDestinatario.slice(2)},camposExtras:uf==='RJ'?[{codigo:'117',valor:em}]:[{codigo:uf==='PA'?'101':'77',valor:k}]});
 const lote=montarLoteGnre([guia]);return {id,k,num,r,uf,rj,amount:rj?.total||amount,v,p,lote,hash:sha(lote)}
}
async function config(r,uf){const rows=await supabaseRest('gnre_config_uf_consultas',{query:'?uf=eq.'+uf+'&receita=eq.'+r+'&ambiente=eq.producao&select=id,receita,status_http,codigo_gnre,inventario,criado_em&order=criado_em.desc&limit=1'});const row=rows?.[0];if(!confirmed(row,r,uf)||!Number.isFinite(Date.parse(row.criado_em))||Date.now()-Date.parse(row.criado_em)>30*86400000)fail('ConfigUF '+uf+'/'+r+' não confirmada ou desatualizada. Consulte a configuração oficial antes de emitir.');return row}
const metadata='id,chave_nfe,numero_nfe,receita,uf_favorecida,valor_principal,vencimento,situacao,numero_guia,chave_idempotencia,resposta_resumo';
async function prior(k,uf){const rows=await supabaseRest(TABLE,{query:'?chave_nfe=eq.'+k+'&uf_favorecida=eq.'+uf+'&ambiente=eq.producao&select='+metadata});if(!Array.isArray(rows))fail('Arquivo de guias indisponível.',503);return rows}
async function record(id){const rows=await supabaseRest(TABLE,{query:'?chave_idempotencia=eq.'+encodeURIComponent(id)+'&select='+metadata+'&limit=1'});return rows?.[0]}
async function patch(id,body){if(body.resposta_resumo){const prev=await record(id);if(prev?.resposta_resumo?.perfil_fiscal_v603)body={...body,resposta_resumo:{...body.resposta_resumo,perfil_fiscal_v603:prev.resposta_resumo.perfil_fiscal_v603}};}const rows=await supabaseRest(TABLE,{method:'PATCH',query:'?chave_idempotencia=eq.'+encodeURIComponent(id)+'&situacao=neq.emitida&select=id,situacao,numero_guia',body:{...body,atualizado_em:new Date().toISOString()}});return rows?.[0]}
function existing(x){return {receita:x.receita,estado:x.situacao,arquivo_id:x.id,numero_guia:x.numero_guia,pdf_disponivel:x.situacao==='emitida'}}

// V568: autorização expressa do operador em 09/12/2026, após segunda
// conferência manual no Portal Nacional às 13:13 (guia não localizada).
// Não é comprovação automática de ausência; escopo exclusivo desta NF-e.
const RETOMADA_51309_ID='gnre:producao:PA:d7c3840055ada06524150257e4b70ad7:100102';
const RETOMADA_51309_SUFFIX=':retomada-manual-unica-v568';
function retomadaAptaV568(g,rows,original,segunda,segundaGuia){
 return g.id===RETOMADA_51309_ID&&g.uf==='PA'&&g.r==='100102'&&String(g.num)==='51309'&&g.amount==='21.41'&&
 Array.isArray(rows)&&rows.length===1&&rows[0].chave_idempotencia===g.id&&rows[0].situacao==='resultado_incerto'&&!rows[0].numero_guia&&Number(rows[0].valor_principal)===21.41&&
 original?.estado==='resultado_incerto'&&original.erro_codigo==='TRANSPORTE_INCERTO'&&!original.recibo_retorno_mascarado&&
 original.chave_idempotencia===g.id&&!segunda&&!segundaGuia;
}
async function retomadaDisponivelV568(g,rows,original){
 if(g.id!==RETOMADA_51309_ID)return false;
 const segundaId=g.id+RETOMADA_51309_SUFFIX;
 const [segunda,segundaGuia,recibo]=await Promise.all([repo.buscar(segundaId),record(segundaId),repo.obterReciboParaConsulta(g.id)]);
 return !recibo&&retomadaAptaV568(g,rows,original,segunda,segundaGuia);
}
async function idConsultaV568(id){
 if(id!==RETOMADA_51309_ID)return id;
 const segundo=id+RETOMADA_51309_SUFFIX;
 const [exec,guia]=await Promise.all([repo.buscar(segundo),record(segundo)]);
 return exec||guia?segundo:id;
}

async function prepare(b){const n=b.nfe||{},f=b.fiscal||{},r=S(b.receita),g=build(n,f,r);await config(r,g.uf);const rows=await prior(g.k,g.uf),attempt=await repo.buscar(g.id),retomada=await retomadaDisponivelV568(g,rows,attempt);return {ok:true,retomada_unica:retomada,estado:'conferido',numero_nfe:g.num,uf:g.uf,receita:r,valor:g.amount,hash:g.hash,valor_difal:n.valorDifal,valor_fcp:g.rj?.fecp||n.valorFcp,total_principal:g.rj?.total||(Number(n.valorDifal)+Number(n.valorFcp)).toFixed(2),guias:rows.map(existing),bloqueado:!retomada&&(g.id===RETOMADA_51309_ID||!!attempt||rows.some(x=>x.receita===r||x.receita==='100099'||(g.uf==='RJ'&&x.receita==='100129'))),transmissao:false}}
async function emit(b){const g=build(b.nfe||{},b.fiscal||{},S(b.receita));await config(g.r,g.uf);if(b.hash!==g.hash||b.confirmacao!=='EMITIR_'+g.uf||b.semEmissaoAnterior!==true)fail('Confirme a prévia e a inexistência de guia anterior no Portal GNRE.',400);
 const rows=await prior(g.k,g.uf),original=await repo.buscar(g.id);
 let retomada=false;
 if(g.id===RETOMADA_51309_ID){
  if(b.retomadaUnica!==true||!await retomadaDisponivelV568(g,rows,original))fail('Retomada indisponível ou já utilizada. Preserve a tentativa e consulte; não retransmita.',409);
  retomada=true;g.id+=RETOMADA_51309_SUFFIX;
 }else if(b.retomadaUnica===true||rows.some(x=>x.receita===g.r||x.receita==='100099'||(g.uf==='RJ'&&x.receita==='100129'))||original)fail('Já existe guia ou tentativa para esta receita, ou retomada não autorizada. Consulte; não retransmita.',409);
 const cert=transporte.tls(await credenciais());const reserved=await repo.reservar({chave:g.id,servico:'recepcao',ator:retomada?'portal-PA-retomada-v568':'portal-'+g.uf,lote_sha256:g.hash});if(!reserved.ok)fail('Reserva anterior existente. Não retransmitir.',409);
 // Reserva e registro persistentes antes de qualquer transmissão.
 const saved=await supabaseRest(TABLE,{method:'POST',body:{chave_nfe:g.k,numero_nfe:g.num,uf_favorecida:g.uf,receita:g.r,valor_principal:g.amount,vencimento:g.v,ambiente:'producao',situacao:'pendente',chave_idempotencia:g.id,resposta_resumo:retomada?{origem:'PA_retomada_manual_v568',tentativa_anterior:RETOMADA_51309_ID,conferencia_manual:'2026-12-09T13:13:00-03:00',resultado_conferencia:'nao_localizada',risco_residual_ciente:true}:{origem:g.uf+'_pre_envio',perfil_fiscal_v603:{...(g.uf==='RJ'?{composicao_rj:g.rj,origem_fecp:'base_xml_2pct_confirmado'}:{}),documento:S(b.nfe?.cnpjDestinatario||b.nfe?.cpfDestinatario),consumidorFinal:b.nfe?.consumidorFinal,indIeDest:b.nfe?.indIeDest}}}});if(!Array.isArray(saved)||saved.length!==1)fail('Reserva criada, arquivo não confirmado. Não retransmitir.',503);
 await repo.marcarEnviando(g.id);let resp;
 try{resp=await transporte.soap('recepcao',montarEnvelopeSoap12({servico:'recepcao',xmlDados:g.lote}),cert,45000)}catch(e){const motivo=codigoTransporte(e);await repo.incerto(g.id,{erro_codigo:'TRANSPORTE_INCERTO'}).catch(()=>{});await patch(g.id,{situacao:'resultado_incerto',resposta_resumo:{codigo:'TRANSPORTE_INCERTO',motivo_transporte:motivo}}).catch(()=>{});return {ok:false,estado:'resultado_incerto',codigo:motivo,aviso:'Sem confirmação de recepção. Não retransmitir. Consulte por documento de origem.'}}
 const a=transporte.parseRecepcao(resp);if(!a.ok){if(a.incerto)await repo.incerto(g.id,{erro_codigo:a.codigo}).catch(()=>{});else await repo.falhar(g.id,{http_status:resp.status,categoria:'GNRE_'+a.codigo}).catch(()=>{});await patch(g.id,{situacao:a.incerto?'resultado_incerto':'rejeitada',resposta_resumo:{codigo:a.codigo}}).catch(()=>{});return {ok:false,estado:a.incerto?'resultado_incerto':'rejeitada',codigo:a.codigo,aviso:'Não retransmitir automaticamente.'}}
 try{await repo.concluir(g.id,{http_status:resp.status,categoria:'recebido_producao',recibo_completo:a.recibo,recibo_retorno_mascarado:'****'+a.recibo.slice(-4)})}catch(e){return {ok:false,estado:'recibo_nao_arquivado',aviso:'Recepção não reconciliada. Não retransmitir.'}}
 await patch(g.id,{situacao:'recebida',resposta_resumo:{codigo:'100',recibo_mascarado:'****'+a.recibo.slice(-4)}}).catch(()=>{});
 return {ok:true,estado:'lote_recebido',codigo:'100',aviso:'Consulte o resultado; não retransmitir.'}
}
// V548: recuperar exclusivamente o recibo existente, sem novo envio.
function normalizarCodigo(v){return typeof v==='string'?v.replace(/[\s.-]/g,''):''}
function checksResultado(result,row){
 const g=result.guias?.length===1?result.guias[0]:null;
 const rj=row.uf_favorecida==='RJ'&&row.resposta_resumo?.perfil_fiscal_v603?.composicao_rj;
 return {processamento:result.codigo==='402',guia_individual:result.guia_confirmada===true&&g?.situacao==='0',
  uf:g?.uf===row.uf_favorecida,receita:g?.receita===row.receita,
  principal:rj?!!g&&g.difal_rj===rj.difal&&g.fecp_rj===rj.fecp&&Number(row.valor_principal)===Number(rj.total):g?.valor!=null&&Number(g.valor)===Number(row.valor_principal),
  documento:row.uf_favorecida==='RJ'?g?.documento_origem===row.chave_nfe:[row.chave_nfe,String(Number(row.numero_nfe))].includes(String(g?.documento_origem||'').replace(/^0+(?=\d)/,'')),
  barras:/^\d{44}$/.test(normalizarCodigo(g?.codigo_barras)),linha:/^\d{48}$/.test(normalizarCodigo(g?.linha_digitavel)),
  controle:typeof g?.numero_controle==='string'&&!!g.numero_controle.trim(),pdf:!!g?.pdf_base64};
}
function match(result,row){const g=result.guias?.[0],checks=checksResultado(result,row);return Object.values(checks).every(Boolean)?{...g,codigo_barras:normalizarCodigo(g.codigo_barras),linha_digitavel:normalizarCodigo(g.linha_digitavel)}:null}
async function consultar(b){
 const id=await idConsultaV568(identity(S(b.chave),S(b.receita),S(b.uf)||'SE')),row=await record(id);
 if(!row){const antigos=(await prior(S(b.chave),S(b.uf)||'SE')).filter(x=>x.receita===S(b.receita)&&x.situacao==='emitida');if(antigos.length===1)return {ok:true,...existing(antigos[0])};fail('Nenhuma guia local desta receita. Se houve tentativa, consulte o portal oficial.',404);}
 if(row.situacao==='emitida')return {ok:true,...existing(row)};
 let recibo;try{recibo=await repo.obterReciboParaConsulta(id)}catch(e){return {ok:false,estado:'recibo_indisponivel',aviso:'Recibo arquivado não pôde ser lido. Não retransmitir.'}}
 if(!recibo)return {ok:false,...existing(row),aviso:'Sem recibo confirmado. Não retransmitir.'};
 let r;try{const cert=transporte.tls(await credenciais());r=await transporte.soap('consulta',transporte.envelopeConsulta(recibo),cert)}catch(e){return {ok:false,estado:'consulta_indisponivel',aviso:'Falha no acesso ao resultado oficial. Consulte novamente; não emita.'}}
 if(r.status!==200)return {ok:false,estado:'consulta_http_erro',http_status:r.status,aviso:'Não retransmitir.'};
 let result;try{result=interpretarRetorno(r.xml,recibo,{ambienteEsperado:'1'})}catch(e){return {ok:false,estado:'retorno_nao_interpretado',aviso:'Retorno oficial não pôde ser interpretado. Não retransmitir.'}}
 const g=match(result,row);
 if(!g){
  const verificacoes=checksResultado(result,row),diagnostico={...(result.diagnostico||{}),verificacoes,situacao_guia:result.guias?.length===1?result.guias[0].situacao:null,motivos:(result.guias||[]).flatMap(x=>(x.rejeicoes||[]).map(y=>String(y.codigo||''))).filter(x=>/^\d{1,5}$/.test(x)).slice(0,10)};
  const aviso=['400','401'].includes(result.codigo)?'Lote ainda em processamento. Consulte novamente; não retransmitir.':result.codigo==='403'?'Lote com pendências. Confira os códigos oficiais; não retransmitir.':'Guia/PDF ainda não confirmados. Confira o diagnóstico; não retransmitir.';
  await patch(id,{resposta_resumo:{codigo:'100',recibo_mascarado:'****'+recibo.slice(-4),ultima_consulta:{codigo:result.codigo||null,estado:result.estado,diagnostico,em:new Date().toISOString()}}}).catch(()=>{});
  return {ok:false,estado:result.estado,codigo:result.codigo,diagnostico,aviso};
 }
 const pdf=Buffer.from(g.pdf_base64,'base64');if(pdf.length<20||pdf.length>2200000||pdf.subarray(0,5).toString('ascii')!=='%PDF-')fail('PDF não confirmado. Não retransmitir.');
 let saved;try{saved=await patch(id,{situacao:'emitida',numero_guia:g.numero_controle,linha_digitavel:g.linha_digitavel,codigo_barras:g.codigo_barras,pdf_base64:g.pdf_base64,resposta_resumo:{codigo:'402',origem:'resultado_oficial_'+row.uf_favorecida,recibo_mascarado:'****'+recibo.slice(-4)}})}catch(e){return {ok:false,estado:'pdf_arquivo_nao_confirmado',codigo:'402',aviso:'Guia retornou, mas o arquivo não foi confirmado. Consulte novamente; não retransmitir.'}}
 if(!saved){const latest=await record(id);if(latest?.situacao==='emitida')return {ok:true,...existing(latest)};fail('Guia retornou sem confirmação de arquivo. Não retransmitir.',503)}
 return {ok:true,estado:'emitida',arquivo_id:saved.id,numero_guia:g.numero_controle,pdf_disponivel:true,aviso:'Guia oficial recuperada; pagamento não confirmado.'}
}

function codigoTransporte(e){const c=String(e?.code||'');return /^(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|RESPOSTA_GRANDE|CERT_HAS_EXPIRED|UNABLE_TO_VERIFY_LEAF_SIGNATURE)$/.test(c)?c:'TRANSPORTE_INCERTO'}
function tokenConsulta(id,recibo){const c=criptografar({tipo:'gnre-consulta-documento-v567',id,recibo,exp:Date.now()+15*60000});return c.payload+'.'+c.iv+'.'+c.tag}
function lerTokenConsulta(token,id){try{if(typeof token!=='string'||token.length>2048)throw Error();const partes=token.split('.');if(partes.length!==3)throw Error();const [payload,iv,tag]=partes;const d=descriptografar({payload_criptografado:payload,iv,auth_tag:tag});if(d.tipo!=='gnre-consulta-documento-v567'||d.id!==id||!Number.isFinite(d.exp)||d.exp<Date.now()||!/^(?:\d{10}|\d{14})$/.test(d.recibo))throw Error();return d.recibo}catch{fail('Consulta documental expirada ou inválida. Inicie nova consulta, sem emitir.',400)}}
function resultadoDocumentalV567(xml,row,recibo){
 const ret=transporte.obterRetornoXml(xml,'TResultLote_GNRE');if(!ret)return {ok:false,estado:'retorno_nao_reconhecido',aviso:'Sem conclusão. Não retransmitir.'};
 const codigo=textoTag(textoTag(ret,'situacaoProcess')||'','codigo'),ambiente=textoTag(ret,'ambiente'),numeroRecibo=textoTag(ret,'numeroRecibo');
 if(ambiente!=='1'||(numeroRecibo&&numeroRecibo!==recibo))return {ok:false,estado:'retorno_nao_confirmado',aviso:'Ambiente ou recibo divergente. Não retransmitir.'};
 if(['400','401'].includes(codigo))return {ok:true,estado:'consulta_documental_processando',codigo,aviso:'Consulte o resultado novamente, sem emitir.'};
 const raw=transporte.obterRetornoXml(ret,'resultado')||'';
 const decoded=raw.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
 const guias=blocos(decoded,'guia').slice(0,50).map(g=>transporte.inspecionarGuiaConsulta(g,row.chave_nfe,String(row.numero_nfe)));
 const candidatas=guias.filter(g=>g.documento_origem_confere&&g.uf===row.uf_favorecida&&g.receita===row.receita&&g.situacao_guia==='0'&&g.valor_principal!==null&&Number(g.valor_principal.replace(',','.'))===Number(row.resposta_resumo?.perfil_fiscal_v603?.composicao_rj?.difal||row.valor_principal));
 const motivos=[...new Set(guias.flatMap(g=>g.codigos_rejeicao||[]))];
 const localizada=codigo==='402'&&candidatas.length>0;
 return {ok:true,estado:localizada?'guia_correspondente_localizada':'consulta_documental_inconclusiva',codigo,guias_retornadas:guias.length,correspondentes:candidatas.length,motivos,aviso:localizada?'Possível guia correspondente localizada. Confirme o PDF oficial; não retransmita.':'Nenhuma guia correspondente confirmada por esta consulta. Isso não prova ausência de emissão. Não retransmitir.'};
}
async function consultarDocumentoV567(b){
 const id=await idConsultaV568(identity(S(b.chave),S(b.receita),S(b.uf))),row=await record(id);
 if(!row||row.situacao!=='resultado_incerto')fail('Consulta documental disponível apenas para uma tentativa local de resultado incerto.',409);
 const attempt=await repo.buscar(id);if(attempt?.estado!=='resultado_incerto')fail('Tentativa incerta não confirmada.',409);
 const tipo=b.modo==='documento_iniciar'?'iniciar':'resultado',recibo=tipo==='resultado'?lerTokenConsulta(b.token,id):null;
 const cert=transporte.tls(await credenciais());let resp;
 try{resp=await transporte.solicitarConsultaGuia(tipo,transporte.corpoConsultaGuia(tipo,recibo,row.uf_favorecida,String(row.numero_nfe)),cert)}catch(e){return {ok:false,estado:'consulta_sem_resposta',codigo:codigoTransporte(e),aviso:'Somente consulta. Nenhuma nova guia transmitida. Não retransmitir.'}}
 if(resp.status!==200)return {ok:false,estado:'consulta_http_erro',http_status:resp.status,aviso:'Sem conclusão documental. Não retransmitir.'};
 if(tipo==='resultado')return resultadoDocumentalV567(resp.xml,row,recibo);
 const ret=transporte.obterRetornoXml(resp.xml,'TRetLote_GNRE'),cod=textoTag(textoTag(ret,'situacaoRecepcao')||'','codigo'),num=textoTag(textoTag(ret,'recibo')||'','numero');
 if(textoTag(ret,'ambiente')!=='1'||cod!=='100'||!/^(?:\d{10}|\d{14})$/.test(num||''))return {ok:false,estado:'consulta_documental_nao_confirmada',codigo:cod,aviso:'Consulta não recebida ou sem recibo válido. Não retransmitir.'};
 return {ok:true,estado:'consulta_documental_recebida',codigo:'100',token:tokenConsulta(id,num),aviso:'Somente consulta de guia existente. Clique em Ver resultado documental. Não retransmitir.'};
}

module.exports=async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='POST')return json(res,405,{ok:false,erro:'Método inválido'});if(!portal.sameOrigin(req))return json(res,403,{ok:false,erro:'Origem inválida'});const u=portal.session(req);if(!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária'});if(!exigirAdmin(req,res))return;if(process.env.VERCEL_ENV!=='production'||process.env.GNRE_PRODUCAO_HABILITACAO_CONFIRMADA!=='1')return json(res,403,{ok:false,erro:'Produção GNRE não habilitada'});try{const b=req.body||{};if(JSON.stringify(b).length>35000)fail('Dados excessivos',413);const out=b.modo==='preparar'?await prepare(b):b.modo==='emitir'?await emit(b):b.modo==='consultar'?await consultar(b):['documento_iniciar','documento_resultado'].includes(b.modo)?await consultarDocumentoV567(b):fail('Modo inválido',400);return json(res,200,out)}catch(e){return json(res,e.public?e.status:503,{ok:false,erro:e.public?e.message:'Operação não confirmada. Consulte antes de qualquer novo envio.'})}};
module.exports._test={validKey,identity,confirmed,build,match,supported,checksResultado,codigoTransporte,resultadoDocumentalV567,retomadaAptaV568};
