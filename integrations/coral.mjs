import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { isUtf8 } from 'node:buffer'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function parse(line) {
  const a = line.split(';').map((x) => x.trim())
  if (a[6] === 'Tinter1') return null
  if (a.length === 29 && a[28] === '') a.pop()
  if (a.length !== 28 || !/^\d+$/.test(a[0]) || ![1, 3, 4, 5, 24].every((i) => a[i])) throw Error('layout')
  const doses = []
  for (let i = 6; i <= 10; i++) {
    const raw = a[i + 5] || '0'
    if (!/^\d+(,\d{1,2})?$/.test(raw)) throw Error('decimal')
    const [n, f = ''] = raw.split(',')
    const shots = Number(n + f.padEnd(2, '0'))
    if (!Number.isSafeInteger(shots) || Boolean(a[i]) !== Boolean(shots)) throw Error('dose')
    if (shots) doses.push([a[i], shots])
  }
  return {
    codigo: a[1],
    cor: [a[23], a[1], a[2]].filter(Boolean).join(' · '),
    base: a[3],
    embalagem: a[4] + ' ml',
    produto: a[5],
    baseId: a[24],
    data: a[20],
    doses,
  }
}

async function run(dir, publish) {
  const files = readdirSync(dir)
    .filter((x) => /\.txt$/i.test(x))
    .sort()
  if (!files.length) throw Error('Pasta vazia')
  const hash = createHash('sha256')
  const counts = new Map(),
    bases = new Set(),
    pigments = new Set()
  let invalid = 0,
    total = 0,
    blocked = 0
  function* rows(digest) {
    for (const file of files) {
      const bytes = readFileSync(join(dir, file))
      digest.update(file).update(bytes)
      const text = new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'windows-1252').decode(bytes)
      let n = 0
      for (const line of text.split(/\r?\n/)) {
        n++
        if (!line.trim()) continue
        try {
          const r = parse(line)
          if (r) yield { ...r, file, n, key: JSON.stringify([r.codigo, r.produto, r.embalagem]) }
        } catch {
          invalid++
          console.error('Registro inválido', files.indexOf(file) + 1, n)
        }
      }
    }
  }
  for (const r of rows(hash)) {
    counts.set(r.key, (counts.get(r.key) || 0) + 1)
    total++
    bases.add(r.baseId)
    r.doses.forEach(([code]) => pigments.add(code))
  }
  const lote = hash.digest('hex')
  const check = createHash('sha256')
  const env = process.env
  async function upload(linhas, final = false) {
    if (!publish) return
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.CORAL_STAGING_URL) || !env.CORAL_STAGING_SECRET || invalid)
      throw Error('Confira homologação e registros')
    const res = await fetch(env.CORAL_STAGING_URL + '/rest/v1/rpc/coral_importar', {
      method: 'POST',
      redirect: 'error',
      headers: { apikey: env.CORAL_STAGING_SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lote, linhas, total, final }),
    })
    if (!res.ok) throw Error('Falha de importação HTTP ' + res.status)
  }
  let batch = []
  const sample = []
  for (const r of rows(check)) {
    const pending = counts.get(r.key) > 1
    if (pending) blocked++
    if (r.produto === 'RENDE MUITO' && r.codigo === '1017' && ['800 ml', '3200 ml'].includes(r.embalagem))
      sample.push(r)
    batch.push({ ...r, pending, id: lote + ':' + files.indexOf(r.file) + ':' + r.n })
    if (batch.length === 500) {
      await upload(batch)
      batch = []
    }
  }
  if (check.digest('hex') !== lote) throw Error('Arquivos alterados durante a leitura')
  if (batch.length) await upload(batch)
  await upload([], true)
  const dose = sample.reduce(
    (sum, r) => sum + r.doses.reduce((v, [, shots]) => v + shots * 308 * (r.embalagem === '800 ml' ? 2 : 1), 0),
    0,
  )
  console.log({
    files: files.length,
    total,
    invalid: invalid / 2,
    blocked,
    bases: bases.size,
    pigments: pigments.size,
    testeMl: dose / 1e5,
  })
  if (invalid) process.exitCode = 1
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run(process.argv[2], process.argv[3] === '--homologar')
