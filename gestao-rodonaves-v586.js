/* V586: tela de renovação, sem armazenamento de senhas no navegador. */
(()=>{
 const $=id=>document.getElementById('r586'+id),url='/api/integracoes?action=gestao-rodonaves-v586';let busy=false;
 const status=t=>$('Status').textContent=t;
 const dt=v=>v?new Date(v).toLocaleString('pt-BR'):'não informada';
 function limpar(){$('Usuario').value='';$('Senha').value='';$('Senha').type='password'}
 function lock(v){busy=v;for(const id of ['Usuario','Senha','Testar','Salvar','Atualizar','Mostrar'])$(id).disabled=v;for(const b of $('Permissoes').querySelectorAll('button'))b.disabled=v;}
 async function call(b){const r=await fetch(url,{method:b?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(b?{'Content-Type':'application/json'}:{})},...(b?{body:JSON.stringify(b)}:{})});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw Object.assign(Error(j.erro||'Falha na comunicação.'),{resultados:j.resultados||[]});return j}
 function render(j){
  $('Campos').hidden=false;
  const dias=j.validade_estimada_em?Math.ceil((Date.parse(j.validade_estimada_em)-Date.now())/86400000):null;
  $('Data').textContent=(j.renovado_em?'Última renovação validada: ':'Última atualização de referência: ')+dt(j.referencia_em)+' | Vencimento estimado (90 dias): '+dt(j.validade_estimada_em)+(dias===null?'':dias<=0?' — prazo estimado vencido':' — '+dias+' dia(s) restantes')+'. A validade real depende da Rodonaves.';
  const p=$('Permissoes');p.replaceChildren();p.hidden=!j.admin;
  if(j.admin){const h=document.createElement('h3');h.textContent='Financeiro autorizado por padrão — exceções individuais';p.append(h);
   for(const u of j.usuarios||[]){const l=document.createElement('div');l.style.cssText='display:flex;gap:10px;align-items:center;justify-content:space-between;margin:8px 0;';const n=document.createElement('span');n.textContent=u.login+(u.autorizado?' — autorizado':' — sem acesso');const b=document.createElement('button');b.type='button';b.className='btn '+(u.autorizado?'azul':'verde');b.textContent=u.autorizado?'Revogar':'Autorizar';b.onclick=async()=>{if(busy||!confirm((u.autorizado?'Revogar':'Conceder')+' acesso à Rodonaves para '+u.login+'?'))return;lock(true);try{await call({operacao:'autorizar',usuario_id:u.id,autorizado:!u.autorizado});render(await call());status('Permissão atualizada.')}catch(e){status(e.message)}finally{lock(false)}};l.append(n,b);p.append(l);}
  }
  const h=$('Historico');h.replaceChildren();for(const x of j.historico||[]){const line=document.createElement('div');line.textContent=dt(x.em)+' — '+x.usuario+': '+x.acao+(x.alvo?' ('+x.alvo+')':'');h.append(line)}if(!j.historico?.length)h.textContent='Nenhuma alteração nesta central.';
 }
 async function carregar(){if(busy)return;lock(true);$('Campos').hidden=true;status('Consultando cadastro protegido…');try{render(await call());status('Cadastro localizado. A senha antiga não é exibida.')}catch(e){status(e.message)}finally{lock(false)}}
 function resultado(r){return (r||[]).map(x=>x.servico+': '+(x.ok?'OK':'falha')+(x.http_status?' (HTTP '+x.http_status+')':'')).join('\n')}
 async function executar(op){if(busy)return;const username=$('Usuario').value.trim(),password=$('Senha').value;if(!username||!password.trim()){status('Preencha usuário e senha.');return;}if(op==='salvar'&&!confirm('Testar os cinco serviços e substituir as credenciais somente se todos autenticarem?'))return;lock(true);status('Testando autenticação. Nenhuma cotação ou coleta será criada.');try{const j=await call({operacao:op,username,password});let msg=(j.salvo?'Credenciais atualizadas.':'Teste aprovado; nada foi salvo.')+'\n'+resultado(j.resultados);if(j.salvo){limpar();try{render(await call())}catch{msg+='\nAtualize a situação para conferir o histórico.'}}status(msg)}catch(e){limpar();status(e.message+'\n'+resultado(e.resultados))}finally{lock(false)}}
 window.abrirGestaoRodonavesV586=()=>{if($('Dialog').open)return;limpar();$('Campos').hidden=true;$('Dialog').showModal();carregar()};
 document.addEventListener('DOMContentLoaded',()=>{const d=$('Dialog');if(!d)return;$('Fechar').onclick=()=>{if(!busy)d.close()};d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});d.addEventListener('close',()=>{limpar();$('Campos').hidden=true;status('')});$('Atualizar').onclick=carregar;$('Testar').onclick=()=>executar('testar');$('Salvar').onclick=()=>executar('salvar');$('Mostrar').onclick=()=>{$('Senha').type=$('Senha').type==='password'?'text':'password'};});
})();
