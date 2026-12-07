'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const f=require('../lib/portal/financeiro-config');
const env={FINANCEIRO02_SUPABASE_URL:f.FINANCEIRO02,FINANCEIRO02_SUPABASE_SERVICE_ROLE_KEY:'origem',SUPABASE_URL:f.RELATORIO,SUPABASE_SERVICE_ROLE_KEY:'destino',FISCAL_SUPABASE_URL:'https://fiscal.invalid',FISCAL_SUPABASE_SERVICE_ROLE_KEY:'fiscal'};
test('padrão mantém Financeiro02',()=>{assert.deepEqual(f.config(env),{url:f.FINANCEIRO02,key:'origem'});assert.deepEqual(f.raw(env),{url:f.FINANCEIRO02,key:'origem'})});
test('seletor temporário usa somente o par legado',()=>{const e={...env,PORTAL_FINANCEIRO_ATIVO:'relatorio-banco'};assert.deepEqual(f.config(e),{url:f.RELATORIO,key:'destino'});assert.deepEqual(f.raw(e),{url:f.RELATORIO,key:'destino'});assert.equal(e.FISCAL_SUPABASE_SERVICE_ROLE_KEY,'fiscal')});
test('impede URL errada ou falta de chave e não volta silenciosamente para origem',()=>{assert.throws(()=>f.raw({...env,PORTAL_FINANCEIRO_ATIVO:'relatorio-banco',SUPABASE_URL:f.FINANCEIRO02}));assert.throws(()=>f.config({...env,PORTAL_FINANCEIRO_ATIVO:'relatorio-banco',SUPABASE_SERVICE_ROLE_KEY:''}));assert.throws(()=>f.selected({...env,PORTAL_FINANCEIRO_ATIVO:'desconhecido'}))});
test('retorno ao Financeiro02 não depende das credenciais legadas',()=>{assert.deepEqual(f.config({...env,PORTAL_FINANCEIRO_ATIVO:'financeiro02',SUPABASE_SERVICE_ROLE_KEY:''}),{url:f.FINANCEIRO02,key:'origem'})});
