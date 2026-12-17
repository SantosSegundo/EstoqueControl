import { useEffect, useState } from 'react'
import { Boxes, Layers, PaintBucket, Palette } from 'lucide-react'
import './tintometria.css'
import { BuscaCor } from './BuscaCor'
import { CatalogoCoral } from './CatalogoCoral'
import { useContext } from 'react'
import { Banco } from './Banco'
import { SelectField } from './ui'

import { dinheiro } from './pedidos'
import type { Mistura, Receita, Resultado, Pedido } from './pedidos'
import { SeletorPedido } from './Orcamentos'
type Campo = 'marca' | 'linha' | 'cor' | 'embalagem'
const campos: [Campo, string][] = [
  ['marca', 'Marca'],
  ['cor', 'Cor'],
  ['linha', 'Linha e base'],
  ['embalagem', 'Tamanho'],
]
const icones = { marca: Boxes, linha: Layers, cor: Palette, embalagem: PaintBucket }
const ml = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 5 }) + ' ml'

async function ler<T>(url: string, signal: AbortSignal): Promise<T> {
  if (import.meta.env.MODE === 'pages') {
    const { consultar } = await import('../simulador-tintometrico/consulta')
    signal.throwIfAborted()
    const { status, dados } = consultar(new URL('/api/tintometria/' + url, window.location.origin))
    if (status !== 200) throw Error('Falha ao consultar o simulador.')
    return dados as T
  }
  const resposta = await fetch('/api/tintometria/' + url, { signal })
  if (!resposta.ok) throw Error('Falha ao consultar o simulador.')
  return resposta.json()
}

function PrecoVenda({
  cotacao,
  valor,
  alterarValor,
  editando,
  habilitado,
  salvar,
}: {
  cotacao: Resultado
  valor: string
  alterarValor: (valor: string) => void
  editando: boolean
  habilitado: boolean
  salvar: (preco: number) => void
}) {
  const valido = /^\d{1,8}([.,]\d{1,2})?$/.test(valor.trim())
  const centavos = Math.round(Number(valor.trim().replace(',', '.')) * 100)
  return (
    <div className="mt-4 grid gap-3">
      <label className="form-label">
        Preço de venda por lata (R$)
        <input
          className="field"
          inputMode="decimal"
          value={valor}
          aria-invalid={!valido}
          onChange={(e) => alterarValor(e.target.value)}
        />
      </label>
      {valido ? (
        <div className="flex justify-between gap-2">
          Total no pedido <strong>{dinheiro(centavos * cotacao.quantidade)}</strong>
        </div>
      ) : (
        <p role="alert">Informe o preço por lata com até duas casas decimais.</p>
      )}
      <button
        className="button button-primary disabled:opacity-50"
        disabled={!habilitado || !valido}
        onClick={() => salvar(centavos)}
      >
        {editando ? 'Salvar edição' : 'Adicionar ao pedido +'}
      </button>
    </div>
  )
}

