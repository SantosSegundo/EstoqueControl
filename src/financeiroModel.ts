export type TipoLancamento = 'receita' | 'despesa'
export type Lancamento = {
  id: string
  tipo: TipoLancamento
  descricao: string
  categoria: string
  valorCentavos: number
  vencimento: string
  liquidacao: string | null
}
export type DadosLancamento = Omit<Lancamento, 'id'>

export const categorias: Record<TipoLancamento, string[]> = {
  receita: ['Vendas', 'Serviços', 'Outras receitas'],
  despesa: ['Fornecedores', 'Aluguel', 'Folha de pagamento', 'Energia e água', 'Impostos', 'Frete', 'Marketing', 'Manutenção', 'Outras despesas'],
}

export function hojeLocal() {
  const data = new Date()
  return new Date(Date.UTC(data.getFullYear(), data.getMonth(), data.getDate())).toISOString().slice(0, 10)
}

export function moeda(centavos: number) {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function paraCentavos(valor: string) {
  const normalizado = valor.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalizado)) return null
  const [inteiro, decimal = ''] = normalizado.split('.')
  const centavos = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0'))
  return Number.isSafeInteger(centavos) && centavos > 0 && centavos <= 99999999999 ? centavos : null
}

export function dataReferencia(item: Lancamento) {
  return item.liquidacao ?? item.vencimento
}

export function resumoFinanceiro(itens: Lancamento[]) {
  return itens.reduce((r, item) => {
    if (item.liquidacao) {
      if (item.tipo === 'receita') r.recebido += item.valorCentavos
      else r.pago += item.valorCentavos
    } else {
      if (item.tipo === 'receita') r.aReceber += item.valorCentavos
      else r.aPagar += item.valorCentavos
    }
    return r
  }, { recebido: 0, pago: 0, aReceber: 0, aPagar: 0 })
}
