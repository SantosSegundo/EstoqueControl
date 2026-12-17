import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CircleHelp, LockKeyhole, Pencil, RefreshCw, ShieldCheck, UserPlus, UsersRound } from 'lucide-react'
import type { Role } from './workspace'
import { Modal } from './ui'
import { normalizeLogin, staffLoginPattern } from './access'

const roles = {
  admin_operacional: { name: 'Admin operacional', detail: 'Consulta o estoque, ajusta somente o mínimo, consulta o Financeiro e pode excluir entregas. Não administra contas.' },
  gerente: { name: 'Gerente', detail: 'Consulta o estoque e o Financeiro, sem alterar dados.' },
  estoque: { name: 'Estoque', detail: 'Consulta produtos e saldos. Não altera os mínimos.' },
  vendedor: { name: 'Vendedor', detail: 'Consulta o estoque, usa a tintometria e pode criar e editar pedidos da equipe, sem excluí-los.' },
  consulta: { name: 'Consulta de estoque', detail: 'Consulta produtos e saldos. Não altera os mínimos nem vê pedidos ou entregas.' },
  entregas: { name: 'Entregas', detail: 'Consulta clientes e endereços, cadastra entregas e atualiza a situação, o veículo e a localização. Não pode excluir entregas.' },
}
type TeamMember = {
  id: string; versao: number; nome: string; email: string | null; login?: string | null; login_sugerido?: string | null; funcao: Role
  ativo: boolean; vinculado: boolean; emailFixo: boolean
}
type FormRole = keyof typeof roles

function status(person: TeamMember) {
  if (!person.ativo) return { text: 'Bloqueado', color: 'bg-rose-50 text-rose-800' }
  if (!person.vinculado) return { text: 'Pendente', color: 'bg-amber-50 text-amber-900' }
  return { text: 'Ativo', color: 'bg-emerald-50 text-emerald-800' }
}

