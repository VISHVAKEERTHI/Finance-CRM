import { supabase } from './supabase'
import type { FinanceApplication } from '../types/database'

export async function listApplications() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('finance_applications')
    .select('*, customers(full_name,customer_code)')
    .order('application_date', { ascending: false })
  if (error) throw error
  return data as FinanceApplication[]
}

export async function saveApplication(application: Partial<FinanceApplication>) {
  if (!supabase) throw new Error('Supabase is not configured')
  const query = application.id
    ? supabase.from('finance_applications').update(application).eq('id', application.id).select().single()
    : supabase.from('finance_applications').insert(application).select().single()
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as FinanceApplication
}
