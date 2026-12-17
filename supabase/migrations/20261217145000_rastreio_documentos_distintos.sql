-- Restringir a deduplicação existente sem alterar permissões ou recriar registros.
do $mig$
declare
  original text := pg_get_functiondef('public.fn_deduplicar_rastreamento(uuid)'::regprocedure);
  filtro text := $cond$
      and (v.coleta_agendamento_id is null or x.coleta_agendamento_id is null or x.coleta_agendamento_id=v.coleta_agendamento_id)
      and (nullif(trim(v.chave_nfe),'') is null or nullif(trim(x.chave_nfe),'') is null or trim(v.chave_nfe)=trim(x.chave_nfe))
      and (nullif(trim(v.numero_nfe),'') is null or nullif(trim(x.numero_nfe),'') is null or trim(v.numero_nfe)=trim(x.numero_nfe))
      and (nullif(trim(v.numero_cte),'') is null or nullif(trim(x.numero_cte),'') is null or trim(v.numero_cte)=trim(x.numero_cte))
      and (nullif(upper(trim(v.protocolo_rastreio)),'') is null or nullif(upper(trim(x.protocolo_rastreio)),'') is null
           or upper(trim(v.protocolo_rastreio))='SSW' or upper(trim(x.protocolo_rastreio))='SSW'
           or trim(v.protocolo_rastreio)=trim(x.protocolo_rastreio))
      and (upper(trim(v.protocolo_rastreio)) is distinct from 'SSW'
           or nullif(trim(v.chave_nfe),'')=nullif(trim(x.chave_nfe),'')
           or nullif(trim(v.numero_nfe),'')=nullif(trim(x.numero_nfe),'')
           or nullif(trim(v.numero_cte),'')=nullif(trim(x.numero_cte),''))
$cond$;
begin
  if md5(original)<>'98ca47f2c0277039d7f5cbebcfd75cd3' or position('and x.sentido=v.sentido' in original)=0 then
    raise exception 'Revisar a função de deduplicação antes de aplicar';
  end if;
  execute replace(original,'and x.sentido=v.sentido','and x.sentido=v.sentido'||filtro);
end
$mig$;
