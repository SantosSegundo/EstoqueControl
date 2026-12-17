import { Admin } from './Admin'
import { ShieldCheck } from 'lucide-react'
import { Banco } from './Banco'
import { EntregasCloud } from './EntregasCloud'
import { useContext } from 'react'
import { lazy, StrictMode, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BellRing, CheckCircle2, ChevronRight, FlaskConical, Moon, Plug, Plus, Sun, Truck, Wallet, X } from 'lucide-react'
import logo from './assets/sao-paulo-tintas.png'
import { Tintometria } from './Tintometria'
import { Orcamento, SeletorPedido } from './Orcamentos'
import type { Mistura, Pedido, Receita, Resultado } from './pedidos'
import { ReceiptText } from 'lucide-react'
import { Stock } from './Stock'
import { Deliveries } from './Deliveries'
import { Financeiro } from './Financeiro'
import type { UpdateDelivery } from './Deliveries'
import { nextId, readStore, storeKey } from './model'
import type { Delivery, DeliveryDraft } from './model'
import type { WorkspaceProps } from './workspace'
import './styles.css'

const allTabs = [
  { id: 'estoque', label: 'Estoque', title: 'Acompanhamento de estoque', subtitle: 'Alertas calculados pelo estoque físico.', icon: BellRing },
  { id: 'entregas', label: 'Entregas', title: 'Entregas', subtitle: '', icon: Truck },
  { id: 'tintometria', label: 'Tintometria', title: 'Orçamento tintométrico', subtitle: '', icon: FlaskConical },
  { id: 'orcamentos', label: 'Orçamentos', title: 'Orçamentos e pedidos', subtitle: '', icon: ReceiptText },
  { id: 'integracoes', label: 'Integrações', title: 'Integrações', subtitle: '', icon: Plug },
  { id: 'financeiro', label: 'Financeiro', title: 'Painel financeiro', subtitle: 'Acompanhe as despesas fixas e variáveis por mês.', icon: Wallet },
  { id: 'admin', label: 'Admin', title: 'Equipe e acessos', subtitle: 'Cadastre vendedores e defina o que cada pessoa pode fazer.', icon: ShieldCheck },
] as const

const CloudWorkspace = lazy(() => import('./CloudWorkspace'))
const cloudUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const cloudKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''

