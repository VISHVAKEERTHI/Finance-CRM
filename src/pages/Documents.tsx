import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Download, RefreshCw, Trash2, Upload, FileText, AlertTriangle, Folder, FolderOpen, ChevronDown } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import {
  assignDocumentReviewer,
  deleteDocument,
  additionalCustomerDocumentTypes,
  getSignedDocumentUrl,
  listActiveDocumentReviewers,
  listDocuments,
  replaceDocument,
  requiredCustomerDocumentTypes,
  uploadCustomerDocuments,
  verifyDocument,
  type CustomerDocumentUpload,
} from '../services/documentService'
import { listCustomers } from '../services/customerService'
import { useToast } from '../components/common/useToast'
import { useAuth } from '../contexts/useAuth'
import type { CustomerDocument, Customer } from '../types/database'
import type { ActiveDocumentReviewer } from '../services/documentService'

type RequiredDocumentType = typeof requiredCustomerDocumentTypes[number]
type AdditionalDocumentType = typeof additionalCustomerDocumentTypes[number]
const verificationDecisions = ['Verified', 'Rejected', 'Resubmission Required'] as const
type VerificationDecision = typeof verificationDecisions[number]

const emptyRequiredFiles = (): Record<RequiredDocumentType, File | null> => ({
  'Aadhaar Card': null,
  'PAN Card': null,
})

const emptyExpiryDates = (): Record<RequiredDocumentType, string> => ({
  'Aadhaar Card': '',
  'PAN Card': '',
})

