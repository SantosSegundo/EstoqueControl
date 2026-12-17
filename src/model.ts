export const regions = ['Cascavel - CE', 'Pindoretama - CE', 'Beberibe - CE'] as const
export const deliveryStatuses = ['Separado', 'Em Rota', 'Entregue', 'Para Remarcar'] as const
export const deliveryVehicles = ['Strada', 'Moto'] as const
export type DeliveryStatus = (typeof deliveryStatuses)[number]
export type DeliveryVehicle = (typeof deliveryVehicles)[number]
export type Coordinates = [longitude: number, latitude: number]
export const deliveryBase = {
  name: 'São Paulo Tintas Home Center',
  address: 'Rua Noé Viana, 839 · Dom Bosco, Cascavel - CE · CEP 62850-000',
  // CNEFE 2022, estabelecimento São Paulo Tintas na Rua Noé Viana (endereço IBGE 221386204).
  coordinates: [-38.245701, -4.131097] as Coordinates,
}
export const deliveryCenters: Record<(typeof regions)[number], Coordinates> = {
  'Cascavel - CE': [-38.23583, -4.13083],
  'Pindoretama - CE': [-38.305, -4.02694],
  'Beberibe - CE': [-38.13083, -4.18],
}

export type Product = {
  id: string
  brand: string
  name: string
  size: string | null
  physical: number | null
  provision: number | null
  minimum: number | null
  zeroSince?: string | null
}

export type DeliveryDraft = {
  items?: {code:string;name:string;quantity:number}[]
  cliente?: string
  originalAddress?: string
  requestId?: string
  concluida?: string
  responsavel?: string
  versao?: number
  customer: string
  dav: string
  address: string
  time: string
  region: string
  notes: string
  status: DeliveryStatus
  vehicle: DeliveryVehicle | null
  coordinates?: Coordinates
}

export type Delivery = DeliveryDraft & { id: number; legacyDate?: string; legacyStatus?: string }
export type Store = {
  products: Product[]
  stockSyncedAt?: string
  deliveries: Delivery[]
  pedidos: import('./pedidos').Pedido[]
  ultimoPedidoId?: number
  deliverySamplesVersion?: 1
}
export type StockStatus = 'zero' | 'low' | 'minimum' | 'ok' | 'unreported'

const legacyKey = 'sao-paulo-tintas:operacoes:v1'
const previousStoreKey = 'sao-paulo-tintas:operacoes:v2'
export const storeKey = 'sao-paulo-tintas:operacoes:v3'

const olderCustomers: Record<string, string> = {
  '1042': 'Marina Costa', '1043': 'Pedro Lima', '1044': 'Ana Martins',
  '1045': 'Rafael Alves', '1046': 'Camila Moura', '1047': 'Lucas Ribeiro',
}

type LegacyStore = {
  deliveries: {
    id: number; order: string; address: string; neighborhood: string;
    city: string; window: string; date: string; status: string
  }[]
}

const storeCalendar = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'America/Fortaleza' })

export function daysWithoutStock(product: Product, today = new Date()) {
  if (product.physical === null || product.physical > 0 || !product.zeroSince) return null
  const days = (Date.parse(storeCalendar.format(today)) - Date.parse(product.zeroSince)) / 86400000
  return Number.isFinite(days) ? Math.max(0, days) : null
}

export function deficit(product: Product) {
  if (product.minimum === null || product.physical === null) return 0
  return Math.max(0, product.minimum - product.physical)
}

export function stockStatus(product: Product): StockStatus {
  if (product.physical !== null && product.physical <= 0) return 'zero'
  if (product.physical === null || product.minimum === null) return 'unreported'
  if (deficit(product) > 0) return 'low'
  return product.physical === product.minimum ? 'minimum' : 'ok'
}

export function scheduleOrder(item: Delivery) {
  const parts = /^(\d{1,2})(?:[:h](\d{2}))?/.exec(item.time)
  return parts ? Number(parts[1]) * 60 + Number(parts[2] ?? 0) : Infinity
}

export function nextId(deliveries: Delivery[]) {
  return deliveries.reduce((greatest, item) => Math.max(greatest, item.id), 0) + 1
}

