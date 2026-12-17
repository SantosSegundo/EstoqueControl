import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Layers, PaintBucket } from 'lucide-react'
import { BuscaCor } from './BuscaCor'
import { SelectField } from './ui'

type Opcao = [produto: string, base: string, tamanho: string, revisar: boolean]
const rotulo = ([produto, base]: Opcao) => produto + ' · Base ' + base
function volume(valor: string) {
  const ml = parseInt(valor, 10)
  return ml >= 1000 ? (ml / 1000).toLocaleString('pt-BR') + ' L' : valor
}

export function CatalogoCoral({ banco }: { banco: SupabaseClient }) {
  const [cores, listar] = useState<string[]>([])
  const [cor, selecionar] = useState('')
  const [opcoes, atualizar] = useState<Opcao[]>([])
  const [linha, escolher] = useState('')
  const [tamanho, definir] = useState('')
  const [quantidade, alterar] = useState('1')
  const [erro, avisar] = useState(false)
  const [tentativa, repetir] = useState(0)

  useEffect(() => {
    const controle = new AbortController()
    async function carregar() {
      const nomes: string[] = []
      for (let inicio = 0; ; inicio += 1000) {
        const { data, error } = await banco.from('coral_cores').select('cor').order('cor')
          .range(inicio, inicio + 999).abortSignal(controle.signal)
        if (controle.signal.aborted) return
        if (error) throw error
        nomes.push(...data.map(item => item.cor))
        if (data.length < 1000) break
      }
      if (!nomes.length) throw Error()
      listar(nomes.sort((a,b) => a.localeCompare(b, 'pt-BR')))
    }
    carregar().catch(() => { if (!controle.signal.aborted) avisar(true) })
    return () => controle.abort()
  }, [banco, tentativa])

  useEffect(() => {
    if (!cor) return
    const controle = new AbortController()
    banco.from('coral_cores').select('opcoes').eq('cor', cor).abortSignal(controle.signal).single()
      .then(({data, error}) => {
        if (controle.signal.aborted) return
        if (error || !data?.opcoes?.length) avisar(true)
        else atualizar(data.opcoes)
      })
    return () => controle.abort()
  }, [banco, cor, tentativa])

  const linhas = [...new Set(opcoes.map(rotulo))].sort((a,b) => a.localeCompare(b,'pt-BR'))
  const produto = linha || linhas[0] || ''
  const tamanhos = opcoes.filter(o => rotulo(o) === produto).sort((a,b) => parseInt(a[2])-parseInt(b[2]))
  const atual = tamanhos.find(o => o[2] === tamanho) ?? tamanhos[0]
  return <div className="tinta-layout">
    <section className="panel tinta-form">
      <h2>Consulta de balcão</h2>
      <div className="tinta-campos">
        <BuscaCor cores={cores} valor={cor} selecionar={valor => {
          if (valor === cor) return
          selecionar(valor)
          atualizar([])
          escolher('')
          definir('')
          avisar(false)
        }}/>
        <label>Linha e base
          <SelectField icon={Layers} disabled={!linhas.length} value={produto}
            onChange={e => { escolher(e.target.value); definir('') }}>
            {!linhas.length && <option value="">Selecione uma cor</option>}
            {linhas.map(l => <option key={l}>{l}</option>)}
          </SelectField>
        </label>
        <label>Tamanho
          <SelectField icon={PaintBucket} disabled={!atual} value={atual?.[2] ?? ''} onChange={e => definir(e.target.value)}>
            {!atual && <option value="">Selecione uma cor</option>}
            {tamanhos.map(o => <option key={o[2]} value={o[2]}>{volume(o[2])}</option>)}
          </SelectField>
        </label>
        <label>Quantidade de latas<input className="field" type="number" min="1" max="999" value={quantidade}
          onChange={e => alterar(e.target.value)}/></label>
      </div>
    </section>
    <article className="panel tinta-receita" aria-live="polite">
      <h2>Base Coral</h2>
      {erro ? <p role="alert">Falha ao consultar o catálogo. <button className="button button-secondary"
        onClick={() => { avisar(false); repetir(t => t+1) }}>Tentar novamente</button></p>
        : !cores.length ? <p>Carregando cores…</p>
        : !cor ? <p>Pesquise por nome, código ou notação entre {cores.length.toLocaleString('pt-BR')} opções.</p>
        : !atual ? <p>Buscando bases…</p>
        : <>
          <h3>{cor}<small>{atual[0]}</small></h3>
          <dl>
            <div><dt>Base</dt><dd>{atual[1]}</dd></div>
            <div><dt>Embalagem</dt><dd>{volume(atual[2])}</dd></div>
            <div><dt>Latas</dt><dd>{/^[1-9]\d{0,2}$/.test(quantidade) ? quantidade : 'Informe de 1 a 999'}</dd></div>
          </dl>
          {atual[3] && <p>Há variações desta fórmula. Confirme a versão no Shotcolor.</p>}
          <p className="mt-4 text-sm text-slate-600">Preços e orçamento aguardam a validação dos códigos no InfoBrasil.</p>
        </>}
    </article>
  </div>
}
