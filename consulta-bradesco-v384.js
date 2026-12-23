/* V384: consulta de títulos pendentes Bradesco; somente leitura. */
(function(){'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const digits=v=>String(v??'').replace(/\D/g,'');
const dateISO=v=>{const s=String(v||'').slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;const m=String(v||'').match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);return m?`${m[3]}-${m[2]}-${m[1]}`:''};
const dateBR=v=>{const s=dateISO(v);return s?`${s.slice(8)}/${s.slice(5,7)}/${s.slice(0,4)}`:'—'};
const moeda=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
let combined=null,notice='';const all=()=>combined||[];
const isOpen=x=>['aberto','vencido','parcial','pendente'].includes(String(x.status||'').toLowerCase())&&!/liquid|pago|baixad|cancelad|quitad/i.test(String(x.status_banco||''));
function selected(){const q=String($('brV384Busca')?.value||'').trim().toLocaleLowerCase('pt-BR');const modo=$('brV384Referencia')?.value||'abertos';const ini=$('brV384Ini')?.value||'',fim=$('brV384Fim')?.value||'';const hoje=today();return all().filter(x=>{if(!isOpen(x))return false;const v=dateISO(x.vencimento);if(modo==='vencidos'&&(!v||v>=hoje))return false;if(modo==='periodo'&&(!v||(ini&&v<ini)||(fim&&v>fim)))return false;return !q||[x.cliente,x.cpf_cnpj,x.seu_numero,x.referencia,x.nosso_numero,x.origem,digits(x.cpf_cnpj),digits(x.seu_numero)].some(z=>String(z||'').toLocaleLowerCase('pt-BR').includes(q));}).sort((a,b)=>dateISO(a.vencimento).localeCompare(dateISO(b.vencimento)))}
function render(){const out=$('brV384Resultado');if(!out)return;if(!combined){out.textContent='Clique em “Consultar Bradesco” para buscar os títulos pendentes no banco.';return;}const list=selected();const rows=list.map((x,i)=>`<tr><td>${esc(x.cliente||'—')}<small style="display:block">${esc(x.cpf_cnpj||'')}</small></td><td>${esc(x.seu_numero||'—')}</td><td>${esc(x.nosso_numero||'—')}</td><td>${dateBR(x.vencimento)}</td><td>${moeda(x.valor)}</td><td>${dateISO(x.vencimento)&&dateISO(x.vencimento)<today()?'Vencido / Em aberto':'Em aberto'}${x.descontado?' / Descontado':''}</td><td>${esc(x.origem||'BANCO')}</td><td><button type="button" class="btn" style="background:#8a2540;color:#fff;white-space:nowrap" data-br-v384="${i}" ${x.conflito||!x.nosso_numero?"disabled":""}>${x.conflito?"Conferir divergência":!x.nosso_numero?"Sem Nosso Número":"2ª via atualizada"}</button></td></tr>`).join('');out.innerHTML=`<p style="color:#963805">${esc(notice)}</p><p><strong>${list.length}</strong> título(s) encontrado(s) com os filtros atuais. Consulta bancária somente leitura; os dados não são salvos no Histórico.</p><div style="overflow:auto;max-height:440px"><table style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr><th>Cliente / CPF-CNPJ</th><th>Referência / Seu Nº</th><th>Nosso Nº</th><th>Vencimento</th><th>Valor original</th><th>Situação</th><th>Origem</th><th>Ação</th></tr></thead><tbody>${rows||'<tr><td colspan="8">Nenhum título correspondente.</td></tr>'}</tbody></table></div><p style="font-size:12px;color:#665">PORTAL indica pendência local sem confirmação na lista do banco. Confira a consulta individual antes de cobrar.</p>`;out.querySelectorAll('[data-br-v384]').forEach(b=>b.addEventListener('click',()=>{window.sv388Abrir('bradesco',list[Number(b.dataset.brV384)]);document.querySelector('#sv388 [data-consultar]')?.click()}));}
window.brV384Render=render;
window.brV384MudarReferencia=function(){const periodo=$('brV384Referencia')?.value==='periodo';$('brV384Datas').style.display=periodo?'flex':'none';render()};
window.brV384Consultar=async function(){
 const btn=$('brV384Consultar'),out=$('brV384Resultado')
 if(btn.disabled)return
 btn.disabled=true;combined=null;out.textContent='Consultando Bradesco e portal…'
 try{
 const j=await bradescoReqProducao('listar-pendencias-carteira',{unificar646:true})
 if(!Array.isArray(j.combinada))throw Error('Reabra o portal e tente novamente.')
 combined=j.combinada
 window.bradescoRespostaBancariaV426={titulos:j.titulos,consultadoEm:new Date().toISOString(),escopo:'listar-pendencias-carteira'}
 notice=!j.banco_ok?'Bradesco indisponível. Mostrando somente o portal.':!j.portal_ok?'Portal indisponível. Mostrando somente o banco.':!j.paginacao_completa?'Consulta parcial do banco. Consulte novamente.':''
 render()
 }catch(e){out.textContent='Falha ao consultar. '+e.message}finally{btn.disabled=false}
}
})();