import type { ReactNode } from 'react'
import type { ReadFinanceMonth } from './finance'
import type { Store } from './model'

export type ChangeStore = (update: (current: Store) => Store) => void

export type Role = 'admin' | 'vendedor' | 'consulta' | 'entregas' | 'gerente' | 'estoque' | 'admin_operacional'
export type Permissions = { excluir_entregas?: boolean; ler_financeiro?: boolean; ajustar_minimo?: boolean }

export type WorkspaceProps = {
  role?: Role
  permissions?: Permissions
  changeMinimum?: (id: string, minimum: number) => void
  removeDelivery?: (id: number) => void
  store: Store
  setStore: ChangeStore
  storageNote: string
  connectionActions?: ReactNode
  financeStorageScope?: string
  readFinanceMonth?: ReadFinanceMonth
}
