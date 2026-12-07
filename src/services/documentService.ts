import { supabase } from './supabase'
import type { Customer, CustomerDocument, DocumentVerificationHistory } from '../types/database'

export const requiredCustomerDocumentTypes = [
  'Aadhaar Card',
  'PAN Card',
] as const

export const additionalCustomerDocumentTypes = [
  'Passport',
  'Voter ID',
  'Driving Licence',
  'Address Proof',
  'Employment Proof',
  'Business Proof',
  'Bank Statement',
  'Salary Slip',
  'Other Supporting Documents',
] as const

export const verificationStatuses = [
  'Pending Verification',
  'Under Review',
  'Verified',
  'Rejected',
  'Resubmission Required',
] as const

export type VerificationStatus = typeof verificationStatuses[number]

type CustomerDocumentType =
  | typeof requiredCustomerDocumentTypes[number]
  | typeof additionalCustomerDocumentTypes[number]

export type CustomerDocumentUpload = {
  documentType: CustomerDocumentType
  file: File
  expiryDate?: string | null
}

export type ReviewerCustomer = Pick<
  Customer,
  'id' | 'customer_code' | 'full_name' | 'mobile_number' | 'email' | 'address' | 'city' | 'state' | 'pin_code' | 'created_at'
>

export type ActiveDocumentReviewer = {
  auth_user_id: string
  full_name: string
  employee_code: string | null
}

function validateDocumentFile(file: File) {
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
    throw new Error('Only PDF, JPG and PNG files are allowed.')
  }
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Files must be between 1 byte and 10 MB.')
  }
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'Unable to upload customer documents.'
}

export async function listDocuments(assignedReviewerOnly = false) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('customer_documents')
    .select('*, customers(full_name,customer_code)')
    .is('deleted_at', null)
    .eq('is_current', true)
    .order('upload_date', { ascending: false })
  if (error) throw error
  if (!assignedReviewerOnly) return data as CustomerDocument[]

  const { data: reviewerCustomers, error: reviewerCustomersError } = await supabase
    .rpc('finance_crm_list_reviewer_document_customers')
  if (reviewerCustomersError) throw new Error(reviewerCustomersError.message)
  const reviewerCustomerRows = (reviewerCustomers || []) as Array<{
    customer_id: string
    full_name: string
    customer_code: string
  }>
  const customerById = new Map<string, Pick<Customer, 'full_name' | 'customer_code'>>(
    reviewerCustomerRows.map((customer) => [
      customer.customer_id,
      { full_name: customer.full_name, customer_code: customer.customer_code },
    ])
  )
  return (data as CustomerDocument[]).map((document) => ({
    ...document,
    customers: customerById.get(document.customer_id),
  }))
}

export async function listActiveDocumentReviewers() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.rpc('finance_crm_list_active_document_reviewers')
  if (error) throw new Error(error.message)
  return (data || []) as ActiveDocumentReviewer[]
}

export async function listReviewerCustomers() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('customers')
    .select('id,customer_code,full_name,mobile_number,email,address,city,state,pin_code,created_at')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as ReviewerCustomer[]
}

export async function listVerificationHistory(limit = 100) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('document_verification_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data || []) as DocumentVerificationHistory[]
}

