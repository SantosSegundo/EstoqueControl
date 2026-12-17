create table estoquecontrol_privado.lotes(
 hash text primary key, esperado int not null, completo boolean default false, ativo boolean default false,
 conjunto text check(conjunto in ('DTHC','LOC')), check(not ativo or (completo and conjunto is not null)));
create unique index lote_ativo on estoquecontrol_privado.lotes(ativo) where ativo;
create table estoquecontrol_privado.formulas(
 id text primary key, versao text references estoquecontrol_privado.lotes, receita jsonb not null,
 pendente boolean not null);
create index formula_chave on estoquecontrol_privado.formulas(versao,(receita->>'codigo'),(receita->>'produto'),(receita->>'base'),(receita->>'embalagem'));
create unique index formula_aprovada on estoquecontrol_privado.formulas(versao,(receita->>'key')) where not pendente;
create table estoquecontrol_privado.vinculos(
 conjunto text, tipo text check(tipo in ('base','corante')), codigo text, sku text not null, unidade text not null,
 ml_unidade int check(ml_unidade>0), primary key(conjunto,tipo,codigo));
create function public.coral_importar(lote text, linhas jsonb, total int, final boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into estoquecontrol_privado.lotes(hash,esperado) values(lote,total) on conflict do nothing;
 if (select completo from estoquecontrol_privado.lotes where hash=lote for update) then return; end if;
 insert into estoquecontrol_privado.formulas
 select r->>'id',lote,r,(r->>'pending')::boolean from jsonb_array_elements(linhas) r on conflict(id) do nothing;
 if final then
  if total<1 or total<>(select count(*) from estoquecontrol_privado.formulas where versao=lote) then raise exception 'Lote incompleto';end if;
  update estoquecontrol_privado.lotes set completo=true where hash=lote;
 end if;
end $$;
create function public.coral_buscar(termo text,pagina int) returns setof jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',id,'marca','Coral','cor',receita->>'cor',
 'linha',concat(receita->>'produto',' · Base ',receita->>'base'),'embalagem',receita->>'embalagem')
 from estoquecontrol_privado.formulas f join estoquecontrol_privado.lotes l on f.versao=l.hash
 where ativo and not pendente and strpos(lower(receita->>'cor'),lower(termo))>0
 order by receita->>'cor',id limit 100 offset pagina*100
$$;
create function public.coral_formula(chave text) returns jsonb
language sql stable security definer set search_path='' as $$
 select receita||jsonb_build_object('mapping',(
 select jsonb_object_agg(case when tipo='base' then 'base' else codigo end,
 jsonb_build_object('sku',sku,'unit',unidade,'mlUnit',ml_unidade))
 from estoquecontrol_privado.vinculos v where v.conjunto=l.conjunto and
 (tipo='corante' or codigo=receita->>'baseId')))
 from estoquecontrol_privado.formulas f join estoquecontrol_privado.lotes l on f.versao=l.hash
 where ativo and not pendente and id=chave
$$;
revoke all on function public.coral_importar,public.coral_buscar,public.coral_formula from public,anon,authenticated;
grant execute on function public.coral_importar,public.coral_buscar,public.coral_formula to service_role;
