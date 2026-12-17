import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isUtf8 } from 'node:buffer'
import { parse } from './coral.mjs'

const dir = process.argv[2]
const cores = new Map()
const chaves = new Map()
const linhas = new Set()
const bases = new Set()
const volumes = new Set()
let total = 0
for (const file of readdirSync(dir).filter((f) => /\.txt$/i.test(f))) {
  const bytes = readFileSync(join(dir, file))
  const text = new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'windows-1252').decode(bytes)
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const r = parse(line)
    if (!r) continue
    const key = JSON.stringify([r.produto, r.codigo, r.embalagem])
    chaves.set(key, (chaves.get(key) ?? 0) + 1)
    linhas.add(r.produto)
    bases.add(r.baseId)
    volumes.add(r.embalagem)
    const opcoes = cores.get(r.cor) ?? new Map()
    const opcao = [r.produto, r.base, r.embalagem]
    opcoes.set(JSON.stringify(opcao), { opcao, key, doses: r.doses })
    cores.set(r.cor, opcoes)
    total++
  }
}
const rows = Array.from(cores, ([cor, opcoes]) => ({
  cor,
  opcoes: Array.from(opcoes.values(), ({ opcao, key }) => [...opcao, chaves.get(key) > 1]),
}))
console.log({
  total,
  cores: rows.length,
  linhas: linhas.size,
  bases: bases.size,
  volumes: [...volumes],
  combinacoes: rows.reduce((n, r) => n + r.opcoes.length, 0),
})
const formulas = process.argv[3] === '--formulas'
if (formulas || process.argv[3] === '--publicar') {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(SUPABASE_URL) || !SUPABASE_SECRET_KEY || !total)
    throw Error('Confira o destino')
  if (formulas) {
    if (SUPABASE_URL !== 'https://htdnbofulbyoyfbqnnyg.supabase.co') throw Error('Destino inválido')
    for (const row of rows) {
      const receitas = Object.create(null)
      for (const {
        opcao: [produto, base, tamanho],
        key,
        doses,
      } of cores.get(row.cor).values()) {
        if (chaves.get(key) !== 1) continue
        receitas[produto] ??= Object.create(null)
        receitas[produto][base] ??= Object.create(null)
        receitas[produto][base][tamanho] = doses
      }
      row.receitas = receitas
      delete row.opcoes
    }
  }
  for (let i = 0; i < rows.length; i += 200) {
    const dados = rows.slice(i, i + 200)
    const res = await fetch(SUPABASE_URL + '/rest/v1/' + (formulas ? 'rpc/coral_carga' : 'coral_cores'), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        apikey: SUPABASE_SECRET_KEY,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(formulas ? { dados } : dados),
    })
    if (!res.ok) throw Error('Falha no lote ' + i + ' HTTP ' + res.status)
  }
  console.log('Catálogo publicado')
}
