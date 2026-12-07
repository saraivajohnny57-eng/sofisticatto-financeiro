'use strict';
// Janela deslizante de 65 minutos e teto conservador de 10 consultas pontuais.
// Contabiliza tentativas antes da chamada externa, inclusive falhas.
const WINDOW=65*60000,LIMIT=10;
function budget(history,now=Date.now()){
 if(!Array.isArray(history)||history.some(v=>typeof v!=='string'||!Number.isFinite(Date.parse(v))||Date.parse(v)>now+1000))throw Error('Histórico de consultas inválido');
 const active=history.filter(v=>Date.parse(v)>now-WINDOW).sort((a,b)=>Date.parse(a)-Date.parse(b));
 return {active,remaining:Math.max(0,LIMIT-active.length),next:active.length>=LIMIT?new Date(Date.parse(active[active.length-LIMIT])+WINDOW).toISOString():null};
}
function inGap(c,v){return /^\d{15}$/.test(v)&&/^\d{15}$/.test(c?.ultimo_nsu||'')&&/^\d{15}$/.test(c?.sincronizacao_nsu?.nsu||'')&&BigInt(v)>BigInt(c.ultimo_nsu)&&BigInt(v)<=BigInt(c.sincronizacao_nsu.nsu)}
function nextAfterSuccess(history,now=Date.now()){
 const b=budget(history,now);
 return b.next||new Date(now+5000).toISOString();
}
module.exports={budget,inGap,nextAfterSuccess,LIMIT,WINDOW};
