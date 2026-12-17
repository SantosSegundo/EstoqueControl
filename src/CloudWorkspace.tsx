import { Banco } from './Banco'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentType, FormEvent, ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { Cloud, LogOut, RefreshCw } from 'lucide-react'
import logo from './assets/sao-paulo-tintas.png'
import { createEmptyStore, readStore } from './model'
import type { Store } from './model'
import { decodeFinanceMonth } from './finance'
import type { ReadFinanceMonth } from './finance'
import type { ChangeStore, Role, WorkspaceProps } from './workspace'

type CloudRow = { funcao: Role; payload: Store | null; revision: number; write_id: string | null }
type Draft = { funcao: Role; payload: Store; revision: number; writeId: string }
const columns = 'payload, revision, write_id'

function painel(value: unknown): CloudRow | null {
  const row = value as CloudRow | null
  if (!row || !['admin', 'vendedor', 'consulta', 'entregas'].includes(row.funcao)) return null
  return row
}

function readPanel(client: SupabaseClient, row?: CloudRow) {
  return client.rpc('estoquecontrol_ler_painel', {
    p_revisao: row?.revision ?? null, p_funcao: row?.funcao ?? null,
  })
}
const initialLinkType = new URLSearchParams(window.location.hash.slice(1)).get('type')
let inviteHandled = false
let clientCache: { url: string; key: string; client: SupabaseClient } | undefined

function isPublicKey(key: string) {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true
  try {
    const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload)).role === 'anon'
  } catch {
    return false
  }
}

function getClient(url: string, key: string) {
  try {
    const endpoint = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    if (endpoint.username || endpoint.password || (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) || !isPublicKey(key)) {
      return null
    }
    if (clientCache?.url === url && clientCache.key === key) return clientCache.client
    const client = createClient(url, key)
    clientCache = { url, key, client }
    return client
  } catch {
    return null
  }
}

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-4 text-ink">
      <section className="panel grid w-full max-w-md gap-4 p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <img className="w-16 shrink-0 rounded-lg" src={logo} alt="São Paulo Tintas Home Center" />
          <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        </div>
        {children}
      </section>
    </main>
  )
}

export default function CloudWorkspace({ url, publishableKey, Workspace }: {
  url: string; publishableKey: string; Workspace: ComponentType<WorkspaceProps>
}) {
  const client = getClient(url, publishableKey)
  if (!client) return <Gate title="Configuração do Supabase">
    <p role="alert">Informe a URL do projeto e a chave pública do Supabase no arquivo de configuração.</p>
  </Gate>
  return <AuthenticatedWorkspace client={client} Workspace={Workspace} />
}

