/* V572: endereço logístico das informações complementares da NF-e. */
(function(root){
'use strict';
const trim=v=>String(v??'').trim().replace(/\s+/g,' ');
const norm=v=>trim(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const cep=v=>/^\d{5}-?\d{3}$/.test(trim(v))?trim(v).replace(/\D/g,''):'';
const ufs='AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO';
function numero(v){return trim(v).replace(/^(?:(?:NRO|NR|N[º°]|NÚMERO|NUMERO|N)\.?\s*)+/i,'').replace(/\./g,'')}
function chave(d){return [norm(d.endereco.replace(/(?:[, ]+(?:NRO|NR|N[º°]|NÚMERO|NUMERO|N)\.?\s*|\s*,\s*)\d[\d.]*[A-Z]?\s*$/i,'')),norm(numero(d.numero)),norm(d.bairro),norm(d.cidade),norm(d.uf)].join('|')}
function parse(raw){
 const s=String(raw||''),re=/ENDERE[ÇC]O\s+DE\s+ENTREGA\s*:/gi,ms=[...s.matchAll(re)];
 if(!ms.length)return null;
 const tail=s.slice(ms[0].index+ms[0][0].length).trim();
 const cut=tail.search(/\b(?:VENDEDOR(?:A)?|PR[ÉE][ -]?VENDA|PEDIDO|BASE\s+(?:DE\s+)?C[ÁA]LCULO|OBS(?:ERVA[ÇC][ÃA]O)?|ICMS|DIFAL)\s*(?::|\b)/i);
 let body=trim(cut>=0?tail.slice(0,cut):tail);
 const rawAddress=body;
 if(ms.length!==1)return {ok:false,raw:rawAddress,motivo:'Mais de um endereço de entrega'};
 let code='';const comp=body.match(/\s+(COMP\d+)\s*$/i);if(comp){code=comp[1];body=body.slice(0,comp.index).trim()}
 let postal='';const ceps=[...body.matchAll(/\bCEP\s*:?\s*(\d{5}-?\d{3})(?!\d)/gi)];
 if(ceps.length>1)return {ok:false,raw:rawAddress,motivo:'Mais de um CEP informado'};
 if(ceps.length){postal=cep(ceps[0][1]);body=body.replace(ceps[0][0],'').replace(/[,; -]+$/,'').trim()}
 const reg=new RegExp('^(.+?),\\s*((?:(?:NRO|NR|N[º°]|NÚMERO|NUMERO|N)\\.?\\s*)?(?:\\d[\\d.]*[A-Z]?|S\\s*/?\\s*N))\\s*,\\s*([^,]+?)\\s*[-–]\\s*([^,/]+?)\\s*/\\s*('+ufs+')$','i');
 const m=body.match(reg);
 if(m){
  const d={endereco:trim(m[1]),numero:numero(m[2]),complemento:'',bairro:trim(m[3]),cidade:trim(m[4]),uf:m[5].toUpperCase(),cep:postal};
  return {ok:true,raw:rawAddress,code,dados:d,numero_pendente:false};
 }
 const semNumero=new RegExp('^([^,]+?),\\s*([^,]+?)\\s*[-–]\\s*([^,/]+?)\\s*/\\s*('+ufs+')$','i');
 const p=body.match(semNumero);
 if(!p||/^\d[\d.]*[A-Z]?$/i.test(trim(p[2])))return {ok:false,raw:rawAddress,motivo:'Formato não reconhecido; confira os campos manualmente'};
 const d={endereco:trim(p[1]),numero:'',complemento:'',bairro:trim(p[2]),cidade:trim(p[3]),uf:p[4].toUpperCase(),cep:postal};
 return {ok:true,raw:rawAddress,code,dados:d,numero_pendente:true};
}
function numeroConfirmado(v){
 const n=trim(v).replace(/^(?:NRO|NR|N[º°]|NÚMERO|NUMERO|N)\.?\s*(?=\d)/i,'');
 if(/^(?:S\s*\/?\s*N|SEM\s+N[ÚU]MERO)$/i.test(n))return 'S/N';
 return /^\d+(?:\.\d{3})*(?:[-/]\d+)?[A-Z]?$/i.test(n)?n.toUpperCase():'';
}
function pedirNumero(d){
 const v=prompt('O endereço de entrega não informa o número do imóvel.\n'+d.endereco+' — '+d.bairro+' — '+d.cidade+'/'+d.uf+'\nInforme o número confirmado, ou S/N somente se o imóvel realmente não tiver número. Cancelar deixa pendente.','');
 if(v===null||!trim(v))return '';
 const n=numeroConfirmado(v);if(!n)alert('Número inválido. Informe um número de imóvel válido ou S/N confirmado.');return n;
}
function original(n){const get=t=>Array.from(n?.children||[]).find(x=>x.localName===t)?.textContent?.trim()||'';return {endereco:get('xLgr'),numero:get('nro'),complemento:get('xCpl'),bairro:get('xBairro'),cidade:get('xMun'),uf:get('UF'),cep:cep(get('CEP'))}}
function cepCorrespondente(d,originais){if(!d.endereco||!d.numero||!d.bairro||!d.cidade||!d.uf)return '';const values=[...new Set(originais.filter(x=>x&&chave(x)===chave(d)).map(x=>cep(x.cep)).filter(Boolean))];return values.length===1?values[0]:''}
function deNfe(n){const child=(a,t)=>Array.from(a?.children||[]).find(x=>x.localName===t);const info=child(child(n,'infAdic'),'infCpl');return parse(info?.textContent)}
// V611: reutiliza cadastro somente por documento E endereço completo idêntico.
const normalV611=v=>trim(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const docV611=v=>String(v??'').replace(/\D/g,'');
function cepCadastroV611(d,documento,clientes){
 const doc=docV611(documento);
 if(![11,14].includes(doc.length)||!d?.endereco||!d.numero||!d.bairro||!d.cidade||!d.uf)return {cep:'',conflito:false};
 const chaveCompleta=x=>[normalV611(x.endereco),normalV611(numero(x.numero)),normalV611(x.bairro),normalV611(x.cidade),normalV611(x.uf)].join('|');
 const codes=[...new Set((clientes||[]).filter(c=>docV611(c.cpf_cnpj||c.cnpj||c.cpf)===doc&&chaveCompleta(c)===chaveCompleta(d)).map(c=>cep(c.cep)).filter(Boolean))];
 return {cep:codes.length===1?codes[0]:'',conflito:codes.length>1};
}
async function resolverCepV611(d,documento,clientes,originais,consulta=buscar){
 if(!d?.endereco||!d.bairro||!d.cidade||!d.uf)return {cep:'',fonte:'Informe logradouro, bairro, cidade e UF.'};
 const cadastro=cepCadastroV611(d,documento,clientes),xml=cepCorrespondente(d,originais||[]);
 if(cadastro.conflito||xml&&cadastro.cep&&xml!==cadastro.cep)return {cep:'',fonte:'CEPs divergentes no cadastro/XML; confira manualmente.'};
 if(xml)return {cep:xml,fonte:'Endereço idêntico em XML do lote'};
 if(cadastro.cep)return {cep:cadastro.cep,fonte:'Cadastro do cliente — endereço idêntico'};
 try{const c=cep(await consulta(d));return c?{cep:c,fonte:'ViaCEP — rua, bairro, cidade e UF coincidem; confira número/trecho'}:{cep:'',fonte:'CEP não localizado; informe manualmente.'}}catch(e){return {cep:'',fonte:'CEP não localizado com segurança; informe manualmente. '+(e?.message||'')}}
}
const cache=new Map();
async function buscar(d){
 if(!d.endereco||!d.cidade||!d.uf||!d.bairro)throw Error('Informe rua, bairro, cidade e UF.');
 const key=[d.uf,d.cidade,d.endereco,d.bairro].map(norm).join('|');if(cache.has(key))return cache.get(key);
 const url='https://viacep.com.br/ws/'+[d.uf,d.cidade,d.endereco].map(encodeURIComponent).join('/')+'/json/';
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);
 try{const res=await fetch(url,{signal:ctrl.signal});if(!res.ok)throw Error('Consulta de CEP indisponível.');const a=await res.json();const matches=Array.isArray(a)?a.filter(x=>norm(x.logradouro)===norm(d.endereco)&&norm(x.bairro)===norm(d.bairro)&&norm(x.localidade)===norm(d.cidade)&&norm(x.uf)===norm(d.uf)&&cep(x.cep)):[];const codes=[...new Set(matches.map(x=>cep(x.cep)))];if(a?.length>=50||codes.length!==1||matches.some(x=>trim(x.complemento)))throw Error('CEP não identificado de forma única. Confira o CEP manualmente.');cache.set(key,codes[0]);return codes[0]}finally{clearTimeout(timer)}
}
async function escolher(p,orig){
 if(!p)return null;
 if(!p.ok){alert('ENDEREÇO DE ENTREGA localizado, mas não interpretado automaticamente:\n'+p.raw+'\nConfira manualmente antes de usar.');return {manual:true}}
 if(!confirm('ENDEREÇO DE ENTREGA identificado no rodapé:\n'+p.raw+'\n\nUsar este endereço somente nesta operação? Cancelar mantém o endereço original.'))return null;
 const d={...p.dados};d.cep=d.cep||cepCorrespondente(d,[orig]);
 if(!d.cep&&confirm('O rodapé não informa CEP. Consultar pelo logradouro no ViaCEP?')){try{const c=await buscar(d);if(confirm('CEP encontrado: '+c+'. Confira se atende ao número do imóvel. Aplicar?'))d.cep=c}catch(e){alert(e.message)}}
 if(!d.cep)alert('CEP de entrega pendente. Preencha e confira antes de imprimir ou enviar.');
 if(p.numero_pendente) d.numero=pedirNumero(d);
 return {dados:d,numero_pendente:!!p.numero_pendente&&!d.numero};
}
root.EnderecoEntregaV572={parse,original,deNfe,cepCorrespondente,buscar,escolher,numeroConfirmado,pedirNumero,cepCadastroV611,resolverCepV611};
})(typeof window==='undefined'?globalThis:window);