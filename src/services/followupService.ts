import { supabase } from './supabase'
import type { FollowUp } from '../types/database'

export async function listFollowups() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('follow_ups')
    .select('*, customers(full_name,customer_code)')
    .order('follow_up_date', { ascending: true })
    .order('follow_up_time', { ascending: true })
  if (error) throw error
  return data as FollowUp[]
}

export async function saveFollowup(followup: Partial<FollowUp>) {
  if (!supabase) throw new Error('Supabase is not configured')
  const query = followup.id
    ? supabase.from('follow_ups').update(followup).eq('id', followup.id).select().single()
    : supabase.from('follow_ups').insert(followup).select().single()
  const { data, error } = await query
  if (error) throw error
  return data as FollowUp
}
