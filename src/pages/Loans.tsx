import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Banknote,
  Plus,
  Search,
  CreditCard,
  CheckCircle2,
  FileText,
  Clock,
  TrendingUp,
  Receipt,
  Eye,
  CheckCircle,
} from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import {
  listLoans,
  getLoanDetails,
  createLoan,
  recordLoanRepayment,
} from '../services/loanService'
import { listCustomers } from '../services/customerService'
import { listApplications } from '../services/applicationService'
import { useToast } from '../components/common/useToast'
import { useAuth } from '../contexts/useAuth'
import type { Loan, Customer, FinanceApplication, RepaymentSchedule, LoanRepayment } from '../types/database'
import {
  calculateLoanSummary,
  calculateDaysPastDue,
  getLocalDateISO,
  addMonthsToDate,
  type InterestType,
} from '../utils/financeCalculations'

export default function Loans() {
  const { addToast } = useToast()
  const { profile } = useAuth()
  const isDocumentReviewer = profile?.role === 'Document Reviewer'
  const [loans, setLoans] = useState<Loan[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [applications, setApplications] = useState<FinanceApplication[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Closed'>('All')

  // Disburse Loan Modal
  const [openDisburse, setOpenDisburse] = useState(false)
  const [savingLoan, setSavingLoan] = useState(false)
  const [loanForm, setLoanForm] = useState({
    customer_id: '',
    application_id: '',
    principal_amount: '200000',
    interest_rate: '12',
    interest_type: 'Reducing Balance' as InterestType,
    tenure_months: '24',
    disbursement_date: getLocalDateISO(),
    first_emi_date: addMonthsToDate(getLocalDateISO(), 1),
    remarks: '',
  })
  const [previewScheduleTab, setPreviewScheduleTab] = useState(false)

  // Payment Recording Modal
  const [paymentLoan, setPaymentLoan] = useState<Loan | null>(null)
  const [paymentSchedules, setPaymentSchedules] = useState<RepaymentSchedule[]>([])
  const [paymentRepayments, setPaymentRepayments] = useState<LoanRepayment[]>([])
  const [selectedScheduleId, setSelectedScheduleId] = useState('')
  const [savingPayment, setSavingPayment] = useState(false)
  const [paymentForm, setPaymentForm] = useState({
    payment_date: getLocalDateISO(),
    amount_paid: '',
    principal_portion: '',
    interest_portion: '',
    payment_method: 'Bank Transfer (NEFT/RTGS)' as 'Cash' | 'Bank Transfer (NEFT/RTGS)' | 'UPI' | 'Cheque' | 'Demand Draft',
    reference_number: '',
    notes: '',
  })

  // Loan Details & Ledger Drawer
  const [activeLedgerLoan, setActiveLedgerLoan] = useState<Loan | null>(null)
  const [activeLedgerSchedules, setActiveLedgerSchedules] = useState<RepaymentSchedule[]>([])
  const [activeLedgerRepayments, setActiveLedgerRepayments] = useState<LoanRepayment[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)

  const loadData = useCallback(async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      const [loanList, custList, appList] = await Promise.all([
        listLoans(!isDocumentReviewer),
        listCustomers(),
        listApplications(),
      ])
      setLoans(loanList)
      setCustomers(custList)
      setApplications(appList)
    } catch (e) {
      console.error('Error loading loans data:', e)
      addToast('error', e instanceof Error ? e.message : 'Unable to load loan records')
    } finally {
      setLoading(false)
    }
  }, [addToast, isDocumentReviewer])

  useEffect(() => {
    void loadData()
    const handleSync = () => void loadData()
    window.addEventListener('finance_crm_data_changed', handleSync)
    return () => window.removeEventListener('finance_crm_data_changed', handleSync)
  }, [loadData])

  // Calculations for live preview in Disburse Modal
  const previewCalc = calculateLoanSummary(
    Number(loanForm.principal_amount) || 0,
    Number(loanForm.interest_rate) || 0,
    Number(loanForm.tenure_months) || 1,
    loanForm.interest_type,
    loanForm.first_emi_date
  )

  const handleDisburseSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!loanForm.customer_id) {
      addToast('error', 'Select a customer to disburse the loan')
      return
    }
    const principal = Number(loanForm.principal_amount)
    if (isNaN(principal) || principal <= 0) {
      addToast('error', 'Enter a valid positive principal amount')
      return
    }

    setSavingLoan(true)
    try {
      await createLoan(
        {
          customer_id: loanForm.customer_id,
          application_id: loanForm.application_id || null,
          principal_amount: principal,
          interest_rate: Number(loanForm.interest_rate),
          interest_type: loanForm.interest_type,
          tenure_months: Number(loanForm.tenure_months),
          emi_amount: previewCalc.emiAmount,
          total_interest: previewCalc.totalInterest,
          total_repayable: previewCalc.totalRepayable,
          disbursement_date: loanForm.disbursement_date,
          first_emi_date: loanForm.first_emi_date,
          maturity_date: previewCalc.maturityDate,
          remarks: loanForm.remarks || null,
        },
        previewCalc.schedule
      )

      addToast('success', `Loan disbursed successfully! EMI: ₹ ${previewCalc.emiAmount.toLocaleString('en-IN')}`)
      setOpenDisburse(false)
      await loadData()
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to disburse loan')
    } finally {
      setSavingLoan(false)
    }
  }

  const openPaymentModal = async (loan: Loan) => {
    setPaymentLoan(loan)
    try {
      const details = await getLoanDetails(loan.id)
      setPaymentSchedules(details.schedules)
      setPaymentRepayments(details.repayments)

      // Auto-select the first pending or partially paid installment
      const nextPending = details.schedules.find((s) => s.status !== 'Paid')
      if (nextPending) {
        setSelectedScheduleId(nextPending.id)
        const dueAmount = Number(nextPending.total_installment) - Number(nextPending.paid_amount || 0)
        const priorForSchedule = details.repayments.filter((r) => r.schedule_id === nextPending.id)
        const principalAlreadyPaid = priorForSchedule.reduce((sum, r) => sum + Number(r.principal_portion || 0), 0)
        const interestAlreadyPaid = priorForSchedule.reduce((sum, r) => sum + Number(r.interest_portion || 0), 0)
        setPaymentForm({
          payment_date: getLocalDateISO(),
          amount_paid: String(Math.max(0, dueAmount)),
          principal_portion: String(Math.max(0, Number(nextPending.principal_amount) - principalAlreadyPaid)),
          interest_portion: String(Math.max(0, Number(nextPending.interest_amount) - interestAlreadyPaid)),
          payment_method: 'Bank Transfer (NEFT/RTGS)',
          reference_number: '',
          notes: `Installment #${nextPending.installment_number} payment`,
        })
      } else {
        setSelectedScheduleId('')
        setPaymentForm({
          payment_date: getLocalDateISO(),
          amount_paid: String(loan.emi_amount),
          principal_portion: String(loan.emi_amount),
          interest_portion: '0',
          payment_method: 'Bank Transfer (NEFT/RTGS)',
          reference_number: '',
          notes: 'Ad-hoc principal payment',
        })
      }
    } catch (err) {
      console.error(err)
      addToast('error', 'Could not load loan installment details')
    }
  }

  const handlePaymentSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!paymentLoan) return
    const amount = Number(paymentForm.amount_paid)
    const principalPortion = Number(paymentForm.principal_portion)
    const interestPortion = Number(paymentForm.interest_portion)
    if (!Number.isFinite(amount) || amount <= 0) {
      addToast('error', 'Enter a valid repayment amount')
      return
    }
    if (!Number.isFinite(principalPortion) || !Number.isFinite(interestPortion) || principalPortion < 0 || interestPortion < 0) {
      addToast('error', 'Principal and interest portions must be valid non-negative amounts')
      return
    }
    if (Math.round((principalPortion + interestPortion) * 100) !== Math.round(amount * 100)) {
      addToast('error', 'Principal and interest portions must add up to the amount paid')
      return
    }

    setSavingPayment(true)
    try {
      await recordLoanRepayment({
        loan_id: paymentLoan.id,
        schedule_id: selectedScheduleId || null,
        customer_id: paymentLoan.customer_id,
        payment_date: paymentForm.payment_date,
        amount_paid: amount,
        principal_portion: principalPortion,
        interest_portion: interestPortion,
        payment_method: paymentForm.payment_method,
        reference_number: paymentForm.reference_number || null,
        notes: paymentForm.notes || null,
      })

      addToast('success', `Repayment of ₹ ${amount.toLocaleString('en-IN')} recorded successfully!`)
      setPaymentLoan(null)
      await loadData()
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to record repayment')
    } finally {
      setSavingPayment(false)
    }
  }

  const openLedger = async (loan: Loan) => {
    setActiveLedgerLoan(loan)
    setLedgerLoading(true)
    try {
      const details = await getLoanDetails(loan.id, !isDocumentReviewer)
      setActiveLedgerSchedules(details.schedules)
      setActiveLedgerRepayments(details.repayments)
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Unable to load loan ledger')
    } finally {
      setLedgerLoading(false)
    }
  }

  // Portfolio Totals
  const totalDisbursed = loans.reduce((s, l) => s + Number(l.principal_amount || 0), 0)
  const totalExpectedInterest = loans.reduce((s, l) => s + Number(l.total_interest || 0), 0)
  const totalRepayments = loans.reduce(
    (s, l) => s + (Number(l.total_principal_paid || 0) + Number(l.total_interest_paid || 0)),
    0
  )
  const totalOutstanding = loans.reduce(
    (s, l) => s + Number(l.outstanding_balance || 0),
    0
  )
  const activeLoansCount = loans.filter((l) => l.loan_status === 'Active').length

  const filteredLoans = loans.filter((l) => {
    const matchesStatus = statusFilter === 'All' || l.loan_status === statusFilter
    const q = search.toLowerCase()
    const matchesSearch =
      !q ||
      l.loan_code.toLowerCase().includes(q) ||
      (l.customers?.full_name || '').toLowerCase().includes(q) ||
      (l.customers?.customer_code || '').toLowerCase().includes(q)
    return matchesStatus && matchesSearch
  })

  return (
    <>
      <PageHeader
        title="Loan Servicing & Repayments"
        description={isDocumentReviewer ? 'View loans and repayment records for customers linked to documents assigned to you' : 'Calculate EMI, disburse loans with amortization schedules, record manual repayments, and manage outstanding balances'}
      />

      {!isSupabaseConfigured ? (
        <SetupNotice />
      ) : (
        <>
          {/* Portfolio Metric KPI Cards */}
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Active Loans
                  </div>
                  <div className="mt-2 text-2xl font-bold text-slate-900">
                    {activeLoansCount}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      / {loans.length} total
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-teal-50 p-3 text-teal-600">
                  <CreditCard size={24} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Disbursed Principal
                  </div>
                  <div className="mt-2 text-2xl font-bold text-teal-700">
                    ₹ {totalDisbursed.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="rounded-xl bg-teal-50 p-3 text-teal-600">
                  <Banknote size={24} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Contractual Interest
                  </div>
                  <div className="mt-2 text-2xl font-bold text-indigo-700">
                    ₹ {totalExpectedInterest.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="rounded-xl bg-indigo-50 p-3 text-indigo-600">
                  <TrendingUp size={24} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Repayments Collected
                  </div>
                  <div className="mt-2 text-2xl font-bold text-emerald-700">
                    ₹ {totalRepayments.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3 text-emerald-600">
                  <TrendingUp size={24} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Outstanding Balance
                  </div>
                  <div className="mt-2 text-2xl font-bold text-amber-700">
                    ₹ {totalOutstanding.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="rounded-xl bg-amber-50 p-3 text-amber-600">
                  <Clock size={24} />
                </div>
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 items-center gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Search by loan code, customer..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
                {(['All', 'Active', 'Closed'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setStatusFilter(tab)}
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      statusFilter === tab
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {!isDocumentReviewer && (
              <button
                onClick={() => setOpenDisburse(true)}
                className="flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              >
                <Plus size={18} /> Disburse New Loan
              </button>
            )}
          </div>

          {/* Loans Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Loan Code</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Principal & Terms</th>
                  <th className="px-4 py-3">Monthly EMI</th>
                  <th className="px-4 py-3">Repaid / Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      Loading loans and repayment records...
                    </td>
                  </tr>
                ) : filteredLoans.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      {isDocumentReviewer
                        ? 'No loans are visible for customers with documents assigned to you. If an assigned customer has loans, apply migration 202611300012_document_reviewer_related_read_access.sql to the Supabase project.'
                        : <>No loan records found. Click <strong>Disburse New Loan</strong> to create one.</>}
                    </td>
                  </tr>
                ) : (
                  filteredLoans.map((l) => {
                    const repaid = Number(l.total_principal_paid || 0) + Number(l.total_interest_paid || 0)
                    const total = Number(l.total_repayable || 1)
                    const percentPaid = Math.min(100, Math.round((repaid / total) * 100))

                    return (
                      <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50/50">
                        <td className="px-4 py-3">
                          <span className="font-mono font-semibold text-teal-800">
                            {l.loan_code}
                          </span>
                          <div className="text-[11px] text-slate-400">
                            Disbursed: {l.disbursement_date}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {l.customers?.full_name || 'Customer'}
                          </div>
                          <div className="text-xs text-slate-400">
                            {l.customers?.customer_code} • {l.customers?.mobile_number}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            ₹ {Number(l.principal_amount).toLocaleString('en-IN')}
                          </div>
                          <div className="text-xs text-slate-500">
                            {l.interest_rate}% p.a. • {l.tenure_months} Mo ({l.interest_type})
                          </div>
                        </td>

                        <td className="px-4 py-3 font-semibold text-teal-700">
                          ₹ {Number(l.emi_amount).toLocaleString('en-IN')}
                          <div className="text-[10px] text-slate-400 font-normal">
                            First EMI: {l.first_emi_date}
                          </div>
                        </td>

                        <td className="px-4 py-3 max-w-xs">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-emerald-700 font-medium">
                              ₹ {repaid.toLocaleString('en-IN')}
                            </span>
                            <span className="text-slate-400 font-normal">
                              Bal: ₹ {Number(l.outstanding_balance).toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${percentPaid}%` }}
                            />
                          </div>
                          <div className="text-[10px] text-right text-slate-400 mt-0.5">
                            {percentPaid}% Repaid
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          {l.loan_status === 'Closed' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                              <CheckCircle2 size={12} className="text-slate-500" /> Closed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                              <CheckCircle size={12} className="text-emerald-600" /> Active
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            {!isDocumentReviewer && l.loan_status !== 'Closed' && (
                              <button
                                onClick={() => openPaymentModal(l)}
                                className="flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                                title="Record manual cash or bank payment"
                              >
                                <Receipt size={13} /> Collect
                              </button>
                            )}

                            <button
                              onClick={() => openLedger(l)}
                              className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              title="View full schedule & history"
                            >
                              <Eye size={13} /> Ledger
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* ================= MODAL: DISBURSE NEW LOAN ================= */}
          {openDisburse && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={handleDisburseSubmit}
                className="w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl max-h-[92vh] overflow-y-auto"
              >
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Banknote className="text-teal-600" size={22} />
                    <h2 className="text-lg font-bold text-slate-900">
                      Disburse Loan & Generate Schedule
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenDisburse(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Customer <span className="text-red-500">*</span>
                    </label>
                    <select
                      required
                      value={loanForm.customer_id}
                      onChange={(e) => {
                        const custId = e.target.value
                        const matchedApp = applications.find(
                          (a) => a.customer_id === custId && a.application_status === 'Approved'
                        )
                        setLoanForm((prev) => ({
                          ...prev,
                          customer_id: custId,
                          application_id: matchedApp?.id || prev.application_id,
                          principal_amount: matchedApp ? String(matchedApp.requested_amount) : prev.principal_amount,
                        }))
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">Select Customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.customer_code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Principal Amount (₹) <span className="text-red-500">*</span>
                    </label>
                    <input
                      required
                      type="number"
                      min={1000}
                      step={100}
                      value={loanForm.principal_amount}
                      onChange={(e) => setLoanForm({ ...loanForm, principal_amount: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Annual Interest Rate (%) <span className="text-red-500">*</span>
                    </label>
                    <input
                      required
                      type="number"
                      step={0.1}
                      min={0}
                      value={loanForm.interest_rate}
                      onChange={(e) => setLoanForm({ ...loanForm, interest_rate: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Interest Calculation Method
                    </label>
                    <select
                      value={loanForm.interest_type}
                      onChange={(e) =>
                        setLoanForm({ ...loanForm, interest_type: e.target.value as InterestType })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="Reducing Balance">Reducing Balance (Standard Banking)</option>
                      <option value="Flat">Flat Interest Rate</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Tenure (Months) <span className="text-red-500">*</span>
                    </label>
                    <input
                      required
                      type="number"
                      min={1}
                      max={360}
                      value={loanForm.tenure_months}
                      onChange={(e) => setLoanForm({ ...loanForm, tenure_months: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Disbursement Date
                    </label>
                    <input
                      type="date"
                      value={loanForm.disbursement_date}
                      onChange={(e) => setLoanForm({ ...loanForm, disbursement_date: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      First EMI Due Date
                    </label>
                    <input
                      type="date"
                      value={loanForm.first_emi_date}
                      onChange={(e) => setLoanForm({ ...loanForm, first_emi_date: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Calculation Summary Box */}
                <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-900 mb-2">
                    Live EMI & Amortization Preview
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                      <div className="text-[11px] text-slate-500">Monthly EMI</div>
                      <div className="text-lg font-bold text-teal-700">
                        ₹ {previewCalc.emiAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                      <div className="text-[11px] text-slate-500">Total Interest</div>
                      <div className="text-lg font-bold text-slate-800">
                        ₹ {previewCalc.totalInterest.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2.5 shadow-2xs">
                      <div className="text-[11px] text-slate-500">Total Payable</div>
                      <div className="text-lg font-bold text-slate-900">
                        ₹ {previewCalc.totalRepayable.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-teal-800">
                    <span>
                      Maturity Date: <strong>{previewCalc.maturityDate}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewScheduleTab(!previewScheduleTab)}
                      className="font-semibold underline hover:text-teal-950"
                    >
                      {previewScheduleTab ? 'Hide Schedule' : `Preview All ${previewCalc.schedule.length} EMIs`}
                    </button>
                  </div>

                  {previewScheduleTab && (
                    <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-teal-200 bg-white">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-slate-500 sticky top-0">
                          <tr>
                            <th className="px-2 py-1.5">#</th>
                            <th className="px-2 py-1.5">Due Date</th>
                            <th className="px-2 py-1.5">Principal</th>
                            <th className="px-2 py-1.5">Interest</th>
                            <th className="px-2 py-1.5">Total EMI</th>
                            <th className="px-2 py-1.5">Closing Bal</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewCalc.schedule.map((item) => (
                            <tr key={item.installment_number} className="border-t border-slate-100">
                              <td className="px-2 py-1 font-mono">{item.installment_number}</td>
                              <td className="px-2 py-1">{item.due_date}</td>
                              <td className="px-2 py-1">₹ {item.principal_amount}</td>
                              <td className="px-2 py-1">₹ {item.interest_amount}</td>
                              <td className="px-2 py-1 font-semibold text-teal-700">₹ {item.total_installment}</td>
                              <td className="px-2 py-1 text-slate-500">₹ {item.closing_balance}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setOpenDisburse(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingLoan}
                    className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                  >
                    {savingLoan ? 'Disbursing...' : 'Confirm Loan Disbursement'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ================= MODAL: RECORD REPAYMENT ================= */}
          {paymentLoan && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={handlePaymentSubmit}
                className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
              >
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Record Repayment Payment
                    </h3>
                    <p className="text-xs text-slate-500">
                      {paymentLoan.loan_code} • {paymentLoan.customers?.full_name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaymentLoan(null)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-3.5">
                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Select Installment (Optional)
                    </label>
                    <select
                      value={selectedScheduleId}
                      onChange={(e) => {
                        const sid = e.target.value
                        setSelectedScheduleId(sid)
                        const sched = paymentSchedules.find((s) => s.id === sid)
                        if (sched) {
                          const due = Number(sched.total_installment) - Number(sched.paid_amount || 0)
                          const prior = paymentRepayments.filter((r) => r.schedule_id === sched.id)
                          const principalPaid = prior.reduce((sum, r) => sum + Number(r.principal_portion || 0), 0)
                          const interestPaid = prior.reduce((sum, r) => sum + Number(r.interest_portion || 0), 0)
                          setPaymentForm((prev) => ({
                            ...prev,
                            amount_paid: String(Math.max(0, due)),
                            principal_portion: String(Math.max(0, Number(sched.principal_amount) - principalPaid)),
                            interest_portion: String(Math.max(0, Number(sched.interest_amount) - interestPaid)),
                          }))
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="">General Payment / Ad-hoc</option>
                      {paymentSchedules.map((s) => (
                        <option key={s.id} value={s.id}>
                          Installment #{s.installment_number} (Due: {s.due_date}) — ₹ {s.total_installment} [{s.status}]
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold uppercase text-slate-600">
                        Payment Date <span className="text-red-500">*</span>
                      </label>
                      <input
                        required
                        type="date"
                        value={paymentForm.payment_date}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, payment_date: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold uppercase text-slate-600">
                        Amount Paid (₹) <span className="text-red-500">*</span>
                      </label>
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={paymentForm.amount_paid}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, amount_paid: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none font-semibold text-emerald-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-500">
                        Principal Component (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={paymentForm.principal_portion}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, principal_portion: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-medium text-slate-500">
                        Interest Component (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={paymentForm.interest_portion}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, interest_portion: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Payment Mode
                    </label>
                    <select
                      value={paymentForm.payment_method}
                      onChange={(e) =>
                        setPaymentForm({
                          ...paymentForm,
                          payment_method: e.target.value as any,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="Bank Transfer (NEFT/RTGS)">Bank Transfer (NEFT/RTGS)</option>
                      <option value="UPI">UPI Reference</option>
                      <option value="Cash">Cash at Counter</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Demand Draft">Demand Draft</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Reference / UTR / Cheque Number
                    </label>
                    <input
                      placeholder="e.g. UTR123456789 or Cheque #004521"
                      value={paymentForm.reference_number}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, reference_number: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold uppercase text-slate-600">
                      Receipt Notes
                    </label>
                    <input
                      placeholder="Optional notes or teller remarks"
                      value={paymentForm.notes}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, notes: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentLoan(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPayment}
                    className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                  >
                    {savingPayment ? 'Saving Receipt...' : 'Record Payment Receipt'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ================= DRAWER / MODAL: LOAN LEDGER & AMORTIZATION ================= */}
          {activeLedgerLoan && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <div className="w-full max-w-4xl rounded-xl bg-white p-6 shadow-xl max-h-[92vh] flex flex-col">
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <FileText className="text-teal-600" size={20} />
                      Loan Account Ledger: {activeLedgerLoan.loan_code}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Customer: <strong>{activeLedgerLoan.customers?.full_name}</strong> (
                      {activeLedgerLoan.customers?.customer_code}) • Disbursed:{' '}
                      {activeLedgerLoan.disbursement_date}
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveLedgerLoan(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                  >
                    ✕
                  </button>
                </div>

                {/* Ledger Financial Summary Strip */}
                <div className="mb-4 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-400 block">Principal Disbursed</span>
                    <strong className="text-slate-900 text-sm">
                      ₹ {Number(activeLedgerLoan.principal_amount).toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Terms</span>
                    <strong className="text-slate-900">
                      {activeLedgerLoan.interest_rate}% ({activeLedgerLoan.interest_type})
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Total Contractual Interest</span>
                    <strong className="text-indigo-700 text-sm">
                      ₹ {Number(activeLedgerLoan.total_interest).toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Total Repayable</span>
                    <strong className="text-slate-900 text-sm">
                      ₹ {Number(activeLedgerLoan.total_repayable).toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Interest Remaining</span>
                    <strong className="text-amber-700 text-sm">
                      ₹ {Math.max(0, Number(activeLedgerLoan.total_interest) - Number(activeLedgerLoan.total_interest_paid || 0)).toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Total Repaid</span>
                    <strong className="text-emerald-700 text-sm">
                      ₹{' '}
                      {(
                        Number(activeLedgerLoan.total_principal_paid || 0) +
                        Number(activeLedgerLoan.total_interest_paid || 0)
                      ).toLocaleString('en-IN')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Outstanding Balance</span>
                    <strong className="text-amber-700 text-sm">
                      ₹ {Number(activeLedgerLoan.outstanding_balance).toLocaleString('en-IN')}
                    </strong>
                  </div>
                </div>

                {ledgerLoading ? (
                  <div className="py-12 text-center text-slate-400">Loading ledger schedule...</div>
                ) : (
                  <div className="overflow-y-auto flex-1 space-y-6">
                    {/* Amortization Schedule Table */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                        EMI Repayment Schedule ({activeLedgerSchedules.length} Installments)
                      </h4>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 uppercase">
                            <tr>
                              <th className="px-3 py-2">#</th>
                              <th className="px-3 py-2">Due Date</th>
                              <th className="px-3 py-2">Opening Bal</th>
                              <th className="px-3 py-2">Principal</th>
                              <th className="px-3 py-2">Interest</th>
                              <th className="px-3 py-2">EMI</th>
                              <th className="px-3 py-2">Paid</th>
                              <th className="px-3 py-2">DPD</th>
                              <th className="px-3 py-2">Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeLedgerSchedules.map((s) => (
                              <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50/50">
                                <td className="px-3 py-2 font-mono font-medium">{s.installment_number}</td>
                                <td className="px-3 py-2">{s.due_date}</td>
                                <td className="px-3 py-2 text-slate-500">₹ {Number(s.opening_balance).toLocaleString('en-IN')}</td>
                                <td className="px-3 py-2 font-medium">₹ {Number(s.principal_amount).toLocaleString('en-IN')}</td>
                                <td className="px-3 py-2 text-slate-500">₹ {Number(s.interest_amount).toLocaleString('en-IN')}</td>
                                <td className="px-3 py-2 font-semibold text-teal-700">₹ {Number(s.total_installment).toLocaleString('en-IN')}</td>
                                <td className="px-3 py-2">
                                  {Number(s.paid_amount) > 0 ? (
                                    <span className="font-semibold text-emerald-700">₹ {Number(s.paid_amount).toLocaleString('en-IN')}</span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-mono">
                                  {Number(s.paid_amount) >= Number(s.total_installment) ? '—' : calculateDaysPastDue(s.due_date, Number(s.paid_amount), Number(s.total_installment))}
                                </td>
                                <td className="px-3 py-2">
                                  {Number(s.paid_amount) >= Number(s.total_installment) ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                      <CheckCircle2 size={11} /> Paid
                                    </span>
                                  ) : calculateDaysPastDue(s.due_date, Number(s.paid_amount), Number(s.total_installment)) > 0 ? (
                                    <span className="inline-flex items-center rounded bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                      Overdue
                                    </span>
                                  ) : s.status === 'Partially Paid' ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                                      Partial
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                                      Pending
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Payment Receipts History */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                        Recorded Payment Receipts ({activeLedgerRepayments.length})
                      </h4>
                      {activeLedgerRepayments.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                          No payments recorded yet for this loan.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase">
                              <tr>
                                <th className="px-3 py-2">Receipt #</th>
                                <th className="px-3 py-2">Date</th>
                                <th className="px-3 py-2">Amount Paid</th>
                                <th className="px-3 py-2">Method</th>
                                <th className="px-3 py-2">Reference</th>
                                <th className="px-3 py-2">Notes</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeLedgerRepayments.map((r) => (
                                <tr key={r.id} className="border-t border-slate-100">
                                  <td className="px-3 py-2 font-mono font-semibold text-teal-800">
                                    {r.receipt_number}
                                  </td>
                                  <td className="px-3 py-2">{r.payment_date}</td>
                                  <td className="px-3 py-2 font-bold text-emerald-700">
                                    ₹ {Number(r.amount_paid).toLocaleString('en-IN')}
                                  </td>
                                  <td className="px-3 py-2">{r.payment_method}</td>
                                  <td className="px-3 py-2 font-mono text-slate-500">
                                    {r.reference_number || '—'}
                                  </td>
                                  <td className="px-3 py-2 text-slate-400">
                                    {r.notes || '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-slate-100 flex justify-end">
                  <button
                    onClick={() => setActiveLedgerLoan(null)}
                    className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Close Ledger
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
