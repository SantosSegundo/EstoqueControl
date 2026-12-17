create table estoquecontrol_privado.coral_doses(cor text primary key, receitas jsonb not null);
create table estoquecontrol_privado.coral_precos(id int primary key check(id=1), data timestamptz not null, itens jsonb not null);
alter table estoquecontrol_privado.coral_doses enable row level security;
alter table estoquecontrol_privado.coral_precos enable row level security;

create function public.coral_carga(dados jsonb) returns void language sql security definer set search_path='' as $$
 insert into estoquecontrol_privado.coral_doses
 select r->>'cor',r->'receitas' from jsonb_array_elements(dados) r
 on conflict(cor) do update set receitas=excluded.receitas;
$$;
create function public.coral_atualizar(itens jsonb,observado timestamptz) returns void language sql security definer set search_path='' as $$
 insert into estoquecontrol_privado.coral_precos as p values(1,observado,itens)
 on conflict(id) do update set data=excluded.data,itens=excluded.itens where p.data<excluded.data;
$$;
revoke all on function public.coral_carga,public.coral_atualizar from public,anon,authenticated;
grant execute on function public.coral_carga,public.coral_atualizar to service_role;

create function public.coral_orcar(cor_id text,produto text,base_id text,tamanho text,q int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 dados jsonb; tabela jsonb; b jsonb; p jsonb; dose jsonb; atualizado timestamptz;
 pigmentos jsonb:='[]'; volume bigint:=0; total_ml bigint:=0; soma int:=0; valor int; preco int;
begin
 if not exists(select 1 from public.estoquecontrol_membros where user_id=auth.uid()) then raise exception 'Acesso restrito'; end if;
 if q is null or q not between 1 and 999 then raise exception 'Quantidade inválida'; end if;
 select itens,data into tabela,atualizado from estoquecontrol_privado.coral_precos where id=1;
 if atualizado is null or atualizado<now()-interval '10 minutes' then raise exception 'Preços desatualizados'; end if;
 select receitas->produto->base_id->tamanho into dados from estoquecontrol_privado.coral_doses where cor=cor_id;
 b:=tabela->'bases'->produto->base_id->tamanho;
 if dados is null or b is null then raise exception 'Base sem vínculo'; end if;
 preco:=round((b->>'preco')::numeric*100);
 for dose in select * from jsonb_array_elements(dados) loop
  p:=tabela->'pigmentos'->(dose->>0);
  if p is null then raise exception 'Corante sem vínculo'; end if;
  volume:=(dose->>1)::bigint*308*q;
  valor:=round(volume*(p->>'preco')::numeric/1000);
  soma:=soma+valor;
  total_ml:=total_ml+volume;
  pigmentos:=pigmentos||jsonb_build_object('nome',dose->>0,'sku',p->>'sku','dose',volume,'mlTotal',volume/100000.0,
    'mlPorLata',volume/100000.0/q,'unit','ML','mlUnit',1,'valor',valor,'saldo',p->'saldo','precoMl',p->'preco');
 end loop;
 return jsonb_build_object('receita',jsonb_build_array(cor_id,produto,base_id,tamanho)::text,'quantidade',q,'base',base_id,
 'baseSku',b->>'sku','saldo',b->'saldo','baseCentavos',preco,'basesTotal',preco*q,'pigmentosTotal',soma,
 'markup',0,'unitario',preco+round(soma::numeric/q),'total',preco*q+soma,'mlTotal',total_ml/100000.0,
 'pigmentos',pigmentos,'data',atualizado,'tabela','InfoBrasil padrão');
end $$;
revoke all on function public.coral_orcar from public,anon;
grant execute on function public.coral_orcar to authenticated;
