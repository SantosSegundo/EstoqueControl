import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker
type Celula = { x: number, y: number, texto: string }
const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()
const decimal = (s: string) => s.replace(/\.(?=\d{3}(?:[.,]|$))/g,'').replace(',','.')
const numeros = (s: string) => [...s.matchAll(/\b\d+(?:\.\d{3})*[.,]\d{2}\b/g)].map(m => decimal(m[0]))

export function interpretar(celulas: Celula[]) {
  const linhas: Celula[][] = []
  for (const c of celulas.sort((a,b) => a.y-b.y)) {
    const ultima = linhas.at(-1)
    if (ultima && Math.abs(ultima[0].y-c.y) < 3) ultima.push(c)
    else linhas.push([c])
  }
  const textos = linhas.map(l => l.sort((a,b) => a.x-b.x).map(c => c.texto).join(' '))
  const texto = normal(textos.join('\n'))
  const d: Record<string,string> = {}
  const cpfs = new Set(texto.match(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g))
  if (cpfs.size > 1) return {}
  const mes = texto.match(/(?:^|[^\d/])(0[1-9]|1[0-2])\/(20\d\d)\b/)
  if (mes) d.mes = mes[2]+'-'+mes[1]
  const adm = texto.match(/ADMISSAO[:\s]*(\d\d)\/(\d\d)\/(\d{4})/)
  if (adm) d.admissao = [adm[3],adm[2],adm[1]].join('-')
  d.cpf = [...cpfs][0] || ''
  d.cnpj = texto.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/)?.[0] || ''
  const rotulos: Record<string,RegExp> = {
    matricula:/^(?:CADASTRO|MATRICULA|CODIGO DO FUNCIONARIO)$/, nome:/^(?:NOME(?: DO FUNCIONARIO)?|FUNCIONARIO)$/,
    codigo:/^EMPRESA$/, local:/^LOCAL$/, departamento:/^DEPARTAMENTO$/, fl:/^FL$/, cbo:/^CBO$/, cargo:/^(CARGO|FUNCAO)$/,
  }
  for (const [i,l] of linhas.entries()) {
    const s = normal(textos[i])
    if (/^(?:\d+\s*)?.*(LTDA|EIRELI)\b/.test(s) && !d.empresa)
      d.empresa = textos[i].replace(/^\d+\s*[-–]?\s*/,'').match(/^.*?(?:LTDA|EIRELI)\b/i)?.[0] || ''
    for (const [k,re] of Object.entries(rotulos)) {
      const j = l.findIndex(c => re.test(normal(c.texto).replace(/:$/,'').trim()))
      if (j < 0) continue
      const coluna = (n:number) => linhas[n]?.filter(c => c.x >= l[j].x-6 && c.x < (l[j+1]?.x ?? Infinity)-6).map(c => c.texto).join(' ')
      const v = coluna(i+1)
      if (v && (['nome','cargo'].includes(k) ? /^[^\d]+$/.test(v) : /^[\d.-]+$/.test(v))) d[k] = v
      const cargo = coluna(i+2)
      if (k === 'nome' && cargo && /^[^\d:]+$/.test(cargo) && !/DESCRICAO|REFERENCIA/.test(normal(cargo))) d.cargo = cargo
    }
    const pessoa = s.match(/^(\d+)\s+([A-Z ][A-Z .'-]+?)\s+(\d{6})\b/)
    if (pessoa) Object.assign(d,{matricula:pessoa[1],nome:pessoa[2],cbo:pessoa[3]})
    const nome = s.match(/^(?:NOME(?: DO FUNCIONARIO)?|FUNCIONARIO):\s*([A-Z .'-]+?)(?:\s+(?:CPF|CBO)|$)/)
    if (nome) d.nome = nome[1].trim()
    const mat = s.match(/(?:CADASTRO|MATRICULA):\s*(\d+)/)
    if (mat) d.matricula = mat[1]
    const valor = numeros(s).at(-1)
    if (valor && !/BASE|BAS CALC|SAL CONT/.test(s)) {
      if (/HORAS NORMAIS|SALARIO MENSAL|SALARIO NORMAL/.test(s)) {
        d.salario = valor
        const dias = s.match(/(\d{1,2})\s*DIAS/)
        if (dias) d.dias = dias[1]
      } else if (/GRATIFICACAO/.test(s)) d.bonus = valor
      else if (/^(?:\d+\s+)?I\.?N\.?S\.?S\.?\b/.test(s) && !/%\s*$/.test(s)) {
        d.inss = valor
        const taxa = s.match(/(\d+(?:[.,]\d+)?)\s*%/)
        if (taxa) d.taxa = decimal(taxa[1])
      } else if (/^(?:\d+\s+)?IRRF\b/.test(s)) d.ir = valor
    }
    if (/SALARIO BASE/.test(s)) {
      if (/FGTS.*IRRF/.test(s)) {
        const vs = numeros(textos[i+1] || '')
        if (vs.length >= 5 && /INSS.*FGTS.*FGTS/.test(s)) {
          ;['base','baseInss','baseFgts','fgts','baseIr','faixa'].forEach((k,n) => { if (vs[n]) d[k] = vs[n] })
          const dep = textos[i+1].match(/\s(\d{1,2})$/)
          if (dep && /\bDEP\b/.test(s)) d.dep = dep[1]
        }
      } else if (valor) d.base = valor
    }
  }
  return d
}

export async function lerPagina(file:File, pagina:number) {
  const tarefa = getDocument({data: await file.arrayBuffer(), isEvalSupported:false})
  try {
    const pdf = await tarefa.promise
    const page = await pdf.getPage(pagina)
    const view = page.getViewport({scale:1})
    const itens = await page.getTextContent()
    const celulas = itens.items.flatMap(item => {
      if (!('str' in item) || !item.str.trim()) return []
      const [x,y] = view.convertToViewportPoint(item.transform[4],item.transform[5])
      return [{x,y,texto:item.str.trim()}]
    })
    const viewport = page.getViewport({scale:Math.min(2,2000/Math.max(view.width,view.height))})
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({canvas,viewport}).promise
    return { dados: interpretar(celulas), imagem:canvas.toDataURL(), paginas:pdf.numPages }
  } finally {
    await tarefa.destroy()
  }
}