export async function uploadCustomerDocuments(input: {
  customerId: string
  documents: CustomerDocumentUpload[]
  reviewerUserId: string
}) {
  if (!supabase) throw new Error('Supabase is not configured')
  if (!input.customerId) throw new Error('Select a customer before uploading documents.')
  if (!input.reviewerUserId) throw new Error('Assign a document reviewer before uploading.')
  const documentTypes = input.documents.map(({ documentType }) => documentType)
  const hasAllRequiredTypes = requiredCustomerDocumentTypes.every(
    (documentType) => documentTypes.filter((value) => value === documentType).length === 1
  )
  const hasOnlySupportedTypes = documentTypes.every(
    (documentType) => [...requiredCustomerDocumentTypes, ...additionalCustomerDocumentTypes].includes(documentType)
  )
  if (!hasAllRequiredTypes || !hasOnlySupportedTypes || documentTypes.length > requiredCustomerDocumentTypes.length + 1) {
    throw new Error('Choose a file for each document before uploading.')
  }
  input.documents.forEach(({ file }) => validateDocumentFile(file))

  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw new Error(userError.message)
  if (!userData.user) throw new Error('Sign in before uploading customer documents.')

  const records = input.documents.map((document) => {
    const path = `customers/${input.customerId}/${crypto.randomUUID()}-${document.file.name}`
    return {
      customer_id: input.customerId,
      document_type: document.documentType,
      original_filename: document.file.name,
      storage_path: path,
      mime_type: document.file.type,
      file_size: document.file.size,
      uploaded_by: userData.user.id,
      reviewer_user_id: input.reviewerUserId,
      expiry_date: document.expiryDate || null,
      is_current: false,
    }
  })

  const { data: stagedDocuments, error: insertError } = await supabase
    .from('customer_documents')
    .insert(records)
    .select('id,storage_path')
  if (insertError) throw new Error(insertError.message)
  if (!stagedDocuments || stagedDocuments.length !== records.length) {
    throw new Error('The document records could not be prepared for upload.')
  }

  try {
    for (let index = 0; index < input.documents.length; index += 1) {
      const document = input.documents[index]
      const path = records[index].storage_path
      const upload = await supabase.storage.from('customer-documents').upload(path, document.file, {
        contentType: document.file.type,
        upsert: false,
      })
      if (upload.error) throw upload.error
    }

    const documentIds = stagedDocuments.map((document) => document.id)
    const { data, error } = await supabase
      .from('customer_documents')
      .update({ is_current: true })
      .in('id', documentIds)
      .select()
    if (error) throw error
    if (!data || data.length !== records.length) {
      throw new Error('The uploaded documents could not be finalized.')
    }
    return data as CustomerDocument[]
  } catch (error) {
    const cleanupErrors: string[] = []
    const paths = stagedDocuments.map((document) => document.storage_path)
    const { error: storageCleanupError } = await supabase.storage.from('customer-documents').remove(paths)
    if (storageCleanupError) cleanupErrors.push(storageCleanupError.message)

    const { data: retiredDocuments, error: retireError } = await supabase
      .from('customer_documents')
      .update({ deleted_at: new Date().toISOString(), is_current: false })
      .in('id', stagedDocuments.map((document) => document.id))
      .is('deleted_at', null)
      .select('id')
    if (retireError) cleanupErrors.push(retireError.message)
    else if (!retiredDocuments || retiredDocuments.length !== records.length) {
      cleanupErrors.push('Some staged document records could not be retired.')
    }

    if (cleanupErrors.length > 0) {
      throw new Error(`${getErrorMessage(error)} Cleanup failed: ${cleanupErrors.join('; ')}`)
    }
    throw new Error(getErrorMessage(error))
  }
}

export async function getSignedDocumentUrl(document: CustomerDocument, expiresIn = 300) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase.storage
    .from('customer-documents')
    .createSignedUrl(document.storage_path, expiresIn)
  if (error) throw error
  return data.signedUrl
}

export async function verifyDocument(documentId: string, status: VerificationStatus, reason = '', notes = '') {
  if (!supabase) throw new Error('Supabase is not configured')
  if ((status === 'Rejected' || status === 'Resubmission Required') && !reason.trim()) {
    throw new Error('A reason is required when rejecting or requesting re-upload.')
  }
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw new Error(userError.message)
  if (!userData.user) throw new Error('Sign in before reviewing documents.')
  const { data: document, error } = await supabase
    .from('customer_documents')
    .update({
      verification_status: status,
      rejection_reason: status === 'Rejected' || status === 'Resubmission Required' ? reason : null,
      review_notes: notes,
      verification_date: new Date().toISOString(),
      verified_by: userData.user.id,
    })
    .eq('id', documentId)
    .select()
    .single()
  if (error) throw new Error(error.message)

  const updatedDocument = document as CustomerDocument
  if (updatedDocument.verification_status !== status) {
    throw new Error(`The document remained ${updatedDocument.verification_status} instead of changing to ${status}.`)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed'))
  }
  return updatedDocument
}

