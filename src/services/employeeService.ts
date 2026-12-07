import { supabase } from './supabase'
import type { Employee } from '../types/database'

export async function listEmployees() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.from('employees').select('*').order('full_name')
  if (error) throw error
  return data as Employee[]
}

export async function deleteEmployee(employeeId: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { error } = await supabase.rpc('finance_crm_delete_employee', {
    p_employee_id: employeeId,
  })
  if (error) throw error

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed', { detail: { id: employeeId } }))
  }
}

export async function reserveEmployeeId(department: string, role: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('finance_crm_reserve_employee_id', {
    p_department: department,
    p_role: role,
  })
  if (error) throw error

  const reservation = Array.isArray(data) ? data[0] : null
  if (!reservation?.reservation_id || !reservation.generated_id) {
    throw new Error('Supabase did not return an employee ID reservation.')
  }
  return {
    reservationId: reservation.reservation_id as string,
    generatedId: reservation.generated_id as string,
  }
}

export async function saveEmployee(employee: Partial<Employee>, reservationId?: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw new Error(userError.message)
  if (!userData.user) throw new Error('Sign in before saving employee records.')

  let data: Employee

  if (employee.id) {
    const updates = { ...employee }
    delete updates.id
    delete updates.employee_code
    delete updates.admin_code
    const { data: updatedEmployee, error } = await supabase
      .from('employees')
      .update(updates)
      .eq('id', employee.id)
      .select()
      .single()
    if (error) throw error
    data = updatedEmployee as Employee
  } else {
    let activeReservationId = reservationId
    if (!activeReservationId) {
      if (!employee.department || !employee.role) {
        throw new Error('Department and role are required to generate an employee ID.')
      }
      const reservation = await reserveEmployeeId(employee.department, employee.role)
      activeReservationId = reservation.reservationId
    }

    const { data: createdEmployee, error } = await supabase.rpc('finance_crm_create_employee', {
      p_employee: {
        auth_user_id: employee.auth_user_id ?? null,
        full_name: employee.full_name,
        email: employee.email,
        mobile_number: employee.mobile_number ?? null,
        department: employee.department,
        designation: employee.designation,
        role: employee.role,
        account_status: employee.account_status,
        joining_date: employee.joining_date ?? null,
      },
      p_reservation_id: activeReservationId,
    })
    if (error) throw error
    if (!createdEmployee || typeof createdEmployee !== 'object') {
      throw new Error('Supabase did not return the created employee record.')
    }
    data = createdEmployee as Employee
  }

  if (!data.auth_user_id) {
    const { data: matchingProfile, error: profileLookupError } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', data.email)
      .maybeSingle()
    if (profileLookupError) {
      throw new Error(`Employee record saved, but its authentication account could not be looked up: ${profileLookupError.message}`)
    }

    if (matchingProfile) {
      const { data: linkedEmployee, error: linkError } = await supabase
        .from('employees')
        .update({ auth_user_id: matchingProfile.id })
        .eq('id', data.id)
        .select()
        .single()
      if (linkError) {
        throw new Error(`Employee record saved, but its authentication account could not be linked: ${linkError.message}`)
      }
      data = linkedEmployee as Employee
    }
  }

  if (data.auth_user_id && data.auth_user_id !== userData.user.id) {
    const profileUpdates: Record<string, unknown> = {}
    if (employee.full_name) profileUpdates.full_name = employee.full_name
    if (employee.role) profileUpdates.role = employee.role
    if (employee.account_status) profileUpdates.account_status = employee.account_status

    if (Object.keys(profileUpdates).length > 0) {
      const { error: profileSyncError } = await supabase
        .from('profiles')
        .update(profileUpdates)
        .eq('id', data.auth_user_id)
      if (profileSyncError) {
        throw new Error(`Employee record saved, but its authentication profile could not be synchronized: ${profileSyncError.message}`)
      }
    }
  }

  // Notify any active components to immediately refresh identity & role
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed', { detail: data }))
  }

  return data as Employee
}
