import { useState } from 'react'
import { createPortal } from 'react-dom'
import { hojeLocal, moeda } from './financeiroModel'

const cadastro = {
  mes: 'Competência', empresa: 'Razão social', cidade: 'Cidade / UF', cnpj: 'CNPJ',
  codigo: 'Empresa', local: 'Local', departamento: 'Departamento', fl: 'FL',
  matricula: 'Cadastro', nome: 'Funcionário', cpf: 'CPF', cargo: 'Cargo', cbo: 'CBO', admissao: 'Admissão',
}
const valores = {
  dias: 'Dias de referência', base: 'Salário base', salario: '1 · Horas normais diurnas (R$)',
  bonus: '63 · Gratificação (R$)', taxa: 'Referência INSS (%)', inss: '1950 · INSS (R$)',
  baseInss: 'Base INSS', baseFgts: 'Base FGTS', fgts: 'FGTS do mês', baseIr: 'Base IRRF c/ dedução simplificada',
  faixa: 'Faixa IRRF (%)', dep: 'Dependentes', ir: 'IRRF (R$)', outros: 'Outros descontos (R$)',
}
const campos = { ...cadastro, ...valores }
type Dados = Record<string, string>
const chave = 'estoquecontrol.folhas.v1'
const novo = (): Dados => ({ mes: hojeLocal().slice(0, 7), dias: '30' })
const centavos = (v: string) => Math.round(Number(v || 0) * 100)
const data = (v: string) => v?.split('-').reverse().join('/')
const ler = (): Dados[] => JSON.parse(localStorage.getItem(chave) || '[]')
function totais(d: Dados) {
  const bruto = centavos(d.salario) + centavos(d.bonus)
  const descontos = centavos(d.inss) + centavos(d.ir) + centavos(d.outros)
  return { bruto, descontos, liquido: bruto - descontos }
}

