'use strict';
async function consultarRodonavesLocalV599(handler,params,admin){
 let status=500,data=null;
 const res={status(n){status=n;return this},json(v){data=v;return this}};
 await handler({method:'GET',query:Object.fromEntries(params),headers:{'x-integrations-admin-key':admin}},res);
 return {status,ok:status>=200&&status<300,json:async()=>data||{}};
}
function pausarRodonavesV599(e){return /^RODONAVES_TOKEN_(RECUSADO|PAUSADO|FALHA)$/.test(String(e?.codigo||''))}
module.exports={consultarRodonavesLocalV599,pausarRodonavesV599};
