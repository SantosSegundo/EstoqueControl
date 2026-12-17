import { EntregaDados } from './EntregaDados'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useRef, useEffect } from 'react'
import { lazy, Suspense, useMemo, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { ClipboardCheck, Clock3, Map, MapPin, Trash2, Truck } from 'lucide-react'
import { deliveryStatuses, deliveryVehicles, regions, scheduleOrder } from './model'
import type { Delivery, DeliveryDraft } from './model'
import { FormActions, Modal, SelectField } from './ui'

const DeliveryMap = lazy(() => import('./DeliveryMap'))

const views = [
  { id: 'agenda', label: 'Agenda', icon: Clock3 },
  { id: 'regions', label: 'Por região', icon: MapPin },
  { id: 'map', label: 'Mapa', icon: Map },
  { id: 'history', label: 'Histórico', icon: Clock3 },
] as const
export type UpdateDelivery = (
  id: number,
  changes: Partial<Pick<Delivery, 'status' | 'vehicle' | 'coordinates'>>,
) => void

export function Deliveries({
  deliveries,
  create,
  remove,
  readOnly = false,
  update,
  active,
  open,
  close,
  names = [...regions],
  manager,
  client,
}: {
  names?: string[]
  manager?: React.ReactNode
  client?: SupabaseClient
  deliveries: Delivery[]
  remove?: (item: Delivery) => void
  readOnly?: boolean
  create: (draft: DeliveryDraft) => void | Promise<boolean>
  update: UpdateDelivery
  active: boolean
  open: boolean
  close: () => void
}) {
  const [view, setView] = useState<(typeof views)[number]['id']>('agenda')
  const [selected, confirm] = useState<Delivery>()
  const askToRemove = remove ? (item: Delivery) => confirm(item) : undefined
  const [search, searchFor] = useState('')
  const history = deliveries
    .filter(
      (d) =>
        d.status === 'Entregue' && (d.customer + ' ' + d.dav).toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => (b.concluida || '').localeCompare(a.concluida || ''))
  const ordered = useMemo(
    () => deliveries.filter((d) => d.status !== 'Entregue').sort((a, b) => scheduleOrder(a) - scheduleOrder(b)),
    [deliveries],
  )
  const allRegions = [...new Set([...names, ...ordered.map((item) => item.region)])]

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const tabs = views.filter(({id}) => !readOnly || id !== 'map')
    const current = tabs.findIndex(({ id }) => id === view)
    const offset = event.key === 'ArrowLeft' ? -1 : 1
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (current + offset + tabs.length) % tabs.length
    setView(tabs[index].id)
    document.getElementById(`delivery-tab-${tabs[index].id}`)?.focus()
  }

  return (
    <>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="tablist"
        aria-label="Organização das entregas"
        onKeyDown={onTabKey}
      >
        {views.filter(({id}) => !readOnly || id !== 'map').map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="button button-secondary delivery-tab"
            id={`delivery-tab-${id}`}
            aria-selected={view === id}
            aria-controls={`delivery-panel-${id}`}
            tabIndex={view === id ? 0 : -1}
            onClick={() => setView(id)}
          >
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <section
        role="tabpanel"
        id="delivery-panel-agenda"
        aria-labelledby="delivery-tab-agenda"
        hidden={view !== 'agenda'}
      >
        <DeliveryList heading="Por horário" items={ordered} askToRemove={askToRemove} update={readOnly ? undefined : update} showRegion />
      </section>
      <section
        role="tabpanel"
        id="delivery-panel-regions"
        aria-labelledby="delivery-tab-regions"
        hidden={view !== 'regions'}
      >
        {manager}
        <div className="work-grid">
          {allRegions.map((region) => (
            <DeliveryList
              key={region}
              heading={region}
              items={ordered.filter((item) => item.region === region)}
              askToRemove={askToRemove}
              update={readOnly ? undefined : update}
            />
          ))}
        </div>
      </section>
      <section role="tabpanel" id="delivery-panel-map" aria-labelledby="delivery-tab-map" hidden={view !== 'map'}>
        {active && view === 'map' && !readOnly && (
          <Suspense
            fallback={
              <p role="status" className="panel p-4 text-sm">
                Carregando o mapa…
              </p>
            }
          >
            <DeliveryMap deliveries={ordered.filter((d) => d.status !== 'Para Remarcar')} update={update} />
          </Suspense>
        )}
      </section>
      <section
        role="tabpanel"
        id="delivery-panel-history"
        aria-labelledby="delivery-tab-history"
        hidden={view !== 'history'}
      >
        <input
          type="search"
          aria-label="Buscar histórico"
          className="field mb-3"
          placeholder="Cliente ou DAV"
          value={search}
          onChange={(e) => searchFor(e.target.value)}
        />
        <DeliveryList heading="Histórico" items={history} askToRemove={askToRemove} update={readOnly ? undefined : update} showRegion />
      </section>
      {active && selected && remove && deliveries.includes(selected) && (
        <Modal title="Excluir esta entrega?" close={() => confirm(undefined)}>
          <p className="wrap-anywhere font-semibold">DAV {selected.dav} · {selected.customer}</p>
          <p className="mt-1 wrap-anywhere text-sm text-slate-600">{selected.address} · {selected.region} · {selected.time}</p>
          <p className="mt-3 text-sm">A entrega será excluída em todos os dispositivos. Não é possível desfazer.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className="button button-secondary" onClick={() => confirm(undefined)}>Cancelar</button>
            <button type="button" className="button bg-rose-700 text-white" onClick={() => {
              remove(selected)
              confirm(undefined)
            }}>Excluir entrega</button>
          </div>
        </Modal>
      )}
      {open && !readOnly && <DeliveryForm regions={names} client={client} close={close} create={create} />}
    </>
  )
}

function DeliveryList({
  heading,
  items,
  askToRemove,
  update,
  showRegion = false,
}: {
  heading: string
  items: Delivery[]
  askToRemove?: (item: Delivery) => void
  update?: UpdateDelivery
  showRegion?: boolean
}) {
  const Icon = showRegion ? Clock3 : MapPin
  return (
    <article className="panel min-w-0 overflow-hidden">
      <header className="group-header bg-brand-50 text-brand-800">
        <h2>
          <Icon size={17} aria-hidden="true" />
          {heading}
        </h2>
        <span>
          {items.length} {items.length === 1 ? 'entrega' : 'entregas'}
        </span>
      </header>
      {items.length ? (
        <ol className="divide-y divide-line px-3 sm:px-4">
          {items.map((item) => (
            <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 py-3">
              <span className="rounded-md bg-brand-50 px-2 py-1 text-xs font-bold text-brand-800 tabular-nums">
                {item.time || '—'}
              </span>
              <div className="wrap-anywhere">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <strong>{item.customer}</strong>
                  <span className="text-slate-600">DAV {item.dav}</span>
                  {showRegion && <span className="text-xs font-semibold text-brand-800">{item.region}</span>}
                </p>
                <EntregaDados item={item} />
                {item.notes && <p className="text-xs text-slate-600">OBS · {item.notes}</p>}
                {item.legacyDate && (
                  <p className="text-xs text-slate-600">{item.legacyDate.split('-').reverse().join('/')}</p>
                )}
                {askToRemove && (
                  <button type="button" className="button button-small mt-2 bg-rose-50 text-rose-800"
                    aria-label={'Excluir entrega DAV ' + item.dav} onClick={() => askToRemove(item)}>
                    <Trash2 size={15} aria-hidden="true" /> Excluir entrega
                  </button>
                )}
                {update && item.status !== 'Entregue' && (
                  <div className="mt-2.5 flex flex-wrap gap-2.5">
                    <label className="form-label min-w-36">
                      Situação
                      <SelectField
                        icon={ClipboardCheck}
                        aria-label={`Situação — DAV ${item.dav}`}
                        value={item.status}
                        onChange={(event) => {
                          const status = deliveryStatuses.find((value) => value === event.target.value)
                          if (status) update(item.id, { status })
                        }}
                      >
                        {deliveryStatuses.map((status) => (
                          <option key={status}>{status}</option>
                        ))}
                      </SelectField>
                    </label>
                    <label className="form-label min-w-36">
                      Veículo
                      <SelectField
                        icon={Truck}
                        aria-label={`Veículo — DAV ${item.dav}`}
                        value={item.vehicle ?? ''}
                        onChange={(event) => {
                          const vehicle = deliveryVehicles.find((value) => value === event.target.value)
                          if (vehicle) update(item.id, { vehicle })
                        }}
                      >
                        {!item.vehicle && (
                          <option value="" disabled>
                            A definir
                          </option>
                        )}
                        {deliveryVehicles.map((vehicle) => (
                          <option key={vehicle}>{vehicle}</option>
                        ))}
                      </SelectField>
                    </label>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="p-4 text-sm text-slate-600">
          {showRegion ? 'Nenhuma entrega cadastrada.' : 'Sem entregas nesta região.'}
        </p>
      )}
    </article>
  )
}

function DeliveryForm({
  close,
  create,
  regions,
  client,
}: {
  regions: string[]
  client?: SupabaseClient
  close: () => void
  create: (draft: DeliveryDraft) => void | Promise<boolean>
}) {
  const [error, setError] = useState('')

  const [dav, setDav] = useState('')
  const [cliente, setCliente] = useState('')
  const [data, setData] = useState<Partial<DeliveryDraft>>({})
  const seq = useRef(0)
  const consulta = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      consulta.current?.abort()
    },
    [],
  )
  const [requestId, newId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  function clear() {
    consulta.current?.abort()
    seq.current++
    newId(crypto.randomUUID())
    setData({})
    setError('')
  }
  async function lookup() {
    if (!client || !dav || !cliente) return
    consulta.current?.abort()
    consulta.current = new AbortController()
    const ticket = ++seq.current
    setData({})
    setError('Consultando…')
    const result = await client.functions.invoke('balcao', {
      signal: consulta.current.signal,
      body: { op: 'dav', dav, cliente },
    })
    if (ticket !== seq.current) return
    if (result.error) {
      setError('Confira o DAV, o cliente e a conexão.')
      return
    }
    setData(result.data)
    setError('')
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const read = (name: string) => String(form.get(name) ?? '').trim()
    const vehicle = deliveryVehicles.find((value) => value === read('vehicle'))
    const status = deliveryStatuses.find((value) => value === read('status'))
    const draft = {
      customer: read('customer'),
      dav: read('dav'),
      address: read('address'),
      region: read('region'),
      time: read('time'),
      notes: read('notes'),
    }
    if (
      !draft.customer ||
      !draft.dav ||
      !draft.address ||
      !draft.time ||
      !regions.some((region) => region === draft.region)
    ) {
      setError('Preencha cliente, DAV, endereço, cidade e horário.')
      return
    }
    if (!vehicle || !status) {
      setError('Selecione o veículo e a situação.')
      return
    }
    if (busy || (client && !data.items)) return
    setBusy(true)
    const saved = await create({ ...data, ...draft, vehicle, status, requestId, originalAddress: data.address })
    setBusy(false)
    if (saved === false) {
      setError('Entrega não salva. Confira o pedido e tente novamente.')
      return
    }
    close()
  }

  return (
    <Modal title="Cadastrar entrega" close={close}>
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="form-label">
            DAV
            <input
              className="field"
              name="dav"
              required
              autoFocus
              value={dav}
              onChange={(e) => {
                clear()
                setDav(e.target.value)
              }}
            />
          </label>
          {client && (
            <>
              <label className="form-label">
                Código do cliente
                <input
                  className="field"
                  required
                  value={cliente}
                  onChange={(e) => {
                    clear()
                    setCliente(e.target.value)
                  }}
                  onBlur={(e) => {
                    if (e.relatedTarget?.tagName !== 'BUTTON' && !data.items) void lookup()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void lookup()
                    }
                  }}
                />
              </label>
              <button className="button button-secondary" type="button" onClick={lookup}>
                Consultar DAV
              </button>
            </>
          )}
          <label className="form-label">
            Nome do cliente
            <input
              key={data.customer}
              defaultValue={data.customer}
              readOnly={!!client}
              className="field"
              name="customer"
              required
            />
          </label>
          <label className="form-label sm:col-span-2">
            Endereço de entrega
            <input key={data.address} defaultValue={data.address} className="field" name="address" required />
          </label>
          {data.items?.map((i, n) => (
            <p key={n}>
              {i.quantity} × {i.name}
            </p>
          ))}
          <label className="form-label">
            Região
            <SelectField icon={MapPin} name="region" required defaultValue="">
              <option value="" disabled>
                Selecione a região
              </option>
              {regions.map((region) => (
                <option key={region}>{region}</option>
              ))}
            </SelectField>
          </label>
          <label className="form-label">
            Horário
            <input className="field" name="time" type="time" required />
          </label>
          <label className="form-label">
            Veículo
            <SelectField icon={Truck} name="vehicle" required defaultValue="">
              <option value="" disabled>
                Selecione o veículo
              </option>
              {deliveryVehicles.map((vehicle) => (
                <option key={vehicle}>{vehicle}</option>
              ))}
            </SelectField>
          </label>
          <label className="form-label">
            Situação
            <SelectField icon={ClipboardCheck} name="status" defaultValue="Separado">
              {deliveryStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </SelectField>
          </label>
          <label className="form-label sm:col-span-2">
            Observações (OBS)
            <textarea className="field resize-y" name="notes" maxLength={240} placeholder="Opcional" rows={2} />
          </label>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <fieldset disabled={busy || (!!client && !data.items)}>
          <FormActions close={close} submit="Salvar entrega" />
        </fieldset>
      </form>
    </Modal>
  )
}
