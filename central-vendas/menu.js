(()=>{
 const button=document.getElementById('btnCentralVendas')
 const status=document.getElementById('usuarioInfo')
 if(!button||!status)return
 const canOpen=()=>typeof usuarioLogado!=='undefined'&&['admin','gerente_rastreio','vendedora_rastreio','vendedora'].includes(usuarioLogado?.tipo)
 const dialog=document.createElement('dialog')
 dialog.style.cssText='width:100vw;height:100dvh;max-width:100vw;max-height:100dvh;padding:0;border:0;background:#f2f4fa;margin:0'
 dialog.innerHTML='<div style="background:#211c43;padding:8px 18px;display:flex;align-items:center;justify-content:space-between;color:white;font:600 15px system-ui">Central de vendas<button type="button" style="padding:8px 16px;border:0;border-radius:7px;color:#211c43;background:#aef0d7;cursor:pointer">Voltar ao portal ×</button></div><iframe title="Central de vendas" style="display:block;width:100%;height:calc(100% - 50px);border:none"></iframe>'
 const frame=dialog.querySelector('iframe')
 document.body.append(dialog)
 const rail=document.createElement('nav')
 rail.setAttribute('aria-label','Menu do portal')
 rail.id='cvRail'
 const css=document.createElement('style')
 css.textContent=`
 #cvRail{position:absolute;top:50%;transform:translateY(-50%);left:6px;width:54px;max-height:92%;overflow:auto;padding:6px;display:grid;gap:7px;background:white;border-radius:24px;box-shadow:0 6px 22px #25194520;z-index:2;box-sizing:border-box}
 #cvRail button{border:0;background:#f0edfa;color:#453a79;min-height:41px;display:flex;align-items:center;gap:10px;padding:0 10px;text-align:left;border-radius:14px;font:600 13px system-ui;cursor:pointer;margin:0;width:100%}
 #cvRail button b{width:22px;font-size:18px;text-align:center}
 #cvRail button span{display:none}
 #cvRail button:hover,#cvRail button:focus-visible,#cvRail [aria-current],#cvRail button:first-child{background:#56498d;color:white}
 #cvRail.wide{width:min(255px,88vw)}
 #cvRail.wide span{display:inline}
 #cvRail+iframe{margin-left:66px;width:calc(100% - 66px)!important}
 @media(max-width:640px){#cvRail:not(.wide){top:4px;transform:none;padding:0;width:40px;left:5px;background:transparent}#cvRail:not(.wide) button:not(:first-child){display:none}#cvRail+iframe{margin:0;width:100%!important}#cvRail.wide{top:4px;transform:none}.cvTop{padding-left:52px!important;font-size:12px!important}}
 `
 dialog.firstElementChild.classList.add('cvTop')
 dialog.append(css);frame.before(rail)
 function buildRail(){
 rail.replaceChildren()
 const item=(icon,label,cb)=>{
 const link=document.createElement('button'),symbol=document.createElement('b'),caption=document.createElement('span')
 link.type='button';link.title=label;link.setAttribute('aria-label',label);symbol.textContent=icon;caption.textContent=label;link.append(symbol,caption);link.onclick=cb;rail.append(link);return link
 }
 const toggle=item('☰','Menu do portal',()=>toggle.setAttribute('aria-expanded',rail.classList.toggle('wide')))
 toggle.setAttribute('aria-expanded',rail.classList.contains('wide'))
 let exitLink=null
 for(const original of document.querySelectorAll('.sidebar .menu button,.sidebar button.logout')){
 if(original.hidden||original.disabled||getComputedStyle(original).display==='none'||getComputedStyle(original).visibility==='hidden'||!original.getClientRects().length)continue
 const label=original.title||original.getAttribute('aria-label')||original.textContent.trim()
 const icon=original.querySelector('.sof-nav-icon')?.textContent||'•'
 const link=item(icon,label,()=>{
 if(!canOpen()||original.disabled||!original.getClientRects().length)return
 rail.classList.remove('wide')
 if(original===button){frame.contentWindow?.go?.(0);return}
 close();if(!dialog.open)original.click()
 })
 if(original===button)link.setAttribute('aria-current','page')
 if(original.matches('.logout'))exitLink=link
 }
 const tutorialLink=item('▶','Tutorial',()=>{rail.classList.remove('wide');frame.contentWindow?.go?.(10)})
 if(exitLink)rail.insertBefore(tutorialLink,exitLink)
 }
 const changes=new MutationObserver(()=>{if(dialog.open)buildRail()})
 changes.observe(button.parentElement,{subtree:true,attributes:true,attributeFilter:['hidden','disabled','style','class']})

 let openedFor=''
 const sync=()=>{
 const who=canOpen()?String(usuarioLogado.id||usuarioLogado.login)+'/'+usuarioLogado.tipo:''
 if(who!==openedFor){
 openedFor=who
 if(dialog.open)dialog.close()
 if(who&&['vendedora','vendedora_rastreio'].includes(usuarioLogado.tipo))setTimeout(()=>{if(canOpen()&&openedFor===who&&!dialog.open)button.click()},100)
 }
 button.style.display=canOpen()?'flex':'none';if(!canOpen()&&dialog.open)dialog.close()}
 button.onclick=()=>{if(canOpen()){frame.src='/central-vendas/central.html?v=663';rail.classList.remove('wide');dialog.showModal();buildRail()}}
 function close(){if(!frame.contentWindow?.dbDirty||confirm('O rascunho ainda não foi salvo. Sair?'))dialog.close()}
 dialog.firstElementChild.querySelector('button').onclick=close
 dialog.oncancel=e=>{e.preventDefault();close()}
 dialog.onclose=()=>frame.src='about:blank'
 new MutationObserver(sync).observe(status,{childList:true,subtree:true,characterData:true})
 sync()
})()

