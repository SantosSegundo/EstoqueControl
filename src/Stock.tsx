import { classifyStock, normalizeSearch, stockBrands as brands } from './stockLines'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { BellRing, CircleCheck, Clock3, LayoutGrid, OctagonAlert, PackageSearch, Pencil, Tag, TriangleAlert } from 'lucide-react'
import { daysWithoutStock, deficit, stockStatus } from './model'
import type { Product, StockStatus } from './model'
import { FormActions, Modal, SelectField } from './ui'

const groups = {
  zero: { label: 'Sem estoque', itemLabel: 'Sem estoque', icon: OctagonAlert, color: 'bg-rose-50 text-rose-800' },
  low: { label: 'Abaixo do mínimo com saldo', itemLabel: 'Abaixo do mínimo', icon: TriangleAlert, color: 'bg-amber-50 text-amber-900' },
  minimum: { label: 'No mínimo', itemLabel: 'No mínimo', icon: BellRing, color: 'bg-amber-50 text-amber-900' },
  ok: { label: 'Em dia', itemLabel: 'Em dia', icon: CircleCheck, color: 'bg-emerald-50 text-emerald-800' },
  unreported: { label: 'Sem dados para alerta', itemLabel: 'Sem dados para alerta', icon: PackageSearch, color: 'bg-slate-100 text-slate-700' },
} satisfies Record<StockStatus, { label: string; itemLabel: string; icon: typeof BellRing; color: string }>


