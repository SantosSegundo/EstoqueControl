import { tabela } from './precos.mjs'
import { pathToFileURL } from 'node:url'

const defaultInfoApi = 'https://info-api.infobrasilsistemas.com.br'
const pageSize = 100

function retryDelay(header, attempt) {
  const seconds = Number(header)
  if (header && Number.isFinite(seconds)) return Math.max(1, seconds) * 1000
  const date = Date.parse(header ?? '')
  return Number.isFinite(date) ? Math.max(1000, date - Date.now()) : 60_000 * (attempt + 1)
}

function serviceUrl(value, label) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`Use uma URL HTTPS para ${label}, sem credenciais nem parâmetros.`)
  }
  return url.href.replace(/\/$/, '')
}

function required(env, name) {
  const value = env[name]
  if (!value?.trim()) throw new Error(`Configure ${name}.`)
  return value
}

async function requestJson(fetcher, base, path, { method = 'GET', headers, body } = {}) {
  const options = {
    method,
    headers: { Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body),
    redirect: 'error',
  }
  let response
  for (let attempt = 0; ; attempt++) {
    response = await fetcher(base + path, { ...options, signal: AbortSignal.timeout(30_000) })
    if (response.status !== 429 || method !== 'GET' || attempt >= 3) break
    const delay = retryDelay(response.headers.get('retry-after'), attempt)
    if (delay > 900_000) break
    await response.body?.cancel()
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
  if (!response.ok) {
    await response.body?.cancel()
    const error = new Error(`${method} ${path.split('?')[0]} retornou HTTP ${response.status}.`)
    error.status = response.status
    throw error
  }
  if(response.status===204)return {data:null,headers:response.headers}
  try {
    return { data: await response.json(), headers: response.headers }
  } catch {
    throw new Error(`${method} ${path.split('?')[0]} não retornou um JSON válido.`)
  }
}

function readTokens(data, previousRefreshToken) {
  const accessToken = data?.access_token
  const refreshToken = data?.refresh_token ?? previousRefreshToken
  if (typeof accessToken !== 'string' || !accessToken || typeof refreshToken !== 'string' || !refreshToken) {
    throw new Error('A InfoAPI não retornou os tokens esperados.')
  }
  return { accessToken, refreshToken }
}

function pageHeader(headers, name) {
  const value = headers.get(name)
  const number = Number(value)
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(number)) {
    throw new Error(`A InfoAPI não informou um ${name} válido.`)
  }
  return number
}

function mapProduct(row) {
  const code = row?.PRO_CODIGO
  const id = typeof code === 'string' || Number.isSafeInteger(code) ? String(code).trim() : ''
  const name = typeof row?.PRO_DESCRICAO === 'string' ? row.PRO_DESCRICAO.trim() : ''
  const balance = row?.EST_ATUAL
  const physical = typeof balance === 'string' && balance.trim() ? Number(balance) : balance
  if (!id || !name || !Number.isFinite(physical) || Math.abs(physical) > Number.MAX_SAFE_INTEGER) {
    throw new Error('Há produto sem código, descrição ou saldo físico válido em EST_ATUAL.')
  }
  const brand = typeof row.MAR_DESCRICAO === 'string' ? row.MAR_DESCRICAO.trim() : ''
  return { id, name, brand: brand || 'Sem marca', physical, provision: null }
}

export async function readStock(env, fetcher = fetch, coral) {
  const storeId = required(env, 'INFOAPI_STORE_ID')
  if (!/^[1-9]\d*$/.test(storeId)) throw new Error('Informe o código numérico da filial em INFOAPI_STORE_ID.')
  const base = serviceUrl(env.INFOAPI_URL ?? defaultInfoApi, 'a InfoAPI')
  const id = required(env, 'INFOAPI_CLIENT_ID')
  const secret = required(env, 'INFOAPI_CLIENT_SECRET')
  const credentials = Buffer.from(`${id}:${secret}`, 'utf8').toString('base64')
  const login = await requestJson(fetcher, base, '/api/v1/auth/login', {
    method: 'POST', headers: { Authorization: `Basic ${credentials}` },
  })
  let tokens = readTokens(login.data)
  const observedAt = new Date().toISOString()

  async function readPage(page) {
    const query = new URLSearchParams({ storeId, page: String(page), pageSize: String(pageSize) })
    const path = `/api/v1/products?${query}`
    const request = () => requestJson(fetcher, base, path, {
      headers: { Authorization: `Bearer ${tokens.accessToken}`, 'X-Request-Count': 'true' },
    })
    try {
      return await request()
    } catch (error) {
      if (error.status !== 401) throw error
      const renewed = await requestJson(fetcher, base, '/api/v1/auth/refresh', {
        method: 'POST', body: { refresh_token: tokens.refreshToken },
      })
      tokens = readTokens(renewed.data, tokens.refreshToken)
      return request()
    }
  }

  const products = new Map()
  let pages = 1
  let total = 0
  for (let page = 1; page <= pages; page++) {
    const { data, headers } = await readPage(page)
    const currentPage = pageHeader(headers, 'X-Current-Page')
    const receivedPages = Math.max(1, pageHeader(headers, 'X-Total-Pages'))
    const receivedTotal = pageHeader(headers, 'X-Total-Count')
    if (page === 1) {
      pages = receivedPages
      total = receivedTotal
    }
    if ((currentPage !== page && !(total === 0 && currentPage === 0)) || receivedPages !== pages || receivedTotal !== total) {
      throw new Error('A paginação mudou durante a consulta. Execute a sincronização novamente.')
    }

    if (!Array.isArray(data)) throw new Error('A resposta de produtos não contém a lista esperada.')
    for (const row of data) {
      if(coral && row.MAR_DESCRICAO?.trim()==='CORAL')coral.push(row)
      const product = mapProduct(row)
      if (products.has(product.id)) throw new Error('A InfoAPI retornou um código de produto repetido.')
      products.set(product.id, product)
    }
  }
  if (products.size !== total) throw new Error('A consulta terminou com uma quantidade diferente do total informado pela InfoAPI.')

  return { p_produtos: [...products.values()], p_observado_em: observedAt }
}

export async function syncStock(env, publish, fetcher = fetch) {
  const coral = []
  const stock = await readStock(env, fetcher,coral)
  if (!publish) return { produtos: stock.p_produtos.length }

  const base = serviceUrl(required(env, 'SUPABASE_URL'), 'o Supabase')
  const key = required(env, 'SUPABASE_SECRET_KEY')
  if (!key.startsWith('sb_secret_')) throw new Error('Configure a chave secreta do Supabase no servidor.')
  const { data } = await requestJson(fetcher, base, '/rest/v1/rpc/estoquecontrol_receber_estoque', {
    method: 'POST', headers: { apikey: key }, body: stock,
  })
  if (typeof data?.aplicado !== 'boolean' || !Number.isSafeInteger(data.produtos)) {
    throw new Error('O Supabase não retornou a confirmação esperada.')
  }
  if (data.aplicado && coral.length){
    const itens=tabela(coral)
    await requestJson(fetcher,base,'/rest/v1/rpc/coral_atualizar',{
      method:'POST',headers:{apikey:key},body:{itens,observado:stock.p_observado_em}
    })
  }
  return data
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.some((arg) => arg !== '--publicar')) throw new Error('Use --publicar para enviar o estoque ao Supabase.')
    const result = await syncStock(process.env, args.includes('--publicar'))
    const status = result.aplicado === undefined ? 'Consulta validada' : result.aplicado ? 'Estoque sincronizado' : 'Estoque já atualizado'
    console.log(`${status}. Produtos: ${result.produtos}.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
