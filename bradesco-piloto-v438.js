/* V438: painel único para consulta autenticada do piloto; não transmite alterações. */
(function(){
'use strict';
function montar(){
 const base=document.getElementById('regularizacaoBradescoConferenciaV424');
 if(!base||document.getElementById('bradescoPilotoV438'))return;
 const panel=document.createElement('section');panel.id='bradescoPilotoV438';
 panel.style.cssText='margin:14px 0;padding:16px;border:1px solid #b9a5d5;border-radius:12px;background:#faf8fd';
 const h=document.createElement('h4');h.textContent='Piloto Bradesco — manutenção de encargos';panel.appendChild(h);
 const p=document.createElement('p');p.textContent='O 56078-02 chegou ao PUT do Bradesco em 11/11/2026 (HTTP 412 / CBTT0797). O 56078-03 permanece aberto (código 1). Não precisa estar vencido para configurar encargos. A conferência abaixo reutiliza os resultados anteriores e NÃO transmite uma nova alteração.';panel.appendChild(p);
 const b=document.createElement('button');b.type='button';b.className='btn roxo';b.textContent='Executar conferência única 55994-01';panel.appendChild(b);

 const button484=document.createElement('button');button484.type='button';button484.className='btn roxo';
 button484.textContent='Conferência consolidada 56078-03 (sem alterar)';
 button484.style.marginLeft='8px';panel.appendChild(button484);

 const teste513=document.createElement('button');teste513.type='button';teste513.className='btn roxo';
 teste513.style.marginLeft='8px';teste513.textContent='Consultar 55937-004 — encargos (teste único)';
 panel.appendChild(teste513);
 const saida513=document.createElement('pre');
 saida513.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px;font:13px/1.5 Segoe UI,Arial,sans-serif';
 panel.appendChild(saida513);
 const download513=document.createElement('button');download513.type='button';download513.className='btn roxo';
 download513.textContent='Baixar resultado 55937-004 (TXT)';download513.disabled=true;panel.appendChild(download513);
 let texto513='';
 download513.onclick=()=>{if(!texto513)return;
  const url=URL.createObjectURL(new Blob([texto513],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_55937-004_V513.txt';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 
 const titulo515=document.createElement('h4');titulo515.textContent='V516 — Recuperação segura do primeiro PUT 605,84-02';
 panel.appendChild(titulo515);
 const prepara515=document.createElement('button');prepara515.type='button';prepara515.className='btn roxo';
 prepara515.textContent='Preparar PUT real 605,84-02 (não envia)';panel.appendChild(prepara515);
 const confirma515=document.createElement('button');confirma515.type='button';confirma515.className='btn roxo';
 confirma515.style.marginLeft='8px';confirma515.textContent='Confirmar UMA alteração real no Bradesco';
 confirma515.disabled=true;panel.appendChild(confirma515);
 
 const evidencia515=document.createElement('button');evidencia515.type='button';evidencia515.className='btn roxo';
 evidencia515.style.marginLeft='8px';evidencia515.textContent='Baixar request/response reais (TXT)';
 panel.appendChild(evidencia515);
 evidencia515.onclick=async()=>{
  evidencia515.disabled=true;
  try{
   const j=await bradescoReqProducao('exportar-evidencia-put-60584-v515',{nosso_numero:'62860000010'});
   const texto=['BRADESCO — WF-99571 — EVIDÊNCIA REAL V515',
    'Estado: '+j.estado,'HTTP PUT: '+(j.status_http??'NÃO CONFIRMADO'),
    'Transmissão bancária confirmada por resposta: '+(j.transmissao_confirmada?'SIM':'NÃO'),
    'AVISO: '+j.aviso,'Hash: '+j.hash,'CURL (SANITIZADO):',j.curl_sanitizado||'NÃO DISPONÍVEL',
    'REQUEST JSON ORIGINAL:',JSON.stringify(j.request||null,null,2),
    'RESPONSE JSON ORIGINAL:',JSON.stringify(j.response||null,null,2)].join('\n');
   const url=URL.createObjectURL(new Blob([texto],{type:'text/plain;charset=utf-8'}));
   const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_60584-02_Request_Response_Reais_V515.txt';
   document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){alert('Evidência indisponível: '+String(e.message||e));}
  finally{evidencia515.disabled=false;}
 };


 const auditar520=document.createElement('button');
 auditar520.type='button';auditar520.className='btn azul';
 auditar520.style.marginLeft='8px';
 auditar520.textContent='Auditar campos completos do PUT (sem enviar)';
 panel.appendChild(auditar520);
 auditar520.onclick=async()=>{
  auditar520.disabled=true;
  try{
   const j=await bradescoReqProducao('auditar-integridade-put-v520',{nosso_numero:'62860000010'});
   const linhas=(j.campos||[]).map(x=>[
     x.validacao_pendente?'PENDENTE':'OK',
     x.campo,
     x.fonte_original,
     x.enviado?'no PUT':'ausente do PUT',
     x.valor_confere===null?'sem comparação':x.valor_confere?'valor preservado':'valor diferente'
   ].join(' | '));
   registro515.textContent=[
      'V520 — AUDITORIA DO PUT REAL (SOMENTE LEITURA)',
      'Transmissão nesta conferência: NÃO',
      'Resultado anterior: '+j.status_real,
      'Campos comparados: '+j.total_campos,
      'Campos pendentes de confirmação: '+j.campos_sem_confirmacao,
      'JSON original de emissão arquivado: '+(j.possui_json_emissao_original?'SIM':'NÃO'),
      ...linhas,
      'Próxima etapa: confirmar com o Bradesco os códigos e campos sem retorno antes de preparar novo PUT.'
   ].join('\n');
  }catch(e){registro515.textContent='Diagnóstico não concluído: '+String(e.message||e)+'; nenhum PUT enviado.'}
  finally{auditar520.disabled=false;}
 };

 const titulo521=document.createElement('h4');titulo521.textContent='V522 — Recuperação segura 56179-01 | negativação = 0';panel.appendChild(titulo521);
 const caixa521=document.createElement('pre');caixa521.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa521.textContent='R$ 1.718,07 • vencimento 09/11/2026 • consulta antes de transmitir. A tentativa V521 falhou antes do PUT. A recuperação é única e exige o mesmo payload e nova consulta.';panel.appendChild(caixa521);
 let hash521='';
 const mk521=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const prep521=mk521('Preparar 56179-01 (sem PUT)',async()=>{hash521='';put521.disabled=true;prep521.disabled=true;caixa521.textContent='Consultando título e conferindo dados…';try{const j=await bradescoReqProducao('preparar-put-56179-v521',{nosso_numero:'62790000004'});caixa521.textContent=[j.estado,'Recuperação sem envio anterior: '+(j.recuperacao_segura?'SIM':'NÃO'),'Juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia | multa '+(j.resumo?.multa_percentual??'?')+'%','Código negativação: '+(j.resumo?.codigo_negativacao??'?'),...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[]),j.mensagem||''].join('\n');if(j.pronto&&j.hash){hash521=j.hash;put521.disabled=false}}catch(e){caixa521.textContent=String(e.message||e)}finally{prep521.disabled=false}});
 const put521=mk521('Confirmar UMA alteração 56179-01',async()=>{if(!hash521||!confirm('Alterar somente juros R$ 2,86/dia e multa 2% do título 56179-01, com código de negativação 0 conforme Bradesco? Uma tentativa, sem reenvio.'))return;const h=hash521;hash521='';put521.disabled=true;prep521.disabled=true;caixa521.textContent='Consultando novamente e executando PUT único…';try{const j=await bradescoReqProducao('confirmar-put-56179-v521',{nosso_numero:'62790000004',hash_previa:h,confirmacao:'CONFIRMO PUT 56179-01'});caixa521.textContent=JSON.stringify(j,null,2)}catch(e){caixa521.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{prep521.disabled=false}});put521.disabled=true;
 mk521('Consultar resultado 56179-01 (sem PUT)',async()=>{try{caixa521.textContent='Consultando…';const j=await bradescoReqProducao('consultar-put-56179-v521',{nosso_numero:'62790000004'});caixa521.textContent=JSON.stringify(j,null,2)}catch(e){caixa521.textContent=String(e.message||e)}});
 mk521('Baixar relatório de resultado V522 (TXT)',async()=>{try{const j=await bradescoReqProducao('exportar-put-56179-v521',{nosso_numero:'62790000004'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56179-01_V521.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa521.textContent=String(e.message||e)}});

 const titulo523=document.createElement('h4');titulo523.textContent='V523 — Aviso sacado vazio — 56179-01';panel.appendChild(titulo523);
 const caixa523=document.createElement('pre');caixa523.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa523.textContent='R$ 1.718,07 • vencimento 09/11/2026 • consulta antes de transmitir. V522 rejeitada com CBTT0909. V523 altera somente indicadorAvisoSacado para string vazia.';panel.appendChild(caixa523);
 let hash523='';
 const mk523=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const prep523=mk523('Preparar 56179-01 (sem PUT)',async()=>{hash523='';put523.disabled=true;prep523.disabled=true;caixa523.textContent='Consultando título e conferindo dados…';try{const j=await bradescoReqProducao('preparar-put-56179-v523',{nosso_numero:'62790000004'});caixa523.textContent=[j.estado,'Aviso sacado: string vazia','Juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia | multa '+(j.resumo?.multa_percentual??'?')+'%','Código negativação: '+(j.resumo?.codigo_negativacao??'?'),...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[]),j.mensagem||''].join('\n');if(j.pronto&&j.hash){hash523=j.hash;put523.disabled=false}}catch(e){caixa523.textContent=String(e.message||e)}finally{prep523.disabled=false}});
 const put523=mk523('Confirmar UMA alteração V523 56179-01',async()=>{if(!hash523||!confirm('Alterar somente juros R$ 2,86/dia e multa 2% do título 56179-01, com aviso sacado vazio e negativação 0 conforme Bradesco? Uma tentativa, sem reenvio.'))return;const h=hash523;hash523='';put523.disabled=true;prep523.disabled=true;caixa523.textContent='Consultando novamente e executando PUT único…';try{const j=await bradescoReqProducao('confirmar-put-56179-v523',{nosso_numero:'62790000004',hash_previa:h,confirmacao:'CONFIRMO PUT V523 56179-01'});caixa523.textContent=JSON.stringify(j,null,2)}catch(e){caixa523.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{prep523.disabled=false}});put523.disabled=true;
 mk523('Consultar resultado 56179-01 (sem PUT)',async()=>{try{caixa523.textContent='Consultando…';const j=await bradescoReqProducao('consultar-put-56179-v523',{nosso_numero:'62790000004'});caixa523.textContent=JSON.stringify(j,null,2)}catch(e){caixa523.textContent=String(e.message||e)}});
 mk523('Baixar relatório de resultado V523 (TXT)',async()=>{try{const j=await bradescoReqProducao('exportar-put-56179-v523',{nosso_numero:'62790000004'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56179-01_V523.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa523.textContent=String(e.message||e)}});

 const titulo524=document.createElement('h4');titulo524.textContent='V524 — Endereço sem duplicação — 56179-01';panel.appendChild(titulo524);
 const caixa524=document.createElement('pre');caixa524.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa524.textContent='R$ 1.718,07 • vencimento 09/11/2026 • consulta antes de transmitir. V523 rejeitada com CBTT0441. V524 remove somente a repetição do número 948.';panel.appendChild(caixa524);
 let hash524='';
 const mk524=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const prep524=mk524('Preparar 56179-01 (sem PUT)',async()=>{hash524='';put524.disabled=true;prep524.disabled=true;caixa524.textContent='Consultando título e conferindo dados…';try{const j=await bradescoReqProducao('preparar-put-56179-v524',{nosso_numero:'62790000004'});caixa524.textContent=[j.estado,'Endereço: '+(j.resumo?.endereco_normalizado||'não validado'),'Aviso sacado: string vazia','Juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia | multa '+(j.resumo?.multa_percentual??'?')+'%','Código negativação: '+(j.resumo?.codigo_negativacao??'?'),...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[]),j.mensagem||''].join('\n');if(j.pronto&&j.hash){hash524=j.hash;put524.disabled=false}}catch(e){caixa524.textContent=String(e.message||e)}finally{prep524.disabled=false}});
 const put524=mk524('Confirmar UMA alteração V524 56179-01',async()=>{if(!hash524||!confirm('Corrigir a repetição do número 948 e alterar juros R$ 2,86/dia e multa 2% do título 56179-01, com aviso sacado vazio e negativação 0 conforme Bradesco? Uma tentativa, sem reenvio.'))return;const h=hash524;hash524='';put524.disabled=true;prep524.disabled=true;caixa524.textContent='Consultando novamente e executando PUT único…';try{const j=await bradescoReqProducao('confirmar-put-56179-v524',{nosso_numero:'62790000004',hash_previa:h,confirmacao:'CONFIRMO PUT V524 56179-01'});caixa524.textContent=JSON.stringify(j,null,2)}catch(e){caixa524.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{prep524.disabled=false}});put524.disabled=true;
 mk524('Consultar resultado 56179-01 (sem PUT)',async()=>{try{caixa524.textContent='Consultando…';const j=await bradescoReqProducao('consultar-put-56179-v524',{nosso_numero:'62790000004'});caixa524.textContent=JSON.stringify(j,null,2)}catch(e){caixa524.textContent=String(e.message||e)}});
 mk524('Baixar relatório de resultado V524 (TXT)',async()=>{try{const j=await bradescoReqProducao('exportar-put-56179-v524',{nosso_numero:'62790000004'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56179-01_V524.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa524.textContent=String(e.message||e)}});

 const titulo525=document.createElement('h4');titulo525.textContent='V525 — Endereço conforme Correios — 56179-01';panel.appendChild(titulo525);
 const caixa525=document.createElement('pre');caixa525.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa525.textContent='R$ 1.718,07 • vencimento 09/11/2026 • consulta antes de transmitir. V524 rejeitada com CBTT0441. V525 utiliza avenida por extenso e bairro Pedreira conforme Correios; CEP e agência preservados.';panel.appendChild(caixa525);
 let hash525='';
 const mk525=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const prep525=mk525('Preparar 56179-01 (sem PUT)',async()=>{hash525='';put525.disabled=true;prep525.disabled=true;caixa525.textContent='Consultando título e conferindo dados…';try{const j=await bradescoReqProducao('preparar-put-56179-v525',{nosso_numero:'62790000004'});caixa525.textContent=[j.estado,'Endereço: '+(j.resumo?.endereco_normalizado||'não validado'),'Aviso sacado: string vazia','Juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia | multa '+(j.resumo?.multa_percentual??'?')+'%','Código negativação: '+(j.resumo?.codigo_negativacao??'?'),...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[]),j.mensagem||''].join('\n');if(j.pronto&&j.hash){hash525=j.hash;put525.disabled=false}}catch(e){caixa525.textContent=String(e.message||e)}finally{prep525.disabled=false}});
 const put525=mk525('Confirmar UMA alteração V525 56179-01',async()=>{if(!hash525||!confirm('Usar AVENIDA MARQUES DE HERVAL 948 PEDREIRA, preservar CEP e alterar juros R$ 2,86/dia e multa 2% do título 56179-01, com aviso sacado vazio e negativação 0 conforme Bradesco? Uma tentativa, sem reenvio.'))return;const h=hash525;hash525='';put525.disabled=true;prep525.disabled=true;caixa525.textContent='Consultando novamente e executando PUT único…';try{const j=await bradescoReqProducao('confirmar-put-56179-v525',{nosso_numero:'62790000004',hash_previa:h,confirmacao:'CONFIRMO PUT V525 56179-01'});caixa525.textContent=JSON.stringify(j,null,2)}catch(e){caixa525.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{prep525.disabled=false}});put525.disabled=true;
 mk525('Consultar resultado 56179-01 (sem PUT)',async()=>{try{caixa525.textContent='Consultando…';const j=await bradescoReqProducao('consultar-put-56179-v525',{nosso_numero:'62790000004'});caixa525.textContent=JSON.stringify(j,null,2)}catch(e){caixa525.textContent=String(e.message||e)}});
 mk525('Baixar relatório de resultado V525 (TXT)',async()=>{try{const j=await bradescoReqProducao('exportar-put-56179-v525',{nosso_numero:'62790000004'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56179-01_V525.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa525.textContent=String(e.message||e)}});

 const titulo526=document.createElement('h4');titulo526.textContent='V526 — Teste de encargos — 56348-01';panel.appendChild(titulo526);
 const caixa526=document.createElement('pre');caixa526.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa526.textContent='R$ 504,30 • vencimento 14/11/2026 • consulta antes de transmitir. Novo candidato em Goiânia/GO. Consulta atual antes do PUT, sem alterar endereço ou CEP.';panel.appendChild(caixa526);
 let hash526='';
 const mk526=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const prep526=mk526('Preparar 56348-01 (sem PUT)',async()=>{hash526='';put526.disabled=true;prep526.disabled=true;caixa526.textContent='Consultando título e conferindo dados…';try{const j=await bradescoReqProducao('preparar-put-56348-v526',{nosso_numero:'62880000015'});caixa526.textContent=[j.estado,'CEP e endereço originais preservados','Aviso sacado: string vazia','Juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia | multa '+(j.resumo?.multa_percentual??'?')+'%','Código negativação: '+(j.resumo?.codigo_negativacao??'?'),'Validações aprovadas: '+(j.checks||[]).filter(x=>x.estado==='OK').length+'/'+(j.checks||[]).length,...(j.checks||[]).filter(x=>x.estado!=='OK').map(x=>x.campo+' | '+x.info),...(j.falhas||[]),j.mensagem||''].join('\n');if(j.pronto&&j.hash){hash526=j.hash;put526.disabled=false}}catch(e){caixa526.textContent=String(e.message||e)}finally{prep526.disabled=false}});
 const put526=mk526('Confirmar UMA alteração V526 56348-01',async()=>{if(!hash526||!confirm('Preservar endereço e CEP originais e alterar juros R$ 0,84/dia e multa 2% do título 56348-01, com aviso sacado vazio e negativação 0 conforme Bradesco? Uma tentativa, sem reenvio.'))return;const h=hash526;hash526='';put526.disabled=true;prep526.disabled=true;caixa526.textContent='Consultando novamente e executando PUT único…';try{const j=await bradescoReqProducao('confirmar-put-56348-v526',{nosso_numero:'62880000015',hash_previa:h,confirmacao:'CONFIRMO PUT V526 56348-01'});caixa526.textContent=JSON.stringify(j,null,2)}catch(e){caixa526.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{prep526.disabled=false}});put526.disabled=true;
 mk526('Consultar resultado 56348-01 (sem PUT)',async()=>{try{caixa526.textContent='Consultando…';const j=await bradescoReqProducao('consultar-put-56348-v526',{nosso_numero:'62880000015'});caixa526.textContent=JSON.stringify(j,null,2)}catch(e){caixa526.textContent=String(e.message||e)}});
 mk526('Baixar relatório de resultado V526 (TXT)',async()=>{try{const j=await bradescoReqProducao('exportar-put-56348-v526',{nosso_numero:'62880000015'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56348-01_V526.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa526.textContent=String(e.message||e)}});

 const titulo527=document.createElement('h4');titulo527.textContent='V527 — Manutenção conforme suporte — 56348-01';panel.appendChild(titulo527);
 const caixa527=document.createElement('pre');caixa527.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa527.textContent='R$ 504,30 • 14/11/2026 • V526 rejeitada CBTT0441. Proposta: CEP/sufixo 0 e endereço vazio conforme orientação de campos não utilizados; juros percentuais 5% e multa 2% na escala do e-mail de 10/11. Preservação cadastral e escala precisam ser verificadas após PUT.';panel.appendChild(caixa527);
 let hash527='',busy527=false;
 const mk527=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const show527=j=>{const p=j.put_anterior||{estado:j.estado,http:j.http_status_put,codigo:j.codigo_retorno,resposta:j.resposta_banco};const c=j.comparacao;return ['RESULTADO: '+j.estado,'PUT: '+(p.estado??'sem tentativa')+' | HTTP '+(p.http??'—')+' | '+(p.codigo??'—'),j.descricao||'',p.resposta?JSON.stringify(p.resposta,null,2):'',j.consulta?'CONSULTA POSTERIOR: '+JSON.stringify(j.consulta,null,2):'',c?'Encargos conferem: '+(c.encargos_ok?'SIM':'NÃO')+' | Cadastro preservado: '+(c.preservados?'SIM':'NÃO'):'Comparação ainda indisponível',...(c?.encargos||[]).map(x=>x.campo+': '+x.antes+' → '+x.depois+' | esperado '+x.esperado+' | '+(x.confere?'OK':'DIVERGENTE')),...(c?.campos||[]).map(x=>x.campo+': '+(x.preservado?'PRESERVADO':'DIVERGENTE')+(x.antes!==undefined?' ('+x.antes+' → '+x.depois+')':'')),j.erro_consulta||'',j.proxima_acao||''].filter(Boolean).join('\n')};
 const prep527=mk527('Conferir e preparar 56348-01',async()=>{if(busy527)return;busy527=true;hash527='';put527.disabled=true;prep527.disabled=true;caixa527.textContent='Consultando banco e comparando evidência V526…';try{const j=await bradescoReqProducao('preparar-put-56348-v527',{nosso_numero:'62880000015'});caixa527.textContent=[j.estado,'CEP original: '+(j.resumo?.cep_original??'—')+' | envio: 0 + 0; endereço vazio','Juros: 5% ao mês | PUT 50000 | consulta esperada 500','Multa: 2% | PUT 20000 | consulta esperada 200',j.resumo?.observacao||'',...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[])].join('\n');if(j.pronto&&j.hash){hash527=j.hash;put527.disabled=false}}catch(e){caixa527.textContent=String(e.message||e)}finally{busy527=false;prep527.disabled=false}});
 const put527=mk527('Executar alteração e conferir resultado',async()=>{if(busy527||!hash527||!confirm('56348-01: enviar endereço vazio, CEP/sufixo 0, juros percentuais 5% (50000) e multa 2% (20000), conforme orientações do suporte. A preservação cadastral e a escala não estão comprovadas. Uma tentativa real, com consulta posterior; se houver divergência, não repetir. Confirma?'))return;busy527=true;const h=hash527;hash527='';put527.disabled=true;prep527.disabled=true;caixa527.textContent='Reconsultando, transmitindo PUT único e conferindo retorno…';try{const j=await bradescoReqProducao('confirmar-put-56348-v527',{nosso_numero:'62880000015',hash_previa:h,confirmacao:'CONFIRMO PUT V527 56348-01 CAMPOS NEUTROS'});caixa527.textContent=show527(j)}catch(e){caixa527.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{busy527=false;prep527.disabled=false}});put527.disabled=true;
 mk527('Consultar resultado (sem PUT)',async()=>{if(busy527)return;busy527=true;try{const j=await bradescoReqProducao('consultar-put-56348-v527',{nosso_numero:'62880000015'});caixa527.textContent=show527(j)}catch(e){caixa527.textContent=String(e.message||e)}finally{busy527=false}});
 mk527('Baixar relatório de resultado V527 (TXT)',async()=>{if(busy527)return;busy527=true;try{const j=await bradescoReqProducao('exportar-put-56348-v527',{nosso_numero:'62880000015'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56348-01_V527.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa527.textContent=String(e.message||e)}finally{busy527=false}});
 const titulo528=document.createElement('h4');titulo528.textContent='V528 — Escala de encargos corrigida — 56348-01';panel.appendChild(titulo528);
 const caixa528=document.createElement('pre');caixa528.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa528.textContent='R$ 504,30 • 14/11/2026 • V527 rejeitada CBTT0741. Proposta: CEP/sufixo 0 e endereço vazio conforme orientação de campos não utilizados; juros percentuais 5% e multa 2% na escala candidata de duas casas observada na carteira. Preservação cadastral e escala precisam ser verificadas após PUT.';panel.appendChild(caixa528);
 let hash528='',busy528=false;
 const mk528=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const show528=j=>{const p=j.put_anterior||{estado:j.estado,http:j.http_status_put,codigo:j.codigo_retorno,resposta:j.resposta_banco};const c=j.comparacao;return ['RESULTADO: '+j.estado,'PUT: '+(p.estado??'sem tentativa')+' | HTTP '+(p.http??'—')+' | '+(p.codigo??'—'),j.descricao||'',p.resposta?JSON.stringify(p.resposta,null,2):'',j.consulta?'CONSULTA POSTERIOR: '+JSON.stringify(j.consulta,null,2):'',c?'Encargos conferem: '+(c.encargos_ok?'SIM':'NÃO')+' | Cadastro preservado: '+(c.preservados?'SIM':'NÃO'):'Comparação ainda indisponível',...(c?.encargos||[]).map(x=>x.campo+': '+x.antes+' → '+x.depois+' | esperado '+x.esperado+' | '+(x.confere?'OK':'DIVERGENTE')),...(c?.campos||[]).map(x=>x.campo+': '+(x.preservado?'PRESERVADO':'DIVERGENTE')+(x.antes!==undefined?' ('+x.antes+' → '+x.depois+')':'')),j.erro_consulta||'',j.proxima_acao||''].filter(Boolean).join('\n')};
 const prep528=mk528('Conferir e preparar 56348-01',async()=>{if(busy528)return;busy528=true;hash528='';put528.disabled=true;prep528.disabled=true;caixa528.textContent='Consultando banco e comparando evidência V527…';try{const j=await bradescoReqProducao('preparar-put-56348-v528',{nosso_numero:'62880000015'});caixa528.textContent=[j.estado,'CEP original: '+(j.resumo?.cep_original??'—')+' | envio: 0 + 0; endereço vazio','Juros: 5% ao mês | PUT 500 | consulta esperada 500','Multa: 2% | PUT 200 | consulta esperada 200',j.resumo?.observacao||'',...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[])].join('\n');if(j.pronto&&j.hash){hash528=j.hash;put528.disabled=false}}catch(e){caixa528.textContent=String(e.message||e)}finally{busy528=false;prep528.disabled=false}});
 const put528=mk528('Executar alteração e conferir resultado',async()=>{if(busy528||!hash528||!confirm('56348-01: enviar endereço vazio, CEP/sufixo 0, juros percentuais 5% (500) e multa 2% (200), na escala candidata de duas casas observada na carteira. A preservação cadastral e a escala não estão comprovadas. Uma tentativa real, com consulta posterior; se houver divergência, não repetir. Confirma?'))return;busy528=true;const h=hash528;hash528='';put528.disabled=true;prep528.disabled=true;caixa528.textContent='Reconsultando, transmitindo PUT único e conferindo retorno…';try{const j=await bradescoReqProducao('confirmar-put-56348-v528',{nosso_numero:'62880000015',hash_previa:h,confirmacao:'CONFIRMO PUT V528 56348-01 ESCALA 500 200'});caixa528.textContent=show528(j)}catch(e){caixa528.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{busy528=false;prep528.disabled=false}});put528.disabled=true;
 mk528('Consultar resultado (sem PUT)',async()=>{if(busy528)return;busy528=true;try{const j=await bradescoReqProducao('consultar-put-56348-v528',{nosso_numero:'62880000015'});caixa528.textContent=show528(j)}catch(e){caixa528.textContent=String(e.message||e)}finally{busy528=false}});
 mk528('Baixar relatório de resultado V528 (TXT)',async()=>{if(busy528)return;busy528=true;try{const j=await bradescoReqProducao('exportar-put-56348-v528',{nosso_numero:'62880000015'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56348-01_V528.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa528.textContent=String(e.message||e)}finally{busy528=false}});
 const titulo529=document.createElement('h4');titulo529.textContent='V529 — Validação interestadual — 56179-01';panel.appendChild(titulo529);
 const caixa529=document.createElement('pre');caixa529.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';caixa529.textContent='R$ 1.718,07 • 09/11/2026 • V528 confirmada no piloto GO; agora piloto PA. Proposta: CEP/sufixo 0 e endereço vazio conforme orientação de campos não utilizados; juros percentuais 5% e multa 2% na escala aceita na V528. Preservação cadastral e escala precisam ser verificadas após PUT.';panel.appendChild(caixa529);
 let hash529='',busy529=false;
 const mk529=(txt,fn)=>{const b=document.createElement('button');b.type='button';b.className='btn roxo';b.style.margin='4px';b.textContent=txt;b.onclick=fn;panel.appendChild(b);return b};
 const show529=j=>{const p=j.put_anterior||{estado:j.estado,http:j.http_status_put,codigo:j.codigo_retorno,resposta:j.resposta_banco};const c=j.comparacao;return ['RESULTADO: '+j.estado,'PUT: '+(p.estado??'sem tentativa')+' | HTTP '+(p.http??'—')+' | '+(p.codigo??'—'),j.descricao||'',p.resposta?JSON.stringify(p.resposta,null,2):'',j.consulta?'CONSULTA POSTERIOR: '+JSON.stringify(j.consulta,null,2):'',c?'Encargos conferem: '+(c.encargos_ok?'SIM':'NÃO')+' | Cadastro preservado: '+(c.preservados?'SIM':'NÃO'):'Comparação ainda indisponível',...(c?.encargos||[]).map(x=>x.campo+': '+x.antes+' → '+x.depois+' | esperado '+x.esperado+' | '+(x.confere?'OK':'DIVERGENTE')),...(c?.campos||[]).map(x=>x.campo+': '+(x.preservado?'PRESERVADO':'DIVERGENTE')+(x.antes!==undefined?' ('+x.antes+' → '+x.depois+')':'')),j.erro_consulta||'',j.proxima_acao||''].filter(Boolean).join('\n')};
 const prep529=mk529('Conferir e preparar 56179-01',async()=>{if(busy529)return;busy529=true;hash529='';put529.disabled=true;prep529.disabled=true;caixa529.textContent='Consultando banco e comparando evidência V525 e sucesso V528…';try{const j=await bradescoReqProducao('preparar-put-56179-v529',{nosso_numero:'62790000004'});caixa529.textContent=[j.estado,'CEP original: '+(j.resumo?.cep_original??'—')+' | envio: 0 + 0; endereço vazio','Juros: 5% ao mês | PUT 500 | consulta esperada 500','Multa: 2% | PUT 200 | consulta esperada 200',j.resumo?.observacao||'',...(j.checks||[]).map(x=>x.estado+' | '+x.campo+' | '+x.info),...(j.falhas||[])].join('\n');if(j.pronto&&j.hash){hash529=j.hash;put529.disabled=false}}catch(e){caixa529.textContent=String(e.message||e)}finally{busy529=false;prep529.disabled=false}});
 const put529=mk529('Executar alteração e conferir resultado',async()=>{if(busy529||!hash529||!confirm('56179-01: enviar endereço vazio, CEP/sufixo 0, juros percentuais 5% (500) e multa 2% (200), na escala candidata de duas casas observada na carteira. A configuração foi aceita no piloto anterior; a preservação cadastral deste título será conferida. Uma tentativa real, com consulta posterior; se houver divergência, não repetir. Confirma?'))return;busy529=true;const h=hash529;hash529='';put529.disabled=true;prep529.disabled=true;caixa529.textContent='Reconsultando, transmitindo PUT único e conferindo retorno…';try{const j=await bradescoReqProducao('confirmar-put-56179-v529',{nosso_numero:'62790000004',hash_previa:h,confirmacao:'CONFIRMO PUT V529 56179-01 ESCALA 500 200'});caixa529.textContent=show529(j)}catch(e){caixa529.textContent=String(e.message||e)+' — NÃO retransmitir. Consulte o resultado.'}finally{busy529=false;prep529.disabled=false}});put529.disabled=true;
 mk529('Consultar resultado (sem PUT)',async()=>{if(busy529)return;busy529=true;try{const j=await bradescoReqProducao('consultar-put-56179-v529',{nosso_numero:'62790000004'});caixa529.textContent=show529(j)}catch(e){caixa529.textContent=String(e.message||e)}finally{busy529=false}});
 mk529('Baixar relatório de resultado V529 (TXT)',async()=>{if(busy529)return;busy529=true;try{const j=await bradescoReqProducao('exportar-put-56179-v529',{nosso_numero:'62790000004'});const url=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_56179-01_V529.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){caixa529.textContent=String(e.message||e)}finally{busy529=false}});
 const registro515=document.createElement('pre');registro515.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:12px;font:13px/1.5 Segoe UI,Arial,sans-serif';
 registro515.textContent='A prévia fará uma consulta atualizada, sem PUT. Ao confirmar, o banco será consultado novamente e, se tudo permanecer idêntico, haverá uma única tentativa real, sem reenvio automático.';
 panel.appendChild(registro515);
 let hash515='';
 prepara515.onclick=async()=>{
  prepara515.disabled=true;confirma515.disabled=true;hash515='';
  registro515.textContent='Conferindo valores atuais e preparando o payload integral...';
  try{
   const j=await bradescoReqProducao('preparar-put-60584-v515',{nosso_numero:'62860000010'});
   const lista=(j.checks||[]).map(c=>c.estado+' | '+c.campo+' | '+c.info);
   registro515.textContent=['V516 — PRÉVIA, NENHUMA ALTERAÇÃO ENVIADA',
    'Recuperação da reserva anterior: '+(j.recuperacao_segura?'SIM — sem PUT enviado anteriormente':'NÃO'),
    'Estado: '+j.estado,'Valores propostos: juros R$ '+(j.resumo?.juros_dia_reais??'?')+'/dia (equivalente a 5% a.m. pela regra usada na emissão)',
    'Multa: '+(j.resumo?.multa_percentual??'?')+'% | valor codificado: '+(j.resumo?.valor_multa_enviado??'?')+' (2 casas)',
    'Códigos bancários atuais: juros '+(j.resumo?.juros_anterior_cod??'?')+' valor '+(j.resumo?.juros_anterior_valor??'?')+
    '; multa '+(j.resumo?.multa_anterior_cod??'?')+' valor '+(j.resumo?.multa_anterior_valor??'?'),
    ...lista,'Bloqueios: '+(j.falhas||[]).join('; '),
    'Hash do payload: '+(j.hash||'não gerado')].join('\n');
   if(j.pronto&&j.hash){hash515=j.hash;confirma515.disabled=false;}
  }catch(e){registro515.textContent='Prévia não concluída: '+String(e.message||e)+'. PUT não enviado.';}
  finally{prepara515.disabled=false;}
 };
 confirma515.onclick=async()=>{
  if(!hash515)return;
  const msg='ATENÇÃO: ALTERAÇÃO REAL DO BOLETO 60584-02 NO BRADESCO.\n\n' +
   'Juros diários propostos: R$ 1,00 (equivalente aproximado a 5% ao mês, conforme padrão da carteira).\n' +
   'Multa: 2%.\nVencimento e nominal serão preservados.\n\n' +
   'A reserva anterior falhou ANTES de enviar o PUT. O sistema só reutilizará essa reserva se o hash continuar igual, e fará UMA tentativa real, sem reenvio automático.\n\nConfirmar?';
  if(!window.confirm(msg))return;
  confirma515.disabled=true;prepara515.disabled=true;
  registro515.textContent='Executando UMA alteração real controlada. Não recarregue a página.';
  try{
   const j=await bradescoReqProducao('confirmar-put-60584-v515',{
    nosso_numero:'62860000010',hash_previa:hash515,confirmacao:'CONFIRMO PUT 60584-02'});
   registro515.textContent=['RESULTADO DA PRIMEIRA ALTERAÇÃO REAL','Estado: '+(j.estado||'não informado'),
    'HTTP PUT: '+(j.http_status_put??'não enviado'),
    'Código banco: '+(j.codigo_retorno||j.codigo_erro||'—'),
    'Aceito: '+(j.aceito===true?'SIM':j.aceito===false?'NÃO':'NÃO CONFIRMADO'),
    'Consulta posterior: '+(j.consulta_posterior||'—'),
    'Detalhe: '+(j.descricao||j.mensagem||'—'),
    'Próxima ação: '+(j.proxima_acao||'NÃO repetir o PUT')].join('\n');
  }catch(e){registro515.textContent='Não foi possível confirmar o resultado: '+String(e.message||e)+'. NÃO repita o PUT; verificar histórico V515.';}
  finally{hash515='';}
 };

teste513.onclick=async()=>{
  teste513.disabled=true;saida513.textContent='Uma consulta individual no Bradesco, sem PUT...';
  try{
   if(typeof bradescoReqProducao!=='function')throw Error('Autorização bancária não disponível');
   const j=await bradescoReqProducao('preflight-55937-v513',{nosso_numero:'13625803774'});
   texto513=[
    'SOFISTICATTO | BRADESCO WF-99571 | V513',
    'Título: 55937-004 | Nosso Número: 13625803774',
    'Status: '+(j.status||'indisponível')+' | HTTP: '+(j.http_status??'sem resposta'),
    'Referência da consulta: BANCO (sem registro local)',
    'Situação: '+(j.titulo?.status_bancario||'não confirmado'),
    'Valor nominal: '+(j.titulo?.valor_nominal??'não confirmado'),
    'Vencimento original: '+(j.titulo?.vencimento_original||'não confirmado'),
    'Emissão original: '+(j.titulo?.data_emissao||'não confirmada'),
    'Espécie: '+(j.titulo?.especie||'não confirmada'),
    'PUT: NÃO EXECUTADO | HTTP PUT: NÃO EXISTE',
    'Erro consulta: '+(j.codigo_erro||'nenhum'),
    '--- TODOS OS CAMPOS ---',
    ...(j.checks||[]).map(v=>v.estado+' | '+v.campo+' | '+v.detalhe),
    '--- IMPEDIMENTOS ---',
    ...(j.impedimentos||[]).map(v=>'- '+v),
    'Próxima ação: '+(j.proxima_acao||'Conferir os campos pendentes antes do PUT.')
   ].join('\n');
   saida513.textContent=texto513;download513.disabled=false;
  }catch(e){saida513.textContent='Não foi possível concluir a consulta: '+String(e.message||e)+'. Nenhum PUT enviado.';}
  finally{teste513.disabled=false;}
 };

 const audit484=document.createElement('pre');audit484.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:12px;font:13px/1.5 Segoe UI,Arial,sans-serif';
 audit484.setAttribute('aria-live','polite');panel.appendChild(audit484);
 let relatorioV508='';
 const baixarV508=document.createElement('button');baixarV508.type='button';
 baixarV508.className='btn roxo';baixarV508.style.marginLeft='8px';
 baixarV508.textContent='Baixar relatório técnico TXT';baixarV508.disabled=true;
 panel.appendChild(baixarV508);
 baixarV508.onclick=()=>{
  if(!relatorioV508)return;
  const url=URL.createObjectURL(new Blob([relatorioV508],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='Bradesco_WF-99571_Teste_Unico_56078-03_V510.txt';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 };
 button484.onclick=async()=>{
  button484.disabled=true;audit484.textContent='Consultando o registro original no Bradesco (somente leitura)...';
  try{
   if(typeof bradescoReqProducao!=='function')throw new Error('Autorização de integração indisponível. Atualize a página.');
   const j=await bradescoReqProducao('teste-unico-encargos-v508',{numero_nf:'56078',parcela:3});
   const u=j.diagnostico_unico_v508;
   if(!u)throw Error('Servidor ainda não publicou V508. Nenhum PUT enviado.');
   const lista=Array.isArray(u.detalhe_todas_verificacoes)?u.detalhe_todas_verificacoes:[];
   relatorioV508=[
    'SOFISTICATTO — CHAMADO WF-99571 — TESTE ÚNICO BRADESCO V510',
    'Título 56078-03 | Nosso Número 62710000059 | Emissão/alteração PUT: NÃO REALIZADA',
    'Estado: '+u.status+' | Código: '+(u.codigo_erro||'nenhum'),
    'HTTP da consulta: '+(u.http_status_consulta??'não concluída'),
    'Situação bancária: '+(u.situacao_bancaria||'não confirmada'),
    'Fonte da consulta: '+(u.fonte_consulta||'não confirmada'),
    'Última consulta bancária: '+(u.data_consulta_bancaria||'não informada'),
    'Novas chamadas ao banco: '+(u.chamadas?.consultas_bancarias_nesta_execucao??'não informado'),
    'Total de verificações: '+(u.numero_verificacoes??lista.length),
    'Pendências: '+(u.numero_pendencias??0),
    'Chamada PUT: 0 | cURL executado: NÃO EXISTE | response de PUT: NÃO EXISTE',
    'NÃO encaminhar este relatório como se houvesse uma alteração executada.',
    '',
    'VERIFICAÇÃO CAMPO A CAMPO:',
    ...lista.map(c=>[c.estado,c.campo,c.fonte,c.descricao,c.proxima_acao].join(' | ')),
    '',
    'CAMPOS IMPEDITIVOS: '+(u.campos_impeditivos||[]).join('; '),
    'PRÓXIMA AÇÃO: '+u.proxima_acao,
    'OBS.: Identificadores, credenciais e dados pessoais completos omitidos.'
   ].join('\n');
   audit484.textContent=[
    'RESULTADO DO TESTE ÚNICO — BRADESCO 56078-03',
    'Situação: '+u.status,
    'HTTP consulta: '+(u.http_status_consulta??'não concluída')+' | PUT: NÃO ENVIADO',
    'Fonte: '+(u.fonte_consulta||'pré-validação')+' | Novas consultas: '+(u.chamadas?.consultas_bancarias_nesta_execucao??'não confirmadas'),
    'Verificações: '+(u.numero_verificacoes??lista.length)+' | Pendências: '+(u.numero_pendencias??0),
    'ERROS / PENDÊNCIAS CONSOLIDADOS:',
    ...lista.filter(c=>['FALHA','PENDENTE'].includes(c.estado)).map(c=>'• '+c.campo+' — '+c.descricao+' | '+c.proxima_acao),
    '',
    'Relatório TXT completo disponível no botão acima. Uma consulta; sem reenvio.'
   ].join('\n');
   baixarV508.disabled=false;
   return;
   const t=j.titulo||{},v=j.auditoria_originais_v484||{},res=v.resumo||{},doc=v.documento_pagador||{};
   const rotulo=v=>v?'OK':'PENDENTE';
   audit484.textContent=[
    'CONFERÊNCIA AUTENTICADA — BRADESCO 56078-03',
    'Modalidade: SOMENTE LEITURA — nenhuma alteração transmitida',
    'Nosso Número: '+(t.nosso_numero||'—'),
    'Valor original: R$ '+Number(t.valor_nominal||0).toFixed(2).replace('.',','),
    'Vencimento ORIGINAL no Bradesco: '+(t.vencimento_original_banco||res.vencimento_banco||'não confirmado'),
    'Vencimento do BOLETO ATUALIZADO: '+(t.vencimento_boleto_atualizado||res.vencimento_boleto_atualizado||t.vencimento||'não informado'),
    'Data de emissão do Bradesco: '+(res.data_emissao||'não informada'),
    'Espécie do documento: '+(res.especie||'não informada'),
    'Seu Número: '+(res.seu_numero||'não informado'),
    'Estado bancário: '+(t.status_banco||'—'),
    'Documento do pagador: '+(doc.situacao||'NÃO AVALIADO')+
      ' — portal: '+(doc.tipo_local||'não informado')+' | banco: '+(doc.tipo_banco||'não informado')+
      '. '+(doc.motivo||''),
    'Nome do pagador confere: '+(doc.nome_confere?'SIM':'NÃO CONFIRMADO'),
    'Verificação de documento: '+(doc.formato_comparacao||'NAO_VALIDADO')+
      ' — Manual Bradesco v1.6.4, raiz 9 + filial 4 + controle 2.',
    doc.situacao==='CONFERE'?
     'Identificação confirmada pelo retorno bancário: nenhuma correção de CPF/CNPJ necessária.':
     'Atenção: documento não confirmado. Não substituir CPF/CNPJ automaticamente.',
    'Dados originais: '+Object.entries(v.origem||{}).map(([ch,ok])=>ch+'='+rotulo(ok)).join(' | '),
    'Pagador: '+Object.entries(v.campos||{}).map(([ch,ok])=>ch+'='+rotulo(ok)).join(' | '),
    'Diferença do contrato: manual v1.6.4 determina codigoNegativacao=1, e-mail do suporte sugere zero para numéricos não usados.',
    'Pendências: '+(v.pendencias||[]).join('; '),
    'RETORNO BANCÁRIO — INVENTÁRIO INTEGRAL (sem nova consulta; dados pessoais ocultos):',
    'Total de campos: '+(j.diagnostico_campos_v488?.total_campos??'indisponível')+
      ' | exibidos: '+(j.diagnostico_campos_v488?.mostrados??0)+
      ' | truncado: '+(j.diagnostico_campos_v488?.truncado?'SIM':'NÃO'),
    ...(j.diagnostico_campos_v488?.campos||[]).map(c=>'  '+c.caminho+' ['+c.tipo+'] = '+c.valor+(c.vazio?' (VAZIO)':'')),
    'CAMPOS IMUTÁVEIS DO PUT: '+(j.documentacao_put_v488?.campos_chave||[]).join(' | '),
    'DIVERGÊNCIAS MANUAL x EXEMPLO: '+(j.documentacao_put_v488?.divergencias||[]).join(' ; '),
    'CAMPOS DE JUROS/MULTA A VALIDAR: '+(j.documentacao_put_v488?.campos_juros_multa_a_validar||[]).join(' | '),
    'PRÉ-VALIDAÇÃO DO CONTRATO PUT V489 — usa a mesma consulta, não transmite:',
    'Campos mapeados: '+(j.diagnostico_put_v489?.quantidade_campos??'indisponível')+
      ' | pendências: '+(j.diagnostico_put_v489?.quantidade_pendencias??'indisponível'),
    ...(j.diagnostico_put_v489?.campos||[]).map(c=>'  '+c.campo+' => '+c.estado+' | '+c.indicador+
      ' | origem: '+c.fonte+(c.nota?' | '+c.nota:'')),
    'PONTOS IMPEDITIVOS DO PUT:',
    ...(j.diagnostico_put_v489?.pendencias||[]).map(v=>'  • '+v),
    'TRANSMISSÃO PUT: BLOQUEADA até orientação inequívoca do banco.',
    'Nenhum boleto foi emitido, baixado ou alterado.'
   ].join('\n');
  }catch(e){audit484.textContent='Conferência não concluída: '+String(e.message||e);}
  finally{button484.disabled=false;}
 };

 const result=document.createElement('pre');result.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:12px;font:13px/1.5 Segoe UI,Arial,sans-serif';result.setAttribute('aria-live','polite');panel.appendChild(result);
 b.onclick=async()=>{
  b.disabled=true;result.textContent='Consultando Bradesco...';
  try{
   if(typeof bradescoReqProducao!=='function')throw new Error('A função autenticada do portal não está disponível. Atualize a página.');
   const j=await bradescoReqProducao('conferir-piloto-55994-v435',{parcela:'01'});
   const t=j.titulo||{},s=j.simulacao||{};
   const f=j.conferencia_unica_v446||{};
   const format=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');
   const faltantes=(f.pendencias||[]).join('; ');
   result.textContent=[
    'CONFERÊNCIA ÚNICA — BOLETO 55994-01',
    'Consulta autenticada: CONCLUÍDA',
    'Nosso Número: '+(t.nosso_numero||'—'),
    'Status bancário: '+(t.status_banco||'—'),
    'Vencimento original no Bradesco: '+(t.vencimento_original_banco||'—'),
    'Vencimento original no cadastro: '+(t.vencimento_original_local||'—'),
    'Data da segunda via: '+(t.vencimento_boleto_atualizado||'—'),
    'Valor nominal: '+format(t.valor_nominal_local),
    'Elegibilidade preliminar: '+(j.elegivel_preliminar?'SIM':'NÃO'),
    'Identificadores para alteração: '+(f.identificadores_ok?'LOCALIZADOS':'INCOMPLETOS'),
    'Campos do pagador localizados: '+Object.entries(f.pagador||{}).filter(([,v])=>v).map(([k])=>k).join(', '),
    'Campos do título com fonte candidata (sujeitos à validação): '+Object.entries(f.titulo||{}).filter(([,v])=>v).map(([k])=>k).join(', '),
    'Simulação local: multa '+format(s.multa_estimada)+' + juros '+format(s.juros_estimados)+' = '+format(s.total_estimado),
    'Dados bancários originais confirmados: '+Object.entries(f.origem_confirmada||{}).filter(([k,v])=>k.endsWith('Banco')&&v).map(([k])=>k).join(', '),
    'BLOQUEIOS DO CONTRATO PUT: '+(f.impedimentos_contratuais||[]).join('; '),
    'Fontes locais V451: '+Object.entries(f.descoberta_campos_v451?.fontes_historico||{}).filter(([,v])=>v).map(([k])=>k).join(', '),
    'Aliases da API V451: '+Object.entries(f.descoberta_campos_v451?.nomes_encontrados||{}).map(([k,v])=>k+'=['+v.join(', ')+']').join('; '),
    'Resposta histórica V452: '+Object.entries(f.auditoria_resposta_v452?.campos_originais_presentes||{}).map(([k,v])=>k+'=['+v.join(', ')+']').join('; '),
    'Origem da emissão original comprovada pela resposta armazenada: '+(f.auditoria_resposta_v452?.origem_emissao_original_comprovada?'SIM':'NÃO'),
    'Referência local corresponde à NF/parcela: '+(f.evidencias_v453?.referencia_compativel_com_nf_parcela?'SIM':'NÃO'),
    'Pré-validação para transmissão: '+(f.evidencias_v453?.elegivel_para_transmissao?'LIBERADA':'BLOQUEADA'),
    'Manual Bradesco V450: '+(f.revisao_manual_v450?.endpoint||'não conferido'),
    'Escala dos juros no PUT homologada: '+(f.revisao_manual_v450?.juros_mensal_5_porcento_escala_homologada?'SIM':'NÃO'),
    'Alteração retroativa confirmada: '+(f.revisao_manual_v450?.retroativo_vencido_aceito_confirmado?'SIM':'NÃO'),
    'PENDÊNCIAS: '+(faltantes||'Nenhuma identificada'),
    'ALTERAÇÃO BANCÁRIA: NÃO TRANSMITIDA — contrato e escala dos encargos ainda não homologados.'
   ].join('\n');
  }catch(e){result.textContent='Não foi possível concluir a conferência: '+String(e.message||e);}
  finally{b.disabled=false;}
 };
 const arquivo=document.createElement('details');arquivo.style.marginTop='12px';const sum=document.createElement('summary');sum.textContent='Histórico técnico — consultas e relatórios anteriores';arquivo.appendChild(sum);
 const ativo=new Set();let coletar=false;for(const el of Array.from(panel.children)){if(el===titulo529)coletar=true;if(coletar)ativo.add(el);if(el.tagName==='BUTTON'&&el.textContent==='Baixar relatório de resultado V529 (TXT)')coletar=false;}
 for(const el of Array.from(panel.children)){if(ativo.has(el)||el===h)continue;if(el.tagName==='BUTTON'&&/confirmar|preparar/i.test(el.textContent))el.remove();else arquivo.appendChild(el);}
 h.textContent='Arquivo dos pilotos Bradesco';panel.appendChild(arquivo);for(const el of panel.querySelectorAll('button'))if(/confirmar|executar altera|preparar|prepara put/i.test(el.textContent)){el.hidden=true;el.disabled=true;el.style.display='none';}
 base.insertAdjacentElement('afterend',panel);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',montar);else montar();
})();
