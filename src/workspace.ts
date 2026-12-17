import type { ReactNode } from 'react'
import type { ReadFinanceMonth } from './finance'
import type { Store } from './model'

export type ChangeStore = (update: (current: Store) => Store) => void

export type Role = 'admin' | 'vendedor' | 'consulta' | 'entregas'

export type WorkspaceProps = {
  role?: Role
  store: Store
  setStore: ChangeStore
  storageNote: string
  connectionActions?: ReactNode
  financeStorageScope?: string
  readFinanceMonth?: ReadFinanceMonth
}
