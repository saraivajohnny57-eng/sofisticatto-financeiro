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
 let openedFor=''
 const sync=()=>{
 const who=canOpen()?String(usuarioLogado.id||usuarioLogado.login)+'/'+usuarioLogado.tipo:''
 if(who!==openedFor){
 openedFor=who
 if(dialog.open)dialog.close()
 if(who&&['vendedora','vendedora_rastreio'].includes(usuarioLogado.tipo))setTimeout(()=>{if(canOpen()&&openedFor===who&&!dialog.open)button.click()},100)
 }
 button.style.display=canOpen()?'flex':'none';if(!canOpen()&&dialog.open)dialog.close()}
 button.onclick=()=>{if(canOpen()){frame.src='/central-vendas/central.html?v=654';dialog.showModal()}}
 function close(){if(!frame.contentWindow?.dbDirty||confirm('O rascunho ainda não foi salvo. Sair?'))dialog.close()}
 dialog.querySelector('button').onclick=close
 dialog.oncancel=e=>{e.preventDefault();close()}
 dialog.onclose=()=>frame.src='about:blank'
 new MutationObserver(sync).observe(status,{childList:true,subtree:true,characterData:true})
 sync()
})()
