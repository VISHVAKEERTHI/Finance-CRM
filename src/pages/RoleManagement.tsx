import { useEffect, useState } from 'react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { listEmployees, saveEmployee } from '../services/employeeService'
import { useAuth } from '../contexts/useAuth'
import { useToast } from '../components/common/useToast'
import type { Employee } from '../types/database'
import { departmentRoles, type EmployeeRole } from '../utils/employeeOptions'

export default function RoleManagement() {
  const { profile, refreshProfile } = useAuth()
  const { addToast } = useToast()
  const [employees, setEmployees] = useState<Employee[]>([])
  const [error, setError] = useState('')

  const load = async () => {
    if (!isSupabaseConfigured) return
    try {
      const data = await listEmployees()
      setEmployees(data)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load')
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const changeRole = async (emp: Employee, newRole: EmployeeRole) => {
    try {
      await saveEmployee({ id: emp.id, role: newRole })
      if (emp.auth_user_id && supabase) {
        try {
          await supabase.from('profiles').update({ role: newRole }).eq('id', emp.auth_user_id)
        } catch {
          // Handled via employee role propagation
        }
      }
      await refreshProfile()
      addToast('success', `Role for ${emp.full_name} updated to ${newRole}`)
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Update failed')
    }
  }

  if (!isSupabaseConfigured) return <SetupNotice />
  if (!profile?.role || profile.role !== 'Admin') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        <h3 className="font-semibold text-lg">Access Restricted</h3>
        <p className="mt-1 text-sm">Only administrators have permission to view and manage employee roles.</p>
      </div>
    )
  }

  return (
    <>
      <PageHeader title="Role Management" description="Assign roles to users (Admin only)" />
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Current Role</th>
              <th className="px-4 py-3">Change Role</th>
            </tr>
          </thead>
          <tbody>
            {employees.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500">No employees found</td>
              </tr>
            ) : (
              employees.map(emp => {
                const roles = departmentRoles[emp.department ?? ''] || []
                return (
                  <tr key={emp.id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-900">{emp.full_name}</td>
                    <td className="px-4 py-3 text-slate-500">{emp.email}</td>
                    <td className="px-4 py-3 text-slate-500">{emp.department || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
                        {emp.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={emp.role}
                        disabled={roles.length === 0}
                        onChange={e => changeRole(emp, e.target.value as EmployeeRole)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {!roles.includes(emp.role as EmployeeRole) && <option value={emp.role}>Previously saved: {emp.role}</option>}
                        {roles.map(role => (
                          <option key={role} value={role}>{role}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
