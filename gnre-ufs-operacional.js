/* GNRE V534 - Painel de MG e auditoria por UF. Nao emite guias. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const UF='AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');
const RECEITAS=['100099','100102','100129'];
const tag=(el,n)=>el?.getElementsByTagName(n)?.[0]?.textContent?.trim()||'';
let chave=null,parar=false,ocupado=false;
async function autorizar(){
 if(!chave&&typeof obterChaveIntegracoesCotacao==='function')chave=await obterChaveIntegracoesCotacao();
 if(!chave)throw Error('Autorizacao administrativa necessaria.');
 return chave;
}
async function chamar(acao,dados,arquivo=false){
 const cab={'x-integrations-admin-key':await autorizar()};
 if(dados)cab['Content-Type']='application/json';
 const resp=await fetch('/api/integracoes?action='+acao,{
  method:arquivo?'GET':'POST',cache:'no-store',headers:cab,
  body:arquivo?undefined:JSON.stringify(dados||{})
 });
 if(resp.status===401){chave=null;throw Error('Autorizacao expirada; reautorize no portal.');}
 if(resp.status===403){const j=await resp.json().catch(()=>({}));throw Error('Acesso GNRE negado (HTTP 403): '+(j.erro||'verifique a sessão financeira e a autorização administrativa.'));}
 if(arquivo){
  if(!resp.ok)throw Error('PDF indisponivel: HTTP '+resp.status);
  const blob=await resp.blob();if(blob.type!=='application/pdf'||blob.size<500)throw Error('PDF invalido');
  return blob;
 }
 return {status:resp.status,dados:await resp.json().catch(()=>({ok:false,erro:'Resposta inesperada'}))};
}

function criarSe(p){
 const section=document.createElement('section');section.style.cssText='margin:0 0 14px;padding:14px;border:1px solid #bdaee0;border-radius:10px;background:#faf8ff';
 section.innerHTML='<h3 style="color:#51479b;margin:0">GNRE de produção — identificação automática da UF</h3><p>Importe a NF-e autorizada. RJ — DIFAL 100102 por operação, DIFAL e FECP na mesma guia. PA e MG: DIFAL 100102 (guias reais anteriores arquivadas). SE: DIFAL 100102 e FCP 100129 (validação operacional, emissão real ainda a confirmar). A UF é identificada pelo XML; confira a obrigação e o vencimento legal.</p><label>XML NF-e <input type="file" id="gsexml" accept=".xml,text/xml"></label><div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0"><label>UF identificada <input id="gseuf" readonly value="Importe o XML"></label><label>Receita <select id="gser"><option value="">Selecione uma receita para consulta</option><option value="100102">100102 — DIFAL</option><option value="100129">100129 — FCP</option><option value="100099">100099 — ICMS-ST (ConfigUF/conferência)</option></select></label><label>Vencimento legal <input id="gsev" type="date"></label><label>Pagamento <input id="gsep" type="date"></label></div><div id="painelRj640" hidden style="padding:12px;background:#fff4d7;color:#634500;border-radius:10px"><strong>RJ • Guia única 100102</strong><div id="resumoRj642" style="margin:8px 0;white-space:pre-wrap"></div><label><input type="checkbox" style="width:auto" id="fecpRj640"> Confirmei a base, a alíquota de 2% e o valor do FECP para esta operação.</label></div><label style="display:block"><input id="gseok" type="checkbox"> Confirmo obrigação fiscal e vencimento legal</label><label style="display:block"><input id="gseat" type="checkbox"> Ciente dos encargos em caso de atraso</label><label style="display:block"><input id="gseno" type="checkbox"> Conferi que não existe guia anterior desta receita no Portal GNRE</label><div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0"><button type="button" class="buscar" id="gseconf">Atualizar ConfigUF da receita</button><button type="button" class="buscar" id="gseprep">Conferir e preparar</button><button type="button" class="btn verde" id="gseemit" disabled>Emitir GNRE real</button><button type="button" class="buscar" id="gseconsult">Consultar guia / recuperar PDF</button><button type="button" class="buscar" id="gsedoc">Consultar por documento (sem emitir)</button><button type="button" class="buscar" id="gsedocresultado" disabled>Ver resultado documental</button><button type="button" class="buscar" id="gsepdf" disabled>Visualizar PDF oficial</button><button type="button" class="buscar" id="gsedupla" disabled>Preparar e emitir duas guias</button><button type="button" class="buscar" id="gsepdfduplo" disabled>Visualizar PDF das duas guias</button></div><progress id="gseprogress" hidden style="width:100%;margin:6px 0"></progress><div id="gseContador608" hidden></div><div id="gseMg605" hidden></div><div id="gsepreview" style="white-space:pre-wrap;padding:8px 0;font-weight:600"></div><div id="gseout" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere"></div><dialog id="gsedialog" style="width:min(1000px,95vw);height:90vh;border:1px solid #bdaee0;border-radius:12px"><button id="gseclose" type="button">Fechar ×</button><iframe title="GNRE oficial" id="gseframe" style="width:100%;height:90%;border:0"></iframe></dialog>';
 p.insertBefore(section,p.children[2]||null);
 $('gsep').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 let pre=null,arquivo=null,locked=false,url=null,detected=null,seq=0,xmlEtiqueta=null,abrindoEtiqueta=false,tokenDoc=null;
 const out=t=>{$('gseout').textContent=t},buttons=()=>{const fiscal=detected?GnreFiscalV603.classificar(detected):null;for(const k of ['gsedupla','gsepdfduplo'])$(k).hidden=detected?.ufDestino==='RJ';$('painelRj640').hidden=detected?.ufDestino!=='RJ'||!GnreFiscalV603.propostaRJ(detected);$('fecpRj640').disabled=locked;$('gsedupla').disabled=locked||!fiscal||detected.ufDestino!=='SE'||fiscal.pendente||fiscal.receitas.length!==2||!fiscal.receitas.every(x=>x.habilitada);$('gsepdfduplo').disabled=locked||!detected;for(const id of ['gseconf','gseprep','gseemit','gseconsult','gsedoc','gsedocresultado','gsepdf']){const b=$(id);b.disabled=locked||!detected||!['MG','PA','SE','RJ'].includes(detected.ufDestino)||(['gseconf','gseconsult','gsedoc'].includes(id)&&!$('gser').value)||(['gseconsult','gsedoc'].includes(id)&&detected.ufDestino==='MG'&&$('gser').value!=='100102')||(id==='gseemit'&&(!pre||!$('gseno').checked||!fiscal?.receitas.some(x=>x.receita===pre.receita&&x.habilitada)))||(id==='gseprep'&&!fiscal?.receitas.some(x=>x.receita===$('gser').value&&x.habilitada))||(id==='gsepdf'&&!arquivo)||(id==='gsedocresultado'&&!tokenDoc);b.style.opacity=b.disabled?'.45':'1';b.style.cursor=b.disabled?'not-allowed':'pointer'}for(const id of ['gsexml','gser','gsev','gsep','gseok','gseat','gseno'])$(id).disabled=locked||(!!fiscal?.dispensa&&id!=='gsexml');$('gseprogress').hidden=!locked;const b=$('gseEtiquetaFecharV546');if(b)b.disabled=locked||abrindoEtiqueta};
 function reset(){pre=null;arquivo=null;tokenDoc=null;buttons()}
 function limparMg605(){for(const id of ['gseMg605','gseContador608']){const h=$(id);h.hidden=true;h.replaceChildren()}}
 function mostrarPlanilha608(n){
  const h=$('gseContador608');h.hidden=true;h.replaceChildren();if(n.consumidorFinal==='0'||GnreFiscalV603.propostaRJ(n))return;
  if(n.ufOrigem!=='GO'||n.ufDestino==='GO'||n.statusAutorizacao!=='100'||n.chave!==n.chaveProtocolo||n.ambienteNfe!=='1'||n.ambienteProtocolo!=='1'||n.tipoOperacao!=='1'||n.destinoOperacao!=='2'||n.finalidade!=='1')return;
  const base=/^\d+\.\d{2}$/.test(n.valorProdutos||'')?Number(n.valorProdutos):null;if(!base)return;
  h.hidden=false;h.style.cssText='padding:12px;border:1px solid #bdaee0;border-radius:8px;background:white;margin:10px 0';
  const title=document.createElement('strong');title.textContent='Estimativa — planilha do contador (DIFAL + FCP)';h.append(title);
  const select=document.createElement('select');for(const [v,t] of [['','Selecione a aba'],['nacional','Nacional'],['nacionalizado','Nacionalizado']]){const o=document.createElement('option');o.value=v;o.textContent=t;select.append(o)}
  if(n.itens?.length&&n.itens.every(i=>i.origem==='0'))select.value='nacional';
  const label=document.createElement('label');label.textContent='Aba da planilha: ';label.append(select);h.append(label);
  const out=document.createElement('p');out.style.whiteSpace='pre-wrap';out.setAttribute('role','status');h.append(out);
  const render=()=>{const r=GnreFiscalV603.calcularPlanilhaContador(base,n.ufDestino,select.value);const fmt=v=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});out.textContent=r?'Valor dos produtos (XML vProd): '+fmt(r.base)+'\nDIFAL ('+r.interna+'% − '+r.inter+'%): '+fmt(r.difal)+'\nFCP ('+r.fcpPct+'%): '+fmt(r.fcp)+'\nTotal estimado: '+fmt(r.total)+'\n'+(n.consumidorFinal!=='1'||n.indIeDest!=='9'?'Atenção: XML não caracteriza consumidor final não contribuinte. Confirme com o contador se este método se aplica à operação. ':'Conferir valores oficiais da XML, legislação e obrigação. ')+'A planilha não autoriza emissão e suas taxas podem estar desatualizadas.':'Selecione a aba indicada pelo contador.'};select.onchange=render;render()
 }
 function mostrarMg605(n){
  limparMg605();const fiscal612=GnreFiscalV603.classificar(n);if(fiscal612.dispensa){
   const h=$('gseContador608');h.hidden=false;h.style.cssText='padding:12px;border:1px solid #8eb8a1;border-radius:8px;background:#f2faf5;margin:10px 0;color:#17643b';
   const t=document.createElement('strong');t.textContent='Sofisticatto • GNRE dispensada nesta nota • R$ 0,00';const p=document.createElement('p');p.textContent=fiscal612.dispensa.motivo+' '+fiscal612.dispensa.fonte+' em '+fiscal612.dispensa.data.split('-').reverse().join('/')+' às '+fiscal612.dispensa.hora+'. Válido somente para esta NF-e; não é isenção geral nem altera ICMS próprio.';h.append(t,p);if(!fiscal612.dispensa.destinatario)return;
  }else mostrarPlanilha608(n);const itens=GnreFiscalV603.perfilMg(n);if(!itens?.length)return;
  const host=$('gseMg605');host.hidden=false;
  const catKey='gnre:catalogo:MG:v607:'+String(n.cnpjEmitente||'');
  let catalogo=null,catErro='';try{const raw=localStorage.getItem(catKey);if(raw)catalogo=GnreFiscalV603.validarCatalogoMg(JSON.parse(raw))}catch(e){catErro='Catálogo local inválido ou indisponível.'}
  const sugestoes=catalogo?GnreFiscalV603.aplicarCatalogoMg(n,catalogo):GnreFiscalV603.sugerirMg(n);
  const previa=GnreFiscalV603.previaDestinatarioMg(n,sugestoes);
  if(previa){
   const box=document.createElement('div');
   box.style.cssText='background:#fff;border:1px solid #cdc7e7;border-radius:10px;padding:14px;overflow-wrap:anywhere;color:#302951;line-height:1.5';
   const add=(parent,tag,value)=>{const el=document.createElement(tag);el.textContent=value;parent.append(el);return el};
   const br=v=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
   add(box,'strong','Destinatário em MG • '+(previa.completa?'Simulação pelo catálogo':'Conferência necessária'));
   add(box,'p',itens.filter(i=>i.cestReferencia).length+' de '+itens.length+' itens com referência por NCM • '+itens.filter(i=>!i.cest).length+' sem CEST • '+previa.quantidade+(previa.quantidade===1?' calculado':' calculados'));
   add(box,'strong',previa.quantidade?(previa.completa?'Estimativa':'Subtotal parcial')+' • ST '+br(previa.st)+' • FEM '+br(previa.fem):'Valor a determinar');
   add(box,'p','Confirmar regime, prazo e eventual FEM junto à SEF/MG. Nenhuma guia liberada por esta análise.');
   const d=add(box,'details','');
   add(d,'summary','Conferir produtos e fontes');
   add(d,'p','Anexo VII • capítulo 20. Triagem local por NCM, descrição e CEST. Referências não confirmam incidência. Prévia automática para PMPF ou preço sugerido com regra compatível no catálogo local.');
   previa.linhas.forEach((l,j)=>{
    const i=itens[j],row=add(d,'div','');
    row.style.cssText='border-top:1px solid #ddd;padding:8px 0';
    add(row,'strong',i.item+' · '+i.descricao);
    add(row,'div','NCM '+i.ncm+' • CEST no XML '+(i.cest||'ausente')+' • Referência '+(i.cestReferencia||'pendente'));
    if(l.cestCatalogo)add(row,'div','CEST do catálogo revisado '+l.cestCatalogo+' • ausente no XML. Conferir o documento.');
    add(row,'div',l.motivo||('Base '+br(l.base)+' • ST '+br(l.st)+' • FEM '+br(l.fem)+' • '+l.fonte));
   });
   const link=add(d,'a','Conferir receitas estaduais na SEF/MG');
   link.href='https://www.fazenda.mg.gov.br/empresas/impostos/icms/tabela.html';link.target='_blank';link.rel='noopener noreferrer';
   host.append(box);
   if(window.montarRevisaoMg)window.montarRevisaoMg({box,add,itens,n,catalogo,catKey,previa,atualizar:()=>{if(detected===n)mostrarMg605(n)}});
  }
  const wrap=document.createElement('details');wrap.open=false;wrap.style.cssText='border:1px solid #c9bddf;padding:12px;border-radius:9px;margin:10px 0;background:white';
  const summary=document.createElement('summary');summary.textContent='MG — memória de cálculo ST e FEM (simulação, sem emissão)';wrap.append(summary);
  const p=document.createElement('p');p.textContent='Responsabilidade em regra do destinatário. Confirme exceções/regime e consulte PMPF ou preço sugerido antes de MVA. Valores desta simulação não são enviados à GNRE nem à cotação como tributo confirmado.';wrap.append(p);const aviso=document.createElement('p');aviso.style.cssText='padding:8px;background:#f2effa;border-radius:6px';aviso.textContent='Rascunho automático: '+sugestoes.filter(x=>x.modo).length+' de '+itens.length+' itens com referência para cenário MVA. '+sugestoes.filter(x=>x.pendencia).map(x=>'Item '+x.item+': '+x.pendencia).join(' ')+' PMPF/preço sugerido, carga efetiva, crédito, frete não informado e regime ainda exigem confirmação. Não é cálculo oficial.';wrap.append(aviso);
  const refs=document.createElement('p');for(const [txt,url] of [['RICMS/MG — arts. 15, 20 e 23','https://www.fazenda.mg.gov.br/empresas/legislacao_tributaria/ricms_2023_seco/anexovii2023_2.html'],['Art. 159-A','https://www.fazenda.mg.gov.br/empresas/legislacao_tributaria/ricms_2023_seco/anexovii2023_3.html'],['PMPF SAIF 91/2026','https://www.fazenda.mg.gov.br/empresas/legislacao_tributaria/portarias/2026/port_saif091_2026.html']]){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=txt;refs.append(a,document.createTextNode(' | '))}wrap.append(refs);
  const result=document.createElement('pre');result.style.cssText='white-space:pre-wrap;font:inherit;overflow-wrap:anywhere';result.setAttribute('role','status');
  const catBox=document.createElement('details');const catHead=document.createElement('summary');catHead.textContent='Catálogo fiscal reutilizável — '+sugestoes.filter(x=>x.catalogo).length+'/'+itens.length+' correspondências';catBox.append(catHead);
  const catText=document.createElement('p');catText.textContent=catErro||'Importe uma vez o catálogo de produtos revisado pelo fiscal (JSON). O portal cruza código, NCM, descrição, unidade, GTIN quando disponível e vigência. PMPF por embalagem e preço sugerido são multiplicados pela quantidade. Para mercadoria nacional com PMPF aplicável, o limiar de 68% seleciona o cenário MVA. Os dados ficam somente neste navegador; não constituem validação fiscal oficial.';catBox.append(catText);
  const catStatus=document.createElement('p');catStatus.setAttribute('role','status');const catInput=document.createElement('input');catInput.type='file';catInput.accept='.json,application/json';catInput.onchange=async()=>{try{const file=catInput.files?.[0];if(!file||file.size>2000000)throw Error('Arquivo JSON de até 2 MB.');const data=GnreFiscalV603.validarCatalogoMg(JSON.parse(await file.text()));if(detected!==n)return;localStorage.setItem(catKey,JSON.stringify(data));mostrarMg605(n)}catch(e){catStatus.textContent=e.message}};catBox.append(catInput);
  const model=document.createElement('button');model.type='button';model.textContent='Baixar modelo com produtos da NF';model.className='buscar';model.onclick=()=>{const data={versao:1,uf:'MG',produtos:itens.map(i=>({codigo:i.codigo,gtin:i.gtin,ncm:i.ncm,descricao:i.descricao,unidade:i.unidade,cest:'',marca:'',fonte:'',inicio:'2026-08-11',fim:'2026-12-31',modo:'',precoUnidade:null,freteIncluido:null,semPmpfPreco:false,interna:null,fem:null,mva:null,carga:null}))};const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='catalogo-fiscal-MG-modelo.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};catBox.append(model);
  const del=document.createElement('button');del.type='button';del.textContent='Remover catálogo deste navegador';del.className='buscar';del.onclick=()=>{if(!confirm('Remover o catálogo fiscal local?'))return;try{localStorage.removeItem(catKey);mostrarMg605(n)}catch(e){catStatus.textContent=e.message}};catBox.append(del,catStatus);wrap.append(catBox);
  const fields=[];function field(parent,label,type,initial,choices){const l=document.createElement('label');l.style.cssText='display:flex;flex-direction:column;gap:3px;min-width:115px;font-size:12px';l.append(document.createTextNode(label));const e=document.createElement(choices?'select':'input');if(choices){for(const [v,t] of choices){const opt=document.createElement('option');opt.value=v;opt.textContent=t;e.append(opt)}}else{e.type=type;if(type==='number'){e.step='0.01';e.min='0';e.style.width='115px'}}if(type==='checkbox')e.checked=!!initial;else e.value=initial??'';e.addEventListener('input',()=>{result.textContent='Dados alterados; recalcule.'});l.append(e);parent.append(l);return e}
  const detalhes=document.createElement('details');const ds=document.createElement('summary');ds.textContent='Ver ou editar memória por produto ('+itens.length+')';detalhes.append(ds);
  for(const i of itens){const sug=sugestoes.find(x=>x.item===i.item);
   const card=document.createElement('div');card.style.cssText='border-top:1px solid #ddd;padding:10px 0';
   const h=document.createElement('strong');h.textContent='Item '+i.item+' — '+i.descricao;card.append(h);
   const info=document.createElement('p');info.style.fontSize='12px';info.textContent='Código '+i.codigo+' | GTIN '+(i.gtin||'não informado')+' | NCM '+i.ncm+' | CEST referência '+(i.cestReferencia||'não mapeado')+' | ICMS próprio XML '+(i.icmsProprio||'não informado')+' | valor produto '+i.valor+(i.divergencia?' | NCM solar divergente: revisar XML.':'')+(sug?.catalogo?' | Catálogo: '+sug.catalogo.marca+' / CEST '+sug.catalogo.cest+' / '+sug.catalogo.fonte:'');card.append(info);
   const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:8px';card.append(row);
   const modo=field(row,'Modalidade da base','', sug?.modo||'',[['','Confirmar'],['pmpf','PMPF'],['sugerido','Preço sugerido'],['mva','MVA'],['excluido','Sem ST (confirmado)']]);
   const base=field(row,'Base total do item (R$)','number',sug?.base||'');
   const icms=field(row,'ICMS dedutível (R$)','number',i.icmsProprio);
   const interna=field(row,'Alíquota interna (%)','number',sug?.interna??i.internaReferencia);
   const fem=field(row,'FEM (%)','', sug?.fem||'',[['','Confirmar'],['0','0 — não incide'],['2','2 — incide']]);
   const extra=document.createElement('div');extra.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:8px';extra.hidden=true;card.append(extra);
   const mva=field(extra,'MVA original (%)','number',sug?.mva??i.mvaReferencia),inter=field(extra,'Interestadual (%)','number',i.aliquotaInter),carga=field(extra,'Carga interna p/ ajuste (%)','number',sug?.carga||''),semPmpf=field(extra,'PMPF/preço não aplicáveis','checkbox',false),ajuste=field(extra,'Aplicar ajuste MVA','checkbox',true);
   modo.addEventListener('change',()=>{extra.hidden=modo.value!=='mva';extra.style.display=extra.hidden?'none':'flex'});extra.hidden=modo.value!=='mva';extra.style.display=extra.hidden?'none':'flex';
   fields.push({item:i.item,modo,base,icms,interna,fem,mva,inter,carga,semPmpf,ajuste});detalhes.append(card)
  }
  const batch=field(wrap,'Para SIMULAÇÃO: conferi modalidade de base (incluindo regras PMPF/preço/MVA), regime, responsabilidade, frete, carga, crédito e FEM.','checkbox',false);
  batch.addEventListener('change',()=>{for(const x of fields)if(x.modo.value==='mva')x.semPmpf.checked=batch.checked;result.textContent='Hipótese alterada; recalcule.'});
  wrap.append(detalhes);const c=batch;
  const btn=document.createElement('button');btn.type='button';btn.className='buscar';btn.textContent='Calcular simulação ST/FEM';btn.onclick=()=>{try{const rows=fields.map(x=>({item:x.item,modo:x.modo.value,base:x.base.value,icms:x.icms.value,interna:x.interna.value,fem:x.fem.value,mva:x.mva.value,inter:x.inter.value,carga:x.carga.value,semPmpf:x.semPmpf.checked,ajuste:x.ajuste.checked}));const r=GnreFiscalV603.simularParcialMg(n,rows,c.checked),fmt=v=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});result.textContent='SIMULAÇÃO '+(r.completo?'COMPLETA':'PARCIAL')+' — não pagável ('+r.itens.length+'/'+itens.length+' itens)\n'+r.itens.map(x=>'Item '+x.item+' | BC '+fmt(x.base)+' | ST '+fmt(x.st)+' | FEM '+fmt(x.fem)+(x.mvaAjustada===null?'':' | MVA '+x.mvaAjustada.toFixed(2)+'%')).join('\n')+'\n'+(r.completo?'Total estimado':'Subtotal parcial — NÃO é o total da NF-e')+' | ST: '+fmt(r.st)+' | FEM: '+fmt(r.fem)+' | Soma: '+fmt(r.st+r.fem)+'\n'+r.pendencias.map(x=>'PENDENTE item '+x.item+': '+x.motivo).join('\n')+'\nEmissão real permanece bloqueada.'}catch(e){result.textContent=e.message}};wrap.append(btn,result);host.append(wrap)
 }
 for(const id of ['fecpRj640','gser','gsev','gsep','gseok','gseat'])$(id).addEventListener('change',()=>{reset();out(detected&&GnreFiscalV603.classificar(detected).receitas.some(x=>x.receita===$('gser').value&&x.habilitada)?'Clique em Conferir e preparar.':'Receita não liberada para emissão. Somente conferência/consulta.');});$('gseno').onchange=buttons;
async function identificarXml(){const ticket=++seq;detected=null;$('fecpRj640').checked=false;$('gsev').value='';limparMg605();for(const id of ['gseok','gseat','gseno'])$(id).checked=false;$('gser').value='';reset();$('gsepreview').textContent='';$('gseuf').value='Lendo XML…';out('Identificando UF e tributos…');try{const n=await getNfe();if(ticket!==seq)return;detected=n;mostrarMg605(n);$('gseuf').value=n.ufDestino||'Não localizada';const fiscal=GnreFiscalV603.classificar(n),rj=GnreFiscalV603.propostaRJ(n),br=v=>v.replace('.',',');$('resumoRj642').textContent=rj?'DIFAL da NF-e R$ '+br(rj.difal)+' • Base do FECP R$ '+br(rj.base)+'\nFECP calculado (2%) R$ '+br(rj.fecp)+' • Total principal R$ '+br(rj.total)+'\nO XML traz FECP zero nos itens. O cálculo acima é para a guia e não altera a nota.':'';$('gser').querySelector('[value="100129"]').disabled=!['MG','SE'].includes(n.ufDestino);$('gser').querySelector('[value="100099"]').disabled=n.ufDestino!=='MG';$('gser').querySelector('[value="100102"]').disabled=n.consumidorFinal==='0';$('gser').value=fiscal.receitas.find(x=>x.habilitada)?.receita||'';if(fiscal.dispensa)for(const opt of $('gser').options)if(opt.value)opt.disabled=true;$('gsepreview').textContent='NF-e '+n.numero+' | '+n.ufOrigem+' → '+n.ufDestino+' | DIFAL R$ '+(n.difalAusente?'não informado':n.valorDifal).replace('.',',')+' | FCP do XML R$ '+(n.fcpAusente&&GnreFiscalV603.difalRJ(n)?'0,00 nos itens (total ausente)':n.fcpAusente?'não informado':n.valorFcp).replace('.',',')+'\n'+(rj&&fiscal.receitas.some(x=>x.habilitada)?'Guia única 100102 • Principal R$ '+br(rj.total):fiscal.receitas.map(x=>x.receita+' R$ '+(x.centavos/100).toFixed(2)+(x.habilitada?'':' (conferência)')).join(' | ')||'Nenhuma receita positiva identificada')+'\n'+fiscal.avisos.filter(a=>!a.startsWith('Item ')||$('gseMg605').hidden).join('\n');out(fiscal.dispensa?'Prestacon confirmou a dispensa da Sofisticatto para esta NF-e.':!fiscal.receitas.some(x=>x.habilitada)?'Nenhuma receita liberada. Confira o enquadramento fiscal antes de emitir.':['MG','PA','SE','RJ'].includes(n.ufDestino)?(n.ufDestino==='MG'&&Number(n.valorFcp)>0?'DIFAL MG disponível; FCP MG exige conferência fiscal separada na área abaixo.':(n.ufDestino==='PA'&&Number(n.valorFcp)>0?'PA com FCP positivo: emissão bloqueada até conferência fiscal.':'UF reconhecida. Confira datas e clique em Conferir e preparar.')):'UF ainda não habilitada para emissão neste painel.');}catch(e){if(ticket===seq){$('gseuf').value='XML inválido';out(e.message)}}finally{if(ticket===seq)buttons()}}
 $('gsexml').onchange=()=>{xmlEtiqueta=null;return identificarXml()};
 window.gnreReceberXmlEtiquetaV542=async(file,expected)=>{if(locked)throw Error('Aguarde a operação GNRE atual.');$('gsexml').value='';xmlEtiqueta=file; $('gsev').value='';$('gsep').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});for(const id of ['gseok','gseat','gseno'])$(id).checked=false;await identificarXml();if(!detected||detected.chave!==expected||detected.chaveProtocolo!==expected||detected.statusAutorizacao!=='100'||detected.ambienteNfe!=='1'||detected.ambienteProtocolo!=='1'){xmlEtiqueta=null;detected=null;reset();$('gseuf').value='XML não confirmado';throw Error('XML não corresponde à NF-e autorizada de produção da etiqueta.');}if(!$('gseEtiquetaDialogV546')?.open)section.scrollIntoView({block:'start'});return detected.ufDestino;};
 // V546: a mesma instância do emissor oficial é hospedada em um diálogo.
 // Não clona controles, não altera a aba de etiquetas e não transmite ao abrir.
 const dlg=document.createElement('dialog');dlg.id='gseEtiquetaDialogV546';
 dlg.setAttribute('aria-label','Emissão de GNRE pela etiqueta');
 dlg.style.cssText='width:min(900px,95vw);max-width:95vw;max-height:90vh;overflow:auto;box-sizing:border-box;padding:18px;border:1px solid #bdaee0;border-radius:15px;background:white;color:#292444';
 const head=document.createElement('div');head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px';
 const title=document.createElement('h2');title.textContent='GNRE da etiqueta';title.style.cssText='margin:0;color:#51479b;font-size:21px';
 const close=document.createElement('button');close.type='button';close.id='gseEtiquetaFecharV546';close.className='btn azul';close.textContent='Voltar à etiqueta ×';head.append(title,close);
 const src=document.createElement('p');src.style.cssText='font-size:13px;color:#51479b;overflow-wrap:anywhere';
 const host=document.createElement('div');dlg.append(head,src,host);document.body.appendChild(dlg);
 const marker=document.createComment('Emissor GNRE: posição original');section.before(marker);
 const fileLabel=$('gsexml').closest('label');
 const restore=()=>{if(section.parentNode!==host)return;marker.after(section);if(fileLabel)fileLabel.hidden=false;seq++;xmlEtiqueta=null;detected=null;limparMg605();pre=null;arquivo=null;$('gsexml').value='';$('gseuf').value='Importe o XML';$('gsepreview').textContent='';out('Importe o XML para iniciar.');for(const id of ['gseok','gseat','gseno'])$(id).checked=false;buttons()};
 close.onclick=()=>{if(!locked&&!abrindoEtiqueta)dlg.close()};
 dlg.addEventListener('cancel',ev=>{if(locked||abrindoEtiqueta)ev.preventDefault()});
 dlg.addEventListener('close',restore);
 window.gnreAbrirModalEtiquetaV546=async(file,expected)=>{
  if(locked||abrindoEtiqueta||dlg.open)throw Error('Já existe uma operação GNRE aberta.');
  abrindoEtiqueta=true;
  try{
   host.append(section);if(fileLabel)fileLabel.hidden=true;
   src.textContent='XML reaproveitado da etiqueta: '+file.name+' — nenhuma guia é emitida ao abrir.';
   dlg.showModal();buttons();
   const uf=await window.gnreReceberXmlEtiquetaV542(file,expected);
   if(!['MG','PA','SE','RJ'].includes(uf))throw Error('UF não habilitada neste emissor.');
   return uf;
  }catch(e){if(dlg.open)dlg.close();restore();throw e}
  finally{abrindoEtiqueta=false;buttons()}
 };
 buttons();
 async function getNfe(){const f=xmlEtiqueta||$('gsexml').files?.[0];if(!f||f.size<500||f.size>2000000)throw Error('Selecione XML autorizado de até 2 MB.');const xml=await f.text();if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('XML inseguro.');const d=new DOMParser().parseFromString(xml,'application/xml');if(d.getElementsByTagName('parsererror').length||d.getElementsByTagName('infNFe').length!==1||d.getElementsByTagName('infProt').length!==1)throw Error('XML não contém uma única NF-e e protocolo.');const inf=d.getElementsByTagName('infNFe')[0],ide=inf.getElementsByTagName('ide')[0],emit=inf.getElementsByTagName('emit')[0],dest=inf.getElementsByTagName('dest')[0],tot=inf.getElementsByTagName('ICMSTot')[0],prot=d.getElementsByTagName('infProt')[0],end=emit?.getElementsByTagName('enderEmit')[0],ed=dest?.getElementsByTagName('enderDest')[0];const itensRJ=tag(ed,'UF')==='RJ'?Array.from(inf.getElementsByTagName('det')).map(det=>{
 const grupos=det.getElementsByTagName('ICMSUFDest');
 if(grupos.length!==1)return null;
 return {baseFecp:tag(grupos[0],'vBCFCPUFDest'),difal:tag(grupos[0],'vICMSUFDest'),fcp:tag(grupos[0],'vFCPUFDest'),aliqFcp:tag(grupos[0],'pFCPUFDest')};
 }):undefined;
 return {itensRJ,protocolo:tag(prot,'nProt'),valorNota:tag(tot,'vNF'),valorProdutos:tag(tot,'vProd'),itens:GnreFiscalV603.lerItens(inf),chave:String(inf.getAttribute('Id')||'').replace(/^NFe/,''),numero:tag(ide,'nNF'),dataEmissao:tag(ide,'dhEmi')||tag(ide,'dEmi'),cnpjEmitente:tag(emit,'CNPJ'),chaveProtocolo:tag(prot,'chNFe'),statusAutorizacao:tag(prot,'cStat'),ambienteNfe:tag(ide,'tpAmb'),ambienteProtocolo:tag(prot,'tpAmb'),tipoOperacao:tag(ide,'tpNF'),destinoOperacao:tag(ide,'idDest'),finalidade:tag(ide,'finNFe'),ufOrigem:tag(end,'UF'),ufDestino:tag(ed,'UF'),consumidorFinal:tag(ide,'indFinal'),indIeDest:tag(dest,'indIEDest'),valorDifal:tag(tot,'vICMSUFDest')||'0.00',valorFcp:tag(tot,'vFCPUFDest')||'0.00',valorSt:tag(tot,'vST'),valorFcpSt:tag(tot,'vFCPST'),difalAusente:!tag(tot,'vICMSUFDest'),fcpAusente:!tag(tot,'vFCPUFDest'),razaoSocialEmitente:tag(emit,'xNome'),municipioEmitente:tag(end,'cMun'),cepEmitente:tag(end,'CEP'),enderecoEmitente:[tag(end,'xLgr'),tag(end,'nro')].filter(Boolean).join(' ').slice(0,60),cpfDestinatario:tag(dest,'CPF'),cnpjDestinatario:tag(dest,'CNPJ'),razaoSocialDestinatario:tag(dest,'xNome'),municipioDestinatario:tag(ed,'cMun')}}
 async function run(fn){if(locked)return;locked=true;buttons();try{await fn()}catch(e){out(e.message+' — se houve transmissão, não repita; consulte.')}finally{locked=false;buttons()}}
 $('gseconf').onclick=()=>run(async()=>{reset();out('Consultando ConfigUF '+detected.ufDestino+'…');const {dados}=await chamar('gnre-config-multiuf',{uf:detected.ufDestino,receita:$('gser').value});out(dados.ok?'ConfigUF atualizada: código 450. Confira a NF-e.':dados.erro||'ConfigUF não confirmada.')});
 $('gseprep').onclick=()=>run(async()=>{pre=null;arquivo=null;out('Conferindo NF-e e regras de '+detected.ufDestino+', sem emitir…');const nfe=await getNfe();if(nfe.ufDestino==='RJ'&&!$('fecpRj640').checked)throw Error('Confirme a base, a alíquota e o FECP antes de preparar a guia.');const rj=GnreFiscalV603.propostaRJ(nfe);if(nfe.ufDestino==='RJ'&&(!rj||nfe.chave!==detected.chave||JSON.stringify(rj)!==JSON.stringify(GnreFiscalV603.propostaRJ(detected))))throw Error('Reimporte o XML e confira os valores.');const fiscal={fecpRjConfirmado:$('fecpRj640').checked,valorFecpRj:rj?.fecp,baseFecpRj:rj?.base,vencimento:$('gsev').value,pagamento:$('gsep').value,obrigacaoConfirmada:$('gseok').checked,vencimentoConfirmado:$('gseok').checked,atrasoCiente:$('gseat').checked},receita=$('gser').value;if(nfe.ufDestino==='RJ'){const cfg=await chamar('gnre-config-multiuf',{uf:'RJ',receita});if(!cfg.dados?.ok)throw Error('Configuração do RJ não confirmada. Tente novamente mais tarde.')}const {dados}=await chamar('gnre-producao-se',{modo:'preparar',nfe,fiscal,receita});if(!dados.ok)throw Error(dados.erro||'Conferência não aprovada');out('NF-e '+dados.numero_nfe+' | '+nfe.ufDestino+' | Receita '+receita+'\nDIFAL R$ '+dados.valor_difal+' | FECP R$ '+dados.valor_fcp+' | Soma R$ '+dados.total_principal+'\nPrincipal desta guia: R$ '+dados.valor+'\n'+(dados.bloqueado?'Já existe guia ou tentativa. Use Consultar.':dados.retomada_unica?'RETOMADA ÚNICA AUTORIZADA — NF-e 51309. Tentativa original preservada. A consulta manual não localizou guia, mas há risco residual. Confirme a ausência de guia anterior antes de emitir.':'Prévia pronta. Confirme ausência de guia anterior antes de emitir.'));if(!dados.bloqueado)pre={nfe,fiscal,receita,hash:dados.hash,valor:dados.valor,retomadaUnica:dados.retomada_unica===true};const g=dados.guias?.find(x=>x.receita===receita&&x.pdf_disponivel);if(g)arquivo=g.arquivo_id});
 $('gseemit').onclick=()=>run(async()=>{if(!pre||!$('gseno').checked)throw Error('Confirme ausência de guia anterior.');if(!confirm((pre.retomadaUnica?'RETOMADA ÚNICA: a conferência oficial não localizou guia, mas não elimina o risco de duplicidade. A primeira tentativa será preservada.\n\n':'')+'Transmitir GNRE real '+pre.nfe.ufDestino+'/'+pre.receita+' da NF-e '+pre.nfe.numero+(pre.nfe.ufDestino==='RJ'?' em guia única com DIFAL R$ '+pre.nfe.valorDifal+' e FECP R$ '+pre.fiscal.valorFecpRj:'')+', principal R$ '+pre.valor+'? Não haverá reenvio automático.'))return;const b=pre;pre=null;out('Transmitindo uma única vez…');const {dados}=await chamar('gnre-producao-se',{...b,modo:'emitir',confirmacao:'EMITIR_'+b.nfe.ufDestino,semEmissaoAnterior:true});out([dados.estado,dados.codigo,dados.erro,dados.aviso].filter(Boolean).join(' | ')||'Consulte antes de nova tentativa.')});
 async function visualizarPdf(){if(!arquivo)return;const resp=await fetch('/api/integracoes?action=gnre-arquivo-guias&id='+encodeURIComponent(arquivo),{headers:{'x-integrations-admin-key':await autorizar()},cache:'no-store'});if(!resp.ok)throw Error('PDF indisponível (HTTP '+resp.status+')');const blob=await resp.blob();if(blob.type!=='application/pdf'||blob.size<20)throw Error('PDF inválido');if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);$('gseframe').src=url;$('gsedialog').showModal()}
 $('gseconsult').onclick=()=>run(async()=>{const n=await getNfe();pre=null;out('Consultando o recibo existente no serviço oficial. Nenhuma nova emissão…');const {dados,status}=await chamar('gnre-producao-se',{modo:'consultar',chave:n.chave,uf:n.ufDestino,receita:$('gser').value});const d=dados.diagnostico||{},falhas=Object.entries(d.verificacoes||{}).filter(x=>x[1]!==true).map(x=>x[0]);if(dados.pdf_disponivel&&dados.arquivo_id)arquivo=dados.arquivo_id;const msg=[dados.estado,dados.codigo?'GNRE '+dados.codigo:null,dados.http_status?'HTTP '+dados.http_status:null,dados.numero_guia?'Guia '+dados.numero_guia:null,dados.erro,dados.aviso,d.motivos?.length?'Motivos GNRE: '+d.motivos.join(', '):null,falhas.length?'Verificações pendentes: '+falhas.join(', '):null].filter(Boolean).join(' | ');out(msg||'Consulta sem detalhes (HTTP '+status+'). Não retransmitir.');if(dados.pdf_disponivel&&arquivo){try{await visualizarPdf()}catch(e){out(msg+' | '+e.message+' — tente Visualizar PDF oficial.')}}});
 async function consultarDoc(resultado){
  const n=await getNfe();pre=null;
  if(!resultado)tokenDoc=null;
  const {dados,status}=await chamar('gnre-producao-se',{modo:resultado?'documento_resultado':'documento_iniciar',chave:n.chave,uf:n.ufDestino,receita:$('gser').value,...(resultado?{token:tokenDoc}:{})});
  if(dados.token)tokenDoc=dados.token;
  if(resultado&&dados.estado!=='consulta_documental_processando'&&dados.estado!=='consulta_sem_resposta')tokenDoc=null;
  out([dados.estado,dados.codigo?'Código '+dados.codigo:null,dados.http_status?'HTTP '+dados.http_status:null,dados.guias_retornadas!=null?'Guias retornadas: '+dados.guias_retornadas:null,dados.correspondentes!=null?'Correspondentes: '+dados.correspondentes:null,dados.motivos?.length?'Motivos: '+dados.motivos.join(', '):null,dados.erro,dados.aviso].filter(Boolean).join('\n')||'Consulta inconclusiva HTTP '+status+'. Não retransmitir.');
 }
 $('gsedoc').onclick=()=>run(()=>consultarDoc(false));$('gsedocresultado').onclick=()=>run(()=>consultarDoc(true));
 $('gsedupla').onclick=()=>run(async()=>{
   const nfe=await getNfe(),r=GnreFiscalV603.classificar(nfe);
   if(nfe.ufDestino!=='SE'||r.pendente||r.receitas.length!==2||!r.receitas.every(x=>x.habilitada))throw Error('Duas receitas ainda não habilitadas para esta NF-e.');
   if(!$('gseno').checked||!$('gseok').checked)throw Error('Confirme obrigação e inexistência de guia anterior para as DUAS receitas.');
   const fiscal={vencimento:$('gsev').value,pagamento:$('gsep').value,obrigacaoConfirmada:true,vencimentoConfirmado:true,atrasoCiente:$('gseat').checked};
   const p=[];pre=null;out('Conferindo as duas receitas, sem transmitir…');
   for(const receita of ['100102','100129']){const {dados}=await chamar('gnre-producao-se',{modo:'preparar',nfe,fiscal,receita});if(!dados.ok||dados.bloqueado||dados.retomada_unica)throw Error('Receita '+receita+' não liberada. Consulte antes de emitir. '+(dados.erro||''));p.push({nfe,fiscal,receita,hash:dados.hash,valor:dados.valor});}
   if(!confirm('Emitir as duas guias reais da NF '+nfe.numero+'?\n'+p.map(x=>x.receita+' R$ '+x.valor).join('\n')+'\nConfirma vencimento e pagamento para ambas e inexistência de guias anteriores?'))return;
   out('Transmitindo uma vez por receita, sem reenvio…');
   const rs=await GnreFiscalV603.transmitirDuas(p,async b=>(await chamar('gnre-producao-se',{...b,modo:'emitir',confirmacao:'EMITIR_SE',semEmissaoAnterior:true})).dados);
   out(rs.map(x=>x.receita+': '+x.estado).join('\n')+'\nConsulte os recibos de cada receita antes de qualquer nova emissão. Depois use PDF das duas guias.');
 });
 $('gsepdfduplo').onclick=()=>run(async()=>{
   const n=await getNfe(),resp=await fetch('/api/integracoes?action=gnre-fiscal-v603',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({modo:'pdf-duplo',chave:n.chave,uf:n.ufDestino})});
   if(!resp.ok){const j=await resp.json().catch(()=>({}));throw Error(j.erro||'Duas guias oficiais ainda não disponíveis. Consulte os recibos.')}
   const blob=await resp.blob();if(blob.type!=='application/pdf')throw Error('PDF não confirmado.');if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);$('gseframe').src=url;$('gsedialog').showModal();
 });
 $('gsepdf').onclick=()=>run(visualizarPdf);
 $('gseclose').onclick=()=> $('gsedialog').close();$('gsedialog').onclose=()=>{ $('gseframe').src='about:blank';if(url){URL.revokeObjectURL(url);url=null}};
}

function criar(){
 const piloto=$('gnreV490');
 if(!piloto||$('g534painel'))return;
 const p=document.createElement('section');p.id='g534painel';p.className='card';
 p.style.cssText='margin:12px 0;padding:18px;border:1px solid #bdaee0;border-radius:14px;background:#fff';
 p.innerHTML=[
 '<h3 style="color:#4a3c80;margin:0 0 6px">GNRE — Pará, Minas Gerais, Sergipe e análise por UF</h3>',
 '<p style="margin:0 0 13px;color:#605c76">PA e MG: DIFAL com histórico de emissão real. SE: fluxo operacional de DIFAL e FCP em validação. Demais UFs: somente conferência.</p>',
 '<section style="background:#f8f6fc;padding:13px;border:1px solid #e1d9ee;border-radius:10px">',
 '<strong>Minas Gerais — preparar GNRE pela NF-e</strong>',
 '<p style="font-size:13px">DIFAL 100102; FCP 100129 em guia separada quando devido.</p>',
 '<label>XML da NF-e autorizada para MG <input type="file" id="g534xml" accept=".xml,text/xml" style="display:block;width:100%"></label>',
 '<div style="display:flex;gap:12px;flex-wrap:wrap;margin:9px 0">',
 '<label style="flex:1;min-width:160px">Vencimento<input id="g534v" type="date" style="display:block;width:100%"></label>',
 '<label style="flex:1;min-width:160px">Pagamento<input id="g534p" type="date" style="display:block;width:100%"></label>',
 '<label style="flex:1;min-width:180px">Convenio (quando aplicavel)<input id="g534conv" maxlength="30" placeholder="Opcional quando S" style="display:block;width:100%"></label></div>',
 '<label style="display:block;margin:7px 0"><input id="g534confirm" type="checkbox"> Confirmo obrigacao DIFAL/MG e vencimento legal</label>',
 '<label style="display:block;margin:7px 0"><input id="g534atraso" type="checkbox"> Estou ciente dos encargos de vencimento anterior</label>',
 '<details id="g534fcparea" style="margin:9px 0;padding:11px;border:1px solid #dcd3e9;border-radius:9px">',
 '<summary style="cursor:pointer;font-weight:600;color:#504486">FCP / MG 100129 — preencher somente quando NF tiver FCP</summary>',
 '<p style="font-size:13px">Conforme ConfigUF oficial: convenio O = obrigatorio; referencia S = exigida; nao informar documento de origem nem detalhamento. Conferir com a contabilidade.</p>',
 '<div style="display:flex;gap:10px;flex-wrap:wrap">',
 '<label style="flex:1;min-width:160px">Vencimento FCP<input id="g534vfcp" type="date" style="display:block;width:100%"></label>',
 '<label style="flex:1;min-width:160px">Pagamento FCP<input id="g534pfcp" type="date" style="display:block;width:100%"></label>',
 '<label style="flex:1;min-width:160px">Convenio/protocolo FCP<input id="g534convfcp" maxlength="30" placeholder="Obrigatorio: dado oficial" style="display:block;width:100%"></label></div>',
 '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">',
 '<label style="flex:1;min-width:160px">Mes/ano referencia FCP<input type="month" id="g534refmes" style="display:block;width:100%"></label>',
 '<label style="flex:1;min-width:160px">Codigo do periodo FCP<select id="g534refperiodo" style="display:block;width:100%"><option value="">Selecionar conforme fiscal</option><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option></select></label></div>',
 '<label style="display:block;margin-top:8px"><input type="checkbox" id="g534fcpconfirm"> Confirmo convenio, periodo de referencia e vencimento do FCP com o fiscal</label>',
 '</details>',
 '<button class="buscar" id="g534preparar" type="button">Conferir XML e preparar MG (sem emitir)</button>',
 '<div id="g534resumo" role="status" style="white-space:pre-wrap;font-size:13px;margin-top:9px;line-height:1.5"></div>',
 '<details><summary>Retorno tecnico MG</summary><pre id="g534tecnico" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:330px;overflow:auto"></pre></details>',
 '</section>',
 '<section style="margin-top:12px;padding:13px;border:1px solid #e1d9ee;border-radius:10px">',
 '<strong>Analisar todas as 27 UFs em PDF detalhado</strong>',
 '<p style="font-size:13px;margin:7px 0">Consultas ConfigUF independentes; campos obrigatorios, documentos, codigos, avisos e inventario de retornos oficiais.</p>',
 '<div style="display:flex;gap:14px;flex-wrap:wrap;margin:8px 0">',
 '<label><input type="checkbox" id="g534r099" checked> 100099</label>',
 '<label><input type="checkbox" id="g534r102" checked> 100102</label>',
 '<label><input type="checkbox" id="g534r129" checked> 100129</label></div>',
 '<div style="display:flex;gap:8px;flex-wrap:wrap">',
 '<button class="buscar" id="g534scan" type="button">Analisar 27 UFs e gerar PDF</button>',
 '<button class="buscar" id="g534pdf" type="button">Baixar PDF das consultas salvas</button>',
 '<button class="buscar" id="g534stop" type="button" disabled>Interromper</button></div>',
 '<progress id="g534progress" max="81" value="0" style="width:100%;display:block;margin:12px 0 7px"></progress>',
 '<div id="g534estado" role="status" style="font-size:13px">Consulta ainda nao iniciada; nenhum documento fiscal sera transmitido.</div>',
 '<details><summary>Historico da analise</summary><pre id="g534log" style="max-height:340px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>',
 '</section>'
 ].join('');
 piloto.insertAdjacentElement('beforebegin',p);
 criarSe(p);
 $('g534p').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 // Recolher a area de testes PA preservando os controles e seus eventos.
 const area=document.createElement('details');
 area.style.cssText='margin:10px 0;padding:10px;border:1px solid #ddd6eb;border-radius:9px';
 area.innerHTML='<summary>Ferramentas tecnicas do piloto PA/51185</summary>';
 piloto.appendChild(area);
 function mover(id){
  const el=$(id);if(!el)return;
  const label=el.closest('label');
  const node=label&&label.parentElement===piloto?label:el;
  if(node.parentElement!==area)area.appendChild(node);
 }
 for(const id of ['g490xml','g490v','g490p','g490ok','g490go','g491previous','g491emit',
 'g491consult','g523auditoria','g492diag','g497lookup','g501status','g504config','g490out'])mover(id);
 const teste=$('g528emit')?.closest('section');
 if(teste)area.appendChild(teste);
 const reserva=$('g502retomada');if(reserva)area.appendChild(reserva);
 const titulo=piloto.querySelector('strong');if(titulo)titulo.textContent='GNRE PA — guia paga e reimpressao';
 const texto=piloto.querySelector('p');if(texto)texto.textContent='A guia oficial 51185 esta arquivada; o piloto antigo fica nas ferramentas tecnicas.';
 $('g534preparar').onclick=prepararMg;
 $('g534scan').onclick=analisarTodas;
 $('g534stop').onclick=()=>{parar=true;$('g534estado').textContent='Interrompendo apos a consulta atual.'};
 $('g534pdf').onclick=baixarPdf;
}
async function prepararMg(){
 const b=$('g534preparar'),out=$('g534resumo'),f=$('g534xml').files?.[0];
 if(!f){out.textContent='Escolha XML da NF-e MG autorizada.';return}
 if(f.size>2000000||f.size<500){out.textContent='Tamanho do XML fora do limite.';return}
 if(!$('g534v').value||!$('g534p').value){out.textContent='Preencha as duas datas legais.';return}
 b.disabled=true;out.textContent='Conferindo a NF-e e a ConfigUF MG sem emitir...';
 try{
  const xml=await f.text();if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DTD/XML inseguro.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw Error('XML nao valido.');
  const root=doc.documentElement,ide=root.getElementsByTagName('ide')[0],emit=root.getElementsByTagName('emit')[0],
   dest=root.getElementsByTagName('dest')[0],tot=root.getElementsByTagName('ICMSTot')[0],
   prot=root.getElementsByTagName('infProt')[0],inf=root.getElementsByTagName('infNFe')[0],
   end=emit?.getElementsByTagName('enderEmit')[0];
  if(!ide||!emit||!dest||!prot||!inf)throw Error('Arquivo sem NF-e completa e protocolo de autorizacao.');
  const nfe={chave:String(inf.getAttribute('Id')||'').replace(/^NFe/,''),
   dataEmissao:tag(ide,'dhEmi')||tag(ide,'dEmi'),
   numero:tag(ide,'nNF'),cnpjEmitente:tag(emit,'CNPJ'),
   chaveProtocolo:tag(prot,'chNFe'),statusAutorizacao:tag(prot,'cStat'),
   ambienteNfe:tag(ide,'tpAmb'),ufOrigem:tag(end,'UF'),
   ufDestino:tag(dest.getElementsByTagName('enderDest')[0],'UF'),
   consumidorFinal:tag(ide,'indFinal'),indIeDest:tag(dest,'indIEDest'),
   valorDifal:tag(tot,'vICMSUFDest')||'0.00',valorFcp:tag(tot,'vFCPUFDest')||'0.00',
   razaoSocialEmitente:tag(emit,'xNome'),municipioEmitente:tag(end,'cMun'),
   cepEmitente:tag(end,'CEP'),enderecoEmitente:[tag(end,'xLgr'),tag(end,'nro')].filter(Boolean).join(' ').slice(0,60)};
  const {status,dados}=await chamar('gnre-preenvio-mg',{nfe,fiscal:{
   vencimento:$('g534v').value,pagamento:$('g534p').value,convenio:$('g534conv').value.trim(),
   obrigacaoConfirmada:$('g534confirm').checked,vencimentoConfirmado:$('g534confirm').checked,
   atrasoCiente:$('g534atraso').checked,
   vencimentoFcp:$('g534vfcp').value,pagamentoFcp:$('g534pfcp').value,
   convenioFcp:$('g534convfcp').value.trim(),
   referenciaFcp:($('g534refmes').value&&$('g534refperiodo').value!=='')?{
     periodo:$('g534refperiodo').value,mes:$('g534refmes').value.slice(5,7),
     ano:$('g534refmes').value.slice(0,4)
   }:null,
   vencimentoFcpConfirmado:$('g534fcpconfirm').checked,
   convenioFcpConfirmado:$('g534fcpconfirm').checked,
   referenciaFcpConfirmada:$('g534fcpconfirm').checked}});
  $('g534tecnico').textContent=JSON.stringify(dados,null,2);
  if(status!==200||!dados.ok)throw Error(dados.erro||'Falha ao analisar a NF-e.');
  out.textContent='NF-e '+(dados.numero_nfe||'?')+' — MG / DIFAL 100102 + FCP 100129 quando devido'+
   '\nDIFAL: R$ '+(dados.valor_difal||'?')+'  |  FCP: R$ '+(dados.valor_fcp||'?')+
   '\nCotacao de tributos somada (sem encargos): R$ '+(dados.cotacao_principal_somado||'?')+
   '\nGuias offline: '+(dados.guias_preparadas||0)+' de '+(dados.guias_requeridas||'?')+
   ' | Lote completo: '+(dados.lote_xml_offline_preparado?'PREPARADO':'PENDENTE')+
   '\nPendencias DIFAL: '+(dados.pendencias_difal?.join('; ')||'Nenhuma na conferencia preliminar')+
   '\nPendencias FCP: '+(dados.pendencias_fcp?.join('; ')||'Nenhuma')+
   '\nObservacoes: '+(dados.avisos?.join('; ')||'-')+
   '\nNao houve emissao real. A primeira guia MG exige validacao final do XML.';
 }catch(e){out.textContent='Falha na conferencia: '+String(e.message||e).slice(0,280)+' (nenhuma guia emitida)';}
 finally{b.disabled=false;}
}
async function baixarPdf(){
 const b=$('g534pdf');b.disabled=true;
 try{
  $('g534estado').textContent='Gerando PDF com as consultas oficiais arquivadas...';
  const blob=await chamar('gnre-relatorio-ufs',null,true),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='Sofisticatto-GNRE-Analise-27-UFs.pdf';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),120000);
  $('g534estado').textContent='PDF pronto. Ausencias de consulta aparecem explicitamente como pendencias.';
 }catch(e){$('g534estado').textContent='PDF indisponivel: '+String(e.message||e).slice(0,250);}
 finally{b.disabled=false;}
}
async function analisarTodas(){
 if(ocupado)return;
 const selecionadas=RECEITAS.filter(x=>$('g534r'+x.slice(-3)).checked);
 if(!selecionadas.length){alert('Selecione alguma receita.');return}
 const total=UF.length*selecionadas.length;
 if(!confirm('Consultar '+total+' combinacoes UF/receita em sequencia, sem emitir nenhuma GNRE?'))return;
 ocupado=true;parar=false;let feitos=0,ok=0,erros=0;
 const b=$('g534scan'),stop=$('g534stop'),barra=$('g534progress'),est=$('g534estado'),log=$('g534log');
 b.disabled=true;stop.disabled=false;barra.max=total;barra.value=0;log.textContent='';
 try{
  await autorizar();
  loop:for(const uf of UF)for(const receita of selecionadas){
   if(parar)break loop;
   est.textContent='Consultando '+uf+'/'+receita+' | '+feitos+'/'+total+' | confirmadas '+ok+' | pendencias '+erros;
   try{
    const {status,dados}=await chamar('gnre-config-multiuf',{uf,receita});
    const correto=status===200&&dados.ok===true&&dados.auditoria_salva===true;
    if(correto)ok++;else erros++;
    log.textContent+=uf+'/'+receita+' - '+(correto?'OK':'NAO VALIDADA')+' | HTTP '+status+
     ' | GNRE '+(dados.retorno?.codigo_situacao||'-')+(dados.arquivo_id?' | arquivo '+dados.arquivo_id:'')+'\n';
   }catch(e){
    erros++;log.textContent+=uf+'/'+receita+' - ERRO '+String(e.message||e).slice(0,120)+'\n';
    if(/Autorizacao expirada/.test(String(e.message||e))){parar=true;break loop;}
   }
   feitos++;barra.value=feitos;log.scrollTop=log.scrollHeight;
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  est.textContent=(parar?'Analise interrompida':'Analise concluida')+
   ': '+feitos+'/'+total+' consultadas, '+ok+' confirmadas, '+erros+' pendentes. Preparando PDF.';
  await baixarPdf();
 }catch(e){est.textContent='Consulta nao concluida: '+String(e.message||e).slice(0,250);}
 finally{ocupado=false;b.disabled=false;stop.disabled=true;}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',criar);else criar();
})();