;window.cvNotes=(()=>{
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const post=async(op,payload={})=>{
 const r=await fetch('/api/integracoes?action=central-vendas',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,payload})})
 const d=await r.json()
 if(!r.ok||d.error)throw Error(d.error||'Falha de conexão.')
 return d
 }
 function rows(data){
 return (data.rows||[]).map(x=>{
 const unread=x.recebida&&!x.lido
 return `<div style="padding:12px;margin:7px 0;border:1px solid #dddce9;border-left:4px solid ${unread?'#078471':'#dddce9'};background:${unread?'#f0fcf8':'white'};border-radius:10px;overflow-wrap:anywhere"><b>${unread?'Novo · ':''}${x.recebida?'De ':'Para '}${esc(x.nome)}</b> · ${new Date(x.criado).toLocaleString('pt-BR')}${x.resposta?quote(x.pergunta):''}<p style="white-space:pre-wrap;margin:6px 0">${esc(x.mensagem)}</p>${unread?'<button type=button data-read="'+esc(x.id)+'">Marcar como lida</button>':''} ${x.recebida?'<button type=button data-reply="'+esc(x.id)+'">Responder</button>':x.lido?'Lida':'Enviada'}</div>`
 }).join('')||'<p>Nenhuma mensagem.</p>'
 }
 function quote(value){return '<blockquote style="border-left:3px solid #7568b2;background:#f2effb;padding:8px;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere"><small>Em resposta a</small><br>'+esc(value)+'</blockquote>'}
 function recipients(data){
 return '<option value="">Escolha o destinatário</option>'+(data.people||[]).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.nome)+' · '+(p.tipo==='financeiro'?'Financeiro':p.tipo==='gerente_rastreio'?'Gerência':'Vendas')+'</option>').join('')
 }
 return {esc,post,rows,quote,recipients}
})()
;

