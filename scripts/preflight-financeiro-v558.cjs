'use strict';
const {config,selected}=require('../lib/portal/financeiro-config');
const {spawnSync}=require('node:child_process');
const files=['app.js','api/integracoes.js','api/_email-auth.js','api/enviar-email.js','api/remetentes-smtp.js','api/etiquetas-terceirizados.js','lib/portal/secure.js','lib/portal/auth.js','lib/portal/data.js','lib/portal/health-v557.js','lib/integracoes/_utils.js','lib/integracoes/sefaz-dfe.js','lib/integracoes/carta-envelope.js','lib/integracoes/status-servidor.js'];
async function main(){
 for(const path of files){const r=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});if(r.status!==0)throw Error('Sintaxe inválida: '+path)}
 if(selected()!=='relatorio-banco')return;
 const {url,key}=config();
 const isService=key.startsWith('sb_secret_')||(()=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString()).role==='service_role'}catch{return false}})();
 if(!isService)throw Error('Chave de servidor do banco temporário não é service_role');
 const tables=['usuarios','boletos','cobrancas_bancarias','integracoes_bancarias_titulos','integracoes_bradesco_segredos','gnre_guias_arquivo','coleta_agendamentos','logistica_rastreamentos','contas_pagar_v1','email_envios','central_documentos_v1'];
 const result=await Promise.all(tables.map(async t=>{try{const r=await fetch(url+'/rest/v1/'+t+'?select=id&limit=0',{method:'HEAD',headers:{apikey:key,Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(10000)});return [t,r.ok,r.status]}catch{return [t,false,0]}}));
 for(const [t,ok,code] of result)console.log('PRECHECK '+t+' '+(ok?'OK':'FALHA '+code));
 if(result.some(x=>!x[1]))throw Error('Pré-validação do banco temporário falhou; não publicar');
 console.log('PRECHECK FINANCEIRO TEMPORÁRIO OK');
}
main().catch(e=>{console.error('PRECHECK FALHOU: '+String(e.message||'erro'));process.exitCode=1});
