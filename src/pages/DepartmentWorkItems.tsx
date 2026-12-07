import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { MessageSquare, Plus, RefreshCw, TicketCheck } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { useAuth } from '../contexts/useAuth'
import {
  addServiceTicketComment,
  createDepartmentTicket,
  listDepartmentAssignees,
  listDepartmentTickets,
  listServiceTicketComments,
  listServiceTicketEvents,
  listTicketCustomers,
  updateDepartmentTicket,
  type TicketDepartment,
} from '../services/departmentWorkspaceService'
import { isSupabaseConfigured } from '../services/supabase'
import type { Employee, ServiceTicket, ServiceTicketComment, ServiceTicketEvent } from '../types/database'
import { normalizeDepartmentName } from '../utils/departments'

const ticketStatuses: ServiceTicket['status'][] = [
  'New',
  'In Progress',
  'Waiting on Customer',
  'Resolved',
  'Closed',
]
const priorities: ServiceTicket['priority'][] = ['Low', 'Normal', 'High', 'Urgent']
const categories: Record<TicketDepartment, string[]> = {
  'Customer Support': [
    'Customer Complaint',
    'Account Details',
    'Application Status',
    'Document Assistance',
    'Repayment Question',
    'Other',
  ],
  'IT / Technical': ['Access / Login', 'Hardware', 'Software', 'Network', 'CRM Issue', 'Other'],
}

