import { useEffect, useState } from 'react'
import { BarChart, Bar, PieChart, Pie, Cell, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend } from 'recharts'
import { Users, FileText, Calendar, IndianRupee, CheckCircle2, Clock } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { getLocalDateISO } from '../utils/financeCalculations'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { getDepartmentMetrics, type WorkspaceMetric } from '../services/departmentWorkspaceService'
import { useAuth } from '../contexts/useAuth'
import ReviewerDashboard from './ReviewerDashboard'
import DepartmentPortal from './DepartmentPortal'
import { getDepartmentSlug, normalizeDepartmentName } from '../utils/departments'

const colors = ['#0f766e', '#2563eb', '#f59e0b', '#ef4444', '#8b5cf6', '#10b981']
const financeOperationsKpiLabels = new Set([
  'Active Applications',
  'Total Finance Requested',
  'Avg. Application Value',
  'Approval Rate',
  'Total Principal Disbursed',
  'Interest Expected',
  'Repayments Collected',
  'Loan Outstanding',
])

export default function Dashboard() {
  const { profile } = useAuth()
  if (profile?.role === 'Document Reviewer') return <ReviewerDashboard />
  if (normalizeDepartmentName(profile?.department) === 'Finance Operations') return <CrmDashboard />
  if (profile?.role !== 'Admin') {
    const departmentSlug = getDepartmentSlug(profile?.department)
    if (departmentSlug) return <DepartmentPortal dashboardMode />
    if (profile) return <DepartmentPortal />
  }
  return <CrmDashboard />
}

