import { createContext } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
export const Banco = createContext<SupabaseClient | null>(null)