function ticketCode(number: number) {
  return `REQ-${String(number).padStart(6, '0')}`
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function statusStyle(status: ServiceTicket['status']) {
  if (status === 'Resolved' || status === 'Closed') return 'bg-emerald-50 text-emerald-800'
  if (status === 'In Progress') return 'bg-blue-50 text-blue-800'
  if (status === 'Waiting on Customer') return 'bg-amber-50 text-amber-800'
  return 'bg-slate-100 text-slate-700'
}

export default function DepartmentWorkItems({ department }: { department: TicketDepartment }) {
  const { profile } = useAuth()
  const [tickets, setTickets] = useState<ServiceTicket[]>([])
  const [customers, setCustomers] = useState<Array<{ id: string; customer_code: string; full_name: string; mobile_number: string }>>([])
  const [assignees, setAssignees] = useState<Employee[]>([])
  const [comments, setComments] = useState<ServiceTicketComment[]>([])
  const [events, setEvents] = useState<ServiceTicketEvent[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [commentText, setCommentText] = useState('')
  const [filter, setFilter] = useState<'All' | ServiceTicket['status']>('All')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: categories[department][0],
    priority: 'Normal' as ServiceTicket['priority'],
    customer_id: '',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [detailsError, setDetailsError] = useState('')
  const detailsRequest = useRef(0)

  const canManageQueue = profile?.role === 'Admin'
    || (profile?.role === 'Manager' && normalizeDepartmentName(profile.department) === department)
  const canUpdateAssigned = profile?.role === 'Employee'
  const isDepartmentMember = normalizeDepartmentName(profile?.department) === department
  const pageTitle = department === 'Customer Support' ? 'Customer Support Desk' : 'IT Service Desk'
  const visibleTickets = useMemo(
    () => filter === 'All' ? tickets : tickets.filter((ticket) => ticket.status === filter),
    [filter, tickets],
  )

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const [ticketRows, customerRows, assigneeRows] = await Promise.all([
        listDepartmentTickets(department),
        department === 'Customer Support' ? listTicketCustomers() : Promise.resolve([]),
        canManageQueue ? listDepartmentAssignees(department) : Promise.resolve([] as Employee[]),
      ])
      setTickets(ticketRows)
      setCustomers(customerRows)
      setAssignees(assigneeRows)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load service requests')
    } finally {
      setLoading(false)
    }
  }, [canManageQueue, department])

  useEffect(() => {
    void load()
    const refresh = () => { void load() }
    window.addEventListener('finance_crm_data_changed', refresh)
    return () => window.removeEventListener('finance_crm_data_changed', refresh)
  }, [load])

  const showDetails = async (ticket: ServiceTicket) => {
    const requestId = ++detailsRequest.current
    if (selectedId === ticket.id) {
      setSelectedId(null)
      return
    }
    setSelectedId(ticket.id)
    setComments([])
    setEvents([])
    setDetailsError('')
    try {
      const [commentRows, eventRows] = await Promise.all([
        listServiceTicketComments(ticket.id),
        listServiceTicketEvents(ticket.id),
      ])
      if (requestId === detailsRequest.current) {
        setComments(commentRows)
        setEvents(eventRows)
      }
    } catch (detailsLoadError) {
      if (requestId === detailsRequest.current) {
        setDetailsError(detailsLoadError instanceof Error ? detailsLoadError.message : 'Unable to load ticket history')
      }
    }
  }

  const createTicket = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      await createDepartmentTicket({
        department,
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        priority: form.priority,
        customer_id: department === 'Customer Support' ? form.customer_id || null : null,
      })
      setForm({
        title: '',
        description: '',
        category: categories[department][0],
        priority: 'Normal',
        customer_id: '',
      })
      setFormOpen(false)
      await load()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to create the service request')
    } finally {
      setSaving(false)
    }
  }

  const changeTicket = async (
    ticket: ServiceTicket,
    update: {
      status?: ServiceTicket['status']
      priority?: ServiceTicket['priority']
      assigned_employee_id?: string | null
    },
  ) => {
    const requestId = detailsRequest.current
    setError('')
    try {
      await updateDepartmentTicket(ticket.id, update)
      await load()
      if (selectedId === ticket.id && requestId === detailsRequest.current) {
        const [commentRows, eventRows] = await Promise.all([
          listServiceTicketComments(ticket.id),
          listServiceTicketEvents(ticket.id),
        ])
        if (requestId === detailsRequest.current) {
          setComments(commentRows)
          setEvents(eventRows)
        }
      }
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update the service request')
    }
  }

  const addComment = async (ticketId: string, event: FormEvent) => {
    event.preventDefault()
    if (!commentText.trim()) return
    setSaving(true)
    setDetailsError('')
    try {
      const comment = await addServiceTicketComment(ticketId, commentText)
      if (selectedId === ticketId) setComments((current) => [...current, comment])
      setCommentText('')
    } catch (commentError) {
      setDetailsError(commentError instanceof Error ? commentError.message : 'Unable to add an internal note')
    } finally {
      setSaving(false)
    }
  }

  if (!isSupabaseConfigured) return <SetupNotice />

  return (
    <>
      <PageHeader
        title={pageTitle}
        description={department === 'Customer Support'
          ? 'Track customer complaints and service requests through resolution.'
          : 'Submit and manage technical issues, access requests, and CRM support.'}
      />
      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {isDepartmentMember || profile?.role === 'Admin'
            ? 'Department queue and requests visible to your account.'
            : 'You can submit requests and view requests created or assigned to you.'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Plus size={16} /> New request
          </button>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <TicketCheck size={18} className="text-teal-700" />
            <h2 className="font-semibold text-slate-800">Requests ({visibleTickets.length})</h2>
          </div>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as typeof filter)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            aria-label="Filter requests by status"
          >
            <option value="All">All statuses</option>
            {ticketStatuses.map((status) => <option key={status}>{status}</option>)}
          </select>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading service requests...</div>
        ) : visibleTickets.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600">No requests match this view.</p>
            <button type="button" onClick={() => setFormOpen(true)} className="mt-3 text-sm font-semibold text-teal-700 hover:text-teal-900">
              Create the first request
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleTickets.map((ticket) => {
              const isSelected = selectedId === ticket.id
              const mayUpdate = canManageQueue
                || (canUpdateAssigned && ticket.assigned_employee_id === profile?.employee_record_id)
              const customer = customers.find((item) => item.id === ticket.customer_id)
              const assigned = assignees.find((employee) => employee.id === ticket.assigned_employee_id)
              return (
                <article key={ticket.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <button type="button" onClick={() => void showDetails(ticket)} className="min-w-0 flex-1 text-left">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-500">{ticketCode(ticket.ticket_number)}</span>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle(ticket.status)}`}>{ticket.status}</span>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${ticket.priority === 'Urgent' || ticket.priority === 'High' ? 'bg-rose-50 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>
                          {ticket.priority}
                        </span>
                      </div>
                      <h3 className="mt-2 truncate font-semibold text-slate-900">{ticket.title}</h3>
                      <p className="mt-1 line-clamp-2 text-sm text-slate-600">{ticket.description}</p>
                      <p className="mt-2 text-xs text-slate-500">
                        {ticket.category}
                        {customer ? ` · ${customer.full_name} (${customer.customer_code})` : ''}
                        {ticket.assigned_employee_id ? ` · Assigned to ${assigned?.full_name || (ticket.assigned_employee_id === profile?.employee_record_id ? profile.full_name : 'team member')}` : ' · Unassigned'}
                        {' · '}{formatDate(ticket.created_at)}
                      </p>
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                      {canManageQueue && (
                        <>
                          <select
                            aria-label={`Assign ${ticketCode(ticket.ticket_number)}`}
                            value={ticket.assigned_employee_id || ''}
                            onChange={(event) => void changeTicket(ticket, { assigned_employee_id: event.target.value || null })}
                            className="max-w-48 rounded-lg border border-slate-300 px-2 py-2 text-xs"
                          >
                            <option value="">Unassigned</option>
                            {assignees.map((employee) => (
                              <option key={employee.id} value={employee.id}>{employee.full_name} · {employee.employee_code || 'No ID'}</option>
                            ))}
                          </select>
                          <select
                            aria-label={`Set priority for ${ticketCode(ticket.ticket_number)}`}
                            value={ticket.priority}
                            onChange={(event) => void changeTicket(ticket, { priority: event.target.value as ServiceTicket['priority'] })}
                            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                          >
                            {priorities.map((priority) => <option key={priority}>{priority}</option>)}
                          </select>
                        </>
                      )}
                      {mayUpdate && (
                        <select
                          aria-label={`Update status for ${ticketCode(ticket.ticket_number)}`}
                          value={ticket.status}
                          onChange={(event) => void changeTicket(ticket, { status: event.target.value as ServiceTicket['status'] })}
                          className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                        >
                          {ticketStatuses.map((status) => <option key={status}>{status}</option>)}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => void showDetails(ticket)}
                        aria-expanded={isSelected}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <MessageSquare size={14} /> {isSelected ? 'Hide details' : 'Details'}
                      </button>
                    </div>
                  </div>

                  {isSelected && (
                    <div className="mt-4 grid gap-5 border-t border-slate-100 pt-4 lg:grid-cols-2">
                      <section>
                        <h4 className="mb-3 text-sm font-semibold text-slate-800">Internal notes</h4>
                        {detailsError && <p role="alert" className="mb-3 text-sm text-red-700">{detailsError}</p>}
                        {comments.length === 0 ? (
                          <p className="mb-3 text-sm text-slate-500">No notes yet.</p>
                        ) : (
                          <ul className="mb-3 space-y-2">
                            {comments.map((comment) => (
                              <li key={comment.id} className="rounded-lg bg-slate-50 p-3">
                                <p className="whitespace-pre-wrap text-sm text-slate-700">{comment.body}</p>
                                <p className="mt-1 text-xs text-slate-500">{formatDate(comment.created_at)}</p>
                              </li>
                            ))}
                          </ul>
                        )}
                        <form onSubmit={(event) => void addComment(ticket.id, event)} className="flex gap-2">
                          <input
                            value={commentText}
                            onChange={(event) => setCommentText(event.target.value)}
                            maxLength={3000}
                            required
                            aria-label="Add internal note"
                            placeholder="Add an internal note"
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                          <button disabled={saving} className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Add</button>
                        </form>
                      </section>
                      <section>
                        <h4 className="mb-3 text-sm font-semibold text-slate-800">Activity history</h4>
                        {events.length === 0 ? (
                          <p className="text-sm text-slate-500">History will appear after the first update.</p>
                        ) : (
                          <ul className="space-y-2">
                            {events.map((item) => (
                              <li key={item.id} className="border-l-2 border-teal-200 pl-3">
                                <p className="text-sm font-medium text-slate-700">{item.action}</p>
                                <p className="text-xs text-slate-500">
                                  {item.old_status && item.new_status && item.old_status !== item.new_status
                                    ? `${item.old_status} → ${item.new_status} · `
                                    : ''}
                                  {formatDate(item.created_at)}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      {formOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
          <form onSubmit={(event) => void createTicket(event)} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">New {department === 'Customer Support' ? 'customer support ticket' : 'IT request'}</h2>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">Close</button>
            </div>
            <label className="block text-sm font-medium text-slate-700">
              Subject <span className="text-red-600">*</span>
              <input
                required
                minLength={3}
                maxLength={160}
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Details <span className="text-red-600">*</span>
              <textarea
                required
                minLength={3}
                maxLength={5000}
                rows={4}
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">
                Category
                <select
                  value={form.category}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                >
                  {categories[department].map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Priority
                <select
                  value={form.priority}
                  onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value as ServiceTicket['priority'] }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                >
                  {priorities.map((priority) => <option key={priority}>{priority}</option>)}
                </select>
              </label>
            </div>
            {department === 'Customer Support' && (
              <label className="block text-sm font-medium text-slate-700">
                Customer (optional)
                <select
                  value={form.customer_id}
                  onChange={(event) => setForm((current) => ({ ...current, customer_id: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                >
                  <option value="">Not linked to a customer</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.full_name} · {customer.customer_code} · {customer.mobile_number}</option>
                  ))}
                </select>
              </label>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50">Cancel</button>
              <button disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
                {saving ? 'Submitting...' : 'Submit request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
