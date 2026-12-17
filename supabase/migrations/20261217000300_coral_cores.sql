create table public.coral_cores (
  cor text primary key,
  opcoes jsonb not null check(jsonb_typeof(opcoes)='array')
);
alter table public.coral_cores enable row level security;
revoke all on public.coral_cores from public, anon, authenticated;
grant select on public.coral_cores to authenticated;
grant select,insert,update on public.coral_cores to service_role;
create policy catalogo_membros on public.coral_cores for select to authenticated
using (exists(select 1 from public.estoquecontrol_membros where user_id=(select auth.uid())));
