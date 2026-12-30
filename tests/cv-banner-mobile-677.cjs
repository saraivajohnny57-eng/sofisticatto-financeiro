'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../central-vendas/vitrine.html'),'utf8');
const code=html.slice(html.indexOf('function startShowcase(){'),html.indexOf("if(typeof window!=='undefined'&&window.matchMedia"));
function setup(mobile,custom=[]){
 let last,clock,dom={},arrows=[{},{}],narrow={matches:mobile},reduce={matches:false};
 const el=k=>dom[k]??={style:{setProperty(){}},innerHTML:'initial',isConnected:true,hidden:k==='campaign',querySelector:el,querySelectorAll:()=>arrows,replaceChildren(img){this.firstChild=img},insertAdjacentHTML(_,str){this.markup=str},matches:()=>false,setAttribute(){}};
 vm.runInNewContext(code+'\nstartShowcase()',{
 el,featured:['3710'],window:{matchMedia:q=>q.includes('max-width')?narrow:reduce},Image:class{constructor(){last=this}},items:{'3846':{},'3848':{},'3843':{}},type:()=>1,picture:k=>'<canvas data-art="'+k+'"></canvas>',specials:{banners:custom},safe:s=>s,paint(){},navigator:{onLine:true},document:{hidden:false},clearTimeout(){},setTimeout(f,t){if(t===5500)clock=f}});
 return {el,arrows,narrow,get last(){return last},tick:()=>clock()}
}
test('mobile: title, full product art and call to action have their own rows; controls stay in a separate strip',()=>{
 const s=setup(true),css=s.el('showcase').markup;
 assert.match(css,/@media\(max-width:650px\)/);
 assert.match(css,/#showcase\s*\{padding-bottom:52px/);
 assert.match(css,/#showcase \.cover\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/#showcase \.cover h1\{grid-row:2/);
 assert.match(css,/#showcase \.cover aside\{grid-row:3;display:flex;width:min\(88%,350px\);height:clamp\(142px,44vw,215px\)/);
 assert.match(css,/#showcase \.cover button\{grid-row:4/);
 assert.match(css,/#showcase \.cover aside canvas\{padding:0!important\}/);
 assert.match(css,/#showcase #campaign img\{width:100%;height:auto;max-height:min\(68vh,540px\);object-fit:contain/);
 assert.match(css,/data-direction=next\]\{right:60px!important\}/);
 assert.match(s.last.src,/banner-mobile-1\.png$/);
 s.last.onload();assert.equal(s.el('campaign').hidden,false);assert.equal(s.el('.cover').hidden,true);
 s.arrows[1].onclick();
 assert.equal(s.el('campaign').hidden,true);assert.equal(s.el('.cover').hidden,false);
 assert.match(s.el('.cover').innerHTML,/Linha Viva!/);assert.equal((s.el('.cover').innerHTML.match(/canvas data-art/g)||[]).length,3);
 s.last.onerror();assert.equal(s.el('.cover').hidden,false);
 s.el('motion').onclick();assert.equal(s.el('motion').textContent,'▶');
});
test('desktop keeps its desktop artwork and dimensions; resizing selects matching artwork; custom banner support preserved',()=>{
 const s=setup(false);
 assert.match(s.last.src,/Banner2\.png$/);
 s.last.onload();assert.equal(s.el('campaign').hidden,false);
 s.arrows[1].onclick();assert.match(s.last.src,/4-1\.png$/);s.last.onload();
 s.narrow.matches=true;s.narrow.onchange();assert.match(s.last.src,/4-1-1\.png$/);assert.equal(s.el('campaign').hidden,true);
 s.last.onload();assert.equal(s.el('campaign').hidden,false);
 const c=setup(true,[{title:'Campanha',image:'abc'}]);assert.equal(c.last.src,'data:image/jpeg;base64,abc');c.last.onload();assert.equal(c.el('campaign').hidden,false);
});
