import { useState } from 'react'
import { Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { dinheiro, nomePedido, subtotal, totalPedido, resumo } from './pedidos'
import type { Cliente, Mistura, Pedido } from './pedidos'
import { Modal, SelectField } from './ui'

type Selecao = { pedidos: Pedido[]; pedido?: Pedido; selecionar: (id: number) => void; novo: () => void }

export function SeletorPedido({ pedidos, pedido, selecionar, novo }: Selecao) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="form-label min-w-0 flex-[1_1_14rem]">
        Pedido
        <SelectField
          icon={ReceiptText}
          value={pedido?.id ?? ''}
          onChange={(e) => selecionar(Number(e.target.value))}
        >
          {!pedido && <option value="">Selecione um pedido</option>}
          {pedidos.map((p) => (
            <option key={p.id} value={p.id}>
              {nomePedido(p)}
              {p.fechado ? ' · Fechado' : ''}
            </option>
          ))}
        </SelectField>
      </label>
      <button type="button" className="button button-secondary" onClick={novo}>
        <Plus size={16} /> Novo pedido
      </button>
    </div>
  )
}

export function Orcamento({
  pedido,
  atualizar,
  editar,
  adicionar,
  fechar,
  reabrir,
  excluirPedido,
}: {
  pedido: Pedido
  atualizar: (fn: (p: Pedido) => Pedido) => void
  editar: (item: Mistura) => void
  adicionar: () => void
  fechar: () => void
  reabrir: () => void
  excluirPedido?: () => void
}) {
  const [cliente, verCliente] = useState(false)
  const [excluir, confirmar] = useState<Mistura | null>(null)
  const [confirmarPedido, pedirConfirmacao] = useState(false)
  const campos: [keyof Cliente, string][] = [
    ['nome', 'Nome do cliente'],
    ['contato', 'Contato'],
    ['endereco', 'Endereço'],
    ['observacoes', 'Observações'],
  ]
  const totais = resumo(pedido)
  const quantidade = pedido.itens.reduce((total, item) => total + item.cotacao.quantidade, 0)
  return (
    <article className="panel mt-4 grid gap-5 p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{nomePedido(pedido)}</h2>
        <span className="demo-pill">{pedido.fechado ? 'Fechado' : 'Em aberto'}</span>
      </header>
      <div className="flex gap-2">
        <button
          className="button button-secondary delivery-tab"
          aria-selected={!cliente}
          onClick={() => verCliente(false)}
        >
          Misturas ({pedido.itens.length})
        </button>
        <button
          className="button button-secondary delivery-tab"
          aria-selected={cliente}
          onClick={() => verCliente(true)}
        >
          Cliente
        </button>
      </div>
      {cliente ? (
        <div className="work-grid">
          {campos.map(([campo, label]) => (
            <label key={campo} className="form-label">
              {label}
              <input
                className="field"
                readOnly={pedido.fechado}
                value={pedido.cliente[campo]}
                onChange={(e) => atualizar((p) => ({ ...p, cliente: { ...p.cliente, [campo]: e.target.value } }))}
              />
            </label>
          ))}
        </div>
      ) : (
        <>
          {!pedido.itens.length && <p>Adicione a primeira mistura pela tintometria.</p>}
          {pedido.itens.map((item) => (
            <section
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4"
            >
              <div>
                <h3 className="font-bold">
                  {item.receita.cor} · {item.receita.marca} {item.receita.linha}
                </h3>
                <p>
                  {item.cotacao.quantidade} × {item.receita.embalagem} · Base {item.cotacao.base} ·{' '}
                  {dinheiro(item.precoUnitario)} por lata{item.cotacao.baseSku && " (média)"}
                </p>
                <details className="mt-1 text-sm">
                  <summary>Composição da mistura</summary>
                  {item.cotacao.pigmentos.map((p) => (
                    <p key={p.nome}>
                      {p.nome} · {p.mlTotal.toLocaleString('pt-BR')} ml no pedido
                    </p>
                  ))}
                </details>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <strong>{dinheiro(subtotal(item))}</strong>
                {!pedido.fechado && (
                  <>
                    <button
                      className="icon-button"
                      aria-label={'Editar mistura ' + item.receita.cor}
                      onClick={() => editar(item)}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={'Excluir mistura ' + item.receita.cor}
                      onClick={() => confirmar(item)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
            </section>
          ))}
          {!pedido.fechado && (
            <button className="button button-secondary justify-self-start" onClick={adicionar}>
              <Plus size={16} /> Adicionar mistura
            </button>
          )}
        </>
      )}
      {!!pedido.itens.length && (
        <section className="grid gap-3 py-4">
          <h3 className="text-lg font-bold">Resumo para digitação no InfoBrasil</h3>
          {totais.bases.some((b) => !b.sku) && (
            <p>Simulação ou pedido antigo · confira os códigos pendentes antes de digitar.</p>
          )}
          <strong>
            Bases · {quantidade} latas · {dinheiro(totais.valorBases)}
          </strong>
          {totais.bases.map((b, i) => (
            <div className="flex flex-wrap justify-between gap-2" key={i}>
              <span>
                {b.sku || 'Pendente'} · {b.nome}
              </span>
              <span>
                {b.qtd} un. · {dinheiro(b.valor)}
              </span>
            </div>
          ))}
          <strong>Pigmentos · {dinheiro(totais.valorPigmentos)}</strong>
          {totais.pigmentos.map((p, i) => (
            <div className="flex flex-wrap justify-between gap-2" key={i}>
              <span>
                {p.sku || 'Pendente'} · {p.nome}
              </span>
              <span>
                {(p.dose / 1e5).toLocaleString('pt-BR', { maximumFractionDigits: 5 })} ml
                {p.mlUnit !== 1 &&
                  ' · ' +
                    (p.dose / 1e5 / p.mlUnit).toLocaleString('pt-BR', { maximumFractionDigits: 10 }) +
                    ' ' +
                    p.unit}
                {p.sku && ' · ' + dinheiro(p.valor)}
              </span>
            </div>
          ))}
          {!!totais.ajuste && <p>Ajuste comercial · {dinheiro(totais.ajuste)}</p>}
        </section>
      )}
      <footer className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
        <div>
          Total · {quantidade} {quantidade === 1 ? 'lata' : 'latas'}
          <strong className="block text-2xl">{dinheiro(totalPedido(pedido))}</strong>
        </div>
        {pedido.fechado ? (
          <div className="flex flex-wrap gap-2">
            {excluirPedido && <button className="button button-secondary" onClick={() => pedirConfirmacao(true)}>
              <Trash2 size={16} /> Excluir pedido
            </button>}
            <button className="button button-primary" onClick={reabrir}>
              <Pencil size={16} /> Editar pedido
            </button>
          </div>
        ) : (
          <button
            className="button button-primary disabled:opacity-50"
            disabled={!pedido.itens.length}
            onClick={fechar}
          >
            Fechar pedido
          </button>
        )}
      </footer>
      {excluirPedido && confirmarPedido && (
        <Modal title={'Excluir pedido #' + pedido.id + '?'} close={() => pedirConfirmacao(false)}>
          <p>
            {nomePedido(pedido)} · {dinheiro(totalPedido(pedido))}
          </p>
          <p className="mt-2">O pedido e suas misturas serão excluídos definitivamente.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="button button-secondary" onClick={() => pedirConfirmacao(false)}>
              Cancelar
            </button>
            <button className="button button-primary" onClick={excluirPedido}>
              Excluir pedido
            </button>
          </div>
        </Modal>
      )}
      {excluir && (
        <Modal title={'Excluir mistura ' + excluir.receita.cor + '?'} close={() => confirmar(null)}>
          <p>
            {excluir.cotacao.quantidade} × {excluir.receita.embalagem} · {dinheiro(subtotal(excluir))}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="button button-secondary" onClick={() => confirmar(null)}>
              Cancelar
            </button>
            <button
              className="button button-primary"
              onClick={() => {
                atualizar((p) => ({ ...p, itens: p.itens.filter((i) => i.id !== excluir.id) }))
                confirmar(null)
              }}
            >
              Excluir mistura
            </button>
          </div>
        </Modal>
      )}
    </article>
  )
}
