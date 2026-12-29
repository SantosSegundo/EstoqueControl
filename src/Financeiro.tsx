import { Folha } from './Folha'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowDownLeft, ArrowUpRight, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { FormActions, Modal } from './ui'
import { categorias, dataReferencia, hojeLocal, moeda, paraCentavos, resumoFinanceiro } from './financeiroModel'
import type { DadosLancamento, Lancamento, TipoLancamento } from './financeiroModel'

function mostrarData(data: string) {
  return data.split('-').reverse().join('/')
}

function Formulario({ item, fechar, salvar }: {
  item: Lancamento | null, fechar: () => void, salvar: (draft: DadosLancamento) => void
}) {
  const [tipo, setTipo] = useState<TipoLancamento>(item?.tipo ?? 'despesa')
  const [descricao, setDescricao] = useState(item?.descricao ?? '')
  const [categoria, setCategoria] = useState(item?.categoria ?? categorias[tipo][0])
  const [valor, setValor] = useState(item ? (item.valorCentavos / 100).toFixed(2) : '')
  const [vencimento, setVencimento] = useState(item?.vencimento ?? hojeLocal())
  const [liquidado, setLiquidado] = useState(Boolean(item?.liquidacao))
  const [liquidacao, setLiquidacao] = useState(item?.liquidacao ?? hojeLocal())
  const [erro, setErro] = useState('')

  function enviar(e: FormEvent) {
    e.preventDefault()
    const valorCentavos = paraCentavos(valor)
    if (!descricao.trim() || valorCentavos === null || !vencimento || !categorias[tipo].includes(categoria) ||
      (liquidado && (!liquidacao || liquidacao > hojeLocal()))) {
      setErro('Confira a descrição, a categoria, o valor positivo (até duas casas decimais) e as datas.')
      return
    }
    salvar({ tipo, descricao: descricao.trim(), categoria, valorCentavos, vencimento, liquidacao: liquidado ? liquidacao : null })
  }

  return <Modal title={item ? 'Editar lançamento' : 'Novo lançamento'} close={fechar}>
    <form className="grid gap-4" onSubmit={enviar}>
      <div className="work-grid">
        <label className="form-label">Tipo
          <select className="field" value={tipo} onChange={e => {
            const novo = e.target.value as TipoLancamento
            setTipo(novo); setCategoria(categorias[novo][0])
          }}><option value="receita">Receita</option><option value="despesa">Despesa</option></select>
        </label>
        <label className="form-label">Categoria
          <select className="field" value={categoria} onChange={e => setCategoria(e.target.value)}>
            {categorias[tipo].map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <label className="form-label">Descrição
        <input className="field" required maxLength={160} value={descricao} placeholder="Ex.: Pagamento de fornecedor" onChange={e => setDescricao(e.target.value)} />
      </label>
      <div className="work-grid">
        <label className="form-label">Valor (R$)
          <input className="field" required inputMode="decimal" placeholder="0,00" value={valor} onChange={e => setValor(e.target.value)} />
        </label>
        <label className="form-label">Vencimento
          <input className="field" type="date" required value={vencimento} onChange={e => setVencimento(e.target.value)} />
        </label>
      </div>
      <label className="form-label">Situação
        <select className="field" value={liquidado ? 'sim' : 'nao'} onChange={e => setLiquidado(e.target.value === 'sim')}>
          <option value="nao">Pendente</option><option value="sim">{tipo === 'receita' ? 'Recebido' : 'Pago'}</option>
        </select>
      </label>
      {liquidado && <label className="form-label">Data {tipo === 'receita' ? 'do recebimento' : 'do pagamento'}
        <input className="field" type="date" required max={hojeLocal()} value={liquidacao} onChange={e => setLiquidacao(e.target.value)} />
      </label>}
      {erro && <p role="alert" className="form-error">{erro}</p>}
      <FormActions close={fechar} submit="Salvar lançamento" />
    </form>
  </Modal>
}

export function Financeiro({ lancamentos, atualizar }: {
  lancamentos: Lancamento[], atualizar: (fn: (atuais: Lancamento[]) => Lancamento[], mensagem: string) => void
}) {
  const [mes, setMes] = useState(hojeLocal().slice(0, 7))
  const [tipo, setTipo] = useState('todos')
  const [situacao, setSituacao] = useState('todos')
  const [formulario, setFormulario] = useState<{ item: Lancamento | null } | null>(null)
  const [excluir, setExcluir] = useState<Lancamento | null>(null)
  const periodo = lancamentos.filter(i => !mes || dataReferencia(i).startsWith(mes))
  const r = resumoFinanceiro(periodo)
  const saldo = r.recebido - r.pago
  const visiveis = periodo.filter(i => (tipo === 'todos' || i.tipo === tipo) &&
    (situacao === 'todos' || (situacao === 'pendente' ? !i.liquidacao : !!i.liquidacao)))
    .sort((a, b) => dataReferencia(b).localeCompare(dataReferencia(a)))
  const hoje = hojeLocal()

  function salvar(draft: DadosLancamento) {
    const item = formulario?.item
    const novo: Lancamento = { ...draft, id: item?.id ?? crypto.randomUUID() }
    atualizar(atuais => item ? atuais.map(i => i.id === item.id ? novo : i) : [...atuais, novo],
      item ? 'Lançamento atualizado.' : 'Lançamento cadastrado.')
    setMes(dataReferencia(novo).slice(0, 7))
    setTipo('todos')
    setSituacao('todos')
    setFormulario(null)
  }

  return <div className="grid gap-4">
    <Folha />
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="form-label">Período
          <input className="field" type="month" value={mes} onChange={e => setMes(e.target.value)} />
        </label>
        <button className="button button-secondary" onClick={() => setMes('')}>Todos os meses</button>
      </div>
      <button className="button button-primary" onClick={() => setFormulario({ item: null })}><Plus size={18} /> Novo lançamento</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <article className="panel p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><ArrowDownLeft size={19} /> Receitas recebidas</div>
        <strong className="mt-2 block break-words text-2xl tabular-nums text-emerald-800">{moeda(r.recebido)}</strong>
        <p className="mt-2 text-sm">A receber: {moeda(r.aReceber)}</p>
      </article>
      <article className="panel p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><ArrowUpRight size={19} /> Despesas pagas</div>
        <strong className="mt-2 block break-words text-2xl tabular-nums text-rose-800">{moeda(r.pago)}</strong>
        <p className="mt-2 text-sm">A pagar: {moeda(r.aPagar)}</p>
      </article>
      <article className="panel p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Wallet size={19} /> Saldo do período</div>
        <strong className={'mt-2 block break-words text-2xl tabular-nums ' + (saldo < 0 ? 'text-rose-800' : 'text-brand-800')}>{moeda(saldo)}</strong>
        <p className="mt-2 text-sm">Recebimentos menos pagamentos</p>
      </article>
    </div>
    <p className="text-sm text-slate-600">Resumo pela data de pagamento ou recebimento; pendências pelo vencimento. Não inclui saldo inicial.</p>
    <article className="panel min-w-0">
      <header className="panel-head">
        <div><h2>Lançamentos financeiros</h2><p>{visiveis.length} registro(s)</p></div>
        <div className="flex flex-wrap gap-2">
          <label className="form-label">Tipo
            <select className="field" value={tipo} onChange={e => setTipo(e.target.value)}>
              <option value="todos">Todos</option><option value="receita">Receitas</option><option value="despesa">Despesas</option>
            </select>
          </label>
          <label className="form-label">Situação
            <select className="field" value={situacao} onChange={e => setSituacao(e.target.value)}>
              <option value="todos">Todas</option><option value="pendente">Pendentes</option><option value="liquidado">Pagos / recebidos</option>
            </select>
          </label>
        </div>
      </header>
      {visiveis.length ? <div className="overflow-x-auto"><table className="data-table">
        <thead><tr><th>Descrição</th><th>Vencimento</th><th>Liquidação</th><th>Situação</th><th className="numeric">Valor</th><th>Ações</th></tr></thead>
        <tbody>{visiveis.map(i => <tr key={i.id}>
          <td><strong className="block break-words">{i.descricao}</strong><span className="text-xs text-slate-600">{i.tipo === 'receita' ? 'Receita' : 'Despesa'} · {i.categoria}</span></td>
          <td data-label="Venc.">{mostrarData(i.vencimento)}</td>
          <td data-label="Liquidação">{i.liquidacao ? mostrarData(i.liquidacao) : '—'}</td>
          <td><span className={'inline-flex rounded-full px-2 py-1 text-xs font-semibold ' + (i.liquidacao ? 'bg-emerald-50 text-emerald-800' : i.vencimento < hoje ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>
            {i.liquidacao ? (i.tipo === 'receita' ? 'Recebido' : 'Pago') : i.vencimento < hoje ? 'Vencido' : 'Pendente'}
          </span></td>
          <td className="numeric font-semibold" data-label="Valor">{i.tipo === 'despesa' ? '−' : '+'}{moeda(i.valorCentavos)}</td>
          <td><div className="flex gap-1">
            <button className="icon-button" aria-label={'Editar ' + i.descricao} onClick={() => setFormulario({ item: i })}><Pencil size={16} /></button>
            <button className="icon-button" aria-label={'Excluir ' + i.descricao} onClick={() => setExcluir(i)}><Trash2 size={16} /></button>
          </div></td>
        </tr>)}</tbody>
      </table></div> : <p className="border-t border-line p-8 text-center text-sm text-slate-600">Nenhum lançamento neste período e filtros.</p>}
    </article>
    {formulario && <Formulario item={formulario.item} fechar={() => setFormulario(null)} salvar={salvar} />}
    {excluir && <Modal title="Excluir lançamento?" close={() => setExcluir(null)}>
      <p>{excluir.descricao} · {moeda(excluir.valorCentavos)}</p>
      <p className="mt-2">Esta ação removerá o registro do financeiro.</p>
      <div className="mt-4 flex justify-end gap-2">
        <button className="button button-secondary" onClick={() => setExcluir(null)}>Cancelar</button>
        <button className="button button-primary" onClick={() => {
          atualizar(atuais => atuais.filter(i => i.id !== excluir.id), 'Lançamento excluído.')
          setExcluir(null)
        }}>Excluir lançamento</button>
      </div>
    </Modal>}
  </div>
}
