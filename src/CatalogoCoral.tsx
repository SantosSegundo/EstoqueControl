import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Layers, PaintBucket } from 'lucide-react'
import { BuscaCor } from './BuscaCor'
import { SelectField } from './ui'

import { dinheiro, type Pedido, type Mistura, type Receita, type Resultado } from './pedidos'
import { SeletorPedido } from './Orcamentos'

type Props = {
  banco: SupabaseClient
  pedido?: Pedido
  pedidos: Pedido[]
  selecionar: (id: number) => void
  novo: () => void
  salvar: (r: Receita, c: Resultado, preco: number) => void
  edicao?: Mistura
  cancelar: () => void
}
type Opcao = [produto: string, base: string, tamanho: string, revisar: boolean]
const rotulo = ([produto]: Opcao) => produto
function volume(valor: string) {
  const ml = parseInt(valor, 10)
  return ml >= 1000 ? (ml / 1000).toLocaleString('pt-BR') + ' L' : valor
}

export function CatalogoCoral({
  banco,
  pedido,
  pedidos,
  selecionar: selecionarPedido,
  novo,
  salvar,
  edicao,
  cancelar,
}: Props) {
  const [cores, listar] = useState<string[]>([])
  const [cor, selecionar] = useState(edicao?.receita.cor ?? '')
  const [opcoes, atualizar] = useState<Opcao[]>([])
  const [linha, escolher] = useState(edicao?.receita.linha ?? '')
  const [tamanho, definir] = useState(edicao?.receita.embalagem ?? '')
  const [quantidade, alterar] = useState(String(edicao?.cotacao.quantidade ?? 1))
  const [erro, avisar] = useState(false)
  const [tentativa, repetir] = useState(0)

  useEffect(() => {
    const controle = new AbortController()
    async function carregar() {
      const nomes: string[] = []
      for (let inicio = 0; ; inicio += 1000) {
        const { data, error } = await banco
          .from('coral_cores')
          .select('cor')
          .order('cor')
          .range(inicio, inicio + 999)
          .abortSignal(controle.signal)
        if (controle.signal.aborted) return
        if (error) throw error
        nomes.push(...data.map((item) => item.cor))
        if (data.length < 1000) break
      }
      if (!nomes.length) throw Error()
      listar(nomes.sort((a, b) => a.localeCompare(b, 'pt-BR')))
    }
    carregar().catch(() => {
      if (!controle.signal.aborted) avisar(true)
    })
    return () => controle.abort()
  }, [banco, tentativa])

  useEffect(() => {
    if (!cor) return
    const controle = new AbortController()
    banco
      .from('coral_cores')
      .select('opcoes')
      .eq('cor', cor)
      .abortSignal(controle.signal)
      .single()
      .then(({ data, error }) => {
        if (controle.signal.aborted) return
        if (error || !data?.opcoes?.length) avisar(true)
        else atualizar(data.opcoes)
      })
    return () => controle.abort()
  }, [banco, cor, tentativa])

  const linhas = [...new Set(opcoes.map(rotulo))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const produto = linha
  const tamanhos = opcoes.filter((o) => rotulo(o) === produto).sort((a, b) => parseInt(a[2]) - parseInt(b[2]))
  const atual = tamanhos.find((o) => o[2] === tamanho) ?? tamanhos[0]
  const q = Number(quantidade)
  const [cotacao, cotar] = useState<{ key: string; resultado?: Resultado; erro?: string }>()
  const key = JSON.stringify([cor, atual, q])
  const resultado = cotacao?.key === key ? cotacao.resultado : undefined
  const valido = /^[1-9]\d{0,2}$/.test(quantidade)
  useEffect(() => {
    cotar(undefined)
    if (!atual || atual[3] || !valido) return
    const controle = new AbortController()
    async function consultar() {
      if (!atual) return
      const { data, error } = await banco
        .rpc('coral_orcar', { cor_id: cor, produto, base_id: atual[1], tamanho: atual[2], q })
        .abortSignal(controle.signal)
      if (controle.signal.aborted) return
      if (error) {
        const mensagens = ['Preços desatualizados', 'Base sem vínculo', 'Corante sem vínculo']
        cotar({
          key,
          erro: mensagens.includes(error.message) ? error.message : 'Não foi possível consultar os preços.',
        })
      } else cotar({ key, resultado: data })
    }
    const timer = setTimeout(consultar, 250)
    const refresh = setInterval(consultar, 120000)
    return () => {
      controle.abort()
      clearTimeout(timer)
      clearInterval(refresh)
    }
  }, [key, atual, banco, cor, produto, q, valido])
  const compativel = pedido?.itens.every((i) => i.id === edicao?.id || !!i.cotacao.baseSku)
  return (
    <div className="tinta-layout">
      <section className="panel tinta-form">
        <h2>Consulta de balcão</h2>
        {edicao && <button onClick={cancelar}>Cancelar edição</button>}
        <div className="tinta-campos">
          <BuscaCor
            cores={cores}
            valor={cor}
            selecionar={(valor) => {
              if (valor === cor) return
              selecionar(valor)
              atualizar([])
              escolher('')
              definir('')
              avisar(false)
            }}
          />
          <label>
            Produto
            <SelectField
              icon={Layers}
              disabled={!linhas.length}
              value={produto}
              onChange={(e) => {
                escolher(e.target.value)
                definir('')
              }}
            >
              <option value="" disabled>
                {linhas.length ? 'Selecione o produto' : 'Selecione uma cor'}
              </option>
              {linhas.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </SelectField>
          </label>
          <label>
            Tamanho
            <SelectField
              icon={PaintBucket}
              disabled={!atual}
              value={atual?.[2] ?? ''}
              onChange={(e) => definir(e.target.value)}
            >
              {!atual && <option value="">Selecione uma cor</option>}
              {tamanhos.map((o) => (
                <option key={o[2]} value={o[2]}>
                  {volume(o[2])}
                </option>
              ))}
            </SelectField>
          </label>
          <label>
            Quantidade de latas
            <input
              className="field"
              type="number"
              min="1"
              max="999"
              value={quantidade}
              onChange={(e) => alterar(e.target.value)}
            />
          </label>
        </div>
      </section>
      <article className="panel tinta-receita" aria-live="polite">
        <h2>Base Coral</h2>
        {erro ? (
          <p role="alert">
            Falha ao consultar o catálogo.{' '}
            <button
              className="button button-secondary"
              onClick={() => {
                avisar(false)
                repetir((t) => t + 1)
              }}
            >
              Tentar novamente
            </button>
          </p>
        ) : !cores.length ? (
          <p>Carregando cores…</p>
        ) : !cor ? (
          <p>Pesquise por nome, código ou notação entre {cores.length.toLocaleString('pt-BR')} opções.</p>
        ) : !produto ? (
          <p>Selecione um produto para ver a base.</p>
        ) : !atual ? (
          <p>Buscando bases…</p>
        ) : (
          <>
            <h3>{cor}</h3>
            <p className="mt-1 text-sm text-slate-600">{atual[0]}</p>
            <dl>
              <div>
                <dt>Base</dt>
                <dd>{atual[1]}</dd>
              </div>
              <div>
                <dt>Embalagem</dt>
                <dd>{volume(atual[2])}</dd>
              </div>
              <div>
                <dt>Latas</dt>
                <dd>{/^[1-9]\d{0,2}$/.test(quantidade) ? quantidade : 'Informe de 1 a 999'}</dd>
              </div>
            </dl>
            {atual[3] && <p>Há variações desta fórmula. Confirme a versão no Shotcolor.</p>}
            {valido &&
              !atual[3] &&
              (!resultado ? (
                <p role="status">{(cotacao?.key === key && cotacao.erro) || 'Consultando InfoBrasil…'}</p>
              ) : (
                <>
                  <p className="my-3 text-sm">
                    InfoBrasil · {new Date(resultado.data!).toLocaleString('pt-BR')} · Base {resultado.baseSku} ·
                    Saldo {resultado.saldo} un.
                  </p>
                  <div className="overflow-x-auto">
                    <table>
                      <thead>
                        <tr>
                          <th>Corante</th>
                          <th>ml totais</th>
                          <th>Saldo ml</th>
                          <th>Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resultado.pigmentos.map((p) => (
                          <tr key={p.sku}>
                            <td>
                              {p.nome} · {p.sku}
                            </td>
                            <td>{p.mlTotal.toLocaleString('pt-BR', { maximumFractionDigits: 5 })}</td>
                            <td>{p.saldo}</td>
                            <td>{dinheiro(p.valor!)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <dl>
                    <div>
                      <dt>
                        Bases · {q} × {dinheiro(resultado.baseCentavos)}
                      </dt>
                      <dd>{dinheiro(resultado.basesTotal)}</dd>
                    </div>
                    <div>
                      <dt>Pigmentos</dt>
                      <dd>{dinheiro(resultado.pigmentosTotal)}</dd>
                    </div>
                  </dl>
                  <footer>
                    Total <strong>{dinheiro(resultado.total)}</strong>
                  </footer>
                  {!edicao && (
                    <SeletorPedido
                      pedidos={pedidos.filter((p) => !p.fechado)}
                      pedido={pedido}
                      selecionar={selecionarPedido}
                      novo={novo}
                    />
                  )}
                  {compativel === false && <p>Abra um orçamento separado das simulações.</p>}
                  <button
                    className="button button-primary mt-3 disabled:opacity-50"
                    disabled={!compativel || pedido?.fechado}
                    onClick={() =>
                      salvar(
                        { marca: 'Coral', linha: produto, cor, embalagem: atual[2], id: resultado.receita },
                        resultado,
                        resultado.unitario,
                      )
                    }
                  >
                    {edicao ? 'Salvar edição' : 'Adicionar ao orçamento'}
                  </button>
                </>
              ))}
          </>
        )}
      </article>
    </div>
  )
}
