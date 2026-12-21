'use strict';
const Analise633=(()=>{
 const el=id=>document.getElementById(id);
 const permitido=tipo=>['admin','financeiro','banco','cobranca'].includes(tipo);
 const acesso=()=>permitido(usuarioLogado?.tipo);
 const iso=d=>new Date(d).toISOString().slice(0,10);
 const dia=86400000, hoje=()=>iso(Date.now()-10800000);
 const dataBR=s=>s.split('-').reverse().join('/');
 const real=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
 const moeda=n=>real.format(n/100);
 const pct=(n,t)=>t?(100*n/t).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'—';
 const meses='Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro'.split(' ');
 const nomes=['Pagos','Em aberto','Abertos descontados','Vencidos','Vencidos descontados'];
 const novo=()=>({valor:Array(nomes.length).fill(0),qtd:Array(nomes.length).fill(0),total:0,n:0});
 function chave(s,modo){
  if(modo==='ano')return s.slice(0,4);
  if(modo==='mes')return s.slice(0,7);
  return iso(Date.parse(s)-(new Date(s).getUTCDay()+6)%7*dia);
 }
 function calcular(rows,{base='vencimento',modo='mes',de='',ate='',banco='',agora=hoje()}={}){
  const geral=novo(),grupos=new Map(),bancos=new Map();
  let excluidos=0,cancelados=0;
  for(const x of rows){
   if(banco&&x.banco!==banco)continue;
   const d=x[base];
   const s=d&&d.length>10&&Number.isFinite(Date.parse(d))?iso(Date.parse(d)-10800000):d;
   if(!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||iso(s)!==s){excluidos++;continue}
   if(de&&s<de||ate&&s>ate)continue;
   if(x.status==='cancelado'){cancelados++;excluidos++;continue}
   const v=Math.round(Number(x.valor)*100);
   if(!['aberto','pago','vencido'].includes(x.status)||!Number.isSafeInteger(v)||v<=0){excluidos++;continue}
   const bancoId=['bb','bradesco'].includes(x.banco)?x.banco:'outros';
   const descontado=bancoId==='bb'?x.bb_descontado===true:bancoId==='bradesco'&&x.bradesco_descontado===true;
   const vencido=x.status==='vencido'||(x.vencimento&&x.vencimento<agora);
   const i=x.status==='pago'?0:(vencido?3:1)+Number(descontado);
   const k=chave(s,modo);
   if(!grupos.has(k))grupos.set(k,novo());
   if(!bancos.has(bancoId))bancos.set(bancoId,novo());
   for(const g of [geral,grupos.get(k),bancos.get(bancoId)]){g.total+=v;g.n++;g.valor[i]+=v;g.qtd[i]++}
  }
  return {geral,bancos,grupos:[...grupos].sort(([a],[b])=>a.localeCompare(b)),excluidos,cancelados};
 }
 let versao=0,linhas=[];
 function configurar(){
  versao++;linhas=[];
  el('cobTabAnalise').style.display=acesso()?'inline-flex':'none';
  el('cobAbaAnalise').style.display='none';
  el('cobAbaAnalise').replaceChildren();
  el('arquivo633').style.display=acesso()?'block':'none';
  el('liqOut633').replaceChildren();
  el('liqBtn633').disabled=false;
  el('liqDe633').max=el('liqAte633').max=iso(Date.parse(hoje())-dia);
  el('mes633').value=hoje().slice(0,7);
 }
 function mes(atual){el('mes633').value=atual?hoje().slice(0,7):'';renderHistoricoCobrancas()}
 function resumo(lista){
  const m=el('mes633').value;
  const {geral:g}=calcular(lista,m?{de:m+'-01',ate:m+'-31'}:{});
  el('cobKpiPagos').textContent=g.qtd[0];
  el('cobKpiAbertos').textContent=g.qtd[1]+g.qtd[2];
  el('cobKpiVencidos').textContent=g.qtd[3]+g.qtd[4];
  el('cobKpiTotal').textContent=moeda(g.total-g.valor[0]);
  el('nota633').textContent=(m?meses[+m.slice(5)-1]+' de '+m.slice(0,4):'Todo o período')+' • '+g.n+' boletos nos filtros da lista. O mês altera apenas os indicadores.';
 }
 async function liquidacoes(){
  if(!acesso())return;
  const de=el('liqDe633').value,ate=el('liqAte633').value,out=el('liqOut633'),btn=el('liqBtn633'),user=usuarioLogado;
  if(!de||!ate||de>ate||ate>=hoje()||Date.parse(ate)-Date.parse(de)>=60*dia){out.textContent='Escolha um intervalo de até 60 dias, encerrado até ontem.';return}
  btn.disabled=true;out.textContent='Consultando o Bradesco…';
  try{
   const {resumo:r}=await bradescoReqProducao('sincronizar-status',{modo:'liquidacoes',periodo:{de,ate}});
   if(!acesso()||usuarioLogado!==user)return;
   if(!r.somente_leitura)throw Error();
   out.textContent=dataBR(de)+' a '+dataBR(ate)+' • '+r.itens.length+' registros'+(r.fora?' • '+r.fora+' fora do período ou sem data válida':'');
   const t=document.createElement('table');
   const row=values=>{const tr=t.insertRow();for(const v of values)tr.insertCell().textContent=v||'—'};
   row(['Pagamento','Nosso número','Documento','Valor pago']);
   for(const x of r.itens)row([dataBR(x.data),x.nosso,x.documento,x.valor==null?'—':moeda(x.valor)]);
   if(r.itens.length)out.append(t);
  }catch{out.textContent='Não foi possível consultar esse intervalo. Verifique a disponibilidade no Bradesco.'}
  finally{btn.disabled=false}
 }
 const opt=(v,t)=>`<option value="${v}">${t}</option>`;
 async function abrir(){
  if(!acesso())return;
  const root=el('cobAbaAnalise'),token=++versao,user=usuarioLogado;
  const anterior=Object.fromEntries([...root.querySelectorAll('input,select')].map(e=>[e.id,e.value]));
  root.textContent='Carregando os boletos do portal…';
  const dados=[],ids=new Set();
  try{
   for(let i=0;;i+=500){
    const {data,error}=await banco.from('cobrancas_bancarias').select('id,banco,emitido_em,vencimento,status,valor,nosso_numero,linha_digitavel,bb_descontado,bradesco_descontado').order('id',{ascending:true}).range(i,i+499);
    if(token!==versao||!acesso()||user!==usuarioLogado)return;
    if(error||!Array.isArray(data))throw Error();
    for(const x of data){if(ids.has(x.id))throw Error();ids.add(x.id);if(user.tipo!=='cobranca'||cobrancaJaEmitidaV293(x))dados.push(x)}
    if(data.length<500)break;
   }
  }catch{
   if(token===versao){root.innerHTML='<p>Não foi possível carregar a carteira completa.</p><button type="button" class="btn azul">Tentar novamente</button>';root.querySelector('button').onclick=abrir}
   return;
  }
  linhas=dados;
  const ano=hoje().slice(0,4);
  const anos=[...new Set([ano,...dados.flatMap(x=>[x.vencimento,x.emitido_em].map(d=>String(d).slice(0,4))).filter(a=>/^20\d\d$/.test(a))])].sort().reverse();
  root.innerHTML=`<div class="a633">
    <div class="top633"><div><small>COBRANÇA BANCÁRIA</small><h2>Análise de boletos</h2></div><div class="linha633"><button type="button" id="print635" disabled>🖨 Imprimir</button><button type="button" id="refresh633">↻ Atualizar dados</button></div></div>
    <div class="linha633 filtros633">
    <label>Data de referência<select id="base633">${opt('vencimento','Vencimento')+opt('emitido_em','Emissão')}</select></label>
    <label>Ano<select id="ano633">${opt('','Todos os anos')+anos.map(a=>opt(a,a)).join('')}</select></label>
    <label>Mês<select id="m633">${opt('','Todos os meses')+meses.map((m,i)=>opt(String(i+1).padStart(2,'0'),m)).join('')}</select></label>
    <label>De<input type="date" id="de633"></label><label>Até<input type="date" id="ate633"></label>
    <label>Banco<select id="bank633">${opt('','Todos os bancos')+opt('bb','Banco do Brasil')+opt('bradesco','Bradesco')}</select></label>
    <label>Agrupar por<select id="modo633">${opt('ano','Ano')+opt('mes','Mês')+opt('semana','Semana')}</select></label>
    <button type="button" id="reset633">Mês atual</button></div>
    <div id="graf633" aria-live="polite"></div></div>`;
  const periodo=()=>{
   const a=el('ano633').value,m=el('m633');
   m.disabled=!a;if(!a)m.value='';
   el('de633').value=a?a+'-'+(m.value||'01')+'-01':'';
   el('ate633').value=a?iso(Date.UTC(+a,+(m.value||12),0)):'';
   el('modo633').value=!a?'ano':m.value?'semana':'mes';
   pintar();
  };
  const atual=()=>{el('ano633').value=ano;el('m633').value=hoje().slice(5,7);periodo()};
  el('refresh633').onclick=abrir;el('reset633').onclick=atual;
  el('ano633').onchange=()=>{el('m633').value='';periodo()};
  el('m633').onchange=periodo;
  for(const id of ['de633','ate633'])el(id).onchange=()=>{
   el('ano633').value=el('m633').value='';el('m633').disabled=true;pintar();
  };
  for(const id of ['base633','modo633','bank633'])el(id).onchange=pintar;
  if(anterior.base633){
   for(const [id,v] of Object.entries(anterior))el(id).value=v;
   el('m633').disabled=!el('ano633').value;pintar();
  }else atual();
 }
 function pintar(){
  if(!acesso())return;
  const out=el('graf633'),de=el('de633').value,ate=el('ate633').value,modo=el('modo633').value;
  el('print635').disabled=true;
  if(de&&ate&&de>ate){out.textContent='A data inicial deve ser anterior ou igual à final.';return}
  const {geral:g,bancos,grupos,excluidos,cancelados}=calcular(linhas,{base:el('base633').value,modo,de,ate,banco:el('bank633').value});
  const nota='A análise usa o último status salvo, inclusive quando a nova consulta falha. Cancelados fora dos gráficos e totais • '+cancelados+'. Outros excluídos por falta de emissão ou dados inválidos • '+(excluidos-cancelados)+'.';
  if(!g.n){out.textContent='Nenhum boleto encontrado. '+nota;return}
  el('print635').disabled=false;
  el('print635').onclick=imprimir;
  const label=k=>modo==='ano'?k:modo==='mes'?meses[+k.slice(5)-1].slice(0,3)+'/'+k.slice(0,4):dataBR(k);
  const max=Math.max(...grupos.map(([,v])=>v.total));
  const legenda=nomes.map((n,i)=>`<div class="leg633"><span><i class="cor633${i}"></i>${n} (${g.qtd[i]})</span><b>${pct(g.valor[i],g.total)}</b></div>`).join('');
  const segmentos=v=>v.valor.map((n,i)=>`<span class="cor633${i}" style="width:${100*n/max}%"></span>`).join('');
  let soma=0;
  const fatias=['#087f72','#6555b4','#d88a12','#cc484e','#82452e'].map((cor,i)=>{
   const inicio=soma;soma+=g.valor[i];
   return cor+' '+(100*inicio/g.total)+'% '+(100*soma/g.total)+'%';
  }).join(',');
  const colunas='<th>Boletos</th><th>Total</th>'+nomes.map(n=>'<th>'+n+'</th>').join('')+'<th>% pago</th>';
  const celulas=v=>`<td>${v.n}</td>${[v.total,...v.valor].map(n=>'<td>'+moeda(n)+'</td>').join('')}<td>${pct(v.valor[0],v.total)}</td>`;
  const ordem=['bb','bradesco','outros'].filter(b=>bancos.has(b));
  const participacao=ordem.map(b=>`<span class="${b}" style="width:${100*bancos.get(b).total/g.total}%"></span>`).join('');
  const porBanco=ordem.map(b=>{
   const v=bancos.get(b);
   return `<tr><td><b class="b635 ${b}">${{bb:'Banco do Brasil',bradesco:'Bradesco',outros:'Outros'}[b]}</b> ${pct(v.total,g.total)}</td>${celulas(v)}</tr>`;
  }).join('');
  out.innerHTML=`<div class="cards633">${['Carteira • '+g.n+' boletos',...nomes].map((n,i)=>`<div><small>${n}</small><strong>${moeda(i?g.valor[i-1]:g.total)}</strong></div>`).join('')}</div>
   <div class="plots633"><div><h3>Valor por ${modo==='mes'?'mês':modo}</h3><small>${modo==='semana'?'Semanas iniciadas na segunda-feira • ':''}Somente períodos com boletos</small>
   <div class="rol633">${grupos.map(([k,v])=>`<div class="bar633" tabindex="0" title="${nomes.map((n,i)=>n+' '+moeda(v.valor[i])).join(' • ')}"><b>${label(k)}</b><div>${segmentos(v)}</div><span>${moeda(v.total)}</span></div>`).join('')}</div></div>
   <div><h3>Distribuição por valor</h3><div class="pizza633" style="background:conic-gradient(${fatias})" aria-hidden="true"></div>${legenda}</div></div>
   <h3>Comparativo por banco</h3><div class="part635" aria-hidden="true">${participacao}</div><div class="rol633"><table><thead><tr><th>Banco • % da carteira</th>${colunas}</tr></thead><tbody>${porBanco}</tbody></table></div>
   <h3>Desempenho por período</h3><div class="rol633"><table class="periodos635"><thead><tr><th>${modo==='semana'?'Início da semana':'Período'}</th>${colunas}</tr></thead><tbody>
   ${[...grupos,['',g]].map(([k,v])=>`<tr><td>${k?label(k):'Total'}</td>${celulas(v)}</tr>`).join('')}</tbody></table></div>
   <p>Em aberto e vencidos mostram apenas títulos sem desconto bancário. Os descontados aparecem em grupos próprios conforme o vencimento. Após a baixa por pagamento, o título entra somente em Pagos. O percentual pago usa valores nominais. ${nota}</p>`;
 }
 async function imprimir(){
  if(!acesso()||el('print635').disabled)return;
  const token=versao,btn=el('print635'),user=usuarioLogado;
  const corpo=el('graf633').innerHTML;
  const titulo=id=>el(id).selectedOptions[0].textContent;
  const filtros=[titulo('base633'),dataBR(el('de633').value)||'sem limite inicial', 'até', dataBR(el('ate633').value)||'sem limite final'].join(' ');
  const legenda=[filtros,titulo('bank633'),'Por '+titulo('modo633').toLowerCase()].join('   •   ');
  const data=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  btn.disabled=true;
  try{
   const logo=await imagemUrlParaDataUrlRelatorio(RELATORIO_LOGO_OFICIAL_V478)||RELATORIO_LOGO_OFICIAL_V478;
   if(!acesso()||token!==versao||user!==usuarioLogado)return;
   const css=Array.from(el('css635').sheet.cssRules,r=>r.cssText).join('\n');
   visualizarRelatorioNoBalaoSofisticatto('Análise de boletos',`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Análise de boletos • Sofisticatto</title>
    <style>${css}
    @page{size:A4 landscape;margin:9mm}
    *{print-color-adjust:exact;-webkit-print-color-adjust:exact}
    body{margin:0 auto;width:100%;font:12px Arial;color:#302850}
    @media screen{body{padding:22px;min-width:910px;max-width:1120px;box-sizing:border-box}}
    header{display:flex;align-items:center;gap:22px;border-bottom:2px solid #57499e;padding-bottom:8px}
    header img{width:122px;height:52px;object-fit:contain}
    header div{flex:1}header strong{display:block;font-size:20px;margin-bottom:5px}
    header small{text-align:right;line-height:1.6}
    .a633{margin:0;font:11px Arial}.a633 small,.a633 p{font-size:10px}
    .cards633,.plots633{margin:9px 0;gap:8px}
    .cards633{grid-template-columns:repeat(6,1fr)}
    .cards633 strong{font-size:14px;margin-top:4px}
    .cards633>div,.plots633>div{padding:9px;border-radius:8px}
    .plots633{display:block;position:relative;min-height:242px}
    .plots633>div:first-child{width:69%;min-height:242px}
    .plots633>div:last-child{position:absolute;top:0;right:0;width:30%}
    .pizza633{width:90px;height:90px;margin:6px auto}
    .bar633,.leg633{font-size:10px;min-height:0;margin:5px 0;break-inside:avoid}
    .bar633>div{height:11px}
    .a633 h3{font-size:13px;margin:7px 0 4px;break-after:avoid}
    .rol633{margin:0;max-height:none;overflow:visible}
    .a633 table{font-size:10px}.a633 table :is(th,td){padding:4px}
    .a633 th{position:static;white-space:normal}thead{display:table-header-group}tr,.cards633{break-inside:avoid}
    .a633 p{border-top:1px solid #ddd;padding-top:6px;line-height:1.4}
    </style></head><body><header><img src="${logo}" alt="Sofisticatto Cosméticos"><div><strong>Análise de boletos</strong>${legenda}</div><small>COBRANÇA BANCÁRIA<br>${data} • Brasília</small></header><main class="a633" id="graf633">${corpo}</main></body></html>`);
  }catch{alert('Não foi possível preparar a prévia. Recarregue a análise e tente novamente.')}
  finally{if(token===versao&&el('graf633').innerHTML===corpo)btn.disabled=false}
 }
 return {permitido,calcular,configurar,abrir,resumo,mes,liquidacoes};
})();
if(typeof module!=='undefined')module.exports=Analise633;
