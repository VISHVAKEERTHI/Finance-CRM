import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import { deleteCustomer, listCustomers, saveCustomer } from '../services/customerService'
import { listEmployees } from '../services/employeeService'
import { listDocuments } from '../services/documentService'
import { useAuth } from '../contexts/useAuth'
import type { Customer, Employee } from '../types/database'

type CustomerForm = {
  id?: string
  customer_code?: string
  full_name: string
  mobile_number: string
  email: string
  date_of_birth: string
  gender: string
  address: string
  city: string
  state: string
  pin_code: string
  employment_type: string
  company_name: string
  finance_type: string
  required_finance_amount: string
  monthly_income: string
  finance_requirement: string
  lead_source: string
  assigned_employee_id: string
  customer_status: string
}

const blankForm: CustomerForm = {
  full_name: '', mobile_number: '', email: '', date_of_birth: '', gender: '',
  address: '', city: '', state: '', pin_code: '', employment_type: '',
  company_name: '', finance_type: '', required_finance_amount: '',
  monthly_income: '', finance_requirement: '', lead_source: 'Website',
  assigned_employee_id: '', customer_status: 'New',
}

const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-teal-500'
const labelClass = 'block text-sm font-medium text-slate-700'
const actionButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1'
const financeTypes = ['Personal Finance', 'Business Finance', 'Vehicle Finance', 'Home Finance', 'Education Finance', 'Other']
const employmentTypes = ['Salaried', 'Self Employed', 'Business', 'Professional', 'Retired', 'Unemployed', 'Other']
const leadSources = ['Website', 'Referral', 'Walk-in', 'Social Media', 'Telecaller', 'Advertisement', 'Other']
const customerStatuses = ['New', 'Contacted', 'Active', 'Dormant', 'Closed']

