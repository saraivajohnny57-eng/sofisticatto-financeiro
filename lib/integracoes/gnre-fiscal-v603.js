'use strict';
const portal=require('../portal/secure'),{json,supabaseRest}=require('./_utils');
const {agruparHistorico}=require('../../gnre-fiscal-v603');
const {PDFDocument}=require('pdf-lib');
const cols='id,chave_nfe,numero_nfe,uf_favorecida,receita,ambiente,situacao,numero_guia,criado_em';
const qs=o=>'?'+new URLSearchParams(o).toString();
async function historico(doc,uf,s=supabaseRest){
 if(!/^(?:\d{11}|\d{14})$/.test(doc)||!/^[A-Z]{2}$/.test(uf))throw TypeError('Documento/UF inválido.');
 const filtros={select:cols,ambiente:'eq.producao',situacao:'eq.emitida',uf_favorecida:'eq.'+uf,order:'criado_em.desc',limit:'100'};
 const rows=await s('gnre_guias_arquivo',{query:qs({...filtros,'resposta_resumo->perfil_fiscal_v603->>documento':'eq.'+doc})});
 const direct=agruparHistorico(rows);if(direct)return {...direct,origem:'arquivo_confirmado'};
 // Legados: vínculo indireto pela cotação, não confirma destinatário da guia.
 const formatted=doc.length===14?doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4');
 const quotes=await s('frete_cotacoes',{query:qs({select:'numero_nf,cpf_cnpj_destino,uf_destino',cpf_cnpj_destino:'in.('+[doc,formatted].join(',')+')',uf_destino:'eq.'+uf,numero_nf:'not.is.null',order:'created_at.desc',limit:'50'})});
 const nums=[...new Set((quotes||[]).filter(q=>String(q.cpf_cnpj_destino).replace(/\D/g,'')===doc&&q.uf_destino===uf).map(q=>String(q.numero_nf)).filter(x=>/^\d{1,9}$/.test(x)))];
 if(!nums.length)return null;
 const old=await s('gnre_guias_arquivo',{query:qs({...filtros,numero_nfe:'in.('+nums.join(',')+')','resposta_resumo->perfil_fiscal_v603->>documento':'is.null'})});
 const h=agruparHistorico(old);return h?{...h,origem:'vinculo_indireto_cotacao'}:null;
}
async function combinar(chave,uf,s=supabaseRest,pdf=PDFDocument){
 if(!/^\d{44}$/.test(chave)||!/^[A-Z]{2}$/.test(uf))throw TypeError('Chave/UF inválida.');
 const rows=await s('gnre_guias_arquivo',{query:qs({select:cols,chave_nfe:'eq.'+chave,uf_favorecida:'eq.'+uf,ambiente:'eq.producao',situacao:'eq.emitida',receita:'in.(100099,100102,100129)',limit:'4'})});
 if(!Array.isArray(rows)||rows.length!==2||new Set(rows.map(r=>r.receita)).size!==2||!rows.every(r=>r.chave_nfe===chave&&r.uf_favorecida===uf&&r.ambiente==='producao'&&r.situacao==='emitida'&&r.numero_guia&&/^[1-9]\d{0,17}$/.test(String(r.id)))||!rows.some(r=>r.receita==='100129'))throw TypeError('São necessárias duas guias oficiais distintas da mesma NF-e, incluindo FCP.');
 const out=await pdf.create();for(const r of rows.slice().sort((a,b)=>a.receita.localeCompare(b.receita))){
  const a=await s('gnre_guias_arquivo',{query:qs({select:'pdf_base64',id:'eq.'+r.id,chave_nfe:'eq.'+chave,ambiente:'eq.producao',situacao:'eq.emitida',limit:'1'})});
  const b=String(a?.[0]?.pdf_base64||'');if(!/^[A-Za-z0-9+/]+={0,2}$/.test(b)||b.length>3000000)throw TypeError('PDF oficial indisponível.');
  const bytes=Buffer.from(b,'base64');if(bytes.subarray(0,5).toString()!=='%PDF-')throw TypeError('PDF inválido.');
  const d=await pdf.load(bytes);if(d.getPageCount()!==1)throw TypeError('Guia com mais de uma página: preserve o PDF individual.');
  const [page]=await out.copyPages(d,[0]);out.addPage(page);
 }
 const result=Buffer.from(await out.save());if(result.length>4000000)throw TypeError('PDF combinado excede o limite; use os PDFs individuais.');return result;
}
async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='POST')return json(res,405,{ok:false,erro:'Método inválido.'});
 const u=portal.session(req);if(!portal.sameOrigin(req)||!u||!['admin','financeiro'].includes(u.tipo))return json(res,403,{ok:false,erro:'Sessão financeira necessária.'});
 try{
  const a=await portal.db('/rest/v1/usuarios?select=id,login,tipo,ativo&id=eq.'+encodeURIComponent(u.id)+'&limit=1');const users=await a.json();if(!a.ok||!Array.isArray(users)||!users.some(x=>String(x.id)===String(u.id)&&x.login===u.login&&x.tipo===u.tipo&&x.ativo!==false))return json(res,403,{ok:false,erro:'Usuário sem autorização ativa.'});
  const b=req.body||{};if(b.modo==='historico')return json(res,200,{ok:true,historico:await historico(String(b.documento||''),String(b.uf||''))});
  if(b.modo==='pdf-duplo'){const bytes=await combinar(String(b.chave||''),String(b.uf||''));res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','inline; filename="GNRE-dupla.pdf"');return res.status(200).send(bytes)}
  return json(res,400,{ok:false,erro:'Modo inválido.'});
 }catch(e){return json(res,e instanceof TypeError?422:503,{ok:false,erro:e instanceof TypeError?e.message:'Conferência fiscal indisponível.'})}
}
module.exports=handler;module.exports.historico=historico;module.exports.combinar=combinar;
