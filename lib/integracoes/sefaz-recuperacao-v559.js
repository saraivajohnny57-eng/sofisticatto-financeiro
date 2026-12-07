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
module.exports={gapPlan,proof};
