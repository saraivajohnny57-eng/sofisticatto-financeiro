/* V603: classificação documental, sem presumir obrigação fiscal. */
(function(root,factory){const m=factory();if(typeof module==='object'&&module.exports)module.exports=m;else root.GnreFiscalV603=m})(typeof globalThis==='object'?globalThis:this,function(){
 const money=v=>/^(0|[1-9]\d{0,9})\.\d{2}$/.test(String(v??''))?Math.round(Number(v)*100):null;
 const supported=(uf,r)=>uf==='SE'&&['100102','100129'].includes(r)||['MG','PA'].includes(uf)&&r==='100102';
 // V604: triagem documental, não enquadramento definitivo. RICMS/MG Anexo VII, parte 1 arts. 13–15 e parte 2 cap. 20; Decreto 49.273/2026.
 // Anexo VII, parte 2, cap. 20, itens 6, 27 e 28. A posição 3301 exige conferir conteúdo e descrição.
 const candidatosMG={'33072010':'20.027.00/20.027.01/20.028.00','33049910':'20.014.00','33049990':'20.015.00/20.016.00','34013000':'20.037.00','33069000':'20.025.00','33072090':'20.029.00/20.029.01/20.030.00'};
 // Referências do capítulo 20, não classificação automática definitiva.
 const mvaMG={'33049910':59.60,'33049990':32.24,'34013000':45.61,'33069000':44.93,'33072090':52.15};
 function referenciaMg(i){
  if(!/^\d{8}$/.test(i.ncm))return '';
  return i.ncm.startsWith('3301')?'20.006.00':candidatosMG[i.ncm]||'';
 }
 function revisarMg(i){
  const ref=referenciaMg(i),nome=norm(i.descricao);
  if(!ref)return 'Sem regra local. Conferir classificação.';
  if(i.cest&&!ref.split('/').some(c=>c.replaceAll('.','')===i.cest))return 'CEST divergente da referência.';
  if(i.ncm.startsWith('3301'))return 'Conferir se é óleo essencial ou preparação abrangida e embalagem de até 500 ml.';
  if(i.ncm.startsWith('330720')&&!/DESOD|ANTIPERSP/.test(nome))return 'Confirmar função desodorante ou antiperspirante.';
  if(i.ncm==='33049910'&&!/CREME|LOCAO/.test(nome))return 'Confirmar se é creme de beleza, nutritivo ou loção tônica.';
  return '';
 }
 function perfilMg(n){
  const data=String(n.dataEmissao||'').slice(0,10);
  if(n.statusAutorizacao!=='100'||!/^\d{44}$/.test(n.chave||'')||n.chave!==n.chaveProtocolo||n.ambienteNfe!=='1'||n.ambienteProtocolo!=='1'||n.tipoOperacao!=='1'||n.destinoOperacao!=='2'||n.finalidade!=='1'||n.ufOrigem!=='GO'||n.ufDestino!=='MG'||n.consumidorFinal!=='0'||n.indIeDest!=='1'||data<'2026-08-11'||data>'2026-12-31'||!/^\d{4}-\d{2}-\d{2}$/.test(data))return null;
  return (Array.isArray(n.itens)?n.itens:[]).map(i=>{
   const solar=/FILTRO SOLAR|PROTETOR SOLAR|ANTISSOLAR/i.test(i.descricao||'');
   const higiene=i.ncm==='33069000'||/HIGIENE BUCAL|AROMAT BUCAL|FIO DENTAL|XAMPU|SHAMPOO/i.test(i.descricao||'');
   return {...i,cestReferencia:solar?'20.016.00 (NCM esperado 33049990)':referenciaMg(i),revisao:revisarMg(i),mvaReferencia:solar?32.24:(mvaMG[i.ncm]??null),internaReferencia:i.ncm.startsWith('33')?25:i.ncm==='34013000'?18:null,femReferencia:solar||higiene||i.ncm==='34013000'?0:i.ncm.startsWith('33')?2:null,divergencia:solar&&i.ncm!=='33049990'};
  });
 }
 // V606: rascunho hipotético MVA, não confirma incidência nem ausência de PMPF.
 function sugerirMg(n){
  const itens=perfilMg(n);if(!itens)return [];
  return itens.map(i=>{
   const produto=money(i.valor),adicionais=[i.frete,i.seguro,i.outros,i.ipi].map(v=>v===''||v===undefined?0:money(v));
   const base=produto!==null&&adicionais.every(v=>v!==null)?produto+adicionais.reduce((a,b)=>a+b,0):null;
   const inter=Number(i.aliquotaInter),ok=!i.divergencia&&i.cestReferencia&&i.mvaReferencia!==null&&i.internaReferencia!==null&&i.femReferencia!==null&&base>0&&money(i.icmsProprio)!==null&&[4,7,12].includes(inter);
   return {item:i.item,modo:ok?'mva':'',base:base===null?'':(base/100).toFixed(2),icms:i.icmsProprio||'',interna:i.internaReferencia===null?'':String(i.internaReferencia),fem:i.femReferencia===null?'':String(i.femReferencia),mva:i.mvaReferencia===null?'':String(i.mvaReferencia),inter:[4,7,12].includes(inter)?String(inter):'',carga:i.internaReferencia===null?'':String(i.internaReferencia),semPmpf:false,ajuste:true,pendencia:i.divergencia?'Revisar classificação do protetor solar.':!ok?'Dados ou referência fiscal insuficientes.':'',hipotese:true};
  });
 }
 // V607: catálogo fiscal reutilizável, apenas para simulação. Não é base oficial automática.
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
 function validarCatalogoMg(obj){
  if(!obj||obj.versao!==1||obj.uf!=='MG'||!Array.isArray(obj.produtos)||obj.produtos.length>10000)throw Error('Catálogo inválido: use o modelo MG, versão 1.');
  const seen=new Set();
  for(const p of obj.produtos){
   if(!p||!p.codigo||!p.descricao||!p.unidade||!/^\d{8}$/.test(p.ncm||'')||!/^\d{7}$/.test(String(p.cest||'').replace(/\D/g,''))||!p.marca||!p.fonte||!p.inicio||!p.fim||!/^\d{4}-\d{2}-\d{2}$/.test(p.inicio)||!/^\d{4}-\d{2}-\d{2}$/.test(p.fim)||p.inicio>p.fim||!['mva','pmpf','sugerido'].includes(p.modo))throw Error('Regra incompleta para código '+(p?.codigo||'?')+'.');
   if(!Number.isFinite(p.interna)||p.interna<=0||p.interna>=100||![0,2].includes(p.fem)||!Number.isFinite(p.mva)||p.mva<0||p.mva>999||!Number.isFinite(p.carga)||p.carga<=0||p.carga>=100)throw Error('Alíquotas/MVA inválidas: '+p.codigo);
   if(p.modo==='mva'&&p.semPmpfPreco!==true)throw Error('MVA requer confirmação das bases prioritárias: '+p.codigo);
   if(p.modo!=='mva'&&(!Number.isFinite(p.precoUnidade)||p.precoUnidade<=0))throw Error('Preço por embalagem/unidade inválido: '+p.codigo);
   if(p.modo==='sugerido'&&typeof p.freteIncluido!=='boolean')throw Error('Informe se o preço sugerido inclui frete: '+p.codigo);
   const k=[String(p.codigo),p.ncm,norm(p.descricao),p.inicio,p.fim].join('|');if(seen.has(k))throw Error('Regra duplicada: '+p.codigo);seen.add(k);
  }
  return obj;
 }
 function aplicarCatalogoMg(n,catalogo){
  const itens=perfilMg(n)||[],drafts=sugerirMg(n),data=String(n.dataEmissao||'').slice(0,10);
  const rules=validarCatalogoMg(catalogo).produtos;
  return drafts.map((d,j)=>{
   const i=itens[j];
   if(i.divergencia)return {...d,catalogo:null,pendencia:'NCM divergente: corrigir no documento fiscal; catálogo não altera XML.'};
   const rs=rules.filter(p=>String(p.codigo)===String(i.codigo)&&p.ncm===i.ncm&&norm(p.descricao)===norm(i.descricao)&&norm(p.unidade)===norm(i.unidade)&&data>=p.inicio&&data<=p.fim&&(!/^\d{8,14}$/.test(i.gtin||'')||String(p.gtin||'')===i.gtin)&&(!i.cest||String(p.cest).replace(/\D/g,'')===i.cest));
   if(rs.length!==1)return {...d,catalogo:null,pendencia:rs.length?'Regras fiscais concorrentes; revisar catálogo.':'Sem regra específica vigente; referência MVA apenas hipotética.'};
   const p=rs[0],q=Number(i.quantidade),op=money(d.base);let modo=p.modo,bc=op;
   if(!(q>0&&Number.isFinite(q)&&op!==null&&op>0))return {...d,catalogo:null,pendencia:'Quantidade ou valor da operação inválido.'};
   if(modo==='pmpf'){
    bc=Math.round(p.precoUnidade*q*100);
    // SAIF 91/2026 art. 2 II b: nacional (origem 0), limiar 68%.
    // Outras origens não são inferidas a partir de alíquota.
    if(i.origem!=='0')return {...d,catalogo:null,pendencia:'Origem exige confirmação do limiar PMPF de 63% ou 68%.'};
    if(op*100>=bc*68){modo='mva';bc=op}
   }else if(modo==='sugerido'){
    const frete=i.frete?money(i.frete):0;if(frete===null)return {...d,catalogo:null,pendencia:'Frete do item inválido.'};
    bc=Math.round(p.precoUnidade*q*100)+(p.freteIncluido?0:frete);
   }
   if(!Number.isSafeInteger(bc)||bc<=0)return {...d,catalogo:null,pendencia:'Base calculada inválida.'};
   return {...d,modo,base:(bc/100).toFixed(2),interna:String(p.interna),fem:String(p.fem),mva:String(p.mva),carga:String(p.carga),semPmpf:false,catalogo:{revisaoManual:p.revisaoManual===true,marca:String(p.marca),cest:String(p.cest),fonte:String(p.fonte),fim:p.fim},pendencia:'',hipotese:true};
  });
 }
 // Prévia somente para regras vigentes e unívocas. Nunca alimenta a emissão.
 function previaDestinatarioMg(n,rascunhos){
  const itens=perfilMg(n);
  if(!itens?.length||new Set(itens.map(i=>i.item)).size!==itens.length)return null;
  const linhas=itens.map((i,j)=>{
   const r=rascunhos[j];
   const pendente=motivo=>({item:i.item,motivo});
   if(i.revisao||i.divergencia)return pendente(i.revisao||'Revisar NCM.');
   const cestCatalogo=String(r?.catalogo?.cest||'').replaceAll('.','');
   if(!i.cest&&(!r?.catalogo?.revisaoManual||!i.cestReferencia.replaceAll('.','').split('/').includes(cestCatalogo)))return pendente('CEST ausente no XML. Conferir no cadastro fiscal.');
   if(!r?.catalogo||r.item!==i.item)return pendente(r?.pendencia||'Falta regra vigente.');
   if(r.modo==='mva')return pendente('Confirmar bases prioritárias e ajuste da MVA no simulador.');
   try{
    const valor=simularMg({...n,itens:[i]},[r],true).itens[0];
    if(![valor.st,valor.fem,valor.base].every(Number.isSafeInteger))return pendente('Conferir valores.');
    return {...valor,fonte:r.catalogo.fonte,cestCatalogo:i.cest?'':cestCatalogo};
   }catch(e){return pendente(e.message)}
  });
  const calculadas=linhas.filter(l=>!l.motivo);
  const soma=k=>calculadas.reduce((s,l)=>s+l[k],0);
  return {linhas,quantidade:calculadas.length,completa:calculadas.length===linhas.length,st:calculadas.length?soma('st'):null,fem:calculadas.length?soma('fem'):null,habilitada:false};
 }
 function simularParcialMg(n,rows,confirmado){
  if(!confirmado)throw Error('Confirme as hipóteses fiscais da simulação.');
  const itens=perfilMg(n);if(!itens?.length||!Array.isArray(rows)||rows.length!==itens.length)throw Error('Itens da NF-e não conferidos.');
  const calculados=[],pendencias=[];
  for(let j=0;j<itens.length;j++){const i=itens[j],r=rows[j];try{if(i.divergencia)throw Error('Classificação fiscal divergente; não somar como zero.');if(r.modo==='excluido')throw Error('Item excluído manualmente; conferir obrigação separadamente.');const x=simularMg({...n,itens:[i]},[r],true);calculados.push(...x.itens)}catch(e){pendencias.push({item:i.item,motivo:e.message})}}
  return {itens:calculados,pendencias,st:calculados.reduce((a,i)=>a+i.st,0),fem:calculados.reduce((a,i)=>a+i.fem,0),completo:pendencias.length===0,estimativa:true,habilitada:false};
 }
 // Simulação local, nunca valor de emissão. Entradas fiscais explícitas por item.
 function simularMg(n,rows,confirmado){
  const itens=perfilMg(n);
  if(!confirmado||!itens?.length||!Array.isArray(rows)||rows.length!==itens.length||new Set(itens.map(i=>i.item)).size!==itens.length)throw Error('Confirme o enquadramento, responsável, regime, PMPF/preço sugerido e todos os itens.');
  const pct=v=>typeof v==='string'&&/^\d{1,3}(?:\.\d{1,4})?$/.test(v)?Number(v):null;
  const out=[];
  for(let j=0;j<itens.length;j++){
   const i=itens[j],r=rows[j];if(String(r.item)!==String(i.item))throw Error('Item divergente do XML.');
   if(r.modo==='excluido'){out.push({item:i.item,base:0,st:0,fem:0,modo:r.modo,mvaAjustada:null});continue}
   if(!['mva','pmpf','sugerido'].includes(r.modo))throw Error('Item '+i.item+': confirme a modalidade da base.');
   if(i.divergencia)throw Error('Item '+i.item+': NCM incompatível com a referência solar. Revise o XML antes de calcular este item.');
   const base=money(r.base),icms=money(r.icms),interna=pct(r.interna),fem=pct(r.fem);
   if(base===null||base<=0||icms===null||interna===null||interna<=0||interna>=100||![0,2].includes(fem))throw Error('Item '+i.item+': base, crédito, alíquota interna e FEM precisam ser confirmados.');
   let bc=base,ma=null;
   if(r.modo==='mva'){
    const m=pct(r.mva),inter=pct(r.inter),carga=pct(r.carga);
    if(r.semPmpf!==true||m===null||m>999||inter===null||![4,7,12].includes(inter)||carga===null||carga<=0||carga>=100)throw Error('Item '+i.item+': confirme ausência de PMPF/preço sugerido, MVA e carga interna para o ajuste.');
    ma=r.ajuste===true&&carga>inter?Math.round(((1+m/100)*(1-inter/100)/(1-carga/100)-1)*10000)/100:m;
    bc=Math.round(base*(1+ma/100));
   }
   const st=Math.max(0,Math.round(bc*interna/100)-icms),f=Math.round(bc*fem/100);
   out.push({item:i.item,base:bc,st,fem:f,modo:r.modo,mvaAjustada:ma});
  }
  return {itens:out,st:out.reduce((a,i)=>a+i.st,0),fem:out.reduce((a,i)=>a+i.fem,0),estimativa:true,habilitada:false};
 }
 function lerItens(inf){
  const tag=(el,k)=>el?.getElementsByTagName(k)?.[0]?.textContent?.trim()||'';
  return Array.from(inf?.getElementsByTagName('det')||[]).map(det=>{const p=det.getElementsByTagName('prod')[0],ic=det.getElementsByTagName('ICMS')[0];return {item:det.getAttribute('nItem')||'',codigo:tag(p,'cProd'),gtin:tag(p,'cEAN'),unidade:tag(p,'uCom'),origem:tag(ic,'orig'),ncm:tag(p,'NCM'),cest:tag(p,'CEST'),descricao:tag(p,'xProd'),cfop:tag(p,'CFOP'),valor:tag(p,'vProd'),cst:tag(ic,'CST')||tag(ic,'CSOSN'),icmsProprio:tag(ic,'vICMS'),aliquotaInter:tag(ic,'pICMS'),quantidade:tag(p,'qCom'),frete:tag(p,'vFrete'),seguro:tag(p,'vSeg'),outros:tag(p,'vOutro'),desconto:tag(p,'vDesc'),ipi:tag(det.getElementsByTagName('IPI')[0],'vIPI')}});
 }
 function analisarMg(n){
  if(n.ufOrigem!=='GO'||n.ufDestino!=='MG'||n.consumidorFinal!=='0'||n.indIeDest!=='1')return [];
  const itens=Array.isArray(n.itens)?n.itens:[],data=String(n.dataEmissao||'').slice(0,10);
  const candidatos=itens.filter(i=>!!referenciaMg(i));
  const avisos=[];
  if(candidatos.length){
   avisos.push('MG: '+candidatos.length+' de '+itens.length+' itens têm NCM candidato à ST (Anexo VII, capítulo 20.1); confirmar descrição e CEST, inclusive divergências de classificação.');
   for(const i of candidatos){const nome=String(i.descricao||'').slice(0,120),solar=/FILTRO SOLAR|PROTETOR SOLAR|ANTISSOLAR/i.test(nome);avisos.push('Item '+i.item+' • '+nome+' • NCM '+i.ncm+' • '+(i.cest?'CEST informado '+i.cest:'CEST ausente')+' • referência '+referenciaMg(i)+' (candidata)'+(solar?' • conferir NCM 33049990 / CEST 20.016.00 para preparação solar':'')+'.')}
   if(data>='2026-08-11'&&data<='2026-12-31')avisos.push('GO não consta no âmbito interestadual 20.1 do Decreto MG 49.273/2026; em regra o destinatário mineiro responde pela ST se não atribuída ao remetente (Anexo VII, art. 15). Verificar regime especial, exceções, base e forma de recolhimento.');
   else avisos.push('Conferir vigência e acordo interestadual na data da NF-e.');
   avisos.push('Base ST: observar PMPF (Portaria SAIF 91/2026 e alterações), preço sugerido e somente depois MVA (art. 159-A). Verificar alíquota interna (Anexo I) e exceções FEM (Decreto 48.736/2023).');
   avisos.push('Receitas 100099 (ST) e 100129 (FEM): somente análise; sem valor confirmado nem emissão automática. Não aplicar 2% sobre a nota inteira.');
  }else if(itens.length)avisos.push('MG: nenhum NCM da triagem parcial foi encontrado. Isso não exclui ST ou FEM.');
  return avisos;
 }
 // V612: orientação contábil documentada e limitada à chave exata da NF-e.
 const orientacoesContabeis=Object.freeze({
 '52261205451985000195550010000513851000170445':Object.freeze({numero:'51385',uf:'MG',data:'2026-12-23',hora:'12:36',fonte:'Prestacon • WhatsApp',motivo:'Sem GNRE pela Sofisticatto nesta venda. O destinatário deve verificar a ST por produto em MG.',destinatario:true}),
 '52261205451985000195550010000513531000385286':Object.freeze({numero:'51353',uf:'MG',data:'2026-12-15',hora:'15:09',fonte:'Prestacon — confirmação via WhatsApp apresentada pelo usuário',motivo:'Venda a contribuinte do ICMS, não consumidor final: sem recolhimento adicional pela Sofisticatto nesta operação.'})});
 function dispensaContabil(n){
  const r=orientacoesContabeis[n.chave];
  if(!r||n.statusAutorizacao!=='100'||n.chave!==n.chaveProtocolo||n.ambienteNfe!=='1'||n.ambienteProtocolo!=='1'||n.tipoOperacao!=='1'||n.destinoOperacao!=='2'||n.finalidade!=='1'||n.ufOrigem!=='GO'||n.ufDestino!==r.uf||n.consumidorFinal!=='0'||n.indIeDest!=='1'||String(n.dataEmissao||'').slice(0,10)!==r.data)return null;
  if(money(n.valorSt)!==0||[n.valorDifal,n.valorFcp,n.valorFcpSt].some(v=>v!==''&&v!==null&&v!==undefined&&money(v)!==0))return null;
  if(r.destinatario&&(n.numero!==r.numero||n.cnpjEmitente!==n.chave.slice(6,20)||n.protocolo!=='152261338017378'||n.valorNota!=='1094.48'||n.itens?.length!==30))return null;
  return r;
 }
 function difalRJ(n){
  if(n.ufDestino!=='RJ'||n.consumidorFinal!=='1'||n.indIeDest!=='9'||n.difalAusente||
     !(money(n.valorDifal)>0)||money(n.valorFcp)!==0||money(n.valorSt)!==0||money(n.valorFcpSt)!==0||
     !Array.isArray(n.itensRJ)||!n.itensRJ.length||n.itensRJ.length!==n.itens?.length)return false;
  let soma=0;
  for(const i of n.itensRJ){
   const d=money(i?.difal);
   if(d===null||money(i?.fcp)!==0||!/^0(?:\.0{1,4})?$/.test(i?.aliqFcp||''))return false;
   soma+=d;
  }
  return soma===money(n.valorDifal);
 }
 // Estimativa separada dos campos originais. Exige confirmação expressa antes de transmitir.
 function propostaRJ(n){
  if(!difalRJ(n))return null;
  let base=0;
  for(const i of n.itensRJ){
   const v=money(i.baseFecp);
   if(!(v>0))return null;
   base+=v;
  }
  const fecp=Math.round(base/50),difal=money(n.valorDifal);
  if(!Number.isSafeInteger(base)||!fecp)return null;
  const reais=v=>(v/100).toFixed(2);
  return {base:reais(base),fecp:reais(fecp),difal:reais(difal),total:reais(difal+fecp)};
 }
 function classificar(n){
  const o={receitas:[],avisos:[],total:null,pendente:true};
  if(n.statusAutorizacao!=='100'||n.chave!==n.chaveProtocolo||!/^\d{44}$/.test(n.chave||'')||n.ambienteNfe!=='1'||n.ambienteProtocolo!=='1'||n.tipoOperacao!=='1'||n.destinoOperacao!=='2'||n.finalidade!=='1'||n.ufOrigem!=='GO'||!/^[A-Z]{2}$/.test(n.ufDestino||'')||n.ufDestino==='GO'){o.avisos.push('NF-e interestadual normal de saída e autorização não confirmadas.');return o}
  const d=n.difalAusente?null:money(n.valorDifal),f=n.fcpAusente?null:money(n.valorFcp),st=money(n.valorSt),fs=money(n.valorFcpSt);
  const dispensa=dispensaContabil(n);if(dispensa)return {...o,total:0,pendente:false,dispensa,avisos:['Não necessita de GNRE pela Sofisticatto — orientação Prestacon de '+dispensa.data.split('-').reverse().join('/')+' às '+dispensa.hora+', específica para esta NF-e. ICMS próprio não é alterado.']};
  const add=(receita,centavos,habilitada)=>o.receitas.push({receita,centavos,habilitada});
  if(n.consumidorFinal==='1'&&n.indIeDest==='9'){
   if(d>0)add('100102',d,n.ufDestino==='RJ'?!!propostaRJ(n):supported(n.ufDestino,'100102'));
   if(n.ufDestino==='RJ')o.avisos.push(propostaRJ(n)?'RJ • FECP zerado nos itens do XML. Confira o cálculo proposto para a guia única.':'RJ • Confira DIFAL e FECP por item. Se houver FECP devido, não emita somente o DIFAL.');
   if(f>0)add('100129',f,supported(n.ufDestino,'100129'));
   if((d===null||f===null)&&!(n.ufDestino==='RJ'&&difalRJ(n)))o.avisos.push('DIFAL/FCP ausente ou inválido no XML; ausência não confirma valor zero.');
   if(!(d>0||f>0))o.avisos.push('Nenhum DIFAL/FCP positivo informado; verificar obrigação.');
   if(st>0||fs>0){o.avisos.push('ICMS-ST/FCP-ST exige conferência separada.');for(const r of o.receitas)r.habilitada=false}
   if(n.ufDestino==='PA'&&f>0){for(const r of o.receitas)r.habilitada=false;o.avisos.push('PA com FCP positivo: emissão não liberada.')}
   if(d!==null&&f!==null&&!(st>0||fs>0)&&(d>0||f>0)){o.total=d+f;o.pendente=false}
  }else{
   if(st>0)add('100099',st,false);if(fs>0)add('100129',fs,false);
   o.avisos.push(n.consumidorFinal==='0'?'Operação não destinada a consumidor final. Não aplicar DIFAL 100102.':'Tipo de destinatário não enquadrado no emissor de DIFAL.');
   o.avisos.push('Conferir ICMS-ST/antecipação, NCM/CEST, base, responsabilidade e receita. Ausência de valor não prova inexistência de obrigação.');
   o.avisos.push(...analisarMg(n));
  }
  if(o.receitas.some(x=>!x.habilitada))o.avisos.push('Receita não habilitada para emissão real neste fluxo.');
  return o;
 }
 // V608: reprodução das células C9, C10, C15, C19 e C21 da planilha do contador.
 // Não são alíquotas legais verificadas, nem confirmação de obrigação.
 const planilhaNacional={AC:19,AL:19,AM:20,AP:18,BA:19,CE:20,DF:20,ES:17,GO:17,MA:20,MT:17,MS:17,MG:18,PA:19,PB:20,PR:19,PE:20.5,PI:21,RN:18,RS:17,RJ:18,RO:19.5,RR:20,SC:17,SP:18,SE:19,TO:20};
 const planilhaNacionalizado={...planilhaNacional,BA:20.5,GO:19,MA:23,PR:19.5,RJ:20};
 function calcularPlanilhaContador(valor,uf,origem){
  const tab=origem==='nacional'?planilhaNacional:origem==='nacionalizado'?planilhaNacionalizado:null;
  if(!tab||!Object.prototype.hasOwnProperty.call(tab,uf)||!Number.isFinite(valor)||valor<=0)return null;
  const centavos=Math.round(valor*100);if(!Number.isSafeInteger(centavos)||centavos<=0)return null;
  const interna=tab[uf],inter=12,fcpPct=2;
  const difal=Math.round(centavos*(interna-inter)/100),fcp=Math.round(centavos*fcpPct/100);
  return {base:centavos,interna,inter,fcpPct,difal,fcp,total:difal+fcp,estimativa:true,habilitada:false};
 }
 function estimar(base,a,rs){
  if(!Number.isFinite(base)||base<=0||!a||!Array.isArray(rs)||!rs.includes('100102')||rs.some(r=>!['100102','100129'].includes(r)))return null;
  const v=[a.aliquota_interna,a.aliquota_interestadual,a.fcp];if(v.some(x=>x===null||x===''||x===undefined||!Number.isFinite(Number(x))||Number(x)<0||Number(x)>1))return null;
  return Math.round(base*Math.max(0,Number(v[0])-Number(v[1]))*100)+(rs.includes('100129')?Math.round(base*Number(v[2])*100):0);
 }
 function agruparHistorico(rows){const a=(rows||[]).filter(r=>r.ambiente==='producao'&&r.situacao==='emitida'&&r.numero_guia&&/^\d{44}$/.test(r.chave_nfe||'')&&['100099','100102','100129'].includes(r.receita));if(!a.length)return null;const x=a.slice().sort((a,b)=>Date.parse(b.criado_em)-Date.parse(a.criado_em))[0];return {nf:x.numero_nfe,data:x.criado_em,receitas:[...new Set(a.filter(r=>r.chave_nfe===x.chave_nfe).map(r=>r.receita))].sort()}}
 async function transmitirDuas(pre,send){if(!Array.isArray(pre)||pre.length!==2||pre.some(x=>x.nfe.ufDestino!=='SE'||x.retomadaUnica||!x.hash)||new Set(pre.map(x=>x.receita)).size!==2||!pre.every(x=>['100102','100129'].includes(x.receita)&&x.nfe.chave===pre[0].nfe.chave))throw Error('Conferência dupla inválida.');const results=[];for(const b of pre){let d;try{d=await send(b)}catch(e){results.push({receita:b.receita,estado:'resultado_incerto',ok:false});break}results.push({receita:b.receita,estado:d.estado||'não confirmado',ok:d.ok===true&&d.estado==='lote_recebido'});if(!results[results.length-1].ok)break}return results}
 return {previaDestinatarioMg,propostaRJ,difalRJ,classificar,estimar,agruparHistorico,transmitirDuas,lerItens,perfilMg,simularMg,sugerirMg,simularParcialMg,validarCatalogoMg,aplicarCatalogoMg,calcularPlanilhaContador,dispensaContabil};
});