export function Folha() {
  const [ocupado, carregar] = useState(false)
  const [erroPdf, erro] = useState('')
  const [previa, mostrar] = useState<{
    arquivo: File, pagina:number, paginas:number, dados:Dados, imagem:string
  }>()
  async function pdf(arquivo:File, pagina=1) {
    carregar(true)
    erro('')
    try {
      const { lerPagina } = await import('./contracheque')
      const resultado = await lerPagina(arquivo,pagina)
      mostrar({...resultado, arquivo, pagina})
    } catch {
      erro('Não foi possível abrir a página. Confira se o PDF está íntegro e sem senha.')
    } finally { carregar(false) }
  }
  const [lista, atualizar] = useState(() => { try { return ler() } catch { return [] } })
  const [d, editar] = useState<Dados>(novo)
  const [aviso, informar] = useState('')
  const { bruto, descontos, liquido } = totais(d)
  const mensal = lista.filter(f => f.mes === d.mes)
  function abrir(f: Dados) {
    editar(f)
    informar('')
  }
  function salvar(excluir = false) {
    try {
      const atuais = ler()
      if (JSON.stringify(atuais) !== JSON.stringify(lista)) return informar('A folha mudou em outra aba. Recarregue a página.')
      const restantes = atuais.filter(f => f.id !== d.id)
      if (excluir) {
        if (!confirm('Excluir este demonstrativo?')) return
      } else {
        if (!d.nome.trim() || !d.matricula.trim() || liquido < 0) return informar('Confira nome, cadastro e descontos.')
        if (restantes.some(f => f.mes === d.mes && f.matricula.trim() === d.matricula.trim() && f.cnpj?.replace(/\D/g,'') === d.cnpj?.replace(/\D/g,'')))
          return informar('Já existe uma folha para esse cadastro e competência. Abra o registro salvo.')
      }
      const registro = { ...d, id: d.id || crypto.randomUUID() }
      const todas = excluir ? restantes : [registro, ...restantes]
      localStorage.setItem(chave, JSON.stringify(todas))
      atualizar(todas)
      editar(excluir ? novo() : registro)
      informar(excluir ? 'Registro excluído.' : 'Folha salva neste navegador.')
    } catch { informar('Não foi possível salvar. Confira o armazenamento do navegador.') }
  }
  async function importar(file: File) {
    try {
      const obj = JSON.parse(await file.text())
      if (!obj.nome || !obj.mes || !obj.matricula || !obj.salario ||
        Object.entries(obj).some(([k,v]) => !Object.hasOwn(campos,k) || typeof v !== 'string' ||
          (Object.hasOwn(valores,k) && !/^\d+(\.\d{1,2})?$/.test(v)))) throw Error()
      abrir(obj)
      informar('Confira os dados importados antes de salvar.')
    } catch { informar('Arquivo de folha inválido.') }
  }
  function grupo(labels: Dados) {
    return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Object.entries(labels).map(([k,label]) => {
        const numero = k in valores
        return <label key={k} className="form-label">{label}
          <input className="field" type={numero ? 'number' : k === 'mes' ? 'month' : k === 'admissao' ? 'date' : 'text'}
            min={k === 'salario' ? 0.01 : 0} max={numero ? 999999999 : undefined}
            step={numero ? ['dias','dep'].includes(k) ? 1 : 0.01 : undefined}
            required={['mes','matricula','nome','salario','cnpj'].includes(k)}
            value={d[k] ?? ''} onChange={e => abrir({...d,[k]:e.target.value})}/>
        </label>
      })}
    </div>
  }
  return <details className="panel p-4">
    <summary className="cursor-pointer font-bold">Folha de pagamento</summary>
    <form autoComplete="off" className="mt-4 grid gap-4" onSubmit={e => { e.preventDefault(); salvar() }}>
      <p className="text-sm">Dados salvos somente neste navegador, disponíveis a quem usa este perfil. A folha não gera despesa automática.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button-secondary" onClick={() => abrir(novo())}>Nova folha</button>
        <label className="button button-secondary cursor-pointer">Importar PDF
          <input className="sr-only" type="file" accept=".pdf,application/pdf" disabled={ocupado} onChange={e => {
            const arquivo = e.target.files?.[0]
            if (arquivo) { mostrar(undefined); void pdf(arquivo) }
            e.target.value = ''
          }}/>
        </label>
        <label className="button button-secondary cursor-pointer">Importar JSON<input hidden type="file" accept=".json" onChange={e => {
          const file = e.target.files?.[0]
          if (file) void importar(file)
          e.target.value = ''
        }}/></label>
        {d.id && <button type="button" className="button button-secondary" onClick={() => abrir({...d,id:'',mes:''})}>Copiar para outro mês</button>}
      </div>
      {ocupado && <p role="status">Lendo contracheque…</p>}
      {erroPdf && <p role="alert">{erroPdf}</p>}
      {previa && <section className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="button button-secondary" disabled={ocupado || previa.pagina === 1} onClick={() => pdf(previa.arquivo,previa.pagina-1)}>Anterior</button>
          Página {previa.pagina} de {previa.paginas}
          <button type="button" className="button button-secondary" disabled={ocupado || previa.pagina === previa.paginas} onClick={() => pdf(previa.arquivo,previa.pagina+1)}>Próxima</button>
          <button type="button" className="button button-secondary" disabled={ocupado} onClick={() => mostrar(undefined)}>Fechar PDF</button>
        </div>
        <div className="max-h-96 overflow-auto border"><img className="w-full min-w-[720px]" alt="Prévia do contracheque" src={previa.imagem}/></div>
        {Object.values(previa.dados).some(Boolean) ? <>
          <dl className="grid gap-2 sm:grid-cols-3">
            {Object.entries(campos).map(([k,label]) => previa.dados[k] &&
              <div key={k}><dt className="text-sm">{label}</dt><dd className="font-semibold">{previa.dados[k]}</dd></div>)}
          </dl>
          <p>Confira cada campo e complete os valores ausentes. O preenchimento substitui o formulário atual e cria um rascunho sem salvar.</p>
          <button type="button" className="button button-primary" disabled={ocupado} onClick={() => abrir({...previa.dados})}>Preencher nova folha com esta página</button>
        </> : <p>Não identifiquei um contracheque com texto legível. Use a prévia para preencher manualmente uma nova folha.</p>}
      </section>}
      <label className="form-label">Histórico
        <select className="field" value={d.id || ''} onChange={e => abrir(lista.find(f => f.id === e.target.value) || novo())}>
          <option value="">Novo demonstrativo</option>
          {lista.map(f => <option key={f.id} value={f.id}>{data(f.mes)} · {f.nome} · {moeda(totais(f).liquido)}</option>)}
        </select>
      </label>
      {grupo(cadastro)}
      <h3 className="font-bold">Proventos, descontos e bases</h3>
      <p className="text-sm">Informe os valores do demonstrativo. Dias e percentuais são referências. Bases, impostos e FGTS são manuais.</p>
      {grupo(valores)}
      <div className="grid gap-3 sm:grid-cols-3 font-semibold">
        <span>Proventos {moeda(bruto)}</span><span>Descontos {moeda(descontos)}</span><strong>Líquido {moeda(liquido)}</strong>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="button button-primary imprimir-folha">Salvar folha</button>
        <button type="button" className="button button-secondary" onClick={e => {
          if (e.currentTarget.form?.reportValidity() && liquido >= 0) window.print()
        }}>Imprimir / PDF</button>
        {d.id && <button type="button" className="button button-secondary" onClick={() => salvar(true)}>Excluir</button>}
      </div>
      <p role="status">{aviso}</p>
      <p>{data(d.mes)} · {mensal.length} folha(s) salva(s) · Líquido do mês {moeda(mensal.reduce((s,f) => s + totais(f).liquido,0))}</p>
    </form>
    {createPortal(<article id="holerite">
      <style>{`#holerite{display:none}
        @media print {
          body:has(details[open] form .imprimir-folha) > :not(#holerite){display:none!important}
          body:has(details[open] form .imprimir-folha) #holerite{display:block;color:black;background:white;font:11pt Arial}
          #holerite section{display:grid;grid-template-columns:repeat(3,1fr);margin:16px 0}
          #holerite div{padding:6px;border:1px solid #999;overflow-wrap:anywhere}
        }`}</style>
      <strong>Demonstrativo de pagamento de salário · Mensal · {data(d.mes)}</strong>
      <section>{Object.entries(campos).filter(([k]) => d[k]).map(([k,label]) =>
        <div key={k}>{label}<br/><b>{['mes','admissao'].includes(k) ? data(d[k]) :
          k in valores && !['dias','dep','taxa','faixa'].includes(k) ? moeda(centavos(d[k])) : k in valores ? d[k].replace('.',',') : d[k]}</b></div>)}</section>
      <div>Proventos {moeda(bruto)} · Descontos {moeda(descontos)} · <b>Total líquido {moeda(liquido)}</b></div>
      <br/><br/>Recebi em ___/___/______　　 Assinatura ___________________________
    </article>, document.body)}
  </details>
}

