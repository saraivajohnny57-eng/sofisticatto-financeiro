create table if not exists public.auditoria_bancaria_v562 (
id uuid primary key, banco text not null, ambiente text not null, acao text not null,
usuario_id text not null, usuario_login text not null, usuario_tipo text not null,
referencia text, numero_nf text, cliente_nome text, relatorio_id text, valor numeric(14,2), origem text not null,
finalidade text not null, estado text not null, motivo text, http_status integer,
nosso_numero text, criado_em timestamptz not null default now(), finalizado_em timestamptz
);
alter table public.auditoria_bancaria_v562 enable row level security;
revoke all on public.auditoria_bancaria_v562 from anon, authenticated, public;
grant select,insert,update on public.auditoria_bancaria_v562 to service_role;
create index if not exists auditoria_bancaria_v562_data_idx on public.auditoria_bancaria_v562(criado_em desc,id);
create unique index if not exists auditoria_bancaria_v562_em_andamento on public.auditoria_bancaria_v562(banco,ambiente,referencia) where estado='iniciado';
