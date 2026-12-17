export const STAFF_DOMAIN = '@acesso.estoquecontrol.invalid'
export const staffLoginPattern = /^[a-z0-9][a-z0-9._-]{2,39}$/
export function normalizeLogin(input: string) {
  return input.trim().toLowerCase()
}
export function loginEmail(input: string) {
  const key = normalizeLogin(input)
  if (key.includes('@')) return key
  return staffLoginPattern.test(key) ? key + STAFF_DOMAIN : null
}