;(function(){
 const {post,rows,esc}=window.cvNotes
 const title=document.title,info=document.getElementById('usuarioInfo')
 const btn=document.createElement('button'),panel=document.createElement('dialog')
 btn.type='button';btn.style.cssText='position:fixed;bottom:16px;right:20px;z-index:9999;border:0;padding:12px 18px;border-radius:28px;background:#31285b;color:white;box-shadow:0 5px 18px #21093833;font:600 14px system-ui;cursor:pointer;display:none'
 panel.style.cssText='border:0;border-radius:18px;background:#f7f7fc;color:#221c46;width:min(630px,94vw);max-height:86vh;padding:20px;font:14px/1.5 system-ui'
 panel.innerHTML=`<style>#cvFinance button{cursor:pointer;border:none;border-radius:9px;color:white;background:#493e82;padding:9px 12px}#cvFinance textarea,#cvFinance select{width:100%;padding:10px;border:1px solid #c9c8da;border-radius:9px;font:inherit;margin:5px 0}</style><div id=cvFinance><button style="float:right" data-close>Fechar ×</button><h2>Avisos de vendas</h2><form><label>Destinatário<select required></select></label><div data-parent></div><label>Mensagem<textarea rows=3 maxlength=1200 required placeholder="Ex. Pedido pronto para retirada."></textarea></label><button>Enviar aviso</button> <button type=button data-template>Modelo de pedido pronto</button></form><h3>Mensagens e liberações</h3><small>Últimas 80, com prioridade para as não lidas. As respostas incluem a mensagem original.</small><div data-list></div></div>`
 document.body.append(btn,panel)
 const find=x=>panel.querySelector(x),select=find('select'),area=find('textarea')
 let reply='',messages=[]
 function replyTo(x){
 reply=x?.id||''
 select.disabled=!!reply
 select.parentElement.hidden=!!reply
 find('[data-parent]').innerHTML=x?'<b>Para '+esc(x.nome)+'</b>'+window.cvNotes.quote(x.mensagem)+'<button type=button data-cancel>Cancelar resposta</button>':''
 if(x)find('[data-cancel]').onclick=()=>{replyTo(null);select.value=''}
 }
 let user='',count=0,timer,finance=false,seller=false,seq=0,last=''
 function badge(n){
 count=n;document.title=(n?'('+n+') ':'')+title
 btn.textContent='Avisos de vendas'+(n?' · '+n:'')
 btn.style.background=n?'#b42547':'#31285b'
 const b=document.getElementById('btnCentralVendas')
 if(b&&seller){let badge=b.querySelector('[data-total]')
 if(!badge){badge=document.createElement('span');badge.dataset.total='1';badge.style.cssText='background:#b42547;color:white;border-radius:12px;font:bold 11px system-ui;padding:2px 5px';b.prepend(badge)}
 badge.hidden=!n;badge.textContent=String(n);b.title='Central de vendas · '+n+' pendências';b.style.boxShadow=n?'0 0 0 3px #c62553':''}
 }
 async function refresh(id){
 const current=++seq
 try{
 if(finance&&!frameOpen()){
 const d=await post('messages',{action:id?'read':'list',id,finance:true,contacts:panel.open&&!select.options.length})
 if(current!==seq||frameOpen())return
 messages=d.rows||[]
 const currentRef=select.value
 if(d.people){select.innerHTML=window.cvNotes.recipients(d);select.value=currentRef}
 find('[data-list]').innerHTML=rows(d,true)
 badge(d.unread)
 }else if(seller&&!frameOpen()){
 const d=await post('badge')
 if(current===seq&&!frameOpen())badge(d.count)
 }
 }catch{if(current===seq&&finance)btn.textContent='Avisos · tentar novamente'}
 }
 const frame=()=>document.querySelector('iframe[title="Central de vendas"]')
 const frameOpen=()=>frame()?.closest('dialog')?.open
 window.addEventListener('message',e=>{if((seller||finance)&&e.origin===location.origin&&e.source===frame()?.contentWindow&&Number.isSafeInteger(e.data?.cvTotal))badge(e.data.cvTotal)})
 function sync(){
 const u=typeof usuarioLogado!=='undefined'&&usuarioLogado,k=u?u.id+'/'+u.tipo:''
 if(k===user)return
 seq++;user=k;clearInterval(timer);panel.close();replyTo(null);messages=[];select.innerHTML='';area.value='';find('[data-list]').innerHTML='';last=''
 badge(0);finance=['financeiro','admin','gerente_rastreio'].includes(u?.tipo);seller=['vendedora','vendedora_rastreio'].includes(u?.tipo)
 btn.style.display=finance?'block':'none'
 if(finance||seller){setTimeout(()=>refresh(),600);timer=setInterval(()=>refresh(),45000)}
 }
 frame()?.closest('dialog')?.addEventListener('close',()=>refresh())
 new MutationObserver(sync).observe(info,{childList:true,subtree:true,characterData:true})
 sync()
 btn.onclick=()=>{panel.showModal();refresh()}
 find('[data-close]').onclick=()=>panel.close()
 find('[data-template]').onclick=()=>{if(!area.value||confirm('Substituir a mensagem?')){area.value='O pedido de [cliente] está pronto. Por favor, confirme a transportadora para a liberação.';area.focus();area.setSelectionRange(12,21)}}
 find('[data-list]').onclick=e=>{const d=e.target.dataset;if(d.read)refresh(d.read);if(d.reply){const x=messages.find(v=>v.id===d.reply&&v.recebida);if(x){replyTo(x);panel.scrollTop=0;area.focus()}}}
 find('form').onsubmit=async e=>{
 e.preventDefault()
 const message=area.value.trim(),ref=select.value,submit=find('form button'),key=(reply||ref)+message
 if((!reply&&!ref)||!message||message.includes('[cliente]'))return alert('Confira o destinatário e a mensagem.')
 if(!last||last.key!==key)last={key,id:crypto.randomUUID()}
 submit.disabled=true
 try{await post('messages',{action:'send',finance:true,request:last.id,to:reply?null:ref,reply,message});last='';area.value='';replyTo(null);select.value='';await refresh()}catch(err){alert(err.message)}
 finally{submit.disabled=false}
 }
})()
