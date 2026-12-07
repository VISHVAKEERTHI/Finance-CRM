import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, FileText, Search, ShieldCheck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { useToast } from '../components/common/useToast'
import { useAuth } from '../contexts/useAuth'
import { isSupabaseConfigured } from '../services/supabase'
import {
  getSignedDocumentUrl,
  listDocuments,
  listReviewerCustomers,
  listVerificationHistory,
  verificationStatuses,
  verifyDocument,
  type ReviewerCustomer,
  type VerificationStatus,
} from '../services/documentService'
import type { CustomerDocument, DocumentVerificationHistory } from '../types/database'

export type ReviewerWorkspaceView =
  | 'pending'
  | 'assignments'
  | 'all'
  | 'customers'
  | 'reupload'
  | 'rejected'
  | 'history'
  | 'notifications'

type Props = {
  view: ReviewerWorkspaceView
}

const pageSize = 10
const statusTones: Record<string, string> = {
  'Pending Verification': 'bg-amber-50 text-amber-800 ring-amber-600/20',
  'Under Review': 'bg-indigo-50 text-indigo-800 ring-indigo-600/20',
  Verified: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  Rejected: 'bg-rose-50 text-rose-800 ring-rose-600/20',
  'Resubmission Required': 'bg-orange-50 text-orange-800 ring-orange-600/20',
}

