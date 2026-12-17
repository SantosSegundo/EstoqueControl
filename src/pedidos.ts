export type Receita = { id: string; marca: string; linha: string; cor: string; embalagem: string }
export type Resultado = {
  saldo?: number
  baseSku?: string
  tabela?: string
  data?: string
  receita: string
  quantidade: number
  base: string
  baseCentavos: number
  basesTotal: number
  pigmentosTotal: number
  markup: number
  unitario: number
  total: number
  mlTotal: number
  pigmentos: {
    nome: string
    sku?: string
    unit?: string
    mlUnit?: number
    saldo?: number
    precoMl?: number
    dose?: number
    valor?: number
    precoMicro?: string
    mlPorLata: number
    mlTotal: number
  }[]
}
export type Mistura = { id: string; receita: Receita; cotacao: Resultado; precoUnitario: number }
export type Cliente = { nome: string; contato: string; endereco: string; observacoes: string }
export type Pedido = { id: number; fechado: boolean; itens: Mistura[]; cliente: Cliente }
export const dinheiro = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const subtotal = (item: Mistura) =>
  item.cotacao.tabela === 'InfoBrasil padrão' && item.precoUnitario === item.cotacao.unitario
    ? item.cotacao.total : item.precoUnitario * item.cotacao.quantidade
export const totalPedido = (pedido: Pedido) => pedido.itens.reduce((soma, item) => soma + subtotal(item), 0)
export const nomePedido = (pedido: Pedido) =>
  'Pedido #' + pedido.id + (pedido.cliente.nome ? ' · ' + pedido.cliente.nome : '')

export function resumo(pedido: Pedido) {
  const bases = new Map<string, { sku: string; nome: string; qtd: number; valor: number }>()
  const pigmentos = new Map<
    string,
    { sku: string; nome: string; dose: number; valor: number; unit: string; mlUnit: number }
  >()
  for (const { receita: r, cotacao: c } of pedido.itens) {
    const sku = c.baseSku ?? ''
    const nome = [r.marca, r.linha, c.base, r.embalagem].join(' · ')
    const key = JSON.stringify([sku || nome, r.embalagem])
    const base = bases.get(key) ?? { sku, nome, qtd: 0, valor: 0 }
    base.qtd += c.quantidade
    base.valor += c.basesTotal
    bases.set(key, base)
    for (const p of c.pigmentos) {
      const key = JSON.stringify([p.sku || [r.marca, p.nome], p.unit, p.mlUnit])
      const row = pigmentos.get(key) ?? {
        sku: p.sku ?? '',
        nome: p.nome,
        dose: 0,
        valor: 0,
        unit: p.unit ?? 'ml',
        mlUnit: p.mlUnit ?? 1,
      }
      row.dose += p.dose ?? Math.round(p.mlTotal * 100000)
      row.valor += p.valor ?? 0
      pigmentos.set(key, row)
    }
  }
  const valorBases = pedido.itens.reduce((sum, i) => sum + i.cotacao.basesTotal, 0)
  const valorPigmentos = pedido.itens.reduce((sum, i) => sum + i.cotacao.pigmentosTotal, 0)
  return {
    bases: [...bases.values()],
    pigmentos: [...pigmentos.values()],
    valorBases,
    valorPigmentos,
    ajuste: totalPedido(pedido) - valorBases - valorPigmentos,
  }
}
