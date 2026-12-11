import { useEffect, useState } from 'react'
import {
  Banknote, BarChart3, Building2, CalendarClock, Cpu, FileCheck2, FileText,
  Headphones, Layers3, Settings, ShieldCheck, TicketCheck, Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router-dom'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { useAuth } from '../contexts/useAuth'
import type { UserRole } from '../contexts/authContextState'
import { getDepartmentMetrics, type WorkspaceMetric } from '../services/departmentWorkspaceService'
import { isSupabaseConfigured } from '../services/supabase'
import { departmentWorkspaces, getDepartmentBySlug, getDepartmentSlug, normalizeDepartmentName, type DepartmentName, type DepartmentSlug } from '../utils/departments'
import ReviewerDashboard from './ReviewerDashboard'

const departmentIcons: Record<DepartmentSlug, LucideIcon> = {
  management: Building2,
  'business-development': Users,
  sales: BarChart3,
  'finance-operations': Banknote,
  'document-verification': FileCheck2,
  'customer-support': Headphones,
  'it-technical': Cpu,
  other: Layers3,
}

type PortalAction = {
  to: string
  label: string
  description: string
  icon: LucideIcon
  roles?: readonly UserRole[]
}

const adminOnly: readonly UserRole[] = ['Admin']
function actionsFor(department: DepartmentName, role: UserRole): PortalAction[] {
  switch (department) {
    case 'Management':
      return [
        { to: '/reports', label: 'Reports & analytics', description: 'Review and export CRM records.', icon: BarChart3 },
        { to: '/settings', label: 'CRM settings', description: 'Manage shared system preferences.', icon: Settings },
        { to: '/employees', label: 'Employees', description: 'Manage staff and assignments.', icon: Users, roles: adminOnly },
        { to: '/role-management', label: 'Role management', description: 'Review employee access roles.', icon: ShieldCheck, roles: adminOnly },
      ]
    case 'Business Development':
      return [
        { to: '/customers', label: 'Customer leads', description: 'Create and manage prospects and customer records.', icon: Users },
        { to: '/followups', label: 'Follow-ups', description: 'Plan calls and track next contact dates.', icon: CalendarClock },
        { to: '/reports', label: 'Lead reports', description: 'Preview and export customer and follow-up data.', icon: BarChart3 },
      ]
    case 'Sales':
      return [
        { to: '/applications', label: 'Finance applications', description: 'Create applications and update pipeline status.', icon: FileText },
        { to: '/customers', label: 'Customers', description: 'Review customer information linked to applications.', icon: Users },
        { to: '/followups', label: 'Sales follow-ups', description: 'Track customer calls and next steps.', icon: CalendarClock },
        { to: '/reports', label: 'Sales reports', description: 'Preview and export application data.', icon: BarChart3 },
      ]
    case 'Finance Operations':
      return [
        { to: '/loans', label: 'Loans & repayments', description: 'Manage loan accounts, EMI schedules, and collections.', icon: Banknote },
        { to: '/reports', label: 'Finance reports', description: 'Preview and export loan and repayment records.', icon: BarChart3 },
      ]
    case 'Document Verification':
      return role === 'Document Reviewer'
        ? [
            { to: '/reviewer/pending', label: 'Pending documents', description: 'Review assigned customer documents.', icon: FileCheck2 },
            { to: '/reviewer/assignments', label: 'My assignments', description: 'Open your active review workload.', icon: TicketCheck },
            { to: '/reviewer/history', label: 'Verification history', description: 'Review document actions and decisions.', icon: FileText },
          ]
        : [
            { to: '/documents', label: 'Customer documents', description: 'Upload, replace, and track verification documents.', icon: FileCheck2 },
            { to: '/reports', label: 'Document reports', description: 'Preview and export document records.', icon: BarChart3 },
          ]
    case 'Customer Support':
      return [
        { to: '/support-tickets', label: 'Support ticket queue', description: 'Log customer complaints and track them through resolution.', icon: Headphones },
        { to: '/customers', label: 'Customer profiles', description: 'Find customer records for linked support cases.', icon: Users },
      ]
    case 'IT / Technical':
      return [
        { to: '/it-requests', label: 'IT service desk', description: 'Submit and manage access, hardware, software, and CRM issues.', icon: Cpu },
        { to: '/profile', label: 'My account', description: 'Review account details and password settings.', icon: Settings },
      ]
    case 'Other':
      return [
        { to: '/customers', label: 'Customers', description: 'Manage customer records using existing CRM workflows.', icon: Users },
        { to: '/applications', label: 'Finance applications', description: 'Review the existing application workflow.', icon: FileText },
        { to: '/followups', label: 'Follow-ups', description: 'Track customer contact and follow-up dates.', icon: CalendarClock },
        { to: '/documents', label: 'Documents', description: 'Use the shared document workflow.', icon: FileCheck2 },
        { to: '/loans', label: 'Loans & repayments', description: 'Open the existing loan-servicing workflow.', icon: Banknote },
        { to: '/reports', label: 'Reports', description: 'Preview and export available CRM data.', icon: BarChart3 },
      ]
  }
}

function DepartmentChooser() {
  return (
    <>
      <PageHeader title="Department Portals" description="Choose a department workspace. Your role controls which areas and actions are available." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {departmentWorkspaces.map((department) => {
          const Icon = departmentIcons[department.slug]
          return (
            <Link
              key={department.slug}
              to={`/departments/${department.slug}`}
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-lg bg-teal-50 p-2.5 text-teal-700"><Icon size={20} /></span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">Portal</span>
              </div>
              <h2 className="mt-4 font-semibold text-slate-900 group-hover:text-teal-800">{department.name}</h2>
              <p className="mt-1 text-sm text-slate-500">{department.description}</p>
            </Link>
          )
        })}
      </div>
      <p className="mt-5 text-xs text-slate-500">Administrators can access all departments. Other staff are limited to their assigned department.</p>
    </>
  )
}

export default function DepartmentPortal({ dashboardMode = false }: { dashboardMode?: boolean }) {
  const { department: departmentSlug } = useParams()
  const { profile } = useAuth()
  const [metrics, setMetrics] = useState<WorkspaceMetric[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const defaultSlug = profile?.role === 'Document Reviewer'
    ? 'document-verification'
    : profile?.role === 'Admin'
      ? undefined
      : getDepartmentSlug(profile?.department)
  const selectedDepartment = getDepartmentBySlug(departmentSlug || defaultSlug)
  const reviewerHome = profile?.role === 'Document Reviewer'
    && selectedDepartment?.name === 'Document Verification'

  useEffect(() => {
    let active = true
    if (!selectedDepartment || reviewerHome || !isSupabaseConfigured) {
      setLoading(false)
      return () => { active = false }
    }
    setLoading(true)
    setError('')
    void getDepartmentMetrics(selectedDepartment.name)
      .then((result) => {
        if (active) setMetrics(result)
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load department dashboard')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [reviewerHome, selectedDepartment])

  if (!profile) return null
  if (!departmentSlug && profile.role === 'Admin' && !dashboardMode) return <DepartmentChooser />
  if (!departmentSlug && defaultSlug && !dashboardMode) return <Navigate to={`/departments/${defaultSlug}`} replace />
  if (!departmentSlug && !defaultSlug) {
    return (
      <>
        <PageHeader title="Department workspace unavailable" description="An administrator must assign a department to your employee record." />
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Your account is active, but no department is assigned. Contact an administrator to update your employee record.
        </div>
      </>
    )
  }
  if (!selectedDepartment) return <Navigate to="/departments" replace />

  const hasAccess = profile.role === 'Admin'
    || (profile.role === 'Document Reviewer'
      ? selectedDepartment.name === 'Document Verification'
      : normalizeDepartmentName(profile.department) === selectedDepartment.name)
  if (!hasAccess) {
    const ownSlug = profile.role === 'Document Reviewer' ? 'document-verification' : getDepartmentSlug(profile.department)
    return ownSlug ? <Navigate to={`/departments/${ownSlug}`} replace /> : <Navigate to="/departments" replace />
  }
  if (reviewerHome) return <ReviewerDashboard />
  if (!isSupabaseConfigured) return <SetupNotice />

  const Icon = departmentIcons[selectedDepartment.slug]
  const actions = actionsFor(selectedDepartment.name, profile.role)
    .filter((action) => !action.roles || action.roles.includes(profile.role))

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title={dashboardMode ? `${selectedDepartment.name} Dashboard` : `${selectedDepartment.name} Portal`}
          description={dashboardMode ? `${selectedDepartment.description} · Department metrics and performance` : selectedDepartment.description}
        />
        {profile.role === 'Admin' && !dashboardMode && (
          <Link to="/departments" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            All departments
          </Link>
        )}
      </div>
      <div className="mb-5 flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <span className="rounded-lg bg-teal-50 p-2.5 text-teal-700"><Icon size={21} /></span>
        <div>
          <p className="font-semibold text-slate-900">{selectedDepartment.name} workspace</p>
          <p className="text-sm text-slate-500">{profile.full_name} · {profile.role}{profile.department ? ` · ${profile.department}` : ''}</p>
        </div>
      </div>
      {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading department dashboard...</div>
      ) : (
        <section aria-label={`${selectedDepartment.name} metrics`} className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map((metric, index) => (
            <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{metric.label}</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{metric.value.toLocaleString()}</p>
              <span className={`mt-3 inline-flex rounded-md p-1.5 ${index % 2 === 0 ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'}`}>
                <BarChart3 size={16} />
              </span>
            </article>
          ))}
        </section>
      )}

      {!dashboardMode && <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Department workflows</h2>
          <span className="text-xs text-slate-500">Your role and department control access</span>
        </div>
        {actions.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No workflows are available for this role.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {actions.map((action) => {
              const ActionIcon = action.icon
              return (
                <Link
                  key={action.to}
                  to={action.to}
                  className="group flex gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md"
                >
                  <span className="h-fit rounded-lg bg-slate-100 p-2 text-slate-700 group-hover:bg-teal-50 group-hover:text-teal-700">
                    <ActionIcon size={19} />
                  </span>
                  <span>
                    <span className="block font-semibold text-slate-900">{action.label}</span>
                    <span className="mt-1 block text-sm text-slate-500">{action.description}</span>
                  </span>
                </Link>
              )
            })}
          </div>
        )}
      </section>}
    </>
  )
}
