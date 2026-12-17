import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CircleHelp, LockKeyhole, Pencil, RefreshCw, ShieldCheck, UserPlus, UsersRound } from 'lucide-react'
import type { Role } from './workspace'

const roles = {
  vendedor: { name: 'Vendedor', detail: 'Consulta o estoque, usa a tintometria e pode criar e editar pedidos da equipe, sem excluí-los.' },
  consulta: { name: 'Consulta de estoque', detail: 'Consulta produtos e saldos. Não altera os mínimos nem vê pedidos ou entregas.' },
  entregas: { name: 'Entregas', detail: 'Consulta clientes e endereços, cadastra entregas e atualiza a situação, o veículo e a localização. Não pode excluir entregas.' },
}
type TeamMember = {
  id: string; versao: number; nome: string; email: string; funcao: Role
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
    const email = String(formData.get('email')).trim().toLowerCase()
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
      const current = (data as TeamMember[]).find(item => item.email === email)
      select()
      setMessage(!current?.ativo ? 'Acesso bloqueado.' : current.vinculado
        ? 'Cadastro salvo e acesso liberado para a conta confirmada.'
        : 'Cadastro salvo, ainda sem acesso. Após a confirmação da conta, edite e salve novamente para vinculá-la.')
    } catch {
      setError('Falha de conexão. Atualize a lista antes de tentar de novo.')
    } finally { setBusy(false) }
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
        <label className="form-label">E-mail de acesso
          <input className="field read-only:opacity-75" type="email" name="email" required maxLength={254}
            autoComplete="off" readOnly={editing?.emailFixo} defaultValue={editing?.email} />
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
        <p className="text-xs leading-relaxed text-slate-600">Ao salvar, uma conta já confirmada com esse e-mail pode receber acesso imediatamente. Nenhum convite será enviado.</p>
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
          <li>Cadastre o e-mail aqui. Se ficar pendente, abra {usersUrl ? <a className="font-semibold text-brand-800 underline" href={usersUrl} target="_blank" rel="noreferrer">Usuários no Supabase</a> : 'Authentication → Users no Supabase'} com sua conta de administrador.</li>
          <li>Em “Add user”, escolha “Send invitation” para esse e-mail. A pessoa deve aceitar o convite e definir a própria senha.</li>
          <li>Volte aqui, clique em “Editar” e salve o cadastro com o acesso permitido. Confira se o status mudou para “Ativo”.</li>
        </ol>
      </details>
    </div>
    <article className="panel min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-bold"><UsersRound size={19} aria-hidden="true" /> Equipe ({team.length})</h2>
        <button type="button" className="button button-secondary button-small" disabled={busy || !!editing} onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" /> Atualizar lista
        </button>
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
              <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">{person.email}</p>
              <p className="mt-2 text-xs font-semibold text-brand-800">{person.funcao === 'admin' ? 'Administrador' : roles[person.funcao].name}</p>
            </div>
            {owner ? <span className="flex items-center gap-1 text-xs text-slate-600"><LockKeyhole size={14} /> Protegido</span>
              : <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => select(person)}
                aria-label={'Editar acesso de ' + person.nome}><Pencil size={15} aria-hidden="true" /> Editar</button>}
          </li>
        })}
      </ul>
      <p className="flex items-start gap-2 border-t border-line p-4 text-xs leading-relaxed text-slate-600">
        <ShieldCheck className="shrink-0" size={17} /> Apenas o proprietário tem acesso a Admin, Financeiro e Integrações.
      </p>
    </article>
  </div>
}