const titles: Record<ReviewerWorkspaceView, { title: string; description: string }> = {
  pending: { title: 'Pending Documents', description: 'Documents assigned to you and waiting for an initial review' },
  assignments: { title: 'My Assignments', description: 'Your active workload: pending and in-review documents' },
  all: { title: 'All Documents', description: 'All current documents explicitly assigned to your reviewer account' },
  customers: { title: 'Customer Profiles', description: 'KYC contact profiles for customers linked to your assigned documents' },
  reupload: { title: 'Re-upload Requests', description: 'Assigned documents awaiting corrected or replacement files' },
  rejected: { title: 'Rejected Documents', description: 'Assigned documents rejected during verification, with recorded reasons' },
  history: { title: 'Verification History', description: 'Immutable submission, assignment, approval, rejection, and re-upload events' },
  notifications: { title: 'Notifications', description: 'Recent submissions and verification activity for your assignments' },
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${statusTones[status] || 'bg-slate-100 text-slate-700 ring-slate-500/20'}`}>
      {status}
    </span>
  )
}

function Pager({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (page: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
      <span>Page {page} of {pageCount}</span>
      <div className="flex gap-2">
        <button disabled={page <= 1} onClick={() => onChange(page - 1)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 disabled:opacity-40">
          <ChevronLeft size={15} /> Previous
        </button>
        <button disabled={page >= pageCount} onClick={() => onChange(page + 1)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 disabled:opacity-40">
          Next <ChevronRight size={15} />
        </button>
      </div>
    </div>
  )
}

export default function ReviewerWorkspace({ view }: Props) {
  const { profile } = useAuth()
  const { addToast } = useToast()
  const [searchParams] = useSearchParams()
  const [documents, setDocuments] = useState<CustomerDocument[]>([])
  const [customers, setCustomers] = useState<ReviewerCustomer[]>([])
  const [history, setHistory] = useState<DocumentVerificationHistory[]>([])
  const [loading, setLoading] = useState(true)
  const hasLoadedRef = useRef(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [typeFilter, setTypeFilter] = useState('All')
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest')
  const [page, setPage] = useState(1)
  const [activeDocument, setActiveDocument] = useState<CustomerDocument | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [reviewReason, setReviewReason] = useState('')
  const [reviewNotes, setReviewNotes] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return
    if (!hasLoadedRef.current) setLoading(true)
    setError('')
    try {
      const documentRows = await listDocuments(true)
      setDocuments(documentRows)
      if (view === 'customers') {
        setCustomers(await listReviewerCustomers())
      } else {
        setCustomers([])
      }
      if (view === 'history' || view === 'notifications') {
        setHistory(await listVerificationHistory(250))
      } else {
        setHistory([])
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load reviewer workspace')
    } finally {
      setLoading(false)
      hasLoadedRef.current = true
    }
  }, [view])

  useEffect(() => {
    hasLoadedRef.current = false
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
      window.clearInterval(interval)
      window.removeEventListener('finance_crm_data_changed', load)
      document.removeEventListener('visibilitychange', refreshOnVisible)
    }
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [view, search, statusFilter, typeFilter, sortOrder])

  useEffect(() => {
    setStatusFilter('All')
  }, [view])

  const documentsById = useMemo(() => new Map(documents.map((document) => [document.id, document])), [documents])
  const customerFilter = searchParams.get('customerId')
  const matchingDocuments = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return documents
      .filter((document) => {
        if (customerFilter && document.customer_id !== customerFilter) return false
        if (view === 'pending' && document.verification_status !== 'Pending Verification') return false
        if (view === 'assignments' && !['Pending Verification', 'Under Review'].includes(document.verification_status)) return false
        if (view === 'reupload' && document.verification_status !== 'Resubmission Required') return false
        if (view === 'rejected' && document.verification_status !== 'Rejected') return false
        if (['all', 'assignments'].includes(view) && statusFilter !== 'All' && document.verification_status !== statusFilter) return false
        if (typeFilter !== 'All' && document.document_type !== typeFilter) return false
        if (!needle) return true
        return [
          document.customers?.full_name,
          document.customers?.customer_code,
          document.document_type,
          document.original_filename,
          document.verification_status,
        ].some((value) => value?.toLowerCase().includes(needle))
      })
      .sort((left, right) => {
        const difference = new Date(left.upload_date).getTime() - new Date(right.upload_date).getTime()
        return sortOrder === 'newest' ? -difference : difference
      })
  }, [customerFilter, documents, search, statusFilter, typeFilter, sortOrder, view])

  const matchingCustomers = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return customers
      .filter((customer) =>
        [customer.full_name, customer.customer_code, customer.mobile_number, customer.email, customer.city, customer.state]
          .some((value) => value?.toLowerCase().includes(needle))
      )
      .sort((left, right) => {
        const difference = new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
        return sortOrder === 'newest' ? -difference : difference
      })
  }, [customers, search, sortOrder])

  const matchingHistory = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return history
      .filter((event) => {
        const document = documentsById.get(event.document_id)
        return [
          event.action,
          event.new_status,
          event.rejection_reason,
          event.review_notes,
          document?.document_type,
          document?.customers?.full_name,
          document?.customers?.customer_code,
        ].some((value) => value?.toLowerCase().includes(needle))
      })
      .sort((left, right) => {
        const difference = new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
        return sortOrder === 'newest' ? -difference : difference
      })
  }, [documentsById, history, search, sortOrder])

  const pageItems = <T,>(items: T[]) => {
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
    const currentPage = Math.min(page, pageCount)
    return {
      pageCount,
      currentPage,
      rows: items.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    }
  }
  const docPage = pageItems(matchingDocuments)
  const customerPage = pageItems(matchingCustomers)
  const historyPage = pageItems(matchingHistory)
  const documentTypeOptions = [...new Set(documents.map((document) => document.document_type))].sort()
  const selectableStatuses = view === 'assignments'
    ? verificationStatuses.filter((status) => status === 'Pending Verification' || status === 'Under Review')
    : verificationStatuses

  const openWorkspace = async (document: CustomerDocument) => {
    setActiveDocument(document)
    setPreviewUrl('')
    setPreviewError('')
    setReviewReason(document.rejection_reason || '')
    setReviewNotes(document.review_notes || '')
    setPreviewLoading(true)
    try {
      setPreviewUrl(await getSignedDocumentUrl(document, 120))
    } catch (previewLoadError) {
      setPreviewError(previewLoadError instanceof Error ? previewLoadError.message : 'Unable to load secure document preview')
    } finally {
      setPreviewLoading(false)
    }
  }

  const saveDecision = async (status: VerificationStatus) => {
    if (!activeDocument) return
    if ((status === 'Rejected' || status === 'Resubmission Required') && !reviewReason.trim()) {
      addToast('error', 'Enter a reason before rejecting or requesting a re-upload.')
      return
    }
    setSavingReview(true)
    try {
      await verifyDocument(activeDocument.id, status, reviewReason, reviewNotes)
      addToast('success', status === 'Verified' ? 'Document approved' : status === 'Rejected' ? 'Document rejected' : status === 'Resubmission Required' ? 'Re-upload requested' : 'Review started')
      setActiveDocument(null)
      await load()
    } catch (saveError) {
      addToast('error', saveError instanceof Error ? saveError.message : 'Unable to save verification decision')
    } finally {
      setSavingReview(false)
    }
  }

  const title = titles[view]
  const visibleNotifications = [
    ...documents.map((document) => ({
      id: `submission-${document.id}`,
      title: 'Assigned document submission',
      detail: `${document.customers?.full_name || 'Customer'} · ${document.document_type}`,
      createdAt: document.upload_date,
      status: document.verification_status,
      document,
    })),
    ...history.map((event) => ({
      id: `history-${event.id}`,
      title: event.action,
      detail: `${documentsById.get(event.document_id)?.customers?.full_name || 'Assigned customer'} · ${event.new_status}`,
      createdAt: event.created_at,
      status: event.new_status,
      document: documentsById.get(event.document_id),
    })),
  ].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
  const recentNotifications = visibleNotifications.filter((item) => {
    const created = new Date(item.createdAt).getTime()
    return Number.isFinite(created) && created >= Date.now() - 30 * 24 * 60 * 60 * 1000
  })

  if (!isSupabaseConfigured) return <SetupNotice />

  return (
    <>
      <PageHeader title={title.title} description={title.description} />
      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {view === 'customers' && documents.length > 0 && customers.length === 0 && (
        <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Customer profiles are not available. Apply migration 202611300012_document_reviewer_related_read_access.sql to the Supabase project.
        </div>
      )}

      {view === 'notifications' ? (
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <p className="p-8 text-center text-slate-500">Loading document notifications...</p>
          ) : recentNotifications.length === 0 ? (
            <p className="p-8 text-center text-slate-500">No recent document submissions or verification activity.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentNotifications.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800">{item.title}</div>
                    <div className="truncate text-sm text-slate-500">{item.detail} · {formatDateTime(item.createdAt)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <StatusBadge status={item.status} />
                    {item.document && <button onClick={() => void openWorkspace(item.document!)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Open notification document"><Eye size={16} /></button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : view === 'history' ? (
        <>
          <WorkspaceControls search={search} setSearch={setSearch} sortOrder={sortOrder} setSortOrder={setSortOrder} />
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-3">Action</th><th className="px-4 py-3">Customer / Document</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Reviewer ID</th><th className="px-4 py-3">Date</th></tr>
              </thead>
              <tbody>
                {loading ? <LoadingRow colSpan={5} /> : historyPage.rows.length === 0 ? <EmptyRow colSpan={5} text="No verification history is available for your assignments." /> : historyPage.rows.map((event) => {
                  const document = documentsById.get(event.document_id)
                  const actor = event.performed_by === profile?.id ? `You · ${profile?.employee_code || 'Reviewer'}` : event.performed_by ? `User ${event.performed_by.slice(0, 8)}` : 'System'
                  return (
                    <tr key={event.id} className="border-t border-slate-100 align-top">
                      <td className="px-4 py-3 font-medium text-slate-800">{event.action}<div className="mt-1 text-xs text-slate-500">{event.rejection_reason || event.review_notes || ''}</div></td>
                      <td className="px-4 py-3">{document?.customers?.full_name || 'Assigned customer'}<div className="text-xs text-slate-500">{document?.customers?.customer_code || document?.customer_id || `Document ${event.document_id.slice(0, 8)}`} · {document?.document_type || ''}</div></td>
                      <td className="px-4 py-3"><StatusBadge status={event.new_status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {actor}
                        {event.reviewer_user_id && (
                          <div className="mt-1 text-slate-500">
                            Reviewer: {event.reviewer_user_id === profile?.id ? profile.employee_code || 'You' : event.reviewer_user_id.slice(0, 8)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{formatDateTime(event.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!loading && <Pager page={historyPage.currentPage} pageCount={historyPage.pageCount} onChange={setPage} />}
          </section>
        </>
      ) : view === 'customers' ? (
        <>
          <WorkspaceControls search={search} setSearch={setSearch} sortOrder={sortOrder} setSortOrder={setSortOrder} />
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Assigned Documents</th><th className="px-4 py-3">Added</th></tr>
              </thead>
              <tbody>
                {loading ? <LoadingRow colSpan={5} /> : customerPage.rows.length === 0 ? <EmptyRow colSpan={5} text="No customer profiles are linked to your current assignments." /> : customerPage.rows.map((customer) => {
                  const count = documents.filter((document) => document.customer_id === customer.id).length
                  return (
                    <tr key={customer.id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-medium text-slate-800">{customer.full_name}<div className="text-xs text-slate-500">{customer.customer_code}</div></td>
                      <td className="px-4 py-3 text-slate-600">{customer.mobile_number}{customer.email && <div className="text-xs text-slate-500">{customer.email}</div>}</td>
                      <td className="px-4 py-3 text-slate-600">{[customer.city, customer.state].filter(Boolean).join(', ') || customer.address || '—'}</td>
                      <td className="px-4 py-3"><Link to={`/reviewer/all?customerId=${encodeURIComponent(customer.id)}`} className="font-medium text-teal-700 hover:text-teal-900">{count} document{count === 1 ? '' : 's'}</Link></td>
                      <td className="px-4 py-3 text-slate-500">{formatDate(customer.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!loading && <Pager page={customerPage.currentPage} pageCount={customerPage.pageCount} onChange={setPage} />}
          </section>
        </>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row">
            <label className="relative flex-1">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search customer, ID, document type..." className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none" />
            </label>
            {['all', 'assignments'].includes(view) && (
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="All">All statuses</option>
                {selectableStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            )}
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="All">All document types</option>
              {documentTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            <button onClick={() => setSortOrder((current) => current === 'newest' ? 'oldest' : 'newest')} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
              {sortOrder === 'newest' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
              {sortOrder === 'newest' ? 'Newest' : 'Oldest'}
            </button>
          </div>
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Document</th><th className="px-4 py-3">Uploaded / Expiry</th><th className="px-4 py-3">Assigned Reviewer</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Workspace</th></tr>
              </thead>
              <tbody>
                {loading ? <LoadingRow colSpan={6} /> : docPage.rows.length === 0 ? <EmptyRow colSpan={6} text="No assigned documents match these filters." /> : docPage.rows.map((document) => (
                  <tr key={document.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-3 font-medium text-slate-800">{document.customers?.full_name || 'Customer'}<div className="text-xs text-slate-500">{document.customers?.customer_code || document.customer_id}</div></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
                        <FileText size={15} className="text-teal-700" />
                        {document.document_type}
                        {document.version > 1 && (
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/20">
                            Reuploaded
                          </span>
                        )}
                      </div>
                      <div className="mt-1 max-w-xs truncate text-xs text-slate-500">{document.original_filename}</div>
                      <div className="text-xs text-slate-400">Version {document.version}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">Uploaded {formatDate(document.upload_date)}<div className="mt-1 text-xs text-slate-500">Expires {formatDate(document.expiry_date)}</div></td>
                    <td className="px-4 py-3 text-slate-600">You<div className="text-xs text-slate-500">{profile?.employee_code || 'Reviewer ID unavailable'}</div></td>
                    <td className="px-4 py-3"><StatusBadge status={document.verification_status} />{document.rejection_reason && <div className="mt-1 max-w-xs text-xs text-rose-700">{document.rejection_reason}</div>}</td>
                    <td className="px-4 py-3 text-right"><button onClick={() => void openWorkspace(document)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"><Eye size={14} />{['Pending Verification', 'Under Review'].includes(document.verification_status) ? 'Review' : 'View'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && <Pager page={docPage.currentPage} pageCount={docPage.pageCount} onChange={setPage} />}
          </section>
        </>
      )}

      {activeDocument && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="review-workspace-title" className="my-auto grid max-h-[95vh] w-full max-w-6xl overflow-hidden rounded-xl bg-white shadow-2xl lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
            <div className="flex min-h-[50vh] flex-col bg-slate-900">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-white">
                <div className="min-w-0 truncate text-sm font-medium">{activeDocument.original_filename}</div>
                <button onClick={() => setActiveDocument(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-200 hover:bg-white/10">Close</button>
              </div>
              <div className="grid flex-1 place-items-center overflow-auto p-3">
                {previewLoading ? <p className="text-sm text-slate-300">Loading secure preview...</p>
                  : previewError ? <p role="alert" className="text-sm text-rose-200">{previewError}</p>
                    : previewUrl && activeDocument.mime_type.startsWith('image/') ? <img src={previewUrl} alt={`${activeDocument.document_type} for ${activeDocument.customers?.full_name || 'customer'}`} className="max-h-[78vh] max-w-full object-contain" />
                      : previewUrl ? <iframe title={`Preview of ${activeDocument.document_type}`} src={`${previewUrl}#toolbar=0&navpanes=0`} className="h-[78vh] w-full rounded bg-white" />
                        : <p className="text-sm text-slate-300">Preview unavailable.</p>}
              </div>
              <p className="px-4 pb-3 text-xs text-slate-400">Private preview link expires shortly. Access is limited by document assignment and Supabase storage policies.</p>
            </div>

            <div className="overflow-y-auto p-5 sm:p-6">
              <div className="mb-5 flex items-start gap-3">
                <span className="rounded-lg bg-teal-50 p-2 text-teal-700"><ShieldCheck size={21} /></span>
                <div>
                  <h2 id="review-workspace-title" className="text-lg font-semibold text-slate-900">{activeDocument.document_type}</h2>
                  <p className="text-sm text-slate-500">{activeDocument.customers?.full_name || 'Customer'} · {activeDocument.customers?.customer_code || activeDocument.customer_id}</p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm">
                <div><dt className="text-xs text-slate-500">Uploaded</dt><dd className="mt-1 font-medium">{formatDateTime(activeDocument.upload_date)}</dd></div>
                <div><dt className="text-xs text-slate-500">Expiry</dt><dd className="mt-1 font-medium">{formatDate(activeDocument.expiry_date)}</dd></div>
                <div><dt className="text-xs text-slate-500">Assigned reviewer</dt><dd className="mt-1 font-medium">You</dd></div>
                <div><dt className="text-xs text-slate-500">Reviewer ID</dt><dd className="mt-1 font-medium">{profile?.employee_code || 'Unavailable'}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-slate-500">Verification status</dt><dd className="mt-1"><StatusBadge status={activeDocument.verification_status} /></dd></div>
              </dl>

              {activeDocument.verification_status === 'Pending Verification' && (
                <button disabled={savingReview} onClick={() => void saveDecision('Under Review')} className="mt-4 w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50">
                  {savingReview ? 'Saving...' : 'Start review'}
                </button>
              )}

              {['Pending Verification', 'Under Review'].includes(activeDocument.verification_status) ? (
                <div className="mt-5 space-y-3">
                  <label className="block text-xs font-semibold uppercase text-slate-500">
                    Rejection / re-upload reason
                    <textarea rows={2} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} placeholder="Required when rejecting or requesting a re-upload" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal normal-case text-slate-800 focus:border-teal-600 focus:outline-none" />
                  </label>
                  <label className="block text-xs font-semibold uppercase text-slate-500">
                    Verification remarks
                    <textarea rows={3} value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} placeholder="Add review observations" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal normal-case text-slate-800 focus:border-teal-600 focus:outline-none" />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <button disabled={savingReview} onClick={() => void saveDecision('Verified')} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">Approve</button>
                    <button disabled={savingReview} onClick={() => void saveDecision('Rejected')} className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50">Reject</button>
                    <button disabled={savingReview} onClick={() => void saveDecision('Resubmission Required')} className="rounded-lg bg-orange-700 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50">Request re-upload</button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 rounded-lg border border-slate-200 p-4 text-sm text-slate-600">
                  This document already has a final decision. Review actions are locked; the verification history remains available.
                  {activeDocument.rejection_reason && <p className="mt-2"><strong>Reason:</strong> {activeDocument.rejection_reason}</p>}
                  {activeDocument.review_notes && <p className="mt-2"><strong>Remarks:</strong> {activeDocument.review_notes}</p>}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  )
}

function WorkspaceControls({
  search,
  setSearch,
  sortOrder,
  setSortOrder,
}: {
  search: string
  setSearch: (value: string) => void
  sortOrder: 'newest' | 'oldest'
  setSortOrder: (value: 'newest' | 'oldest') => void
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row">
      <label className="relative flex-1">
        <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search history..." className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none" />
      </label>
      <button onClick={() => setSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">
        {sortOrder === 'newest' ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
        {sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
      </button>
    </div>
  )
}

function LoadingRow({ colSpan }: { colSpan: number }) {
  return <tr><td colSpan={colSpan} className="p-8 text-center text-slate-400">Loading assigned records...</td></tr>
}

function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return <tr><td colSpan={colSpan} className="p-8 text-center text-slate-500">{text}</td></tr>
}
