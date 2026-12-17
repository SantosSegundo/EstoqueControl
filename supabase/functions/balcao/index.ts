import { createClient } from 'npm:@supabase/supabase-js@2'
import { pedido, cotar, conectar } from './erp.mjs'

const env = Deno.env.toObject()
const headers = {
  'Access-Control-Allow-Origin': env.APP_ORIGIN || 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
const api = conectar(env)
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return reply({}, 405)
  try {
    const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return reply({}, 401)
    const {
      data: { user },
    } = await db.auth.getUser(token)
    if (!user) return reply({}, 401)
    const { data: member } = await db
      .from('estoquecontrol_membros')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()
    if (!member) return reply({}, 403)
    const { data: allowed } = await db.rpc('balcao_limite', { uid: user.id })
    if (!allowed) return reply({}, 429)
    const body = await req.json()
    if (
      body.op === 'criar' &&
      ['address', 'time', 'region', 'notes', 'requestId', 'vehicle', 'status'].some(
        (k) => typeof body.draft?.[k] !== 'string' || body.draft[k].length > 500,
      )
    )
      return reply({}, 400)
    if (body.op === 'criar' && env.DAV_VALIDADO === 'sim') {
      const { dav, cliente, address, region, time, notes, status, vehicle, requestId } = body.draft
      const original = await pedido(api, env, { dav, cliente })
      if (
        !requestId ||
        !time ||
        JSON.stringify(original.items) !== JSON.stringify(body.draft.items) ||
        original.customer !== body.draft.customer ||
        original.address !== body.draft.originalAddress
      )
        return reply({}, 409)
      const d = {
        ...original,
        originalAddress: original.address,
        address,
        region,
        time,
        notes,
        status,
        vehicle,
        requestId,
      }
      const { data, error } = await db.rpc('gravar_entrega', {
        d,
        filial_id: env.INFOAPI_STORE_ID,
        autor: user.id,
      })
      if (error) throw error
      return reply(data)
    }
    if (body.op === 'dav' && env.DAV_VALIDADO === 'sim') return reply(await pedido(api, env, body))
    if (env.CORAL_VALIDADA !== 'sim') return reply({}, 403)
    if (body.op === 'cores' && typeof body.busca === 'string' && body.busca.trim().length >= 2) {
      const { data, error } = await db.rpc('coral_buscar', {
        termo: body.busca.trim().slice(0, 80),
        pagina: Math.min(10000, Math.max(0, Number(body.pagina) || 0)),
      })
      if (error) throw error
      return reply(data)
    }
    if (body.op === 'cotar') {
      const { data, error } = await db.rpc('coral_formula', { chave: body.id })
      if (error || !data) return reply({}, 404)
      return reply(await cotar(api, env, data, body.quantidade))
    }
    return reply({}, 400)
  } catch {
    return reply({ erro: 'Consulta indisponível ou dados incompatíveis.' }, 422)
  }
})
