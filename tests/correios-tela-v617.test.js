'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=require('node:fs').readFileSync('coletas.js','utf8');
function tela(){
 let raiz;
 class Elemento {
  constructor(){this.style={};this.children=[];this.controls={};this.value='';}
  querySelector(s){return this.controls[s]??=new Elemento();}
  querySelectorAll(s){
   if(s==='[data-editar]')return [Object.assign(this.querySelector(s),{dataset:{editar:0}})];
   if(s==='input:checked')return this.children.map(x=>x.children[0]).filter(x=>x.checked);
   return [];
  }
  append(...xs){this.children.push(...xs);}
  replaceChildren(){this.children=[];}
  remove(){this.removido=true;}
  addEventListener(){} focus(){} select(){} showModal(){} close(){}
 }
 const document={createElement:()=>new Elemento(),body:{appendChild:el=>{raiz=el;}},addEventListener(){},removeEventListener(){}};
 const ctx={document,setTimeout(){},itensNfeCorrespondemV580:()=>true,confirm:()=>true,mostrarBalaoSistema(){},carregarPainelRodonaves(){}};
 vm.runInNewContext(src.slice(src.indexOf('function validarItensDeclaracaoV580'),src.indexOf('async function importarXmlAgendamentoColeta'))+src.slice(src.indexOf('async function coletarItensDeclaracaoPrePostagemCorreios'),src.indexOf('async function gerarComConsultaV617')),ctx);
 return {ctx,q:s=>raiz.querySelector(s)};
}
test('edição preserva XML e valida descrição antes de confirmar',async()=>{
 const {ctx,q}=tela();
 const meta={numero:123,itens:[{descricao:'Creme hidratante',quantidade:1,valor:12}]};
 const r=ctx.coletarItensDeclaracaoPrePostagemCorreios({itens_nfe_v580:meta});
 const box=q('#corItensLista'),i=box.querySelector('[data-descricao="0"]');
 box.querySelector('[data-editar]').onclick();
 i.value='ABC';i.oninput();q('#corItensConfirmar').onclick();assert.equal(q('#corItensErro').style.display,'block');
 i.value='Creme hidratante 100 g';i.oninput();q('#corItensConfirmar').onclick();
 const [produto]=await r;
 assert.equal(produto.conteudo,i.value);assert.equal(produto.descricao,i.value);assert.equal(meta.itens[0].descricao,'Creme hidratante');
});
test('consulta automática interrompe para escolha e vincula sem chamar emissão',async()=>{
 const {ctx,q}=tela(),a={id:1,dados:{}},c={codigoObjeto:'AB123456789BR',id:'X',nfOk:true};
 let chamadas=0;
 ctx.fetch=async(url,o)=>{
  assert.match(url,/documentos-correios/);chamadas++;
  return {ok:true,json:async()=>JSON.parse(o.body).selecao?{ok:true,pre:c}:{ok:true,candidatos:[c],volumes:1}};
 };
 const r=ctx.consultarColetaV617(a,'',true);
 await new Promise(setImmediate);
 assert.equal(q('[data-nova]').hidden,true);assert.equal(q('[data-salvar]').disabled,true);
 const check=q('[data-lista]').children[0].children[0];check.checked=true;check.onchange();
 await q('[data-salvar]').onclick();
 assert.equal((await r).existente,true);assert.equal(a.protocolo_rastreio,c.codigoObjeto);assert.equal(chamadas,2);
});
test('consulta vazia permite prosseguir, erro e cancelamento não',async()=>{
 const {ctx,q}=tela();
 ctx.fetch=async()=>({ok:true,json:async()=>({ok:true,candidatos:[]})});
 assert.equal(await ctx.consultarColetaV617({id:1},'',true),null);
 ctx.fetch=async()=>{throw Error('offline')};
 const r=ctx.consultarColetaV617({id:1},'',true);await new Promise(setImmediate);
 assert.match(q('[role=status]').textContent,/interrompida/);q('[data-sair]').onclick();assert.equal((await r).cancelado,true);
});
test('V618: pesquisa manual informa a etapa e não relata emissão',async()=>{
 const {ctx,q}=tela();
 ctx.fetch=async()=>({ok:false,json:async()=>({ok:false,erro:'Consulta incompleta (PREPOSTADO HTTP 405).'})});
 const r=ctx.consultarColetaV617({id:1},'',false);await new Promise(setImmediate);
 assert.equal(q('[role=status]').textContent,'Consulta incompleta (PREPOSTADO HTTP 405).');
 assert.equal(q('[data-nova]').hidden,true);q('[data-sair]').onclick();await r;
});
test('V618: lista parcial permite conferência sem liberar outra remessa',async()=>{
 const {ctx,q}=tela();
 ctx.fetch=async()=>({ok:true,json:async()=>({ok:true,volumes:1,aviso:'Consulta incompleta',candidatos:[{motivo:'Confirmar código'}]})});
 const r=ctx.consultarColetaV617({id:1},'',true);await new Promise(setImmediate);
 assert.equal(q('[data-nova]').hidden,true);assert.match(q('[role=status]').textContent,/incompleta/);
 q('[data-sair]').onclick();await r;
});
