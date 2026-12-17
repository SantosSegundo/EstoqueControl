import { useCallback, useEffect, useState, useRef } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Delivery, DeliveryDraft } from './model'
import { Deliveries } from './Deliveries'

type Region = { nome: string; ativa: boolean; id: number }
export function EntregasCloud({
  client,
  active,
  open,
  close,
}: {
  client: SupabaseClient
  active: boolean
  open: boolean
  close: () => void
}) {
  const [regions, setRegions] = useState<Region[]>([])
  const [admin, setAdmin] = useState(false)
  const [list, setList] = useState<Delivery[]>([])
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const sequence = useRef(0)
  const load = useCallback(async () => {
    const request = ++sequence.current
    const [r, m] = await Promise.all([
      client.from('regioes').select('*').order('nome'),
      client.from('estoquecontrol_membros').select('administrador').single(),
    ])
    if (r.error || m.error) {
      setError('Falha ao consultar regiões.')
      return
    }
    const rows: Delivery[] = []
    for (let start = 0; ; start += 500) {
      const { data, error } = await client
        .from('entregas')
        .select('*,entrega_itens(item,posicao)')
        .order('id')
        .range(start, start + 499)
      if (error) {
        setError('Falha ao consultar entregas.')
        return
      }
      for (const d of data)
        rows.push({
          ...d.dados,
          id: d.id,
          versao: d.versao,
          concluida: d.concluida,
          responsavel: d.responsavel,
          items: d.entrega_itens
            .sort((a: { posicao: number }, b: { posicao: number }) => a.posicao - b.posicao)
            .map((x: { item: unknown }) => x.item),
        })
      if (data.length < 500) break
    }
    if (request !== sequence.current) return
    setRegions(r.data)
    setAdmin(m.data.administrador)
    setList(rows)
  }, [client])
  useEffect(() => {
    if (!active) return
    void load()
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [active, load])
  async function region(nome: string, ativa: boolean) {
    nome = nome.trim().replace(/\s+/g, ' ')
    if (!nome || (!ativa && !confirm('Excluir ' + nome + ' dos novos cadastros?'))) return
    const old = regions.find((r) => r.nome.toLowerCase() === nome.toLowerCase())
    const { error } = old
      ? await client.from('regioes').update({ ativa }).eq('id', old.id)
      : await client.from('regioes').insert({ nome })
    if (error) {
      setError('Não foi possível salvar a região.')
      return
    }
    setName('')
    setError('')
    await load()
  }
  const names = regions.filter((r) => r.ativa).map((r) => r.nome)
  const manager = admin && (
    <details className="panel mb-4 p-4">
      <summary className="cursor-pointer font-semibold">Gerenciar regiões</summary>
      <form
        className="my-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void region(name, true)
        }}
      >
        <input
          className="field"
          placeholder="Região, cidade - UF"
          aria-label="Nova região"
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="button button-primary">Adicionar</button>
      </form>
      {names.map((n) => (
        <p className="flex justify-between py-2" key={n}>
          {n}
          <button onClick={() => region(n, false)}>Excluir</button>
        </p>
      ))}
    </details>
  )
  async function create(draft: DeliveryDraft) {
    if (list.some((d) => d.dav === draft.dav) && !confirm('DAV já cadastrado. Criar outra entrega?')) return false
    const { error } = await client.functions.invoke('balcao', { body: { op: 'criar', draft } })
    if (error) return false
    await load()
    return true
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <Deliveries
        {...{ active, open, close, create, manager, client }}
        names={names}
        deliveries={list}
        update={async (id, changes) => {
          const { error } = await client.rpc('alterar_entrega', {
            chave: id,
            revisao: list.find((d) => d.id === id)?.versao,
            mudanca: changes,
          })
          setError(error ? 'Falha ou edição simultânea. Confira os dados e tente novamente.' : '')
          await load()
        }}
      />
    </>
  )
}
