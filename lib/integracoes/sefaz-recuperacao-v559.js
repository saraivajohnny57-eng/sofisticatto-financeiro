'use strict';
// Auditoria local. Não transmite eventos nem realiza consultas fiscais.
function gapPlan(current,reported,rows){
 const valid=v=>typeof v==='string'&&/^\d{15}$/.test(v);
 if(!valid(current)||!valid(reported)||BigInt(reported)<=BigInt(current))return {ativo:false};
 const diff=BigInt(reported)-BigInt(current);
 const limit=1000n, end=diff>limit?BigInt(current)+limit:BigInt(reported);
 const have=new Set((Array.isArray(rows)?rows:[]).map(r=>r.nsu).filter(valid));
 const missing=[];let count=0;
 for(let n=BigInt(current)+1n;n<=end;n++){const s=n.toString().padStart(15,'0');if(have.has(s))count++;else missing.push(s)}
 return {ativo:true,anterior:current,referencia:reported,total:diff.toString(),verificados:Number(end-BigInt(current)),arquivados:count,faltantes:missing,proximo:missing[0]||null,truncado:diff>limit};
}
function proof(xml,expected){
 if(typeof xml!=='string'||xml.length>1048576||/<!DOCTYPE|<!ENTITY/i.test(xml)||!expected)return null;
 const S=v=>String(v||'').trim();
 const block=(s,n)=>String(s||'').match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?'+n+'\\s*>','i'))?.[1]||'';
 const tag=(s,n)=>S(block(s,n));
 const proc=block(xml,'procEventoNFe'),send=block(block(proc,'evento'),'infEvento'),ret=block(block(proc,'retEvento'),'infEvento');
 if(!proc||!send||!ret||!/^\d{14}$/.test(expected.cnpj)||!/^\d{44}$/.test(expected.chave)||!['210200','210210','210220','210240'].includes(expected.tipo))return null;
 const matches=tag(send,'CNPJ')===expected.cnpj&&tag(send,'chNFe')===expected.chave&&tag(send,'tpAmb')==='1'&&tag(send,'cOrgao')==='91'&&tag(send,'tpEvento')===expected.tipo&&tag(send,'nSeqEvento')==='1'&&tag(ret,'chNFe')===expected.chave&&tag(ret,'tpAmb')==='1'&&tag(ret,'cOrgao')==='91'&&tag(ret,'tpEvento')===expected.tipo&&tag(ret,'nSeqEvento')==='1'&&tag(ret,'cStat')==='135';
 const protocol=tag(ret,'nProt'),registered=tag(ret,'dhRegEvento');
 if(!matches||!/^\d{15}$/.test(protocol)||!Number.isFinite(Date.parse(registered)))return null;
 const signed=block(block(expected.xmlEnvio,'evento'),'infEvento');
 const sig=s=>tag(s,'SignatureValue').replace(/\s/g,'');
 const same=!!signed&&tag(signed,'dhEvento')===tag(send,'dhEvento')&&!!sig(expected.xmlEnvio)&&sig(expected.xmlEnvio)===sig(proc);
 return {codigo:'135',protocolo:protocol,registrado_em:registered,tentativa_identica:same};
}
// Intervalos preservados no histórico existente, inclusive após avançar o cursor.
function recoveryRanges(c){
 const valid=v=>typeof v==='string'&&/^\d{15}$/.test(v),current=c?.ultimo_nsu;
 if(!valid(current))return [];
 const out=[],seen=new Set();
 function add(from,to,kind){
  if(!valid(from)||!valid(to)||BigInt(to)<=BigInt(from))return;
  if(kind==='historico'&&BigInt(to)>BigInt(current))return;
  const id=from+'-'+to;if(seen.has(id))return;seen.add(id);
  out.push({id,anterior:from,referencia:to,total:(BigInt(to)-BigInt(from)).toString(),tipo:kind});
 }
 add(current,c?.sincronizacao_nsu?.nsu,'pendente');
 for(const h of (Array.isArray(c?.historico_sincronizacao_nsu)?c.historico_sincronizacao_nsu:[]).slice().reverse())add(h?.anterior,h?.novo,'historico');
 return out;
}
function recoveryPage(c,id,start){
 const ranges=recoveryRanges(c),range=id?ranges.find(r=>r.id===id):ranges[0];
 if(!range)return null;
 const first=BigInt(range.anterior)+1n,last=BigInt(range.referencia),pad=n=>n.toString().padStart(15,'0');
 // Very old initial synchronization may contain thousands of unavailable positions.
 // Default to the most recent 1000, but expose explicit paging in either direction.
 let begin=last-first>=1000n?last-999n:first;
 if(start!==undefined&&start!==null&&start!==''){
  if(typeof start!=='string'||!/^\d{15}$/.test(start))return null;
  begin=BigInt(start);if(begin<first||begin>last)return null;
 }
 const end=begin+999n<last?begin+999n:last;
 return {range,inicio:pad(begin),fim:pad(end),anterior:pad(begin-1n),anterior_pagina:begin>first?pad(begin-1000n>first?begin-1000n:first):null,proxima_pagina:end<last?pad(end+1n):null};
}
function recoveryContains(c,nsu){
 return typeof nsu==='string'&&/^\d{15}$/.test(nsu)&&recoveryRanges(c).some(r=>nsu>r.anterior&&nsu<=r.referencia);
}
module.exports={gapPlan,proof,recoveryRanges,recoveryPage,recoveryContains};
