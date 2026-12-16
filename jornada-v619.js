// Jornada Sofisticatto. Cálculos em minutos inteiros, datas civis sem conversão de fuso.
const pad=n=>String(n).padStart(2,'0'), nomes=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const iso=d=>d.toISOString().slice(0,10), data=s=>new Date(s+'T12:00:00Z');
const mover=(s,n)=>iso(new Date(+data(s)+n*86400000));
const validarDia=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(+data(s))&&iso(data(s))===s;
const diaBR=s=>s.split('-').reverse().join('/');
const esc=x=>String(x??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
const texto=x=>String(x??'').trim(), norm=x=>texto(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const erro=m=>{throw Error(m)};
export function horas(n,sinal=false){
 if(!Number.isFinite(n))return '—';
 const a=Math.abs(n);return (n<0?'-':sinal&&n>0?'+':'')+pad(Math.floor(a/60))+':'+pad(a%60);
}
export function minutos(t,meta=false){
 if(!/^\d{1,3}:[0-5]\d$/.test(t))return null;
 const [h,m]=t.split(':').map(Number);
 return h*60+m<(meta?10081:1440)?h*60+m:null;
}
export function soma(times){
 if(!times?.some(Boolean))return null;
 const a=times.map(x=>minutos(x));
 if(a.length<2||a.length%2||a.some((x,i)=>x===null||(i&&x<=a[i-1])))return null;
 return a.reduce((s,n,i)=>s+(i%2?n:-n),0);
}
export function modelos(){
 return ['Produção','Comercial'].map((nome,i)=>({nome,inicio:'2000-01-01',dias:[1,2,3,4,5],meta:'42:00',t:i?['08:00','13:00','14:06','17:30']:['07:30','12:00','13:06','17:00']}));
}
export function vigente(lista,nome,dia){
 return lista.filter(m=>m.nome===nome&&m.inicio<=dia).sort((a,b)=>b.inicio.localeCompare(a.inicio))[0];
}
function mesDias(m){
 const d=m+'-01';if(!validarDia(d))erro('Selecione um mês válido.');
 return Array.from({length:31},(_,i)=>mover(d,i)).filter(x=>x.startsWith(m+'-'));
}
export function calcular(m){
 const total=soma(m.t),meta=minutos(m.meta,true),n=m.dias.length;
 if(!total||!n||!meta)erro('Confira a sequência dos horários, os dias e a meta.');
 const alvo=Math.floor(meta/n),a=m.t.map(t=>minutos(t)),pausa=a[2]-a[1];
 const relogio=v=>v>=0&&v<1440?horas(v):'Inviável';
 return {total,meta,semanal:total*n,saldo:total*n-meta,resto:meta%n,
  saida:a[0]+pausa+alvo>a[2]?relogio(a[0]+pausa+alvo):'Inviável',
  entrada:a[3]-pausa-alvo<a[1]?relogio(a[3]-pausa-alvo):'Inviável',
  pausa:a[3]-a[0]>alvo&&a[1]<a[0]+alvo?horas(a[3]-a[0]-alvo):'Inviável'};
}
export function apurar(lista,p,dia){
 const m=vigente(lista,p.setor,dia),r=p.ponto[dia]||{},tipo=r.tipo||'',t=r.t||['','','',''];
 const previsto=m&&m.dias.includes(data(dia).getUTCDay())&&!['Feriado','Folga'].includes(tipo)?soma(m.t):0;
 const real=soma(t),tem=t.some(Boolean);
 let status=!m?'Sem escala':tem&&real===null?'Conferir marcações':!tem?(tipo||(previsto?'Sem registro':'Folga')):
   !previsto?'Fora da escala':t.join()===m.t.join()?'Regular':'Horário diferente';
 if(tipo&&tem)status='Revisar ocorrência';
 const feito=real??(!tem&&(tipo==='Falta'||!previsto)?0:null);
 const saldo=feito===null||!m||tipo==='Atestado'||(tipo&&tem)?null:feito-previsto;
 return {dia,t,tipo,obs:r.obs||'',previsto,feito,saldo,status,m};
}
export function resumir(linhas){
 return linhas.reduce((a,x)=>{a.previsto+=x.previsto;a.feito+=x.feito||0;
 if(x.saldo===null)a.pendentes++;else a.saldo+=x.saldo;return a},{previsto:0,feito:0,saldo:0,pendentes:0});
}
const cols=['Matrícula','Nome','Setor','Data','Entrada','Saída intervalo','Retorno','Saída'];
const aliases=[['matricula','codigo','registro','id'],['nome','funcionario','colaborador','nome do funcionario'],['setor','departamento','escala'],['data','dia'],['entrada','entrada 1','1 entrada','entrada1'],['saida intervalo','almoco','saida 1','saida1','inicio intervalo'],['retorno','entrada 2','entrada2','fim intervalo','volta'],['saida','saida 2','saida2','saida final']];
function dataArquivo(v){
 const s=texto(v),m=s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
 return m?m[3]+'-'+pad(m[2])+'-'+pad(m[1]):s;
}
export function importar(rows,pessoas,lista,def){
 const h=rows.findIndex(r=>aliases.slice(0,2).every(a=>r.some(x=>a.includes(norm(x)))));
 if(h<0)erro('Cabeçalho incompatível. Use o modelo da planilha ou cole os registros.');
 const header=rows[h].map(norm),idx=aliases.map(a=>a.map(k=>header.indexOf(k)).find(i=>i>=0));
 if(idx.some((i,n)=>n!==2&&i==null))erro('Faltam colunas. Confira os títulos do modelo.');
 const vistos=new Map(),cad=new Map(pessoas.map(p=>[p.id,p])),novos=new Map();
 return rows.slice(h+1).filter(r=>r.some(v=>texto(v))).map((row,i)=>{
  const [id,nome,setor,d,...batidas]=idx.map(k=>texto(row[k]));
  const dia=dataArquivo(d),t=batidas.map(x=>x.replace(/^(\d):/,'0$1:').replace(/:00:00$/,':00').replace(/^(\d\d:\d\d):00$/,'$1'));
  const pessoa=cad.get(id)||novos.get(id),grupo=lista.find(m=>norm(m.nome)===norm(setor))?.nome||(!setor?(pessoa?.setor||def):'');
  let motivo='';
  if(!id||!nome||id.length>50||nome.length>120)motivo='Identificação inválida';
  else if(!validarDia(dia))motivo='Data inválida';
  else if(!grupo||!vigente(lista,grupo,dia))motivo='Confira setor ou vigência';
  else if(pessoa&&(norm(pessoa.nome)!==norm(nome)||pessoa.setor!==grupo))motivo='Cadastro divergente';
  else if(pessoa?.ponto[dia])motivo='Dia já cadastrado';
  else if(t.some(x=>x&&minutos(x)===null))motivo='Hora inválida';
  const reg={id,nome,setor:grupo,dia,t,motivo,novo:!cad.has(id),linha:i+h+2};
  const key=JSON.stringify([id,dia]);
  if(vistos.has(key)){vistos.get(key).motivo=reg.motivo='Dia duplicado no arquivo';}
  vistos.set(key,reg);
  if(!reg.motivo){
   if(!pessoa)novos.set(id,{id,nome,setor:grupo,ponto:{}});
   reg.status=apurar(lista,{setor:grupo,ponto:{[dia]:{t}}},dia).status;
  }
  return reg;
 });
}
export function aplicar(linhas,pessoas){
 const copia=structuredClone(pessoas);
 for(const r of linhas){
  if(r.motivo)continue;
  let p=copia.find(x=>x.id===r.id);
  if(!p){p={id:r.id,nome:r.nome,setor:r.setor,ponto:{}};copia.push(p);}
  if(p.ponto[r.dia]||norm(p.nome)!==norm(r.nome)||p.setor!==r.setor)erro('Dados alterados. Revise o arquivo novamente.');
  p.ponto[r.dia]={t:[...r.t],original:[...r.t]};
 }
 return copia;
}
const css=`
:host{display:block;color:#292643;font:14px/1.45 system-ui,sans-serif;--roxo:#554798;--linha:#e4e1ef;--verde:#13755c;--fundo:#f6f5fc}
*{box-sizing:border-box}h1,h2,h3,p{margin:0}h1{font-size:clamp(23px,3vw,30px);letter-spacing:-.9px}h2{font-size:18px;letter-spacing:-.4px}h3{font-size:15px}small,.sub{color:#64627b;font-size:13px}header,.row,nav,.days{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header,.between{justify-content:space-between}header{margin:4px 0 20px}.eyebrow{color:var(--roxo);font-size:11px;font-weight:800;letter-spacing:1.3px}
button,input,select,textarea{font:inherit;color:inherit;border:1px solid #d8d4e8;background:white;border-radius:9px;padding:9px 11px;max-width:100%;min-width:0}
button{cursor:pointer;font-weight:650;font-size:13px;color:var(--roxo);transition:background .15s}button:hover{background:#eeebff}button.primary,nav .on{background:var(--roxo);color:white;border-color:var(--roxo)}button.primary:hover{background:#42357f}button:disabled{opacity:.45;cursor:default}
button:focus-visible,input:focus,select:focus,textarea:focus{outline:2px solid #8a78dc;outline-offset:2px}nav{gap:5px;margin-bottom:17px;padding:5px;background:#eeecf6;border-radius:12px;width:fit-content}nav button{background:none;border:none}
section,.card,aside{background:#fff;border:1px solid var(--linha);border-radius:15px;padding:19px;margin:0 0 15px;box-shadow:0 3px 12px #29224c05}
.grid,.stats{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));margin:14px 0}.stats{grid-template-columns:repeat(4,1fr)}.stats .card{margin:0;padding:15px 17px}.card strong{display:block;font-size:25px;font-variant-numeric:tabular-nums;letter-spacing:-.65px}.card:first-child{background:var(--roxo);color:white}.card:first-child small{color:#f0edff}
label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:650}input,select,textarea{font-size:14px;font-weight:500}input[type=time]{font-variant-numeric:tabular-nums}.days{margin:10px 0 18px;gap:6px}.days label{display:block;cursor:pointer}.days input{position:absolute;opacity:0}.days span{display:block;text-align:center;min-width:45px;border-radius:9px;padding:9px;background:var(--fundo)}.days input:checked+span{background:#e6e1ff;color:#493791;box-shadow:inset 0 0 0 1px #ab9de9}.days input:focus-visible+span{outline:2px solid var(--roxo)}
.bom,.tag{color:var(--verde);background:#e5f6ed}.warn{color:#8b4b05;background:#fff3dc}.bad{color:#af343c;background:#ffeded}.note,.tag,.warn,.bad,.bom{border-radius:9px;padding:10px 12px}.note{color:#4d4385;background:var(--fundo)}.tag{padding:4px 9px;font-size:12px;font-weight:650;display:inline-block}.sub{margin:5px 0 12px}.scroll{overflow:auto;max-height:60vh;margin:12px 0}table{width:100%;border-collapse:collapse;font-size:13px;text-align:left;font-variant-numeric:tabular-nums}th,td{white-space:nowrap;border-bottom:1px solid var(--linha);padding:10px 9px}th{color:#585174;background:var(--fundo);position:sticky;top:0;z-index:1}td input,td select{font-size:13px;padding:6px;width:100px}td select{width:118px}td input[type=text]{width:130px}tr:hover{background:#faf9ff}.num{font-weight:700}.negative{color:#af343c}.positive{color:#14735c}aside{background:var(--fundo);box-shadow:none;margin-top:15px}footer{color:#716b87;font-size:12px;margin:20px 0}textarea{width:100%;min-height:110px}.track{height:6px;background:#e7e4f4;border-radius:5px;margin:12px 0}.track div{height:6px;background:#24856a;border-radius:5px}dialog{border:0;border-radius:18px;width:min(540px,95vw);color:inherit;box-shadow:0 10px 55px #120e3126}dialog::backdrop{background:#20183c66}dialog label{margin:12px 0}#msg:empty{display:none}#msg{margin-bottom:10px}.split{display:grid;grid-template-columns:1.45fr 1fr;gap:15px}#aviso{margin:8px 0} @media(max-width:880px){.split{display:block}.stats{grid-template-columns:1fr 1fr}.grid{grid-template-columns:1fr 1fr}.card strong{font-size:21px}section{padding:13px}nav{width:100%}nav button{flex:1}header{margin-top:10px}}
`;

const op=(v,l,u)=>'<option value="'+esc(v)+'" '+(v===u?'selected':'')+'>'+esc(l)+'</option>';
const btn=(a,l,p='')=>'<button type="button" class="'+p+'" data-a="'+a+'">'+l+'</button>';
const campo=(label,id,v,t='text',attr='')=>'<label>'+label+'<input id="'+id+'" type="'+t+'" value="'+esc(v)+'" '+attr+'></label>';
const tabela=(hs,rows)=>'<div class="scroll"><table><thead><tr>'+hs.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const cards=pares=>'<div class="stats">'+pares.map(([a,b])=>'<div class="card"><small>'+a+'</small><strong>'+b+'</strong></div>').join('')+'</div>';
const tag=(s,cl='')=>'<span class="tag '+cl+'">'+esc(s)+'</span>';
const diff=n=>'<span class="num '+(n<0?'negative':'positive')+'">'+horas(n,true)+'</span>';
const diasTexto=m=>m.dias.join()==='1,2,3,4,5'?'De segunda a sexta-feira':m.dias.map(i=>nomes[i]).join(' · ');
const hoje=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
const ordemSim=[1,2,3,4,5,6,0];
export function novaSimulacao(m,referencia){
 return {nome:m.nome,referencia,meta:m.meta,dias:ordemSim.map(d=>({d,ativo:m.dias.includes(d),t:[...m.t]}))};
}
export function projetarJornada(m,sim){
 if(!validarDia(sim.referencia))erro('Escolha a data de referência.');
 const meta=minutos(sim.meta,true);
 if(!meta)erro('Preencha a meta semanal em horas e minutos, por exemplo 42:00.');
 const mes=mesDias(sim.referencia.slice(0,7)),padrao=calcular(m);
 const linhas=sim.dias.map(({d,t,ativo})=>{
  const qtd=mes.filter(x=>data(x).getUTCDay()===d).length;
  const atual=m.dias.includes(d)?padrao.total:0;
  const semPausa=!t[1]&&!t[2];
  const total=ativo?soma(semPausa?[t[0],t[3]]:t):0;
  if(total===null)erro(nomes[d]+' • confira a ordem das batidas e preencha os dois horários do intervalo ou deixe ambos vazios.');
  const pausa=ativo&&!semPausa?minutos(t[2])-minutos(t[1]):0;
  return {d,ativo,atual,total,qtd,pausa,periodo:total+pausa};
 });
 const dias=linhas.filter(l=>l.ativo).length;
 if(!dias)erro('Selecione pelo menos um dia para simular.');
 const somar=f=>linhas.reduce((s,l)=>s+f(l),0);
 const semana=somar(l=>l.total);
 return {linhas,dias,semana,meta,saldo:semana-meta,atual:padrao.semanal,
  diasMes:somar(l=>l.ativo?l.qtd:0),mes:somar(l=>l.total*l.qtd),mesAtual:somar(l=>l.atual*l.qtd)};
}
const abas=['Calculadora','Conferência','Importar ponto','Funcionários','Horários e PDF','Histórico','Simulador de Jornada'];
const rotulos=['Entrada','Início do intervalo','Retorno','Saída'];
function download(nome,b){
 const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),45000);
}
const enc=new TextEncoder(),b64=a=>Array.from(a),rand=n=>crypto.getRandomValues(new Uint8Array(n));
async function chave(senha,salt){
 const k=await crypto.subtle.importKey('raw',enc.encode(senha),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function selar(info,k,salt){
 const iv=rand(12),buf=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(info)));
 return JSON.stringify({versao:1,salt:b64(salt),iv:b64(iv),dados:b64(new Uint8Array(buf))});
}
async function lerPacote(txt,senha){
 const x=JSON.parse(txt),salt=new Uint8Array(x.salt),k=await chave(senha,salt);
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(x.iv)},k,new Uint8Array(x.dados));
 const info=JSON.parse(new TextDecoder().decode(raw));
 if(x.versao!==1||!Array.isArray(info.pessoas)||!info.lista?.length||!Array.isArray(info.hist))erro('Formato inválido.');
 for(const m of info.lista){
  if(typeof m.nome!=='string'||!validarDia(m.inicio)||!Array.isArray(m.t)||m.t.length!==4||!m.t.every(h=>typeof h==='string'&&minutos(h)!==null)||!Array.isArray(m.dias)||!m.dias.every(d=>Number.isInteger(d)&&d>=0&&d<7)||typeof m.meta!=='string')erro('Modelo inválido.');
  calcular(m);
 }
 for(const p of info.pessoas){
  if(typeof p.id!=='string'||typeof p.nome!=='string'||!info.lista.some(m=>m.nome===p.setor)||!p.ponto)erro('Cadastro inválido.');
  for(const [d,r] of Object.entries(p.ponto)){
   if(!validarDia(d)||!Array.isArray(r.t)||r.t.length!==4||!r.t.every(v=>typeof v==='string'&&(!v||minutos(v)!==null)))erro('Registro inválido.');
  }
 }
 return {info,k,salt};
}
function nova(){return {pessoas:[],lista:modelos(),hist:[]};}
export function abrir(host,login,carregarPDF){
 if(host.dataset.dono===login&&host.shadowRoot?.querySelector('nav'))return;
 host.dataset.dono=login;
 const root=host.shadowRoot||host.attachShadow({mode:'open'}),q=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)],val=id=>q('#'+id)?.value||'';
 const storage='sof.jornada.619.'+login;
 let base=nova(),ch=null,salt=null,original=localStorage.getItem(storage),bloq=!!original,sujo=false;
 let tab=0,ref=hoje(),setor='Produção',id='',semana=false,pend=false,previa=[],rasc=null;
 const setores=()=>[...new Set(base.lista.map(x=>x.nome))],pessoa=()=>base.pessoas.find(p=>p.id===id);
 const escala=()=>vigente(base.lista,setor,ref)||base.lista.find(m=>m.nome===setor);
 const sel=(key,label,s=setor)=>'<label>'+label+'<select id="'+key+'">'+setores().map(n=>op(n,n,s)).join('')+'</select></label>';
 const avisar=(t,c='note')=>{const e=q('#msg');e.className=c;e.textContent=t;};
 function alterou(m){sujo=true;if(m)base.hist.unshift({quando:new Date().toLocaleString('pt-BR'),acao:m});const el=q('#estado');if(el)el.textContent='Alterações por salvar';}
 const before=e=>{if(sujo){e.preventDefault();e.returnValue='';}};
 window.addEventListener('beforeunload',before);
 function pintar(msg=''){
  root.innerHTML='<style>'+css+'</style><header><div><div class="eyebrow">SOFISTICATTO &nbsp; / &nbsp; PESSOAS</div><h1>Controle de Jornada</h1><small id="estado">'+(bloq?'Arquivo local protegido':sujo?'Alterações por salvar':original?'Salvo neste navegador':'Sessão local • salve antes de sair')+'</small></div><div class="row">'+(bloq?btn('abrir','Desbloquear','primary'):btn('salvar','Salvar no navegador','primary')+(ch?btn('travar','Bloquear'):''))+btn('backup','Baixar cópia')+btn('restaurar','Restaurar')+'<input type="file" accept=".json" id="rest" hidden></div></header><nav>'+[0,6,1,2,3,4,5].map(i=>btn('tab'+i,abas[i],i===tab?'on':'')).join('')+'</nav><div id="msg" role="status"></div><main></main><footer>Uso interno • Os cálculos são feitos neste dispositivo. Salve e baixe uma cópia protegida antes de trocar de navegador. Os saldos são para conferência.</footer><dialog></dialog>';
  if(tab===6){
   q('header .row').innerHTML=bloq?btn('abrir','Desbloquear modelos'):ch?btn('travar','Bloquear'):'';
   const estado=q('#estado');if(estado)estado.textContent=bloq?'Modelos padrão • desbloqueie para comparar seus horários salvos':'Simulação independente • sem gravação';
  }
  if(bloq&&tab!==0&&tab!==6){q('main').innerHTML='<section><h2>Jornada protegida</h2><p class="sub">Desbloqueie os registros locais para continuar.</p>'+btn('abrir','Desbloquear','primary')+'</section>';}
  else [calc,conferencia,importacao,equipe,horarios,historico,simulador][tab]();
  if(msg)avisar(msg,'bom');
 }
 function dialog(t,body,label,acao){
  const el=q('dialog');el.onclose=()=>el.replaceChildren();el.innerHTML='<form><h2>'+esc(t)+'</h2>'+body+'<p role="alert" class="negative"></p><div class="row">'+btn('fechar','Cancelar')+'<button class="primary">'+label+'</button></div></form>';
  el.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;
   try{await acao();if(el.open)el.close();}catch(err){el.querySelector('[role=alert]').textContent=err.message;}finally{if(b)b.disabled=false;}};
  el.showModal();
 }
 async function gravar(){
  const atual=original;
  const dados=await selar(base,ch,salt);
  if(localStorage.getItem(storage)!==atual)erro('Outra aba alterou os dados. Reabra o módulo antes de salvar.');
  localStorage.setItem(storage,dados);original=dados;sujo=false;
  pintar('Dados salvos e criptografados neste navegador.');
 }
 function senha(restauro){
  const criar=!original&&!restauro;
  dialog(criar?'Proteger dados locais':restauro?'Restaurar cópia':'Desbloquear jornada','<p class="sub">'+(criar?'Crie uma senha exclusiva de pelo menos 10 caracteres. Guarde-a para abrir os dados e as cópias. Não há recuperação automática.':restauro?'A cópia substituirá os dados locais deste login.':'Digite a senha local da jornada.')+'</p>'+campo('Senha da jornada','pass','','password','required minlength="10" autocomplete="off"')+(criar?campo('Confirme a senha','conf','','password','required autocomplete="off"'):''),criar?'Salvar':restauro?'Restaurar':'Abrir',async()=>{
   if(criar){if(val('conf')!==val('pass'))erro('As senhas não coincidem.');salt=rand(16);ch=await chave(val('pass'),salt);try{await gravar();}catch(e){ch=null;throw e;}}
   else{
    let pack;try{pack=await lerPacote(restauro||original,val('pass'));}catch{erro('Senha incorreta ou arquivo inválido.');}
    if(restauro){localStorage.setItem(storage,restauro);original=restauro;}
    base=pack.info;ch=pack.k;salt=pack.salt;bloq=sujo=false;id=base.pessoas[0]?.id||'';setor=setores()[0];sim=rasc=null;previa=[];pintar('Registros disponíveis.');
   }
  });
 }
 let sim=null;
 function simulador(){
  if(!sim){
   const m=vigente(base.lista,setor,hoje())||escala();
   sim=novaSimulacao(m,m.inicio>hoje()?m.inicio:hoje());
  }
  const linha=(x,i)=>{
   const attrs=' data-linha="'+i+'" ';
   return '<tr><td><label class="row"><input type="checkbox" style="width:17px;height:17px;accent-color:var(--roxo)" '+attrs+(x.ativo?'checked':'')+'>'+nomes[x.d]+'</label></td>'+
    x.t.map((v,j)=>'<td><input type="time" aria-label="'+nomes[x.d]+' '+rotulos[j]+'" '+attrs+'data-hora="'+j+'" value="'+esc(v)+'" '+(x.ativo?'':'disabled')+'></td>').join('')+
    '<td id="diaSim'+i+'" class="num"></td><td id="difSim'+i+'"></td></tr>';
  };
  q('main').innerHTML='<section><div class="row between"><h2>Simulador de Jornada</h2>'+tag('Simulação temporária')+'</div>'+
   '<p class="sub">Teste horários sem alterar a escala, o ponto ou o histórico. O cenário fica disponível até recarregar a página ou bloquear a jornada.</p>'+
   '<div class="grid">'+sel('simModelo','Modelo de comparação',sim.nome)+campo('Data de referência','simData',sim.referencia,'date')+campo('Meta semanal (hh:mm)','simMeta',sim.meta,'text','maxlength="6"')+'</div>'+
   '<div id="simBase" class="note"></div><div id="simTotais" aria-live="polite"></div>'+
   '<div class="row between"><h3>Horários propostos</h3><div class="row">'+btn('simCopiar','Repetir primeiro dia nos dias marcados')+btn('simReset','Reiniciar simulação')+'</div></div>'+
   '<div class="scroll"><table><thead><tr>'+['Dia','Entrada','Intervalo','Retorno','Saída','Total diário','Diferença'].map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+sim.dias.map(linha).join('')+'</tbody></table></div>'+
   '<small>Desmarque os dias de folga. Para um turno sem pausa, deixe Intervalo e Retorno vazios. Use horários do mesmo dia.</small></section><div id="simConta"></div>';
  resultadoSim();
 }
 function resultadoSim(){
  const m=vigente(base.lista,sim.nome,sim.referencia);
  q('#simConta').innerHTML='';
  q('#simBase').textContent=m?'Modelo em '+diaBR(sim.referencia)+' • '+diasTexto(m)+' • '+m.t[0]+' às '+m.t[3]+' • Intervalo das '+m.t[1]+' às '+m.t[2]+' • Meta original '+m.meta:'Sem modelo vigente nessa data.';
  sim.dias.forEach((x,i)=>{q('#diaSim'+i).textContent='—';q('#difSim'+i).textContent='—';});
  try{
   if(!m)erro('Escolha uma data com modelo vigente.');
   const r=projetarJornada(m,sim),ativos=r.linhas.filter(l=>l.ativo);
   r.linhas.forEach((l,i)=>{
    q('#diaSim'+i).textContent=l.ativo?horas(l.total):'Folga';
    q('#difSim'+i).innerHTML=diff(l.total-l.atual);
   });
   q('#simTotais').innerHTML=cards([['Semana simulada',horas(r.semana)],['Saldo sobre a meta',diff(r.saldo)],['Mês • '+r.diasMes+' dias',horas(r.mes)],['Variação no mês',diff(r.mes-r.mesAtual)]]);
   const ajuste=Math.floor(Math.abs(r.saldo)/r.dias),resto=Math.abs(r.saldo)%r.dias;
   const dica=r.meta>r.dias*1439?'Meta incompatível com os dias selecionados.':r.saldo===0?'Meta semanal atingida.':(r.saldo>0?'Reduza ':'Acrescente ')+horas(ajuste)+' por dia'+(resto?' e mais 1 minuto em '+resto+' dia(s)':'')+' para atingir a meta semanal.';
   q('#simConta').innerHTML='<section><h2>Modelo e simulação</h2>'+
    tabela(['Período','Modelo','Simulação','Diferença'],[['Semana',horas(r.atual),horas(r.semana),diff(r.semana-r.atual)],['Mês',horas(r.mesAtual),horas(r.mes),diff(r.mes-r.mesAtual)]])+
    '<div class="'+(r.saldo?'note':'bom')+'">'+dica+'</div></section><section><h2>Como calculamos</h2>'+
    '<p class="sub">Total diário = tempo entre entrada e saída menos o intervalo. A projeção repete a semana pelo mês inteiro da referência, sem descontar feriados, faltas ou mudanças de escala.</p>'+
    tabela(['Dia','Permanência − pausa','Total diário','No mês','Subtotal'],ativos.map(l=>[nomes[l.d],horas(l.periodo)+' − '+horas(l.pausa),horas(l.total),l.qtd+' ×',horas(l.qtd*l.total)]))+
    '<p><b>Semana</b> &nbsp; '+ativos.map(l=>horas(l.total)).join(' + ')+' = <b>'+horas(r.semana)+'</b></p>'+
    '<p><b>Saldo</b> &nbsp; '+horas(r.semana)+' − '+horas(r.meta)+' = '+diff(r.saldo)+'</p>'+
    '<p><b>Mês</b> &nbsp; '+ativos.map(l=>horas(l.qtd*l.total)).join(' + ')+' = <b>'+horas(r.mes)+'</b></p></section>';
  }catch(e){q('#simTotais').innerHTML='<p class="warn">'+esc(e.message)+'</p>';}
 }
 function ajustarSim(el){
  if(el.id==='simMeta')sim.meta=el.value;
  else if(el.dataset.linha!==undefined){
   const row=sim.dias[Number(el.dataset.linha)];
   if(el.type==='checkbox'){
    row.ativo=el.checked;
    el.closest('tr').querySelectorAll('input[type=time]').forEach(i=>i.disabled=!row.ativo);
   }else row.t[Number(el.dataset.hora)]=el.value;
  }else return;
  resultadoSim();
 }
 function lerCalc(){
  return {nome:val('grupo'),inicio:val('inicio'),meta:val('meta'),t:rotulos.map((_,i)=>val('h'+i)),dias:all('.days input:checked').map(x=>Number(x.value))};
 }
 function calc(){
  const m=rasc||escala();
  q('main').innerHTML='<div class="row between">'+sel('grupo','Modelo de jornada',m.nome)+campo('Mês da simulação','mes',ref.slice(0,7),'month')+'</div><div id="totais"></div><div class="split"><section><h2>Simular horários</h2><p class="sub">Altere os horários para conferir a jornada e a meta.</p><div class="grid">'+rotulos.map((l,i)=>campo(l,'h'+i,m.t[i],'time')).join('')+'</div><div class="days">'+[1,2,3,4,5,6,0].map(i=>'<label><input type="checkbox" value="'+i+'" '+(m.dias.includes(i)?'checked':'')+'><span>'+nomes[i]+'</span></label>').join('')+'</div><div class="grid">'+campo('Meta semanal (hh:mm)','meta',m.meta,'text','maxlength="6"')+campo('Vigência a partir de','inicio',rasc?.inicio||hoje(),'date')+'</div><div class="row">'+btn('vigencia','Registrar mudança','primary')+btn('novo','Criar modelo')+btn('limpar','Restaurar horário')+'</div><p class="sub">A simulação só muda a escala após registrar a vigência.</p></section><section><h2>Ajustes para atingir a meta</h2><div id="sug"></div>'+btn('tab4','Ver horários e gerar PDF')+'</section></div>';
  atualizar();
 }
 function atualizar(){
  rasc=lerCalc();const m=rasc;
  try{
   const c=calcular(m),n=mesDias(val('mes')).filter(d=>m.dias.includes(data(d).getUTCDay())).length;
   q('#totais').innerHTML=cards([['Jornada diária',horas(c.total)],['Total semanal',horas(c.semanal)],['Saldo semanal',diff(c.saldo)],['Mês • '+n+' dias',horas(n*c.total)]]);
   q('#sug').innerHTML='<p class="sub">Altere apenas um dos três campos por vez.</p><div class="track"><div style="width:'+Math.min(100,c.semanal*100/c.meta)+'%"></div></div><div class="'+(c.saldo?'warn':'bom')+'">'+(c.saldo?horas(Math.abs(c.saldo))+(c.saldo<0?' abaixo da meta':' acima da meta'):'Meta atingida • '+horas(c.meta))+'</div>'+tabela(['Alternativa','Horário ou duração'],[['Entrada',c.entrada],['Intervalo',c.pausa],['Saída',c.saida]])+'<p class="sub">'+(c.resto?'Distribua mais 1 minuto em '+c.resto+' dia(s). ':'')+'Simulação sem descontar feriados. Confira as regras da empresa antes de aplicar.</p>';
  }catch(e){q('#totais').innerHTML='<p class="warn">'+esc(e.message)+'</p>';q('#sug').textContent='';}
 }
 function salvarEscala(novo){
  if(bloq)return senha();
  const m=lerCalc();calcular(m);if(!validarDia(m.inicio))erro('Defina a vigência.');
  if(novo){const n=prompt('Nome do novo modelo');if(n===null)return;
   m.nome=n.trim();if(!m.nome||n.length>45||setores().some(s=>norm(s)===norm(n)))erro('Use um nome novo com até 45 caracteres.');}
  const mesmo=x=>x.nome===m.nome&&x.inicio===m.inicio;
  if(!confirm((base.lista.some(mesmo)?'Substituir a escala':'Registrar a escala')+' de '+m.nome+' a partir de '+diaBR(m.inicio)+'? Os horários desse período serão recalculados.'))return;
  base.lista=base.lista.filter(x=>!mesmo(x)).concat(m);
  alterou('Escala '+m.nome+' • '+diaBR(m.inicio)+' • '+m.t.join(' / '));
  setor=m.nome;ref=m.inicio;rasc=null;tab=4;pintar('Escala registrada. Salve no navegador para manter esta alteração.');
 }
 function horarios(){
  const lista=setores().map(n=>vigente(base.lista,n,ref)).filter(Boolean);
  q('main').innerHTML='<section><div class="row between"><div><h2>Comunicado de horários</h2><p class="sub">Selecione os horários vigentes na data escolhida. Até dois por página A4.</p></div>'+campo('Data de referência','dataRef',ref,'date')+'</div>'+tabela(['Incluir','Setor','Dias','Entrada','Intervalo','Saída','Diária','Semana','Meta',''],lista.map(m=>['<input type="checkbox" aria-label="Incluir '+esc(m.nome)+'" class="incluir" style="width:auto" value="'+esc(m.nome)+'" checked>',esc(m.nome),diasTexto(m),m.t[0],m.t[1]+' – '+m.t[2],m.t[3],horas(soma(m.t)),horas(calcular(m).semanal),m.meta,btn('editar'+setores().indexOf(m.nome),'Simular')]))+'<div class="row">'+btn('pdf','Baixar comunicado PDF','primary')+btn('preview','Visualizar e imprimir')+btn('tab0','Nova simulação')+'</div></section><section><h2>Vigências cadastradas</h2>'+tabela(['Setor','Desde','Horários','Meta semanal'],[...base.lista].sort((a,b)=>b.inicio.localeCompare(a.inicio)).map(m=>[esc(m.nome),m.inicio==='2000-01-01'?'Modelo inicial':diaBR(m.inicio),m.t.join(' • '),m.meta]))+'</section>';
 }
 function equipe(){
  q('main').innerHTML='<section><div class="row between"><h2>Funcionários ('+base.pessoas.length+')</h2><div class="row">'+btn('tab2','Importar folha')+btn('adicionar','Cadastrar funcionário','primary')+'</div></div><p class="sub">A matrícula identifica o funcionário. Um cadastro não cria acesso ao portal.</p>'+tabela(['Matrícula','Nome','Modelo','Dias registrados','Ações'],base.pessoas.map((p,i)=>[esc(p.id),esc(p.nome),esc(p.setor),Object.keys(p.ponto).length,btn('ver'+i,'Conferir')+' '+btn('cad'+i,'Editar')]))+'</section>';
 }
 function cadastro(p){
  dialog(p?'Alterar cadastro':'Novo funcionário',campo('Matrícula','mat',p?.id,'text',p?'readonly':'maxlength="50" required')+campo('Nome','nome',p?.nome,'text','maxlength="120" required')+sel('set','Modelo',p?.setor||setor),'Confirmar',()=>{
   const mat=val('mat').trim(),nome=val('nome').trim();
   if(!mat||!nome||(!p&&base.pessoas.some(x=>x.id===mat)))erro('Confira o nome e a matrícula única.');
   if(p&&p.setor!==val('set')&&Object.keys(p.ponto).length)erro('Há marcações neste cadastro. Preserve a escala histórica.');
   if(p)Object.assign(p,{nome,setor:val('set')});else base.pessoas.push({id:mat,nome,setor:val('set'),ponto:{}});
   id=mat;alterou('Cadastro • '+nome);pintar('Cadastro atualizado. Salve no navegador.');
  });
 }


 function periodo(){
  if(!semana)return mesDias(ref.slice(0,7));
  const seg=mover(ref,-((data(ref).getUTCDay()+6)%7));return Array.from({length:7},(_,i)=>mover(seg,i));
 }
 function registros(p){return periodo().map(d=>apurar(base.lista,p,d));}
 function historico(){
  q('main').innerHTML='<section><div class="row between"><h2>Resumo por funcionário</h2>'+campo('Mês','mes',ref.slice(0,7),'month')+'</div>'+tabela(['Nome','Previstas','Trabalhadas','Saldo apurado','Pendências',''],base.pessoas.map((p,i)=>{const r=resumir(mesDias(ref.slice(0,7)).map(d=>apurar(base.lista,p,d)));return [esc(p.nome),horas(r.previsto),horas(r.feito),diff(r.saldo),r.pendentes,btn('ver'+i,'Conferir')]}))+'</section><section><h2>Atividade local</h2>'+tabela(['Quando','Alteração'],base.hist.map(r=>[esc(r.quando),esc(r.acao)]))+'</section>';
 }
 function status(r){
  return tag(r.status,r.saldo===null||r.tipo==='Falta'?'bad':r.status==='Horário diferente'||r.status==='Fora da escala'?'warn':'');
 }
 function resumo(){
  const linhas=registros(pessoa()),r=resumir(linhas);
  const metas=[...new Set(linhas.map(l=>l.m?.meta).filter(Boolean))];
  const alvo=semana&&metas.length===1?minutos(metas[0],true):null;
  const metaInfo=alvo?'<div class="note">Meta semanal <b>'+horas(alvo)+'</b> • '+(r.feito<=alvo?'Faltam '+horas(alvo-r.feito):horas(r.feito-alvo)+' acima da meta')+' • Considera apenas horas trabalhadas.</div>':'';
  q('#resumo').innerHTML=cards([['Horas previstas',horas(r.previsto)],['Trabalhadas',horas(r.feito)],['Saldo apurado',diff(r.saldo)],['Dias pendentes',r.pendentes]])+metaInfo+'<p class="sub">Saldo calculado somente em dias apurados. Dias sem registro, atestados e marcações incompletas ficam para revisão. Meta individual disponível em Horários e PDF.</p>';
 }
 function conferencia(){
  if(!pessoa())id=base.pessoas[0]?.id||'';
  const p=pessoa();if(!p){q('main').innerHTML='<section><h2>Comece por um funcionário</h2><p class="sub">Cadastre uma pessoa ou importe a folha para conferir os horários.</p><div class="row">'+btn('adicionar','Cadastrar funcionário','primary')+btn('tab2','Importar folha')+'</div></section>';return;}
  const linhas=registros(p);
  q('main').innerHTML='<div class="row between"><label>Funcionário<select id="pessoa">'+base.pessoas.map(x=>op(x.id,x.nome+' • '+x.id,id)).join('')+'</select></label><div class="row">'+btn('sem','Semana',semana?'primary':'')+btn('mens','Mês',semana?'':'primary')+campo(semana?'Data da semana':'Competência','ref',semana?ref:ref.slice(0,7),semana?'date':'month')+'</div></div><div id="resumo"></div><section><div class="row between"><h2>'+esc(p.setor)+' • '+diaBR(linhas[0].dia)+' a '+diaBR(linhas.at(-1).dia)+'</h2><div class="row">'+btn('filtrar',pend?'Todos os dias':'Só divergências')+btn('espelho','Espelho PDF')+btn('xlsx','Excel')+'</div></div><p class="sub">Digite as marcações reais. Para corrigir uma batida importada, mantenha a observação do ajuste. Os originais ficam preservados na exportação em Excel.</p>'+
   tabela(['Dia','Previsto','Entrada','Intervalo','Retorno','Saída','Total','Saldo','Situação','Ocorrência','Observação'],linhas.filter(x=>!pend||!['Regular','Folga','Feriado'].includes(x.status)).map(x=>{
    const a=' data-dia="'+x.dia+'" ';
    return [nomes[data(x.dia).getUTCDay()]+' '+diaBR(x.dia).slice(0,5),'<span id="p'+x.dia+'" title="'+(x.m?.t.join(' / ')||'')+'">'+horas(x.previsto)+'</span>',...x.t.map((t,i)=>'<input type="time" aria-label="'+x.dia+' '+rotulos[i]+'" '+a+' data-i="'+i+'" value="'+esc(t)+'">'),'<b id="t'+x.dia+'">'+horas(x.feito)+'</b>','<span id="s'+x.dia+'">'+diff(x.saldo)+'</span>','<span id="c'+x.dia+'">'+status(x)+'</span>','<select aria-label="Ocorrência" '+a+' data-i="4">'+['','Folga','Feriado','Falta','Atestado'].map(v=>op(v,v||'Normal',x.tipo)).join('')+'</select>','<input aria-label="Observação" type="text" maxlength="160" '+a+' data-i="5" value="'+esc(x.obs)+'">'];
   }))+'<div class="row">'+btn('salvar','Salvar no navegador','primary')+btn('mens','Mês completo')+'</div></section>';
  resumo();
 }
 function atualizarDia(el){
  const dia=el.dataset.dia,p=pessoa(),i=Number(el.dataset.i);
  const r=p.ponto[dia]??={t:['','','','']};
  if(i<4)r.t[i]=el.value;else if(i===4)r.tipo=el.value;else r.obs=el.value;
  if(!r.t.some(Boolean)&&!r.obs&&!r.tipo&&!r.original)delete p.ponto[dia];
  const x=apurar(base.lista,p,dia);
  q('#p'+dia).textContent=horas(x.previsto);q('#t'+dia).textContent=horas(x.feito);q('#s'+dia).innerHTML=diff(x.saldo);q('#c'+dia).innerHTML=status(x);
  alterou();resumo();
 }
 function importacao(){
  q('main').innerHTML='<section><div class="row between"><h2>Importar folha de ponto</h2>'+btn('modelo','Baixar planilha modelo')+'</div><p class="sub">Uma linha por funcionário e dia. Use datas dd/mm/aaaa, matrícula em texto e horários hh:mm. Confira as quatro batidas antes de confirmar.</p><div class="row">'+campo('Planilha, arquivo de texto ou PDF tabular','arq','','file','accept=".xlsx,.xls,.csv,.txt,.pdf"')+sel('padrao','Modelo se o setor vier vazio')+'</div><aside><strong>Também é possível colar do Excel</strong><p class="sub">'+cols.join(' • ')+'</p><textarea id="colar" placeholder="Cole as linhas com os cabeçalhos"></textarea></aside><div class="row">'+btn('analisar','Conferir antes de importar','primary')+'<small>PDF com texto em colunas do modelo. Escaneados exigem conversão.</small></div></section><div id="previa"></div>';
 }
 async function analisar(){
  previa=[];q('#previa').textContent='Lendo arquivo…';
  const f=q('#arq').files[0],colado=val('colar').trim(),def=val('padrao');
  try{
   if(f&&colado)erro('Selecione arquivo ou cole texto, um de cada vez.');
   if(!f&&!colado)erro('Selecione um arquivo ou cole as linhas.');
   if(f?.size>8000000||colado.length>2000000)erro('Divida o arquivo em partes menores.');
   let rows;
   if(f&&/\.pdf$/i.test(f.name))rows=await lerPDF(f);
   else{
    if(!window.XLSX)erro('Biblioteca de planilha indisponível. Recarregue o portal.');
    const excel=f&&/\.xlsx?$/i.test(f.name);
    const wb=XLSX.read(excel?await f.arrayBuffer():colado||await f.text(),{type:excel?'array':'string',raw:true,cellNF:true,sheetRows:5002});
    if(wb.SheetNames.length!==1)erro('Envie uma única aba por arquivo para evitar omissões.');
    const sheet=wb.Sheets[wb.SheetNames[0]];
    if(Object.values(sheet).some(c=>c?.f))erro('Use uma cópia somente com valores, sem fórmulas.');
    const area=XLSX.utils.decode_range(sheet['!ref']||'A1');
    if(sheet['!fullref']||area.e.r>=5001||area.e.c>64)erro('Divida a planilha em até 5.000 registros e 65 colunas.');
    rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:false}).map(r=>r.map((v,i)=>{
     if(typeof v!=='number')return v;
     const h=norm(sheet[XLSX.utils.encode_cell({r:area.s.r,c:i+area.s.c})]?.v);
     if(aliases[3].includes(h))return XLSX.SSF.format('dd/mm/yyyy',v,{date1904:!!wb.Workbook?.WBProps?.date1904});
     if(aliases.slice(4).some(a=>a.includes(h))&&v>=0&&v<1)return horas(Math.round(v*1440));
     return v;
    }));
   }
   if(!q('#previa')||bloq||val('colar').trim()!==colado||q('#arq').files[0]!==f||val('padrao')!==def)return;
   if(rows.length>5001)erro('Importe no máximo 5.000 linhas por vez.');
   previa=importar(rows,base.pessoas,base.lista,def);
   if(!previa.length)erro('Nenhuma linha para conferir.');
   const ok=previa.filter(x=>!x.motivo),novos=new Set(ok.filter(x=>x.novo).map(x=>x.id));
   q('#previa').innerHTML='<section><h2>Prévia da importação</h2>'+cards([['Dias válidos',ok.length],['Novas matrículas',novos.size],['Linhas bloqueadas',previa.length-ok.length],['Dias para revisar',ok.filter(x=>x.status!=='Regular').length]])+
   tabela(['Linha','Matrícula','Nome','Setor','Data','Marcações','Situação'],previa.map(x=>[x.linha,esc(x.id),esc(x.nome),esc(x.setor),esc(x.dia),esc(x.t.map(t=>t||'—').join(' / ')),tag(x.motivo||x.status,x.motivo?'bad':x.status==='Regular'?'':'warn')]))+
   '<div class="row">'+(ok.length?btn('confirmar','Importar '+ok.length+' linha(s) e cadastrar '+novos.size+' pessoa(s)','primary'):'')+btn('tab2','Descartar prévia')+'</div></section>';
  }catch(e){if(q('#previa'))q('#previa').textContent='';throw e;}
 }
 async function relatorio(){
  const p=pessoa(),l=registros(p),r=resumir(l);
  await carregarPDF();
  const pdf=new window.jspdf.jsPDF('p','mm','a4');
  pdf.setTextColor(49,41,91);pdf.setFontSize(17);pdf.text('Sofisticatto   /   Conferência de jornada',14,19);
  pdf.setFontSize(10);pdf.text((p.nome+' • '+p.id+' • '+p.setor).slice(0,83),14,27);
  pdf.text(diaBR(l[0].dia)+' a '+diaBR(l.at(-1).dia)+'     |     Previsto '+horas(r.previsto)+'     |     Trabalhado '+horas(r.feito)+'     |     Saldo '+horas(r.saldo,true),14,34);
  pdf.setFontSize(8.5);
  const linha=(a,y)=>a.forEach((x,i)=>pdf.text(String(x).replace(/—/g,'-'),[14,32,48,64,80,96,113,130,147][i],y));
  linha(['Dia','Entrada','Int.','Volta','Saída','Prev.','Total','Saldo','Situação'],44);
  l.forEach((x,i)=>{const y=51+i*6.7;pdf.setDrawColor(228,226,241);pdf.line(14,y-5,196,y-5);linha([diaBR(x.dia).slice(0,5),...x.t,horas(x.previsto),horas(x.feito),horas(x.saldo,true),x.status],y);});
  pdf.text('Dias pendentes: '+r.pendentes+'   •   Uso interno. Confira os registros antes do fechamento.',14,264);
  pdf.line(15,283,89,283);pdf.line(115,283,189,283);pdf.text('Funcionário',43,288);pdf.text('Conferência',143,288);pdf.save('Conferencia-'+ref+'.pdf');
 }
 function planilha(rows,n){
  if(!window.XLSX)erro('Planilha indisponível.');
  const b=XLSX.utils.book_new(),s=XLSX.utils.aoa_to_sheet(rows);s['!cols']=rows[0].map((x,i)=>({wch:i===1?30:Math.max(16,x.length+3)}));
  XLSX.utils.book_append_sheet(b,s,'Jornada');XLSX.writeFile(b,n+'.xlsx');
 }
 async function click(a){
  avisar('');
  if(a==='fechar'){q('dialog').close();return;}
  if(a.startsWith('tab')){tab=Number(a.slice(3));previa=[];return pintar();}
  if(a==='salvar'){if(!ch)return senha();return gravar();}
  if(a==='abrir')return senha();
  if(a==='travar'){if(sujo)erro('Salve antes de bloquear.');base=nova();ch=salt=sim=rasc=null;id='';setor='Produção';previa=[];bloq=true;tab=0;return pintar();}
  if(a==='backup'){if(!original||sujo)erro('Salve a jornada no navegador antes de baixar a cópia.');return download('Jornada-'+hoje()+'.json',new Blob([original],{type:'application/json'}));}
  if(a==='restaurar'){if(sujo)erro('Salve a jornada antes de restaurar uma cópia.');return q('#rest').click();}
  if(a==='simReset'||a==='simCopiar'){
   if(a==='simReset'){
    const m=vigente(base.lista,sim.nome,sim.referencia);
    if(m)sim=novaSimulacao(m,sim.referencia);else sim=null;
   }else{
    const primeiro=sim.dias.find(x=>x.ativo);
    if(!primeiro||!soma(primeiro.t[1]||primeiro.t[2]?primeiro.t:[primeiro.t[0],primeiro.t[3]]))erro('Confira o horário do primeiro dia marcado.');
    for(const x of sim.dias)if(x.ativo)x.t=[...primeiro.t];
   }
   return simulador();
  }
  if(bloq&&a!=='limpar')return senha();
  if(a==='limpar'){rasc=null;return pintar();}
  if(a==='novo'||a==='vigencia')return salvarEscala(a==='novo');
  if(a.startsWith('editar')){setor=setores()[Number(a.slice(6))];rasc=null;tab=0;return pintar();}
  if(a==='adicionar')return cadastro();
  if(a.startsWith('cad'))return cadastro(base.pessoas[Number(a.slice(3))]);
  if(a.startsWith('ver')){id=base.pessoas[Number(a.slice(3))].id;tab=1;semana=pend=false;return pintar();}
  if(a==='pdf'||a==='preview'){
   const lista=all('.incluir:checked').map(x=>vigente(base.lista,x.value,ref));
   if(!lista.length)erro('Selecione pelo menos um horário.');
   await carregarPDF();const pdf=await comunicado(lista,ref,window.jspdf.jsPDF);
   if(a==='pdf')return pdf.save('Horarios-Sofisticatto-'+ref+'.pdf');
   const url=URL.createObjectURL(pdf.output('blob'));const el=q('dialog');
   el.style.width='min(840px,95vw)';el.innerHTML='<div class="row between"><h2>Comunicado A4</h2>'+btn('fechar','Fechar')+'</div><iframe title="Visualizar e imprimir" style="width:100%;height:72vh;border:0;margin-top:12px" src="'+url+'"></iframe>';
   el.onclose=()=>{URL.revokeObjectURL(url);el.style.width='';el.onclose=null;};return el.showModal();
  }
  if(a==='sem'||a==='mens'){semana=a==='sem';return pintar();}
  if(a==='filtrar'){pend=!pend;return pintar();}
  if(a==='analisar')return analisar();
  if(a==='confirmar'){
   const ok=previa.filter(x=>!x.motivo);
   if(!ok.length||!confirm('Importar '+ok.length+' dia(s)? Linhas bloqueadas serão ignoradas.'))return;
   base.pessoas=aplicar(ok,base.pessoas);id=ok[0].id;ref=ok[0].dia;semana=pend=false;tab=1;
   alterou('Importação de '+ok.length+' dias • '+new Set(ok.map(x=>x.id)).size+' pessoa(s)');previa=[];pintar('Importação conferida. Salve no navegador para manter os dados.');return;
  }
  if(a==='modelo')return planilha([cols],'Modelo-Ponto-Sofisticatto');
  if(a==='espelho')return relatorio();
  if(a==='xlsx'){const p=pessoa();return planilha([[...cols,'Previsto','Total','Saldo','Situação','Observação','Originais'],...registros(p).map(x=>[p.id,p.nome,p.setor,diaBR(x.dia),...x.t,horas(x.previsto),horas(x.feito),horas(x.saldo,true),x.status,x.obs,p.ponto[x.dia]?.original?.join(' / ')||''])],'Jornada-'+ref);}
 }
 // ShadowRoot é um EventTarget. Os ouvintes sobrevivem à troca de abas.
 root.addEventListener('click',e=>{
  const a=e.target.closest?.('button[data-a]')?.dataset.a;
  if(a)click(a).catch(err=>avisar(err.message,'bad'));
 });
 root.addEventListener('input',e=>{
  if(tab===6)return ajustarSim(e.target);
  if(e.target.dataset.dia){atualizarDia(e.target);return;}
  if(tab===0&&q('#totais')&&!e.target.closest('dialog')&&!['grupo','mes'].includes(e.target.id))atualizar();
  if(['colar','arq','padrao'].includes(e.target.id)){previa=[];q('#previa').replaceChildren();}
 });
 root.addEventListener('change',async e=>{
  const el=e.target,v=el.value;
  if(el.id==='rest'&&el.files[0]){const f=el.files[0];el.value='';if(f.size>30000000)return avisar('Arquivo muito grande.','bad');return senha(await f.text());}
  if(tab===6&&sim){
   if(el.id==='simModelo'){
    const modelo=vigente(base.lista,v,sim.referencia)||base.lista.filter(x=>x.nome===v).sort((a,b)=>a.inicio.localeCompare(b.inicio))[0];
    sim=novaSimulacao(modelo,modelo.inicio>sim.referencia?modelo.inicio:sim.referencia);
    return simulador();
   }
   if(el.id==='simData'){
    if(!validarDia(v)){el.value=sim.referencia;return;}
    sim.referencia=v;return resultadoSim();
   }
   return ajustarSim(el);
  }
  if(el.dataset.dia){atualizarDia(el);return;}
  if(!v)return;
  switch(el.id){
   case 'grupo':setor=v;rasc=null;break;
   case 'mes':ref=v+'-01';if(tab===0){atualizar();return;}break;
   case 'ref':ref=semana?v:v+'-01';break;
   case 'dataRef':ref=v;rasc=null;break;
   case 'pessoa':id=v;break;
   default:return;
  }pintar();
 });
 pintar();
}


