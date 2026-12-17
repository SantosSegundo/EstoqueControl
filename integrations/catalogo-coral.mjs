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
for (const file of readdirSync(dir).filter(f => /\.txt$/i.test(f))) {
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
    opcoes.set(JSON.stringify(opcao), { opcao, key })
    cores.set(r.cor, opcoes)
    total++
  }
}
const rows = Array.from(cores, ([cor, opcoes]) => ({
  cor, opcoes: Array.from(opcoes.values(), ({opcao,key}) => [...opcao, chaves.get(key)>1])
}))
console.log({total, cores:rows.length, linhas:linhas.size, bases:bases.size, volumes:[...volumes], combinacoes:rows.reduce((n,r)=>n+r.opcoes.length,0)})
if (process.argv[3] === '--publicar') {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(SUPABASE_URL) || !SUPABASE_SECRET_KEY || !total) throw Error('Confira o destino')
  for (let i=0; i<rows.length; i+=200) {
    const res = await fetch(SUPABASE_URL+'/rest/v1/coral_cores', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
      headers:{apikey:SUPABASE_SECRET_KEY,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify(rows.slice(i,i+200))
    })
    if (!res.ok) throw Error('Falha no lote '+i+' HTTP '+res.status)
  }
  console.log('Catálogo publicado')
}
