import { supabase } from './supabase'
import type { Loan, RepaymentSchedule, LoanRepayment } from '../types/database'
import { getLocalDateISO, type InstallmentScheduleItem } from '../utils/financeCalculations'

export type OverdueInstallment = Pick<
  RepaymentSchedule,
  'id' | 'loan_id' | 'customer_id' | 'installment_number' | 'due_date' | 'total_installment' | 'paid_amount'
> & Pick<Loan, 'loan_code'>

export async function listLoans(includeEmployeeDetails = true) {
  if (!supabase) throw new Error('Supabase is not configured')
  const result = includeEmployeeDetails
    ? await supabase
        .from('loans')
        .select('*, customers(full_name, customer_code, mobile_number), employees(full_name, email)')
        .order('created_at', { ascending: false })
    : await supabase
        .from('loans')
        .select('*, customers(full_name, customer_code, mobile_number)')
        .order('created_at', { ascending: false })
  if (result.error) throw result.error
  return result.data as Loan[]
}

export async function listOverdueInstallments(today = getLocalDateISO()) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('loan_repayment_schedules')
    .select('id,loan_id,customer_id,installment_number,due_date,total_installment,paid_amount')
    .lt('due_date', today)
    .neq('status', 'Paid')
    .order('due_date', { ascending: true })
    .order('installment_number', { ascending: true })
  if (error) throw error

  const unpaidSchedules = ((data || []) as OverdueInstallment[])
    .filter((schedule) => Number(schedule.paid_amount) < Number(schedule.total_installment))
  if (unpaidSchedules.length === 0) return []

  const loanIds = [...new Set(unpaidSchedules.map((schedule) => schedule.loan_id))]
  const { data: loans, error: loansError } = await supabase
    .from('loans')
    .select('id,loan_code,loan_status')
    .in('id', loanIds)
  if (loansError) throw loansError

  const openLoanById = new Map((loans || [])
    .filter((loan) => loan.loan_status !== 'Closed')
    .map((loan) => [loan.id, loan]))
  return unpaidSchedules.flatMap((schedule) => {
    const loan = openLoanById.get(schedule.loan_id)
    return loan ? [{ ...schedule, loan_code: loan.loan_code }] : []
  })
}

export async function getLoanDetails(loanId: string, includeEmployeeDetails = true) {
  if (!supabase) throw new Error('Supabase is not configured')
  const loanQuery = includeEmployeeDetails
    ? supabase
        .from('loans')
        .select('*, customers(full_name, customer_code, mobile_number), employees(full_name, email)')
        .eq('id', loanId)
        .single()
    : supabase
        .from('loans')
        .select('*, customers(full_name, customer_code, mobile_number)')
        .eq('id', loanId)
        .single()
  const [loanRes, schedulesRes, repaymentsRes] = await Promise.all([
    loanQuery,
    supabase
      .from('loan_repayment_schedules')
      .select('*')
      .eq('loan_id', loanId)
      .order('installment_number', { ascending: true }),
    supabase
      .from('loan_repayments')
      .select('*')
      .eq('loan_id', loanId)
      .order('payment_date', { ascending: false }),
  ])

  if (loanRes.error) throw loanRes.error
  if (schedulesRes.error) throw schedulesRes.error
  if (repaymentsRes.error) throw repaymentsRes.error

  return {
    loan: loanRes.data as Loan,
    schedules: (schedulesRes.data || []) as RepaymentSchedule[],
    repayments: (repaymentsRes.data || []) as LoanRepayment[],
  }
}

