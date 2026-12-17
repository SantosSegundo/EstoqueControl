import { useState } from 'react'
import type { Delivery } from './model'
export function EntregaDados({ item }: { item: Delivery }) {
  const [msg, set] = useState('')
  async function copiar() {
    try {
      await navigator.clipboard.writeText(item.address)
      set('Copiado')
    } catch {
      set('Selecione o endereço e copie manualmente.')
    }
  }
  return (
    <div className="text-sm">
      <span className="select-text">{item.address}</span>{' '}
      <button className="font-semibold text-brand-800" type="button" onClick={copiar}>
        Copiar endereço
      </button>
      <span role="status"> {msg}</span>
      <details className="my-2">
        <summary className="cursor-pointer font-semibold">
          {item.status === 'Entregue' ? 'Detalhes' : 'Dados da entrega'}
        </summary>
        <p>
          {item.customer} · {item.cliente} · DAV {item.dav}
        </p>
        <p>
          {item.region} · {item.time} · {item.vehicle || 'A definir'} · {item.status}
        </p>
        {item.originalAddress && item.originalAddress !== item.address && <p>Cadastro · {item.originalAddress}</p>}
        <p>{item.notes}</p>
        {item.status === 'Entregue' && (
          <p>
            {item.concluida
              ? new Date(item.concluida).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })
              : 'Data de conclusão indisponível'}{' '}
            {item.responsavel}
          </p>
        )}
        {item.items?.length
          ? item.items.map((i, n) => (
              <p key={n}>
                {i.quantity} × {i.name} · {i.code}
              </p>
            ))
          : 'Itens indisponíveis'}
      </details>
    </div>
  )
}
