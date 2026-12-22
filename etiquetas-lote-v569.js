/* V569 — Etiquetas de entrega em lote; dados somente na memória. */
(function(){
'use strict';
const $=id=>document.getElementById(id),MAX_NOTAS=50,MAX_PAGINAS=500;
const rows=new Map();let busy=false;
const child=(n,t)=>Array.from(n?.children||[]).find(x=>x.localName===t);
const text=(n,t)=>child(n,t)?.textContent?.trim()||'';
const all=(n,t)=>Array.from(n?.getElementsByTagName('*')||[]).filter(x=>x.localName===t);
const up=x=>String(x||'').replace(/&amp;/gi,'&').trim().toUpperCase();
const UFS=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

// V573: final do CNPJ do destinatário, não do emitente nem do CPF.
function finalCnpjV573(cnpj){const d=String(cnpj||'').replace(/[.\-\/\s]/g,'');return /^\d{14}$/.test(d)?d.slice(-2):''}
function faixaValidaV573(faixas,nome,inicio,fim,total,fonte){
 if(!nome.trim()||nome.length>50)return 'Informe um nome de até 50 caracteres.';
 if(!Number.isInteger(inicio)||!Number.isInteger(fim)||!Number.isInteger(total)||inicio<1||fim<inicio||fim>total)return 'Informe uma faixa dentro dos volumes da nota.';
 if(fonte!=='auto'&&(!Number.isInteger(Number(fonte))||Number(fonte)<12||Number(fonte)>72))return 'Fonte de 12 a 72 px, ou automática.';
 if(faixas.some(f=>inicio<=f.fim&&fim>=f.inicio))return 'Essa faixa coincide com outra identificação. Remova a faixa anterior para alterar.';
 return '';
}
function fonteFinalV574(valor){
 const n=Number(valor);return Number.isFinite(n)&&n>=10&&n<=18?Math.round(n):18;
}
function faixasImpressaoV573(faixas,total,final,mostrar,tamanhoFinal=18){
 const f=mostrar&&/^\d{2}$/.test(final)?'FINAL:'+final:'';
 const result=[];
 for(let i=1;i<=total;i++){
  const item=faixas.find(x=>i>=x.inicio&&i<=x.fim),nome=[f,item?.nome].filter(Boolean).join('\n');
  if(!nome)continue;
  const fonte=f&&!item?String(fonteFinalV574(tamanhoFinal)):item?.fonte||'auto',prev=result[result.length-1];
  if(prev&&prev.fim===i-1&&prev.nome===nome&&prev.fonte===fonte)prev.fim=i;
  else result.push({nome,fonte,inicio:i,fim:i});
 }
 return result;
}
function aplicarRodapesLoteV573(items){
 const originais=items.map(r=>r.original).filter(Boolean);let aplicados=0,ambiguos=0,semCep=0,ignorados=0;
 for(const r of items){
  if(!r.rodape){ignorados++;continue}
  if(!r.rodape.ok){r.origemEndereco='pendente';ambiguos++;continue}
  const a=r.rodape.dados,c=EnderecoEntregaV572.cepCorrespondente(a,originais);
  // Preserve a confirmed CEP only if the current complete address matches the footer.
  const same=r.origemEndereco==='rodape'&&up(r.data.endereco)===up(window.montarEnderecoEtiquetaSemDuplicarV465(a.endereco,a.numero,a.complemento))&&up(r.data.bairro)===up(a.bairro)&&up(r.data.cidade)===up(a.cidade)&&up(r.data.uf)===up(a.uf);
  const prev= same&&/^\d{8}$/.test(String(r.data.cep||'').replace(/\D/g,''))?r.data.cep:'';
  const fonte=r.cepFonte;
  aplicarEnderecoRodapeV572(r,c||prev);
  if(!a.cep&&!c&&prev)r.cepFonte=fonte||'CEP conferido anteriormente';
  aplicados++;if(!r.data.cep)semCep++;
 }
 return {aplicados,ambiguos,semCep,ignorados};
}

function somaVolumesV569(values){
 if(!values.length||values.some(x=>!/^\d+$/.test(String(x))||!Number.isSafeInteger(Number(x))||Number(x)<1))return null;
 const v=values.reduce((a,b)=>a+Number(b),0);return v<=999?v:null;
}
function somaPesoV569(values){if(!values.length||values.some(x=>!/^\d+(?:\.\d+)?$/.test(x)||!Number.isFinite(Number(x))))return null;return Math.round(values.reduce((a,b)=>a+Number(b),0)*1000)/1000}
function chaveValidaV569(k){if(!/^\d{44}$/.test(k))return false;let s=0,w=2;for(let i=42;i>=0;i--){s+=Number(k[i])*w;w=w===9?2:w+1}const r=11-s%11;return Number(k[43])===(r>=10?0:r)}
function enderecoV569(n){
 const rua=text(n,'xLgr'),numero=text(n,'nro'),complemento=text(n,'xCpl');
 const montar=window.montarEnderecoEtiquetaSemDuplicarV465;
 if(typeof montar!=='function')throw Error('Módulo de endereços indisponível. Atualize o portal com Ctrl + F5.');
 return {endereco:rua?up(montar(rua,numero,complemento)):'',bairro:up(text(n,'xBairro')),cep:text(n,'CEP').replace(/\D/g,''),cidade:up(text(n,'xMun')),uf:up(text(n,'UF'))};
}
function lerV569(raw,file){
 if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('XML com declaração insegura.');
 const xml=new DOMParser().parseFromString(raw,'application/xml'),inf=all(xml,'infNFe'),prot=all(xml,'infProt');
 if(all(xml,'parsererror').length||inf.length!==1||prot.length!==1)throw Error('Use XML de uma NF-e autorizada, com protocolo.');
 const n=inf[0],p=prot[0],ide=child(n,'ide'),dest=child(n,'dest'),transp=child(n,'transp'),key=String(n.getAttribute('Id')||'').replace(/^NFe/,'');
 const numero=text(ide,'nNF');
 if(!chaveValidaV569(key)||text(p,'chNFe')!==key||!['100','150'].includes(text(p,'cStat'))||text(ide,'tpAmb')!=='1'||text(p,'tpAmb')!=='1'||text(ide,'mod')!=='55'||!/^\d{1,9}$/.test(numero)||key.slice(25,34)!==numero.padStart(9,'0'))throw Error('Chave, número, modelo ou protocolo de produção divergentes.');
 const vol=Array.from(transp?.children||[]).filter(x=>x.localName==='vol'),end=enderecoV569(child(dest,'enderDest')),entrega=child(n,'entrega'),tr=text(child(transp,'transporta'),'xNome'),total=child(child(n,'total'),'ICMSTot');
 const original=EnderecoEntregaV572.original(child(dest,'enderDest')),rodape=EnderecoEntregaV572.deNfe(n);
 return {file,selected:true,documentoDest:text(dest,'CNPJ')||text(dest,'CPF'),entregaOriginal:entrega?EnderecoEntregaV572.original(entrega):null,finalCnpj:finalCnpjV573(text(dest,'CNPJ')),original,originalLabel:end,rodape,origemEndereco:rodape?'pendente':'destinatario',data:{cliente:up(text(dest,'xNome')),...end,numero_nf:numero,chave_nfe:key,transportadora:up(tr.split(/\s+/)[0]),quantidade_volumes:somaVolumesV569(vol.map(x=>text(x,'qVol'))),pedidos_faixas:[]},peso:somaPesoV569(vol.map(x=>text(x,'pesoB'))),tr,entrega:entrega?enderecoV569(entrega):null,ufFiscal:end.uf,difal:Number(text(total,'vICMSUFDest')||0),fcp:Number(text(total,'vFCPUFDest')||0)};
}
function aplicarEnderecoRodapeV572(row,cepSugerido=''){
 const p=row.rodape;if(!p?.ok)return;const a={...p.dados,numero:p.numero_pendente?(row.numeroEntregaV575||''):p.dados.numero};Object.assign(row.data,{endereco:up(window.montarEnderecoEtiquetaSemDuplicarV465(a.endereco,a.numero,a.complemento)),bairro:up(a.bairro),cep:a.cep||cepSugerido||'',cidade:up(a.cidade),uf:up(a.uf)});row.origemEndereco='rodape';row.enderecoConfirmadoV575=row.data.endereco;row.cepFonte=a.cep?'Rodapé':cepSugerido?'Endereço idêntico em XML do lote — confira':'CEP pendente';
}
// V611: só completa CEP do endereço efetivamente em uso, nunca sobrescreve edição manual.
function enderecoAtualV611(r){
 const d=r.data;
 const a=r.origemEndereco==='rodape'&&r.rodape?.ok?{...r.rodape.dados,numero:r.rodape.numero_pendente?(r.numeroEntregaV575||''):r.rodape.dados.numero}:r.origemEndereco==='destinatario'?r.original:r.origemEndereco==='estruturado'?r.entregaOriginal:null;
 if(!a||!a.endereco)return null;
 const esperado=window.montarEnderecoEtiquetaSemDuplicarV465(a.endereco,a.numero,a.complemento);
 if(up(esperado)!==up(d.endereco)||up(a.bairro)!==up(d.bairro)||up(a.cidade)!==up(d.cidade)||up(a.uf)!==up(d.uf))return null;
 return a;
}
function assinaturaCepV611(r){return JSON.stringify([r.origemEndereco,r.data.endereco,r.data.bairro,r.data.cidade,r.data.uf,r.data.cep,r.cepEdicaoV611||0])}
async function completarCepV611(items){
 const targets=items.filter(r=>!/^\d{8}$/.test(String(r.data.cep||'').replace(/\D/g,''))&&enderecoAtualV611(r));
 if(!targets.length)return {aplicados:0,pendentes:items.filter(r=>!/^\d{8}$/.test(String(r.data.cep||'').replace(/\D/g,''))).length};
 // Usa apenas a lista autorizada já carregada; se vazia, tenta o carregador padrão uma única vez.
 if(typeof emailClientes!=='undefined'&&!emailClientes.length&&typeof carregarClientesEmail==='function'){try{await carregarClientesEmail()}catch(e){console.warn('Cadastro indisponível para CEP',e)}}
 const clientes=typeof emailClientes!=='undefined'&&Array.isArray(emailClientes)?emailClientes:[];
 const originais=[...rows.values()].map(r=>r.original).filter(Boolean),consultas=new Map();
 const consultar=a=>{const k=JSON.stringify([a.uf,a.cidade,a.endereco,a.bairro].map(up));if(!consultas.has(k))consultas.set(k,EnderecoEntregaV572.buscar(a));return consultas.get(k)};
 let aplicados=0,idx=0;
 await Promise.all(Array.from({length:Math.min(3,targets.length)},async()=>{while(idx<targets.length){
  const r=targets[idx++],a=enderecoAtualV611(r),snap=assinaturaCepV611(r);
  if(!a||/^\d{8}$/.test(String(r.data.cep||'').replace(/\D/g,'')))continue;
  const v=await EnderecoEntregaV572.resolverCepV611(a,r.documentoDest,clientes,originais,consultar);
  if(!rows.has(r.data.chave_nfe)||assinaturaCepV611(r)!==snap)continue;
  r.cepFonte=v.fonte;if(v.cep){r.data.cep=v.cep;aplicados++}
 }}));
 return {aplicados,pendentes:items.filter(r=>!/^\d{8}$/.test(String(r.data.cep||'').replace(/\D/g,''))).length};
}
async function buscarCepsLoteV611(items){
 if(busy)return;busy=true;atualizar();aviso('Buscando CEPs ausentes no cadastro e por endereço...');
 try{const p=await completarCepV611(items);aviso(p.aplicados+' CEP(s) preenchido(s) | '+p.pendentes+' pendente(s). Confira o endereço e complete manualmente se necessário.')}catch(e){aviso('Falha na busca de CEP: '+e.message)}finally{busy=false;render()}
}
function problemasV569(d){
 const e=[];if(!String(d.cliente||'').trim())e.push('Cliente');if(!String(d.endereco||'').trim())e.push('Endereço');if(!String(d.cidade||'').trim()||!UFS.has(up(d.uf)))e.push('Cidade/UF');
 if(!/^\d{8}$/.test(String(d.cep||'').replace(/\D/g,'')))e.push('CEP');
 if(!Number.isInteger(d.quantidade_volumes)||d.quantidade_volumes<1||d.quantidade_volumes>999)e.push('Volumes');return e;
}
function pendenciasLinhaV572(row){return [...problemasV569(row.data),...(row.origemEndereco==='pendente'?['Confirmar endereço de entrega']:[]),...(row.origemEndereco==='rodape'&&row.rodape?.numero_pendente&&(!row.numeroEntregaV575||up(row.data.endereco)!==up(row.enderecoConfirmadoV575))?['Número do imóvel de entrega']:[]),...((row.data.pedidos_faixas||[]).some(f=>f.fim>row.data.quantidade_volumes)?['Revisar faixa de volumes']:[])]}
function planoV569(items){const s=items.filter(x=>x.selected);return {notas:s.length,total:s.reduce((n,x)=>n+(Number.isInteger(x.data.quantidade_volumes)&&x.data.quantidade_volumes>0?x.data.quantidade_volumes:0),0),pendentes:s.filter(x=>pendenciasLinhaV572(x).length).length}}
function el(t,s){const e=document.createElement(t);if(s!==undefined)e.textContent=s;return e}
function btn(t,fn){const b=el('button',t);b.type='button';b.className='btn roxo';b.onclick=fn;return b}
function aviso(t){for(const id of ['etqLoteAvisoV569','etqLoteAvisoImpressaoV610']){const e=$(id);if(e){e.textContent=t;e.hidden=!t}}}
function avisoImpressaoV610(t){aviso(t);window.alert(t)}
function conferirImpressaoV610(items){
 const p=planoV569(items);
 if(!p.notas)return 'Selecione pelo menos uma NF-e para gerar etiquetas.';
 if(p.pendentes)return 'Confira os dados antes de imprimir:\n'+items.filter(r=>r.selected).map(r=>({nf:r.data.numero_nf,pendencias:pendenciasLinhaV572(r)})).filter(r=>r.pendencias.length).map(r=>'NF '+r.nf+': '+r.pendencias.join(', ')).join('\n')+'\nCorrija os campos ou desmarque essas notas.';
 if(p.total>MAX_PAGINAS)return 'O limite é de 500 etiquetas por PDF. Selecione menos notas.';
 return '';
}
function atualizar(){const p=planoV569([...rows.values()]);$('etqLoteTotaisV569').textContent=rows.size+' NF-e importada(s) | '+p.notas+' selecionada(s) | '+p.total+' etiquetas | '+p.pendentes+' pendente(s)';const gerar=$('etqLoteGerarV569');gerar.disabled=busy;gerar.textContent=busy?'Processando...':p.notas?'Visualizar / imprimir '+p.total+' etiqueta(s)':'Visualizar / imprimir etiquetas selecionadas';$('etqLoteTodasV569').checked=rows.size>0&&p.notas===rows.size;$('etqLoteTodasV569').indeterminate=p.notas>0&&p.notas<rows.size}
function status(row){const p=pendenciasLinhaV572(row);row.status.textContent=p.length?'Conferir: '+p.join(', '):'Pronta para conferência';row.status.style.color=p.length?'#b45309':'#17643b'}
function campo(label,key,row,wrap,type='text',max=180){
 const l=el('label',label),i=el('input');l.style.cssText='display:flex;flex-direction:column;gap:3px;min-width:0;font-size:12px;color:#524487';i.type=type;i.value=row.data[key]??'';i.style.cssText='width:100%;box-sizing:border-box';i.maxLength=max;
 if(type==='number'){i.min=1;i.max=999;i.step=1;i.placeholder='Informe'}
 if(key==='cep')row.cepInput=i;
 i.oninput=()=>{const old=row.data[key];row.data[key]=type==='number'?(i.value===''?null:Number(i.value)):i.value;if(['endereco','bairro','cidade','uf'].includes(key)&&old!==row.data[key]){row.data.cep='';row.cepFonte='Endereço editado — confirme o CEP';if(row.cepInput)row.cepInput.value='';}if(key==='cep'){row.cepEdicaoV611=(row.cepEdicaoV611||0)+1;row.cepFonte='CEP informado manualmente';}status(row);atualizar()};l.append(i);wrap.append(l);
}
function dadosLoteV571(row,modelo){
 const d=row.data;
 return {...modelo,...d,cliente:up(d.cliente),endereco:up(d.endereco),bairro:up(d.bairro),cidade:up(d.cidade),uf:up(d.uf),transportadora:up(d.transportadora),cep:formatarCepEtiqueta(d.cep),pedidos_faixas:faixasImpressaoV573(d.pedidos_faixas||[],Number.isInteger(d.quantidade_volumes)?d.quantidade_volumes:1,row.finalCnpj,$('etqLoteFinalV573').checked,$('etqLoteFonteFinalV574').value),final_cnpj_fonte_v574:$('etqLoteFinalV573').checked&&row.finalCnpj?fonteFinalV574($('etqLoteFonteFinalV574').value):null,ajustes_tamanho:{...modelo.ajustes_tamanho},fontes_lote_v571:{...row.fontes}};
}
function destinosFonteV571(rows,row,scope){return scope==='lote'?rows:scope==='transportadora'?rows.filter(r=>up(r.data.transportadora)===up(row.data.transportadora)): [row]}
// V609: nome impresso da transportadora; não altera XML, cadastro nem coleta.
function nomeTransportadoraV609(valor){return String(valor??'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().toUpperCase().slice(0,180)}
function alterarTransportadoraV609(items,row,valor,scope='nota'){
 const nome=nomeTransportadoraV609(valor),targets=scope==='selecionadas'?items.filter(r=>r.selected):[row];
 if(scope==='selecionadas'&&!nome)return 0;
 for(const r of targets)r.data.transportadora=nome;
 return targets.length;
}
const CAMPOS_FONTES_V571=[['transportadora','Transportadora'],['destino','Destinatário'],['endereco','Endereço'],['bairro','Bairro'],['cep','CEP'],['cidade','Cidade / UF'],['nf','Nota fiscal'],['volume','Volume']];
let previaAberta=false;
async function previaV571(initial){
 if(busy||previaAberta)return;previaAberta=true;
 const items=ordem([...rows.values()]);let idx=items.indexOf(initial),volume=1,seq=0,closed=false,modelo;
 const modal=el('dialog');modal.style.cssText='width:min(1150px,96vw);max-width:96vw;max-height:94vh;border:1px solid #d9cfea;border-radius:14px;padding:14px;margin:auto;background:#fff;color:#242038;overflow:auto';
 const heading=el('h3','Prévia individual — etiquetas em lote');heading.style.color='#55489c';
 const nav=el('div');nav.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center';
 const title=el('strong'),note=el('select');note.style.cssText='flex:1;min-width:150px';for(const [i,r] of items.entries()){const o=el('option','NF '+r.data.numero_nf+' — '+r.data.cliente);o.value=String(i);note.append(o)}note.value=String(idx);
 const bprev=btn('‹ Nota anterior',()=>go(idx-1)),bnext=btn('Próxima nota ›',()=>go(idx+1)),vprev=btn('‹ Volume',()=>{volume--;draw()}),vnext=btn('Volume ›',()=>{volume++;draw()});
 const fechar=btn('Fechar',()=>modal.close());nav.append(bprev,note,bnext,vprev,title,vnext,fechar);
 const controls=el('div');controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0';
 const campo=el('select');for(const [k,t] of CAMPOS_FONTES_V571){const o=el('option',t);o.value=k;campo.append(o)}
 const size=el('input');size.type='number';size.min='7';size.max='72';size.step='1';size.style.cssText='width:84px';size.setAttribute('aria-label','Tamanho da fonte em pixels');
 const scope=el('select');for(const [v,t] of [['nota','Todos os volumes desta NF'],['transportadora','Todas desta transportadora'],['lote','Todas as notas do lote']]){const o=el('option',t);o.value=v;scope.append(o)}
 const apply=btn('Aplicar tamanho',()=>setFont(Number(size.value))),minus=btn('−',()=>setFont(Math.max(7,Number(size.value||24)-1))),plus=btn('+',()=>setFont(Math.min(72,Number(size.value||24)+1))),reset=btn('Restaurar padrão',()=>setFont(null));
 controls.append(el('strong','Campo / fonte (px)'),campo,minus,size,plus,scope,apply,reset);
 const address=el('textarea');address.rows=2;address.style.cssText='width:100%;box-sizing:border-box';address.setAttribute('aria-label','Endereço da etiqueta');
 const addrLabel=el('label','Endereço desta NF (edite e confira na prévia)');addrLabel.append(address);
 const trBox=el('div');trBox.style.cssText='display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin:10px 0';
 const trLabel=el('label','Nome da transportadora na etiqueta');trLabel.style.cssText='display:grid;gap:4px;flex:1;min-width:180px';
 const trName=el('input');trName.type='text';trName.maxLength=180;trName.placeholder='Ex.: RODONAVES';trName.style.cssText='width:100%;box-sizing:border-box';trName.setAttribute('aria-label','Nome da transportadora nesta NF');trLabel.append(trName);
 const trBatch=btn('Aplicar às notas selecionadas',()=>{const nome=nomeTransportadoraV609(trName.value),count=items.filter(r=>r.selected).length;if(!nome||!count){alert.textContent='Informe um nome e selecione pelo menos uma nota no lote.';return}if(!confirm('Alterar o nome impresso da transportadora para '+nome+' em '+count+' NF-e selecionada(s), em todos os volumes?'))return;alterarTransportadoraV609(items,row(),nome,'selecionadas');trName.value=row().data.transportadora;draw()});
 const trRestore=btn('Restaurar nome do XML',()=>{alterarTransportadoraV609(items,row(),up((row().tr||'').split(/\s+/)[0]));trName.value=row().data.transportadora;draw()});
 trBox.append(trLabel,trBatch,trRestore);
 const trHint=el('small','A edição vale para todos os volumes desta NF. Use o botão de lote somente se as notas selecionadas tiverem a mesma transportadora. Não altera XML, cadastro ou agendamento.');trHint.style.cssText='display:block;margin-bottom:10px;color:#655e76';
 const alert=el('p');alert.setAttribute('role','status');alert.style.cssText='font-size:13px;color:#97530c;min-height:18px';
 const area=el('div');area.style.cssText='overflow:auto;background:#eeeaf4;border-radius:10px;padding:14px;display:block;min-height:110mm';
 const stage=el('div');stage.style.cssText='width:150mm;height:100mm;margin:auto';area.append(stage);
 const desc=el('small','O tamanho é em pixels, como no editor atual. Os ajustes ficam no lote, não mudam o cadastro. Confira se textos maiores não sobrepõem outros campos ou códigos.');
 modal.append(heading,nav,controls,trBox,trHint,addrLabel,desc,alert,area);
 const row=()=>items[idx];
 function go(i){if(i<0||i>=items.length)return;idx=i;volume=1;address.value=row().data.endereco;trName.value=row().data.transportadora;draw()}
 note.onchange=()=>go(Number(note.value));
 trName.oninput=()=>{alterarTransportadoraV609(items,row(),trName.value);draw()};
 trName.onblur=()=>{trName.value=row().data.transportadora};
 address.oninput=()=>{const r=row();if(r.data.endereco!==address.value){r.data.cep='';r.cepFonte='Endereço editado — confirme o CEP'}r.data.endereco=address.value;draw()};
 function setFont(n){
  if(n!==null&&(!Number.isInteger(n)||n<7||n>72)){alert.textContent='Informe um tamanho inteiro de 7 a 72 px.';return}
  if(scope.value==='transportadora'&&!up(row().data.transportadora)){alert.textContent='Informe a transportadora antes de aplicar por grupo.';return}
  for(const r of destinosFonteV571(items,row(),scope.value)){r.fontes=r.fontes||{};if(n===null)delete r.fontes[campo.value];else r.fontes[campo.value]=n}
  draw();
 }
 campo.onchange=()=>syncSize();
 function syncSize(){const n=row().fontes?.[campo.value],target=stage.querySelector('.etiqueta-'+campo.value)||stage.querySelector('.etiqueta-transportadora-canvas');size.value=String(n??(target?.dataset?.fonteV571?Number(target.dataset.fonteV571):target?Math.round(parseFloat(getComputedStyle(target).fontSize)||24):24))}
 async function draw(){
  const id=++seq,r=row(),n=Math.max(1,r.data.quantidade_volumes||1);volume=Math.max(1,Math.min(n,volume));note.value=String(idx);title.textContent='VOL: '+volume+' / '+n;bprev.disabled=idx===0;bnext.disabled=idx===items.length-1;vprev.disabled=volume===1;vnext.disabled=volume>=n;
  alert.textContent='Preparando prévia...';
  try{
   const d=dadosLoteV571(r,modelo);d.quantidade_volumes=n;
   const label=criarElementoEtiqueta(d,volume);label.style.cssText+=';margin:0;border-radius:0;box-shadow:none';stage.replaceChildren(label);
   // Preserve the actual font before the vertical text is converted to canvas.
   const tr=label.querySelector('.etiqueta-transportadora'),trFont=tr?Math.round(parseFloat(getComputedStyle(tr).fontSize)||32):32;
   await prepararEtiquetaParaCaptura(label);if(closed||id!==seq)return;
   const canvas=label.querySelector('.etiqueta-transportadora-canvas');if(canvas)canvas.dataset.fonteV571=String(trFont);
   const warnings=[],page=label.getBoundingClientRect();
   for(const [k,t] of CAMPOS_FONTES_V571){
    const x=label.querySelector('.etiqueta-'+k)||(k==='transportadora'?canvas:null);if(!x||getComputedStyle(x).display==='none')continue;
    const b=x.getBoundingClientRect();
    if(b.left<page.left-1||b.right>page.right+1||b.top<page.top-1||b.bottom>page.bottom+1||x.scrollWidth>x.clientWidth+2||x.scrollHeight>x.clientHeight+2)warnings.push(t);
   }
   alert.textContent=warnings.length?'Confira possível corte ou sobreposição: '+warnings.join(', ')+'.': 'Prévia pronta. Confira o endereço e a leitura dos códigos antes de imprimir.';
   syncSize();
  }catch(e){if(!closed&&id===seq)alert.textContent='Erro na prévia: '+e.message}
 }
 modal.addEventListener('close',()=>{closed=true;seq++;previaAberta=false;modal.remove();render()},{once:true});
 try{await carregarBibliotecasEtiqueta();modelo=dadosEtiquetaFormulario();document.body.append(modal);modal.showModal();address.value=row().data.endereco;trName.value=row().data.transportadora;draw()}catch(e){previaAberta=false;modal.remove();aviso('Não foi possível abrir a prévia: '+e.message)}
}
function ordem(items){return $('etqLoteOrdemV569').value==='transportadora'?[...items].sort((a,b)=>a.data.transportadora.localeCompare(b.data.transportadora,'pt-BR')||Number(a.data.numero_nf)-Number(b.data.numero_nf)):items}

function editorFaixasV573(row){
 const d=row.data,details=el('details'),summary=el('summary','Identificar volumes'+(d.pedidos_faixas.length?' ('+d.pedidos_faixas.length+')':''));
 summary.style.cssText='cursor:pointer;color:#55489c;font-weight:600';details.append(summary);
 const wrap=el('div');wrap.style.cssText='display:grid;gap:6px;padding:8px 0';
 const nome=el('input');nome.placeholder='Ex.: DENISE, IVO, PEDIDO 123';nome.maxLength=50;
 const inicio=el('input'),fim=el('input'),fonte=el('input');
 for(const [i,v] of [[inicio,1],[fim,d.quantidade_volumes||1]]){i.type='number';i.min='1';i.max=String(d.quantidade_volumes||1);i.step='1';i.value=String(v)}
 fonte.type='number';fonte.min='12';fonte.max='72';fonte.step='1';fonte.placeholder='Auto';
 const fields=el('div');fields.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px';
 for(const [t,i] of [['Nome / pedido',nome],['Fonte (px, vazio = auto)',fonte],['Do volume',inicio],['Até o volume',fim]]){const l=el('label',t);l.style.cssText='font-size:12px;display:grid;gap:2px;min-width:0';i.style.cssText='width:100%;box-sizing:border-box';l.append(i);fields.append(l)}
 const status=el('small');status.style.color='#97530c';status.setAttribute('role','status');
 const list=el('div');list.style.cssText='display:grid;gap:4px';
 function refresh(){list.replaceChildren();for(const f of d.pedidos_faixas){const line=el('div');line.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap';line.append(el('small',f.nome+' | VOL '+f.inicio+'–'+f.fim+' | '+(f.fonte==='auto'?'Auto':f.fonte+'px')),btn('Excluir',()=>{if(busy)return;d.pedidos_faixas=d.pedidos_faixas.filter(x=>x!==f);refresh();atualizar()}));list.append(line)}summary.textContent='Identificar volumes'+(d.pedidos_faixas.length?' ('+d.pedidos_faixas.length+')':'');const p=pendenciasLinhaV572(row);row.status.textContent=p.length?'Conferir: '+p.join(', '):'Pronta para conferência';row.status.style.color=p.length?'#b45309':'#17643b'}
 wrap.append(fields,btn('Adicionar identificação',()=>{if(busy)return;const n=up(nome.value),a=Number(inicio.value),b=Number(fim.value),f=fonte.value||'auto';const erro=faixaValidaV573(d.pedidos_faixas,n,a,b,d.quantidade_volumes,f);if(erro){status.textContent=erro;return}d.pedidos_faixas.push({nome:n,inicio:a,fim:b,fonte:f});nome.value='';status.textContent='Identificação adicionada. Confira a prévia.';refresh();atualizar()}),status,list);
 details.append(wrap);refresh();return details;
}

function render(){
 const host=$('etqLoteListaV569');host.replaceChildren();
 for(const row of ordem([...rows.values()])){
  const d=row.data,card=el('article');card.style.cssText='border:1px solid #ddd5ee;border-radius:10px;padding:12px;background:#fff;display:grid;gap:8px';
  const head=el('div');head.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';
  const ck=el('input');ck.type='checkbox';ck.checked=row.selected;ck.style.width='auto';ck.onchange=()=>{row.selected=ck.checked;atualizar()};
  const label=el('label');label.style.cssText='display:flex;align-items:center;gap:8px;flex:1;min-width:170px;font-weight:700';label.append(ck,document.createTextNode('NF '+d.numero_nf+' — '+d.cliente));row.status=el('small');status(row);head.append(label,row.status,btn('Remover',()=>{if(!busy){rows.delete(d.chave_nfe);render()}}));
  const cols=el('div');cols.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px';
  campo('Transportadora','transportadora',row,cols);campo('Volumes','quantidade_volumes',row,cols,'number');
  const info=el('small','Destino: '+d.cidade+'/'+d.uf+' | Peso bruto XML: '+(row.peso===null?'não informado':row.peso.toLocaleString('pt-BR')+' kg')+(row.tr?' | '+row.tr:''));info.style.color='#655e76';
  const addr=el('small','Endereço: '+d.endereco+' — '+d.bairro+' — '+d.cep);addr.style.overflowWrap='anywhere';
  const details=el('details'),summary=el('summary','Editar cliente e endereço');summary.style.cssText='cursor:pointer;color:#55489c;font-weight:600';details.append(summary);
  const fields=el('div');fields.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px';
  for(const [l,k,m] of [['Cliente','cliente',160],['Endereço','endereco',180],['Bairro','bairro',80],['CEP','cep',9],['Cidade','cidade',80],['UF','uf',2]])campo(l,k,row,fields,'text',m);details.append(fields,el('small','CEP: '+(row.cepFonte|| (d.cep?'XML / endereço informado':'Não informado'))),btn('Buscar CEP automaticamente',()=>buscarCepsLoteV611([row])));
  if(!d.cep)details.open=true;
  if(row.rodape){details.open=true;const p=row.rodape;details.append(el('p','ENDEREÇO DE ENTREGA (rodapé): '+p.raw),el('small','Origem atual: '+row.origemEndereco+' | '+(row.cepFonte||'Conferir CEP')+(p.code?' | Referência adicional no rodapé: '+p.code+' (confira se é complemento)':'')));if(p.ok){if(p.numero_pendente&&row.origemEndereco==='rodape'){details.append(el('p',row.numeroEntregaV575&&up(d.endereco)===up(row.enderecoConfirmadoV575)?'Número de entrega confirmado: '+row.numeroEntregaV575:'O rodapé não informa o número do imóvel.'),btn('Informar / corrigir número de entrega',()=>{if(busy)return;const n=EnderecoEntregaV572.pedirNumero(p.dados);if(!n)return;const postal=d.cep,fonte=row.cepFonte;row.numeroEntregaV575=n;d.endereco=up(window.montarEnderecoEtiquetaSemDuplicarV465(p.dados.endereco,n,p.dados.complemento));row.enderecoConfirmadoV575=d.endereco;d.cep=postal;row.cepFonte=fonte;render();if(!d.cep)buscarCepsLoteV611([row])}))}details.append(btn('Usar endereço do rodapé',()=>{if(!busy){aplicarEnderecoRodapeV572(row);render();buscarCepsLoteV611([row])}}),btn('Buscar CEP do rodapé',()=>{if(row.origemEndereco!=='rodape'){avisoImpressaoV610('Use o endereço do rodapé antes de buscar seu CEP.');return}buscarCepsLoteV611([row])}));}else{details.append(el('p',p.motivo),btn('Confirmar endereço revisado manualmente',()=>{if(!busy&&confirm('Os campos preenchidos correspondem ao endereço correto de entrega?')){row.origemEndereco='manual';render()}}))}details.append(btn('Usar endereço do destinatário',()=>{if(!busy&&confirm('Usar o endereço do destinatário em vez do rodapé?')){Object.assign(d,row.originalLabel);row.origemEndereco='destinatario';row.cepFonte='XML destinatário';render()}}))}
  if(row.entrega){details.open=true;details.append(el('p','A NF-e contém endereço de entrega estruturado. Confira qual utilizar.'),btn('Usar endereço de entrega estruturado',()=>{if(!busy){Object.assign(d,row.entrega);row.origemEndereco='estruturado';row.cepFonte='XML entrega';render();if(!d.cep)buscarCepsLoteV611([row])}}))}
  const actions=el('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center';
  actions.append(btn('Prévia / ajustar fonte',()=>previaV571(row)));
  if(row.difal>0||row.fcp>0){const f=el('small','Conferir GNRE: DIFAL R$ '+row.difal.toFixed(2)+' | FCP R$ '+row.fcp.toFixed(2));f.style.color='#97530c';actions.append(f)}
  if(['PA','MG','SE','RJ'].includes(row.ufFiscal))actions.append(btn('Abrir GNRE',async()=>{if(busy)return;try{if(typeof window.gnreAbrirModalEtiquetaV546!=='function')throw Error('Emissor GNRE indisponível.');await window.gnreAbrirModalEtiquetaV546(row.file,d.chave_nfe)}catch(e){aviso(e.message)}}));
  actions.append(btn('Abrir coleta',async()=>{
   if(row.rodape&&pendenciasLinhaV572(row).length){aviso('Confira o endereço e CEP antes de abrir a coleta.');return}
   let escolhido=null;
   if(row.rodape){
    const base=row.origemEndereco==='rodape'?{...row.rodape.dados,numero:row.rodape.numero_pendente?row.numeroEntregaV575:row.rodape.dados.numero}:row.origemEndereco==='destinatario'?row.original:row.origemEndereco==='estruturado'?{endereco:row.entrega.endereco,numero:'',complemento:'',bairro:row.entrega.bairro,cidade:row.entrega.cidade,uf:row.entrega.uf}:null;
    if(base&&up(window.montarEnderecoEtiquetaSemDuplicarV465(base.endereco,base.numero,base.complemento))===up(d.endereco)){escolhido={...base,cep:d.cep,bairro:d.bairro,cidade:d.cidade,uf:d.uf}}
    else {aviso('O endereço foi editado manualmente. Abra a coleta pela aba própria e confira logradouro e número separadamente.');return}
   }
   if(busy||!confirm('Abrir novo agendamento para NF '+d.numero_nf+' a partir do XML original? Substitui o formulário atual. Nada será salvo ou enviado automaticamente. Confira os dados na próxima tela.'))return;
   busy=true;atualizar();
   try{if(typeof importarXmlAgendamentoColeta!=='function'||typeof limparFormularioColeta!=='function')throw Error('Módulo de coleta indisponível.');
    mostrarAbaEmail('coletas');await inicializarModuloColetas();mostrarPainelColeta('nova');limparFormularioColeta();
    for(const id of ['coletaTransportadoraId','coletaModeloId','coletaChaveNfeFiscal','coletaMedidas','coletaNatureza','coletaMercadoria','coletaEmbalagem'])if($(id))$(id).value='';
    await importarXmlAgendamentoColeta(row.file,escolhido);
    if($('coletaChaveNfeFiscal')?.value===d.chave_nfe&&$('coletaNumeroNf')?.value===d.numero_nf&&Number.isInteger(d.quantidade_volumes)&&$('coletaVolumes')){$('coletaVolumes').value=String(d.quantidade_volumes);atualizarPreviaColeta()}
   }catch(e){aviso(e.message)}finally{busy=false;atualizar()}
  }));
  const finalInfo=el('small',row.finalCnpj?'CNPJ do destinatário — FINAL:'+row.finalCnpj:'Sem CNPJ do destinatário — final não será impresso');finalInfo.style.color='#55489c';
  card.append(head,cols,info,addr,finalInfo,details,editorFaixasV573(row),actions);host.append(card);
 }
 atualizar();
}
async function importar(files){
 if(busy)return;busy=true;atualizar();const errors=[];let count=0,dup=0;
 try{for(const file of Array.from(files||[])){
  if(rows.size>=MAX_NOTAS){errors.push('Limite de 50 NF-e atingido.');break}
  try{if(!/\.xml$/i.test(file.name)||file.size>2*1024*1024||!file.size)throw Error('Selecione XML de até 2 MB.');const r=lerV569(await file.text(),file);if(rows.has(r.data.chave_nfe)){dup++;continue}rows.set(r.data.chave_nfe,r);if($('etqLoteAutoRodapeV573').checked&&r.rodape?.ok&&!r.entrega){aplicarEnderecoRodapeV572(r)}count++}catch(e){errors.push(file.name+': '+e.message)}
 }aviso('Buscando CEPs ausentes...');const p=await completarCepV611([...rows.values()]);errors.push(p.aplicados+' CEP(s) completado(s); '+p.pendentes+' pendente(s).')}catch(e){errors.push('Busca de CEP: '+e.message)}finally{busy=false;render();aviso(count+' adicionada(s), '+dup+' duplicada(s) ignorada(s). '+errors.join(' | '))}
}
async function gerar(){
 if(busy){aviso('Já existe uma operação de etiquetas em andamento.');return}
 busy=true;atualizar();
 try{
  const items=ordem([...rows.values()].filter(x=>x.selected));
  const erro=conferirImpressaoV610(items);
  if(erro){avisoImpressaoV610(erro);return}
  if(typeof window.visualizarLoteEtiquetasV569!=='function')throw Error('Visualizador de etiquetas não carregado. Atualize a página com Ctrl + F5.');
  if(typeof dadosEtiquetaFormulario!=='function'||typeof formatarCepEtiqueta!=='function')throw Error('Módulo de etiquetas indisponível. Atualize a página com Ctrl + F5.');
  const modelo=dadosEtiquetaFormulario(),data=items.map(r=>dadosLoteV571(r,modelo));
  aviso('Abrindo a prévia de '+planoV569(items).total+' etiqueta(s)...');
  await window.visualizarLoteEtiquetasV569(data);
  aviso('Visualização encerrada ou disponível no balão. Confira o PDF antes de imprimir.');
 }catch(e){avisoImpressaoV610('Não foi possível abrir as etiquetas: '+(e?.message||e))}
 finally{busy=false;atualizar()}
}
function init(){
 if(!$('etqLoteV569'))return;
 $('etqLoteArquivosV569').onchange=e=>{const files=Array.from(e.target.files||[]);e.target.value='';importar(files)};
 for(const t of ['dragenter','dragover','dragleave','drop'])$('etqLoteDropV569').addEventListener(t,e=>{e.preventDefault();if(t==='drop')importar(e.dataTransfer?.files)});
 $('etqLoteTodasV569').onchange=e=>{for(const r of rows.values())r.selected=e.target.checked;render()};
 $('etqLoteOrdemV569').onchange=render;
 $('etqLoteLimparV569').onclick=()=>{if(!busy&&(!rows.size||confirm('Limpar o lote atual? Nenhum histórico será excluído.'))){rows.clear();render();aviso('Lote limpo.')}};
 $('etqLoteRodapesV573').onclick=()=>{if(busy||!rows.size)return;if(!confirm('Aplicar o endereço do rodapé a TODAS as notas importadas que tenham essa observação? Endereços revisados anteriormente poderão ser substituídos. Notas sem rodapé permanecem intactas; casos ambíguos ficam pendentes.'))return;const p=aplicarRodapesLoteV573([...rows.values()]);render();aviso(p.aplicados+' endereço(s) aplicado(s) | '+p.semCep+' sem CEP | '+p.ambiguos+' ambíguo(s) | '+p.ignorados+' sem rodapé. Confira as pendências antes de imprimir.');buscarCepsLoteV611([...rows.values()])};
 $('etqLoteFinalV573').onchange=()=>{atualizar();aviso($('etqLoteFinalV573').checked?'Final do CNPJ habilitado para todas as etiquetas do lote. Notas sem CNPJ não recebem final.':'Final do CNPJ desabilitado.')};
 const fonteFinal=$('etqLoteFonteFinalV574');
 const ajustarFinal=delta=>{fonteFinal.value=String(delta===null?18:Math.min(18,Math.max(10,fonteFinalV574(fonteFinal.value)+delta)));$('etqLoteMenosFinalV574').disabled=Number(fonteFinal.value)<=10;$('etqLoteMaisFinalV574').disabled=Number(fonteFinal.value)>=18;aviso('Fonte FINAL: '+fonteFinal.value+' px para todas as etiquetas do lote. Abra a prévia para conferir.');};
 $('etqLoteMenosFinalV574').onclick=()=>ajustarFinal(-1);
 $('etqLoteMaisFinalV574').onclick=()=>ajustarFinal(1);
 $('etqLoteResetFinalV574').onclick=()=>ajustarFinal(null);
 $('etqLoteMaisFinalV574').disabled=true;
 $('etqLoteBuscarCepV611').onclick=()=>buscarCepsLoteV611([...rows.values()].filter(r=>r.selected));$('etqLoteGerarV569').onclick=gerar;render();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();