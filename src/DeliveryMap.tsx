import { EntregaDados } from './EntregaDados'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { KeyRound, MapPin, Route, Store, Truck } from 'lucide-react'
import mapboxgl from 'mapbox-gl'
import type { GeoJSONSource } from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { deliveryBase, deliveryVehicles } from './model'
import type { Coordinates, Delivery, DeliveryVehicle } from './model'
import type { UpdateDelivery } from './Deliveries'
import { fetchDeliveryRoute, fetchTravelEstimates } from './mapboxRouting'
import type { DeliveryRoute, RouteFeatures, TravelEstimate } from './mapboxRouting'
import { SelectField } from './ui'

const tokenStorage = 'estoquecontrol.mapbox.public-token'
const publicToken = /^pk\.[\w.-]+$/
const blankRoutes: RouteFeatures = { type: 'FeatureCollection', features: [] }
const routeColors = { Strada: '#4338ca', Moto: '#047867' } satisfies Record<DeliveryVehicle, string>
const km = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

function readToken() {
  try {
    const saved = localStorage.getItem(tokenStorage) ?? ''
    return publicToken.test(saved) ? saved : ''
  } catch {
    return ''
  }
}

type Analysis = {
  key: string
  results: { vehicle: DeliveryVehicle; route?: DeliveryRoute; direct?: TravelEstimate[]; error?: string }[]
}

function arrivalLabel(departure: string, seconds: number) {
  const duration = Math.ceil(seconds / 60)
  if (!departure) return `${duration} min após a saída`
  const [hours, minutes] = departure.split(':').map(Number)
  const total = hours * 60 + minutes + duration
  const time = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  const days = Math.floor(total / 1440)
  return days ? `Chegada ${time} (+${days} d)` : `Chegada ${time}`
}