function migratedStatus(status?: string): DeliveryStatus {
  if (status === 'Saiu para entrega' || status === 'Em Rota') return 'Em Rota'
  if (status === 'Entregue') return 'Entregue'
  if (status === 'Reagendar' || status === 'Para Remarcar') return 'Para Remarcar'
  return 'Separado'
}

function migrate(legacy: LegacyStore): Store {
  return {
    pedidos: [],
    products: [],
    deliveries: legacy.deliveries.map(({ id, order, address, neighborhood, city, window, date, status }) => ({
      id, customer: olderCustomers[order] ?? 'Cliente não informado', dav: order,
      address: [address, neighborhood, city].filter(Boolean).join(', '),
      time: window, region: [neighborhood, city].filter(Boolean).join(', '),
      notes: '', legacyDate: date, legacyStatus: status, status: migratedStatus(status), vehicle: null,
    })),
  }
}

function withDeliverySamples(store: Store): Store {
  if (store.deliverySamplesVersion === 1) return store

  const previous = store.deliveries.flatMap((item) => {
    const cityAtEnd = /(?:^|[,·])\s*(Fortaleza|Cascavel|Pindoretama|Beberibe)(?:\s*[-,]\s*CE)?\s*$/i
    const city = (cityAtEnd.exec(item.region)?.[1] ?? cityAtEnd.exec(item.address)?.[1])?.toLowerCase()
    if (city === 'fortaleza' || (!city && /\b(?:aldeota|meireles)\b/i.test(item.region))) return []
    const supportedRegion = regions.find((region) => region.split(' - ')[0].toLowerCase() === city)
    return [{ ...item, region: supportedRegion ?? item.region, status: migratedStatus(item.status ?? item.legacyStatus), vehicle: item.vehicle ?? null }]
  })
  const samples: DeliveryDraft[] = [
    { customer: 'Cliente teste 01', dav: 'DEMO-201', region: regions[0], address: 'Centro de Cascavel · ponto de teste', time: '08:30', notes: '', vehicle: 'Strada', status: 'Separado', coordinates: [-38.2381, -4.1303] },
    { customer: 'Cliente teste 02', dav: 'DEMO-202', region: regions[0], address: 'Centro de Cascavel · ponto de teste', time: '10:00', notes: '', vehicle: 'Moto', status: 'Em Rota', coordinates: [-38.2319, -4.1335] },
    { customer: 'Cliente teste 03', dav: 'DEMO-203', region: regions[2], address: 'Centro de Beberibe · ponto de teste', time: '11:30', notes: '', vehicle: 'Strada', status: 'Em Rota', coordinates: [-38.1282, -4.1792] },
    { customer: 'Cliente teste 04', dav: 'DEMO-204', region: regions[2], address: 'Centro de Beberibe · ponto de teste', time: '13:30', notes: '', vehicle: 'Moto', status: 'Entregue', coordinates: [-38.1349, -4.1822] },
    { customer: 'Cliente teste 05', dav: 'DEMO-205', region: regions[2], address: 'Centro de Beberibe · ponto de teste', time: '15:00', notes: '', vehicle: 'Strada', status: 'Para Remarcar', coordinates: [-38.1316, -4.177] },
  ]
  const firstId = nextId(store.deliveries)
  return { ...store, deliverySamplesVersion: 1, deliveries: [...previous, ...samples.map((sample, index) => ({ ...sample, id: firstId + index }))] }
}

export function createEmptyStore(): Store {
  return { products: [], deliveries: [], pedidos: [], deliverySamplesVersion: 1 }
}

export function readStore(): Store {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey) ?? localStorage.getItem(previousStoreKey) ?? 'null') as Store | null
    if (Array.isArray(saved?.deliveries)) {
      return withDeliverySamples({ ...saved, products: [], pedidos: Array.isArray(saved.pedidos) ? saved.pedidos : [] })
    }
    const legacy = JSON.parse(localStorage.getItem(legacyKey) ?? 'null') as LegacyStore | null
    if (Array.isArray(legacy?.deliveries)) return withDeliverySamples(migrate(legacy))
  } catch {
    // The demo can run without browser storage.
  }
  return withDeliverySamples({ products: [], deliveries: [], pedidos: [] })
}
