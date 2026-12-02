(function(root){
'use strict';
function separar(endereco,numero){
 const original=String(endereco??'').trim(), n0=String(numero??'').trim();
 const n=n0.replace(/^(?:N[º°.]|NR\.?|NRO\.?|NÚMERO|NUMERO)\s*[:.-]?\s*/i,'').trim();
 if(!/^\d+[A-Z]?$/i.test(n))return {endereco:original,numero:n0};
 const suffix=new RegExp('(?:\\s*,\\s*|\\s+)(?:(?:N[º°.]|NR\\.?|NRO\\.?|NÚMERO|NUMERO)\\s*[:.-]?\\s*)?'+n+'$','i');
 let rua=original;
 while(suffix.test(rua)){
  const next=rua.replace(suffix,'').trim();
  if(!next||/(?:^|\s)(?:RUA|AV|AVENIDA|QD|QUADRA|LT|LOTE|AP|APTO|BLOCO|BR|GO|KM)$/i.test(next))break;
  rua=next;
 }
 return {endereco:rua,numero:n};
}
function corrigirRepeticao(endereco,numero){
 const s=String(endereco??'').trim(),n=String(numero??'').trim();
 if(!/^\d+$/.test(n))return s;
 return s.replace(new RegExp('(?:[ ,]+)'+n+'(?:[ ,]+'+n+')+$'),' '+n);
}
const api={separar,corrigirRepeticao};
if(typeof module==='object'&&module.exports)module.exports=api;else root.EnderecoV524=api;
})(typeof globalThis==='object'?globalThis:this);