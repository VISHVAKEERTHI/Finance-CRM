import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Search, Building2 } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import { listApplications, saveApplication } from '../services/applicationService'
import { listCustomers } from '../services/customerService'
import { useToast } from '../components/common/useToast'
import { useAuth } from '../contexts/useAuth'
import type { FinanceApplication, Customer } from '../types/database'

const statuses = [
  'New',
  'Contacted',
  'Documents Pending',
  'Under Review',
  'Submitted',
  'Approved',
  'Rejected',
  'On Hold',
  'Closed',
]

export default function Applications() {
  const { addToast } = useToast()
  const { profile } = useAuth()
  const isDocumentReviewer = profile?.role === 'Document Reviewer'
  const [rows, setRows] = useState<FinanceApplication[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    customer_id: '',
    finance_type: '',
    requested_amount: '',
    application_status: 'New',
    remarks: '',
  })

  const load = async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      const [apps, customerList] = await Promise.all([listApplications(), listCustomers()])
      setRows(apps)
      setCustomers(customerList)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load applications')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await saveApplication({
        ...form,
        requested_amount: Number(form.requested_amount),
      } as Partial<FinanceApplication>)
      setOpen(false)
      setForm({
        customer_id: '',
        finance_type: '',
        requested_amount: '',
        application_status: 'New',
        remarks: '',
      })
      addToast('success', 'Application submitted successfully')
      await load()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to save application'
      setError(msg)
      addToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const updateStatus = async (id: string, newStatus: string) => {
    try {
      await saveApplication({ id, application_status: newStatus } as Partial<FinanceApplication>)
      addToast('success', `Status updated to ${newStatus}`)
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to update status')
    }
  }

  const filteredRows = rows.filter((r) => {
    const matchesStatus = statusFilter === 'All' || r.application_status === statusFilter
    const q = search.toLowerCase()
    const matchesSearch =
      !search ||
      r.customers?.full_name?.toLowerCase().includes(q) ||
      r.finance_type?.toLowerCase().includes(q) ||
      r.application_code?.toLowerCase().includes(q)
    return matchesStatus && matchesSearch
  })

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Approved':
        return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
      case 'Rejected':
        return 'bg-rose-50 text-rose-700 ring-rose-600/20'
      case 'Under Review':
      case 'Submitted':
        return 'bg-blue-50 text-blue-700 ring-blue-600/20'
      case 'Documents Pending':
      case 'On Hold':
        return 'bg-amber-50 text-amber-700 ring-amber-600/20'
      default:
        return 'bg-slate-100 text-slate-700 ring-slate-500/20'
    }
  }

  return (
    <>
      <PageHeader
        title="Finance Applications"
        description={isDocumentReviewer ? 'View applications for customers linked to documents assigned to you' : 'Track credit requests, evaluate underwriting stages, and update approval decisions'}
      />
      {!isSupabaseConfigured ? (
        <SetupNotice />
      ) : (
        <>
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Controls Bar */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative max-w-xs flex-1">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Search customer, finance type..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
              >
                <option value="All">All Statuses</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {!isDocumentReviewer && (
              <button
                onClick={() => setOpen(true)}
                className="flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              >
                <Plus size={18} /> New application
              </button>
            )}
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Finance Type</th>
                  <th className="px-4 py-3">Requested Amount</th>
                  <th className="px-4 py-3">Status</th>
                  {!isDocumentReviewer && <th className="px-4 py-3 text-right">Quick Update</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-400">
                      Loading applications...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={isDocumentReviewer ? 4 : 5} className="p-8 text-center text-slate-500">
                      {isDocumentReviewer
                        ? 'No applications are visible for customers with documents assigned to you. If an assigned customer has applications, apply migration 202611300012_document_reviewer_related_read_access.sql to the Supabase project.'
                        : 'No applications found'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50/50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {row.customers?.full_name || '-'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.customers?.customer_code || 'ID: ' + row.id.slice(0, 8)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Building2 size={15} className="text-slate-400" />
                          {row.finance_type}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        ₹ {Number(row.requested_amount).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${getStatusBadge(
                            row.application_status
                          )}`}
                        >
                          {row.application_status}
                        </span>
                      </td>
                      {!isDocumentReviewer && (
                        <td className="px-4 py-3 text-right">
                          <select
                              value={row.application_status}
                              onChange={(e) => updateStatus(row.id, e.target.value)}
                              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 focus:border-teal-500 focus:outline-none"
                            >
                              {statuses.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                          </select>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Modal */}
          {open && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={submit}
                className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl"
              >
                <h2 className="mb-5 text-lg font-semibold text-slate-900">New Finance Application</h2>
                <div className="grid gap-4">
                  <label className="text-sm font-medium text-slate-700">
                    Customer <span className="text-red-500">*</span>
                    <select
                      required
                      value={form.customer_id}
                      onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">Select customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} — {c.customer_code}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-medium text-slate-700">
                    Finance Type <span className="text-red-500">*</span>
                    <input
                      required
                      placeholder="e.g. Personal Loan, Business Expansion"
                      value={form.finance_type}
                      onChange={(e) => setForm({ ...form, finance_type: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="text-sm font-medium text-slate-700">
                    Requested Amount (₹) <span className="text-red-500">*</span>
                    <input
                      required
                      min="1000"
                      type="number"
                      placeholder="e.g. 250000"
                      value={form.requested_amount}
                      onChange={(e) => setForm({ ...form, requested_amount: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="text-sm font-medium text-slate-700">
                    Initial Status
                    <select
                      value={form.application_status}
                      onChange={(e) => setForm({ ...form, application_status: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      {statuses.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-medium text-slate-700">
                    Remarks / Purpose
                    <textarea
                      rows={3}
                      value={form.remarks}
                      onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      placeholder="Add assessment notes or special requirements..."
                    />
                  </label>
                </div>

                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save application'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </>
  )
}