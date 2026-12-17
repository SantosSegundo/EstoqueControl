-- Executar uma vez em janela de manutenção após configurar a filial.
begin;
lock table public.estoquecontrol_loja in access exclusive mode;
create table estoquecontrol_privado.backup_entregas as select id,payload->'deliveries' as lista from public.estoquecontrol_loja where id='loja';
do $$
declare d jsonb; r bigint; k bigint; total int:=0; loja text:=current_setting('app.filial');
begin
 if loja !~ '^[0-9]+$' then raise exception 'Filial inválida'; end if;
 for d in select jsonb_array_elements(lista) from estoquecontrol_privado.backup_entregas loop
  if d->>'dav' like 'DEMO-%' and d->>'customer' like 'Cliente teste %' then continue; end if;
  insert into public.regioes(nome) values(d->>'region') on conflict do nothing;
  select id into strict r from public.regioes where lower(regexp_replace(trim(nome),'\s+',' ','g'))=lower(regexp_replace(trim(d->>'region'),'\s+',' ','g'));
  insert into public.entregas(filial,origem,regiao,dados) values(loja,d->>'id',r,d-'id'-'items') returning id into k;
  insert into public.entrega_itens select k,n,item from jsonb_array_elements(d->'items') with ordinality x(item,n);
  total:=total+1;
 end loop;
 if exists(
   select legacy.value->>'status',count(*) from estoquecontrol_privado.backup_entregas b cross join lateral jsonb_array_elements(b.lista) legacy
   where not coalesce(legacy.value->>'dav' like 'DEMO-%' and legacy.value->>'customer' like 'Cliente teste %',false) group by 1
   except select dados->>'status',count(*) from public.entregas group by 1
 ) then raise exception 'Divergência de situações'; end if;
 if total<>(select count(*) from public.entregas) then raise exception 'Divergência na migração'; end if;
end $$;
update public.estoquecontrol_loja set payload=jsonb_set(payload,'{deliveries}','[]') where id='loja';
alter table public.estoquecontrol_loja add constraint entregas_migradas check(payload->'deliveries'='[]');
select dados->>'status',count(*) from public.entregas group by 1;
commit;
