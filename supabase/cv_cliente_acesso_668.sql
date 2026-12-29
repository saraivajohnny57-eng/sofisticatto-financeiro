create table if not exists public.cv_cliente_acesso (
 client_id uuid primary key,
 owner_id uuid not null,
 doc_key text not null unique check (doc_key ~ '^[a-f0-9]{64}$'),
 password_hash text,
 invite_hash text unique check (invite_hash is null or invite_hash ~ '^[a-f0-9]{64}$'),
 invite_kind text check(invite_kind in ('create','reset')),
 invite_expires timestamptz,
 session_hash text unique check(session_hash is null or session_hash ~ '^[a-f0-9]{64}$'),
 session_expires timestamptz,
 reset_requested_at timestamptz,
 pending_phone text check(pending_phone is null or pending_phone ~ '^[0-9]{10,13}$'),
 version bigint not null default 0,
 updated_at timestamptz not null default now()
);
alter table public.cv_cliente_acesso enable row level security;
revoke all on public.cv_cliente_acesso from public, anon, authenticated;
grant select,insert,update,delete on public.cv_cliente_acesso to service_role;
create index if not exists cv_cliente_acesso_owner_pending on public.cv_cliente_acesso(owner_id,reset_requested_at) where reset_requested_at is not null or pending_phone is not null;
create table if not exists public.cv_cliente_limites (
 k text primary key check (k ~ '^[a-f0-9]{64}$'),
 hits integer not null check(hits>0),
 since timestamptz not null
);
alter table public.cv_cliente_limites enable row level security;
revoke all on public.cv_cliente_limites from public, anon, authenticated;
grant select,insert,update,delete on public.cv_cliente_limites to service_role;
create or replace function public.cv_cliente_limite_668(p_key text,p_limit int,p_seconds int)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n int;
begin
 if p_key !~ '^[a-f0-9]{64}$' or p_limit not between 1 and 1000 or p_seconds not between 1 and 86400 then return false; end if;
 insert into public.cv_cliente_limites as t(k,hits,since) values(p_key,1,now())
 on conflict(k) do update set hits=case when t.since < now()-make_interval(secs=>p_seconds) then 1 else least(t.hits+1,1000000) end,
 since=case when t.since < now()-make_interval(secs=>p_seconds) then now() else t.since end
 returning hits into n;
 return n<=p_limit;
end;$$;
revoke all on function public.cv_cliente_limite_668(text,int,int) from public,anon,authenticated;
grant execute on function public.cv_cliente_limite_668(text,int,int) to service_role;
