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