function App({ role, permissions, changeMinimum, removeDelivery, store, setStore, storageNote, connectionActions, financeStorageScope, readFinanceMonth }: WorkspaceProps) {
  const banco = useContext(Banco)
  const tabs = allTabs.filter(({ id }) => {
    switch (role) {
      case 'admin': return true
      case 'vendedor': return ['estoque', 'orcamentos', 'tintometria'].includes(id)
      case 'consulta':
      case 'estoque': return id === 'estoque'
      case 'gerente':
      case 'admin_operacional': return id === 'estoque' ||
        (id === 'financeiro' && !!permissions?.ler_financeiro) ||
        (id === 'entregas' && !!permissions?.excluir_entregas)
      case 'entregas': return id === 'entregas'
      default: return id !== 'admin' // demonstração local, sem contas reais
    }
  })
  const canEditDeliveries = !role || role === 'admin' || role === 'entregas'
  const [noturno, setNoturno] = useState(() => {
    try {
      const salvo = localStorage.getItem('estoquecontrol.tema')
      if (salvo === 'dark' || salvo === 'light') return salvo === 'dark'
    } catch { /* O tema pode ser usado mesmo sem armazenamento. */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = noturno ? 'dark' : 'light'
  }, [noturno])
  function alternarTema() {
    setNoturno(!noturno)
    try {
      localStorage.setItem('estoquecontrol.tema', noturno ? 'light' : 'dark')
    } catch { /* Mantém a seleção durante esta sessão. */ }
  }
  const [active, setActive] = useState(() => Math.max(0, tabs.findIndex(item => '#' + item.id === window.location.hash)))
  const [creating, setCreating] = useState(false)
  const [message, setMessage] = useState('')
  const tab = tabs[active]
  const [selecionado, selecionarPedido] = useState<number>()
  const [editando, editarItem] = useState<string>()
  const pedido = store.pedidos.find(p => p.id === selecionado) ?? store.pedidos.find(p => !p.fechado) ?? store.pedidos[0]
  const destino = pedido?.fechado ? undefined : pedido
  const edicao = destino?.itens.find(i => i.id === editando)

  function novoPedido() {
    const id = store.pedidos.reduce((max, p) => Math.max(max, p.id), store.ultimoPedidoId ?? 0) + 1
    const novo: Pedido = { id, fechado: false, itens: [], cliente: { nome: '', contato: '', endereco: '', observacoes: '' } }
    setStore(s => ({ ...s, ultimoPedidoId: id, pedidos: [...s.pedidos, novo] }))
    selecionarPedido(id)
    editarItem(undefined)
    setMessage('Pedido #' + id + ' aberto.')
  }

  function atualizarPedido(fn: (p: Pedido) => Pedido) {
    setStore(s => ({ ...s, pedidos: s.pedidos.map(p => p.id === destino?.id && !p.fechado ? fn(p) : p) }))
  }

  function reabrirPedido() {
    if (!pedido?.fechado) return
    selecionarPedido(pedido.id)
    setStore(s => ({ ...s, pedidos: s.pedidos.map(p => p.id === pedido.id ? {...p, fechado: false} : p) }))
    setMessage('Pedido #' + pedido.id + ' reaberto para edição.')
  }

  function excluirPedidoFechado() {
    if (!pedido?.fechado) return
    setStore(s => ({ ...s, ultimoPedidoId: Math.max(s.ultimoPedidoId ?? 0, pedido.id),
      pedidos: s.pedidos.filter(p => p.id !== pedido.id || !p.fechado) }))
    selecionarPedido(undefined)
    setMessage('Pedido #' + pedido.id + ' excluído.')
  }

  function irPara(id: (typeof tabs)[number]['id']) {
    setActive(tabs.findIndex(t => t.id === id))
  }

  function salvarMistura(receita: Receita, cotacao: Resultado, precoUnitario: number) {
    if (!destino || destino.itens.some(i=>i.id!==edicao?.id && !!i.cotacao.baseSku!==!!cotacao.baseSku)) return
    const item: Mistura = { id: edicao?.id ?? crypto.randomUUID(), receita, cotacao, precoUnitario }
    atualizarPedido(p => ({ ...p, itens: edicao ? p.itens.map(i => i.id === edicao.id ? item : i) : [...p.itens, item] }))
    setMessage(edicao ? 'Mistura atualizada no pedido #' + destino.id + '.' :
      cotacao.quantidade + (cotacao.quantidade === 1 ? ' lata adicionada' : ' latas adicionadas') + ' ao pedido #' + destino.id + '.')
    if (edicao) { editarItem(undefined); irPara('orcamentos') }
  }

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 5000)
    return () => window.clearTimeout(timer)
  }, [message])

  function selectTab(index: number) {
    setActive(index)
    editarItem(undefined)
    setCreating(false)
  }

  function handleTabKey(event: KeyboardEvent<HTMLElement>) {
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (active + tabs.length - 1) % tabs.length
        break
      case 'ArrowRight':
      case 'ArrowDown':
        next = (active + 1) % tabs.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = tabs.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    selectTab(next)
    document.getElementById(`tab-${tabs[next].id}`)?.focus()
  }

  function setMinimum(productId: string, minimum: number) {
    if (role && role !== 'admin') {
      changeMinimum?.(productId, minimum)
      return
    }
    setStore((current) => ({
      ...current,
      products: current.products.map((product) => product.id === productId ? { ...product, minimum } : product),
    }))
    setMessage('Estoque mínimo atualizado.')
  }

  function createDelivery(draft: DeliveryDraft) {
    setStore((current) => ({
      ...current,
      deliveries: [...current.deliveries, { ...draft, id: nextId(current.deliveries) }],
    }))
    setMessage(`DAV ${draft.dav} cadastrado em ${draft.region}.`)
  }

  function deleteDelivery(item: Delivery) {
    if (role !== 'admin') { removeDelivery?.(item.id); return }
    // Only remove the exact record reviewed, never a new delivery reusing its ID.
    setStore(current => ({ ...current, deliveries: current.deliveries.filter(d => d !== item) }))
  }

  const updateDelivery: UpdateDelivery = (id, changes) => {
    setStore((current) => ({
      ...current,
      deliveries: current.deliveries.map((delivery) => delivery.id === id ? { ...delivery, ...changes, ...(changes.status === "Entregue" ? {concluida:new Date().toISOString()} : {}) } : delivery),
    }))
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="logo-frame">
          <img src={logo} alt="São Paulo Tintas Home Center" width="365" height="263" />
        </div>
        <div className="sidebar-nav">
          <p className="nav-caption">Operações</p>
          <div className="tab-list" role="tablist" aria-label="Operações da loja" onKeyDown={handleTabKey}>
            {tabs.map(({ id, label, icon: Icon }, index) => (
              <button type="button" key={id} className="tab" role="tab" id={`tab-${id}`} aria-label={label}
                aria-selected={active === index} aria-controls={`panel-${id}`} tabIndex={active === index ? 0 : -1} onClick={() => selectTab(index)}>
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
                {active === index && <ChevronRight size={16} className="tab-indicator" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>
        <p className="sidebar-note">{storageNote}</p>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <p>Painel da loja</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="button button-secondary button-small" aria-pressed={noturno} onClick={alternarTema}>
              {noturno ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />} Modo noturno
            </button>
            {connectionActions ?? <span className="demo-pill"><FlaskConical size={15} aria-hidden="true" /> Modo demonstração</span>}
          </div>
        </header>
        <main className="page">
          <div className="page-heading">
            <div><h1>{tab.title}</h1>{tab.subtitle && <p>{tab.subtitle}</p>}</div>
            {tab.id === 'entregas' && canEditDeliveries && <button type="button" className="button button-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden="true" /> Nova entrega</button>}
          </div>
          <section id="panel-estoque" role="tabpanel" aria-labelledby="tab-estoque" hidden={tab.id !== 'estoque'}>
            <Stock readOnly={!!role && role !== 'admin' && !changeMinimum} products={store.products} setMinimum={setMinimum} openIntegrations={!role || role === 'admin' ? () => {
              irPara('integracoes')
              document.getElementById('tab-integracoes')?.focus()
            } : undefined} />
          </section>
          <section id="panel-entregas" role="tabpanel" aria-labelledby="tab-entregas" hidden={tab.id !== 'entregas'}>
            {tabs.some(t => t.id === 'entregas') && (banco && role === 'admin' && import.meta.env.VITE_ENTREGAS_V2==='true' ? <EntregasCloud client={banco} active={tab.id==='entregas'} open={tab.id==='entregas'&&creating} close={()=>setCreating(false)}/> : <Deliveries readOnly={!canEditDeliveries} remove={role === 'admin' || removeDelivery ? deleteDelivery : undefined} deliveries={store.deliveries} create={createDelivery} update={updateDelivery} active={tab.id === 'entregas'} open={tab.id === 'entregas' && creating} close={() => setCreating(false)} />)}
          </section>
          <section id="panel-tintometria" role="tabpanel" aria-labelledby="tab-tintometria" hidden={tab.id !== 'tintometria'}>
            {tab.id === 'tintometria' && <Tintometria key={edicao?.id ?? 'nova'} pedidos={store.pedidos} pedido={destino} edicao={edicao}
              selecionar={selecionarPedido} novo={novoPedido} salvar={salvarMistura} cancelar={() => { editarItem(undefined); irPara('orcamentos') }} />}
          </section>
          <section id="panel-orcamentos" role="tabpanel" aria-labelledby="tab-orcamentos" hidden={tab.id !== 'orcamentos'}>
            {tab.id === 'orcamentos' && <>
              <div className="panel p-4"><SeletorPedido pedidos={store.pedidos} pedido={pedido} selecionar={selecionarPedido} novo={novoPedido}/></div>
              {pedido && <Orcamento key={pedido.id} pedido={pedido} atualizar={atualizarPedido}
                reabrir={reabrirPedido} excluirPedido={!role || role === 'admin' ? excluirPedidoFechado : undefined}
                adicionar={() => irPara('tintometria')} editar={item => { editarItem(item.id); irPara('tintometria') }}
                fechar={() => { atualizarPedido(p => ({...p, fechado: true})); setMessage('Pedido #' + pedido.id + ' fechado.') }} />}
            </>}
          </section>
          <section id="panel-integracoes" role="tabpanel" aria-labelledby="tab-integracoes" hidden={tab.id !== 'integracoes'}>
            <article className="panel grid max-w-xl gap-3 p-5">
              <h2 className="flex items-center gap-2 font-semibold"><Plug size={18} aria-hidden="true" /> Estoque da loja</h2>
              <p className="text-sm text-slate-600">
                {connectionActions ? (store.stockSyncedAt ? 'Estoque recebido pela API.' : 'Aguardando a primeira sincronização com o sistema da loja.') : 'A integração de estoque requer uma conexão com o Supabase.'}
              </p>
              {store.stockSyncedAt && <p className="text-sm text-slate-600">
                Posição de <time dateTime={store.stockSyncedAt}>{new Date(store.stockSyncedAt).toLocaleString('pt-BR', {
                  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Fortaleza',
                })}</time> · {store.products.length} {store.products.length === 1 ? 'produto' : 'produtos'}
              </p>}
            </article>
          </section>
          {role === 'admin' && banco && <section id="panel-admin" role="tabpanel" aria-labelledby="tab-admin" hidden={tab.id !== 'admin'}>
            {tab.id === 'admin' && <Admin client={banco} />}
          </section>}
          <section id="panel-financeiro" role="tabpanel" aria-labelledby="tab-financeiro" hidden={tab.id !== 'financeiro'}>
            {tab.id === 'financeiro' && <Financeiro readOnly={!!role && role !== 'admin'} scope={financeStorageScope} readMonth={readFinanceMonth} />}
          </section>
        </main>
      </div>
      <div role="status" className={message ? 'toast' : 'sr-only'}>
        {message && <><CheckCircle2 size={19} aria-hidden="true" className="shrink-0 text-brand-700" /><span>{message}</span><button type="button" className="icon-button" aria-label="Dispensar mensagem" onClick={() => setMessage('')}><X size={16} aria-hidden="true" /></button></>}
      </div>
    </div>
  )
}

function LocalWorkspace() {
  const [store, setStore] = useState(readStore)
  const [storageAvailable, setStorageAvailable] = useState(true)
  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(store))
    } catch {
      setStorageAvailable(false)
    }
  }, [store])
  return <App store={store} setStore={setStore}
    storageNote={storageAvailable ? 'Os dados de demonstração ficam neste navegador.' : 'O navegador bloqueou o salvamento local.'} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {cloudUrl || cloudKey ? (
      <Suspense fallback={<p className="p-6" role="status">Conectando ao Supabase…</p>}>
        <CloudWorkspace url={cloudUrl} publishableKey={cloudKey} Workspace={App} />
      </Suspense>
    ) : <LocalWorkspace />}
  </StrictMode>,
)