function AuthenticatedWorkspace({ client, Workspace }: { client: SupabaseClient; Workspace: ComponentType<WorkspaceProps> }) {
  const [session, setSession] = useState<Session | null>()
  const [authError, setAuthError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [working, setWorking] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [settingPassword, setSettingPassword] = useState(false)

  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((event, current) => {
      if (event === 'PASSWORD_RECOVERY' || (current && initialLinkType === 'invite' && !inviteHandled)) {
        inviteHandled = true
        setSettingPassword(true)
      }
      setSession(current)
    })
    return () => data.subscription.unsubscribe()
  }, [client])

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setAuthError('')
    setFeedback('')
    setWorking(true)
    try {
      const email = String(form.get('email') ?? '').trim()
      if (recovering) {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + window.location.pathname,
        })
        if (error) throw error
        setFeedback('Se a conta estiver cadastrada, você receberá um link para definir a senha.')
        return
      }
      const { error } = await client.auth.signInWithPassword({
        email,
        password: String(form.get('password') ?? ''),
      })
      if (error) setAuthError('Não foi possível entrar. Confira o e-mail e a senha da sua conta.')
    } catch {
      setAuthError('Não foi possível acessar o Supabase. Confira sua conexão.')
    } finally {
      setWorking(false)
    }
  }

  async function definePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    if (password !== form.get('confirm')) {
      setAuthError('As senhas precisam ser iguais.')
      return
    }
    setWorking(true)
    setAuthError('')
    try {
      const { error } = await client.auth.updateUser({ password })
      if (error) {
        setAuthError('O Supabase não aceitou a senha. Tente usar uma senha diferente com pelo menos oito caracteres.')
        return
      }
      setSettingPassword(false)
    } catch {
      setAuthError('Não foi possível salvar a senha. Confira a conexão.')
    } finally {
      setWorking(false)
    }
  }

  async function signOut() {
    setAuthError('')
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) setAuthError('Não foi possível encerrar a sessão. Tente novamente.')
  }

  if (session === undefined) return <Gate title="EstoqueControl"><p role="status">Verificando sessão…</p></Gate>
  if (session && settingPassword) return <Gate title="Defina sua senha">
    <form className="grid gap-4" onSubmit={definePassword}>
      <label className="form-label">Nova senha<input className="field" type="password" name="password" minLength={8} autoComplete="new-password" required /></label>
      <label className="form-label">Confirmar senha<input className="field" type="password" name="confirm" minLength={8} autoComplete="new-password" required /></label>
      {authError && <p className="form-error" role="alert">{authError}</p>}
      <button className="button button-primary disabled:opacity-50" disabled={working} type="submit">{working ? 'Salvando…' : 'Salvar senha'}</button>
    </form>
  </Gate>
  if (session) return <SharedStore key={session.user.id} userId={session.user.id} client={client} Workspace={Workspace} signOut={signOut} authError={authError} />
  return <Gate title={recovering ? 'Redefinir senha' : 'Entrar no EstoqueControl'}>
    <form className="grid gap-4" onSubmit={submitLogin}>
      <label className="form-label">E-mail<input className="field" type="email" name="email" autoComplete="username" required /></label>
      {!recovering && <label className="form-label">Senha<input className="field" type="password" name="password" autoComplete="current-password" required /></label>}
      {authError && <p className="form-error" role="alert">{authError}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <button className="button button-primary disabled:opacity-50" disabled={working} type="submit">
        {working ? 'Aguarde…' : recovering ? 'Enviar link' : 'Entrar'}
      </button>
      <button className="button button-secondary" disabled={working} type="button" onClick={() => {
        setRecovering((current) => !current)
        setAuthError('')
        setFeedback('')
      }}>{recovering ? 'Voltar ao login' : 'Esqueci minha senha'}</button>
    </form>
  </Gate>
}

