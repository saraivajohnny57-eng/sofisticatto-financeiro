'use strict';
window.montarRevisaoMg=function({box,add,itens,n,catalogo,catKey,atualizar,previa}){
 const btn=(pai,txt,fn)=>{const b=add(pai,'button',txt);b.type='button';b.className='buscar';b.onclick=fn;return b};
 const link=(pai,txt,url)=>{const a=add(pai,'a',txt);a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.style.display='block'};
 const aviso=add(box,'div','Consultando documentos da SEF/MG…');
 aviso.setAttribute('role','status');aviso.style.cssText='background:#f3f1fb;margin:10px 0;padding:10px;border-radius:8px';
 const fontes=add(box,'details','');
 add(fontes,'summary','Fontes oficiais e alterações');
 const lista=add(fontes,'div','');
 link(fontes,'Anexo de preços por marca e embalagem','https://www.fazenda.mg.gov.br/export/sites/fazenda/empresas/legislacao_tributaria/portarias/2026/port_saif091_2026_anexo.pdf');
 link(fontes,'Portaria SAIF 91/2026','https://www.fazenda.mg.gov.br/empresas/legislacao_tributaria/portarias/2026/port_saif091_2026.html');
 link(fontes,'Alteração SAIF 101/2026','https://www.fazenda.mg.gov.br/empresas/legislacao_tributaria/portarias/2026/port_saif101_2026.html');
 link(fontes,'Tabela de receitas','https://www.fazenda.mg.gov.br/empresas/impostos/icms/tabela.html');
 add(fontes,'p','Compara os documentos consultados neste navegador. Uma mudança exige revisão da vigência. A consulta não acompanha todas as novas portarias nem altera regras salvas.');
 const nomes={receitas:'ST na entrada ou saída',portaria:'Portaria SAIF 91',alteracao:'Portaria SAIF 101',anexo:'Anexo PMPF'};
 fetch('/api/integracoes?action=gnre-mg-fontes',{signal:AbortSignal.timeout(29000)}).then(r=>r.json()).then(data=>{
  if(!box.isConnected)return;
  const resumo=[];
  for(const [id,nome] of Object.entries(nomes)){
   const f=data.fontes.find(i=>i.id===id);
   let situacao='indisponível';
   if(f?.versao){
    situacao='consultado';
    try{
     const k='gnre:mg:referencia:'+id,anterior=localStorage.getItem(k);
     if(!anterior){localStorage.setItem(k,f.versao);situacao='primeira consulta'}
     else if(anterior===f.versao)situacao='sem mudança desde a referência';
     else{
      situacao='documento alterado';
      resumo.push(nome+' mudou. Revise o catálogo.');
      btn(lista,'Registrar revisão de '+nome,()=>{
       if(confirm('Conferiu a nova versão e sua vigência?')){localStorage.setItem(k,f.versao);atualizar()}
      });
     }
    }catch{situacao='consultado sem histórico local'}
   }else resumo.push(nome+' indisponível.');
   add(lista,'div',nome+' • '+situacao);
   if(id==='receitas')resumo.unshift(f?.codigo==='313-7'?'ST na entrada ou saída • referência estadual 313-7.':'Código estadual a conferir.');
  }
  aviso.textContent=resumo.join(' ')+' Consulta de '+new Date(data.consultado).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+'.';
 }).catch(()=>{aviso.textContent='Consulta indisponível. Confira a receita e os preços nas fontes oficiais.'});
 const panel=add(box,'details','');panel.style.margin='10px 0';
 add(panel,'summary','Cadastrar regra fiscal por produto');
 add(panel,'p','Use a orientação documentada do fiscal. Confira marca, embalagem, autorização da Anvisa e prioridade da base. Dados salvos somente neste navegador, para simulação.');
 const row=add(panel,'div','');row.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:10px';
 function campo(label,tipo='text',opcoes){
  const l=add(row,'label',label),e=add(l,opcoes?'select':'input','');
  e.style.cssText='display:block;width:100%;min-width:0;box-sizing:border-box;padding:7px';
  if(opcoes)for(const [value,txt] of opcoes)add(e,'option',txt).value=value;
  else{e.type=tipo;if(tipo==='number')e.step='0.0001'}
  return e;
 }
 const produto=campo('Produto',null,itens.map((i,j)=>[j,i.codigo+' • '+i.descricao]));
 produto.parentElement.style.gridColumn='1/-1';
 const dica=add(row,'small','');dica.style.gridColumn='1/-1';
 const cest=campo('CEST confirmado'),marca=campo('Marca do rótulo'),fonte=campo('Fonte e responsável'),inicio=campo('Início','date'),fim=campo('Fim','date');
 const modo=campo('Base',null,[['','Selecionar'],['pmpf','PMPF'],['sugerido','Preço sugerido'],['mva','MVA']]);
 const preco=campo('Preço por unidade (R$)','number'),frete=campo('Inclui frete?',null,[['','Selecionar'],['s','Sim'],['n','Não']]);
 const interna=campo('Alíquota interna (%)','number'),fem=campo('FEM (%)',null,[['','Selecionar'],['0','0'],['2','2']]),mva=campo('MVA original (%)','number'),carga=campo('Carga para ajuste (%)','number');
 const ok=add(panel,'input','');ok.type='checkbox';const label=add(panel,'label',' Confirmo a revisão fiscal, a vigência e a verificação das bases prioritárias.');label.prepend(ok);
 const status=add(panel,'p','');status.setAttribute('role','status');
 const item=()=>itens[Number(produto.value)];
 function ajustar(){
  preco.parentElement.hidden=!['sugerido','pmpf'].includes(modo.value);frete.parentElement.hidden=modo.value!=='sugerido';
  const i=item();dica.textContent='NCM '+i.ncm+' • CEST do XML '+(i.cest||'ausente')+' • Referências '+(i.cestReferencia||'não localizadas')+' • '+(i.revisao||'Conferir descrição e unidade '+i.unidade);
 }
 produto.onchange=()=>{for(const e of [cest,marca,fonte,inicio,fim,modo,preco,frete,interna,fem,mva,carga])e.value='';ok.checked=false;ajustar()};
 row.oninput=()=>{ok.checked=false;status.textContent=''};modo.onchange=ajustar;ajustar();
 btn(panel,'Salvar e recalcular',()=>{
  try{
   const i=item(),c=cest.value.trim().replaceAll('.','');
   if(!ok.checked||!modo.value||!marca.value.trim()||!fonte.value.trim()||!inicio.value||!fim.value||!fem.value||[interna,mva,carga].some(e=>e.value===''))throw Error('Preencha os campos e confirme a revisão.');
   if(!/^\d{7}$/.test(c)||!i.cestReferencia.replaceAll('.','').split('/').includes(c)||(i.cest&&i.cest!==c)||i.divergencia||i.revisao)throw Error('Confira a classificação e a descrição com o fiscal antes de cadastrar.');
   if(modo.value==='sugerido'&&!frete.value)throw Error('Confirme o frete do preço sugerido.');
   const p={codigo:i.codigo,ncm:i.ncm,descricao:i.descricao,unidade:i.unidade,gtin:i.gtin,cest:c,marca:marca.value.trim(),fonte:fonte.value.trim(),inicio:inicio.value,fim:fim.value,modo:modo.value,precoUnidade:Number(preco.value),freteIncluido:frete.value==='s',interna:Number(interna.value),fem:Number(fem.value),mva:Number(mva.value),carga:Number(carga.value),semPmpfPreco:modo.value==='mva',revisaoManual:true};
   const antigos=catalogo?.produtos||[];
   const raw=localStorage.getItem(catKey);
   if(raw&&JSON.stringify(JSON.parse(raw))!==JSON.stringify(catalogo)||!raw&&catalogo)throw Error('Catálogo mudou. Importe a nota novamente.');
   const iguais=antigos.filter(x=>String(x.codigo)===i.codigo&&x.ncm===i.ncm&&x.inicio<=p.fim&&x.fim>=p.inicio);
   if(iguais.length&&(iguais.length>1||iguais[0].inicio!==p.inicio||iguais[0].fim!==p.fim||iguais[0].descricao!==p.descricao||iguais[0].unidade!==p.unidade))throw Error('Vigência sobreposta. Revise as datas no catálogo.');
   const novo=GnreFiscalV603.validarCatalogoMg({versao:1,uf:'MG',produtos:[...antigos.filter(x=>!iguais.includes(x)),p]});
   if(iguais.length&&!confirm('Substituir a regra existente deste produto e período?'))return;
   localStorage.setItem(catKey,JSON.stringify(novo));atualizar();
  }catch(e){status.textContent=e.message}
 });
 if(catalogo)btn(panel,'Exportar catálogo',()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(catalogo,null,2)],{type:'application/json'}));a.download='catalogo-fiscal-MG.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 });
 const dae=add(box,'details','');add(dae,'summary','Conferir dados para o DAE');
 add(dae,'p','NF-e '+n.numero+' • '+n.dataEmissao.slice(0,10).split('-').reverse().join('/')+' • '+n.chave);
 add(dae,'p',previa.completa?'Confira a estimativa acima, a inscrição do destinatário, a responsabilidade e o vencimento.':'Valor pendente. Não use subtotais para pagamento.');
 add(dae,'p','A emissão é externa. Nenhum dado desta nota será enviado ao abrir a página.');
 link(dae,'Abrir serviço de DAE da SEF/MG ↗','https://www.fazenda.mg.gov.br/empresas/documentos_arrecadacao/dae.html');
};