async function lerPDF(f){
 const url='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
 const pj=await import(url+'pdf.min.mjs');
 pj.GlobalWorkerOptions.workerSrc=url+'pdf.worker.min.mjs';
 const doc=await pj.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false}).promise;
 try{
  if(doc.numPages>100)erro('Separe em arquivos de até 100 páginas.');
  const linhas=[cols];
  for(let i=1;i<=doc.numPages;i++){
   const pag=await doc.getPage(i),{items}=await pag.getTextContent();
   const rows=[];
   for(const x of items.filter(t=>t.str?.trim())){
    const pos=x.transform[5];let r=rows.find(g=>Math.abs(g.y-pos)<2.5);
    if(!r){r={y:pos,itens:[]};rows.push(r);}r.itens.push({x:x.transform[4],s:texto(x.str)});
   }
   let col=null,antes=linhas.length;
   for(const row of rows.sort((a,b)=>b.y-a.y)){
    const parts=row.itens.sort((a,b)=>a.x-b.x),full=parts.map(x=>x.s).join(' ');
    if(norm(full).includes('matricula')&&norm(full).includes('nome')){
     if(parts.length===8&&parts.every((x,j)=>aliases[j].includes(norm(x.s))))col=parts.map(x=>x.x);
     continue;
    }
    if(!/\d{1,2}[/.]\d{1,2}[/.]\d{4}|\d{4}-\d\d-\d\d/.test(full))continue;
    if(!col)erro('O PDF precisa das oito colunas do modelo. Use o Excel se o layout for diferente.');
    const r=cols.map(()=>'');
    for(const part of parts){
     let j=col.findLastIndex(x=>part.x>=x-5);if(j<0)j=0;
     r[j]=texto(r[j]+' '+part.s);
    }
    linhas.push(r);
   }
   if(linhas.length===antes)erro('Página '+i+' sem registros legíveis. Confira o PDF ou utilize a planilha modelo.');
  }
  return linhas;
 }finally{await doc.destroy();}
}
export async function comunicado(lista,ref,PDF,logo){
 if(!logo){
  const r=await fetch('./jornada-marca-v619.jpg',{cache:'force-cache'});
  if(!r.ok)erro('Logo indisponível. Tente novamente.');
  logo=new Uint8Array(await r.arrayBuffer());
 }
 const pdf=new PDF({unit:'mm',format:'a4',compress:true});
 function txt(t,x,y,size,bold=false,cor='#292749',larg=170){
  pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);
  if(pdf.getTextWidth(t)>larg)pdf.setFontSize(size*larg/pdf.getTextWidth(t));
  pdf.setTextColor(cor);pdf.text(t,x,y,{align:'center'});
 }
 for(let i=0;i<lista.length;i+=2){
  if(i)pdf.addPage();
  const par=lista.slice(i,i+2);
  pdf.setFillColor('#eeecfa');pdf.triangle(0,0,64,0,0,23,'F');pdf.triangle(210,297,146,297,210,274,'F');
  pdf.setFillColor('#534d90');pdf.triangle(0,0,53,0,0,17,'F');pdf.triangle(210,297,157,297,210,280,'F');
  pdf.addImage(logo,'JPEG',58,-4,94,66.45,'marca');
  txt('Horários de trabalho',105,73,27,true);
  const igual=par.every(m=>diasTexto(m)===diasTexto(par[0]));
  txt(igual?diasTexto(par[0]):'Jornadas por setor',105,85,14,false,'#534d90');
  par.forEach((m,j)=>{
   const y=(par.length===1?130:99)+j*80,c=calcular(m);
   pdf.setFillColor('#f6f5fc');pdf.roundedRect(13,y,184,71,5,5,'F');
   pdf.setFillColor('#534d90');pdf.roundedRect(13,y,184,22,5,5,'F');pdf.rect(13,y+13,184,9,'F');
   txt((i+j+1)+'º HORÁRIO',39,y+13,11,true,'#ffffff',41);
   txt(m.nome,128,y+14,19,true,'#ffffff',124);
   pdf.setDrawColor('#c8c4e2');pdf.line(64,y+5,64,y+17);
   [62,148].forEach(x=>pdf.line(x,y+29,x,y+54));
   ['ENTRADA','INTERVALO','SAÍDA'].forEach((l,k)=>txt(l,[37,105,173][k],y+35,10,true,'#534d90'));
   [m.t[0],m.t[1]+' às '+m.t[2],m.t[3]].forEach((l,k)=>txt(l,[37,105,173][k],y+49,20,true));
   txt((igual?'':diasTexto(m)+'   |   ')+horas(c.total)+' por dia   •   '+horas(c.semanal)+' por semana',105,y+63,12,true,'#534d90');
  });
  txt('Horários vigentes em '+diaBR(ref),105,271,11,false,'#534d90');
 }
 return pdf;
}
export {chave,lerPacote};
