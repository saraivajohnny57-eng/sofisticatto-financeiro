'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
function fixture(items,opts={}){
 const chave='52261205451985000195550010000513261000340196';
 function node(tag,value='',children=[],attrs={}){return {tag,textContent:value,getAttribute(k){return attrs[k]||''},getElementsByTagName(t){return children.flatMap(c=>[...(c.tag===t?[c]:[]),...c.getElementsByTagName(t)])},getElementsByTagNameNS(ns,t){return this.getElementsByTagName(t)}}}
 const n=(tag,value)=>node(tag,value);
 const det=items.map(x=>node('det','',[node('prod','',[n('xProd',x[0]),n('qCom',x[1]),n('vUnCom',x[2]),n('cProd','229'),n('uCom','UN')])]));
 return node('doc','',[node('infNFe','',[node('ide','',[n('nNF','51326')]),node('dest','',[n('CPF','11111111111')]),...det],{Id:'NFe'+(opts.chave||chave)})]);
}
function runChecks(src,assert){
 const i=src.indexOf('let coletaItensNfeV580=null;'),z=src.indexOf('async function importarXmlAgendamentoColeta',i);
 const f=new Function(src.slice(i,z)+'\nreturn {extrairItensNfeColetaV580,itensNfeCorrespondemV580,validarItensDeclaracaoV580};')();
 const m=f.extrairItensNfeColetaV580(fixture([['GEL COMBATE ARNICA C ERVA STA MARIA 200G','1.0000','45.000000']]));
 const d={chave_nfe:m.chave,numero_nf:'51326',cnpj_destino:'111.111.111-11'};
 const checks=[m.itens[0].descricao==='GEL COMBATE ARNICA C ERVA STA MARIA 200G',m.itens[0].quantidade===1,m.itens[0].valor===45,f.itensNfeCorrespondemV580(m,d),!f.itensNfeCorrespondemV580(m,{...d,numero_nf:'51327'}),!f.itensNfeCorrespondemV580(m,{...d,cnpj_destino:'22222222222'}),!f.itensNfeCorrespondemV580(m,{...d,chave_nfe:''}),f.validarItensDeclaracaoV580(m.itens),!f.validarItensDeclaracaoV580([{descricao:'Produto',quantidade:1.5,valor:4.5}]),!f.validarItensDeclaracaoV580([{descricao:'Produto',quantidade:1,valor:0}]),f.extrairItensNfeColetaV580(fixture([['Produto A','2.0000','4.500000'],['Produto B','3.0000','9.250000']])).itens.map(x=>x.valor).join(',')==='4.5,9.25',src.includes('itensDeclaracaoConteudo:itensPorVolumeV580[volumeNumero-1]'),src.includes('itens_nfe_v580:itensNfeDoFormularioV580()'),src.includes('coletaItensNfeV580=d.itens_nfe_v580||null')];
 let invalid=false;try{f.extrairItensNfeColetaV580(fixture([['Produto A','','45.00']]))}catch{invalid=true}checks.push(invalid);
 checks.forEach(x=>assert(x));return checks.length;
}
test('V580 — itens comerciais do XML, vínculo por NF e destinatário e validação',()=>{assert.equal(runChecks(fs.readFileSync('coletas.js','utf8'),assert.ok),15)});