export default function Documents() {
  const { addToast } = useToast()
  const { profile } = useAuth()
  const canReplaceDocuments =
    profile?.role === 'Admin'
    || profile?.role === 'Manager'
    || (
      profile?.role === 'Employee'
      && profile.department === 'Finance Operations'
      && profile.designation === 'Finance Executive'
    )
  const [rows, setRows] = useState<CustomerDocument[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [reviewers, setReviewers] = useState<ActiveDocumentReviewer[]>([])
  const [open, setOpen] = useState(false)
  const [reviewDoc, setReviewDoc] = useState<CustomerDocument | null>(null)
  const [reviewForm, setReviewForm] = useState<{
    status: VerificationDecision
    reason: string
    notes: string
  }>({
    status: 'Verified',
    reason: '',
    notes: '',
  })
  const [deleteDocTarget, setDeleteDocTarget] = useState<CustomerDocument | null>(null)
  const [assignDocTarget, setAssignDocTarget] = useState<CustomerDocument | null>(null)
  const [assignedReviewerId, setAssignedReviewerId] = useState('')
  const [replaceDocTarget, setReplaceDocTarget] = useState<CustomerDocument | null>(null)
  const [replacementFile, setReplacementFile] = useState<File | null>(null)
  const [replacementReviewerId, setReplacementReviewerId] = useState('')
  const [replacementExpiryDate, setReplacementExpiryDate] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [assigningReviewer, setAssigningReviewer] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(new Set())

  const [customerId, setCustomerId] = useState('')
  const [requiredFiles, setRequiredFiles] = useState<Record<RequiredDocumentType, File | null>>(emptyRequiredFiles)
  const [requiredExpiryDates, setRequiredExpiryDates] = useState<Record<RequiredDocumentType, string>>(emptyExpiryDates)
  const [additionalDocumentType, setAdditionalDocumentType] = useState<AdditionalDocumentType | ''>('')
  const [additionalFile, setAdditionalFile] = useState<File | null>(null)
  const [additionalExpiryDate, setAdditionalExpiryDate] = useState('')
  const [reviewerUserId, setReviewerUserId] = useState('')

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      if (profile?.role === 'Document Reviewer') {
        setRows(await listDocuments(true))
        setCustomers([])
        setReviewers([])
      } else {
        const [documents, customerRows, reviewerRows] = await Promise.all([
          listDocuments(),
          listCustomers(),
          listActiveDocumentReviewers(),
        ])
        setRows(documents)
        setCustomers(customerRows)
        setReviewers(reviewerRows)
      }
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load documents')
    } finally {
      setLoading(false)
    }
  }, [profile])

  const submitReviewerAssignment = async (e: FormEvent) => {
    e.preventDefault()
    if (!assignDocTarget || !assignedReviewerId) return
    setAssigningReviewer(true)
    try {
      await assignDocumentReviewer(assignDocTarget, assignedReviewerId)
      setAssignDocTarget(null)
      setAssignedReviewerId('')
      addToast('success', 'Document reviewer assigned')
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to assign document reviewer')
    } finally {
      setAssigningReviewer(false)
    }
  }

  useEffect(() => {
    void load()
    window.addEventListener('finance_crm_data_changed', load)
    return () => window.removeEventListener('finance_crm_data_changed', load)
  }, [load])

  useEffect(() => {
    setExpandedCustomers((current) => {
      const next = new Set(current)
      rows.forEach((row) => next.add(row.customer_id))
      return next
    })
  }, [rows])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const documents: CustomerDocumentUpload[] = []
    for (const documentType of requiredCustomerDocumentTypes) {
      const file = requiredFiles[documentType]
      if (!file) {
        addToast('error', 'Choose a file for each document before uploading.')
        return
      }
      documents.push({ documentType, file, expiryDate: requiredExpiryDates[documentType] || null })
    }
    if (additionalDocumentType) {
      if (!additionalFile) {
        addToast('error', 'Choose a file for the selected additional document.')
        return
      }
      documents.push({ documentType: additionalDocumentType, file: additionalFile, expiryDate: additionalExpiryDate || null })
    }
    setUploading(true)
    try {
      await uploadCustomerDocuments({ customerId, documents, reviewerUserId })
      resetUploadForm()
      addToast('success', 'Document uploaded successfully')
      await load()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to upload document'
      setError(msg)
      addToast('error', msg)
    } finally {
      setUploading(false)
    }
  }

  const resetUploadForm = () => {
    setOpen(false)
    setCustomerId('')
    setRequiredFiles(emptyRequiredFiles())
    setRequiredExpiryDates(emptyExpiryDates())
    setAdditionalDocumentType('')
    setAdditionalFile(null)
    setAdditionalExpiryDate('')
    setReviewerUserId('')
  }

  const openUploadForm = () => {
    setError('')
    setRequiredFiles(emptyRequiredFiles())
    setRequiredExpiryDates(emptyExpiryDates())
    setAdditionalDocumentType('')
    setAdditionalFile(null)
    setAdditionalExpiryDate('')
    setOpen(true)
  }

  const openDocument = async (row: CustomerDocument) => {
    try {
      const url = await getSignedDocumentUrl(row)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to generate secure document URL')
    }
  }

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!reviewDoc) return
    if (reviewForm.status === 'Rejected' && !reviewForm.reason.trim()) {
      addToast('error', 'A rejection reason is required.')
      return
    }
    try {
      await verifyDocument(
        reviewDoc.id,
        reviewForm.status,
        reviewForm.reason,
        reviewForm.notes
      )
      setReviewDoc(null)
      addToast('success', `Document status updated to ${reviewForm.status}`)
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to update verification status')
    }
  }

  const handleReplace = (row: CustomerDocument) => {
    setReplacementFile(null)
    setReplacementReviewerId(row.reviewer_user_id || '')
    setReplacementExpiryDate(row.expiry_date || '')
    setReplaceDocTarget(row)
  }

  const submitReplacement = async (e: FormEvent) => {
    e.preventDefault()
    if (!replaceDocTarget || !replacementFile || !replacementReviewerId) return
    setReplacing(true)
    try {
      await replaceDocument(replaceDocTarget, replacementFile, replacementReviewerId, replacementExpiryDate || null)
      setReplaceDocTarget(null)
      setReplacementFile(null)
      setReplacementReviewerId('')
      setReplacementExpiryDate('')
      addToast('success', 'Document replaced with new version')
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to replace document')
    } finally {
      setReplacing(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteDocTarget) return
    try {
      await deleteDocument(deleteDocTarget)
      setDeleteDocTarget(null)
      addToast('success', 'Document retired and removed from active list')
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to delete document')
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Verified':
        return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
      case 'Under Review':
        return 'bg-indigo-50 text-indigo-700 ring-indigo-600/20'
      case 'Rejected':
        return 'bg-rose-50 text-rose-700 ring-rose-600/20'
      case 'Resubmission Required':
        return 'bg-amber-50 text-amber-700 ring-amber-600/20'
      default:
        return 'bg-slate-100 text-slate-700 ring-slate-500/20'
    }
  }

  const customerFolders = useMemo(() => {
    const folders = new Map<string, { name: string; code: string; documents: CustomerDocument[] }>()
    rows.forEach((row) => {
      const existing = folders.get(row.customer_id)
      if (existing) {
        existing.documents.push(row)
      } else {
        folders.set(row.customer_id, {
          name: row.customers?.full_name || 'Customer',
          code: row.customers?.customer_code || row.customer_id,
          documents: [row],
        })
      }
    })
    return [...folders.entries()].sort((left, right) =>
      left[1].name.localeCompare(right[1].name) || left[1].code.localeCompare(right[1].code)
    )
  }, [rows])

  const toggleCustomerFolder = (customerId: string) => {
    setExpandedCustomers((current) => {
      const next = new Set(current)
      if (next.has(customerId)) next.delete(customerId)
      else next.add(customerId)
      return next
    })
  }

  return (
    <>
      <PageHeader
        title="Documents"
        description="Private customer KYC, verification workflow, and document audit records"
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

          {['Admin', 'Manager', 'Employee'].includes(profile?.role ?? '') && (
            <div className="mb-5 flex justify-end">
              <button
                onClick={openUploadForm}
                className="flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              >
                <Upload size={18} /> Upload documents
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-400 shadow-sm">
              Loading documents...
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
              {profile?.role === 'Document Reviewer'
                ? 'No documents are assigned to your account yet. Ask an Admin or Manager to assign documents to you.'
                : 'No documents found'}
            </div>
          ) : (
            <div className="space-y-3">
              {customerFolders.map(([customerId, folder]) => {
                const expanded = expandedCustomers.has(customerId)
                return (
                  <section key={customerId} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    <button
                      type="button"
                      onClick={() => toggleCustomerFolder(customerId)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"
                      aria-expanded={expanded}
                    >
                      <div className="flex items-center gap-3">
                        {expanded
                          ? <FolderOpen size={20} className="shrink-0 text-teal-600" />
                          : <Folder size={20} className="shrink-0 text-teal-600" />}
                        <div>
                          <div className="font-semibold text-slate-900">{folder.name}</div>
                          <div className="text-xs text-slate-500">Customer ID: {folder.code}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        {folder.documents.length} document{folder.documents.length === 1 ? '' : 's'}
                        <ChevronDown size={16} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                      </div>
                    </button>
                    {expanded && (
                      <div className="overflow-x-auto border-t border-slate-100">
                        <table className="w-full min-w-[850px] text-left text-sm">
                          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                            <tr>
                              <th className="px-4 py-3">Document Details</th>
                              <th className="px-4 py-3">Verification Status</th>
                              <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {folder.documents.map((row) => (
                              <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50/50">
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
                                    <FileText size={16} className="text-teal-600" />
                                    {row.document_type}
                                    <span className="text-[11px] text-slate-400">v{row.version}</span>
                                    {row.version > 1 && (
                                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/20">
                                        Reuploaded
                                      </span>
                                    )}
                                  </div>
                                  <div className="max-w-xs truncate text-xs text-slate-500">
                                    {row.original_filename} ({(row.file_size / 1024).toFixed(1)} KB)
                                    <span className="block text-xs text-slate-400">
                                      Reviewer: {profile?.role === 'Document Reviewer' && row.reviewer_user_id === profile.id
                                        ? 'You'
                                        : row.reviewer_user_id
                                          ? reviewers.find((reviewer) => reviewer.auth_user_id === row.reviewer_user_id)?.full_name || 'Assigned'
                                          : 'Not assigned'}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <span className={`inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${getStatusBadge(row.verification_status)}`}>
                                    {row.verification_status}
                                  </span>
                                  {row.rejection_reason && <div className="mt-1 text-xs italic text-rose-600">Reason: {row.rejection_reason}</div>}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="flex justify-end gap-1.5">
                                    <button onClick={() => openDocument(row)} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50" title="Open private document (Signed URL)">
                                      <Download size={15} />
                                    </button>
                                    {(canReplaceDocuments || (profile?.role === 'Employee' && row.uploaded_by === profile.id)) && (
                                      <button onClick={() => handleReplace(row)} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50" title="Upload replacement version">
                                        <RefreshCw size={15} />
                                      </button>
                                    )}
                                    {(profile?.role === 'Admin' || profile?.role === 'Manager' || (profile?.role === 'Employee' && row.uploaded_by === profile.id)) && (
                                      <button onClick={() => setDeleteDocTarget(row)} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50" title="Retire document">
                                        <Trash2 size={15} />
                                      </button>
                                    )}
                                    {(profile?.role === 'Admin' || profile?.role === 'Manager') && (
                                      <button
                                        onClick={() => {
                                          setAssignDocTarget(row)
                                          setAssignedReviewerId(row.reviewer_user_id || '')
                                        }}
                                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                                      >
                                        {row.reviewer_user_id ? 'Change reviewer' : 'Assign reviewer'}
                                      </button>
                                    )}
                                    {profile?.role === 'Document Reviewer' && row.reviewer_user_id === profile.id && (
                                      <button
                                        onClick={() => {
                                          setReviewDoc(row)
                                          setReviewForm({
                                            status: verificationDecisions.find((status) => status === row.verification_status) ?? 'Verified',
                                            reason: row.rejection_reason || '',
                                            notes: row.review_notes || '',
                                          })
                                        }}
                                        className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                                      >
                                        Review
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          )}

          {/* Upload Modal */}
          {open && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={submit}
                className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
              >
                <h2 className="mb-5 text-lg font-semibold text-slate-900">Upload Customer Documents</h2>
                <div className="grid gap-4">
                  <label className="text-sm font-medium text-slate-700">
                    Customer <span className="text-red-500">*</span>
                    <select
                      required
                      value={customerId}
                      onChange={(e) => {
                        setCustomerId(e.target.value)
                        setRequiredFiles(emptyRequiredFiles())
                        setRequiredExpiryDates(emptyExpiryDates())
                        setAdditionalFile(null)
                        setAdditionalExpiryDate('')
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">Select customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.customer_code})
                        </option>
                      ))}
                    </select>
                  </label>
                  {customers.length === 0 && !loading && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                      No customers are available to this account. Create a customer first, or assign the customer to this employee if you are signed in as an Employee or Manager.
                    </p>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    {requiredCustomerDocumentTypes.map((documentType) => (
                      <label key={documentType} className="text-sm font-medium text-slate-700">
                        {documentType}
                        <input
                          required
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                          onChange={(e) => setRequiredFiles((current) => ({
                            ...current,
                            [documentType]: e.target.files?.[0] ?? null,
                          }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                        />
                        <span className="mt-2 block text-xs font-normal text-slate-500">Expiry date (optional)</span>
                        <input
                          type="date"
                          value={requiredExpiryDates[documentType]}
                          onChange={(e) => setRequiredExpiryDates((current) => ({ ...current, [documentType]: e.target.value }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:border-teal-500 focus:outline-none"
                        />
                      </label>
                    ))}
                  </div>

                  <label className="text-sm font-medium text-slate-700">
                    Additional document
                    <select
                      value={additionalDocumentType}
                      onChange={(e) => {
                        setAdditionalDocumentType(
                          additionalCustomerDocumentTypes.find((value) => value === e.target.value) ?? ''
                        )
                        setAdditionalFile(null)
                        setAdditionalExpiryDate('')
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">None</option>
                      {additionalCustomerDocumentTypes.map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                    </select>
                  </label>

                  {additionalDocumentType && (
                    <label className="text-sm font-medium text-slate-700">
                      {additionalDocumentType}
                      <input
                        required
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        onChange={(e) => setAdditionalFile(e.target.files?.[0] ?? null)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                      <span className="mt-2 block text-xs font-normal text-slate-500">Expiry date (optional)</span>
                      <input
                        type="date"
                        value={additionalExpiryDate}
                        onChange={(e) => setAdditionalExpiryDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:border-teal-500 focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="text-sm font-medium text-slate-700">
                    Assign Reviewer <span className="text-red-500">*</span>
                    <select
                      required
                      value={reviewerUserId}
                      onChange={(e) => setReviewerUserId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">Select reviewer</option>
                      {reviewers.map((reviewer) => (
                          <option key={reviewer.auth_user_id} value={reviewer.auth_user_id}>
                            {reviewer.full_name} - {reviewer.employee_code ?? 'ID unavailable'}
                          </option>
                        ))}
                    </select>
                  </label>
                  {reviewers.length === 0 && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                        {loading
                          ? 'Loading active reviewers...'
                          : 'No active reviewer accounts are available. Confirm the employee and Auth profile are active, both have the Document Reviewer role, and the employee is linked to that Auth account. If you create the Auth account now, save the employee record again.'}
                    </p>
                  )}

                </div>

                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={resetUploadForm}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || loading || reviewers.length === 0}
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                  >
                    {uploading ? 'Uploading...' : 'Upload'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {assignDocTarget && (
            <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={submitReviewerAssignment}
                className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
              >
                <h2 className="mb-4 text-lg font-semibold text-slate-900">
                  Assign reviewer for {assignDocTarget.document_type}
                </h2>
                <label className="text-sm font-medium text-slate-700">
                  Document Reviewer <span className="text-red-500">*</span>
                  <select
                    required
                    value={assignedReviewerId}
                    onChange={(e) => setAssignedReviewerId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    <option value="">Select reviewer</option>
                    {reviewers.map((reviewer) => (
                        <option key={reviewer.auth_user_id} value={reviewer.auth_user_id}>
                          {reviewer.full_name} - {reviewer.employee_code ?? 'ID unavailable'}
                        </option>
                      ))}
                  </select>
                </label>
                {reviewers.length === 0 && (
                  <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                    No active reviewer accounts are available. Confirm the employee is active, has the Document Reviewer role, and has an Auth account with the same email. If you create the Auth account now, save the employee record again.
                  </p>
                )}
                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setAssignDocTarget(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={assigningReviewer || reviewers.length === 0}
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {assigningReviewer ? 'Assigning...' : 'Assign reviewer'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {replaceDocTarget && (
            <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={submitReplacement}
                className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
              >
                <h2 className="mb-4 text-lg font-semibold text-slate-900">
                  Replace {replaceDocTarget.document_type}
                </h2>
                <div className="grid gap-4">
                  <label className="text-sm font-medium text-slate-700">
                    Assign Reviewer <span className="text-red-500">*</span>
                    <select
                      required
                      value={replacementReviewerId}
                      onChange={(e) => setReplacementReviewerId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">Select reviewer</option>
                      {reviewers.map((reviewer) => (
                          <option key={reviewer.auth_user_id} value={reviewer.auth_user_id}>
                              {reviewer.full_name} - {reviewer.employee_code ?? 'ID unavailable'}
                          </option>
                        ))}
                    </select>
                  </label>
                  {reviewers.length === 0 && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                      No active reviewer accounts are available. Confirm the employee is active, has the Document Reviewer role, and has an Auth account with the same email. If you create the Auth account now, save the employee record again.
                    </p>
                  )}
                  <label className="text-sm font-medium text-slate-700">
                    File
                    <input
                      required
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      onChange={(e) => setReplacementFile(e.target.files?.[0] ?? null)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                    <span className="mt-2 block text-xs font-normal text-slate-500">Expiry date (optional)</span>
                    <input
                      type="date"
                      value={replacementExpiryDate}
                      onChange={(e) => setReplacementExpiryDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                </div>
                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setReplaceDocTarget(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={replacing || reviewers.length === 0}
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {replacing ? 'Replacing...' : 'Replace document'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Review Modal */}
          {reviewDoc && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={handleReviewSubmit}
                className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
              >
                <h3 className="text-base font-semibold text-slate-900">
                  Review Document: {reviewDoc.document_type}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  File: {reviewDoc.original_filename} (Customer:{' '}
                  {reviewDoc.customers?.full_name || 'Customer'})
                </p>

                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-medium uppercase text-slate-500">
                    Decision Status
                    <select
                      required
                      value={reviewForm.status}
                      onChange={(e) => {
                        const status = verificationDecisions.find((value) => value === e.target.value)
                        if (status) setReviewForm((current) => ({ ...current, status }))
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      {verificationDecisions.map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </label>

                  {reviewForm.status === 'Rejected' && (
                    <label className="block text-xs font-medium uppercase text-slate-500">
                      Rejection Reason <span className="text-red-500">*</span>
                      <input
                        required
                        placeholder="e.g. Blurry scan, Expired validity"
                        value={reviewForm.reason}
                        onChange={(e) =>
                          setReviewForm({ ...reviewForm, reason: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block text-xs font-medium uppercase text-slate-500">
                    Review Notes (Optional)
                    <textarea
                      rows={2}
                      placeholder="Add internal audit notes..."
                      value={reviewForm.notes}
                      onChange={(e) =>
                        setReviewForm({ ...reviewForm, notes: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewDoc(null)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    Save Verification
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Delete Confirmation Modal */}
          {deleteDocTarget && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
                <div className="flex items-center gap-3 text-rose-600">
                  <AlertTriangle size={24} />
                  <h3 className="font-semibold text-slate-900">Retire Document</h3>
                </div>
                <p className="mt-3 text-xs text-slate-600">
                  Are you sure you want to retire{' '}
                  <span className="font-semibold">{deleteDocTarget.original_filename}</span>? It
                  will be archived and its storage object removed according to retention policies.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    onClick={() => setDeleteDocTarget(null)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmDelete}
                    className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Retire Document
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}
