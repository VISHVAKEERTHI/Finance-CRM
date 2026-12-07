import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, FileText, RotateCcw, Users, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import {
  listDocuments,
  listReviewerCustomers,
  listVerificationHistory,
} from '../services/documentService'
import type { CustomerDocument, DocumentVerificationHistory } from '../types/database'
import { useAuth } from '../contexts/useAuth'

const cards = [
  { label: 'Total Customers', icon: Users, tone: 'text-blue-700 bg-blue-50' },
  { label: 'Total Documents', icon: FileText, tone: 'text-slate-700 bg-slate-100' },
  { label: 'Pending Review', icon: Clock3, tone: 'text-amber-700 bg-amber-50' },
  { label: 'Under Review', icon: Clock3, tone: 'text-indigo-700 bg-indigo-50' },
  { label: 'Approved Documents', icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50' },
  { label: 'Rejected Documents', icon: XCircle, tone: 'text-rose-700 bg-rose-50' },
  { label: 'Re-upload Required', icon: RotateCcw, tone: 'text-orange-700 bg-orange-50' },
] as const

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export default function ReviewerDashboard() {
  const { profile } = useAuth()
  const [documents, setDocuments] = useState<CustomerDocument[]>([])
  const [history, setHistory] = useState<DocumentVerificationHistory[]>([])
  const [customerCount, setCustomerCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let loadedOnce = false
    const load = async () => {
      if (!isSupabaseConfigured) {
        setLoading(false)
        return
      }
      if (!loadedOnce) setLoading(true)
      setError('')
      try {
        const [documentRows, customerRows, historyRows] = await Promise.all([
          listDocuments(true),
          listReviewerCustomers(),
          listVerificationHistory(8),
        ])
        if (!active) return
        setDocuments(documentRows)
        setCustomerCount(customerRows.length)
        setHistory(historyRows)
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load reviewer dashboard')
      } finally {
        if (active) {
          setLoading(false)
          loadedOnce = true
        }
      }
    }

    void load()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 60000)
    const refreshOnVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('finance_crm_data_changed', load)
    document.addEventListener('visibilitychange', refreshOnVisible)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('finance_crm_data_changed', load)
      document.removeEventListener('visibilitychange', refreshOnVisible)
    }
  }, [])

  const counts: Record<(typeof cards)[number]['label'], number> = {
    'Total Customers': customerCount,
    'Total Documents': documents.length,
    'Pending Review': documents.filter((document) => document.verification_status === 'Pending Verification').length,
    'Under Review': documents.filter((document) => document.verification_status === 'Under Review').length,
    'Approved Documents': documents.filter((document) => document.verification_status === 'Verified').length,
    'Rejected Documents': documents.filter((document) => document.verification_status === 'Rejected').length,
    'Re-upload Required': documents.filter((document) => document.verification_status === 'Resubmission Required').length,
  }
  const documentsById = new Map(documents.map((document) => [document.id, document]))
  const recentDocuments = documents.slice(0, 5)
  const activeWorkload = documents.filter((document) =>
    document.verification_status === 'Pending Verification' || document.verification_status === 'Under Review'
  )

  if (!isSupabaseConfigured) return <SetupNotice />

  return (
    <>
      <PageHeader
        title="Reviewer Dashboard"
        description="Your assigned customer documents, verification progress, and current review workload"
      />
      {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {documents.length > 0 && customerCount === 0 && (
        <div role="alert" className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Assigned documents are available, but their customer profiles are not. Confirm that migration 202611300012_document_reviewer_related_read_access.sql has been applied to this Supabase project.
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-slate-400">Loading your review workload...</div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map(({ label, icon: Icon, tone }) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
                  <span className={`rounded-lg p-2 ${tone}`}><Icon size={20} /></span>
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900">{counts[label]}</div>
              </div>
            ))}
          </div>

          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-800">Assigned Workload</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {activeWorkload.length} document{activeWorkload.length === 1 ? '' : 's'} awaiting a final decision
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-amber-50 px-3 py-1.5 font-medium text-amber-800">
                  Pending: {counts['Pending Review']}
                </span>
                <span className="rounded-full bg-indigo-50 px-3 py-1.5 font-medium text-indigo-800">
                  In review: {counts['Under Review']}
                </span>
                <Link to="/reviewer/assignments" className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800">
                  Open assignments
                </Link>
              </div>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold text-slate-800">Recent Submissions</h2>
                <Link to="/reviewer/pending" className="text-sm font-medium text-teal-700 hover:text-teal-900">View pending</Link>
              </div>
              {recentDocuments.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No documents are currently assigned to you.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recentDocuments.map((document) => (
                    <li key={document.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-800">
                          {document.customers?.full_name || 'Customer'} · {document.document_type}
                        </div>
                        <div className="text-xs text-slate-500">
                          {document.customers?.customer_code || document.customer_id} · Submitted {formatDate(document.upload_date)}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                        {document.verification_status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold text-slate-800">Verification Activity</h2>
                <Link to="/reviewer/history" className="text-sm font-medium text-teal-700 hover:text-teal-900">Full history</Link>
              </div>
              {history.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">Verification history will appear when documents are submitted or reviewed.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {history.slice(0, 6).map((event) => {
                    const document = documentsById.get(event.document_id)
                    return (
                      <li key={event.id} className="py-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-800">
                              {event.action} · {document?.document_type || 'Document'}
                            </div>
                            <div className="text-xs text-slate-500">
                              {document?.customers?.full_name || 'Assigned customer'} · {formatDate(event.created_at)}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs text-slate-500">{event.new_status}</span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
          <p className="mt-4 text-xs text-slate-500">Signed in as {profile?.full_name} · {profile?.employee_code || 'Reviewer ID unavailable'}</p>
        </>
      )}
    </>
  )
}