function CrmDashboard() {
  const { profile } = useAuth()
  const isFinanceOperationsViewer = profile?.role !== 'Admin'
    && normalizeDepartmentName(profile?.department) === 'Finance Operations'
  const [kpis, setKpis] = useState<Record<string, string | number>>({})
  const [appStatus, setAppStatus] = useState<{ name: string; value: number }[]>([])
  const [docStatus, setDocStatus] = useState<{ name: string; value: number }[]>([])
  const [registrations, setRegistrations] = useState<{ month: string; value: number }[]>([])
  const [financeOperationsMetrics, setFinanceOperationsMetrics] = useState<WorkspaceMetric[]>([])
  const [financeMetricsLoading, setFinanceMetricsLoading] = useState(true)
  const [financeMetricsError, setFinanceMetricsError] = useState('')
  const [error, setError] = useState('')
  const [accessWarning, setAccessWarning] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const loadDashboard = async () => {
      if (!isSupabaseConfigured || !supabase) {
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      setAccessWarning('')
      const isFinanceOperationsViewer = profile?.role !== 'Admin'
        && normalizeDepartmentName(profile?.department) === 'Finance Operations'
      try {
        const [customers, applications, followups, documents, loans, schedules] = await Promise.all([
        isFinanceOperationsViewer
          ? Promise.resolve({ data: [], error: null })
          : supabase.from('customers').select('id,customer_status,created_at'),
          supabase.from('finance_applications').select('id,application_status,requested_amount'),
        isFinanceOperationsViewer
          ? Promise.resolve({ data: [], error: null })
          : supabase.from('follow_ups').select('id,follow_up_date,follow_up_time,is_completed'),
        isFinanceOperationsViewer
          ? Promise.resolve({ data: [], error: null })
          : supabase.from('customer_documents').select('id,verification_status').is('deleted_at', null).eq('is_current', true),
          supabase.from('loans').select('id,principal_amount,total_interest,total_principal_paid,total_interest_paid,outstanding_balance,loan_status'),
          supabase.from('loan_repayment_schedules').select('id,due_date,status,total_installment,paid_amount'),
        ])

        if (customers.error || applications.error || followups.error || documents.error || loans.error || schedules.error) {
          throw customers.error || applications.error || followups.error || documents.error || loans.error || schedules.error
        }
        if (!active) return

        const customerRows = customers.data || []
        const appRows = (applications.data || []) as { id: string; application_status: string; requested_amount?: number }[]
        const followRows = followups.data || []
        const docRows = documents.data || []
        const loanRows = loans.data || []
        const scheduleRows = schedules.data || []
        const now = new Date()
        const today = getLocalDateISO(now)

        const totalAmount = appRows.reduce((sum, a) => sum + (Number(a.requested_amount) || 0), 0)
        const approvedCount = appRows.filter(a => a.application_status === 'Approved').length
        const totalApps = appRows.length
        const approvalRate = totalApps > 0 ? `${Math.round((approvedCount / totalApps) * 100)}%` : '0%'
        const avgAmount = totalApps > 0 ? Math.round(totalAmount / totalApps) : 0

        const dashboardKpis: Record<string, string | number> = {
          'Total Customers': customerRows.length,
          'Active Applications': appRows.filter(a => !['Approved', 'Rejected', 'Closed'].includes(a.application_status)).length,
          'Total Finance Requested': `₹ ${totalAmount.toLocaleString('en-IN')}`,
          'Avg. Application Value': `₹ ${avgAmount.toLocaleString('en-IN')}`,
          'Approval Rate': approvalRate,
          'Pending Documents': docRows.filter(d => d.verification_status === 'Pending Verification').length,
          'Active Loans': loanRows.filter(l => l.loan_status === 'Active' || l.loan_status === 'Overdue').length,
          'Total Principal Disbursed': `₹ ${loanRows.reduce((sum, l) => sum + Number(l.principal_amount || 0), 0).toLocaleString('en-IN')}`,
          'Interest Expected': `₹ ${loanRows.reduce((sum, l) => sum + Number(l.total_interest || 0), 0).toLocaleString('en-IN')}`,
          'Repayments Collected': `₹ ${loanRows.reduce((sum, l) => sum + Number(l.total_principal_paid || 0) + Number(l.total_interest_paid || 0), 0).toLocaleString('en-IN')}`,
          'Loan Outstanding': `₹ ${loanRows.reduce((sum, l) => sum + Number(l.outstanding_balance || 0), 0).toLocaleString('en-IN')}`,
          'Overdue Instalments': scheduleRows.filter(s => s.status !== 'Paid' && s.due_date < today).length,
        }
        if (profile?.role !== 'Document Reviewer') {
          dashboardKpis["Today's Follow-ups"] = followRows.filter(f => f.follow_up_date === today).length
          dashboardKpis['Overdue Follow-ups'] = followRows.filter(f => !f.is_completed && f.follow_up_date < today).length
        }
        setKpis(dashboardKpis)
        if (profile?.role === 'Document Reviewer' && docRows.length > 0 && customerRows.length === 0) {
          setAccessWarning('Your assigned documents are visible, but linked customer, application, and loan records are not. Apply database migration 202611300012_document_reviewer_related_read_access.sql to the Supabase project, then refresh.')
        }

        const countBy = (rows: { application_status?: string; verification_status?: string }[], key: 'application_status' | 'verification_status') => {
          const map = new Map<string, number>()
          rows.forEach(row => {
            const value = row[key] || 'Unknown'
            map.set(value, (map.get(value) || 0) + 1)
          })
          return [...map].map(([name, value]) => ({ name, value }))
        }

        setAppStatus(countBy(appRows, 'application_status'))
        setDocStatus(countBy(docRows, 'verification_status'))

        const months = new Map<string, number>()
        customerRows.forEach(c => {
          const month = (c.created_at || '').slice(0, 7) || 'Unknown'
          months.set(month, (months.get(month) || 0) + 1)
        })
        setRegistrations([...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, value })))
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Unable to load dashboard')
      } finally {
        if (active) setLoading(false)
      }
    }
    const refresh = () => { void loadDashboard() }
    refresh()
    window.addEventListener('finance_crm_data_changed', refresh)
    return () => {
      active = false
      window.removeEventListener('finance_crm_data_changed', refresh)
    }
  }, [profile?.department, profile?.role])

  useEffect(() => {
    let active = true
    const loadFinanceOperationsMetrics = async () => {
      if (!isSupabaseConfigured) {
        setFinanceMetricsLoading(false)
        return
      }
      setFinanceMetricsLoading(true)
      setFinanceMetricsError('')
      try {
        const metrics = await getDepartmentMetrics('Finance Operations')
        if (active) setFinanceOperationsMetrics(metrics)
      } catch (loadError) {
        if (active) {
          setFinanceMetricsError(
            loadError instanceof Error ? loadError.message : 'Unable to load Finance Operations metrics'
          )
        }
      } finally {
        if (active) setFinanceMetricsLoading(false)
      }
    }

    const refresh = () => { void loadFinanceOperationsMetrics() }
    refresh()
    window.addEventListener('finance_crm_data_changed', refresh)
    return () => {
      active = false
      window.removeEventListener('finance_crm_data_changed', refresh)
    }
  }, [])

  const getKpiIcon = (label: string) => {
    switch (label) {
      case 'Total Customers':
        return <Users className="text-teal-600" size={22} />
      case 'Total Finance Requested':
      case 'Avg. Application Value':
        return <IndianRupee className="text-blue-600" size={22} />
      case 'Approval Rate':
        return <CheckCircle2 className="text-emerald-600" size={22} />
      case "Today's Follow-ups":
      case 'Overdue Follow-ups':
        return <Calendar className="text-amber-600" size={22} />
      case 'Pending Documents':
        return <FileText className="text-purple-600" size={22} />
      case 'Active Loans':
      case 'Total Principal Disbursed':
      case 'Interest Expected':
      case 'Repayments Collected':
      case 'Loan Outstanding':
        return <IndianRupee className="text-teal-600" size={22} />
      default:
        return <Clock className="text-slate-600" size={22} />
    }
  }

  return (
    <>
      <PageHeader
        title={isFinanceOperationsViewer ? 'Finance Operations Dashboard' : 'Dashboard'}
        description={isFinanceOperationsViewer
          ? 'Loan servicing, finance applications, and repayment performance'
          : 'Executive summary and real-time CRM performance'}
      />
      {!isSupabaseConfigured ? (
        <SetupNotice />
      ) : (
        <>
          {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {accessWarning && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{accessWarning}</div>}

          {loading ? (
            <div className="py-12 text-center text-slate-400">Loading performance metrics...</div>
          ) : (
            <>
              <section className="mb-6 rounded-xl border border-teal-200 bg-teal-50/40 p-5" aria-label="Finance Operations metrics">
                <div className="mb-4">
                  <h2 className="text-lg font-semibold text-slate-900">Finance Operations dashboard</h2>
                  <p className="mt-1 text-sm text-slate-600">The same loan and repayment metrics shown in the Finance Operations employee portal.</p>
                </div>
                {financeMetricsError && (
                  <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {financeMetricsError}
                  </div>
                )}
                {financeMetricsLoading ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
                    Loading Finance Operations metrics...
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {financeOperationsMetrics.map((metric, index) => (
                      <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{metric.label}</p>
                        <p className="mt-2 text-2xl font-bold text-slate-900">{metric.value.toLocaleString()}</p>
                        <span className={`mt-3 inline-flex rounded-md p-1.5 ${index % 2 === 0 ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'}`}>
                          <IndianRupee size={16} />
                        </span>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(kpis)
                  .filter(([label]) => !isFinanceOperationsViewer || financeOperationsKpiLabels.has(label))
                  .map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow transition">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</div>
                      <div className="rounded-lg bg-slate-50 p-2">{getKpiIcon(label)}</div>
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
                  </div>
                  ))}
              </div>

              <div className={isFinanceOperationsViewer ? 'grid gap-5' : 'grid gap-5 xl:grid-cols-2'}>
                {!isFinanceOperationsViewer && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-4 font-semibold text-slate-800">Monthly Customer Acquisition</h2>
                  <div className="h-72">
                    <ResponsiveContainer>
                      <BarChart data={registrations}>
                        <XAxis dataKey="month" stroke="#94a3b8" />
                        <YAxis allowDecimals={false} stroke="#94a3b8" />
                        <Tooltip />
                        <Bar dataKey="value" fill="#0f766e" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-4 font-semibold text-slate-800">Finance Application Pipeline</h2>
                  <div className="h-72">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={appStatus} dataKey="value" nameKey="name" outerRadius={95} label>
                          {appStatus.map((_, i) => (
                            <Cell key={i} fill={colors[i % colors.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {!isFinanceOperationsViewer && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
                  <h2 className="mb-4 font-semibold text-slate-800">Document Verification Status</h2>
                  <div className="h-72">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={docStatus} dataKey="value" nameKey="name" outerRadius={95} label>
                          {docStatus.map((_, i) => (
                            <Cell key={i} fill={colors[i % colors.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}
