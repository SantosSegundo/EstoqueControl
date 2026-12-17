-- Extends the deployed EstoqueControl roles and the managed login gate.
alter table ec_acessos.equipe drop constraint equipe_funcao_check;
alter table ec_acessos.equipe add constraint equipe_funcao_check
  check (funcao in ('admin','vendedor','consulta','entregas','estoque','gerente','admin_operacional'));
alter table ec_acessos.equipe alter column email drop not null;
alter table ec_acessos.equipe add column login_sugerido text check(login_sugerido ~ '^[a-z0-9][a-z0-9._-]{2,39}$');
alter table ec_acessos.equipe add constraint equipe_email_titular_check check(funcao<>'admin' or email is not null);

-- Bind the presented token to a session issued after the last reset. Exact text
-- comparison also handles missing, malformed, or anonymous session IDs safely;
-- cast the claim only after strict validation to preserve the primary-key lookup.
create function ec_acessos.sessao_atual(p_usuario uuid,p_desde timestamptz) returns boolean
language sql stable security definer set search_path='' as $$
 select case when p_desde is null then false else exists (
  select 1 from auth.sessions s
  where s.id=case when coalesce(auth.jwt()->>'session_id','') ~*
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (auth.jwt()->>'session_id')::uuid end
  and s.user_id=p_usuario and s.created_at>=p_desde
 ) end
$$;
revoke all on function ec_acessos.sessao_atual(uuid,timestamptz) from public,anon,authenticated,service_role;

create or replace function ec_acessos.funcao() returns text
language sql stable security definer set search_path='' as $$
  select e.funcao from ec_acessos.equipe e join auth.users u on u.id=e.usuario
  where e.usuario=(select auth.uid()) and e.ativo and u.deleted_at is null and u.is_anonymous is not true
    and (u.banned_until is null or u.banned_until<=now()) and u.email_confirmed_at is not null
    and (case when e.funcao='admin' then
      exists(select 1 from public.estoquecontrol_membros m where m.user_id=e.usuario)
      when e.login is null then lower(trim(u.email))=e.email
      else u.email=e.login||'@acesso.estoquecontrol.invalid'
        and e.conta_operacao is null and e.conta_revisao is not null
        and u.raw_app_meta_data->>'ec_conta_operacao'=e.conta_revisao::text
        and ec_acessos.sessao_atual(e.usuario,e.conta_sessoes_desde)
        and u.encrypted_password is not null and e.senha_baseline is not null
        and encode(sha256(convert_to(u.encrypted_password,'UTF8')),'hex')<>e.senha_baseline end)
$$;

create function ec_acessos.estado() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('trocar_senha',coalesce((
    select e.ativo and e.conta_operacao is null and e.conta_revisao is not null
      and u.raw_app_meta_data->>'ec_conta_operacao'=e.conta_revisao::text
      and u.deleted_at is null and u.is_anonymous is not true and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until<=now())
      and u.email=e.login||'@acesso.estoquecontrol.invalid'
      and ec_acessos.sessao_atual(e.usuario,e.conta_sessoes_desde)
      and e.senha_baseline=encode(sha256(convert_to(u.encrypted_password,'UTF8')),'hex')
      from ec_acessos.equipe e join auth.users u on u.id=e.usuario
      where e.usuario=(select auth.uid()) and e.login is not null
    ),false))
$$;
create function public.estoquecontrol_estado_acesso() returns jsonb
language sql stable security invoker set search_path='' as $$select ec_acessos.estado()$$;


create or replace function ec_acessos.listar() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if ec_acessos.funcao() is distinct from 'admin' then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object(
    'id',e.id,'nome',e.nome,'login',e.login,'login_sugerido',e.login_sugerido,'email',case when e.funcao='admin' then u.email else e.email end,
    'funcao',e.funcao,'ativo',e.ativo,'versao',e.versao,'emailFixo',e.usuario is not null,
    'vinculado',coalesce(u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and (e.funcao='admin' or (e.login is null and lower(trim(u.email))=e.email)
        or (e.login is not null and e.conta_operacao is null and u.email=e.login||'@acesso.estoquecontrol.invalid'
          and u.raw_app_meta_data->>'ec_conta_operacao'=e.conta_revisao::text)),false)
    ) order by (e.funcao='admin') desc,lower(e.nome),e.id)
    from ec_acessos.equipe e left join auth.users u on e.usuario=u.id);
end $$;

