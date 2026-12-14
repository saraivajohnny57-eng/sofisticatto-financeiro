/* V588 — central de credenciais e resumo detalhado de rastreamento. */
(()=>{
 const el=(tag,text,css)=>{const x=document.createElement(tag);if(text!=null)x.textContent=String(text);if(css)x.style.cssText=css;return x};
 const btn=(txt,fn,cor='roxo')=>{const b=el('button',txt);b.type='button';b.className='btn '+cor;b.onclick=fn;return b};
 function dialog(title){
  const d=el('dialog',null,'position:fixed;inset:0;margin:auto;border:1px solid #ddd5f4;border-radius:16px;padding:20px;width:min(720px,92vw);max-height:88vh;overflow:auto;box-sizing:border-box;color:#302852;box-shadow:0 12px 48px #0004');
  const top=el('div',null,'display:flex;align-items:center;justify-content:space-between;gap:10px;');top.append(el('h2',title,'margin:0;color:#5a4fa3;font-size:21px'),btn('Fechar',()=>d.close()));d.append(top);
  d.addEventListener('close',()=>d.remove());document.body.append(d);d.showModal();return d;
 }
 const fmt=v=>{if(!v)return 'Não informado';const s=String(v);if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s.split('-').reverse().join('/');const t=new Date(s);return Number.isFinite(+t)?t.toLocaleString('pt-BR'):s};
 window.mostrarResultadoRastreioV588=(r={},d={})=>{
  if(r.id&&typeof abrirLinhaTempoRastreio==='function'&&!d.semAtualizacao&&!d.aguardandoColeta){return abrirLinhaTempoRastreio(r.id,{resultado:d});}
  const box=dialog(d.semAtualizacao?'Consulta concluída — registro preservado':d.aguardandoColeta?'Aguardando coleta':'Rastreamento atualizado');
  box.append(el('p',d.aviso||d.statusBruto||d.ultimaOcorrencia||'Consulta concluída.','background:#f3effb;border-radius:9px;padding:12px;font-weight:bold;'));
  const grid=el('div',null,'display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;');
  const fields=[['Transportadora',r.frete_transportadoras?.nome],['Cliente / parceiro',r.parceiro_nome],['NF-e',d.numeroNfe||r.numero_nfe],['CT-e',d.numeroCte||r.numero_cte],['Protocolo / minuta',d.protocolo||d.codigoObjeto||r.protocolo_rastreio],['Método de consulta',d.metodoConsulta],['Previsão de entrega',d.previsaoEntrega?fmt(d.previsaoEntrega):r.previsao_entrega?fmt(r.previsao_entrega)+' (anterior)':(Number.isInteger(d.prazoEntregaDias)&&d.prazoEntregaDias>0?d.prazoEntregaDias+' dia(s) — prazo API, sem data':'Não informada')],['Última ocorrência',d.ultimaOcorrenciaEm?fmt(d.ultimaOcorrenciaEm):'Não informada'],['Origem',d.origem],['Destino',d.destino],['Local informado',d.local],['Data da consulta',fmt(new Date().toISOString())]];
  for(const [k,v] of fields){const x=el('div',null,'padding:9px;background:#f8f7fb;border-radius:8px;overflow-wrap:anywhere');x.append(el('small',k,'color:#6b6384;display:block'),el('strong',v??'Não informado'));grid.append(x)}box.append(grid);
  const events=Array.isArray(d.eventos)?d.eventos.slice():[];events.sort((a,b)=>(Date.parse(b.data)||0)-(Date.parse(a.data)||0));
  box.append(el('h3','Ocorrências retornadas ('+events.length+')'));
  if(!events.length)box.append(el('p','A API não retornou uma linha do tempo nesta consulta. Consulte os eventos já arquivados no painel.'));
  for(const e of events.slice(0,100)){const x=el('div',null,'border-left:3px solid #5a4fa3;padding:9px 12px;margin:8px 0;background:#f8f7fb;');x.append(el('small',fmt(e.data)),el('div',e.titulo||e.descricao||'Ocorrência','font-weight:bold'),el('div',e.descricao||''),el('small',[e.local,e.unidade,e.destino].filter(Boolean).join(' • ')));box.append(x)}
  if(events.length>100)box.append(el('p','Exibindo as 100 ocorrências mais recentes.'));
 };
 const url='/api/integracoes?action=gestao-transportadoras-v588';
 async function call(id,body){const r=await fetch(url+(id?'&id='+encodeURIComponent(id):''),{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw Error(j.erro||'Consulta indisponível.');return j}
 window.abrirGestaoTransportadorasV588=async()=>{
  const d=dialog('Gerenciar APIs — Transportadoras'),status=el('p','Consultando integrações…'),body=el('div');d.append(status,body);
  const show=txt=>status.textContent=txt;
  try{
   const j=await call();show('Financeiro e administrador • somente cadastros de produção identificados.');
   const row=(name,info,fn)=>{const x=el('div',null,'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid #e4deef');const t=el('div');t.append(el('strong',name),el('small',info,'display:block;color:#6b6384'));x.append(t);if(fn)x.append(btn('Gerenciar',fn));body.append(x)};
   row('Rodonaves','Usuário e senha • cinco autenticações',()=>{d.close();window.abrirGestaoRodonavesV586()});
   let seen=new Set();
   for(const x of j.transportadoras||[]){if(seen.has(x.id)||/rodonaves/i.test(x.nome))continue;seen.add(x.id);const enabled=x.tipo==='braspress'||(x.tipo==='ssw'&&x.ambiente==='producao');row(x.nome,enabled?(x.tipo==='braspress'?'Usuário e senha • teste por NF-e':'Senha de rastreio SSW — opção 383'):'Renovação ainda não habilitada',enabled?()=>editar(x):null)}
   row('Correios','Código de acesso e contrato — configuração Vercel; migração pendente');
   row('Alfa','Chave idr — configuração Vercel; migração pendente');
   async function editar(x){
    const p=dialog(x.nome),msg=el('p','Consultando cofre…');p.append(msg);let busy=false;
    const set=t=>msg.textContent=t;
    try{
     const info=await call(x.id);set('Última renovação validada: '+fmt(info.renovado_em));
     p.append(el('p',x.tipo==='braspress'?'Teste por uma NF-e já transportada. O login é compartilhado com a cotação.':'Renovação somente da senha de rastreamento (opção 383); não altera login e senha de cotação/coleta.'));
     function input(label,type){const l=el('label',label,'display:block;margin:10px 0');const i=el('input');i.type=type;i.autocomplete=type==='password'?'new-password':'off';i.style.cssText='display:block;width:100%;box-sizing:border-box';l.append(i);p.append(l);return i}
     const u=x.tipo==='braspress'?input('Novo usuário','text'):null,senha=input(x.tipo==='ssw'?'Nova senha de rastreio':'Nova senha','password'),nf=input('NF-e de uma mercadoria já transportada','text');nf.inputMode='numeric';
     p.append(btn('Mostrar/ocultar senha',()=>senha.type=senha.type==='password'?'text':'password','azul'));
     const actions=el('div',null,'display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;');
     async function run(op){if(busy)return;if(op==='salvar'&&!confirm('Validar e substituir somente esta credencial?'))return;busy=true;set('Consultando API sem alterar o rastreamento…');try{const j=await call(null,{id:x.id,operacao:op,username:u?.value,password:senha.value,nf:nf.value});set((j.salvo?'Credencial atualizada.':'Teste aprovado; nada salvo.')+' '+j.resultado.servico+' — HTTP '+j.resultado.http_status);if(j.salvo){senha.value='';if(u)u.value='';}}catch(e){senha.value='';set(e.message)}finally{busy=false}}
     actions.append(btn('Testar conexão',()=>run('testar'),'azul'),btn('Testar e salvar',()=>run('salvar'),'verde'));p.append(actions);
     if(info.admin){p.append(el('h3','Permissões do Financeiro'));for(const v of info.usuarios){const l=el('div',null,'display:flex;justify-content:space-between;align-items:center;margin:6px 0');l.append(el('span',v.login),btn(v.autorizado?'Revogar':'Autorizar',async()=>{if(busy||!confirm('Alterar acesso de '+v.login+'?'))return;busy=true;try{await call(null,{id:x.id,operacao:'autorizar',usuario_id:v.id,autorizado:!v.autorizado});p.close();await editar(x)}catch(e){set(e.message)}finally{busy=false}}));p.append(l)}}
     p.append(el('h3','Histórico recente'));for(const h of info.historico||[])p.append(el('div',fmt(h.em)+' — '+h.usuario+': '+h.acao+(h.alvo?' ('+h.alvo+')':'')));
     p.addEventListener('close',()=>{senha.value='';if(u)u.value=''});
    }catch(e){set(e.message)}
   }
  }catch(e){show(e.message)}
 };
})();
