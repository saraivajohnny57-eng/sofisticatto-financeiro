
const {json,exigirAdmin,supabaseRest}=require("./_utils");
const {
  obterContextoTrackingRodonaves,gerarTokenTracking,invalidarTokenTracking,consultarTracking
}=require("./_rodonaves-tracking");

module.exports=async function handler(req,res){
  if(req.method!=="GET")return json(res,405,{ok:false,erro:"Método não permitido."});
  if(!exigirAdmin(req,res))return;

  const registroId=String(req.query.registro_id||"");
  const protocolo=String(req.query.protocolo||"");
  const numeroCte=String(req.query.cte||"");
  const numeroNfe=String(req.query.nfe||"");
  const chaveNfe=String(req.query.chave_nfe||"");

  let contexto,token;
  try{
    contexto=await obterContextoTrackingRodonaves();
    token=await gerarTokenTracking(contexto.cred);
    const consulta=await consultarTracking(token,{protocolo,numeroCte,numeroNfe,chaveNfe});
    const agora=new Date().toISOString();

    if(registroId){
      const patch={
        status:consulta.status,
        status_api:consulta.statusBruto,
        numero_cte:consulta.numeroCte||numeroCte||null,
        ...(consulta.previsaoEntrega?{previsao_entrega:consulta.previsaoEntrega}:{}),
        ultima_ocorrencia:consulta.ultimaOcorrencia||null,
        ultima_ocorrencia_em:consulta.ultimaOcorrenciaEm||null,
        consulta_api:{
          retorno:consulta.dados,
          previsaoEntrega:consulta.previsaoEntrega||null,
          prazoEntregaDias:consulta.prazoEntregaDias||null,
          metodo_consulta:consulta.metodoConsulta,
          valor_consultado:consulta.valorConsultado,
          tentativas:consulta.tentativas||[]
        },
        metodo_consulta:consulta.metodoConsulta||null,
        consultado_api_em:agora,
        sincronizacao_erro:null,
        atualizado_em:agora,
        atualizado_por:"api_rodonaves"
      };
      if(consulta.status==="entregue")patch.finalizado_em=consulta.ultimaOcorrenciaEm||agora;

      // V518: a remessa já concluída não pode voltar a 'na_filial' por retorno antigo.
      // Também não substitui uma ocorrência cronologicamente posterior por outra anterior.
      const atuais=await supabaseRest("logistica_rastreamentos",{
        query:`?id=eq.${encodeURIComponent(registroId)}&select=id,status,ultima_ocorrencia_em,finalizado_em&limit=1`
      });
      const atual=atuais?.[0]||null;
      if(atual){
        const anterior=Date.parse(atual.ultima_ocorrencia_em||'');
        const proxima=Date.parse(consulta.ultimaOcorrenciaEm||'');
        if(['entregue','recebido','cancelado'].includes(String(atual.status||'').toLowerCase()) &&
           consulta.status!==atual.status){
          return json(res,200,{ok:true,status:atual.status,
            semAtualizacao:true,motivo:'Entrega/encerramento já confirmado, preservado contra regressão',
            ...{ultimaOcorrenciaEm:atual.ultima_ocorrencia_em}});
        }
        if(Number.isFinite(anterior)&&(!Number.isFinite(proxima)||proxima<anterior)){
          return json(res,200,{ok:true,status:atual.status,semAtualizacao:true,
            motivo:'Resposta com data anterior à última ocorrência confirmada',
            ultimaOcorrenciaEm:atual.ultima_ocorrencia_em});
        }
      }
      await supabaseRest("logistica_rastreamentos",{
        method:"PATCH",
        query:`?id=eq.${encodeURIComponent(registroId)}&status=not.in.(entregue,recebido,cancelado)`,
        body:patch
      });
    }

    return json(res,200,{
      ok:true,
      ...consulta,
      mensagem:`Localizado por ${consulta.metodoConsulta}.`
    });
  }catch(erro){
    if(token&&contexto&&[401,403].includes(Number(erro.httpStatus))){invalidarTokenTracking(contexto.cred,token);erro.codigo="RODONAVES_TOKEN_RECUSADO";}
    // Não apresentar 404 como mercadoria inexistente quando já há entrega confirmada.
    if(registroId&&[204,404].includes(Number(erro.httpStatus))){
      try{
        const registros=await supabaseRest('logistica_rastreamentos',{query:`?select=id,status,ultima_ocorrencia,ultima_ocorrencia_em,status_api&id=eq.${encodeURIComponent(registroId)}&limit=1`});
        const atual=registros?.[0];
        const descricao=String([atual?.ultima_ocorrencia,atual?.status_api].filter(Boolean).join(' ')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
        if(atual&&!['entregue','recebido','cancelado'].includes(atual.status)&&/(entrega finalizada|entrega realizada|mercadoria entregue|entregue ao destinatario|recebido pelo destinatario|mercadoria retirada recebedor [a-z]{2,})/.test(descricao)&&!/(nao entregue|entrega nao realizada|tentativa de entrega|entrega nao finalizada|mercadoria retirada.*(origem|coleta))/.test(descricao)){
          const agora=new Date().toISOString();
          await supabaseRest('logistica_rastreamentos',{method:'PATCH',query:`?id=eq.${encodeURIComponent(registroId)}&status=not.in.(entregue,recebido,cancelado)`,body:{status:'entregue',sincronizacao_erro:null,finalizado_em:atual.ultima_ocorrencia_em||agora,atualizado_em:agora,atualizado_por:'rodonaves_entrega_confirmada_v457'}});
          return json(res,200,{ok:true,status:'entregue',statusBruto:atual.ultima_ocorrencia,ultimaOcorrencia:atual.ultima_ocorrencia,ultimaOcorrenciaEm:atual.ultima_ocorrencia_em,metodoConsulta:'ocorrencia_confirmada',aviso:'API Rodonaves não localizou o documento; entrega confirmada pela ocorrência anteriormente registrada.'});
        }
      }catch(reconciliacaoErro){console.warn('Falha ao reconciliar entrega Rodonaves:',reconciliacaoErro.message);}
    }
    const status=erro.httpStatus===204?404:(erro.httpStatus||502);
    return json(res,status,{
      ok:false,
      erro:erro.message,
      codigo:erro.codigo||null,
      tentativas:erro.tentativas||[]
    });
  }
};