create or replace function ec_acessos.salvar(p_id uuid,p_versao integer,p_nome text,p_email text,p_funcao text,p_ativo boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare vinculo uuid; anterior ec_acessos.equipe%rowtype;
begin
  if ec_acessos.funcao() is distinct from 'admin' then raise insufficient_privilege; end if;
  p_email:=nullif(lower(trim(p_email)),''); p_nome:=trim(p_nome);
  if p_nome is null or char_length(p_nome) not between 1 and 90 or (p_email is not null and (p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       or char_length(p_email)>254 or p_email like '%@acesso.estoquecontrol.invalid'))
    or p_funcao is null or p_funcao not in ('vendedor','consulta','entregas','estoque','gerente','admin_operacional') or p_ativo is null
    then raise exception using errcode='22023',message='Dados inválidos.'; end if;
  if p_id is not null then
    select * into anterior from ec_acessos.equipe where id=p_id for update;
    if not found or anterior.funcao='admin' or anterior.versao is distinct from p_versao
      then raise exception using errcode='P0001',message='Atualize a lista antes de salvar.'; end if;
    if anterior.usuario is not null and anterior.login is null and anterior.email is distinct from p_email then
      raise exception using errcode='22023',message='E-mail já vinculado.'; end if;
  end if;
  -- Saving is an explicit admin action. A future signup never auto-claims a record.
  vinculo:=anterior.usuario;
  if vinculo is null and anterior.login is null and p_ativo and p_email is not null then
    vinculo:=(select u.id from auth.users u where lower(trim(u.email))=p_email
      and u.email_confirmed_at is not null and u.deleted_at is null and u.is_anonymous is not true
      and (u.banned_until is null or u.banned_until<=now()));
  end if;
  if exists(select 1 from public.estoquecontrol_membros where user_id=vinculo)
    then raise exception using errcode='23505',message='Conta já cadastrada.'; end if;
  if p_id is null then
    insert into ec_acessos.equipe(nome,email,funcao,ativo,usuario)
      values(p_nome,p_email,p_funcao,p_ativo,vinculo);
  else
    update ec_acessos.equipe set nome=p_nome,email=p_email,funcao=p_funcao,
      ativo=p_ativo,usuario=vinculo,versao=versao+1 where id=p_id;
  end if;
  return ec_acessos.listar();
end $$;

create or replace function ec_acessos.ler(p_revisao integer,p_funcao text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare perfil text:=ec_acessos.funcao(); loja public.estoquecontrol_loja%rowtype; visivel jsonb;
begin
  if perfil is null then return null; end if;
  select * into strict loja from public.estoquecontrol_loja where id='loja';
  if perfil=p_funcao and loja.revision=p_revisao then return jsonb_build_object('inalterado',true); end if;
  if perfil='admin' then visivel:=loja.payload;
  elsif loja.payload is null then return null;
  else
    visivel:=jsonb_build_object(
      'products',case when perfil in ('consulta','vendedor','estoque','gerente','admin_operacional') then loja.payload->'products' else '[]'::jsonb end,
      'deliveries',case when perfil in ('entregas','admin_operacional') then loja.payload->'deliveries' else '[]'::jsonb end,
      'pedidos',case when perfil='vendedor' then loja.payload->'pedidos' else '[]'::jsonb end);
    if perfil='vendedor' then visivel:=visivel||jsonb_build_object('ultimoPedidoId',loja.payload->'ultimoPedidoId'); end if;
  end if;
  return jsonb_build_object('funcao',perfil,'revision',loja.revision,'write_id',loja.write_id,'payload',visivel,
    'permissoes',jsonb_build_object('excluir_entregas',perfil in ('admin','admin_operacional'),
      'ler_financeiro',perfil in ('admin','admin_operacional','gerente'),
      'ajustar_minimo',perfil in ('admin','admin_operacional')));
end $$;


-- Finance reads remain SECURITY INVOKER and are restricted by RLS. There is no delegated finance write.
create policy ec_leitura_financeira_delegada on estoquecontrol_financeiro_privado.despesas
  for select to authenticated using ((select ec_acessos.funcao()) in ('admin_operacional','gerente'));
create or replace function public.estoquecontrol_ler_financeiro(p_mes date) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'autorizado', coalesce((select ec_acessos.funcao()) in ('admin_operacional','gerente'),false) or
      exists (select 1 from estoquecontrol_financeiro_privado.leitores where user_id=(select auth.uid())),
    'lancamentos',coalesce((
      select jsonb_agg(jsonb_build_object('id',d.id,'month',to_char(d.mes_referencia,'YYYY-MM'),
        'category',d.categoria,'label',d.descricao,'cents',d.valor_centavos,'state',d.situacao,'kind',d.tipo)
        order by d.valor_centavos desc,d.id)
      from estoquecontrol_financeiro_privado.despesas d where d.mes_referencia=p_mes
    ),'[]'::jsonb)
  )
$$;

create function ec_acessos.ajustar_minimo(p_produto_id text,p_minimo integer,p_revisao integer,p_escrita uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lista jsonb; nova jsonb;
begin
  perform 1 from ec_acessos.equipe where usuario=(select auth.uid()) for share;
  if coalesce(ec_acessos.funcao(),'') not in ('admin','admin_operacional') then raise insufficient_privilege; end if;
  if p_produto_id is null or char_length(p_produto_id) not between 1 and 256 or
    p_escrita is null or p_revisao is null or (p_minimo is not null and p_minimo < 0)
    then raise exception using errcode='22023',message='Mínimo inválido.'; end if;
  select payload->'products' into lista from public.estoquecontrol_loja
    where id='loja' and revision=p_revisao and payload is not null for update;
  if not found then return null; end if;
  if (select count(*) from jsonb_array_elements(lista) x where x->>'id'=p_produto_id)<>1
    then raise exception using errcode='22023',message='Produto não encontrado ou ambíguo.'; end if;
  select jsonb_agg(case when x->>'id'=p_produto_id then
    jsonb_set(x,'{minimum}',coalesce(to_jsonb(p_minimo),'null'::jsonb),true)
    else x end order by pos) into nova from jsonb_array_elements(lista) with ordinality t(x,pos);
  update public.estoquecontrol_loja set payload=jsonb_set(payload,'{products}',nova,false),write_id=p_escrita
    where id='loja' and revision=p_revisao;
  return ec_acessos.ler(null,null);
end $$;

create function ec_acessos.excluir_entrega(p_id integer,p_revisao integer,p_escrita uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lista jsonb; nova jsonb;
begin
  perform 1 from ec_acessos.equipe where usuario=(select auth.uid()) for share;
  if coalesce(ec_acessos.funcao(),'') not in ('admin','admin_operacional') then raise insufficient_privilege; end if;
  if p_id is null or p_id<1 or p_escrita is null or p_revisao is null
    then raise exception using errcode='22023',message='Entrega inválida.'; end if;
  select payload->'deliveries' into lista from public.estoquecontrol_loja
    where id='loja' and revision=p_revisao and payload is not null for update;
  if not found then return null; end if;
  if (select count(*) from jsonb_array_elements(lista) x where x->'id'=to_jsonb(p_id))<>1
    then raise exception using errcode='22023',message='Entrega não encontrada ou ambígua.'; end if;
  select coalesce(jsonb_agg(x order by pos),'[]'::jsonb) into nova
    from jsonb_array_elements(lista) with ordinality t(x,pos) where x->'id' is distinct from to_jsonb(p_id);
  update public.estoquecontrol_loja set payload=jsonb_set(payload,'{deliveries}',nova,false),write_id=p_escrita
    where id='loja' and revision=p_revisao;
  return ec_acessos.ler(null,null);
end $$;

create function public.estoquecontrol_ajustar_minimo(p_produto_id text,p_minimo integer,p_revisao integer,p_escrita uuid)
returns jsonb language sql security invoker set search_path='' as
  $$select ec_acessos.ajustar_minimo(p_produto_id,p_minimo,p_revisao,p_escrita)$$;
create function public.estoquecontrol_excluir_entrega(p_id integer,p_revisao integer,p_escrita uuid)
returns jsonb language sql security invoker set search_path='' as
  $$select ec_acessos.excluir_entrega(p_id,p_revisao,p_escrita)$$;

revoke all on function ec_acessos.estado(),ec_acessos.ajustar_minimo(text,integer,integer,uuid),
  ec_acessos.excluir_entrega(integer,integer,uuid),public.estoquecontrol_estado_acesso(),
  public.estoquecontrol_ajustar_minimo(text,integer,integer,uuid),public.estoquecontrol_excluir_entrega(integer,integer,uuid)
  from public,anon,authenticated,service_role;
grant execute on function ec_acessos.estado(),ec_acessos.ajustar_minimo(text,integer,integer,uuid),
  ec_acessos.excluir_entrega(integer,integer,uuid),public.estoquecontrol_estado_acesso(),
  public.estoquecontrol_ajustar_minimo(text,integer,integer,uuid),public.estoquecontrol_excluir_entrega(integer,integer,uuid)
  to authenticated;
notify pgrst,'reload schema';