function SharedStore({ client, Workspace, signOut, authError, userId }: {
  userId: string
  client: SupabaseClient; Workspace: ComponentType<WorkspaceProps>; signOut: () => Promise<void>; authError: string
}) {
  const readFinanceMonth = useCallback<ReadFinanceMonth>(async (month, signal) => {
    const {data,error}=await client.rpc('estoquecontrol_ler_financeiro', {p_mes:month+'-01'}).abortSignal(signal)
    if (error) throw new Error('Não foi possível consultar o financeiro.')
    return decodeFinanceMonth(data,month)
  },[client])
  const [row, setRow] = useState<CloudRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [problem, setProblem] = useState('')
  const [conflict, setConflict] = useState(false)
  const [saved, setSaved] = useState(false)
  const operation = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setLoading(true)
    setProblem('')
    try {
      const { data, error } = await readPanel(client).abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (error) throw error
      setRow(painel(data))
      if (!painel(data)) setProblem('Acesso não liberado. Peça ao responsável para conferir seu cadastro e vincular sua conta.')
      setDraft(undefined)
      setConflict(false)
      setSaved(false)
    } catch {
      if (!controller.signal.aborted) setProblem('Não foi possível carregar os dados da loja. Confira a conexão e se a migração foi aplicada.')
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setLoading(false)
      }
    }
  }, [client])

  useEffect(() => {
    void load()
    return () => { operation.current?.abort(); operation.current = null }
  }, [load])

  useEffect(() => {
    if (draft || conflict || !row) return
    const controller = new AbortController()
    const refresh = async () => {
      if (operation.current || document.hidden) return
      const { data, error } = await readPanel(client, row).abortSignal(controller.signal)
      if (error || controller.signal.aborted || operation.current || data?.inalterado) return
      const next = painel(data)
      if (!next) setProblem('O acesso à loja foi suspenso. Consulte o responsável.')
      setRow(current => current === row ? next : current)
    }
    const timer = setInterval(refresh, row.funcao === 'admin' ? 120000 : 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [client, row, draft, conflict])

  async function persist(change: Draft) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setDraft(change)
    setSaving(true)
    setProblem('')
    setSaved(false)
    try {
      const owner = change.funcao === 'admin'
      const { data, error } = owner
        ? await client.from('estoquecontrol_loja').update({ payload: change.payload, write_id: change.writeId })
          .eq('id', 'loja').eq('revision', change.revision)
          .select(columns).abortSignal(controller.signal).maybeSingle()
        : await client.rpc('estoquecontrol_gravar_painel', {
          p_revisao: change.revision, p_escrita: change.writeId, p_funcao: change.funcao,
          p_lista: change.funcao === 'vendedor' ? change.payload.pedidos : change.payload.deliveries,
          p_ultimo: change.funcao === 'vendedor' ? change.payload.ultimoPedidoId ?? null : null,
        }).abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (error?.code === '42501') {
        setRow(null)
        setDraft(undefined)
        setProblem('Seu acesso mudou. Recarregue para consultar as permissões atuais.')
        return
      }
      if (error) throw error
      const updated = painel(owner && data ? { ...data, funcao: 'admin' } : data)
      if (updated) {
        setRow(updated)
      } else {
        const latest = await readPanel(client).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (latest.error) throw latest.error
        const fresh = painel(latest.data)
        if (!fresh || fresh.funcao !== change.funcao) {
          setRow(null)
          setDraft(undefined)
          setProblem('Seu acesso mudou. Recarregue para consultar as permissões atuais.')
          return
        }
        if (fresh.write_id !== change.writeId) {
          setConflict(true)
          setProblem('Os dados da loja mudaram em outro dispositivo. Atualize antes de refazer esta alteração.')
          return
        }
        setRow(fresh)
      }
      setDraft(undefined)
      setSaved(true)
    } catch {
      if (!controller.signal.aborted) setProblem('O Supabase não confirmou o salvamento. Tente de novo ou recarregue os dados da loja.')
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setSaving(false)
      }
    }
  }

  function save(payload: Store) {
    if (!row || row.funcao === 'consulta' || draft || operation.current) return
    void persist({ funcao: row.funcao, payload, revision: row.revision, writeId: crypto.randomUUID() })
  }

  const setStore: ChangeStore = (update) => {
    if (row?.payload) save(update(row.payload))
  }
  const signOutButton = <button className="button button-secondary button-small" type="button"
    disabled={!!draft || saving} onClick={signOut}><LogOut size={16} aria-hidden="true" /> Sair</button>

  const recovery = <>
    {(problem || authError) && <p className="form-error" role="alert">{problem || authError}</p>}
    {(draft || problem) && !saving && !loading && <div className="flex flex-wrap gap-2">
      {draft && !conflict && <button className="button button-primary" type="button" onClick={() => persist(draft)}>Tentar salvar novamente</button>}
      <button className="button button-secondary" type="button" onClick={load}>{draft ? 'Descartar alteração e recarregar' : 'Tentar carregar novamente'}</button>
    </div>}
  </>

  if (!row || !row.payload) return (
    <Gate title="Dados da loja">
      {loading ? <p role="status">Carregando dados do Supabase…</p> : (
        <>
          {saving && <p role="status">Salvando dados iniciais…</p>}
          {recovery}
          {row && !draft && <>
            <p>Escolha como iniciar a base compartilhada.</p>
            <button className="button button-primary" type="button" onClick={() => save(createEmptyStore())}>Iniciar com painel vazio</button>
            <button className="button button-secondary" type="button" onClick={() => save(readStore())}>Importar entregas e pedidos deste navegador</button>
            <p className="text-xs text-slate-600">Os produtos serão recebidos pela integração de estoque.</p>
          </>}
          {signOutButton}
        </>
      )}
    </Gate>
  )

  return (
    <>
      {(loading || saving || problem || authError) && <div className="grid gap-2 border-b border-line bg-surface p-3 text-sm">
        {saving && <p role="status">Salvando no Supabase…</p>}
        {loading && <p role="status">Atualizando dados da loja…</p>}
        {recovery}
      </div>}
      <div inert={!!draft || loading}>
        <Banco.Provider value={client}>
        <Workspace key={row.funcao} role={row.funcao} store={draft?.payload ?? row.payload} setStore={setStore} storageNote="Dados compartilhados via Supabase." financeStorageScope={userId} readFinanceMonth={row.funcao === 'admin' ? readFinanceMonth : undefined}
          connectionActions={
            <>
              <span className="demo-pill" role="status"><Cloud size={15} aria-hidden="true" /> {saved ? 'Salvo no Supabase' : 'Supabase conectado'}</span>
              <button className="button button-secondary button-small" type="button" onClick={load}>
                <RefreshCw size={16} aria-hidden="true" /> Atualizar dados
              </button>
              {signOutButton}
            </>
          } /></Banco.Provider>
      </div>
    </>
  )
}