export async function createLoan(
  loanData: {
    customer_id: string
    application_id?: string | null
    assigned_employee_id?: string | null
    principal_amount: number
    interest_rate: number
    interest_type: 'Reducing Balance' | 'Flat'
    tenure_months: number
    emi_amount: number
    total_interest: number
    total_repayable: number
    disbursement_date: string
    first_emi_date: string
    maturity_date: string
    remarks?: string | null
  },
  scheduleItems: InstallmentScheduleItem[]
) {
  if (!supabase) throw new Error('Supabase is not configured')

  if (!Array.isArray(scheduleItems) || scheduleItems.length !== loanData.tenure_months) {
    throw new Error('The repayment schedule must contain exactly one installment for every loan month.')
  }
  const sumPrincipal = roundMoney(scheduleItems.reduce((sum, item) => sum + item.principal_amount, 0))
  const sumInterest = roundMoney(scheduleItems.reduce((sum, item) => sum + item.interest_amount, 0))
  if (sumPrincipal !== roundMoney(loanData.principal_amount)) {
    throw new Error('The schedule principal total does not match the loan principal.')
  }
  if (sumInterest !== roundMoney(loanData.total_interest)) {
    throw new Error('The schedule interest total does not match the loan interest.')
  }

  const { data: loanId, error: createError } = await supabase.rpc('finance_crm_create_loan_with_schedule', {
    p_loan: {
      ...loanData,
      outstanding_balance: roundMoney(loanData.total_repayable),
      total_principal_paid: 0,
      total_interest_paid: 0,
      loan_status: 'Active',
    },
    p_schedule: scheduleItems.map((item) => ({
      installment_number: item.installment_number,
      due_date: item.due_date,
      opening_balance: item.opening_balance,
      principal_amount: item.principal_amount,
      interest_amount: item.interest_amount,
      total_installment: item.total_installment,
      closing_balance: item.closing_balance,
    })),
  })
  if (createError) throw new Error(createError.message)

  const { data: newLoan, error: fetchError } = await supabase
    .from('loans')
    .select('*')
    .eq('id', loanId)
    .single()
  if (fetchError) throw fetchError

  // 4. Notify app
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed'))
  }

  return newLoan as Loan
}

export async function recordLoanRepayment(input: {
  loan_id: string
  schedule_id?: string | null
  customer_id: string
  payment_date: string
  amount_paid: number
  principal_portion: number
  interest_portion: number
  payment_method: 'Cash' | 'Bank Transfer (NEFT/RTGS)' | 'UPI' | 'Cheque' | 'Demand Draft'
  reference_number?: string | null
  notes?: string | null
}) {
  if (!supabase) throw new Error('Supabase is not configured')

  const amount = roundMoney(input.amount_paid)
  const principal = roundMoney(input.principal_portion)
  const interest = roundMoney(input.interest_portion)
  if (amount <= 0) throw new Error('Repayment amount must be greater than zero.')
  if (principal < 0 || interest < 0) throw new Error('Principal and interest portions cannot be negative.')
  if (roundMoney(principal + interest) !== amount) {
    throw new Error('Principal portion plus interest portion must equal the amount paid.')
  }

  // A single PostgreSQL function performs the ledger insert and balance updates
  // in one transaction, preventing partially-written repayment records.
  const { data: repaymentId, error } = await supabase.rpc('finance_crm_record_loan_repayment', {
    p_loan_id: input.loan_id,
    p_schedule_id: input.schedule_id || null,
    p_customer_id: input.customer_id,
    p_payment_date: input.payment_date,
    p_amount_paid: amount,
    p_principal_portion: principal,
    p_interest_portion: interest,
    p_payment_method: input.payment_method,
    p_reference_number: input.reference_number || null,
    p_notes: input.notes || null,
  })
  if (error) throw error

  const { data: repayment, error: fetchError } = await supabase
    .from('loan_repayments')
    .select('*')
    .eq('id', repaymentId)
    .single()
  if (fetchError) throw fetchError

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_crm_data_changed'))
  }
  return repayment as LoanRepayment
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export async function listAllRepayments() {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('loan_repayments')
    .select('*, customers(full_name, customer_code)')
    .order('payment_date', { ascending: false })
  if (error) throw error
  return data as LoanRepayment[]
}