export function Stock({ products, setMinimum, openIntegrations, readOnly = false }: {
  readOnly?: boolean; products: Product[]; setMinimum: (id: string, minimum: number) => void; openIntegrations?: () => void
}) {
  const [brand, setBrand] = useState('')
  const [search, setSearch] = useState('')
  const [balance, setBalance] = useState('all')
  const [urgency, setUrgency] = useState('all')
  const [view, setView] = useState('color')
  const [line, setLine] = useState('')
  const [volume, setVolume] = useState('')
  const listByBrand = view === 'brand'
  const [editing, setEditing] = useState<Product | null>(null)
  const catalog = useMemo(() => classifyStock(products), [products])
  const currentBrand = catalog.filter(item => !brand || item.brand === brand)
  const lines = [...new Set(currentBrand.map(item => item.line))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const selectedLine = lines.includes(line) ? line : ''
  const enamel = selectedLine.startsWith('Esmalte ')
  const searchTerms = normalizeSearch(search).trim().split(/\s+/).filter(Boolean)
  const results = currentBrand.filter((item) =>
    (!selectedLine || item.line === selectedLine) &&
    (!enamel || !volume || item.volume === volume) &&
    (balance === 'all' || (balance === 'available' && item.physical !== null && item.physical > 0) ||
      (balance === 'unavailable' && item.physical !== null && item.physical <= 0) || (balance === 'unknown' && item.physical === null)) &&
    searchTerms.every(term => item.searchText.includes(term)) &&
    (urgency === 'all' || (urgency === 'low' ? deficit(item) > 0 : urgency === stockStatus(item))),
  )
  const byPackage = new Map<string, typeof results>()
  if (view === 'color') {
    for (const item of results) {
      const key = [item.line, item.brand, item.volume || '· Embalagem não informada'].join(' ')
      const variants = byPackage.get(key)
      if (variants) variants.push(item)
      else byPackage.set(key, [item])
    }
  }
  const sections = listByBrand
    ? brands.map((name) => ({
        key: name,
        label: name,
        icon: Tag,
        color: 'bg-brand-50 text-brand-800',
        items: results.filter((item) => item.brand === name),
      }))
    : Object.entries(groups).map(([key, { label, icon, color }]) => ({
        key, label, icon, color,
        items: results.filter((item) => stockStatus(item) === key),
      }))
  const close = () => setEditing(null)

  function saveMinimum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const minimum = Number(new FormData(event.currentTarget).get('minimum'))
    if (!Number.isInteger(minimum) || minimum < 0 || minimum > 9999) return
    setMinimum(editing.id, minimum)
    close()
  }

  if (!products.length) return (
    <div className="panel grid justify-items-start gap-3 p-5">
      <PackageSearch size={23} className="text-brand-700" aria-hidden="true" />
      <div>
        <h2 className="font-semibold">Nenhum produto no estoque</h2>
        <p className="mt-1 text-sm text-slate-600">Os produtos aparecem aqui após a sincronização com o sistema da loja.</p>
      </div>
      {openIntegrations && <button type="button" className="button button-secondary" onClick={openIntegrations}>Ver integração de estoque</button>}
    </div>
  )

  return (
    <>
      <div className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="form-label min-w-48 flex-1">Buscar produto
          <input className="field" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome ou código do ERP" />
        </label>
        <label className="form-label min-w-40 flex-1 sm:flex-none">Marca
          <SelectField icon={Tag} value={brand} onChange={(event) => {
            setBrand(event.target.value)
            setLine('')
            setVolume('')
          }}>
            <option value="">Todas as marcas</option>
            {brands.map((name) => <option key={name} value={name}>{name}</option>)}
          </SelectField>
        </label>
        <label className="form-label min-w-40 flex-1">Linha
          <SelectField icon={Tag} value={selectedLine} onChange={(event) => {
            setLine(event.target.value)
            setVolume('')
            if (event.target.value) setView('color')
          }}>
            <option value="">Todas as linhas</option>
            {lines.map(name => <option key={name} value={name}>{name}</option>)}
          </SelectField>
        </label>
        {enamel && <label className="form-label min-w-40 flex-1 sm:flex-none">Embalagem
          <SelectField icon={PackageSearch} value={volume} onChange={event => setVolume(event.target.value)}>
            <option value="">Todas</option>
            <option value="750 ml">750 ml</option>
            <option value="3 L">3 L</option>
          </SelectField>
        </label>}
        <label className="form-label min-w-40 flex-1 sm:flex-none">Saldo físico
          <SelectField icon={PackageSearch} value={balance} onChange={(event) => setBalance(event.target.value)}>
            <option value="all">Todos os saldos</option>
            <option value="available">Com estoque</option>
            <option value="unavailable">Sem estoque</option>
            <option value="unknown">Saldo não informado</option>
          </SelectField>
        </label>
        <label className="form-label min-w-40 flex-1 sm:flex-none">Urgência
          <SelectField icon={BellRing} value={urgency} onChange={(event) => setUrgency(event.target.value)}>
            <option value="all">Todas as situações</option>
            <option value="zero">Sem estoque</option>
            <option value="low">Abaixo do mínimo</option>
            <option value="minimum">No mínimo</option>
            <option value="ok">Em dia</option>
            <option value="unreported">Sem dados para alerta</option>
          </SelectField>
        </label>
        <label className="form-label min-w-40 flex-1 sm:flex-none">Visualização
          <SelectField icon={LayoutGrid} value={view} onChange={(event) => setView(event.target.value)}>
            <option value="urgency">Por urgência</option>
            <option value="brand">Lista por marca</option>
            <option value="color">Cores por linha</option>
          </SelectField>
        </label>
        <p role="status" className="text-sm text-slate-600 sm:ml-auto sm:pb-2">{results.length} {results.length === 1 ? 'produto' : 'produtos'} · {results.filter((item) => deficit(item) > 0).length} abaixo do mínimo</p>
      </div>
      <div className="stock-results" key={[brand, selectedLine, volume, view, balance, urgency, search].join('|')}>
        {view === 'color' && results.length > 0 && <div className="panel overflow-hidden">
          <div className="group-header bg-brand-50 text-brand-800"><h2>Linha e embalagem</h2><span>Saldo físico</span></div>
          <div className="stock-scroll divide-y divide-line" role="region" aria-label="Cores por linha" tabIndex={0}>
            {[...byPackage.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).map(([key, variants]) => {
              variants.sort((a, b) => a.color.localeCompare(b.color, 'pt-BR'))
              const total = variants.every(item => item.physical !== null)
                ? variants.reduce((sum, item) => sum + (item.physical ?? 0), 0) : null
              return <details key={key}>
                <summary className="cursor-pointer px-4 py-3 text-sm">
                  <strong className="float-right ml-2 tabular-nums">{total?.toLocaleString('pt-BR') ?? '—'} un.</strong>
                  <strong>{key}</strong>
                  <span className="ml-2 text-xs text-slate-600">{variants.length} {variants.length === 1 ? 'produto' : 'produtos'}</span>
                </summary>
                {variants.map(item => <div key={item.id} className="flex items-center gap-3 border-t border-line px-4 py-2 text-sm">
                  <div className="min-w-0 flex-1"><strong>{item.color}</strong>{item.color !== item.name && <p className="text-xs text-slate-600">{item.name}</p>}<p className="text-xs text-slate-600">Código {item.id} · Mínimo {item.minimum ?? '—'} · {groups[stockStatus(item)].itemLabel}</p></div>
                  <strong>{item.physical ?? '—'} un.</strong>
                  {!readOnly && <button type="button" className="icon-button" aria-label={`Ajustar mínimo de ${item.name}`} onClick={() => setEditing(item)}><Pencil size={15} /></button>}
                </div>)}
              </details>
            })}
          </div>
        </div>}
        <div className="work-grid">
        {view !== 'color' && sections.map(({ key, label, icon: Icon, color, items }) => {
          if (!items.length) return null
          return (
            <article className="panel min-w-0 overflow-hidden" key={key}>
              <header className={`group-header ${color}`}><h2><Icon size={17} aria-hidden="true" />{label}</h2><span>{items.length}</span></header>
              <ul className="stock-scroll divide-y divide-line" tabIndex={0} aria-label={label}>
                {items.map((item) => {
                  const days = daysWithoutStock(item)
                  const missing = deficit(item)
                  const status = stockStatus(item)
                  const { icon: StatusIcon, itemLabel, color: statusColor } = groups[status]
                  return (
                    <li key={item.id} className="stock-row relative p-3 pr-15 sm:py-4 sm:pl-4">
                      <div className="min-w-0">
                        <p className="font-semibold">{item.name}{item.size && ` · ${item.size}`}</p>
                        <p className="text-xs text-slate-600">{!listByBrand && `${item.brand} · `}Código {item.id}</p>
                      </div>
                        <p className="stock-amounts">
                          <span>Físico <strong>{item.physical ?? '—'}</strong></span><span>Provisão <strong>{item.provision ?? '—'}</strong></span>
                          <span>Mínimo <strong>{item.minimum ?? '—'}</strong></span>{missing > 0 && <span className="shortfall">Faltam <strong>{missing} un.</strong></span>}
                        </p>
                      <div className="stock-status">
                        {status === 'zero' && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-800"><Clock3 size={14} aria-hidden="true" />{days === null ? 'Data em que zerou indisponível' : `${days} ${days === 1 ? 'dia' : 'dias'} sem estoque`}</p>}
                        {listByBrand && <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold ${statusColor}`}><StatusIcon size={14} className="shrink-0" aria-hidden="true" />{itemLabel}</span>}
                      </div>
                      {!readOnly && <button type="button" className="icon-button absolute right-3 top-3" aria-label={`Ajustar mínimo de ${item.name} (${item.brand})`} onClick={() => setEditing(item)}><Pencil size={15} aria-hidden="true" /></button>}
                    </li>
                  )
                })}
              </ul>
            </article>
          )
        })}
        </div>
        {!results.length && <div className="panel grid justify-items-start gap-3 p-4 text-sm text-slate-600">
          <p>Nenhum produto corresponde aos filtros.</p>
          <button type="button" className="button button-secondary" onClick={() => {
            setLine('')
            setVolume('')
            setSearch('')
            setBrand('')
            setBalance('all')
            setUrgency('all')
          }}>Limpar filtros</button>
        </div>}
      </div>
      {editing && <Modal title="Ajustar estoque mínimo" close={close}>
        <form className="grid gap-4" onSubmit={saveMinimum}>
          <p className="text-sm text-slate-600">{editing.brand} · {editing.name}{editing.size && ` · ${editing.size}`}</p>
          <label className="form-label">Mínimo em unidades<input className="field" name="minimum" type="number" min="0" max="9999" required defaultValue={editing.minimum ?? ''} /></label>
          <FormActions close={close} submit="Salvar mínimo" />
        </form>
      </Modal>}
    </>
  )
}
