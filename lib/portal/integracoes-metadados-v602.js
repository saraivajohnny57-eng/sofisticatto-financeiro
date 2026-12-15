'use strict';
// V602: projeção fixa de metadados administrativos. Nunca encaminhar select=*,
// joins, filtros arbitrários, corpo de log ou tabelas de credenciais.
const fields={
 integracao_convites:'id,token,transportadora_nome,cnpj,contato_nome,contato_email,status,progresso,expira_em,atualizado_em,created_at',
 integracao_logs:'id,convite_id,transportadora_nome,operacao,ambiente,http_status,tempo_ms,sucesso,created_at'
};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function plano(user,table,method,params){
 if(!own(fields,table))return null;
 if(!['admin','financeiro'].includes(user?.tipo)||!['GET','HEAD'].includes(method))return {status:403};
 const allowed=new Set(['select','order','limit','offset']);
 for(const k of params.keys())if(!allowed.has(k))return {status:403};
 if(params.has('select')&&params.get('select')!=='*'&&params.get('select')!==fields[table])return {status:403};
 if(params.has('order')&&params.get('order')!=='created_at.desc')return {status:403};
 const max=table==='integracao_logs'?100:500;
 const num=(key,def)=>{const v=params.get(key);return v===null?def:/^\d+$/.test(v)?Number(v):NaN};
 const limit=num('limit',max),offset=num('offset',0);
 if(!Number.isSafeInteger(limit)||limit<1||limit>max||!Number.isSafeInteger(offset)||offset<0||offset>10000)return {status:400};
 return {status:200,path:'/rest/v1/'+table+'?'+new URLSearchParams({select:fields[table],order:'created_at.desc',limit:String(limit),offset:String(offset)}),fields:fields[table].split(',')};
}
function projetar(rows,p){if(!Array.isArray(rows))throw Error('Resposta inválida');return rows.map(r=>Object.fromEntries(p.fields.map(k=>[k,r[k]??null])))}
module.exports={plano,projetar};
