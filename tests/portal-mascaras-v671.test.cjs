'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const m=require('../portal-mascaras');
test('máscaras brasileiras, idempotência e preservação de valores especiais',()=>{
 for(const [kind,input,expected] of [
 ['doc','12345678901','123.456.789-01'],['doc','12345678000199','12.345.678/0001-99'],
 ['doc','123.456.789-012','12.345.678/9012'],['doc','123456789012345','123456789012345'],
 ['cep','74000123','74000-123'],['cep','740001234','740001234'],
 ['phone','62912345678','(62) 91234-5678'],['phone','6232345678','(62) 3234-5678'],
 ['phone','5562912345678','+55 (62) 91234-5678'],['phone','+55 (62) 91234-5678','+55 (62) 91234-5678'],
 ['phone','+1 202 555 0100','+1 202 555 0100'],['phone','62 91234-5678 ramal 2','62 91234-5678 ramal 2'],
 ['doc-search','12345678901','123.456.789-01'],['doc-search','12345678000199','12.345.678/0001-99'],
 ['doc-search','1234','1234'],['doc-search','2026 Cosméticos','2026 Cosméticos'],
 ['doc-search','cliente@email.com','cliente@email.com'],['uf','go','GO']]){
  assert.equal(m.format(kind,input),expected);
  assert.equal(m.format(kind,expected),expected);
  if(/^(doc|cep|phone)/.test(kind))assert.equal(m.digits(m.format(kind,input)),m.digits(input));
 }
});
test('formatação durante digitação, cursor e exclusão; campos não marcados intactos',()=>{
 const handlers={};
 const root={readyState:'loading',addEventListener:(type,fn,capture)=>{handlers[type]=[fn,capture]}};
 const api=m.bootstrap(root);
 const el={value:'123456',dataset:{mask:'doc'},matches:()=>true,selectionStart:4,selectionEnd:4,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}};
 root.activeElement=el;
 assert.equal(handlers.input[1],true);
 handlers.input[0]({target:el});
 assert.equal(el.value,'123.456');assert.equal(el.selectionStart,5);
 el.value='123456';el.selectionStart=el.selectionEnd=3;
 handlers.input[0]({target:el});assert.equal(el.selectionStart,3);
 el.value='12345';el.selectionStart=el.selectionEnd=5;
 handlers.input[0]({target:el});assert.equal(el.value,'123.45');
 const secret={value:'1020adm',dataset:{},matches:()=>false};handlers.input[0]({target:secret});assert.equal(secret.value,'1020adm');
 const readOnly={value:'12345678901',dataset:{mask:'doc'},readOnly:true};api.apply(readOnly);assert.equal(readOnly.value,'12345678901');
});
test('Novo Relatório: separadores progressivos sem perder a pesquisa por nome ou documento',()=>{
 const fs=require('node:fs');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 assert.match(html,/<input[^>]+id="nome"[^>]+data-mask="doc-search-progressive"/);
 for(const [input,expected] of [
 ['08','08'],['084','08.4'],['08471','08.471'],['08471298','08.471.298'],
 ['084712980','08.471.298/0'],['084712980001','08.471.298/0001'],
 ['08471298000120','08.471.298/0001-20'],['52998224725','529.982.247-25'],
 ['PRIMEX COMERCIO','PRIMEX COMERCIO'],['123 COMERCIO','123 COMERCIO'],
 ['cliente@email.com','cliente@email.com'],['123456789012345','123456789012345']]){
   assert.equal(m.format('doc-search-progressive',input),expected);
   assert.equal(m.format('doc-search-progressive',expected),expected);
   assert.equal(m.digits(expected),m.digits(input));
 }
 const handlers={},root={readyState:'loading',addEventListener:(t,fn,c)=>{handlers[t]=[fn,c]}};
 m.bootstrap(root);
 const el={value:'08471',dataset:{mask:'doc-search-progressive'},matches:()=>true,selectionStart:5,selectionEnd:5,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}};
 root.activeElement=el;handlers.input[0]({target:el});assert.equal(el.value,'08.471');assert.equal(el.selectionStart,6);
 el.value='08.47';el.selectionStart=el.selectionEnd=5;handlers.input[0]({target:el});assert.equal(el.value,'08.47');
 el.value='123';el.selectionStart=el.selectionEnd=3;handlers.input[0]({target:el});assert.equal(el.value,'12.3');
 el.value+=' ';el.selectionStart=el.selectionEnd=5;handlers.input[0]({target:el});assert.equal(el.value,'123 ');
 el.value+='COMERCIO';el.selectionStart=el.selectionEnd=el.value.length;handlers.input[0]({target:el});assert.equal(el.value,'123 COMERCIO');
 assert.equal(m.format('doc-search','08471'),'08471'); // other search fields unchanged
});