export async function assignDocumentReviewer(document: CustomerDocument, reviewerUserId: string) {
  if (!supabase) throw new Error('Supabase is not configured')
  if (!reviewerUserId) throw new Error('Select an active Document Reviewer.')
  if (document.reviewer_user_id === reviewerUserId) return document

  const { data, error } = await supabase
    .from('customer_documents')
    .update({
      reviewer_user_id: reviewerUserId,
      verification_status: 'Pending Verification',
      verified_by: null,
      verification_date: null,
      rejection_reason: null,
      review_notes: null,
    })
    .eq('id', document.id)
    .is('deleted_at', null)
    .eq('is_current', true)
    .select()
    .single()
  if (error) throw new Error(error.message)
  return data as CustomerDocument
}

export async function deleteDocument(document: CustomerDocument) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data: accessibleDocument, error: accessError } = await supabase
    .from('customer_documents')
    .select('id')
    .eq('id', document.id)
    .is('deleted_at', null)
    .maybeSingle()
  if (accessError) throw accessError
  if (!accessibleDocument) throw new Error('This document is unavailable or you do not have permission to retire it.')

  const { error } = await supabase
    .from('customer_documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', document.id)
    .is('deleted_at', null)
  if (error) throw error

  const { error: storageError } = await supabase.storage.from('customer-documents').remove([document.storage_path])
  if (storageError) {
    throw new Error(`The document was retired and is no longer accessible, but its private storage file could not be removed: ${storageError.message}`)
  }
}

export async function replaceDocument(
  document: CustomerDocument,
  file: File,
  reviewerUserId: string,
  expiryDate: string | null = document.expiry_date
) {
  if (!supabase) throw new Error('Supabase is not configured')
  validateDocumentFile(file)
  if (!reviewerUserId) throw new Error('Assign a document reviewer before replacing this file.')
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw new Error(userError.message)
  if (!userData.user) throw new Error('Sign in before replacing documents.')

  const path = `customers/${document.customer_id}/${crypto.randomUUID()}-${file.name}`
  const { data: stagedReplacement, error: insertError } = await supabase.from('customer_documents').insert({
    customer_id: document.customer_id,
    application_id: document.application_id,
    document_type: document.document_type,
    original_filename: file.name,
    storage_path: path,
    mime_type: file.type,
    file_size: file.size,
    uploaded_by: userData.user.id,
    reviewer_user_id: reviewerUserId,
    expiry_date: expiryDate || null,
    version: document.version + 1,
    is_current: false,
  }).select('id').single()
  if (insertError) throw new Error(insertError.message)
  if (!stagedReplacement) throw new Error('The replacement document could not be prepared for upload.')

  let previousDocumentRetired = false
  try {
    const upload = await supabase.storage.from('customer-documents').upload(path, file, {
      contentType: file.type,
      upsert: false,
    })
    if (upload.error) throw new Error(upload.error.message)

    const { data: replacement, error: activateError } = await supabase
      .from('customer_documents')
      .update({ is_current: true })
      .eq('id', stagedReplacement.id)
      .select()
      .single()
    if (activateError) throw new Error(activateError.message)

    const { error: retirePreviousError } = await supabase
      .from('customer_documents')
      .update({ is_current: false, replaced_by: replacement.id })
      .eq('id', document.id)
    if (retirePreviousError) throw new Error(retirePreviousError.message)
    previousDocumentRetired = true
    return replacement as CustomerDocument
  } catch (error) {
    const cleanupErrors: string[] = []
    const { error: storageCleanupError } = await supabase.storage.from('customer-documents').remove([path])
    if (storageCleanupError) cleanupErrors.push(storageCleanupError.message)
    const { error: retireError } = await supabase
      .from('customer_documents')
      .update({ deleted_at: new Date().toISOString(), is_current: false })
      .eq('id', stagedReplacement.id)
      .is('deleted_at', null)
    if (retireError) cleanupErrors.push(retireError.message)
    if (previousDocumentRetired) {
      const { error: restoreError } = await supabase
        .from('customer_documents')
        .update({ is_current: true, replaced_by: null })
        .eq('id', document.id)
      if (restoreError) cleanupErrors.push(restoreError.message)
    }
    if (cleanupErrors.length > 0) {
      throw new Error(`${getErrorMessage(error)} Cleanup failed: ${cleanupErrors.join('; ')}`)
    }
    throw new Error(getErrorMessage(error))
  }
}
