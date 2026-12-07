import { supabase } from './supabase'
import type { Customer } from '../types/database'

export async function listCustomers(search = '', status = '') {
  if (!supabase) throw new Error('Supabase is not configured')
  let query = supabase.from('customers').select('*').order('created_at', { ascending: false })
  if (search) query = query.or(`full_name.ilike.%${search}%,mobile_number.ilike.%${search}%,customer_code.ilike.%${search}%`)
  if (status) query = query.eq('customer_status', status)
  const { data, error } = await query
  if (error) throw error
  return data as Customer[]
}

export async function saveCustomer(customer: Partial<Customer>) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data: duplicate, error: duplicateError } = await supabase
    .from('customers')
    .select('id')
    .eq('mobile_number', customer.mobile_number ?? '')
    .maybeSingle()
  if (duplicateError) throw duplicateError
  if (duplicate && duplicate.id !== customer.id) {
    throw new Error('A customer with this mobile number already exists.')
  }

  const query = customer.id
    ? supabase.from('customers').update(customer).eq('id', customer.id).select().single()
    : supabase.from('customers').insert(customer).select().single()
  const { data, error } = await query
  if (error?.code === '23505') throw new Error('A customer with this mobile number already exists.')
  if (error) throw error
  return data as Customer
}

export async function deleteCustomer(id: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { error } = await supabase.from('customers').delete().eq('id', id)
  if (error) throw error
}
