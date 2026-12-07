import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Pencil, Plus, Power, Trash2 } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import { deleteEmployee, listEmployees, reserveEmployeeId, saveEmployee } from '../services/employeeService'
import { useAuth } from '../contexts/useAuth'
import { useToast } from '../components/common/useToast'
import type { Employee } from '../types/database'
import { departmentDesignations, departmentRoles, employeeDepartments } from '../utils/employeeOptions'

const blankForm = {
  full_name: '',
  email: '',
  mobile_number: '',
  department: '',
  designation: '',
  role: 'Employee',
  account_status: 'Active',
  joining_date: '',
}

const inputClass = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5'
const actionButtonClass = 'inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1'

type EmployeeAction = {
  employee: Employee
  action: 'deactivate' | 'activate' | 'remove'
}

export default function Employees() {
  const { profile, refreshProfile } = useAuth()
  const { addToast } = useToast()
  const [rows, setRows] = useState<Employee[]>([])
  const [mode, setMode] = useState<'create' | 'edit' | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(blankForm)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)
  const [idReservation, setIdReservation] = useState<{ reservationId: string; generatedId: string } | null>(null)
  const [idPreviewLoading, setIdPreviewLoading] = useState(false)
  const [idPreviewError, setIdPreviewError] = useState('')
  const [pendingAction, setPendingAction] = useState<EmployeeAction | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionSaving, setActionSaving] = useState(false)
  const idPreviewRequest = useRef(0)

  const load = async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      setRows(await listEmployees())
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load employees')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const refreshIdPreview = async (department: string, role: string) => {
    const requestId = ++idPreviewRequest.current
    setIdReservation(null)
    setIdPreviewError('')
    setError('')
    if (!department) {
      setIdPreviewLoading(false)
      return
    }

    setIdPreviewLoading(true)
    try {
      const reservation = await reserveEmployeeId(department, role)
      if (requestId === idPreviewRequest.current) setIdReservation(reservation)
    } catch (err) {
      if (requestId === idPreviewRequest.current) {
        setIdPreviewError(err instanceof Error ? err.message : 'Unable to generate an employee ID')
      }
    } finally {
      if (requestId === idPreviewRequest.current) setIdPreviewLoading(false)
    }
  }

  const openCreate = () => {
    idPreviewRequest.current += 1
    setError('')
    setEditingId(null)
    setForm(blankForm)
    setIdReservation(null)
    setIdPreviewError('')
    setIdPreviewLoading(false)
    setMode('create')
  }

  const openEdit = (employee: Employee) => {
    idPreviewRequest.current += 1
    setError('')
    setEditingId(employee.id)
    setForm({
      full_name: employee.full_name,
      email: employee.email,
      mobile_number: employee.mobile_number ?? '',
      department: employee.department ?? '',
      designation: employee.designation ?? '',
      role: employee.role,
      account_status: employee.account_status,
      joining_date: employee.joining_date ?? '',
    })
    setIdReservation(null)
    setIdPreviewError('')
    setIdPreviewLoading(false)
    setMode('edit')
  }

  const closeForm = () => {
    idPreviewRequest.current += 1
    setMode(null)
    setEditingId(null)
    setIdReservation(null)
    setIdPreviewError('')
    setIdPreviewLoading(false)
    setError('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (mode === 'create' && !idReservation) {
      setError(idPreviewError || 'Select a department and wait for the ID to be generated.')
      return
    }
    setSaving(true)
    try {
      const savedEmployee = await saveEmployee({
        ...(editingId ? { id: editingId } : {}),
        ...form,
        mobile_number: form.mobile_number || null,
        joining_date: form.joining_date || null,
      }, mode === 'create' ? idReservation?.reservationId : undefined)
      await refreshProfile()
      addToast('success', mode === 'edit' ? 'Employee updated successfully' : 'Employee created successfully')
      if (savedEmployee.role === 'Document Reviewer' && !savedEmployee.auth_user_id) {
        addToast('error', 'This reviewer has no linked authentication account. Create an Auth user with the same email, then save this employee again.')
      }
      closeForm()
      setForm(blankForm)
      await load()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save employee'
      setError(msg)
      if (mode === 'create' && msg.toLowerCase().includes('reservation')) {
        setIdReservation(null)
        setIdPreviewError('The ID reservation expired or is no longer valid. Generate a new ID to continue.')
      }
      addToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const confirmEmployeeAction = async () => {
    if (!pendingAction) return
    setActionSaving(true)
    setActionError('')
    try {
      if (pendingAction.action === 'remove') {
        await deleteEmployee(pendingAction.employee.id)
      } else {
        await saveEmployee({
          id: pendingAction.employee.id,
          account_status: pendingAction.action === 'deactivate' ? 'Inactive' : 'Active',
        })
      }
      await refreshProfile()
      addToast('success', pendingAction.action === 'remove'
        ? 'Employee permanently removed'
        : pendingAction.action === 'deactivate'
          ? 'Employee deactivated'
          : 'Employee reactivated')
      setPendingAction(null)
      await load()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update employee'
      setActionError(message)
      addToast('error', message)
      await load()
    } finally {
      setActionSaving(false)
    }
  }

  const update = (field: keyof typeof blankForm, value: string) => {
    if (field === 'department') {
      const availableDesignations = departmentDesignations[value] || []
      const availableRoles = departmentRoles[value] || []
      const designation = availableDesignations.includes(form.designation) ? form.designation : ''
      const role = availableRoles.some(availableRole => availableRole === form.role)
        ? form.role
        : availableRoles.includes('Employee')
          ? 'Employee'
          : availableRoles[0] || 'Employee'
      setForm(current => ({ ...current, department: value, designation, role }))
      if (mode === 'create') void refreshIdPreview(value, role)
      return
    }

    setForm(current => ({ ...current, [field]: value }))
    if (mode === 'create' && field === 'role') {
      void refreshIdPreview(form.department, value)
    }
  }

  const availableDesignations = departmentDesignations[form.department] || []
  const availableRoles = departmentRoles[form.department] || []
  const editingEmployee = editingId ? rows.find(employee => employee.id === editingId) : null
  const currentId = editingEmployee?.admin_code
    ? { label: 'Admin ID', value: editingEmployee.admin_code }
    : editingEmployee?.employee_code
      ? { label: 'Employee ID', value: editingEmployee.employee_code }
      : { label: 'Employee ID / Admin ID', value: 'Not assigned' }

  return <>
    <PageHeader title="Employees" description="Manage employees, roles and assignments" />
    {!isSupabaseConfigured ? <SetupNotice /> : !profile?.role || profile.role !== 'Admin' ? (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        <h3 className="font-semibold text-lg">Access Restricted</h3>
        <p className="mt-1 text-sm">Only administrators have permission to view and manage company employees.</p>
      </div>
    ) : <>
      {error && !mode && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="mb-5 flex justify-end">
        <button onClick={openCreate} className="flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2">
          <Plus size={18} /> Add employee
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Employee ID</th><th className="px-4 py-3">Admin ID</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">Loading employees...</td></tr>
            ) : rows.length === 0
              ? <tr><td colSpan={7} className="p-8 text-center text-slate-500">No employees found</td></tr>
              : rows.map(employee => <tr key={employee.id} className="border-t border-slate-100">
                <td className="px-4 py-3"><div className="font-medium">{employee.full_name}</div><div className="text-xs text-slate-500">{employee.email}</div></td>
                <td className="px-4 py-3">{employee.employee_code || '-'}</td>
                <td className="px-4 py-3">{employee.admin_code || '-'}</td>
                <td className="px-4 py-3">{employee.department || '-'}</td>
                <td className="px-4 py-3">{employee.role}</td>
                <td className="px-4 py-3">{employee.account_status}</td>
                <td className="px-4 py-3">
                  <div className="flex min-w-max items-center gap-2">
                  <button
                    onClick={() => openEdit(employee)}
                    className={`${actionButtonClass} border-teal-200 text-teal-800 hover:bg-teal-50 focus-visible:ring-teal-500`}
                    aria-label={`Edit ${employee.full_name}`}
                  >
                    <Pencil size={14} /> Edit
                  </button>
                  {employee.role !== 'Admin' && <>
                    {employee.account_status === 'Active' ? (
                      <button
                        onClick={() => { setActionError(''); setPendingAction({ employee, action: 'deactivate' }) }}
                        className={`${actionButtonClass} border-amber-200 text-amber-800 hover:bg-amber-50 focus-visible:ring-amber-500`}
                      >
                        <Power size={14} /> Deactivate
                      </button>
                    ) : (
                      <button
                        onClick={() => { setActionError(''); setPendingAction({ employee, action: 'activate' }) }}
                        className={`${actionButtonClass} border-teal-200 text-teal-800 hover:bg-teal-50 focus-visible:ring-teal-500`}
                      >
                        <Power size={14} /> Reactivate
                      </button>
                    )}
                    <button
                      onClick={() => { setActionError(''); setPendingAction({ employee, action: 'remove' }) }}
                      className={`${actionButtonClass} border-red-200 text-red-700 hover:bg-red-50 focus-visible:ring-red-500`}
                      aria-label={`Permanently remove ${employee.full_name}`}
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </>}
                  </div>
                </td>
              </tr>)}
          </tbody>
        </table>
      </div>

      {mode && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
        <form onSubmit={submit} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6">
          <h2 className="mb-5 text-lg font-semibold">{mode === 'edit' ? 'Edit employee' : 'Add employee'}</h2>
          {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Full name <span className="text-red-600">*</span>
              <input required value={form.full_name} onChange={event => update('full_name', event.target.value)} className={inputClass} />
            </label>
            <label className="text-sm font-medium">Email <span className="text-red-600">*</span>
              <input
                required
                type="email"
                value={form.email}
                onChange={event => update('email', event.target.value)}
                disabled={mode === 'edit'}
                className={`${inputClass} ${mode === 'edit' ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                title={mode === 'edit' ? 'Email is linked to authentication and cannot be changed here' : ''}
              />
              {mode === 'edit' && <span className="text-[11px] text-slate-400">Email is linked to auth login and cannot be changed.</span>}
            </label>
            <label className="text-sm font-medium">Mobile
              <input value={form.mobile_number} onChange={event => update('mobile_number', event.target.value)} className={inputClass} />
            </label>
            <label className="text-sm font-medium">Department <span className="text-red-600">*</span>
              <select required value={form.department} onChange={event => update('department', event.target.value)} className={inputClass}>
                <option value="">Select Department</option>
                {!employeeDepartments.includes(form.department) && form.department && <option value={form.department}>Previously saved: {form.department}</option>}
                {employeeDepartments.map(department => <option key={department} value={department}>{department}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Designation <span className="text-red-600">*</span>
              <select required disabled={!form.department} value={form.designation} onChange={event => update('designation', event.target.value)} className={inputClass}>
                <option value="">{form.department ? 'Select Designation' : 'Select a department first'}</option>
                {!availableDesignations.includes(form.designation) && form.designation && <option value={form.designation}>Previously saved: {form.designation}</option>}
                {availableDesignations.map(designation => <option key={designation} value={designation}>{designation}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Role <span className="text-red-600">*</span>
              <select required disabled={!form.department} value={form.role} onChange={event => update('role', event.target.value)} className={inputClass}>
                {!form.department && <option value="Employee">Select a department first</option>}
                {!availableRoles.some(role => role === form.role) && form.department && <option value={form.role}>Previously saved: {form.role}</option>}
                {availableRoles.map(role => <option key={role}>{role}</option>)}
              </select>
            </label>
            {mode === 'create' ? (
              <label className="text-sm font-medium">
                Generated {form.role === 'Admin' ? 'Admin ID' : 'Employee ID'}
                <input
                  readOnly
                  value={idReservation?.generatedId || (idPreviewLoading ? 'Generating ID...' : '')}
                  placeholder="Select a department to generate an ID"
                  className={`${inputClass} bg-slate-50`}
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">Automatically generated from the selected department and role.</span>
                {idPreviewError && <span className="mt-1 block text-xs font-normal text-red-600">{idPreviewError}</span>}
                {idPreviewError && form.department && (
                  <button
                    type="button"
                    onClick={() => void refreshIdPreview(form.department, form.role)}
                    disabled={idPreviewLoading}
                    className="mt-1 text-xs font-semibold text-teal-700 disabled:opacity-50"
                  >
                    Retry ID generation
                  </button>
                )}
              </label>
            ) : (
              <label className="text-sm font-medium">{currentId.label}
                <input readOnly value={currentId.value} className={`${inputClass} bg-slate-50`} />
                <span className="mt-1 block text-xs font-normal text-slate-500">The assigned ID does not change when editing an employee.</span>
              </label>
            )}
            <label className="text-sm font-medium">Joining date
              <input type="date" value={form.joining_date} onChange={event => update('joining_date', event.target.value)} className={inputClass} />
            </label>
            <label className="text-sm font-medium">Status
              <select value={form.account_status} onChange={event => update('account_status', event.target.value)} className={inputClass}>
                {['Active', 'Inactive', 'Suspended'].map(status => <option key={status}>{status}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={closeForm} className="rounded-lg border border-slate-300 px-4 py-2.5 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2">Cancel</button>
            <button disabled={saving || (mode === 'create' && (idPreviewLoading || !idReservation))} className="rounded-lg bg-teal-600 px-4 py-2.5 font-semibold text-white transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? 'Saving...' : mode === 'edit' ? 'Save changes' : 'Save employee'}
            </button>
          </div>
        </form>
      </div>}
      {pendingAction && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
        <section
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="employee-action-title"
          className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl"
        >
          <h2 id="employee-action-title" className="text-lg font-semibold">
            {pendingAction.action === 'remove'
              ? 'Permanently remove employee?'
              : pendingAction.action === 'deactivate'
                ? 'Deactivate employee?'
                : 'Reactivate employee?'}
          </h2>
          <p className="mt-3 text-sm text-slate-600">
            {pendingAction.action === 'remove'
              ? 'This permanently deletes the employee record and clears their employee assignment links. Related customer, application, follow-up, and loan records are kept. Any linked account is retained but loses CRM access. Documents assigned to this employee as reviewer must be reassigned before review can continue. This cannot be undone.'
              : pendingAction.action === 'deactivate'
                ? 'The employee record and history will be kept. Their linked account will be marked inactive and lose CRM access. Documents assigned to them as reviewer cannot be reviewed while they are inactive; reassign those documents or reactivate the employee.'
                : 'This restores the employee to Active status and re-enables their CRM access.'}
          </p>
          {actionError && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</div>}
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              disabled={actionSaving}
              className="rounded-lg border border-slate-300 px-4 py-2.5 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmEmployeeAction()}
              disabled={actionSaving}
              className={`rounded-lg px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${
                pendingAction.action === 'remove'
                  ? 'bg-red-600 transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2'
                  : 'bg-teal-600 transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2'
              }`}
            >
              {actionSaving
                ? 'Saving...'
                : pendingAction.action === 'remove'
                  ? 'Permanently remove'
                  : pendingAction.action === 'deactivate'
                    ? 'Deactivate'
                    : 'Reactivate'}
            </button>
          </div>
        </section>
      </div>}
    </>}
  </>
}