export function Tintometria({
  pedidos,
  pedido,
  edicao,
  selecionar,
  novo,
  salvar,
  cancelar,
}: {
  pedidos: Pedido[]
  pedido?: Pedido
  edicao?: Mistura
  selecionar: (id: number) => void
  novo: () => void
  salvar: (receita: Receita, cotacao: Resultado, preco: number) => void
  cancelar: () => void
}) {
  const [catalogo, setCatalogo] = useState<Receita[] | null>(null)
  const [escolhas, escolher] = useState<Partial<Receita>>(edicao?.receita ?? {})
  const [quantidade, alterar] = useState(String(edicao?.cotacao.quantidade ?? 1))
  const [precoDigitado, ajustarPreco] = useState<{ receita: string; valor: string }>()
  const [resultado, mostrar] = useState<Resultado | null>(null)
  const [erro, avisar] = useState('')
  const banco = useContext(Banco)
  const marcas = ['Suvinil', 'Coral', 'Iquine']
  const marca = escolhas.marca ?? 'Coral'
  const real = marca === 'Coral' && !!banco && import.meta.env.VITE_CORAL === 'true'
  const consultar = marca === 'Coral' && !real && (!edicao || !!edicao.cotacao.baseSku)
  const [busca, buscar] = useState(edicao?.receita.cor ?? '')
  const [pagina, paginar] = useState(0)
  const [tentativa, repetir] = useState(0)
  useEffect(() => {
    if (consultar) return
    const controle = new AbortController()
    avisar('')
    setCatalogo(null)
    mostrar(null)
    const timer = setTimeout(
      async () => {
        try {
          let lista: Receita[]
          if (real && banco) {
            if (busca.trim().length < 2) {
              setCatalogo([])
              return
            }
            const { data, error } = await banco.functions.invoke('balcao', {
              signal: controle.signal,
              body: { op: 'cores', busca, pagina },
            })
            if (error) throw error
            lista = data
          } else lista = await ler<Receita[]>('receitas?balcao=1', controle.signal)
          if (!controle.signal.aborted) setCatalogo(lista.filter((r) => r.marca === marca))
        } catch {
          if (!controle.signal.aborted) avisar('Falha ao consultar o catálogo.')
        }
      },
      real ? 350 : 0,
    )
    return () => {
      clearTimeout(timer)
      controle.abort()
    }
  }, [tentativa, marca, real, banco, busca, pagina, consultar])
  let disponiveis = catalogo ?? []
  const listas = campos.map(([campo, label]) => {
    const opcoesReceitas = disponiveis.map((r) => r[campo])
    const opcoes = campo === 'marca' ? [marca] : [...new Set(opcoesReceitas)]
    const anterior = escolhas[campo]
    const valor = anterior && opcoes.includes(anterior) ? anterior : (opcoes[0] ?? '')
    disponiveis = disponiveis.filter((r) => r[campo] === valor)
    return { campo, label, opcoes, valor }
  })
  const receita = disponiveis.length === 1 ? disponiveis[0] : disponiveis.find((r) => r.id === edicao?.receita.id)
  const versaoDiferente = edicao && escolhas.id === edicao.receita.id && receita?.id !== edicao.receita.id
  const compativel = pedido?.itens.every((i) => i.id === edicao?.id || Boolean(i.cotacao.baseSku) === real)
  const id = receita?.id
  const q = Number(quantidade)
  const valida = Number.isInteger(q) && q >= 1 && q <= 999
  useEffect(() => {
    if (!id || !valida) return
    const controle = new AbortController()
    avisar('')
    const parametros = new URLSearchParams({ receita: id, quantidade: String(q) })
    const consulta =
      real && banco
        ? banco.functions
            .invoke<Resultado>('balcao', { signal: controle.signal, body: { op: 'cotar', id, quantidade: q } })
            .then(({ data, error }) => {
              if (error || !data) throw Error()
              return data
            })
        : ler<Resultado>('orcamento?' + parametros, controle.signal)
    consulta
      .then((dados) => {
        if (!controle.signal.aborted) mostrar(dados)
      })
      .catch(() => {
        if (!controle.signal.aborted) avisar('Confira o vínculo dos produtos, a unidade e os preços.')
      })
    return () => controle.abort()
  }, [id, q, valida, tentativa, real, banco])
  const atual =
    !versaoDiferente && !erro && resultado && resultado.receita === id && resultado.quantidade === q && valida
      ? resultado
      : null
  return (
    <div className="tinta">
      <div className="mb-4 flex flex-wrap gap-2">
        {marcas.map((m) => (
          <button
            type="button"
            key={m}
            aria-pressed={m === marca}
            className={'button ' + (m === marca ? 'button-primary' : 'button-secondary')}
            onClick={() => {
              escolher({ marca: m })
              buscar('')
              paginar(0)
              setCatalogo(null)
              mostrar(null)
              ajustarPreco(undefined)
            }}
          >
            {m}
          </button>
        ))}
        <span className="self-center text-sm">{consultar ? 'Catálogo Coral' : real ? 'Consulta InfoBrasil' : 'Simulação'}</span>
      </div>
      {consultar ? (banco ? <CatalogoCoral banco={banco} {...{pedido,pedidos,selecionar,novo,salvar,edicao,cancelar}}/> : <p>Entre na conta da loja para consultar as cores Coral.</p>) : <>
      {real && (
        <div className="mb-3 flex gap-2">
          <input
            aria-label="Procurar cor Coral"
            placeholder="Nome, código ou notação da cor"
            className="field"
            value={busca}
            onChange={(e) => {
              buscar(e.target.value)
              paginar(0)
              escolher({ marca })
              setCatalogo(null)
            }}
          />
          {pagina > 0 && <button onClick={() => paginar(pagina - 1)}>Anterior</button>}
          {catalogo?.length === 100 && <button onClick={() => paginar(pagina + 1)}>Mais</button>}
        </div>
      )}
      {compativel === false && <p role="alert">Abra outro orçamento para separar simulações e vendas.</p>}
      <div className="tinta-layout">
        <section className="panel tinta-form">
          <h2>{edicao ? 'Editar mistura · Pedido #' + pedido?.id : 'Consulta de balcão'}</h2>
          {edicao && (
            <button className="button button-secondary mb-3" onClick={cancelar}>
              Cancelar edição
            </button>
          )}
          <div className="tinta-campos">
            {listas.map(({ campo, label, opcoes, valor }) => {
              if (campo === 'marca') return null
              if (campo === 'cor')
                return (
                  <BuscaCor
                    key={campo}
                    cores={opcoes}
                    valor={valor}
                    selecionar={(cor) => escolher({ marca, cor })}
                  />
                )
              return (
                <label key={campo}>
                  {label}
                  <SelectField
                    icon={icones[campo]}
                    value={valor}
                    disabled={!opcoes.length}
                    onChange={(e) =>
                      escolher({ ...escolhas, id: undefined, embalagem: undefined, [campo]: e.target.value })
                    }
                  >
                    {!opcoes.length && <option value="">Indisponível</option>}
                    {opcoes.map((opcao) => (
                      <option key={opcao}>{opcao}</option>
                    ))}
                  </SelectField>
                </label>
              )
            })}
            <label>
              Quantidade de latas
              <input
                className="field"
                type="number"
                value={quantidade}
                min="1"
                max="999"
                onChange={(e) => alterar(e.target.value)}
              />
            </label>
          </div>
        </section>
        <article className="panel tinta-receita" aria-live="polite">
          <h2>Receita da mistura</h2>
          {erro ? (
            <div role="alert">
              {erro}{' '}
              <button className="button button-secondary" onClick={() => repetir((t) => t + 1)}>
                Tentar novamente
              </button>
            </div>
          ) : catalogo === null ? (
            <p>Carregando catálogo…</p>
          ) : versaoDiferente ? (
            <p>Receita original indisponível. Selecione uma nova cor para substituir a mistura.</p>
          ) : !receita ? (
            <p>
              {real
                ? 'Busque uma cor com pelo menos dois caracteres ou refine a consulta.'
                : 'Sem fórmula de simulação disponível.'}
            </p>
          ) : !valida ? (
            <p>Informe de 1 a 999 latas.</p>
          ) : !atual ? (
            <p>Consultando…</p>
          ) : (
            <>
              <p className="mb-3 text-sm">Receita e preços de demonstração.</p>
              <h3>
                {receita.cor}{' '}
                <small>
                  · {receita.marca} {receita.linha}
                </small>
              </h3>
              <p>
                {q} × {receita.embalagem} · Base {atual.base}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Pigmento</th>
                    <th>Por base</th>
                    <th>No pedido</th>
                  </tr>
                </thead>
                <tbody>
                  {atual.pigmentos.map((p) => (
                    <tr key={p.nome}>
                      <td>{p.nome}</td>
                      <td>{ml(p.mlPorLata)}</td>
                      <td>{ml(p.mlTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl>
                <div>
                  <dt>Volume total de pigmentos</dt>
                  <dd>{ml(atual.mlTotal)}</dd>
                </div>
                <div>
                  <dt>
                    Bases · {q} × {dinheiro(atual.baseCentavos)}
                  </dt>
                  <dd>{dinheiro(atual.basesTotal)}</dd>
                </div>
                <div>
                  <dt>Valor dos pigmentos</dt>
                  <dd>{dinheiro(atual.pigmentosTotal)}</dd>
                </div>
                <div>
                  <dt>Preço por lata {atual.markup > 0 && 'com acréscimo de ' + atual.markup + '%'}</dt>
                  <dd>{dinheiro(atual.unitario)}</dd>
                </div>
              </dl>
              <footer>
                Total do orçamento <strong>{dinheiro(atual.total)}</strong>
              </footer>
              <div className="mt-5 border-t border-line pt-4">
                {!edicao && (
                  <SeletorPedido
                    pedidos={pedidos.filter((p) => !p.fechado)}
                    pedido={pedido}
                    selecionar={selecionar}
                    novo={novo}
                  />
                )}
                <PrecoVenda
                  cotacao={atual}
                  alterarValor={(valor) => ajustarPreco({ receita: receita.id, valor })}
                  valor={
                    precoDigitado?.receita === receita.id
                      ? precoDigitado.valor
                      : ((edicao?.receita.id === receita.id ? edicao.precoUnitario : atual.unitario) / 100)
                          .toFixed(2)
                          .replace('.', ',')
                  }
                  habilitado={!!pedido && !pedido.fechado && !!compativel}
                  editando={!!edicao}
                  salvar={(preco) => salvar(receita, atual, preco)}
                />
              </div>
            </>
          )}
        </article>
      </div>
      </>}
    </div>
  )
}
