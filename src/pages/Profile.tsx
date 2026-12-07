import { useEffect, useState, type FormEvent } from 'react'
import { User, Mail, Phone, Briefcase, Building, ShieldCheck, BadgeCheck, KeyRound } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { useAuth } from '../contexts/useAuth'
import type { UserRole } from '../contexts/authContextState'
import { saveEmployee } from '../services/employeeService'
import { useToast } from '../components/common/useToast'
import { departmentDesignations, departmentRoles, employeeDepartments } from '../utils/employeeOptions'

export default function Profile() {
  const { profile, user, loading, refreshProfile } = useAuth()
  const { addToast } = useToast()
  const [saving, setSaving] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [employeeId, setEmployeeId] = useState<string | null>(null)
  const [employeeCode, setEmployeeCode] = useState<string>('')
  const [employeeCodeLabel, setEmployeeCodeLabel] = useState('Employee ID')
  const [form, setForm] = useState<{
    full_name: string
    email: string
    mobile_number: string
    department: string
    designation: string
    role: UserRole
    account_status: 'Active' | 'Inactive' | 'Suspended'
  }>({
    full_name: '',
    email: '',
    mobile_number: '',
    department: 'Management',
    designation: 'CRM Administrator',
    role: 'Employee',
    account_status: 'Active',
  })

  useEffect(() => {
    if (!supabase || !user) return
    void (async () => {
      try {
        const { data: emp } = await supabase
          .from('employees')
          .select('*')
          .or(`auth_user_id.eq.${user.id},email.eq.${user.email}`)
          .maybeSingle()

        if (emp) {
          setEmployeeId(emp.id)
          setEmployeeCode(emp.admin_code || emp.employee_code || '')
          setEmployeeCodeLabel(emp.admin_code ? 'Admin ID' : 'Employee ID')
          setForm({
            full_name: emp.full_name || profile?.full_name || '',
            email: emp.email || profile?.email || user.email || '',
            mobile_number: emp.mobile_number || '',
            department: emp.department || 'Management',
            designation: emp.designation || 'CRM Administrator',
            role: (emp.role as UserRole) || profile?.role || 'Employee',
            account_status: (emp.account_status as any) || profile?.account_status || 'Active',
          })
        } else if (profile) {
          setEmployeeCode(profile.admin_code || profile.employee_code || '')
          setEmployeeCodeLabel(profile.admin_code ? 'Admin ID' : 'Employee ID')
          setForm({
            full_name: profile.full_name,
            email: profile.email,
            mobile_number: '',
            department: 'Management',
            designation: 'CRM Administrator',
            role: profile.role,
            account_status: profile.account_status,
          })
        }
      } catch (e) {
        console.error('Error loading employee profile details:', e)
      }
    })()
  }, [profile, user])

  const update = (field: keyof typeof form, value: string) => {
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
      return
    }

    setForm(current => ({ ...current, [field]: value }))
  }

  const changePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) return
    if (password.length < 8) {
      addToast('error', 'Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      addToast('error', 'Password confirmation does not match.')
      return
    }
    setSavingPassword(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      setPassword('')
      setConfirmPassword('')
      addToast('success', 'Password updated successfully.')
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'Unable to update password.')
    } finally {
      setSavingPassword(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!isSupabaseConfigured || !supabase || !user) return
    setSaving(true)
    try {
      // 1. Update Auth user metadata
      await supabase.auth.updateUser({
        data: { full_name: form.full_name },
      })

      // 2. Update profiles table directly (allowed via profiles_update_own policy)
      const profilePayload: Record<string, unknown> = {
        full_name: form.full_name,
      }
      if (isAdmin) {
        profilePayload.role = form.role
        profilePayload.account_status = form.account_status
      }
      const { error: profileErr } = await supabase
        .from('profiles')
        .update(profilePayload)
        .eq('id', user.id)
      if (profileErr) console.warn('Profile update notice:', profileErr)

      // 3. Find and update the employee record
      let activeEmpId = employeeId
      if (!activeEmpId) {
        const { data: foundEmp } = await supabase
          .from('employees')
          .select('id')
          .or(`auth_user_id.eq.${user.id},email.eq.${user.email}`)
          .maybeSingle()
        if (foundEmp) {
          activeEmpId = foundEmp.id
          setEmployeeId(foundEmp.id)
        }
      }

      if (activeEmpId) {
        const empPayload: Record<string, unknown> = {
          full_name: form.full_name,
          mobile_number: form.mobile_number || null,
        }
        if (isAdmin) {
          empPayload.department = form.department || null
          empPayload.designation = form.designation || null
          empPayload.auth_user_id = user.id
          empPayload.role = form.role
          empPayload.account_status = form.account_status
        }
        const { error: empErr } = await supabase
          .from('employees')
          .update(empPayload)
          .eq('id', activeEmpId)
        if (empErr) throw empErr
      } else if (isAdmin) {
        // Only Admin can insert a completely new employee row
        const newEmp = await saveEmployee({
          auth_user_id: user.id,
          email: user.email!,
          full_name: form.full_name,
          mobile_number: form.mobile_number || null,
          department: form.department || null,
          designation: form.designation || null,
          role: form.role,
          account_status: form.account_status,
        })
        if (newEmp) {
          setEmployeeId(newEmp.id)
          setEmployeeCode(newEmp.admin_code || newEmp.employee_code || '')
          setEmployeeCodeLabel(newEmp.admin_code ? 'Admin ID' : 'Employee ID')
        }
      }

      // 4. Notify app and refresh profile
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('finance_crm_data_changed'))
      }
      await refreshProfile()

      addToast('success', 'Profile updated successfully')
    } catch (err: unknown) {
      console.error('Failed to update profile:', err)
      const msg =
        err instanceof Error
          ? err.message
          : (err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string'
              ? (err as any).message
              : null) || 'Failed to update profile'
      addToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const isAdmin = profile?.role === 'Admin'
  const availableDesignations = departmentDesignations[form.department] || []
  const availableRoles = departmentRoles[form.department] || []

  if (!isSupabaseConfigured) return <SetupNotice />
  if (loading) {
    return (
      <div className="flex h-32 items-center justify-center text-slate-500">
        Loading profile...
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title="My Profile"
        description="View and update your staff identity, department, and contact information"
      />

      <div className="max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {/* Header Badge */}
        <div className="mb-6 flex items-center gap-4 border-b border-slate-100 pb-5">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-100 text-xl font-bold text-teal-700">
            {form.full_name
              ?.trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase() || 'FC'}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{form.full_name || 'Staff Member'}</h2>
            <div className="flex items-center gap-2 mt-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
                <ShieldCheck size={13} /> {form.role}
              </span>
              {employeeCode && (
                <span className="text-xs text-slate-400 font-mono">
                  {employeeCodeLabel}: {employeeCode}
                </span>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <User size={14} className="text-slate-400" /> Full Name <span className="text-red-500">*</span>
              </label>
              <input
                required
                value={form.full_name}
                onChange={(e) => update('full_name', e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <Mail size={14} className="text-slate-400" /> Email Address
              </label>
              <input
                disabled
                value={form.email}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 cursor-not-allowed"
              />
              <span className="text-[11px] text-slate-400">Linked to authentication login.</span>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <Phone size={14} className="text-slate-400" /> Mobile Number
              </label>
              <input
                placeholder="+91 98765 43210"
                value={form.mobile_number}
                onChange={(e) => update('mobile_number', e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <Building size={14} className="text-slate-400" /> Department
              </label>
              <select
                value={form.department}
                onChange={(e) => update('department', e.target.value)}
                disabled={!isAdmin}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
              >
                {employeeDepartments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {!isAdmin && <span className="text-[11px] text-slate-400">Only an Admin can change your department.</span>}
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <Briefcase size={14} className="text-slate-400" /> Designation
              </label>
              <select
                value={form.designation}
                onChange={(e) => update('designation', e.target.value)}
                disabled={!isAdmin}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
              >
                {!availableDesignations.includes(form.designation) && form.designation && <option value={form.designation}>Previously saved: {form.designation}</option>}
                {availableDesignations.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {!isAdmin && <span className="text-[11px] text-slate-400">Only an Admin can change your designation.</span>}
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <ShieldCheck size={14} className="text-slate-400" /> Role
              </label>
              {isAdmin ? (
                <select
                  value={form.role}
                  onChange={(e) => update('role', e.target.value as UserRole)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                >
                  {!availableRoles.some(role => role === form.role) && <option value={form.role}>Previously saved: {form.role}</option>}
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  disabled
                  value={form.role}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 cursor-not-allowed"
                />
              )}
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-600">
                <BadgeCheck size={14} className="text-slate-400" /> Account Status
              </label>
              <input
                disabled
                value={form.account_status}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="flex justify-end pt-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>

        <form onSubmit={changePassword} className="mt-8 border-t border-slate-100 pt-6">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound size={18} className="text-teal-700" />
            <h2 className="font-semibold text-slate-900">Change password</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              New password
              <input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Confirm new password
              <input required minLength={8} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={savingPassword} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {savingPassword ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </div>
    </>
  )
}
