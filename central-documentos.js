(()=>{
'use strict';
const $=id=>document.getElementById(id), el=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e}, btn=(txt,fn)=>{const e=el('button',txt);e.type='button';e.className='btn roxo';e.onclick=fn;return e};
let current=null,bytes=null,zip=null,part=null,editor=null,dirty=false,url=null,offset=0,busy=false,more=false,loading=false,sequence=0, workbookPersist=null;

const cdGlyph={menu:'☰',save:'▣',download:'↓',original:'⇩',delete:'×',max:'⛶',restore:'↙',close:'×',bold:'B',italic:'𝑰',underline:'U̲',size:'A↕',color:'◉',apply:'✓',up:'↑',down:'↓',left:'←',right:'→',jump:'⌖',formula:'ƒx',calc:'↻',sequence:'1…',pdf:'T+',folder:'＋'};
function cdIcon(b,key,label){b.replaceChildren();const i=el('span',cdGlyph[key]||'•'),t=el('span',label);i.className='cd-glyph';i.setAttribute('aria-hidden','true');t.className='cd-icon-label';b.append(i,t);b.classList.add('cd-icon-button');b.title=label;b.setAttribute('aria-label',label);return b}
function cdRailOpen(open){const d=$('cdDialog'),b=$('cdRailToggle');d.classList.toggle('cd-rail-open',open);b.setAttribute('aria-expanded',String(open));cdIcon(b,'menu',open?'Recolher ferramentas':'Expandir ferramentas');if(!open)d.querySelectorAll('.cd-rail details[open]').forEach(x=>x.open=false)}
function cdGroup(key,label,...children){const d=el('details'),s=el('summary');cdIcon(s,key,label);s.onclick=e=>{if(!$('cdDialog').classList.contains('cd-rail-open')){e.preventDefault();cdRailOpen(true);d.open=true}};const body=el('div');body.className='cd-rail-fields';body.append(...children);d.append(s,body);return d}
function cdClearTools(){for(const id of ['cdOfficeTools','cdPartTools'])$(id)?.replaceChildren()}
function cdFileError(file){if(!file||!file.size||file.size>2097152)return 'Escolha um arquivo entre 1 byte e 2 MB.';if(!/\.(docx|xlsx|pdf|txt|csv|json|xml|md|log|png|jpg|jpeg|doc|xls|pptx|odt|ods)$/i.test(file.name||''))return 'Formato não aceito. Escolha um documento ou imagem compatível.';return ''}
function cdDroppedFile(files){return files?.length===1?{file:files[0]}:{erro:'Importe um arquivo por vez.'}}

let importing=false;
const extText=new Set(['txt','csv','json','xml','md','log']);
const enc=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)},dec=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function api(acao,params={}){const r=await fetch('/api/integracoes?action=central-documentos',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao,...params})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.erro||'Falha na operação.');return j}
function msg(t){$('cdStatus').textContent=t}
function modalMsg(t){$('cdModalStatus').textContent=t}
function release(){if(url){URL.revokeObjectURL(url);url=null}}
function close(force=false){if(busy)return;if(!force&&dirty&&!confirm('Descartar as alterações ainda não salvas?'))return;release();$('cdDialog').close();$('cdEditor').replaceChildren();cdClearTools();current=bytes=zip=part=editor=workbookPersist=null;dirty=false;sequence++}
function download(name,b){const a=el('a');a.href=URL.createObjectURL(new Blob([b],{type:'application/octet-stream'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
function setBusy(v){busy=v;$('cdEditor').inert=v;$('cdOfficeTools').inert=v;$('cdPartTools').inert=v;$('cdSave').disabled=v||!editor;$('cdClose').disabled=v;$('cdDelete').disabled=v||!current}
function deleteButton(d){const b=btn('Excluir',()=>removeDocument(d));b.style.cssText='background:#a82535;color:white;margin-left:6px';return b}
async function removeDocument(d){if(busy||loading||!d)return;if(!confirm('Excluir definitivamente "'+d.nome+'"? O arquivo original e a versão editada serão removidos. Esta ação não pode ser desfeita.'))return;setBusy(true);try{await api('excluir',{id:d.id,versao:d.versao});setBusy(false);if(current?.id===d.id)close(true);await list(true);msg('Arquivo excluído com sucesso.')}catch(e){msg(e.message);if($('cdDialog').open)modalMsg(e.message)}finally{setBusy(false)}}
async function list(reset=false){if(loading)return;loading=true;if(reset)offset=0;msg('Carregando documentos…');try{const r=await api('listar',{offset});more=r.mais;const tb=$('cdList');tb.replaceChildren();for(const d of r.itens){const tr=el('tr');for(const t of [d.nome,d.ext.toUpperCase(),(d.tamanho/1024).toFixed(1)+' KB',new Date(d.atualizado_em).toLocaleString('pt-BR'),d.atualizado_por,'V'+d.versao])tr.append(el('td',t));const td=el('td');td.append(btn('Abrir / editar',()=>open(d.id)),deleteButton(d));tr.append(td);tb.append(tr)}if(!r.itens.length){const tr=el('tr'),td=el('td','Nenhum arquivo nesta página.');td.colSpan=7;tr.append(td);tb.append(tr)}$('cdPrev').disabled=offset===0;$('cdNext').disabled=!more;msg('Página '+(offset/100+1)+' • '+r.itens.length+' documento(s).')}catch(e){msg(e.message)}finally{loading=false}}
async function upload(file){if(!file||importing||busy)return;const erro=cdFileError(file);if(erro){msg(erro);$('cdImport').value='';return}importing=true;msg('Importando '+file.name+'…');$('cdImport').disabled=true;$('cdBrowse').disabled=true;$('cdDrop').setAttribute('aria-busy','true');try{const j=await api('importar',{nome:file.name,conteudo:enc(new Uint8Array(await file.arrayBuffer()))});await list(true);await open(j.item.id)}catch(e){msg(e.message)}finally{importing=false;$('cdImport').disabled=false;$('cdBrowse').disabled=false;$('cdDrop').setAttribute('aria-busy','false');$('cdImport').value=''}}
let zipLoad;
function lib(){if(window.JSZip)return Promise.resolve(window.JSZip);if(!zipLoad)zipLoad=new Promise((resolve,reject)=>{const s=el('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';s.integrity='sha512-XMVd28F1oH/O71fzwBnV7HucLxVwtxf26XV8P4wPk26EDxuGZ91N8bsOttmnomcCD3CS5ZMRL50H0GgOHvegtg==';s.crossOrigin='anonymous';s.referrerPolicy='no-referrer';s.onload=()=>resolve(window.JSZip);s.onerror=()=>{zipLoad=null;s.remove();reject(Error('Editor Office indisponível; arquivo preservado.'))};document.head.append(s)});return zipLoad}
function zipCheck(b){const v=new DataView(b.buffer,b.byteOffset,b.byteLength);let e=-1;for(let p=b.length-22;p>=Math.max(0,b.length-65557);p--)if(v.getUint32(p,true)===0x06054b50&&p+22+v.getUint16(p+20,true)===b.length){e=p;break}if(e<0)throw Error('Arquivo ZIP inválido.');const count=v.getUint16(e+10,true),start=v.getUint32(e+16,true),end=start+v.getUint32(e+12,true);if(count>1200||end>e||v.getUint16(e+4,true)||v.getUint16(e+6,true))throw Error('Arquivo Office complexo demais.');let p=start,sum=0;for(let i=0;i<count;i++){if(p+46>end||v.getUint32(p,true)!==0x02014b50)throw Error('Estrutura Office inválida.');const size=v.getUint32(p+24,true);sum+=size;if(sum>30*1024*1024||size>8*1024*1024||v.getUint16(p+8,true)&1)throw Error('Arquivo Office protegido ou grande demais para edição.');p+=46+v.getUint16(p+28,true)+v.getUint16(p+30,true)+v.getUint16(p+32,true)}if(p!==end)throw Error('Estrutura Office inválida.')}
const nodes=(d,n)=>Array.from(d.getElementsByTagNameNS('*',n));const direct=(e,n)=>Array.from(e?.children||[]).find(c=>c.localName===n);
async function xml(path){const f=zip.file(path);if(!f)throw Error('Parte não localizada.');const s=await f.async('string');if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('XML não suportado.');const d=new DOMParser().parseFromString(s,'application/xml');if(nodes(d,'parsererror').length)throw Error('XML inválido.');return d}
function persistPart(){if(part)zip.file(part.path,new XMLSerializer().serializeToString(part.doc))}
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main', A='http://schemas.openxmlformats.org/drawingml/2006/main', REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const attr=(n,k)=>n?.getAttributeNS(W,k)||n?.getAttribute(k)||n?.getAttribute('w:'+k)||'';
const val=(n,k='val')=>attr(n,k);
const local=(n,name)=>n&&direct(n,name);
function addXml(parent,name,ns=parent.namespaceURI){const n=parent.ownerDocument.createElementNS(ns,ns===W?'w:'+name:name);parent.append(n);return n}
function wordProp(parent,name,value){let n=local(parent,name);if(!n)n=addXml(parent,name,W);if(value!==undefined)n.setAttributeNS(W,'w:val',String(value));return n}
function getProps(parent,name){let n=local(parent,name);if(!n){n=parent.ownerDocument.createElementNS(W,'w:'+name);parent.insertBefore(n,parent.firstChild)}return n}
const hex=v=>/^[0-9a-f]{6}$/i.test(v||'')?'#'+v:null;
const safeFont=v=>String(v||'').replace(/[^a-zA-Z0-9À-ÿ _-]/g,'').slice(0,70);
function wordRunStyle(s,rp){if(!rp)return;for(const [tag,prop,yes,no] of [['b','fontWeight','bold','normal'],['i','fontStyle','italic','normal'],['u','textDecoration','underline','none'],['strike','textDecoration','line-through','none']]){const n=local(rp,tag);if(n)s.style[prop]=['0','false','off','none'].includes(val(n))?no:yes}const size=Number(val(local(rp,'sz')));if(size>=8&&size<=144)s.style.fontSize=size/2+'pt';const color=hex(val(local(rp,'color')));if(color)s.style.color=color;const f=safeFont(attr(local(rp,'rFonts'),'ascii')||attr(local(rp,'rFonts'),'hAnsi'));if(f)s.style.fontFamily=f;const h=val(local(rp,'highlight'));if(['yellow','green','cyan','magenta','blue','red','black','white'].includes(h))s.style.backgroundColor=h}
function wordParaStyle(p,pp){if(!pp)return;const a=val(local(pp,'jc'));if(['left','right','center','both','justify'].includes(a))p.style.textAlign=a==='both'?'justify':a;const sp=local(pp,'spacing');for(const [key,css] of [['before','marginTop'],['after','marginBottom']]){const v=Number(attr(sp,key));if(attr(sp,key)&&v>=0&&v<10000)p.style[css]=v/20+'pt'}const ind=local(pp,'ind');for(const [key,css] of [['left','marginLeft'],['right','marginRight'],['firstLine','textIndent']]){const v=Number(attr(ind,key));if(attr(ind,key)&&Math.abs(v)<15000)p.style[css]=v/20+'pt'}const hanging=Number(attr(ind,'hanging'));if(hanging>0&&hanging<10000)p.style.textIndent=-hanging/20+'pt'}
function setPlainEdit(s,n,select){s.contentEditable='plaintext-only';s.spellcheck=true;s.className='cd-inline-edit';s.setAttribute('role','textbox');s.setAttribute('aria-label','Editar texto');s.onfocus=()=>select?.(s,n);s.oninput=()=>{n.textContent=s.textContent||'';if(n.namespaceURI===W)n.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');dirty=true};s.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();s.blur()}}}
async function relationships(path){const p=path.split('/'),name=p.pop(),dir=p.join('/'),relPath=dir+'/_rels/'+name+'.rels';if(!zip.file(relPath))return new Map();const d=await xml(relPath);const result=new Map();for(const r of nodes(d,'Relationship')){if(r.getAttribute('TargetMode')==='External')continue;const target=r.getAttribute('Target')||'';if(!target||/[\\:\x00?#]/.test(target))continue;let out=target.startsWith('/')?[]:dir.split('/');let ok=true;for(const x of target.split('/')){if(!x||x==='.')continue;if(x==='..'){if(!out.length){ok=false;break}out.pop()}else out.push(x)}if(ok)result.set(r.getAttribute('Id'),out.join('/'))}return result}
async function raster(path){if(!path||!/\.(png|jpe?g|gif|webp)$/i.test(path)||!zip.file(path))return null;const b=await zip.file(path).async('base64');if(b.length>2800000)return null;const e=path.split('.').pop().toLowerCase();return 'data:image/'+(e==='jpg'?'jpeg':e)+';base64,'+b}
async function wordView(grid,path,d,styles,select){
const page=el('div');page.className='cd-word-page';const sect=nodes(d,'sectPr').at(-1),sz=local(sect,'pgSz'),marg=local(sect,'pgMar');const width=Number(attr(sz,'w')),height=Number(attr(sz,'h'));if(width>3000&&width<40000)page.style.width=width/15+'px';if(height>3000&&height<40000)page.style.minHeight=height/15+'px';for(const side of ['top','bottom','left','right']){const v=Number(attr(marg,side));if(attr(marg,side)&&v>=0&&v<9000)page.style['padding'+side[0].toUpperCase()+side.slice(1)]=v/15+'px'}grid.append(page);
const rels=await relationships(path);
function applyStyle(p,r,id,seen=new Set()){if(!id||seen.has(id)||seen.size>12)return;seen.add(id);const st=styles.get(id);if(!st)return;applyStyle(p,r,val(local(st,'basedOn')),seen);if(p)wordParaStyle(p,local(st,'pPr'));if(r)wordRunStyle(r,local(st,'rPr'))}
async function render(parent,source){for(const n of Array.from(source.children)){if(n.namespaceURI!==W)continue;
if(n.localName==='p'){const p=el('p');p.style.cssText='white-space:pre-wrap;min-height:1.25em;margin:0 0 8px;overflow-wrap:anywhere';const pp=local(n,'pPr');applyStyle(p,p,val(local(pp,'pStyle'))||'Normal');wordParaStyle(p,pp);wordRunStyle(p,local(pp,'rPr'));parent.append(p);await render(p,n);if(!p.childNodes.length){const run=addXml(n,'r',W),t=addXml(run,'t',W);const s=el('span','');s.style.display='inline-block';s.style.minWidth='24px';setPlainEdit(s,t,select);p.append(s)}}
else if(n.localName==='r'){const rp=local(n,'rPr');const holder=el('span');applyStyle(null,holder,val(local(rp,'rStyle')));wordRunStyle(holder,rp);parent.append(holder);for(const x of Array.from(n.children)){if(x.namespaceURI!==W)continue;if(x.localName==='t'){const s=el('span',x.textContent);setPlainEdit(s,x,select);holder.append(s)}else if(x.localName==='tab')holder.append(document.createTextNode('\t'));else if(['br','cr'].includes(x.localName))holder.append(el('br'));else if(['drawing','pict'].includes(x.localName)){for(const b of nodes(x,'blip')){const src=await raster(rels.get(b.getAttributeNS(REL,'embed')));if(!src)continue;const img=el('img');img.src=src;img.style.maxWidth='100%';const extent=nodes(x,'extent')[0];const cx=Number(extent?.getAttribute('cx')),cy=Number(extent?.getAttribute('cy'));if(cx>0&&cx<15000000)img.style.width=cx/9525+'px';if(cy>0&&cy<15000000)img.style.height=cy/9525+'px';holder.append(img)}}}}
else if(n.localName==='tbl'){const table=el('table');table.className='cd-word-table';parent.append(table);await render(table,n)}
else if(n.localName==='tr'){const tr=el('tr');parent.append(tr);await render(tr,n)}
else if(n.localName==='tc'){const td=el('td');const pr=local(n,'tcPr');const span=Number(val(local(pr,'gridSpan')));if(span>1&&span<30)td.colSpan=span;const fill=hex(attr(local(pr,'shd'),'fill'));if(fill)td.style.backgroundColor=fill;const w=Number(attr(local(pr,'tcW'),'w'));if(w>0&&w<30000&&attr(local(pr,'tcW'),'type')==='dxa')td.style.width=w/15+'px';parent.append(td);await render(td,n)}
else if(['hyperlink','sdt','sdtContent','customXml','ins','smartTag'].includes(n.localName))await render(parent,n);
}}
await render(page,local(d.documentElement,'body')||d.documentElement);
}
function colName(n){let s='';while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s}
function colNumber(s){return [...s].reduce((a,c)=>a*26+c.charCodeAt(0)-64,0)}
function refCell(v){const m=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(v||'');return m?[Number(m[2]),colNumber(m[1])]:null}
function sheetStyle(input,c,sty){const xf=sty.xfs[Number(c?.getAttribute('s')||0)];if(!xf)return;const font=sty.fonts[Number(xf.getAttribute('fontId')||0)],fill=sty.fills[Number(xf.getAttribute('fillId')||0)];if(font){if(local(font,'b'))input.style.fontWeight='bold';if(local(font,'i'))input.style.fontStyle='italic';const size=Number(local(font,'sz')?.getAttribute('val'));if(size>=6&&size<=48)input.style.fontSize=size+'pt';const f=safeFont(local(font,'name')?.getAttribute('val'));if(f)input.style.fontFamily=f;const color=hex(local(font,'color')?.getAttribute('rgb')?.slice(-6));if(color)input.style.color=color}const pattern=local(fill,'patternFill');const bg=pattern?.getAttribute('patternType')==='solid'?hex(local(pattern,'fgColor')?.getAttribute('rgb')?.slice(-6)):null;if(bg)input.style.backgroundColor=bg;const a=local(xf,'alignment')?.getAttribute('horizontal');if(['left','center','right'].includes(a))input.style.textAlign=a}
const CD_ALIAS={'SOMA':'SUM','MÉDIA':'AVERAGE','MEDIA':'AVERAGE','MÍNIMO':'MIN','MINIMO':'MIN','MÁXIMO':'MAX','MAXIMO':'MAX','CONT.NÚM':'COUNT','CONT.NUM':'COUNT','PRODUTO':'PRODUCT','ARRED':'ROUND','SE':'IF'};
const CD_FUNCS=new Set(['SUM','AVERAGE','MIN','MAX','COUNT','PRODUCT','ROUND','ABS','IF']);
function cdNormalize(raw){let s=String(raw).trim().replace(/^=/,'').toUpperCase();const localSyntax=s.includes(';')||Object.keys(CD_ALIAS).some(k=>new RegExp('(?:^|[^A-ZÀ-Ÿ.])'+k.replace('.','\\.')+'\\s*\\(').test(s))||!/[A-ZÀ-Ÿ.]+\s*\(/.test(s);if(localSyntax)s=s.replace(/(\d),(\d)/g,'$1.$2');s=s.replace(/;/g,',').replace(/[A-ZÀ-Ÿ.]+(?=\s*\()/g,n=>CD_ALIAS[n]||n);return s}
function cdParse(raw){const s=String(raw).trim().replace(/^=/,'').toUpperCase();if(!s||s.length>500)throw Error('#FÓRMULA!');const ts=[];const re=/\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|(\$?[A-Z]{1,3}\$?[1-9]\d{0,6})(?![A-Z0-9_.])|([A-Z][A-Z0-9_.]*)|(<=|>=|<>|[+\-*/^%(),:=<>]))/y;let p=0;while(p<s.length){if(!s.slice(p).trim())break;re.lastIndex=p;const m=re.exec(s);if(!m)throw Error('#NÃO SUPORTADA');const t=m[0].trim();ts.push(m[1]?['num',Number(t)]:m[2]?['ref',m[2].replace(/\$/g,'')]:m[3]?['fn',m[3]]:[t,t]);p=re.lastIndex;if(ts.length>300)throw Error('#LIMITE!')}let k=0;const peek=()=>ts[k]?.[0],take=()=>ts[k++],need=t=>{if(peek()!==t)throw Error('#FÓRMULA!');return take()};function primary(){const t=take();if(!t)throw Error('#FÓRMULA!');if(t[0]==='num')return ['n',t[1]];if(t[0]==='ref'){if(peek()===':'){take();return ['range',t[1],need('ref')[1]]}return ['ref',t[1]]}if(t[0]==='('){const x=expr();need(')');return x}if(t[0]==='fn'){if(!CD_FUNCS.has(t[1]))throw Error('#NÃO SUPORTADA');need('(');const a=[];if(peek()!==')'){do{a.push(expr());if(peek()!==',')break;take()}while(true)}need(')');return ['fn',t[1],a]}throw Error('#FÓRMULA!')}
function unary(){if(['+','-'].includes(peek()))return ['un',take()[0],unary()];let a=primary();while(peek()==='%'){take();a=['pct',a]}return a}
function pow(){let a=unary();while(peek()==='^'){take();a=['op','^',a,unary()]}return a}
function mul(){let a=pow();while(['*','/'].includes(peek()))a=['op',take()[0],a,pow()];return a}
function add(){let a=mul();while(['+','-'].includes(peek()))a=['op',take()[0],a,mul()];return a}
function expr(){let a=add();while(['=','<>','<','>','<=','>='].includes(peek()))a=['op',take()[0],a,add()];return a}
const ast=expr();if(k!==ts.length)throw Error('#FÓRMULA!');return ast}
function cdRef(v){const m=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(v);if(!m)throw Error('#REF!');const r=Number(m[2]),c=[...m[1]].reduce((a,b)=>a*26+b.charCodeAt(0)-64,0);if(r>1048576||c>16384)throw Error('#REF!');return [r,c]}
function cdCol(n){let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s}
function cdBounds(a,b){const [r,c]=cdRef(a),[r2,c2]=cdRef(b);const out=[Math.min(r,r2),Math.max(r,r2),Math.min(c,c2),Math.max(c,c2)];if((out[1]-out[0]+1)*(out[3]-out[2]+1)>1000)throw Error('#LIMITE!');return out}
function cdCalculator(read){const memo=new Map(),visiting=new Set();let work=0;const step=()=>{if(++work>50000)throw Error('#LIMITE!')};const finite=n=>{if(!Number.isFinite(n))throw Error('#NÚM!');return n};const num=v=>{if(v===null)return 0;if(typeof v==='boolean')return Number(v);if(typeof v!=='number'||!Number.isFinite(v))throw Error('#VALOR!');return v};function cell(key){step();cdRef(key);if(memo.has(key)){const v=memo.get(key);if(v instanceof Error)throw v;return v}if(visiting.has(key))throw Error('#CIRCULAR!');if(visiting.size>=40)throw Error('#LIMITE!');visiting.add(key);try{const raw=read(key);const out=raw&&typeof raw==='object'&&typeof raw.formula==='string'?scalar(evaluate(cdParse(raw.formula))):raw;memo.set(key,out);return out}catch(e){memo.set(key,e);throw e}finally{visiting.delete(key)}}
function scalar(v){if(Array.isArray(v))throw Error('#VALOR!');return v}
function evaluate(a){step();switch(a[0]){case 'n':return finite(a[1]);case 'ref':return cell(a[1]);case 'range':{const [r1,r2,c1,c2]=cdBounds(a[1],a[2]),out=[];for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++)out.push(cell(cdCol(c)+r));return out}case 'un':return finite((a[1]==='-'?-1:1)*num(scalar(evaluate(a[2]))));case 'pct':return num(scalar(evaluate(a[1])))/100;case 'op':{const l=scalar(evaluate(a[2])),r=scalar(evaluate(a[3])),op=a[1];if(['=','<>','<','>','<=','>='].includes(op)){const x=num(l),y=num(r);return op==='='?x===y:op==='<>'?x!==y:op==='<'?x<y:op==='>'?x>y:op==='<='?x<=y:x>=y}const x=num(l),y=num(r);if(op==='/'&&y===0)throw Error('#DIV/0!');return finite(op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:op==='/'?x/y:x**y)}case 'fn':{const name=a[1],args=a[2];if(name==='IF'){if(args.length!==3)throw Error('#FÓRMULA!');return scalar(evaluate(num(scalar(evaluate(args[0])))?args[1]:args[2]))}const evaluated=args.map(evaluate);if(name==='ABS'){if(evaluated.length!==1)throw Error('#FÓRMULA!');return Math.abs(num(scalar(evaluated[0])))}if(name==='ROUND'){if(evaluated.length!==2)throw Error('#FÓRMULA!');const v=num(scalar(evaluated[0])),p=num(scalar(evaluated[1]));if(!Number.isInteger(p)||Math.abs(p)>15)throw Error('#NÚM!');const scale=10**p;return finite(Math.sign(v)*Math.round(Math.abs(v)*scale+Number.EPSILON)/scale)}const vals=evaluated.flat().filter(v=>typeof v==='number'&&Number.isFinite(v));if(name==='COUNT')return vals.length;if(name==='AVERAGE'&&!vals.length)throw Error('#DIV/0!');if(name==='SUM'||name==='AVERAGE'){const s=finite(vals.reduce((a,b)=>a+b,0));return name==='AVERAGE'?s/vals.length:s}if(name==='PRODUCT')return vals.length?finite(vals.reduce((a,b)=>a*b,1)):0;if(name==='MIN'||name==='MAX')return vals.length?Math[name==='MIN'?'min':'max'](...vals):0;throw Error('#NÃO SUPORTADA')}default:throw Error('#FÓRMULA!')}}
return {cell,formula:s=>scalar(evaluate(cdParse(s)))}}

// Fórmulas compartilhadas OOXML: a célula mestre guarda a expressão; as demais guardam o índice si.
// Somente expressões aceitas pelo interpretador local são expandidas. O XML original permanece intacto.
function cdShiftShared(raw,origin,target){
 cdParse(raw);
 const [or,oc]=cdRef(origin),[tr,tc]=cdRef(target);
 return String(raw).replace(/(?<![A-Z0-9_.])(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})(?![A-Z0-9_.(])/gi,(all,ac,col,ar,row)=>{
  const [r,k]=cdRef(col.toUpperCase()+row),nr=ar?r:r+tr-or,nc=ac?k:k+tc-oc;
  if(nr<1||nr>1048576||nc<1||nc>16384)throw Error('#REF!');
  return ac+cdCol(nc)+ar+nr;
 });
}
function cdSharedIndex(cells){
 const masters=new Map();
 for(const [key,c] of cells){const f=local(c,'f');if(f?.getAttribute('t')!=='shared'||!f.textContent.trim())continue;
  const si=f.getAttribute('si');if(si===null||!/^\d+$/.test(si))continue;
  if(masters.has(si))masters.set(si,null);else masters.set(si,{key,raw:f.textContent,range:f.getAttribute('ref')});
 }
 return masters;
}
function cdFormulaAt(c,key,masters){
 const f=local(c,'f');if(!f)return null;
 const type=f.getAttribute('t')||'normal';
 if(type==='normal')return f.textContent;
 if(type!=='shared')throw Error('#NÃO SUPORTADA');
 const m=masters.get(f.getAttribute('si'));if(!m)throw Error('#FÓRMULA COMPARTILHADA!');
 if(f.textContent.trim())return f.textContent;
 const ends=String(m.range||'').split(':').map(v=>refCell(v.replace(/\$/g,'')));
 const cell=refCell(key);
 if(ends.length!==2||!ends.every(Boolean)||!cell||cell[0]<Math.min(ends[0][0],ends[1][0])||cell[0]>Math.max(ends[0][0],ends[1][0])||cell[1]<Math.min(ends[0][1],ends[1][1])||cell[1]>Math.max(ends[0][1],ends[1][1]))throw Error('#REF!');
 return cdShiftShared(m.raw,m.key,key);
}
function cdSheetDisplay(v,c,sty){
 if(v===null||v===undefined)return '';
 if(typeof v==='boolean')return v?'VERDADEIRO':'FALSO';
 if(typeof v!=='number'||!Number.isFinite(v))return String(v);
 const id=Number(sty.xfs[Number(c?.getAttribute('s')||0)]?.getAttribute('numFmtId')||0);
 const code=sty.numFmts?.get(id)||'';
 const currency=/R\$|BRL|\[\$R\$/i.test(code);
 const percent=[9,10].includes(id)||/%/.test(code);
 const decimals=code.match(/\.([0#]+)/)?.[1].length;
 const fixed=currency?Math.min(8,decimals??2):percent?Math.min(8,decimals??(id===9?0:2)):[2,4,40,44].includes(id)?2:[1,3].includes(id)?0:decimals;
 if(currency&&v===0&&/["\\]-|"-"/.test(code))return 'R$ –';
 if(currency)return v.toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:fixed,maximumFractionDigits:fixed});
 if(percent)return v.toLocaleString('pt-BR',{style:'percent',minimumFractionDigits:fixed,maximumFractionDigits:fixed});
 if(fixed!==undefined&&fixed<=8)return v.toLocaleString('pt-BR',{useGrouping:[3,4,40,44].includes(id)||/#,##/.test(code),minimumFractionDigits:fixed,maximumFractionDigits:fixed});
 return Number(v.toPrecision(15)).toLocaleString('pt-BR',{useGrouping:false,maximumFractionDigits:15});
}
function cdPrintBounds(raw){
 const p=String(raw||'').trim().toUpperCase().replace(/\$/g,'').split(':');
 if(p.length>2||!p[0])throw Error('Informe o intervalo, por exemplo A1:F273.');
 const [r,c]=cdRef(p[0]),[r2,c2]=cdRef(p[1]||p[0]);
 const b=[Math.min(r,r2),Math.max(r,r2),Math.min(c,c2),Math.max(c,c2)];
 if(b[1]-b[0]+1>3000||b[3]-b[2]+1>60||(b[1]-b[0]+1)*(b[3]-b[2]+1)>12000)throw Error('Intervalo muito grande para impressão local. Divida em partes.');
 return b;
}


/* Structural edits are deliberately limited to reference-safe workbooks. */
function cdColumnInterval(a,b,k,insert){
 if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>16384)throw Error('Intervalo de coluna inválido.');
 if(insert){if(b>=k&&b===16384)throw Error('A operação ultrapassaria a última coluna do Excel.');return [a>=k?a+1:a,b>=k?b+1:b]}
 if(a===k&&b===k)return null;
 return [a>k?a-1:a,b>=k?b-1:b]
}
function cdColumnRef(raw,k,insert){
 const ends=String(raw||'').split(':');if(ends.length>2)throw Error('Referência não suportada: '+raw);
 const a=refCell(ends[0]),b=refCell(ends[ends.length-1]);if(!a||!b||a[0]>b[0]||a[1]>b[1])throw Error('Referência não suportada: '+raw);
 const n=cdColumnInterval(a[1],b[1],k,insert);if(!n)return null;
 const first=colName(n[0])+a[0],last=colName(n[1])+b[0];return first===last?first:first+':'+last
}
function cdEditColumnXml(d,k,insert){
 if(!Number.isInteger(k)||k<1||k>16384)throw Error('Coluna inválida.');
 const root=d.documentElement,data=local(root,'sheetData');
 if(!data)throw Error('Planilha sem células.');
 const unsupported=['sheetProtection','protectedRanges','tableParts','autoFilter','sortState','dataValidations','hyperlinks','legacyDrawing','legacyDrawingHF','oleObjects','controls','extLst','pivotTableParts','customSheetViews','scenarios','colBreaks','pane','f','formula','formula1','formula2'];
 if(unsupported.some(n=>nodes(d,n).length)||nodes(d,'cfvo').some(x=>x.getAttribute('type')==='formula'))throw Error('Esta aba contém recursos ou referências avançadas. Edite a estrutura no Excel para preservá-los.');
 // All operations below apply to a detached clone, never the live sheet.
 for(const m of nodes(d,'mergeCell')){
  const old=m.getAttribute('ref'),ends=old.split(':').map(refCell);
  if(!insert&&ends[0]?.[1]===k&&ends[1]?.[1]>k)throw Error('A coluna inicia uma célula mesclada. Desfaça a mesclagem no Excel antes de excluir.');
  const next=cdColumnRef(old,k,insert);
  if(!next||!next.includes(':'))m.remove();else m.setAttribute('ref',next)
 }
 const merge=local(root,'mergeCells');if(merge){const count=nodes(merge,'mergeCell').length;if(count)merge.setAttribute('count',String(count));else merge.remove()}
 for(const cf of nodes(d,'conditionalFormatting')){
  const next=String(cf.getAttribute('sqref')||'').trim().split(/\s+/).map(r=>cdColumnRef(r,k,insert)).filter(Boolean);
  if(next.length)cf.setAttribute('sqref',next.join(' '));else cf.remove()
 }
 for(const c of nodes(d,'col')){
  const n=cdColumnInterval(Number(c.getAttribute('min')),Number(c.getAttribute('max')),k,insert);
  if(!n)c.remove();else{c.setAttribute('min',String(n[0]));c.setAttribute('max',String(n[1]))}
 }
 let maxR=1,maxC=1;
 for(const row of Array.from(data.children)){
  row.removeAttribute('spans');
  for(const c of Array.from(row.children)){
   if(c.localName!=='c')continue;
   const rc=refCell(c.getAttribute('r'));if(!rc)throw Error('Endereço de célula inválido.');
   const n=cdColumnInterval(rc[1],rc[1],k,insert);
   if(!n){c.remove();continue}
   c.setAttribute('r',colName(n[0])+rc[0]);maxR=Math.max(maxR,rc[0]);maxC=Math.max(maxC,n[0])
  }
 }
 const dim=local(root,'dimension');if(dim)dim.setAttribute('ref','A1:'+colName(maxC)+maxR);
 // Reset saved cursor references; the portal redraws the grid.
 for(const s of nodes(d,'selection')){s.setAttribute('activeCell','A1');s.setAttribute('sqref','A1');s.removeAttribute('activeCellId')}
 for(const s of nodes(d,'sheetView'))if(s.hasAttribute('topLeftCell'))s.setAttribute('topLeftCell','A1');
}
async function cdCheckColumnWorkbook(d,workbook){
 if(nodes(workbook,'definedName').length||nodes(workbook,'externalReference').length)throw Error('O arquivo possui nomes definidos ou vínculos externos. A edição estrutural precisa ser feita no Excel.');
 const files=Object.keys(zip.files).filter(p=>!zip.files[p].dir);
 if(files.some(p=>/^xl\/(?:tables|pivotTables|pivotCache|charts|externalLinks|slicers|queryTables|comments|threadedComments)\//i.test(p)||/^xl\/(?:calcChain\.xml|comments\d*\.xml)$/i.test(p)))throw Error('O arquivo contém objetos vinculados. Use o Excel para inserir ou excluir colunas com segurança.');
 for(const p of files.filter(p=>/^xl\/drawings\/[^/]+\.xml$/i.test(p))){
  const x=await xml(p);if(x.documentElement.children.length)throw Error('O arquivo contém imagens ou desenhos ancorados. Use o Excel para preservar as posições.');
 }
 for(const p of files.filter(p=>/^xl\/worksheets\/[^/]+\.xml$/i.test(p))){
  const x=p===part.path?d:await xml(p);
  if(['f','formula','formula1','formula2','extLst'].some(n=>nodes(x,n).length)||nodes(x,'cfvo').some(n=>n.getAttribute('type')==='formula'))throw Error('O arquivo contém fórmulas ou referências avançadas. A estrutura foi preservada; use o Excel para mover referências.');
 }
}


function cdMergeBounds(raw){
 const m=/^([A-Z]{1,3}[1-9]\d{0,6})(?::([A-Z]{1,3}[1-9]\d{0,6}))?$/.exec(String(raw).trim().toUpperCase());
 if(!m)throw Error('Informe um intervalo como A1:D1.');
 const a=refCell(m[1]),b=refCell(m[2]||m[1]);
 if(!a||!b||Math.max(a[0],b[0])>1048576||Math.max(a[1],b[1])>16384)throw Error('Intervalo inválido.');
 return [[Math.min(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.max(a[1],b[1])]]
}
function cdMergeAddress(m){return colName(m[0][1])+m[0][0]+':'+colName(m[1][1])+m[1][0]}
function cdMergeIntersects(a,b){return a[0][0]<=b[1][0]&&a[1][0]>=b[0][0]&&a[0][1]<=b[1][1]&&a[1][1]>=b[0][1]}
function cdMergeAt(merges,r,c){return merges.find(([a,b])=>r>=a[0]&&r<=b[0]&&c>=a[1]&&c<=b[1])}
function cdMergeClip(m,r1,r2,c1,c2){
 if(!m)return null;
 const [a,b]=m,x=[Math.max(a[0],r1),Math.max(a[1],c1)],y=[Math.min(b[0],r2),Math.min(b[1],c2)];
 return x[0]<=y[0]&&x[1]<=y[1]?[x,y]:null
}
function cdMergeHeaderRows(merges,a,b,l,h,wanted){
 let last=Math.min(b,a+Math.max(0,wanted)-1);
 if(last<a)return 0;
 // Never separate a vertically merged cell between thead and tbody.
 for(let changed=true;changed;){changed=false;for(const m of merges){const q=cdMergeClip(m,a,b,l,h);if(q&&q[0][0]<=last&&q[1][0]>last){last=q[1][0];changed=true}}}
 return last===b&&b-a+1>wanted?0:last-a+1
}

function sheetView(grid,d,shared,sty,workbook){
const data=local(d.documentElement,'sheetData');if(!data)throw Error('Planilha sem área de células.');const cells=new Map(),rows=new Map();let maxR=30,maxC=12;for(const row of Array.from(data.children)){const r=Number(row.getAttribute('r'));if(r>0)rows.set(r,row);for(const c of Array.from(row.children)){if(c.localName!=='c')continue;const key=c.getAttribute('r'),rc=refCell(key);if(!rc)continue;cells.set(key,c);maxR=Math.max(maxR,rc[0]);maxC=Math.max(maxC,rc[1])}}
const sharedMasters=cdSharedIndex(cells);
const widths=[];for(const c of nodes(d,'col')){const min=Number(c.getAttribute('min')),max=Number(c.getAttribute('max')),w=Number(c.getAttribute('width'));if(w>0&&w<150)widths.push({min,max,w:w*7+10})}
const merges=nodes(d,'mergeCell').map(x=>{try{return cdMergeBounds(x.getAttribute('ref'))}catch{return null}}).filter(Boolean);
let startR=1,startC=1,selected=null,visible=new Map();const bar=el('div');bar.className='cd-actions';const addr=el('strong','A1'),formula=el('input');formula.placeholder='Valor ou fórmula da célula';formula.style.flex='1';const prevR=btn('↑ 30 linhas',()=>{startR=Math.max(1,startR-30);draw()}),nextR=btn('↓ 30 linhas',()=>{startR=Math.min(1048547,startR+30);draw()}),prevC=btn('← 12 colunas',()=>{startC=Math.max(1,startC-12);draw()}),nextC=btn('12 colunas →',()=>{startC=Math.min(16373,startC+12);draw()});const jump=el('input');jump.placeholder='Ir para A1';jump.style.width='115px';const go=btn('Ir',()=>{const rc=refCell(jump.value.trim().toUpperCase());if(!rc||rc[0]>1048576||rc[1]>16384)return modalMsg('Endereço inválido.');startR=Math.min(1048547,rc[0]);startC=Math.min(16373,rc[1]);draw()});const range=el('span'),wrap=el('div');wrap.className='cd-sheet-scroll';bar.classList.add('cd-formula-bar');bar.append(addr,formula,cdIcon(btn('Aplicar',()=>{if(selected&&!selected.readOnly){selected.value=formula.value;selected.dispatchEvent(new Event('change'))}}),'apply','Aplicar fórmula ou valor'));formula.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(selected&&!selected.readOnly){selected.value=formula.value;selected.dispatchEvent(new Event('change'))}}};range.className='cd-range';jump.setAttribute('aria-label','Ir para célula');const resultLabel=el('span');resultLabel.className='cd-calc-result';bar.append(resultLabel);const picker=el('select');picker.setAttribute('aria-label','Funções rápidas de cálculo');const opts=[['','Funções rápidas'],['=SOMA(A1:A10)','Σ Soma'],['=A1-A2','Subtração'],['=A1*A2','Multiplicação'],['=A1/A2','Divisão'],['=MÉDIA(A1:A10)','Média'],['=MÍNIMO(A1:A10)','Mínimo'],['=MÁXIMO(A1:A10)','Máximo'],['=CONT.NÚM(A1:A10)','Contagem numérica'],['=PRODUTO(A1:A10)','Produto'],['=ARRED(A1;2)','Arredondar'],['=ABS(A1)','Valor absoluto'],['=SE(A1>0;1;0)','Condição SE'],['=A1*10%','Porcentagem']];for(const [v,n] of opts){const o=el('option',n);o.value=v;picker.append(o)}picker.onchange=()=>{if(!selected||selected.readOnly){modalMsg('Selecione uma célula editável primeiro.');picker.value='';return}formula.value=picker.value;picker.value='';formula.focus();formula.select();modalMsg('Ajuste as referências da fórmula e clique em Aplicar.')};const help=el('span','Fórmulas em PT-BR ou inglês • use ; para separar argumentos em português.');help.className='cd-help';$('cdPartTools').append(cdGroup('formula','Funções rápidas',picker,help),cdIcon(btn('Recalcular',()=>{refresh();modalMsg('Resultados compatíveis recalculados localmente.')}),'calc','Recalcular'),cdIcon(btn('Preencher sequência',()=>sequenceFill()),'sequence','Preencher sequência'),cdIcon(prevR,'up','Voltar 30 linhas'),cdIcon(nextR,'down','Avançar 30 linhas'),cdIcon(prevC,'left','Voltar 12 colunas'),cdIcon(nextC,'right','Avançar 12 colunas'),cdGroup('jump','Ir para célula',jump,cdIcon(go,'apply','Ir para célula')));
const printTools=el('div');printTools.className='cd-actions';printTools.style.margin='4px 0';
const orientation=el('select');orientation.setAttribute('aria-label','Orientação da impressão');
for(const [v,t] of [['portrait','A4 Retrato (em pé)'],['landscape','A4 Paisagem (deitada)']]){const o=el('option',t);o.value=v;orientation.append(o)}orientation.value='landscape';
const headerCount=el('select');headerCount.setAttribute('aria-label','Linhas de cabeçalho a repetir');for(const [v,t] of [['auto','Cabeçalho automático'],['0','Não repetir cabeçalho'],['1','Repetir 1 linha'],['2','Repetir 2 linhas'],['3','Repetir 3 linhas']]){const o=el('option',t);o.value=v;headerCount.append(o)}
const printBtn=btn('Imprimir / prévia A4',()=>printSheet());printTools.append(orientation,headerCount,printBtn);grid.append(bar,printTools,range,wrap);

let selectedColumn=0;
const columnTools=el('div');columnTools.className='cd-actions';columnTools.style.cssText='gap:6px;flex-wrap:wrap;align-items:center;margin:5px 0';
const colLabel=el('strong','Selecione a letra de uma coluna');
const colInput=el('input');colInput.placeholder='Coluna (ex.: C)';colInput.style.width='100px';colInput.setAttribute('aria-label','Coluna para editar');
function chooseColumn(k){selectedColumn=k;colInput.value=colName(k);colLabel.textContent='Coluna '+colName(k);for(const b of wrap.querySelectorAll('thead button[data-col]')){const on=Number(b.dataset.col)===k;b.setAttribute('aria-pressed',String(on));b.style.background=on?'#ddd3f5':'transparent'}}
function getColumn(){const key=colInput.value.trim().toUpperCase();if(!/^[A-Z]{1,3}$/.test(key))throw Error('Selecione a letra da coluna.');const k=colNumber(key);if(k<1||k>16384)throw Error('Coluna inválida.');chooseColumn(k);return k}
async function structure(insert){
 if(busy)return;
 try{
  document.activeElement?.blur();
  const k=getColumn(),label=colName(k);
  if(!confirm((insert?'Inserir uma coluna vazia antes de ':'Excluir toda a coluna ')+label+'? As colunas à direita serão deslocadas. O original permanece disponível.'))return;
  setBusy(true);
  await cdCheckColumnWorkbook(d,workbook);
  const clone=d.cloneNode(true);cdEditColumnXml(clone,k,insert);
  part.doc=clone;dirty=true;
  grid.replaceChildren();$('cdPartTools').replaceChildren();sheetView(grid,clone,shared,sty,workbook);
  modalMsg(insert?'Coluna inserida. Salve para concluir.':'Coluna excluída. Salve para concluir.');
 }catch(e){modalMsg(String(e.message||e))}finally{setBusy(false)}
}
function clearColumn(){
 if(busy)return;
 try{
  document.activeElement?.blur();
  if(nodes(d,'sheetProtection').length||nodes(d,'protectedRanges').length)throw Error('Planilha protegida.');
  const k=getColumn(),label=colName(k),raw=prompt('Limpar a coluna '+label+' a partir de qual linha? A linha informada e todas as seguintes serão limpas. Para manter o cabeçalho na linha 2, digite 3.','3');
  if(raw===null)return;
  const first=Number(raw);if(!/^[1-9]\d*$/.test(raw.trim())||first>1048576)throw Error('Linha inválida.');
  const targets=[...cells].filter(([key,c])=>{const rc=refCell(key);return rc&&rc[1]===k&&rc[0]>=first&&['v','is','f'].some(n=>local(c,n))});
  if(targets.some(([key,c])=>!allowed(c)||coveredCell(refCell(key)[0],k)||merges.some(([a,b])=>a[0]===refCell(key)[0]&&a[1]===k)))throw Error('O intervalo contém células especiais ou títulos mesclados. Nada foi apagado.');
  if(!targets.length){modalMsg('O intervalo já está vazio.');return}
  if(!confirm('Limpar '+targets.length+' célula(s) da coluna '+label+' a partir da linha '+first+'? A coluna e sua formatação serão mantidas.'))return;
  for(const [key,c] of targets)for(const child of Array.from(c.children)){if(['v','is','f'].includes(child.localName))child.remove()}
  for(const [key,c] of targets)c.removeAttribute('t');
  const calc=local(workbook.documentElement,'calcPr');if(calc){calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1')}
  dirty=true;draw();chooseColumn(k);modalMsg('Conteúdo limpo. Salve para concluir.');
 }catch(e){modalMsg(String(e.message||e))}
}
columnTools.append(colLabel,colInput,btn('Inserir coluna',()=>structure(true)),btn('Excluir coluna',()=>structure(false)),btn('Limpar coluna',clearColumn));

grid.insertBefore(columnTools,range);
const mergeTools=el('div');mergeTools.className='cd-actions';mergeTools.style.cssText='gap:6px;flex-wrap:wrap;align-items:center;margin:5px 0';
const mergeRange=el('input');mergeRange.placeholder='Ex.: A1:D1';mergeRange.setAttribute('aria-label','Intervalo de células para mesclar');mergeRange.style.width='145px';
function mergeAction(remove){
 try{
  if(busy)return;
  document.activeElement?.blur();
  if(nodes(d,'sheetProtection').length||nodes(d,'protectedRanges').length)throw Error('Planilha protegida.');
  const wanted=cdMergeBounds(mergeRange.value||addr.textContent),[a,b]=wanted;
  const hits=merges.filter(m=>cdMergeIntersects(m,wanted));
  if(remove){
   if(hits.length!==1)throw Error('Informe uma célula ou intervalo dentro de uma única mesclagem.');
   const target=hits[0],name=cdMergeAddress(target);
   if(!confirm('Desmesclar '+name+'? O conteúdo da célula principal será preservado.'))return;
   const root=local(d.documentElement,'mergeCells');
   const item=nodes(root,'mergeCell').find(x=>cdMergeAddress(cdMergeBounds(x.getAttribute('ref')))===name);
   if(!item)throw Error('Mesclagem não localizada.');
   item.remove();merges.splice(merges.indexOf(target),1);
   if(merges.length)root.setAttribute('count',String(merges.length));else root.remove();
  }else{
   if(a[0]===b[0]&&a[1]===b[1])throw Error('Selecione pelo menos duas células, por exemplo A1:D1.');
   if((b[0]-a[0]+1)*(b[1]-a[1]+1)>10000)throw Error('Selecione até 10.000 células.');
   if(hits.length){if(hits.length===1&&cdMergeAddress(hits[0])===cdMergeAddress(wanted)){modalMsg('Este intervalo já está mesclado.');return}throw Error('O intervalo cruza uma mesclagem existente. Desmescle primeiro.')}
   if(nodes(d,'tableParts').length||nodes(d,'autoFilter').length||nodes(d,'dataValidations').length||nodes(d,'pivotTableParts').length)throw Error('A aba contém tabela, filtro ou validação. Use o Excel para alterar mesclagens.');
   for(const [key,c] of cells){const rc=refCell(key);if(!rc||rc[0]<a[0]||rc[0]>b[0]||rc[1]<a[1]||rc[1]>b[1])continue;
    if(!allowed(c))throw Error('Há uma célula especial no intervalo.');
    if((rc[0]!==a[0]||rc[1]!==a[1])&&(local(c,'f')||local(c,'is')||local(c,'v')?.textContent))throw Error('Há conteúdo em '+key+'. Limpe as outras células antes de mesclar, para não perder dados.');
   }
   let root=local(d.documentElement,'mergeCells');
   if(!root){root=d.createElementNS(data.namespaceURI,'mergeCells');const after=Array.from(d.documentElement.children).find(x=>['phoneticPr','conditionalFormatting','dataValidations','hyperlinks','printOptions','pageMargins','pageSetup','headerFooter','rowBreaks','colBreaks','customProperties','cellWatches','ignoredErrors','smartTags','drawing','legacyDrawing','legacyDrawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst'].includes(x.localName));d.documentElement.insertBefore(root,after||null)}
   addXml(root,'mergeCell').setAttribute('ref',cdMergeAddress(wanted));merges.push(wanted);root.setAttribute('count',String(merges.length));
   maxR=Math.max(maxR,b[0]);maxC=Math.max(maxC,b[1]);const dim=local(d.documentElement,'dimension');if(dim)dim.setAttribute('ref','A1:'+colName(maxC)+maxR);
  }
  dirty=true;draw();mergeRange.value=cdMergeAddress(wanted);modalMsg(remove?'Células desmescladas. Salve para concluir.':'Células mescladas. Salve para concluir.');
 }catch(e){modalMsg(String(e.message||e))}
}
mergeTools.append(el('strong','Mesclagem'),mergeRange,btn('Mesclar células',()=>mergeAction(false)),btn('Desmesclar',()=>mergeAction(true)),el('span','Digite A1:D1 ou selecione a primeira e use Shift na última.'));
grid.insertBefore(mergeTools,range);

if(window.produtosPainelConsultaV539)$('cdPartTools').append(cdGroup('jump','Consultar produto',window.produtosPainelConsultaV539({getCode:()=>selected?value(cells.get(addr.textContent)): '',onPick:(p,q,mode)=>{const rc=refCell(addr.textContent);if(mode!=='codigo'||!selected||!rc||String(value(cells.get(addr.textContent))).trim()!==q||p.codigo!==q){modalMsg('Selecione a célula com o código e consulte novamente por código exato.');return}const [r,k]=rc, target=colName(k+1)+r;if(k>=16384||coveredCell(r,k+1)||!allowed(cells.get(target))||!p.descricao||p.descricao.startsWith('=')){modalMsg('A célula à direita não pode receber a descrição.');return}if(value(cells.get(target))&&!confirm('Substituir o conteúdo de '+target+' pela descrição consultada?'))return;writeCell(r,k+1,{value:p.descricao,readOnly:false});refresh();modalMsg('Descrição inserida em '+target+'. Salve o documento para concluir.')}})));
function sequenceFill(){const raw=prompt('Intervalo em uma coluna (até 200 células), exemplo A1:A20:');if(raw===null)return;const m=/^([A-Z]{1,3}[1-9]\\d{0,6}):([A-Z]{1,3}[1-9]\\d{0,6})$/.exec(raw.trim().toUpperCase());if(!m){modalMsg('Intervalo inválido.');return}let bounds;try{bounds=cdBounds(m[1],m[2])}catch(e){modalMsg(e.message);return}const [r1,r2,c1,c2]=bounds;if(c1!==c2||r2-r1+1>200){modalMsg('Selecione uma coluna, até 200 células.');return}const initial=prompt('Valor inicial:', '1'),inc=prompt('Incremento:', '1');if(initial===null||inc===null)return;const a=Number(initial.trim().replace(',','.')),b=Number(inc.trim().replace(',','.'));if(!initial.trim()||!inc.trim()||!Number.isFinite(a)||!Number.isFinite(b)||!Number.isFinite(a+(r2-r1)*b)){modalMsg('Números inválidos.');return}for(let r=r1;r<=r2;r++){if(coveredCell(r,c1)||!allowed(cells.get(colName(c1)+r))){modalMsg('O intervalo contém células protegidas pelo editor.');return}}if(!confirm('Preencher '+m[0]+' e substituir valores ou fórmulas existentes nesse intervalo?'))return;for(let r=r1;r<=r2;r++)writeCell(r,c1,{value:String(Number((a+(r-r1)*b).toPrecision(15))),readOnly:false});refresh();modalMsg('Sequência preenchida. Salve as alterações quando concluir.');}
function value(c){if(!c)return '';const f=local(c,'f'),v=local(c,'v'),t=c.getAttribute('t')||'n';let expression; if(f){try{expression=cdFormulaAt(c,c.getAttribute('r'),sharedMasters)}catch{expression=f.textContent||'[fórmula compartilhada ou especial]'}}return f?'='+expression:t==='s'?shared[Number(v?.textContent)]??'':t==='inlineStr'?nodes(c,'t').map(x=>x.textContent).join(''):v?.textContent||''}
function readCell(key){const c=cells.get(key);if(!c)return null;const f=local(c,'f'),v=local(c,'v'),t=c.getAttribute('t')||'n';if(f)return {formula:cdFormulaAt(c,key,sharedMasters)};if(t==='e')throw Error(v?.textContent||'#ERRO!');if(t==='b')return v?.textContent==='1';if(t==='n'&&v&&v.textContent!==''&&Number.isFinite(Number(v.textContent)))return Number(v.textContent);const text=value(c);return text===''?null:text}
function refresh(){const calc=cdCalculator(readCell);for(const [key,input] of visible){const c=cells.get(key),f=local(c,'f');if(!f){if(document.activeElement!==input){try{input.value=cdSheetDisplay(readCell(key),c,sty)}catch{input.value=value(c)}}continue}let result;try{const v=calc.cell(key);result=cdSheetDisplay(v,c,sty)}catch(e){result=e.message.startsWith('#')?e.message:'#ERRO!'}input.title='Fórmula: '+value(c)+' | Resultado: '+result;if(document.activeElement!==input)input.value=result;if(input===selected)resultLabel.textContent='Resultado: '+result}}

// Imprime a área real da planilha, não apenas a janela de 30 linhas.
function printSheet(){
 try{
  document.activeElement?.blur();
  const used=[...cells].filter(([k,c])=>local(c,'f')||local(c,'v')?.textContent||local(c,'is'));
  if(!used.length)throw Error('Planilha sem dados para imprimir.');
  let r1=1048576,r2=1,c1=16384,c2=1;
  for(const [k] of used){const [r,col]=cdRef(k);r1=Math.min(r1,r);r2=Math.max(r2,r);c1=Math.min(c1,col);c2=Math.max(c2,col)}
  for(const [a,b] of merges){const c=cells.get(colName(a[1])+a[0]);if(c&&(local(c,'f')||local(c,'v')?.textContent||local(c,'is'))){r1=Math.min(r1,a[0]);r2=Math.max(r2,b[0]);c1=Math.min(c1,a[1]);c2=Math.max(c2,b[1])}}
  const raw=prompt('Área de impressão (ex.: A1:D303). Todas as colunas escolhidas serão ajustadas à largura da folha A4.',cdCol(c1)+r1+':'+cdCol(c2)+r2);
  if(raw===null)return;
  const [a,b,l,h]=cdPrintBounds(raw),calc=cdCalculator(readCell),result=[];let errors=0;
  const clipped=merges.map(m=>({m,q:cdMergeClip(m,a,b,l,h)})).filter(x=>x.q);
  for(let r=a;r<=b;r++){const line=[];for(let k=l;k<=h;k++){
   const hit=clipped.find(({q})=>r>=q[0][0]&&r<=q[1][0]&&k>=q[0][1]&&k<=q[1][1]);
   if(hit&&(r!==hit.q[0][0]||k!==hit.q[0][1]))continue;
   const key=hit?colName(hit.m[0][1])+hit.m[0][0]:cdCol(k)+r,c=cells.get(key);let val='';
   try{val=cdSheetDisplay(calc.cell(key),c,sty)}catch(e){val=String(e.message||'#ERRO!');errors++}
   line.push({c,val,r,k,rows:hit?hit.q[1][0]-hit.q[0][0]+1:1,cols:hit?hit.q[1][1]-hit.q[0][1]+1:1,merged:!!hit})
  }result.push(line)}
  if(errors&&!confirm(errors+' célula(s) não puderam ser calculadas. A impressão mostrará os erros, nunca valores inventados. Continuar mesmo assim?'))return;
  const p=window.open('','_blank');if(!p)throw Error('Permita janelas pop-up para abrir a impressão.');p.opener=null;
  const doc=p.document,make=(tag,txt)=>{const n=doc.createElement(tag);if(txt!==undefined)n.textContent=txt;return n};
  const css=make('style');doc.head.append(css);
  const tools=make('div');tools.className='tools';const title=make('b');const action=make('button','Imprimir / salvar PDF');action.onclick=()=>p.print();
  const orient=make('select');orient.setAttribute('aria-label','Orientação A4');for(const [v,t] of [['portrait','A4 Retrato (em pé)'],['landscape','A4 Paisagem (deitada)']]){const o=make('option',t);o.value=v;orient.append(o)}orient.value=orientation.value;
  const info=make('p','Todas as colunas se ajustam à largura. As linhas continuam nas próximas páginas. Na janela de impressão, use A4, a orientação selecionada, escala padrão e desative os cabeçalhos e rodapés do navegador.');
  tools.append(title,orient,action,info);if(errors)tools.append(make('p','Atenção: '+errors+' célula(s) contêm erro de cálculo.'));
  const table=make('table'),cols=make('colgroup');const w=[];for(let k=l;k<=h;k++)w.push(widths.find(x=>k>=x.min&&k<=x.max)?.w||112);const total=w.reduce((x,y)=>x+y,0);for(const v of w){const col=make('col');col.style.width=(100*v/total)+'%';cols.append(col)}table.append(cols);
  const auto=clipped.some(({q})=>q[0][0]===a&&q[1][0]===a&&q[0][1]===l&&q[1][1]===h)&&b>a?2:1;
  const repeat=cdMergeHeaderRows(merges,a,b,l,h,headerCount.value==='auto'?auto:Number(headerCount.value));
  const head=make('thead'),body=make('tbody');
  for(let i=0;i<result.length;i++){const tr=make('tr');for(const x of result[i]){const td=make(i<repeat?'th':'td',x.val);if(x.cols>1)td.colSpan=x.cols;if(x.rows>1)td.rowSpan=x.rows;sheetStyle(td,x.c,sty);const pt=parseFloat(td.style.fontSize);if(pt>14)td.style.fontSize='14pt';if(x.merged&&x.cols>1)td.style.textAlign='center';if(!td.style.textAlign&&x.c&&['n','b'].includes(x.c.getAttribute('t')||'n')&&!local(x.c,'is'))td.style.textAlign='right';tr.append(td)}(i<repeat?head:body).append(tr)}
  if(repeat)table.append(head);table.append(body);doc.body.append(tools,table);
  function setOrientation(){
   const mode=orient.value==='portrait'?'portrait':'landscape',name=mode==='portrait'?'retrato':'paisagem',pageWidth=mode==='portrait'?194:281;
   const base=Math.max(7,Math.min(10,10*(pageWidth*96/25.4)/total));
   doc.title=(current?.nome||'Planilha')+' — A4 '+name;title.textContent=doc.title+' | '+raw.toUpperCase()+' ';
   css.textContent='@page{size:A4 '+mode+';margin:8mm}*{box-sizing:border-box}body{font:'+base+'pt Arial,sans-serif;color:#111;margin:0}table{border-collapse:collapse;width:100%;max-width:100%;table-layout:fixed}td,th{border:1px solid #555;padding:2px 3px;overflow-wrap:anywhere;white-space:normal;vertical-align:middle;font-weight:normal;text-align:left}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}th{font-weight:bold}.tools{padding:12px;background:#f2effb;margin-bottom:10px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}.tools p{flex-basis:100%;margin:3px 0}.tools button,.tools select{padding:8px 12px;cursor:pointer}@media screen{table{width:'+pageWidth+'mm;max-width:100%;margin:0 auto}}@media print{.tools{display:none}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
   for(const td of table.querySelectorAll('td,th')){const original=td.dataset.originalFont===undefined?(parseFloat(td.style.fontSize)||0):Number(td.dataset.originalFont);td.dataset.originalFont=String(original);if(original)td.style.fontSize=Math.max(7,Math.min(td.colSpan>1?14:10,original*(base/10)))+'pt'}
  }
  orient.onchange=setOrientation;setOrientation();p.focus();
  modalMsg('Prévia A4 aberta. Escolha retrato ou paisagem. Nenhuma alteração no arquivo original.');
 }catch(e){modalMsg('Impressão: '+String(e.message||e))}
}

function coveredCell(r,c){return merges.some(([a,b])=>r>=a[0]&&r<=b[0]&&c>=a[1]&&c<=b[1]&&(r!==a[0]||c!==a[1]))}
function allowed(c){if(!c)return true;const f=local(c,'f'),t=c.getAttribute('t')||'n';return !c.hasAttribute('cm')&&!c.hasAttribute('vm')&&['n','s','inlineStr','str','b'].includes(t)&&(!f||((!f.getAttribute('t')||f.getAttribute('t')==='normal')&&!f.hasAttribute('ref')))}
function writeCell(r,k,input){const key=colName(k)+r;let c=cells.get(key);if(!allowed(c)||input.readOnly)return;let text=input.value;if(text===value(c))return;if(text.startsWith('=')){try{text='='+cdNormalize(text);cdParse(text)}catch(e){modalMsg('Fórmula não gravada: '+e.message+'. Confira as funções aceitas.');input.value=value(c);return}}let row=rows.get(r);if(!row){row=d.createElementNS(data.namespaceURI,'row');row.setAttribute('r',r);const after=Array.from(data.children).find(x=>Number(x.getAttribute('r'))>r);data.insertBefore(row,after||null);rows.set(r,row)}if(!c){c=d.createElementNS(data.namespaceURI,'c');c.setAttribute('r',key);const after=Array.from(row.children).find(x=>{const rc=refCell(x.getAttribute('r'));return rc&&rc[1]>k});row.insertBefore(c,after||null);cells.set(key,c)}for(const child of Array.from(c.children))if(['v','is','f'].includes(child.localName))child.remove();c.removeAttribute('t');if(text.startsWith('=')&&text.length>1){const f=addXml(c,'f');f.textContent=text.slice(1)}else if(/^-?(?:\d+|\d*[.,]\d+)(?:[eE][+-]?\d+)?$/.test(text)&&!/^0\d/.test(text)){c.setAttribute('t','n');addXml(c,'v').textContent=text.replace(',','.')}else if(text!==''){c.setAttribute('t','inlineStr');const is=addXml(c,'is'),t=addXml(is,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=text}let calc=local(workbook.documentElement,'calcPr');if(!calc){calc=workbook.createElementNS(workbook.documentElement.namespaceURI,'calcPr');const after=Array.from(workbook.documentElement.children).find(x=>['oleSize','customWorkbookViews','pivotCaches','smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst'].includes(x.localName));workbook.documentElement.insertBefore(calc,after||null)}if(calc){calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');calc.setAttribute('calcMode','auto')}const dim=local(d.documentElement,'dimension');maxR=Math.max(maxR,r);maxC=Math.max(maxC,k);if(dim)dim.setAttribute('ref','A1:'+colName(maxC)+maxR);dirty=true;if(selected===input)formula.value=text}
function draw(){selected=null;formula.value='';addr.textContent='—';resultLabel.textContent='';visible=new Map();wrap.replaceChildren();const table=el('table');table.className='cd-sheet';const cg=el('colgroup'),numCol=el('col');numCol.style.width='46px';cg.append(numCol);for(let k=startC;k<startC+12;k++){const col=el('col');col.style.width=(widths.find(x=>k>=x.min&&k<=x.max)?.w||112)+'px';cg.append(col)}table.append(cg);const head=el('thead'),hr=el('tr');hr.append(el('th',''));for(let c=startC;c<startC+12;c++){const th=el('th'),b=btn(colName(c),()=>chooseColumn(c));b.dataset.col=String(c);b.setAttribute('aria-label','Selecionar coluna '+colName(c));b.setAttribute('aria-pressed',String(c===selectedColumn));b.style.cssText='padding:2px 8px;background:'+(c===selectedColumn?'#ddd3f5':'transparent')+';color:inherit;border:0;cursor:pointer;box-shadow:none';th.append(b);hr.append(th)}head.append(hr);table.append(head);const tbody=el('tbody');for(let r=startR;r<startR+30;r++){const tr=el('tr');tr.append(el('th',String(r)));for(let c=startC;c<startC+12;c++){const merge=cdMergeAt(merges,r,c),clip=cdMergeClip(merge,startR,startR+29,startC,startC+11);if(clip&&(r!==clip[0][0]||c!==clip[0][1]))continue;const rr=merge?merge[0][0]:r,cc=merge?merge[0][1]:c,key=colName(cc)+rr,node=cells.get(key),td=el('td'),i=el('input');if(clip){td.colSpan=clip[1][1]-clip[0][1]+1;td.rowSpan=clip[1][0]-clip[0][0]+1;}i.type='text';i.value=value(node);i.setAttribute('aria-label',key);const covered=!!merge&&(rr!==r||cc!==c);i.readOnly=covered||!allowed(node);if(i.readOnly)i.title='Célula especial ou mesclada — preservada';let w=0;for(let k=c;k<c+(clip?td.colSpan:1);k++)w+=widths.find(x=>k>=x.min&&k<=x.max)?.w||112;i.style.width=w+'px';if(clip&&td.rowSpan>1)i.style.height=(29*td.rowSpan)+'px';sheetStyle(i,node,sty);if(clip&&td.colSpan>1)i.style.textAlign='center';visible.set(key,i);i.onfocus=()=>{selected=i;chooseColumn(cc);addr.textContent=key;if(merge)mergeRange.value=cdMergeAddress(merge);else if(!mergeRange.value||!mergeRange.value.includes(':'))mergeRange.value=key;i.value=value(cells.get(key));formula.value=i.value;formula.readOnly=i.readOnly;resultLabel.textContent='';refresh()};i.onmousedown=e=>{if(e.shiftKey){e.preventDefault();try{const anchor=cdMergeBounds(mergeRange.value||addr.textContent)[0];mergeRange.value=cdMergeAddress(cdMergeBounds(colName(anchor[1])+anchor[0]+':'+key));modalMsg('Intervalo selecionado: '+mergeRange.value)}catch{mergeRange.value=key}}else mergeRange.value=merge?cdMergeAddress(merge):key};i.oninput=()=>{if(selected===i)formula.value=i.value};i.onchange=()=>{writeCell(rr,cc,i);refresh()};i.onblur=()=>refresh();i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();i.blur();const next=visible.get(colName(cc)+(merge?merge[1][0]+1:rr+1));next?.focus()}};td.append(i);tr.append(td)}tbody.append(tr)}table.append(tbody);wrap.append(table);range.textContent='Linhas '+startR+'–'+(startR+29)+' | '+colName(startC)+'–'+colName(startC+11)+' | Área: '+colName(maxC)+maxR;refresh()}draw()
}
async function slideView(grid,path,d){const page=el('div');page.className='cd-slide-page';grid.append(page);const rels=await relationships(path);const pres=await xml('ppt/presentation.xml');const sz=nodes(pres,'sldSz')[0];const cx=Number(sz?.getAttribute('cx'))||12192000,cy=Number(sz?.getAttribute('cy'))||6858000;page.style.aspectRatio=cx+'/'+cy;
for(const sp of nodes(d,'spTree')[0]?.children||[]){if(!['sp','pic'].includes(sp.localName))continue;const xf=nodes(sp,'xfrm')[0],off=local(xf,'off'),ext=local(xf,'ext');const x=Number(off?.getAttribute('x')||0),y=Number(off?.getAttribute('y')||0),w=Number(ext?.getAttribute('cx')||cx/2),h=Number(ext?.getAttribute('cy')||cy/5);const holder=el('div');holder.className='cd-slide-shape';holder.style.cssText='left:'+100*x/cx+'%;top:'+100*y/cy+'%;width:'+100*w/cx+'%;height:'+100*h/cy+'%';if(sp.localName==='pic'){const b=nodes(sp,'blip')[0],src=await raster(rels.get(b?.getAttributeNS(REL,'embed')));if(src){const img=el('img');img.src=src;img.style.cssText='width:100%;height:100%;object-fit:contain';holder.append(img)}}else{for(const p of nodes(sp,'p').filter(x=>x.namespaceURI===A)){const pe=el('p');pe.style.margin='0 0 5px';const al=local(p,'pPr')?.getAttribute('algn');if(al==='ctr')pe.style.textAlign='center';else if(al==='r')pe.style.textAlign='right';for(const t of nodes(p,'t').filter(x=>x.namespaceURI===A)){const s=el('span',t.textContent),rp=local(t.parentNode,'rPr');const size=Number(rp?.getAttribute('sz'));if(size>0&&size<10000)s.style.fontSize=Math.max(8,size/100*0.85)+'pt';if(rp?.getAttribute('b')==='1')s.style.fontWeight='bold';if(rp?.getAttribute('i')==='1')s.style.fontStyle='italic';const color=hex(nodes(rp||t,'srgbClr')[0]?.getAttribute('val'));if(color)s.style.color=color;setPlainEdit(s,t);pe.append(s)}holder.append(pe)}}page.append(holder)}}
async function office(box,type){
zipCheck(bytes);const J=await lib();zip=await J.loadAsync(bytes);const root=type==='docx'?'word/document.xml':type==='xlsx'?'xl/workbook.xml':'ppt/presentation.xml';if(!zip.file(root))throw Error('Formato Office incorreto.');if(Object.keys(zip.files).some(p=>/vbaProject|_xmlsignatures/i.test(p)))throw Error('Arquivo com macro ou assinatura: somente download.');
const nav=el('select'),grid=el('div');const tool=$('cdOfficeTools');tool.replaceChildren();nav.setAttribute('aria-label','Parte do documento');let paths=[],styles=new Map(),shared=[],sty={xfs:[],fonts:[],fills:[],numFmts:new Map()},workbook=null,active=null;
if(type==='docx'){paths=Object.keys(zip.files).filter(p=>/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(p)).sort((a,b)=>a==='word/document.xml'?-1:b==='word/document.xml'?1:a.localeCompare(b)).map(p=>[p,p.includes('document.xml')?'Documento':p.includes('header')?'Cabeçalho '+p.match(/\d+/)[0]:'Rodapé '+p.match(/\d+/)[0]]);if(zip.file('word/styles.xml')){const st=await xml('word/styles.xml');styles=new Map(nodes(st,'style').map(s=>[attr(s,'styleId'),s]))}box.append(el('p','Word • Edite diretamente os textos na página. Prévia aproximada: fontes, tabelas, alinhamento e imagens compatíveis. Cabeçalhos e rodapés em abas separadas. Não substitui o Word completo.'));const apply=(name,v)=>{if(!active)return;const r=active.n.parentNode;if(r.localName!=='r')return;const pr=getProps(r,'rPr');wordProp(pr,name,v);wordRunStyle(active.s,pr);dirty=true};for(const [label,name,on] of [['Negrito','b','1'],['Itálico','i','1'],['Sublinhado','u','single']])tool.append(cdIcon(btn(label,()=>{if(!active)return;const n=local(local(active.n.parentNode,'rPr'),name);apply(name,n&&!['0','false','off','none'].includes(val(n))?(name==='u'?'none':'0'):on)}),{b:'bold',i:'italic',u:'underline'}[name],label));const size=el('input');size.type='number';size.min='6';size.max='72';size.value='12';size.style.width='65px';size.title='Tamanho da fonte';size.setAttribute('aria-label','Tamanho da fonte');tool.append(cdGroup('size','Tamanho da fonte',size,cdIcon(btn('Aplicar tamanho',()=>{const v=Number(size.value);if(v>=6&&v<=72)apply('sz',Math.round(v*2))}),'apply','Aplicar tamanho')));const color=el('input');color.type='color';color.setAttribute('aria-label','Cor do texto');tool.append(cdGroup('color','Cor do texto',color,cdIcon(btn('Aplicar cor',()=>apply('color',color.value.slice(1).toUpperCase())),'apply','Aplicar cor')));}
else if(type==='xlsx'){workbook=await xml(root);const rels=await relationships(root);paths=nodes(workbook,'sheet').map(s=>[rels.get(s.getAttributeNS(REL,'id')),s.getAttribute('name')]).filter(([p])=>p&&zip.file(p));if(zip.file('xl/sharedStrings.xml'))shared=nodes(await xml('xl/sharedStrings.xml'),'si').map(si=>nodes(si,'t').map(n=>n.textContent).join(''));if(zip.file('xl/styles.xml')){const d=await xml('xl/styles.xml');sty={xfs:Array.from(nodes(d,'cellXfs')[0]?.children||[]),fonts:Array.from(nodes(d,'fonts')[0]?.children||[]),fills:Array.from(nodes(d,'fills')[0]?.children||[]),numFmts:new Map(nodes(d,'numFmt').map(n=>[Number(n.getAttribute('numFmtId')),n.getAttribute('formatCode')||'']))}}box.append(el('p','Excel • Edite valores, fórmulas e colunas. Clique na letra da coluna para inserir, excluir ou limpar. Edição estrutural disponível em arquivos sem referências avançadas. Clique na célula para ver a fórmula e fora dela para ver o resultado. Fórmulas avançadas ficam preservadas para o Excel; VBA não é executado.'))}
else{const pres=await xml(root),rels=await relationships(root);paths=nodes(pres,'sldId').map((s,i)=>[rels.get(s.getAttributeNS(REL,'id')),'Slide '+(i+1)]).filter(([p])=>p&&zip.file(p));box.append(el('p','PowerPoint • Edite os textos diretamente no slide. Prévia aproximada; animações, temas complexos e elementos agrupados não são reproduzidos integralmente.'))}
if(!paths.length)throw Error('Nenhuma parte editável encontrada.');for(const [p,name] of paths){const o=el('option',name);o.value=p;nav.append(o)}const navBox=el('div');navBox.className='cd-part-nav';navBox.append(nav);box.append(navBox,grid);let showing=false;
async function show(path){if(showing)return;showing=true;nav.disabled=true;const old=part;try{persistPart();const d=await xml(path);part={path,doc:d};active=null;grid.replaceChildren();$('cdPartTools').replaceChildren();if(type==='docx')await wordView(grid,path,d,styles,(s,n)=>{active={s,n}});else if(type==='xlsx')sheetView(grid,d,shared,sty,workbook);else await slideView(grid,path,d);editor='office';if(workbook)workbookPersist=()=>zip.file(root,new XMLSerializer().serializeToString(workbook));}catch(e){part=old;grid.replaceChildren(el('p',e.message));modalMsg(e.message)}finally{showing=false;nav.disabled=false}}
nav.onchange=()=>show(nav.value);await show(paths[0][0]);
}
function previewPdf(box){release();url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const frame=el('iframe');frame.title='Visualização PDF';frame.src=url;frame.style.cssText='width:100%;height:58vh;border:1px solid #ddd';box.append(frame);const form=el('div');form.className='cd-actions';const controls={};for(const [key,label,value,min,max] of [['pagina','Página','1',1,999],['x','Posição X (%)','10',0,100],['y','Posição Y (%)','10',0,100],['fonte','Fonte','12',8,36]]){const l=el('label',label),i=el('input');i.type='number';i.value=value;i.min=min;i.max=max;l.append(i);form.append(l);controls[key]=i}const l=el('label','Texto a acrescentar'),t=el('input');t.maxLength=500;l.append(t);form.append(l);form.append(btn('Inserir texto e salvar',async()=>{if(busy||!t.value.trim())return;setBusy(true);try{const j=await api('pdf-texto',{id:current.id,versao:current.versao,texto:t.value,...Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,Number(v.value)]))});current=j.item;setBusy(false);await open(j.item.id,true);await list();modalMsg('Texto inserido e salvo. Original preservado.')}catch(e){modalMsg(e.message)}finally{setBusy(false)}}));form.classList.add('cd-pdf-fields');const pdfAction=form.querySelector('button');cdIcon(pdfAction,'apply','Inserir texto e salvar');$('cdPartTools').append(cdGroup('pdf','Acrescentar texto ao PDF',form));box.prepend(el('p','PDF: use a ferramenta de texto na lateral. A inserção salva diretamente; o texto original não é substituído.'));editor=null}
async function open(id,force=false){if(busy)return;if(!force&&dirty&&!confirm('Descartar alterações não salvas?'))return;const seq=++sequence;setBusy(true);release();dirty=false;current=bytes=zip=part=editor=workbookPersist=null;const box=$('cdEditor');cdClearTools();cdRailOpen(false);box.replaceChildren(el('p','Abrindo arquivo…'));if(!$('cdDialog').open)$('cdDialog').showModal();modalMsg('');try{const j=await api('abrir',{id});if(seq!==sequence)return;current=j.item;bytes=dec(current.conteudo);delete current.conteudo;$('cdTitle').textContent=current.nome+' • V'+current.versao;box.replaceChildren();const ext=current.ext;if(extText.has(ext)){const ta=el('textarea');ta.style.cssText='width:100%;min-height:55vh;font:14px monospace';ta.value=new TextDecoder('utf-8',{fatal:true}).decode(bytes);ta.oninput=()=>dirty=true;box.append(ta);editor=ta}else if(['docx','xlsx','pptx'].includes(ext)){await office(box,ext)}else if(ext==='pdf'){previewPdf(box)}else if(['png','jpg','jpeg'].includes(ext)){url=URL.createObjectURL(new Blob([bytes],{type:ext==='png'?'image/png':'image/jpeg'}));const img=el('img');img.src=url;img.style.maxWidth='100%';box.append(img,el('p','Imagem disponível para visualização e download.'))}else box.append(el('p','Formato arquivado. Para edição, converta para DOCX, XLSX ou outro formato compatível.'));if(ext!=='xlsx'&&window.produtosPainelConsultaV539)$('cdOfficeTools').append(cdGroup('jump','Consultar produto',window.produtosPainelConsultaV539()));modalMsg('Arquivo original preservado.')}catch(e){modalMsg(e.message);if(!current)box.replaceChildren()}finally{setBusy(false);$('cdSave').disabled=!editor;$('cdOriginal').disabled=!current;$('cdDownload').disabled=!current}}
async function save(){if(!current||!editor||busy)return;if(!dirty){modalMsg('Nenhuma alteração para salvar.');return}setBusy(true);try{let out;if(editor==='office'){document.activeElement?.blur();persistPart();workbookPersist?.();out=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})}else out=new TextEncoder().encode(editor.value);if(out.length>2097152||!out.length)throw Error('Arquivo editado deve ter entre 1 byte e 2 MB.');const r=await api('salvar',{id:current.id,versao:current.versao,conteudo:enc(out)});bytes=out;current=r.item;dirty=false;$('cdTitle').textContent=current.nome+' • V'+current.versao;modalMsg('Alterações salvas no portal. Original preservado.');await list()}catch(e){modalMsg(e.message)}finally{setBusy(false)}}
function init(){if(!$('centralDocumentos'))return;const root=$('centralDocumentos');root.innerHTML='<div class="card" style="padding:22px"><h1>Central de Documentos</h1><p>Importe, consulte e edite seus arquivos dentro do portal. A Administração tem acesso geral; os arquivos anteriores do Financeiro continuam restritos. Limite: 2 MB por arquivo.</p><div id="cdDrop" class="cd-drop"><span class="cd-drop-symbol" aria-hidden="true">⇧</span><div><b>Arraste e solte o arquivo aqui</b><small>Ou localize no computador • até 2 MB por arquivo</small></div><input type="file" id="cdImport" accept=".docx,.xlsx,.pdf,.txt,.csv,.json,.xml,.md,.log,.png,.jpg,.jpeg,.doc,.xls,.pptx,.odt,.ods" hidden><button type="button" class="btn roxo" id="cdBrowse">Localizar arquivo</button></div><div class="cd-actions"><button class="btn azul" id="cdRefresh">Atualizar lista</button></div><p id="cdStatus" role="status"></p><div style="overflow:auto"><table class="cd-table"><thead><tr><th>Arquivo</th><th>Tipo</th><th>Tamanho</th><th>Atualizado</th><th>Usuário</th><th>Versão</th><th>Ações</th></tr></thead><tbody id="cdList"></tbody></table></div><div class="cd-actions"><button class="btn" id="cdPrev">Anterior</button><button class="btn" id="cdNext">Próxima</button></div></div>';
const dialog=el('dialog');dialog.id='cdDialog';dialog.innerHTML='<div class="cd-head"><h2 id="cdTitle"></h2><button type="button" class="btn" id="cdMax" aria-pressed="false">Maximizar</button><button type="button" class="btn" id="cdClose">Fechar</button></div><div class="cd-workspace"><aside class="cd-rail" aria-label="Ferramentas de edição"><button type="button" class="btn" id="cdRailToggle" aria-expanded="false">Expandir ferramentas</button><div class="cd-rail-section"><button type="button" class="btn verde" id="cdSave">Salvar alterações</button><button type="button" class="btn azul" id="cdDownload">Baixar versão atual</button><button type="button" class="btn" id="cdOriginal">Baixar original</button></div><div class="cd-rail-section" id="cdOfficeTools"></div><div class="cd-rail-section" id="cdPartTools"></div><div class="cd-rail-section"><button type="button" class="btn" id="cdDelete">Excluir arquivo</button></div></aside><div class="cd-content"><p id="cdModalStatus" role="status"></p><div id="cdEditor"></div></div></div>';document.body.append(dialog);
const css=el('style');css.textContent='#cdDialog{width:min(1120px,96vw);max-width:96vw;max-height:94vh;border:1px solid #ded8f0;border-radius:16px;padding:20px;color:#29264a;box-shadow:0 15px 70px #0005}#cdDialog::backdrop{background:#20193899}#cdDialog.cd-max{position:fixed;inset:0;width:100vw!important;height:100dvh!important;max-width:100vw!important;max-height:100dvh!important;box-sizing:border-box;margin:0;border-radius:0;padding:14px}#cdDialog.cd-max[open]{display:flex;flex-direction:column}#cdDialog.cd-max #cdEditor{flex:1;min-height:0;max-height:none}#cdDialog.cd-max .cd-sheet-scroll{max-height:calc(100dvh - 285px)}#cdDialog.cd-max #cdEditor iframe{height:calc(100dvh - 240px)!important}.cd-calc-result{font-weight:700;color:#17643b}.cd-actions{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin:10px 0}.cd-actions label{font-size:13px;display:flex;flex-direction:column;gap:4px}.cd-actions input[type=number]{max-width:105px}.cd-table{width:100%;border-collapse:collapse}.cd-table td,.cd-table th{padding:8px;border-bottom:1px solid #e5e0f0;text-align:left}.cd-table th{background:#51479b;color:white}#cdEditor{overflow:auto;max-height:70vh}#cdEditor input{box-sizing:border-box}#cdModalStatus,#cdStatus{color:#51479b}.cd-office-toolbar{position:sticky;top:0;background:#fff;z-index:2;padding:6px}.cd-word-page{background:white;color:#161616;box-shadow:0 2px 12px #0002;margin:14px auto;padding:72px;width:794px;min-height:1122px;max-width:none;box-sizing:border-box;font:11pt Calibri,Arial,sans-serif;white-space:normal}.cd-inline-edit{outline:none;cursor:text;white-space:pre-wrap;min-height:1em}.cd-inline-edit:focus{outline:1px solid #9e89cc;background:#f8f4ff}.cd-word-table{border-collapse:collapse;max-width:100%;margin:8px 0}.cd-word-table td{border:1px solid #aaa;padding:5px;vertical-align:top}.cd-sheet-scroll{max-height:58vh;overflow:auto;border:1px solid #cdd8d0}.cd-sheet{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font:12px Arial}.cd-sheet td,.cd-sheet th{padding:0;border-right:1px solid #d5ddd6;border-bottom:1px solid #d5ddd6}.cd-sheet th{background:#e4eee7;color:#17643b;position:sticky;top:0;z-index:1;min-width:46px;padding:4px;text-align:center}.cd-sheet tbody th{left:0;z-index:1}.cd-sheet input{margin:0!important;border:0!important;border-radius:0!important;padding:5px!important;height:29px;background:#fff;color:#222;font:13px Arial;min-width:40px;box-shadow:none!important}.cd-sheet input:focus{outline:2px solid #198754;outline-offset:-2px}.cd-sheet input[readonly]{background:#f0f0f0}.cd-slide-page{position:relative;width:100%;max-width:900px;margin:12px auto;background:white;box-shadow:0 2px 12px #0003;overflow:hidden}.cd-slide-shape{position:absolute;overflow:hidden;padding:2px;box-sizing:border-box;color:#111;font:16px Arial}';css.textContent+="\n#centralDocumentos .cd-drop{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:20px;border:2px dashed #b8acd9;border-radius:14px;background:#faf8ff;color:#51479b;transition:background .15s,border-color .15s}\n#centralDocumentos .cd-drop.cd-dragging{background:#ebe3ff;border-color:#6544a3}\n#centralDocumentos .cd-drop[aria-busy=true]{opacity:.65;cursor:progress}\n#centralDocumentos .cd-drop>div{flex:1;min-width:160px}\n#centralDocumentos .cd-drop small{display:block;margin-top:5px;color:#625b79;font-size:12px}\n.cd-drop-symbol{font-size:30px;font-weight:bold}\n#cdDialog{padding:12px!important;width:min(1250px,96vw);box-sizing:border-box;overflow:hidden}\n#cdDialog[open]{display:flex;flex-direction:column}\n#cdDialog .cd-head{display:flex;align-items:center;gap:6px;padding:0 0 8px;border-bottom:1px solid #e9e5f1;flex:none}\n#cdDialog .cd-head h2{flex:1;min-width:0;margin:0;font-size:15px;overflow-wrap:anywhere}\n#cdDialog .cd-workspace{display:flex;min-height:0;flex:1;gap:10px;overflow:hidden}\n#cdDialog .cd-rail{width:48px;flex:0 0 48px;display:flex;flex-direction:column;align-items:stretch;gap:5px;padding:7px 3px;overflow:auto;background:#f7f4fc;border-radius:12px;max-height:80vh;scrollbar-width:thin}\n#cdDialog.cd-rail-open .cd-rail{width:190px;flex-basis:190px}\n#cdDialog .cd-rail-section{display:flex;flex-direction:column;gap:5px;border-top:1px solid #ded8f0;padding-top:6px}\n#cdDialog .cd-rail-section:empty{display:none}\n#cdDialog .cd-icon-button{display:flex!important;align-items:center;justify-content:center;gap:6px;min-width:0;width:100%;height:auto;min-height:32px;padding:5px!important;margin:0!important;border:0;border-radius:8px;background:#e9e3f8;color:#51479b;cursor:pointer;font:12px Arial,sans-serif;text-align:left}\n#cdDialog .cd-icon-button:hover{background:#dcd1f3}\n#cdDialog .cd-icon-button:disabled{opacity:.45;cursor:not-allowed}\n#cdDialog .cd-icon-button:focus-visible{outline:2px solid #7952b3;outline-offset:1px}\n#cdDialog .cd-glyph{font:bold 17px Arial,sans-serif;line-height:1;width:22px;text-align:center;flex:none}\n#cdDialog .cd-icon-label{display:none}\n#cdDialog.cd-rail-open .cd-rail .cd-icon-label{display:inline;flex:1;overflow-wrap:anywhere}\n#cdDialog.cd-rail-open .cd-rail .cd-icon-button{justify-content:flex-start}\n#cdDialog .cd-head .cd-icon-button,#cdDialog .cd-formula-bar .cd-icon-button{width:34px;flex:0 0 34px}\n#cdDialog #cdSave{color:#17643b;background:#dfefe6}\n#cdDialog #cdDelete{color:#a82535;background:#f9e8e9}\n#cdDialog .cd-rail details{min-width:0}\n#cdDialog .cd-rail summary{list-style:none}\n#cdDialog .cd-rail summary::-webkit-details-marker{display:none}\n#cdDialog .cd-rail-fields{display:flex;flex-direction:column;gap:5px;padding:5px 0}\n#cdDialog .cd-rail-fields input,#cdDialog .cd-rail-fields select{width:100%!important;min-width:0;max-width:100%!important;box-sizing:border-box;font-size:12px}\n#cdDialog .cd-rail-fields .cd-actions{margin:0;display:flex;flex-direction:column;align-items:stretch;gap:5px}\n#cdDialog .cd-rail-fields .cd-actions label{min-width:0;font-size:11px}\n#cdDialog .cd-help{font-size:10px;color:#625b79}\n#cdDialog .cd-content{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}\n#cdDialog #cdModalStatus{font-size:12px;margin:6px 0;flex:none}\n#cdDialog #cdEditor{flex:1;min-height:0;min-width:0;max-height:76vh;overflow:auto}\n#cdDialog #cdEditor>p{margin:4px 0 8px;font-size:12px}\n#cdDialog .cd-part-nav{display:flex;margin:4px 0}\n#cdDialog .cd-part-nav select{max-width:100%;min-width:0;width:auto}\n#cdDialog .cd-formula-bar{display:flex;align-items:center;flex-wrap:nowrap;gap:5px;margin:5px 0}\n#cdDialog .cd-formula-bar input{min-width:0;width:100%;margin:0}\n#cdDialog .cd-range{display:block;font-size:11px;margin:3px 0}\n#cdDialog.cd-max #cdEditor{max-height:none}\n#cdDialog.cd-max .cd-rail{max-height:none}\n#cdDialog.cd-max .cd-sheet-scroll{max-height:calc(100dvh - 175px)}\n#cdDialog.cd-max #cdEditor iframe{height:calc(100dvh - 140px)!important}\n@media(max-width:600px){#cdDialog{padding:7px!important}#cdDialog .cd-workspace{gap:5px}#cdDialog.cd-rail-open .cd-rail{width:140px;flex-basis:140px}#cdDialog .cd-head h2{font-size:13px}#cdDialog .cd-calc-result{font-size:10px}}\n";document.head.append(css);
for(const [id,key,label] of [['cdRailToggle','menu','Expandir ferramentas'],['cdSave','save','Salvar alterações'],['cdDownload','download','Baixar versão atual'],['cdOriginal','original','Baixar original'],['cdDelete','delete','Excluir arquivo'],['cdMax','max','Maximizar'],['cdClose','close','Fechar']])cdIcon($(id),key,label);
$('cdRailToggle').onclick=()=>cdRailOpen(!dialog.classList.contains('cd-rail-open'));
$('cdBrowse').onclick=()=>{if(!importing&&!busy)$('cdImport').click()};
const drop=$('cdDrop');let dragDepth=0;const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
drop.addEventListener('dragenter',e=>{if(!hasFiles(e))return;e.preventDefault();dragDepth++;if(!importing)drop.classList.add('cd-dragging')});
drop.addEventListener('dragover',e=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect=importing||busy?'none':'copy'});
drop.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)drop.classList.remove('cd-dragging')});
drop.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();dragDepth=0;drop.classList.remove('cd-dragging');if(importing||busy)return;const r=cdDroppedFile(e.dataTransfer?.files);if(r.erro){msg(r.erro);return}upload(r.file)});
root.addEventListener('dragover',e=>{if(hasFiles(e))e.preventDefault()});root.addEventListener('drop',e=>{if(hasFiles(e)){e.preventDefault();if(!drop.contains(e.target))msg('Solte o arquivo na área de importação.')}});
$('cdImport').onchange=e=>upload(e.target.files[0]);$('cdRefresh').onclick=()=>list(true);$('cdPrev').onclick=()=>{if(!loading&&offset>0){offset-=100;list()}};$('cdNext').onclick=()=>{if(!loading&&more){offset+=100;list()}};$('cdMax').onclick=()=>{const full=dialog.classList.toggle('cd-max');cdIcon($('cdMax'),full?'restore':'max',full?'Restaurar tamanho':'Maximizar');$('cdMax').setAttribute('aria-pressed',String(full))};$('cdClose').onclick=()=>close();dialog.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();document.activeElement?.blur();save()}});dialog.oncancel=e=>{e.preventDefault();close()};$('cdSave').onclick=save;$('cdDelete').onclick=()=>removeDocument(current);$('cdDownload').onclick=()=>{if(current&&bytes)download(current.nome,bytes)};$('cdOriginal').onclick=async()=>{if(!current||busy)return;const id=current.id;setBusy(true);try{const r=await api('original',{id});download('original-'+r.item.nome,dec(r.item.original));modalMsg('Original baixado.')}catch(e){modalMsg(e.message)}finally{setBusy(false);$('cdSave').disabled=!editor}};
}
window.centralDocumentosAbrir=()=>{if(!$('cdList'))init();list(true)};
})();