export function Admin({ client }: { client: SupabaseClient }) {
  const [team, setTeam] = useState<TeamMember[]>([])
  const [editing, setEditing] = useState<TeamMember>()
  const [role, setRole] = useState<FormRole>('vendedor')
  const [enabled, setEnabled] = useState(true)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [account, setAccount] = useState<TeamMember>()
  const [credential, setCredential] = useState<{ login: string; senha_temporaria: string }>()
  const [accountError, setAccountError] = useState('')
  const [batch, setBatch] = useState<TeamMember[]>()
  const [issued, setIssued] = useState<{ nome: string; login: string; senha: string }[]>()
  const [batchFailed, setBatchFailed] = useState<string[]>([])
  const [shown, setShown] = useState<string>()
  const prepared = team.filter(p => p.funcao !== 'admin' && p.ativo && !p.vinculado &&
    !p.login && staffLoginPattern.test(p.login_sugerido ?? ''))

  const form = useRef<HTMLFormElement>(null)
  const name = useRef<HTMLInputElement>(null)
  const project = import.meta.env.VITE_SUPABASE_URL?.trim().match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1]
  const usersUrl = project && 'https://supabase.com/dashboard/project/' + project + '/auth/users'

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const request = client.rpc('estoquecontrol_equipe')
      const { data, error } = await (signal ? request.abortSignal(signal) : request)
      if (error || !Array.isArray(data)) throw new Error()
      if (!signal?.aborted) setTeam(data)
    } catch {
      if (!signal?.aborted) setError('Não foi possível consultar a equipe. Atualize a lista para tentar novamente.')
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }, [client])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  function select(person?: TeamMember) {
    if (person?.funcao === 'admin') return
    setEditing(person)
    setEnabled(person?.ativo ?? true)
    setRole(person?.funcao ?? 'vendedor')
    setError('')
    setMessage('')
    if (!person) form.current?.reset()
    if (person) requestAnimationFrame(() => name.current?.focus())
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const formData = new FormData(event.currentTarget)
    const email = normalizeLogin(String(formData.get('email') ?? '')) || null
    const nome = String(formData.get('nome')).trim()
    if (!nome) { setError('Informe o nome da pessoa.'); return }
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const { data, error } = await client.rpc('estoquecontrol_salvar_acesso', {
        p_id: editing?.id ?? null, p_versao: editing?.versao ?? null,
        p_nome: nome, p_email: email, p_funcao: role, p_ativo: enabled,
      })
      if (error || !Array.isArray(data)) {
        setError(error?.code === '23505' ? 'Esse e-mail já está cadastrado. Edite o registro existente.'
          : error?.code === 'P0001' ? 'O cadastro mudou. Cancele a edição, atualize a lista e tente novamente.'
          : 'Não foi possível salvar. Confira os dados e tente novamente.')
        return
      }
      setTeam(data)
      const current = (data as TeamMember[]).find(item => editing ? item.id === editing.id : !team.some(p => p.id === item.id))
      select()
      setMessage(!current?.ativo ? 'Acesso bloqueado.' : current.vinculado
        ? 'Cadastro salvo e acesso liberado para a conta confirmada.'
        : 'Cadastro salvo. Use Criar login no registro para gerar uma senha temporária.')
    } catch {
      setError('Falha de conexão. Atualize a lista antes de tentar de novo.')
    } finally { setBusy(false) }
  }

  function closeAccount() {
    if (busy) return
    setAccount(undefined)
    setCredential(undefined)
    setAccountError('')
  }

  async function issueAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account || busy || credential) return
    const login = account.login ?? normalizeLogin(String(new FormData(event.currentTarget).get('login') ?? ''))
    if (!staffLoginPattern.test(login)) {
      setAccountError('Use de 3 a 40 caracteres: letras sem acento, números, ponto, hífen ou sublinhado. Comece com uma letra ou número.')
      return
    }
    const req = account.login
      ? { acao: 'resetar_senha', equipe_id: account.id }
      : { acao: 'criar_conta', equipe_id: account.id, login }
    setBusy(true)
    setAccountError('')
    try {
      const { data, error } = await client.functions.invoke('equipe-contas', {body:req})
      if (error || typeof data?.login !== 'string' || typeof data?.senha_temporaria !== 'string') {
        setAccountError('Não recebi a senha. Feche e atualize a lista antes de tentar novamente.')
        return
      }
      setCredential({ login: data.login, senha_temporaria: data.senha_temporaria })
      const {data: updated} = await client.rpc('estoquecontrol_equipe')
      if (Array.isArray(updated)) setTeam(updated)
    } catch { setAccountError('Falha de conexão. Feche e atualize a lista antes de tentar novamente.') }
    finally { setBusy(false) }
  }

  function closeBatch() {
    if (busy) return
    setBatch(undefined)
    setIssued(undefined)
    setBatchFailed([])
    setShown(undefined)
  }

  async function issuePrepared() {
    if (busy || !batch?.length || issued) return
    setBusy(true)
    const done: { nome: string; login: string; senha: string }[] = []
    const failed: string[] = []
    for (const member of batch) {
      try {
        const {data, error} = await client.functions.invoke('equipe-contas', {
          body:{acao:'criar_conta',equipe_id:member.id,login:member.login_sugerido},
        })
        if (error || data?.login !== member.login_sugerido || typeof data?.senha_temporaria !== 'string') throw new Error()
        done.push({nome:member.nome,login:data.login,senha:data.senha_temporaria})
      } catch { failed.push(member.nome) }
    }
    try {
      const {data} = await client.rpc('estoquecontrol_equipe')
      if (Array.isArray(data)) setTeam(data)
    } catch { /* Keep the one-time passwords available even if list refresh fails. */ }
    setBatchFailed(failed)
    setIssued(done)
    setBusy(false)
  }

  return <div className="grid items-start gap-5 xl:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
    <div className="grid min-w-0 gap-4">
      <form key={editing?.id ?? 'new'} ref={form} className="panel grid gap-4 p-4 sm:p-5" onSubmit={save}>
        <h2 className="flex items-center gap-2 font-bold">
          <UserPlus size={19} aria-hidden="true" /> {editing ? 'Editar acesso' : 'Novo cadastro'}
        </h2>
        <label className="form-label">Nome
          <input ref={name} className="field" name="nome" autoComplete="off" required maxLength={90} defaultValue={editing?.nome} />
        </label>
        <label className="form-label">E-mail (opcional)
          <input className="field read-only:opacity-75" type="email" name="email" maxLength={254}
            autoComplete="off" readOnly={editing?.emailFixo} defaultValue={editing?.email ?? undefined} />
        </label>
        <label className="form-label">Função
          <select className="field" value={role} onChange={e => setRole(e.target.value as FormRole)}>
            {Object.entries(roles).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
          </select>
        </label>
        <p className="rounded-lg bg-brand-50 p-3 text-sm leading-relaxed text-brand-800">{roles[role].detail}</p>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          Permitir acesso com a conta vinculada
        </label>
        <p className="text-xs leading-relaxed text-slate-600">O e-mail é opcional para quem entra com usuário e senha. Uma conta de e-mail já confirmada pode ser vinculada ao salvar. Nenhum convite é enviado.</p>
        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="text-sm font-semibold text-brand-800">{message}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !team.length} className="button button-primary disabled:opacity-50">
            {editing ? enabled ? 'Salvar alterações' : 'Bloquear acesso' : 'Cadastrar'}
          </button>
          {editing && <button type="button" disabled={busy} className="button button-secondary" onClick={() => select()}>Cancelar</button>}
        </div>
      </form>
      <details className="panel p-4 text-sm leading-relaxed">
        <summary className="cursor-pointer font-semibold"><CircleHelp className="mr-1 inline" size={17} /> Como liberar o primeiro acesso?</summary>
        <ol className="mt-3 grid list-decimal gap-2 pl-5 text-slate-600">
          <li>Para entrar com usuário e senha, cadastre a pessoa e clique em “Criar login”. Entregue a senha temporária diretamente à pessoa, que deverá trocá-la no primeiro acesso.</li>
          <li>Para entrar com e-mail, cadastre o e-mail aqui. Se ficar pendente, abra {usersUrl ? <a className="font-semibold text-brand-800 underline" href={usersUrl} target="_blank" rel="noreferrer">Usuários no Supabase</a> : 'Authentication → Users no Supabase'} com sua conta de administrador.</li>
          <li>Em “Add user”, escolha “Send invitation” para esse e-mail. A pessoa deve aceitar o convite e definir a própria senha.</li>
          <li>Volte aqui, clique em “Editar” e salve o cadastro com o acesso permitido. Confira se o status mudou para “Ativo”.</li>
        </ol>
      </details>
    </div>
    <article className="panel min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-bold"><UsersRound size={19} aria-hidden="true" /> Equipe ({team.length})</h2>
        <div className="flex flex-wrap gap-2">
          {!!prepared.length && <button type="button" className="button button-primary button-small" disabled={busy || !!editing}
            onClick={() => setBatch(prepared)}>Criar {prepared.length} {prepared.length === 1 ? 'login preparado' : 'logins preparados'}</button>}
          <button type="button" className="button button-secondary button-small" disabled={busy || !!editing} onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" /> Atualizar lista
          </button>
        </div>
      </div>
      {busy && <p className="px-4 py-2 text-sm text-slate-600" role="status">Sincronizando equipe…</p>}
      <ul className="divide-y divide-line">
        {team.map(person => {
          const state = status(person)
          const owner = person.funcao === 'admin'
          return <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <div className="min-w-0 flex-1 basis-48">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="[overflow-wrap:anywhere]">{person.nome}</strong>
                <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + state.color}>{state.text}</span>
              </div>
              {person.login && <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">Usuário: {person.login}</p>}
              {person.email && <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">{person.email}</p>}
              <p className="mt-2 text-xs font-semibold text-brand-800">{person.funcao === 'admin' ? 'Administrador' : roles[person.funcao]?.name ?? person.funcao}</p>
            </div>
            {owner ? <span className="flex items-center gap-1 text-xs text-slate-600"><LockKeyhole size={14} /> Protegido</span>
              : <div className="flex flex-wrap gap-2">
                {person.ativo && (person.login || !person.vinculado) && <button type="button" className="button button-secondary button-small" disabled={busy || !!editing}
                  onClick={() => { setAccount(person); setCredential(undefined); setAccountError('') }}>
                  {person.login ? 'Gerar nova senha' : 'Criar login'}
                </button>}
                <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => select(person)}
                  aria-label={'Editar acesso de ' + person.nome}><Pencil size={15} aria-hidden="true" /> Editar</button>
              </div>}
          </li>
        })}
      </ul>
      <p className="flex items-start gap-2 border-t border-line p-4 text-xs leading-relaxed text-slate-600">
        <ShieldCheck className="shrink-0" size={17} /> Apenas o proprietário administra contas. O Financeiro e outras operações seguem as permissões da função.
      </p>
    </article>
    {batch && <Modal title={issued ? 'Senhas temporárias da equipe' : 'Ativar os logins preparados'} close={closeBatch}>
      <div className="grid gap-3">
        {issued ? <>
          {!!issued.length && <p>Mostre ou copie uma senha de cada vez e entregue só à pessoa certa. Ao fechar, as senhas deixam de aparecer.</p>}
          <ul className="grid gap-2">
            {issued.map(item => <li key={item.login} className="grid gap-1 rounded-lg border border-line p-2">
              <strong>{item.nome} · {item.login}</strong>
              {shown === item.login && <code className="select-text wrap-anywhere">{item.senha}</code>}
              <button type="button" className="button button-secondary button-small justify-self-start"
                onClick={() => setShown(shown === item.login ? undefined : item.login)}>
                {shown === item.login ? 'Ocultar senha' : 'Mostrar senha'}
              </button>
            </li>)}
          </ul>
          {!!batchFailed.length && <p role="alert">Não foi possível confirmar: {batchFailed.join(', ')}. Atualize a lista e tente pelo cadastro individual.</p>}
          <button type="button" className="button button-primary justify-self-end" onClick={closeBatch}>Fechar e ocultar senhas</button>
        </> : <>
          <p>Serão criados estes acessos com senhas individuais. Ninguém receberá e-mail.</p>
          <ul className="ml-5 grid list-disc gap-1 text-sm">
            {batch.map(p => <li key={p.id}>{p.nome} · <code>{p.login_sugerido}</code></li>)}
          </ul>
          <button type="button" className="button button-primary justify-self-end" onClick={() => void issuePrepared()} disabled={busy}>
            {busy ? 'Criando…' : 'Criar contas e senhas'}
          </button>
        </>}
      </div>
    </Modal>}
    {account && <Modal title={credential ? 'Senha temporária' : account.login ? 'Gerar nova senha?' : 'Criar login'} close={closeAccount}>
      {credential ? <div className="grid gap-3">
        <p>Entregue estas informações somente a {account.nome}. A senha será trocada no primeiro acesso e não aparecerá novamente ao fechar.</p>
        <dl className="grid gap-2 rounded-lg bg-brand-50 p-3 text-sm">
          <dt className="font-bold">Usuário</dt><dd className="select-text wrap-anywhere font-mono">{credential.login}</dd>
          <dt className="font-bold">Senha temporária</dt><dd className="select-text wrap-anywhere font-mono">{credential.senha_temporaria}</dd>
        </dl>
        <button type="button" className="button button-primary" onClick={closeAccount} disabled={busy}>Fechar e ocultar senha</button>
      </div> : <form onSubmit={issueAccount} className="grid gap-3">
        <p>{account.nome}{account.login && ' · ' + account.login}</p>
        {account.login
          ? <p>A senha anterior deixará de funcionar. A pessoa precisará trocar a senha temporária no próximo acesso.</p>
          : <label className="form-label">Nome de usuário
              <input className="field" name="login" type="text" defaultValue={account.login_sugerido ?? undefined} autoCapitalize="none" spellCheck={false} autoComplete="off" required maxLength={40} />
            </label>}
        {accountError && <p role="alert" className="form-error">{accountError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button button-secondary" disabled={busy} onClick={closeAccount}>Cancelar</button>
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Aguarde…' : account.login ? 'Gerar senha' : 'Criar login e senha'}</button>
        </div>
      </form>}
    </Modal>}
  </div>
}
