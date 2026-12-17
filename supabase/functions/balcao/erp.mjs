function check(ok) {
  if (!ok) throw Error('Consulta não validada')
}
const codigo = (v) => typeof v === 'string' && /^\d{1,20}$/.test(v)
export function conectar(env, request = fetch) {
  let tokens
  async function json(path, authorization, body) {
    const res = await request('https://info-api.infobrasilsistemas.com.br/api/v1/' + path, {
      method: path.startsWith('auth/') ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw Object.assign(Error('InfoAPI'), { status: res.status })
    return res.json()
  }
  return async (path) => {
    if (!tokens)
      tokens = await json('auth/login', 'Basic ' + btoa(env.INFOAPI_CLIENT_ID + ':' + env.INFOAPI_CLIENT_SECRET))
    const read = () => json(path, 'Bearer ' + tokens.access_token)
    try {
      return await read()
    } catch (e) {
      if (e.status !== 401) throw e
      const refresh_token = tokens.refresh_token
      tokens = undefined
      tokens = { refresh_token, ...(await json('auth/refresh', '', { refresh_token })) }
      return read()
    }
  }
}
export async function pedido(api, env, { dav, cliente }) {
  const loja = env.INFOAPI_STORE_ID
  check(codigo(dav) && codigo(cliente) && codigo(loja))
  const o = await api('orders/' + dav + '?storeId=' + loja)
  check(
    String(o.LOJ_CODIGO) === loja &&
      String(o.CLI_CODIGO) === cliente &&
      String(o.VEN_NUMERO) === dav &&
      env.SITUACOES_VALIDAS?.split(',').includes(String(o.SIT_CODIGO)) &&
      o.items?.length,
  )
  const c = await api('clients/' + cliente)
  check(String(c.CLI_CODIGO) === cliente && c.CLI_NOME && c.CLI_ENDERECO && c.MUN_NOME)
  const address = [
    c.CLI_ENDERECO,
    c.CLI_NUMERO,
    c.CLI_COMPL_ENDERECO,
    c.CLI_BAIRRO,
    c.MUN_NOME,
    c.CLI_UF,
    c.CLI_CEP,
  ]
    .filter(Boolean)
    .join(', ')
  const items = o.items.map((i) => {
    check(i.PRO_CODIGO && i.PRO_DESCRICAO && Number(i.IVD_QTDE) > 0)
    return { code: String(i.PRO_CODIGO), name: i.PRO_DESCRICAO, quantity: Number(i.IVD_QTDE) }
  })
  return { dav, cliente, customer: c.CLI_NOME, address, items }
}
export async function cotar(api, env, f, q) {
  const table = env.INFOAPI_PRICE_TABLE
  check(codigo(table) && codigo(env.INFOAPI_STORE_ID) && Number.isInteger(q) && q > 0 && q <= 999)
  const cache = new Map()
  async function price(m) {
    check(m && codigo(m.sku) && m.unit)
    if (!cache.has(m.sku))
      cache.set(m.sku, api('products/id/' + m.sku + '?storeId=' + env.INFOAPI_STORE_ID + '&priceTable=' + table))
    const p = await cache.get(m.sku)
    check(
      String(p.PRO_CODIGO) === m.sku &&
        p.PRO_UNIDADE === m.unit &&
        /^\d+(\.\d{1,6})?$/.test(String(p.PRECO)) &&
        Number(p.PRECO) > 0,
    )
    const [whole, frac = ''] = String(p.PRECO).split('.')
    return BigInt(whole + frac.padEnd(6, '0'))
  }
  const round = (v, d) => Number((v + d / 2n) / d)
  const baseCentavos = round(await price(f.mapping.base), 10000n)
  const pigmentos = await Promise.all(
    f.doses.map(async ([nome, shots]) => {
      const m = f.mapping[nome]
      const micro = await price(m)
      check(Number.isSafeInteger(m.mlUnit) && m.mlUnit > 0)
      const dose = shots * 308 * q
      check(Number.isSafeInteger(dose) && dose > 0)
      return {
        nome,
        sku: m.sku,
        unit: m.unit,
        mlUnit: m.mlUnit,
        precoMicro: String(micro),
        dose,
        mlPorLata: (shots * 308) / 1e5,
        mlTotal: dose / 1e5,
        valor: round(micro * BigInt(dose), 1000000000n * BigInt(m.mlUnit)),
      }
    }),
  )
  const pigmentosTotal = pigmentos.reduce((s, p) => s + p.valor, 0)
  const total = baseCentavos * q + pigmentosTotal
  return {
    receita: f.id,
    quantidade: q,
    base: f.base,
    baseSku: f.mapping.base.sku,
    baseCentavos,
    basesTotal: baseCentavos * q,
    pigmentosTotal,
    pigmentos,
    mlTotal: pigmentos.reduce((s, p) => s + p.dose, 0) / 1e5,
    markup: 0,
    total,
    unitario: Math.round(total / q),
    tabela: table,
    data: new Date().toISOString(),
  }
}
