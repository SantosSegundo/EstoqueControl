const linhas = [
  ['CORAL RENDE MUITO', 'RENDE MUITO'],
  ['CORAL 3 EM 1', '3 EM 1 FOSCO'],
  ['CORAL MASTER', 'CORAL MASTER FOSCO'],
  ['CORAL BRILHO E PROT.', 'CORALAR ACRILICO + BRILHO E PROTECAO'],
  ['CORAL PROT.SOL E CHUVA IMP', 'NOVO PROTECAO SOL&CHUVA PINTURA IMPERMEABILIZANTE'],
  ['CORAL SOL E CHUVA ACR.TOTAL', 'PROTECAO SOL&CHUVA ACRILICO TOTAL'],
  ['CORAL RENOVA FOSCO', 'RENOVA PAREDES & TETOS'],
  ['CORAL RENOVA LOUSA ACET.', 'RENOVA EFEITO LOUSA AC'],
  ['DECORA FOSCO', 'DECORA MATTE EXTRA FOSCO (NOVO)'],
  ['DECORA SEDA ACETINADA', 'DECORA SEDA ACETINADO (NOVO)'],
  ['DECORA SB', 'DECORA DIAMANTE SB'],
  ['ESM.CORALIT ALT.BRIL.', 'CORALIT ULTRA RESISTENCIA ALTO BRILHO'],
  ['ESM.CORALIT BALANCE AC.', 'CORALIT ULTRA RESISTENCIA BALANCE ACETINADO'],
]
export function tabela(rows) {
  const bases = {},
    pigmentos = {}
  for (const { PRO_CODIGO, PRO_DESCRICAO, MAR_DESCRICAO, PRO_UNIDADE, PRECO, EST_ATUAL } of rows) {
    if (MAR_DESCRICAO?.trim() !== 'CORAL' || !(Number(PRECO) > 0)) continue
    const nome = PRO_DESCRICAO.trim().replace(/\s+/g, ' ')
    const item = { sku: String(PRO_CODIGO), preco: Number(PRECO), saldo: Number(EST_ATUAL) }
    const pigmento = nome.match(/^CORAL ACOTONE .* ([A-Z]{2}\d) ML$/)
    if (pigmento && PRO_UNIDADE === 'ML') {
      const code = pigmento[1]
      pigmentos[code] = code in pigmentos ? null : item
      continue
    }
    const linha = linhas.find(([prefix]) => nome.startsWith(prefix))?.[1]
    const base = nome.match(/BASE ([A-Z]+)\b/)?.[1]
    const volume = nome.replace('0 8 BASE', '0,8 BASE').match(/\b(0,8|3,2|16|800)\s*(ML|LT|L)?\b/)
    if (!linha || !base || !volume || nome.includes('(') || PRO_UNIDADE !== 'UN') continue
    const size = Number(volume[1].replace(',', '.')) * (volume[2] === 'ML' ? 1 : 1000) + ' ml'
    bases[linha] ??= {}
    const grupo = (bases[linha][base] ??= {})
    grupo[size] = size in grupo ? null : item
  }
  return { bases, pigmentos }
}