export default function DeliveryMap({ deliveries, update }: { deliveries: Delivery[]; update: UpdateDelivery }) {
  const [token, setToken] = useState(readToken)
  const [configuring, setConfiguring] = useState(!token)
  const [tokenError, setTokenError] = useState('')
  const [vehicle, setVehicle] = useState('all')
  const [departure, setDeparture] = useState('')
  const [pinId, setPinId] = useState<number>()
  const [notice, setNotice] = useState('')
  const [analysis, setAnalysis] = useState<Analysis>()
  const [pending, setPending] = useState('')
  const controller = useRef<AbortController | null>(null)
  const visible = useMemo(() => deliveries.filter((item) => vehicle === 'all' || item.vehicle === vehicle), [deliveries, vehicle])
  const activeStops = visible.filter((item) => item.status === 'Separado' || item.status === 'Em Rota')
  const plans = deliveryVehicles
    .filter((name) => vehicle === 'all' || vehicle === name)
    .map((name) => {
      const stops = activeStops.filter((item) => item.vehicle === name)
      return { vehicle: name, stops, pinned: stops.flatMap(({ id, coordinates }) => coordinates ? [{ id, coordinates }] : []) }
    })
  const hasRouteStops = plans.some(({ pinned }) => pinned.length > 0)
  const key = JSON.stringify(plans.map(({ vehicle: name, pinned }) => [name, pinned]))
  const result = analysis?.key === key ? analysis : undefined
  const routes = useMemo<RouteFeatures>(() => result ? {
    type: 'FeatureCollection',
    features: result.results.flatMap(({ vehicle: name, route }) => (route?.lines ?? []).map((coordinates) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates },
      properties: { color: routeColors[name] },
    }))),
  } : blankRoutes, [result])
  const assigning = visible.find(({ id }) => id === pinId)

  useEffect(() => () => { controller.current?.abort() }, [])

  function cancelAnalysis() {
    controller.current?.abort()
    setPending('')
    setAnalysis(undefined)
  }

  function configureToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('token') ?? '').trim()
    if (!publicToken.test(value)) {
      setTokenError('Informe um token público do Mapbox que comece com pk.')
      return
    }
    cancelAnalysis()
    setToken(value)
    setTokenError('')
    setConfiguring(false)
    try {
      localStorage.setItem(tokenStorage, value)
      setNotice('')
    } catch {
      setNotice('O token estará disponível durante esta sessão.')
    }
  }

  async function calculate() {
    if (!token || !hasRouteStops) return
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setPending(key)
    setAnalysis(undefined)
    const results = await Promise.all(plans.map(async ({ vehicle: name, pinned }) => {
      if (!pinned.length) return { vehicle: name }
      try {
        const route = await fetchDeliveryRoute(deliveryBase.coordinates, pinned, token, request.signal)
        return { vehicle: name, route }
      } catch (reason) {
        const error = reason instanceof Error ? reason.message : 'Não foi possível calcular a rota.'
        if (request.signal.aborted) return { vehicle: name }
        try {
          const direct = await fetchTravelEstimates(deliveryBase.coordinates, pinned, token, request.signal)
          return { vehicle: name, direct, error }
        } catch {
          return { vehicle: name, error }
        }
      }
    }))
    if (request.signal.aborted) return
    setAnalysis({ key, results })
    setPending('')
  }

  useEffect(()=>{
    if(analysis && analysis.key!==key && hasRouteStops) void calculate()
  },[key,analysis])

  function placePin(coordinates: Coordinates) {
    if (!assigning) return
    cancelAnalysis()
    update(assigning.id, { coordinates })
    setPinId(undefined)
    setNotice(`Ponto do DAV ${assigning.dav} salvo.`)
  }

  return (
    <div className="grid gap-4">
      <section className="panel p-4 sm:p-5" aria-label="Configuração do mapa e da análise">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Cascavel, Pindoretama e Beberibe</h2>
            <p className="mt-1 flex items-center gap-2 text-sm font-semibold"><Store size={16} aria-hidden="true" /> Saída · {deliveryBase.name}</p>
            <p className="mt-1 text-sm text-slate-600">{deliveryBase.address}</p>
          </div>
          {!configuring && <button className="button button-secondary" type="button" onClick={() => setConfiguring(true)}><KeyRound size={16} aria-hidden="true" /> Trocar token</button>}
        </div>
        {configuring && (
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={configureToken}>
            <label className="form-label w-full sm:max-w-100">Token público do Mapbox
              <input className="field" type="password" name="token" autoComplete="off" placeholder="pk.…" required />
            </label>
            <button className="button button-primary" type="submit">{token ? 'Atualizar token' : 'Ativar mapa'}</button>
            {token && <button className="button button-secondary" type="button" onClick={() => { setConfiguring(false); setTokenError('') }}>Cancelar</button>}
            {tokenError && <p className="form-error w-full" role="alert">{tokenError}</p>}
            <p className="w-full text-sm text-slate-600">Use o token público da sua <a className="font-semibold text-brand-800 underline" target="_blank" rel="noreferrer" href="https://account.mapbox.com/access-tokens/">conta Mapbox</a>. Ele fica salvo neste navegador.</p>
          </form>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <label className="form-label min-w-36 flex-1 sm:flex-none">Veículo
              <SelectField icon={Truck} value={vehicle} onChange={(event) => { cancelAnalysis(); setVehicle(event.target.value); setPinId(undefined) }}>
                <option value="all">Todos</option>
                {deliveryVehicles.map((item) => <option key={item}>{item}</option>)}
              </SelectField>
            </label>
            <label className="form-label min-w-36 flex-1 sm:flex-none">Horário de saída (opcional)
              <input className="field min-h-[46px]" type="time" value={departure} onChange={(event) => setDeparture(event.target.value)} />
            </label>
            <button type="button" className="button button-primary disabled:opacity-50" disabled={!token || !hasRouteStops || pending === key} onClick={calculate}>
              <Route size={16} aria-hidden="true" /> {pending === key ? 'Calculando…' : 'Gerar rotas'}
            </button>
        </div>
      </section>

      <div className={token ? 'grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]' : 'grid gap-4'}>
        {token && <section className="panel min-w-0 overflow-hidden" aria-label="Mapa das três cidades">
            <MapCanvas key={token} token={token} deliveries={visible} routes={routes} onPick={assigning ? placePin : undefined} />
            <div className="grid gap-3 border-t border-line p-4">
              <label className="form-label">
                Definir ponto de uma entrega
                <SelectField icon={MapPin} value={pinId ?? ''} onChange={(event) => {
                  setNotice('')
                  setPinId(event.target.value ? Number(event.target.value) : undefined)
                }}>
                  <option value="">Selecione uma entrega</option>
                  {visible.map((item) => <option value={item.id} key={item.id}>DAV {item.dav} · {item.customer} · {item.region}{item.coordinates ? ' · Com ponto' : ''}</option>)}
                </SelectField>
              </label>
              {assigning && <p className="text-sm font-semibold text-brand-800">Clique no mapa para salvar o ponto do DAV {assigning.dav}.</p>}
              {notice && <p className="text-sm font-semibold text-brand-800" role="status">{notice}</p>}
            </div>
        </section>}
        <section className="panel min-w-0 overflow-hidden" aria-labelledby="map-travel-title">
            <header className="group-header bg-brand-50 text-brand-800">
              <h2 id="map-travel-title"><Route size={17} aria-hidden="true" /> Rotas por veículo</h2>
            </header>
            <div className="grid gap-2 p-4 text-sm">
              <p className="text-slate-600">Paradas na ordem da agenda. Os tempos estimam o deslocamento, sem incluir espera ou descarga. Strada e Moto usam o perfil viário do Mapbox.</p>
              {!token && <p>Ative o mapa para calcular o trajeto e os tempos.</p>}
              {activeStops.some((item) => !item.vehicle) && <p>Defina na agenda o veículo das entregas ainda sem atribuição.</p>}
              {pending === key && <p role="status">Consultando o Mapbox…</p>}
            </div>
            {plans.map(({ vehicle: name, stops }) => {
              const calculated = result?.results.find((item) => item.vehicle === name)
              const route = calculated?.route
              const arrivalTimes = new Map<number, number>()
              let stopNumber = 0
              let elapsed = 0
              for (const leg of route?.legs ?? []) {
                elapsed += leg.seconds
                arrivalTimes.set(leg.id, elapsed)
              }
              return <div className="border-t border-line px-4 py-3 text-sm" key={name}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-bold"><span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: routeColors[name] }} />{name}</h3>
                  {route && <strong className="tabular-nums">{Math.ceil(route.seconds / 60)} min · {km.format(route.meters / 1000)} km</strong>}
                </div>
                {calculated?.error && <p className="form-error mt-2" role="alert">{calculated.error}{calculated.direct && ' Os tempos disponíveis abaixo são diretos da sede.'}</p>}
                {!stops.length ? <p className="mt-2 text-slate-600">Nenhuma entrega em aberto.</p> : (
                  <ol className="mt-2 divide-y divide-line">
                    {stops.map((item) => {
                      const arrival = arrivalTimes.get(item.id)
                      const direct = calculated?.direct?.find((estimate) => estimate.id === item.id)
                      const position = item.coordinates ? `${++stopNumber}. ` : ''
                      return <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                        <div className="min-w-0 wrap-anywhere"><strong>{position}{item.customer} · DAV {item.dav}</strong>
                          <p className="text-slate-600">{item.region}{item.time && ` · Combinado às ${item.time}`}</p>
                          <EntregaDados item={item}/>
                        </div>
                        {!item.coordinates ? <span className="text-slate-600">Sem ponto no mapa</span>
                          : arrival !== undefined ? <strong className="tabular-nums">{arrivalLabel(departure, arrival)}</strong>
                          : direct && <span className="tabular-nums">{direct.seconds === null ? 'Sem trajeto viário' : `${Math.ceil(direct.seconds / 60)} min direto da sede`}</span>}
                      </li>
                    })}
                  </ol>
                )}
              </div>
            })}
        </section>
      </div>
    </div>
  )
}

function MapCanvas({ token, deliveries, routes, onPick }: {
  token: string; deliveries: Delivery[]; routes: RouteFeatures; onPick?: (point: Coordinates) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const pick = useRef(onPick)
  const [map, setMap] = useState<mapboxgl.Map>()
  const [error, setError] = useState('')

  useEffect(() => { pick.current = onPick }, [onPick])

  useEffect(() => {
    const target = container.current
    if (!target) return
    if (!mapboxgl.supported()) {
      setError('Este navegador precisa de WebGL 2 para abrir o mapa.')
      return
    }
    const bounds = new mapboxgl.LngLatBounds().extend(deliveryBase.coordinates)
    for(const item of deliveries) if(item.coordinates)bounds.extend(item.coordinates)
    let instance: mapboxgl.Map
    try {
      instance = new mapboxgl.Map({
        container: target, accessToken: token, style: 'mapbox://styles/mapbox/streets-v12',
        bounds, fitBoundsOptions: { padding: 52, maxZoom: 14 }, maxZoom: 19,
      })
    } catch {
      setError('O navegador não conseguiu iniciar o mapa.')
      return
    }
    instance.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    instance.on('error', (event) => {
      const status = (event.error as Error & { status?: number }).status
      if (status === 401 || status === 403) {
        setError('O Mapbox recusou o acesso ao mapa. Confira o token e a permissão para este endereço.')
      } else if (!instance.isStyleLoaded()) {
        setError('O mapa não pôde carregar. Confira a conexão e tente atualizar a página.')
      }
    })
    instance.once('load', () => {
      setError('')
      instance.addSource('delivery-routes', { type: 'geojson', data: blankRoutes })
      instance.addLayer({ id: 'delivery-route-outline', type: 'line', source: 'delivery-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff', 'line-width': 8 },
      })
      instance.addLayer({ id: 'delivery-route-line', type: 'line', source: 'delivery-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 5 },
      })
      setMap(instance)
    })
    instance.on('click', ({ lngLat }) => pick.current?.([Number(lngLat.lng.toFixed(6)), Number(lngLat.lat.toFixed(6))]))
    return () => { instance.remove() }
  }, [token])

  useEffect(() => {
    if (!map) return
    (map.getSource('delivery-routes') as GeoJSONSource).setData(routes)
    if (routes.features.length) {
      const bounds = new mapboxgl.LngLatBounds().extend(deliveryBase.coordinates)
      for (const { geometry } of routes.features) {
        if (geometry.type !== 'LineString') continue
        for (const [longitude, latitude] of geometry.coordinates) bounds.extend([longitude, latitude])
      }
      map.fitBounds(bounds, { padding: 52, maxZoom: 16 })
    }
  }, [map, routes])

  useEffect(() => {
    if (!map) return
    const markers:mapboxgl.Marker[]=[]
    const baseMarker = document.createElement('span')
    baseMarker.className = 'delivery-map-city'
    baseMarker.dataset.origin = 'true'
    baseMarker.textContent = 'Sede · São Paulo Tintas'
    baseMarker.setAttribute('aria-label', `${deliveryBase.name} · ${deliveryBase.address}`)
    markers.push(new mapboxgl.Marker({ element: baseMarker, anchor: 'bottom' }).setLngLat(deliveryBase.coordinates).addTo(map))
    for (const delivery of deliveries) {
      if (!delivery.coordinates) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'delivery-map-pin'
      button.dataset.vehicle = delivery.vehicle ?? ''
      button.textContent = delivery.vehicle === 'Strada' ? 'S' : delivery.vehicle === 'Moto' ? 'M' : '•'
      button.setAttribute('aria-label', `DAV ${delivery.dav} · ${delivery.vehicle ?? 'Veículo a definir'}`)
      const detail = document.createElement('div')
      detail.className = 'delivery-map-popup'
      const title = document.createElement('strong')
      title.textContent = `DAV ${delivery.dav} · ${delivery.customer}`
      const address = document.createElement('p')
      address.textContent = delivery.address
      const status = document.createElement('p')
      status.textContent = `${delivery.status} · ${delivery.vehicle ?? 'Veículo a definir'}`
      detail.append(title, address, status)
      const popup = new mapboxgl.Popup({ offset: 18 }).setDOMContent(detail)
      markers.push(new mapboxgl.Marker({ element: button }).setLngLat(delivery.coordinates).setPopup(popup).addTo(map))
    }
    return () => { markers.forEach((marker) => marker.remove()) }
  }, [map, deliveries])

  return (
    <div className="relative">
      <div ref={container} className={`delivery-map-canvas ${onPick ? 'delivery-map-picking' : ''}`} aria-label="Mapa Mapbox de Cascavel, Pindoretama e Beberibe" />
      {error && <p className="form-error absolute top-3 right-13 left-3 z-1" role="alert">{error}</p>}
      {!map && !error && <p className="absolute top-3 left-3 text-sm text-slate-600" role="status">Carregando o mapa…</p>}
      {map && <span className="delivery-map-legend"><Store size={14} aria-hidden="true" /> Sede · S Strada · M Moto</span>}
    </div>
  )
}
