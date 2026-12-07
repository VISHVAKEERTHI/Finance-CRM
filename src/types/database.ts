export type Customer = {
  id: string
  customer_code: string
  full_name: string
  mobile_number: string
  email: string | null
  date_of_birth: string | null
  gender: string | null
  address: string | null
  city: string | null
  state: string | null
  pin_code: string | null
  employment_type: string | null
  company_name: string | null
  finance_type: string | null
  required_finance_amount: number | null
  monthly_income: number | null
  finance_requirement: string | null
  lead_source: string | null
  assigned_employee_id: string | null
  customer_status: string
  created_at: string
  updated_at: string
}

export type FinanceApplication = {
  id: string
  application_code: string | null
  customer_id: string
  finance_type: string
  requested_amount: number
  application_date: string
  assigned_employee_id: string | null
  application_status: string
  remarks: string | null
  updated_at: string
  customers?: Pick<Customer,'full_name'|'customer_code'>
}

export type FollowUp = {
  id: string
  customer_id: string
  application_id: string | null
  assigned_employee_id: string | null
  follow_up_date: string
  follow_up_time: string
  follow_up_type: string
  contact_method: string
  follow_up_notes: string | null
  follow_up_outcome: string | null
  next_follow_up_date: string | null
  next_follow_up_time: string | null
  is_completed: boolean
  completed_at?: string | null
  created_at: string
  customers?: Pick<Customer,'full_name'|'customer_code'>
}

export type CustomerDocument = {
  id: string
  customer_id: string
  application_id: string | null
  document_type: string
  original_filename: string
  storage_path: string
  mime_type: string
  file_size: number
  uploaded_by: string | null
  upload_date: string
  verification_status: string
  reviewer_user_id: string | null
  deleted_at: string | null
  verified_by: string | null
  verification_date: string | null
  expiry_date: string | null
  rejection_reason: string | null
  review_notes: string | null
  version: number
  is_current: boolean
  customers?: Pick<Customer,'full_name'|'customer_code'>
}

export type DocumentVerificationHistory = {
  id: string
  document_id: string
  action: string
  previous_status: string | null
  new_status: string
  performed_by: string | null
  reviewer_user_id: string | null
  rejection_reason: string | null
  review_notes: string | null
  created_at: string
}

export type Employee = {
  id: string
  auth_user_id: string | null
  employee_code: string | null
  admin_code: string | null
  full_name: string
  email: string
  mobile_number: string | null
  department: string | null
  designation: string | null
  role: string
  account_status: string
  joining_date: string | null
  manager_id: string | null
}

export type ServiceTicket = {
  id: string
  ticket_number: number
  department: 'Customer Support' | 'IT / Technical'
  title: string
  description: string
  category: string
  priority: 'Low' | 'Normal' | 'High' | 'Urgent'
  status: 'New' | 'In Progress' | 'Waiting on Customer' | 'Resolved' | 'Closed'
  customer_id: string | null
  requested_by: string
  assigned_employee_id: string | null
  created_at: string
  updated_at: string
}

export type ServiceTicketComment = {
  id: string
  ticket_id: string
  author_id: string | null
  body: string
  created_at: string
}

export type ServiceTicketEvent = {
  id: string
  ticket_id: string
  action: string
  actor_id: string | null
  old_status: string | null
  new_status: string | null
  old_assigned_employee_id: string | null
  new_assigned_employee_id: string | null
  created_at: string
}

export type Loan = {
  id: string
  loan_code: string
  customer_id: string
  application_id: string | null
  assigned_employee_id: string | null
  principal_amount: number
  interest_rate: number
  interest_type: 'Reducing Balance' | 'Flat'
  tenure_months: number
  emi_amount: number
  total_interest: number
  total_repayable: number
  total_principal_paid: number
  total_interest_paid: number
  outstanding_balance: number
  disbursement_date: string
  first_emi_date: string
  maturity_date: string
  loan_status: 'Active' | 'Closed' | 'Overdue' | 'Restructured' | 'Defaulted'
  remarks: string | null
  created_at: string
  updated_at: string
  customers?: Pick<Customer, 'full_name' | 'customer_code' | 'mobile_number'>
  employees?: Pick<Employee, 'full_name' | 'email'>
}

export type RepaymentSchedule = {
  id: string
  loan_id: string
  customer_id: string
  installment_number: number
  due_date: string
  opening_balance: number
  principal_amount: number
  interest_amount: number
  total_installment: number
  closing_balance: number
  paid_amount: number
  paid_date: string | null
  status: 'Pending' | 'Paid' | 'Partially Paid' | 'Overdue'
  created_at: string
  updated_at: string
}

export type LoanRepayment = {
  id: string
  receipt_number: string
  loan_id: string
  schedule_id: string | null
  customer_id: string
  payment_date: string
  amount_paid: number
  principal_portion: number
  interest_portion: number
  payment_method: 'Cash' | 'Bank Transfer (NEFT/RTGS)' | 'UPI' | 'Cheque' | 'Demand Draft'
  reference_number: string | null
  notes: string | null
  collected_by: string | null
  created_at: string
  customers?: Pick<Customer, 'full_name' | 'customer_code'>
}
