/* Máscaras brasileiras compartilhadas — apenas apresentação; validações e integrações permanecem nos módulos. */
(function(factory){
  const api=factory(typeof document==='undefined'?null:document);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else window.PortalMasks=api;
})(function createPortalMasks(root){
  'use strict';
  const digits=v=>String(v??'').replace(/\D/g,'');
  function groups(d,sizes,seps){
    let out='',offset=0;
    for(let i=0;i<sizes.length&&offset<d.length;i++){
      if(i)out+=seps[i-1];
      out+=d.slice(offset,offset+sizes[i]);offset+=sizes[i];
    }
    return out;
  }
  function format(kind,value){
    const raw=String(value??'');
    if(kind==='uf')return raw.toUpperCase();
    if(!raw.trim())return '';
    // Preserve text, foreign phones, extensions and invalid overlength values instead of hiding digits.
    if(!/^[\d\s().\/+\-]+$/.test(raw))return raw;
    let d=digits(raw);
    if(kind==='doc-search'){
      if(!/^[\d\s.\/-]+$/.test(raw)||d.length<11||d.length>14)return raw;
      kind='doc';
    }
    if(kind==='doc'||kind==='cpf'||kind==='cnpj'){
      if(raw.includes('+')||d.length>(kind==='cpf'?11:14))return raw;
      const company=kind==='cnpj'||(kind==='doc'&&d.length>11);
      return company?groups(d,[2,3,3,4,2],['.','.','/','-']):groups(d,[3,3,3,2],['.','.','-']);
    }
    if(kind==='cep')return d.length<=8&&!raw.includes('+')?groups(d,[5,3],['-']):raw;
    if(kind==='phone'){
      const explicit=raw.trim().startsWith('+');
      if(explicit&&!d.startsWith('55'))return raw;
      const country=explicit||(d.startsWith('55')&&d.length>=12&&d.length<=13);
      if(country)d=d.slice(2);
      if(d.length>11)return raw;
      const prefix=country?'+55'+(d.length?' ':''):'';
      if(d.length===0)return prefix;
      if(d.length<=2)return prefix+'('+d;
      const local=d.slice(2),first=d.length===11||local[0]==='9'?5:4;
      return prefix+'('+d.slice(0,2)+') '+groups(local,[first,local.length>first?local.length-first:4],['-']);
    }
    return raw;
  }
  function apply(el){
    if(!el||!el.dataset?.mask||el.readOnly||el.disabled||typeof el.value!=='string')return;
    const kind=el.dataset.mask,old=el.value,newValue=format(kind,old);
    if(newValue===old)return;
    const focused=root&&root.activeElement===el, start=el.selectionStart,end=el.selectionEnd;
    const position=p=>{
      if(p==null)return null;
      if(p===old.length)return newValue.length;
      if(kind==='uf')return Math.min(p,newValue.length);
      let n=digits(old.slice(0,p)).length;
      if(!n)return 0;
      for(let i=0;i<newValue.length;i++)if(/\d/.test(newValue[i])&&--n===0)return i+1;
      return newValue.length;
    };
    el.value=newValue;
    if(focused&&start!=null&&end!=null)try{el.setSelectionRange(position(start),position(end))}catch{}
  }
  function refresh(node=root){
    if(!node)return;
    if(node.matches?.('input[data-mask]'))apply(node);
    node.querySelectorAll?.('input[data-mask]').forEach(apply);
  }
  if(root){
    const handle=e=>{if(!e.isComposing&&e.target?.matches?.('input[data-mask]'))apply(e.target)};
    // Capture phase: existing oninput/search handlers receive the formatted value.
    for(const type of ['input','change','focusin','focusout','compositionend'])root.addEventListener(type,handle,true);
    const init=()=>{
      refresh();
      if(typeof MutationObserver!=='undefined'&&root.body)new MutationObserver(records=>{
        for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)refresh(node);
      }).observe(root.body,{childList:true,subtree:true});
    };
    if(root.readyState==='loading')root.addEventListener('DOMContentLoaded',init,{once:true});else init();
  }
  return {format,digits,apply,refresh,bootstrap:createPortalMasks};
});