function toForm(customer: Customer): CustomerForm {
  return {
    id: customer.id,
    customer_code: customer.customer_code,
    full_name: customer.full_name,
    mobile_number: customer.mobile_number,
    email: customer.email ?? '',
    date_of_birth: customer.date_of_birth ?? '',
    gender: customer.gender ?? '',
    address: customer.address ?? '',
    city: customer.city ?? '',
    state: customer.state ?? '',
    pin_code: customer.pin_code ?? '',
    employment_type: customer.employment_type ?? '',
    company_name: customer.company_name ?? '',
    finance_type: customer.finance_type ?? '',
    required_finance_amount: customer.required_finance_amount == null ? '' : String(customer.required_finance_amount),
    monthly_income: customer.monthly_income == null ? '' : String(customer.monthly_income),
    finance_requirement: customer.finance_requirement ?? '',
    lead_source: customer.lead_source ?? 'Website',
    assigned_employee_id: customer.assigned_employee_id ?? '',
    customer_status: customer.customer_status,
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-t border-slate-100 pt-4">
    <h3 className="mb-3 text-sm font-semibold text-slate-800">{title}</h3>
    <div className="grid gap-4 sm:grid-cols-2">{children}</div>
  </section>
}

export default function Customers() {
  const { profile } = useAuth()
  const isDocumentReviewer = profile?.role === 'Document Reviewer'
  const [rows, setRows] = useState<Customer[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [mode, setMode] = useState<'create' | 'edit' | 'view' | null>(null)
  const [form, setForm] = useState<CustomerForm>(blankForm)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      const [customers, employeeRows] = await Promise.all([
        listCustomers(search, status),
        isDocumentReviewer ? Promise.resolve([] as Employee[]) : listEmployees(),
      ])
      setRows(customers)
      setEmployees(employeeRows)
      if (isDocumentReviewer && customers.length === 0) {
        const assignedDocuments = await listDocuments(true)
        if (assignedDocuments.length > 0) {
          setError('Your assigned documents are visible, but their customer records are not. Apply database migration 202611300012_document_reviewer_related_read_access.sql to the Supabase project, then refresh.')
          return
        }
      }
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customers')
    } finally {
      setLoading(false)
    }
  }, [isDocumentReviewer, search, status])

  useEffect(() => { void load() }, [load])

  const change = (key: keyof CustomerForm, value: string) => setForm(current => ({ ...current, [key]: value }))
  const closeModal = () => { setMode(null); setError('') }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (mode === 'view') return
    setError('')

    const digits = form.mobile_number.replace(/\D/g, '')
    if (digits.length < 10 || digits.length > 15) {
      setError('Enter a valid mobile number with 10 to 15 digits.')
      return
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError('Enter a valid email address.')
      return
    }
    if (form.pin_code && !/^\d{6}$/.test(form.pin_code)) {
      setError('PIN code must contain exactly 6 digits.')
      return
    }
    const requiredAmount = form.required_finance_amount ? Number(form.required_finance_amount) : null
    const monthlyIncome = form.monthly_income ? Number(form.monthly_income) : null
    if ((requiredAmount !== null && (!Number.isFinite(requiredAmount) || requiredAmount <= 0))
      || (monthlyIncome !== null && (!Number.isFinite(monthlyIncome) || monthlyIncome < 0))) {
      setError('Enter valid finance and income amounts.')
      return
    }

    setSaving(true)
    try {
      await saveCustomer({
        ...(form.id ? { id: form.id } : {}),
        full_name: form.full_name.trim(),
        mobile_number: form.mobile_number.trim(),
        email: form.email.trim() || null,
        date_of_birth: form.date_of_birth || null,
        gender: form.gender || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        pin_code: form.pin_code || null,
        employment_type: form.employment_type || null,
        company_name: form.company_name.trim() || null,
        finance_type: form.finance_type || null,
        required_finance_amount: requiredAmount,
        monthly_income: monthlyIncome,
        finance_requirement: form.finance_requirement.trim() || null,
        lead_source: form.lead_source || null,
        assigned_employee_id: form.assigned_employee_id || null,
        customer_status: form.customer_status,
      })
      closeModal()
      setForm(blankForm)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save customer')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (customer: Customer) => {
    if (!window.confirm(`Delete ${customer.full_name}? This cannot be undone.`)) return
    try {
      await deleteCustomer(customer.id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete customer')
    }
  }

  const openForm = (nextMode: 'create' | 'edit' | 'view', customer?: Customer) => {
    setError('')
    setForm(customer ? toForm(customer) : blankForm)
    setMode(nextMode)
  }

  const readOnly = mode === 'view' || isDocumentReviewer

  return <>
    <PageHeader
      title="Customers"
      description={isDocumentReviewer ? 'View customers linked to documents assigned to you' : 'Manage customer profiles and assignments'}
    />
    {!isSupabaseConfigured ? <SetupNotice /> : <>
      {error && !mode && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:justify-between">
        <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-3 text-slate-400" size={17} />
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search customers" className="rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm" />
          </div>
          <select value={status} onChange={event => setStatus(event.target.value)} className="rounded-lg border border-slate-300 px-3 text-sm">
            <option value="">All statuses</option>
            {customerStatuses.map(value => <option key={value}>{value}</option>)}
          </select>
        </div>
        {!isDocumentReviewer && (
          <button onClick={() => openForm('create')} className="flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2">
            <Plus size={18} /> Add customer
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Mobile</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
          </thead>
          <tbody>
            {loading ? <tr><td colSpan={5} className="p-8 text-center">Loading...</td></tr>
              : rows.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-slate-500">{isDocumentReviewer ? 'No customers have documents assigned to you yet. Ask an Admin or Manager to assign a document.' : 'No customers found'}</td></tr>
                : rows.map(customer => <tr key={customer.id} className="border-t border-slate-100">
                  <td className="px-4 py-3"><div className="font-medium">{customer.full_name}</div><div className="text-xs text-slate-500">Customer ID: {customer.customer_code}</div></td>
                  <td className="px-4 py-3">{customer.mobile_number}</td>
                  <td className="px-4 py-3">{[customer.city, customer.state].filter(Boolean).join(', ') || '-'}</td>
                  <td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{customer.customer_status}</span></td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openForm('view', customer)}
                        className={`${actionButtonClass} border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:ring-slate-400`}
                        aria-label={`View ${customer.full_name}`}
                      >
                        <Eye size={14} /> View
                      </button>
                      {!isDocumentReviewer && (
                        <>
                          <button
                            type="button"
                            onClick={() => openForm('edit', customer)}
                            className={`${actionButtonClass} border-teal-200 text-teal-800 hover:bg-teal-50 focus-visible:ring-teal-500`}
                            aria-label={`Edit ${customer.full_name}`}
                          >
                            <Pencil size={14} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void remove(customer)}
                            className={`${actionButtonClass} border-red-200 text-red-700 hover:bg-red-50 focus-visible:ring-red-500`}
                            aria-label={`Delete ${customer.full_name}`}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>)}
          </tbody>
        </table>
      </div>

      {mode && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
        <form onSubmit={submit} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">{mode === 'create' ? 'Add customer' : mode === 'edit' ? 'Edit customer' : 'Customer details'}</h2>
              {form.customer_code && <p className="mt-1 text-xs text-slate-500">Customer ID: {form.customer_code}</p>}
            </div>
            <button type="button" onClick={closeModal} className="rounded-lg px-3 py-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2">Close</button>
          </div>
          {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

          <div className="space-y-5">
            <Section title="Personal Information">
              <label className={labelClass}>Full Name <span className="text-red-600">*</span>
                <input required disabled={readOnly} maxLength={120} value={form.full_name} onChange={event => change('full_name', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Mobile Number <span className="text-red-600">*</span>
                <input required disabled={readOnly} type="tel" inputMode="tel" value={form.mobile_number} onChange={event => change('mobile_number', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Email
                <input disabled={readOnly} type="email" autoComplete="email" value={form.email} onChange={event => change('email', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Date of Birth
                <input disabled={readOnly} type="date" value={form.date_of_birth} onChange={event => change('date_of_birth', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Gender
                <select disabled={readOnly} value={form.gender} onChange={event => change('gender', event.target.value)} className={inputClass}>
                  <option value="">Select gender</option>{['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Other'].map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            </Section>

            <Section title="Address & Employment">
              <label className={`${labelClass} sm:col-span-2`}>Full Address
                <textarea disabled={readOnly} rows={2} value={form.address} onChange={event => change('address', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>City
                <input disabled={readOnly} value={form.city} onChange={event => change('city', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>State
                <input disabled={readOnly} value={form.state} onChange={event => change('state', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>PIN Code
                <input disabled={readOnly} inputMode="numeric" maxLength={6} pattern="[0-9]{6}" value={form.pin_code} onChange={event => change('pin_code', event.target.value.replace(/\D/g, '').slice(0, 6))} className={inputClass} />
              </label>
              <label className={labelClass}>Employment Type
                <select disabled={readOnly} value={form.employment_type} onChange={event => change('employment_type', event.target.value)} className={inputClass}>
                  <option value="">Select employment type</option>{employmentTypes.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label className={labelClass}>Company Name
                <input disabled={readOnly} value={form.company_name} onChange={event => change('company_name', event.target.value)} className={inputClass} />
              </label>
            </Section>

            <Section title="Finance Requirements">
              <label className={labelClass}>Finance Type <span className="text-red-600">*</span>
                <select required disabled={readOnly} value={form.finance_type} onChange={event => change('finance_type', event.target.value)} className={inputClass}>
                  <option value="">Select finance type</option>{financeTypes.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label className={labelClass}>Required Finance Amount <span className="text-red-600">*</span>
                <input required disabled={readOnly} type="number" min="0.01" step="0.01" value={form.required_finance_amount} onChange={event => change('required_finance_amount', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Monthly Income <span className="text-xs font-normal text-slate-400">(optional)</span>
                <input disabled={readOnly} type="number" min="0" step="0.01" value={form.monthly_income} onChange={event => change('monthly_income', event.target.value)} className={inputClass} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Finance Requirement Notes
                <textarea disabled={readOnly} rows={2} value={form.finance_requirement} onChange={event => change('finance_requirement', event.target.value)} className={inputClass} />
              </label>
            </Section>

            <Section title="Lead Management">
              <label className={labelClass}>Lead Source
                <select disabled={readOnly} value={form.lead_source} onChange={event => change('lead_source', event.target.value)} className={inputClass}>
                  {leadSources.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label className={labelClass}>Assigned Employee <span className="text-red-600">*</span>
                <select required disabled={readOnly} value={form.assigned_employee_id} onChange={event => change('assigned_employee_id', event.target.value)} className={inputClass}>
                  <option value="">Select employee</option>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
                </select>
              </label>
              <label className={labelClass}>Customer Status
                <select disabled={readOnly} value={form.customer_status} onChange={event => change('customer_status', event.target.value)} className={inputClass}>
                  {customerStatuses.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>
            </Section>
          </div>

          {!readOnly && <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={closeModal} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2">Cancel</button>
            <button disabled={saving} className="rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving...' : mode === 'edit' ? 'Save changes' : 'Save customer'}</button>
          </div>}
        </form>
      </div>}
    </>}
  </>
}
