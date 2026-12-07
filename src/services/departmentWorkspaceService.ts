import { supabase } from './supabase'
import type {
  Employee,
  ServiceTicket,
  ServiceTicketComment,
  ServiceTicketEvent,
} from '../types/database'
import { getLocalDateISO } from '../utils/financeCalculations'

export type TicketDepartment = ServiceTicket['department']
export type WorkspaceMetric = { label: string; value: number }

export async function listDepartmentTickets(department: TicketDepartment) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('service_tickets')
    .select('*')
    .eq('department', department)
    .order('updated_at', { ascending: false })
  if (error) throw error
  return data as ServiceTicket[]
}

export async function createDepartmentTicket(input: {
  department: TicketDepartment
  title: string
  description: string
  category: string
  priority: ServiceTicket['priority']
  customer_id?: string | null
}) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!userData.user) throw new Error('Sign in before creating a service request.')

  const { data, error } = await supabase
    .from('service_tickets')
    .insert({
      ...input,
      requested_by: userData.user.id,
      customer_id: input.customer_id || null,
    })
    .select()
    .single()
  if (error) throw error
  dispatchWorkspaceChange()
  return data as ServiceTicket
}

export async function updateDepartmentTicket(
  ticketId: string,
  update: {
    status?: ServiceTicket['status']
    assigned_employee_id?: string | null
    priority?: ServiceTicket['priority']
  },
) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('service_tickets')
    .update(update)
    .eq('id', ticketId)
    .select()
    .single()
  if (error) throw error
  dispatchWorkspaceChange()
  return data as ServiceTicket
}

export async function listServiceTicketComments(ticketId: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('service_ticket_comments')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as ServiceTicketComment[]
}

export async function listServiceTicketEvents(ticketId: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('service_ticket_events')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as ServiceTicketEvent[]
}

export async function addServiceTicketComment(ticketId: string, body: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!userData.user) throw new Error('Sign in before commenting on a service request.')

  const { data, error } = await supabase
    .from('service_ticket_comments')
    .insert({ ticket_id: ticketId, author_id: userData.user.id, body: body.trim() })
    .select()
    .single()
  if (error) throw error
  dispatchWorkspaceChange()
  return data as ServiceTicketComment
}

export async function listTicketCustomers() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('finance_crm_list_service_ticket_customers')
  if (error) throw error
  return data || []
}

export async function listDepartmentAssignees(department: TicketDepartment) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('employees')
    .select('id,full_name,employee_code,department,role,account_status')
    .eq('department', department)
    .eq('account_status', 'Active')
    .order('full_name')
  if (error) throw error
  return data as Employee[]
}

export async function getDepartmentMetrics(department: string): Promise<WorkspaceMetric[]> {
  if (!supabase) throw new Error('Supabase is not configured')
  const count = (table: string, filters: Array<[string, string | boolean]> = []) =>
    countRows(table, filters)

  if (department === 'Management') {
    const [employees, customers, applications, loans] = await Promise.all([
      count('employees'),
      count('customers'),
      count('finance_applications'),
      count('loans'),
    ])
    return [
      { label: 'Employees', value: employees },
      { label: 'Customers', value: customers },
      { label: 'Finance Applications', value: applications },
      { label: 'Loan Accounts', value: loans },
    ]
  }
  if (department === 'Business Development') {
    const [customers, newLeads, contacted, dueFollowups] = await Promise.all([
      count('customers'),
      count('customers', [['customer_status', 'New']]),
      count('customers', [['customer_status', 'Contacted']]),
      countDueFollowups(),
    ])
    return [
      { label: 'Customer Leads', value: customers },
      { label: 'New Leads', value: newLeads },
      { label: 'Contacted', value: contacted },
      { label: 'Due Follow-ups', value: dueFollowups },
    ]
  }
  if (department === 'Sales') {
    const [applications, newApplications, underReview, approved] = await Promise.all([
      count('finance_applications'),
      count('finance_applications', [['application_status', 'New']]),
      count('finance_applications', [['application_status', 'Under Review']]),
      count('finance_applications', [['application_status', 'Approved']]),
    ])
    return [
      { label: 'Applications', value: applications },
      { label: 'New', value: newApplications },
      { label: 'Under Review', value: underReview },
      { label: 'Approved', value: approved },
    ]
  }
  if (department === 'Finance Operations') {
    const [loans, activeLoans, overdueInstallments, repayments] = await Promise.all([
      count('loans'),
      count('loans', [['loan_status', 'Active']]),
      countOverdueInstallments(),
      count('loan_repayments'),
    ])
    return [
      { label: 'Loan Accounts', value: loans },
      { label: 'Active Loans', value: activeLoans },
      { label: 'Overdue Instalments', value: overdueInstallments },
      { label: 'Repayment Receipts', value: repayments },
    ]
  }
  if (department === 'Document Verification') {
    const [documents, pending, reuploadRequired, approved] = await Promise.all([
      countCurrentDocuments(),
      countCurrentDocuments('Pending Verification'),
      countCurrentDocuments('Resubmission Required'),
      countCurrentDocuments('Verified'),
    ])
    return [
      { label: 'Current Documents', value: documents },
      { label: 'Pending Review', value: pending },
      { label: 'Re-upload Required', value: reuploadRequired },
      { label: 'Approved', value: approved },
    ]
  }
  if (department === 'Customer Support' || department === 'IT / Technical') {
    const [newTickets, inProgress, waiting, resolved] = await Promise.all([
      count('service_tickets', [['department', department], ['status', 'New']]),
      count('service_tickets', [['department', department], ['status', 'In Progress']]),
      count('service_tickets', [['department', department], ['status', 'Waiting on Customer']]),
      count('service_tickets', [['department', department], ['status', 'Resolved']]),
    ])
    return [
      { label: 'New Requests', value: newTickets },
      { label: 'In Progress', value: inProgress },
      { label: 'Waiting', value: waiting },
      { label: 'Resolved', value: resolved },
    ]
  }

  const [customers, applications, dueFollowups, documents] = await Promise.all([
    count('customers'),
    count('finance_applications'),
    countDueFollowups(),
    countCurrentDocuments(),
  ])
  return [
    { label: 'Customers', value: customers },
    { label: 'Applications', value: applications },
    { label: 'Due Follow-ups', value: dueFollowups },
    { label: 'Current Documents', value: documents },
  ]
}

async function countRows(table: string, filters: Array<[string, string | boolean]>) {
  if (!supabase) throw new Error('Supabase is not configured')
  let query = supabase.from(table).select('id', { count: 'exact', head: true })
  for (const [column, value] of filters) query = query.eq(column, value)
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

async function countDueFollowups() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { count, error } = await supabase
    .from('follow_ups')
    .select('id', { count: 'exact', head: true })
    .lte('follow_up_date', getLocalDateISO())
    .eq('is_completed', false)
  if (error) throw error
  return count ?? 0
}

async function countOverdueInstallments() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { count, error } = await supabase
    .from('loan_repayment_schedules')
    .select('id', { count: 'exact', head: true })
    .lt('due_date', getLocalDateISO())
    .neq('status', 'Paid')
  if (error) throw error
  return count ?? 0
}

async function countCurrentDocuments(status?: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  let query = supabase
    .from('customer_documents')
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null)
    .eq('is_current', true)
  if (status) query = query.eq('verification_status', status)
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

function dispatchWorkspaceChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed'))
  }
}
