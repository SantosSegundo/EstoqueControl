import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const url = Deno.env.get('SUPABASE_URL')!
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const origins = new Set(['https://santossegundo.github.io'])
const extraOrigin = Deno.env.get('EC_CONTAS_APP_ORIGIN')
if (extraOrigin) origins.add(extraOrigin)

const db = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
})
const loginPattern = /^[a-z0-9][a-z0-9._-]{2,39}$/
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
function temporaryPassword() {
  // 144 unbiased random bits, then a suffix to satisfy character-class policies.
  const random = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...random)).replaceAll('+', '-').replaceAll('/', '_') + '!Aa9'
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin')
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
  }
  if (origin && origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (status: number, body: object) => Response.json(body, { status, headers })
  const error = (status: number, mensagem: string) => reply(status, { mensagem, error: mensagem })
  if (origin && !origins.has(origin)) return error(403, 'Origem não autorizada.')
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return error(405, 'Método não permitido.')
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if (!token) return error(401, 'Entre novamente para continuar.')
  try {
    const auth = await db.auth.getUser(token)
    if (auth.error || !auth.data.user) return error(401, 'Entre novamente para continuar.')
    const bodyText = await request.text()
    if (bodyText.length > 2048) return error(413, 'Solicitação inválida.')
    let body: Record<string, unknown>
    try {
      const value = JSON.parse(bodyText)
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error()
      body = value
    } catch {
      return error(400, 'Solicitação inválida.')
    }
    const { acao, equipe_id } = body
    const login = typeof body.login === 'string' ? body.login.trim().toLowerCase() : null
    if ((acao !== 'criar_conta' && acao !== 'resetar_senha')
      || typeof equipe_id !== 'string' || !uuidPattern.test(equipe_id)
      || (acao === 'criar_conta' && (!login || !loginPattern.test(login)))) {
      return error(400, 'Informe um cadastro e um login válidos.')
    }
    const p_operador = auth.data.user.id
    const p_equipe_id = equipe_id.toLowerCase()
    const p_operacao = crypto.randomUUID()
    const reserved = await db.rpc('estoquecontrol_conta_reservar', {
      p_operador, p_equipe_id, p_acao: acao, p_login: login, p_operacao,
    })
    if (reserved.error) {
      switch (reserved.error.code) {
        case '42501': return error(403, 'Só o titular pode gerenciar senhas.')
        case '55P03': return error(409, 'Já há uma operação em andamento. Aguarde até 2 minutos.')
        case '23505': return error(409, 'Esse login está indisponível ou a conta já está vinculada.')
        case '22023': return error(400, 'O cadastro ainda não tem um login disponível.')
        default: return error(503, 'Não foi possível preparar a conta.')
      }
    }
    const chosen = reserved.data
    if (!chosen || typeof chosen.login !== 'string' || !loginPattern.test(chosen.login)
      || (chosen.usuario !== null && (typeof chosen.usuario !== 'string' || !uuidPattern.test(chosen.usuario))))
      return error(500, 'Não foi possível validar o cadastro.')

    const senha_temporaria = temporaryPassword()
    const app_metadata = { ec_equipe_id: p_equipe_id, ec_conta_operacao: p_operacao }
    const result = chosen.usuario
      ? await db.auth.admin.updateUserById(chosen.usuario, { password: senha_temporaria, app_metadata })
      : await db.auth.admin.createUser({
          email: chosen.login + '@acesso.estoquecontrol.invalid',
          email_confirm: true,
          password: senha_temporaria,
          app_metadata,
        })

    // An ambiguous Auth failure leaves the account locked until a retry. Only
    // an exact, server-marked prior create can be reclaimed. Never echo secrets.
    const user = result.data.user
    if (result.error || !user?.id || !user.updated_at)
      return error(503, 'Não foi possível concluir a conta. Aguarde 2 minutos antes de tentar novamente.')
    const completed = await db.rpc('estoquecontrol_conta_concluir', {
      p_operador, p_equipe_id, p_operacao, p_usuario: user.id,
      p_auth_atualizado_em: user.updated_at,
    })
    if (completed.error || completed.data !== true)
      return error(503, 'Conta ainda bloqueada. Aguarde 2 minutos antes de tentar novamente.')
    return reply(200, { login: chosen.login, senha_temporaria })
  } catch {
    return error(503, 'Não foi possível concluir a operação de conta.')
  }
})
