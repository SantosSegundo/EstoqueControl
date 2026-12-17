-- Apply before the role migration. This migration does not provision or change Auth users.
alter table ec_acessos.equipe
  add column login text unique check (login ~ '^[a-z0-9][a-z0-9._-]{2,39}$'),
  add column conta_operacao uuid,
  add column conta_operacao_em timestamptz,
  add column conta_revisao uuid,
  add column senha_baseline text,
  add column conta_sessoes_desde timestamptz,
  add constraint ec_equipe_operacao_par check ((conta_operacao is null) = (conta_operacao_em is null)),
  add constraint ec_equipe_senha_baseline check (senha_baseline is null or senha_baseline ~ '^[a-f0-9]{64}$');

create function ec_acessos.titular_contas(p_operador uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(
    select 1 from ec_acessos.equipe e
    join auth.users u on u.id=e.usuario
    join public.estoquecontrol_membros m on m.user_id=e.usuario
    where e.usuario=p_operador and e.funcao='admin' and e.ativo
      and u.deleted_at is null and u.email_confirmed_at is not null
      and u.is_anonymous is not true and (u.banned_until is null or u.banned_until<=now())
  )
$$;

create function ec_acessos.conta_reservar(p_operador uuid,p_equipe_id uuid,p_acao text,p_login text,p_operacao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare alvo ec_acessos.equipe%rowtype; conta auth.users%rowtype; apelido text;
begin
  if not ec_acessos.titular_contas(p_operador) then raise insufficient_privilege; end if;
  if p_operacao is null or p_acao is null or p_acao not in ('criar_conta','resetar_senha')
    then raise invalid_parameter_value; end if;
  select * into alvo from ec_acessos.equipe where id=p_equipe_id for update;
  if not found or alvo.funcao='admin' then raise insufficient_privilege; end if;
  -- No long-held DB locks across Auth network round trips. A new attempt can
  -- reclaim an abandoned operation, but the previous nonce cannot finalize it.
  if alvo.conta_operacao is not null
     and alvo.conta_operacao_em > clock_timestamp()-interval '2 minutes'
    then raise exception using errcode='55P03',message='Operação em andamento.'; end if;
  if p_acao='criar_conta' then
    apelido:=p_login;
    if apelido is null or apelido !~ '^[a-z0-9][a-z0-9._-]{2,39}$'
      then raise invalid_parameter_value; end if;
    if alvo.usuario is not null or alvo.conta_revisao is not null or
        (alvo.login is not null and alvo.login<>apelido)
      then raise exception using errcode='23505',message='Cadastro já associado.'; end if;
  else
    apelido:=alvo.login;
    if apelido is null or alvo.usuario is null or alvo.conta_revisao is null
      then raise exception using errcode='22023',message='Ainda não há login.'; end if;
  end if;
  -- An interrupted create may leave an unlinked Auth user. Recover only an
  -- exact synthetic account marked by this server for this specific team row.
  select * into conta from auth.users where lower(email)=apelido||'@acesso.estoquecontrol.invalid'
    and deleted_at is null and is_sso_user is not true;
  if conta.id is not null and (
    conta.raw_app_meta_data->>'ec_equipe_id' is distinct from p_equipe_id::text
    or (alvo.usuario is not null and conta.id<>alvo.usuario)
    or exists(select 1 from public.estoquecontrol_membros where user_id=conta.id)
  ) then raise exception using errcode='23505',message='Login indisponível.'; end if;
  if p_acao='resetar_senha' and conta.id is distinct from alvo.usuario then
    raise exception using errcode='22023',message='A conta cadastrada não está disponível.'; end if;
  update ec_acessos.equipe set login=apelido,conta_operacao=p_operacao,
    conta_operacao_em=clock_timestamp(),versao=versao+1 where id=p_equipe_id;
  return jsonb_build_object('login',apelido,'usuario',conta.id);
end $$;

create function ec_acessos.conta_concluir(p_operador uuid,p_equipe_id uuid,p_operacao uuid,p_usuario uuid,p_auth_atualizado_em timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare alvo ec_acessos.equipe%rowtype; conta auth.users%rowtype;
begin
  if not ec_acessos.titular_contas(p_operador) then raise insufficient_privilege; end if;
  select * into alvo from ec_acessos.equipe where id=p_equipe_id for update;
  if not found or alvo.funcao='admin' or p_operacao is null or p_usuario is null or alvo.login is null
    or alvo.conta_operacao is distinct from p_operacao
    or (alvo.usuario is not null and alvo.usuario<>p_usuario)
    then raise insufficient_privilege; end if;
  select * into conta from auth.users where id=p_usuario for share;
  if not found or conta.updated_at is distinct from p_auth_atualizado_em or conta.encrypted_password is null
    or conta.encrypted_password='' or conta.deleted_at is not null or conta.is_anonymous is true
    or conta.email_confirmed_at is null or lower(conta.email) is distinct from alvo.login||'@acesso.estoquecontrol.invalid'
    or conta.raw_app_meta_data->>'ec_equipe_id' is distinct from p_equipe_id::text
    or conta.raw_app_meta_data->>'ec_conta_operacao' is distinct from p_operacao::text
    or exists(select 1 from public.estoquecontrol_membros where user_id=conta.id)
    then raise insufficient_privilege; end if;
  update ec_acessos.equipe set usuario=conta.id,
    senha_baseline=encode(sha256(convert_to(conta.encrypted_password,'UTF8')),'hex'),
    conta_operacao=null,conta_operacao_em=null,conta_revisao=p_operacao,
    conta_sessoes_desde=clock_timestamp(),versao=versao+1 where id=p_equipe_id;
  return true;
end $$;

-- Use public SECURITY INVOKER wrappers. Only the Edge Function's server credential
-- may execute the helpers and only a separately verified owner can authorize them.
create function public.estoquecontrol_conta_reservar(p_operador uuid,p_equipe_id uuid,p_acao text,p_login text,p_operacao uuid)
returns jsonb language sql security invoker set search_path=''
as $$select ec_acessos.conta_reservar(p_operador,p_equipe_id,p_acao,p_login,p_operacao)$$;
create function public.estoquecontrol_conta_concluir(p_operador uuid,p_equipe_id uuid,p_operacao uuid,p_usuario uuid,p_auth_atualizado_em timestamptz)
returns boolean language sql security invoker set search_path=''
as $$select ec_acessos.conta_concluir(p_operador,p_equipe_id,p_operacao,p_usuario,p_auth_atualizado_em)$$;

revoke all on function ec_acessos.titular_contas(uuid),ec_acessos.conta_reservar(uuid,uuid,text,text,uuid),
  ec_acessos.conta_concluir(uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.estoquecontrol_conta_reservar(uuid,uuid,text,text,uuid),
  public.estoquecontrol_conta_concluir(uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
grant usage on schema ec_acessos to service_role;
grant execute on function ec_acessos.conta_reservar(uuid,uuid,text,text,uuid),
  ec_acessos.conta_concluir(uuid,uuid,uuid,uuid,timestamptz),
  public.estoquecontrol_conta_reservar(uuid,uuid,text,text,uuid),
  public.estoquecontrol_conta_concluir(uuid,uuid,uuid,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
