import { conectar, pedido, cotar } from '../supabase/functions/balcao/erp.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const env = { INFOAPI_STORE_ID: '1', SITUACOES_VALIDAS: '2', INFOAPI_PRICE_TABLE: '1' }
test('401 renova uma vez', async () => {
  const codes = [200, 401, 200, 200]
  const api = conectar(env, async () =>
    Response.json({ access_token: 'a', refresh_token: 'b' }, { status: codes.shift() }),
  )
  await api('orders/1')
  assert.equal(codes.length, 0)
})
test('403 não renova', async () => {
  const api = conectar(env, async () => Response.json({}, { status: 403 }))
  await assert.rejects(api('orders/1'), { status: 403 })
})
test('confere vínculo antes de consultar cliente', async () => {
  const order = {
    VEN_NUMERO: 11,
    LOJ_CODIGO: 1,
    CLI_CODIGO: 3,
    SIT_CODIGO: 2,
    items: [{ PRO_CODIGO: 1, PRO_DESCRICAO: 'A', IVD_QTDE: 2 }],
  }
  const api = async (p) =>
    p.startsWith('orders') ? order : { CLI_CODIGO: 3, CLI_NOME: 'Teste', CLI_ENDERECO: 'Rua', MUN_NOME: 'Cidade' }
  const input = { dav: '11', cliente: '3' }
  assert.equal((await pedido(api, env, input)).items.length, 1)
  await assert.rejects(pedido(api, env, { ...input, cliente: '2' }))
  order.LOJ_CODIGO = 2
  await assert.rejects(pedido(api, env, input))
})
test('centésimos de impulso e preço por litro', async () => {
  const f = {
    mapping: { base: { sku: '1', unit: 'UN' }, A: { sku: '2', unit: 'L', mlUnit: 1000 } },
    doses: [['A', 300]],
  }
  const api = async (p) =>
    p.startsWith('products/id/1?')
      ? { PRO_CODIGO: 1, PRO_UNIDADE: 'UN', PRECO: 40 }
      : { PRO_CODIGO: 2, PRO_UNIDADE: 'L', PRECO: 100 }
  const result = await cotar(api, env, f, 2)
  assert.equal(result.total, 8018)
  assert.equal(result.mlTotal, 1.848)
  await assert.rejects(cotar(async () => ({}), env, f, 2))
})

import { resumo } from '../src/pedidos.ts'
import { parse } from './coral.mjs'
test('três latas, duas bases e pigmentos compartilhados entre cores', () => {
  const item = (sku, q, shots) => ({
    receita: { marca: 'Teste', cor: sku, embalagem: sku },
    precoUnitario: 10,
    cotacao: {
      baseSku: sku,
      quantidade: q,
      basesTotal: q * 10,
      pigmentosTotal: 0,
      pigmentos: shots.map((n, i) => ({
        nome: 'Mesma descrição',
        sku: String(i),
        unit: 'ML',
        mlUnit: 1,
        dose: n * 308 * q,
      })),
    },
  })
  const pedido = { itens: [item('A', 2, [300, 70, 60]), item('B', 1, [1200, 280, 240])] }
  const original = resumo(pedido)
  assert.equal(original.bases.length, 2)
  assert.deepEqual(
    original.pigmentos.map((p) => p.dose),
    [554400, 129360, 110880],
  )
  pedido.itens.push(item('C', 1, [100]))
  assert.equal(resumo(pedido).pigmentos[0].dose, 585200)
  pedido.itens[2] = item('C', 2, [100])
  assert.equal(resumo(pedido).pigmentos[0].dose, 616000)
  pedido.itens.pop()
  assert.deepEqual(resumo(pedido), original)
})
test('importação mantém código, dose e alternativa para cor sem nome', () => {
  const cols = Array(29).fill('')
  Object.assign(cols, { 0: '1', 1: '001', 3: 'A', 4: '800', 5: 'Teste', 6: 'XY', 11: '0001,23', 24: '7' })
  const r = parse(cols.join(';'))
  assert.equal(r.cor, '001')
  assert.deepEqual(r.doses, [['XY', 123]])
  cols[11] = '-1'
  assert.throws(() => parse(cols.join(';')))
})

import { tabela } from './precos.mjs'
test('associa produto, base e tamanho exatos e exclui variantes e códigos duplicados',()=>{
 const row={PRO_CODIGO:'1',PRO_DESCRICAO:'CORAL RENDE MUITO TINTING 16LT BASE PM',MAR_DESCRICAO:'CORAL',PRO_UNIDADE:'UN',PRECO:1,EST_ATUAL:2}
 const p={...row,PRO_CODIGO:'2',PRO_UNIDADE:'ML',PRO_DESCRICAO:'CORAL ACOTONE TESTE AB1 ML',PRECO:0.1234}
 const t=tabela([row,p,{...row,PRO_DESCRICAO:row.PRO_DESCRICAO+' (TESTE)'}])
 assert.equal(t.bases['RENDE MUITO'].PM['16000 ml'].sku,'1')
 assert.equal(t.pigmentos.AB1.preco,0.1234)
 assert.equal(tabela([p,p]).pigmentos.AB1,null)
})
