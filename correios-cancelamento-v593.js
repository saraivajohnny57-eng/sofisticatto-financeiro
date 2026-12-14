/* V593 — cancelamento oficial; reemissão sempre revisada pelo operador. */
(function(){
let ocupado=false;
async function chamar(payload,chave){
 const r=await fetch('/api/integracoes?action=cancelar-prepostagem-correios',{method:'POST',headers:{'Content-Type':'application/json','x-integrations-admin-key':chave},body:JSON.stringify(payload)});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw Error(j.erro||'HTTP '+r.status);return j;
}
window.cancelarPrepostagemCorreiosV593=async function({idPrePostagem='',codigoObjeto='',coletaId='',refazer=false,aoCancelar=null}={}){
 if(ocupado)return;ocupado=true;
 try{
  idPrePostagem=String(idPrePostagem||document.getElementById('corIdPrePostagem')?.value||'').trim();
  if(!idPrePostagem)codigoObjeto=String(codigoObjeto||document.getElementById('corRastreio')?.value||'').replace(/\s/g,'').toUpperCase();
  const chave=typeof obterChaveIntegracoesCotacao==='function'?await obterChaveIntegracoesCotacao():typeof chaveAdminColeta==='function'?await chaveAdminColeta():'';
  if(!chave)throw Error('Autorização de integrações necessária.');
  const p={idPrePostagem,codigoObjeto,coletaId};
  const s=await chamar({...p,modo:'consultar'},chave);
  if(!s.podeCancelar)throw Error('Situação oficial: '+s.status+'. Cancelamento não permitido.');
  if(!confirm((s.status==='CANCELADO'?'Confirmar a regularização local de uma pré-postagem já cancelada?':'Cancelar oficialmente esta pré-postagem?')+'\n\nCliente: '+s.cliente+'\nNF: '+s.nf+'\nObjeto: '+s.codigoObjeto+'\nSituação: '+s.status+'\n\nA etiqueta anterior não poderá ser utilizada.'))return;
  const j=await chamar({...p,coletaId:s.coletaId,modo:'cancelar',confirmado:true,motivo:'Cancelamento solicitado pelo operador no portal'},chave);
  if(!j.cancelado)throw Error('Cancelamento não confirmado.');
  if(typeof aoCancelar==='function')aoCancelar();
  for(const [id,v] of [['corIdPrePostagem',j.idPrePostagem],['corRastreio',j.codigoObjeto]]){const e=document.getElementById(id);if(e&&String(e.value).replace(/\s/g,'')===v)e.value='';}
  try{const k='sofisticatto_prepostagem_correios_atual',p=JSON.parse(localStorage.getItem(k)||'null');if(p?.idPrePostagem===j.idPrePostagem)localStorage.removeItem(k);}catch{}
  if(typeof statusCorreiosOficial==='function')statusCorreiosOficial('Pré-postagem cancelada oficialmente: '+j.codigoObjeto,true);
  if(typeof carregarPainelRodonaves==='function')await carregarPainelRodonaves();
  if(typeof mostrarBalaoSistema==='function')mostrarBalaoSistema('Correios','Cancelamento confirmado: '+j.codigoObjeto);
  if(refazer){
   if(typeof gerarPrePostagemCorreiosDaColeta!=='function')throw Error('Abra a coleta para preparar a nova pré-postagem.');
   // A rotina existente abre a declaração e pergunta explicitamente sobre o adicional 095.
   await gerarPrePostagemCorreiosDaColeta(j.coletaId,{perguntarDocumentos:true});
  }
 }catch(e){alert('Correios: '+e.message);}
 finally{ocupado=false;}
};
})();
