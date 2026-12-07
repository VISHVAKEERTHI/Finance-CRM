import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Plus, Clock, CheckCircle, AlertCircle, Bell, CalendarCheck, PhoneCall } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured } from '../services/supabase'
import { listFollowups, saveFollowup } from '../services/followupService'
import { listCustomers } from '../services/customerService'
import { listOverdueInstallments, type OverdueInstallment } from '../services/loanService'
import { addDaysToDateISO, calculateDaysPastDue, getLocalDateISO } from '../utils/financeCalculations'
import { useToast } from '../components/common/useToast'
import type { FollowUp, Customer } from '../types/database'

type FilterTab = 'all' | 'reminders' | 'today' | 'overdue' | 'completed'

function getTwoDaysBefore(dateStr: string): string {
  if (!dateStr) return ''
  return addDaysToDateISO(dateStr, -2)
}

function getPromisedReminderStatus(promisedDate: string | null | undefined, today: string) {
  if (!promisedDate) return null
  const twoDaysBefore = getTwoDaysBefore(promisedDate)

  if (today > promisedDate) {
    return {
      status: 'overdue',
      label: 'Promised Date Passed',
      badgeClass: 'bg-rose-100 text-rose-800 border border-rose-300 font-semibold',
      icon: <AlertCircle size={13} className="text-rose-600" />,
    }
  }
  if (today === promisedDate) {
    return {
      status: 'due_today',
      label: 'Promised Today!',
      badgeClass: 'bg-amber-100 text-amber-900 border border-amber-300 font-bold',
      icon: <Bell size={13} className="text-amber-600 animate-bounce" />,
    }
  }
  if (today >= twoDaysBefore) {
    return {
      status: 'reminder_active',
      label: '2-Day Reminder Active',
      badgeClass: 'bg-amber-50 text-amber-900 border border-amber-300 font-medium',
      icon: <Bell size={13} className="text-amber-600" />,
    }
  }
  return {
    status: 'future',
    label: `Promised: ${promisedDate}`,
    badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
    icon: <CalendarCheck size={13} className="text-slate-500" />,
  }
}

export default function Followups() {
  const { addToast } = useToast()
  const [rows, setRows] = useState<FollowUp[]>([])
  const [overdueInstallments, setOverdueInstallments] = useState<OverdueInstallment[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [open, setOpen] = useState(false)
  const [rescheduleItem, setRescheduleItem] = useState<FollowUp | null>(null)
  const [rescheduleForm, setRescheduleForm] = useState({
    date: '',
    time: '',
    next_date: '',
  })
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<FilterTab>('all')
  const [loading, setLoading] = useState(false)

  const getToday = () => getLocalDateISO()
  const getNowTime = () => new Date().toTimeString().slice(0, 5)

  const [form, setForm] = useState({
    customer_id: '',
    follow_up_date: getToday(),   // Date the call happened
    follow_up_time: getNowTime(), // Time the call happened
    follow_up_type: 'Phone Call',
    contact_method: 'Phone',
    follow_up_outcome: 'Completed',
    follow_up_notes: '',
    next_follow_up_date: '', // Customer promised commitment date
    mark_completed_now: true,
  })

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try {
      const [followups, customerList, overdueEmis] = await Promise.all([
        listFollowups(),
        listCustomers(),
        listOverdueInstallments(),
      ])
      setRows(followups)
      setCustomers(customerList)
      setOverdueInstallments(overdueEmis)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load follow-ups')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    window.addEventListener('finance_crm_data_changed', load)
    return () => window.removeEventListener('finance_crm_data_changed', load)
  }, [load])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      const isCompleted = form.mark_completed_now
      let notes = form.follow_up_notes
      if (form.next_follow_up_date) {
        const reminderDate = getTwoDaysBefore(form.next_follow_up_date)
        const tag = `[Customer Promised: ${form.next_follow_up_date} | 2-Day Reminder: ${reminderDate}]`
        if (!notes.includes(tag)) {
          notes = notes ? `${tag}\n${notes}` : tag
        }
      }

      await saveFollowup({
        customer_id: form.customer_id,
        follow_up_date: form.follow_up_date, // EXACT DATE CALL OCCURRED
        follow_up_time: form.follow_up_time, // EXACT TIME CALL OCCURRED
        follow_up_type: form.follow_up_type,
        contact_method: form.contact_method,
        follow_up_notes: notes,
        follow_up_outcome: form.follow_up_outcome,
        next_follow_up_date: form.next_follow_up_date || null, // CUSTOMER PROMISED DATE
        is_completed: isCompleted,
        completed_at: isCompleted ? new Date().toISOString() : null,
      } as Partial<FollowUp>)

      setOpen(false)
      setForm({
        customer_id: '',
        follow_up_date: getToday(),
        follow_up_time: getNowTime(),
        follow_up_type: 'Phone Call',
        contact_method: 'Phone',
        follow_up_outcome: 'Completed',
        follow_up_notes: '',
        next_follow_up_date: '',
        mark_completed_now: true,
      })

      addToast(
        'success',
        form.next_follow_up_date
          ? `Call logged for ${form.follow_up_date}. 2-day reminder set for ${getTwoDaysBefore(form.next_follow_up_date)}!`
          : 'Call logged successfully'
      )
      await load()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to save follow-up'
      setError(msg)
      addToast('error', msg)
    }
  }

  const handleRescheduleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!rescheduleItem) return
    try {
      await saveFollowup({
        id: rescheduleItem.id,
        follow_up_date: rescheduleForm.date,
        follow_up_time: rescheduleForm.time,
        next_follow_up_date: rescheduleForm.next_date || null,
      } as Partial<FollowUp>)
      setRescheduleItem(null)
      addToast('success', 'Follow-up commitment rescheduled')
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to reschedule')
    }
  }

  const completeFollowup = async (id: string) => {
    try {
      await saveFollowup({
        id,
        is_completed: true,
        completed_at: new Date().toISOString(),
        follow_up_outcome: 'Completed',
      } as Partial<FollowUp>)
      addToast('success', 'Follow-up marked as completed')
      await load()
    } catch (e) {
      addToast('error', e instanceof Error ? e.message : 'Unable to complete follow-up')
    }
  }

  const openEmiFollowup = (installment: OverdueInstallment) => {
    const outstanding = Math.max(
      Number(installment.total_installment) - Number(installment.paid_amount),
      0
    )
    setForm({
      customer_id: installment.customer_id,
      follow_up_date: getToday(),
      follow_up_time: getNowTime(),
      follow_up_type: 'Phone Call',
      contact_method: 'Phone',
      follow_up_outcome: 'Call Again',
      follow_up_notes: `Overdue EMI follow-up: installment ${installment.installment_number} was due ${installment.due_date}. Outstanding amount: ₹${outstanding.toLocaleString('en-IN')}.`,
      next_follow_up_date: '',
      mark_completed_now: true,
    })
    setOpen(true)
  }

  const today = useMemo(() => getLocalDateISO(), [])

  // Filter follow-ups
  const filteredRows = rows.filter((row) => {
    // A customer promise can be overdue even when its call record is complete.
    const isOverdue = !row.is_completed && row.follow_up_date < today
    const isToday = row.follow_up_date === today
    const promisedReminder = getPromisedReminderStatus(row.next_follow_up_date, today)
    const isReminderActive =
      promisedReminder?.status === 'reminder_active' || promisedReminder?.status === 'due_today'

    if (activeTab === 'reminders') return isReminderActive
    if (activeTab === 'overdue') return isOverdue || promisedReminder?.status === 'overdue'
    if (activeTab === 'today') return isToday
    if (activeTab === 'completed') return row.is_completed
    return true
  })

  const reminderCount = rows.filter((r) => {
    const status = getPromisedReminderStatus(r.next_follow_up_date, today)
    return status?.status === 'reminder_active' || status?.status === 'due_today'
  }).length
  const overdueFollowupCount = rows.filter(
    (row) => (!row.is_completed && row.follow_up_date < today)
      || getPromisedReminderStatus(row.next_follow_up_date, today)?.status === 'overdue'
  ).length

  return (
    <>
      <PageHeader
        title="Follow-ups & Call History"
        description="Customer call records, promised-date reminders, and a live queue of unpaid overdue EMIs"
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

          {/* Controls Bar */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Filter Tabs */}
            <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 text-xs">
              {(
                [
                  { key: 'all', label: 'All Call Records' },
                  {
                    key: 'reminders',
                    label: `2-Day Reminders ${reminderCount > 0 ? `(${reminderCount} 🔔)` : ''}`,
                  },
                  { key: 'today', label: "Today's Calls" },
                  {
                    key: 'overdue',
                    label: `Overdue Follow-ups (${overdueFollowupCount + overdueInstallments.length})`,
                  },
                  { key: 'completed', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    activeTab === tab.key
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                setForm({
                  customer_id: '',
                  follow_up_date: getToday(),
                  follow_up_time: getNowTime(),
                  follow_up_type: 'Phone Call',
                  contact_method: 'Phone',
                  follow_up_outcome: 'Completed',
                  follow_up_notes: '',
                  next_follow_up_date: '',
                  mark_completed_now: true,
                })
                setOpen(true)
              }}
              className="flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
            >
              <Plus size={18} /> Log Call / Follow-up
            </button>
          </div>

          {(activeTab === 'all' || activeTab === 'overdue') && (
            <section className="mb-5 overflow-x-auto rounded-xl border border-rose-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50 px-4 py-3">
                <h2 className="font-semibold text-rose-900">Overdue EMI Follow-ups</h2>
                <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
                  {overdueInstallments.length}
                </span>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Loan</th>
                    <th className="px-4 py-3">Installment</th>
                    <th className="px-4 py-3">Due Date</th>
                    <th className="px-4 py-3">EMI Amount</th>
                    <th className="px-4 py-3">Paid</th>
                    <th className="px-4 py-3">Outstanding</th>
                    <th className="px-4 py-3">Days Overdue</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="p-6 text-center text-slate-400">
                        Loading overdue installments...
                      </td>
                    </tr>
                  ) : overdueInstallments.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-6 text-center text-slate-500">
                        No unpaid overdue installments
                      </td>
                    </tr>
                  ) : overdueInstallments.map((installment) => {
                    const customer = customers.find((item) => item.id === installment.customer_id)
                    const outstanding = Math.max(
                      Number(installment.total_installment) - Number(installment.paid_amount),
                      0
                    )
                    const daysPastDue = calculateDaysPastDue(
                      installment.due_date,
                      Number(installment.paid_amount),
                      Number(installment.total_installment),
                      today
                    )
                    return (
                      <tr key={installment.id} className="border-t border-slate-100 bg-rose-50/30">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{customer?.full_name || 'Customer'}</div>
                          <div className="text-xs text-slate-400">{customer?.customer_code}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{installment.loan_code}</td>
                        <td className="px-4 py-3">#{installment.installment_number}</td>
                        <td className="px-4 py-3">{installment.due_date}</td>
                        <td className="px-4 py-3">₹ {Number(installment.total_installment).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3">₹ {Number(installment.paid_amount).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 font-semibold text-rose-700">₹ {outstanding.toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 font-semibold text-rose-700">{daysPastDue}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => openEmiFollowup(installment)}
                            className="rounded bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100"
                          >
                            Log collection call
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Call Date (When Call Happened)</th>
                  <th className="px-4 py-3">Customer Promised Date</th>
                  <th className="px-4 py-3">2-Day Reminder Alert</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      Loading follow-ups...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-500">
                      No follow-up records found under this filter
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const reminderInfo = getPromisedReminderStatus(
                      row.next_follow_up_date,
                      today
                    )
                    const isOverdue =
                      (!row.is_completed && row.follow_up_date < today)
                      || reminderInfo?.status === 'overdue'
                    const twoDaysBeforeDate = row.next_follow_up_date
                      ? getTwoDaysBefore(row.next_follow_up_date)
                      : null

                    return (
                      <tr
                        key={row.id}
                        className={`border-t border-slate-100 hover:bg-slate-50/50 ${
                          isOverdue
                            ? 'bg-rose-50/40'
                            : reminderInfo?.status === 'reminder_active'
                            ? 'bg-amber-50/40'
                            : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {row.customers?.full_name || 'Customer'}
                          </div>
                          <div className="text-xs text-slate-400">
                            {row.customers?.customer_code}
                          </div>
                          {row.follow_up_notes && (
                            <div className="mt-1 text-xs text-slate-500 line-clamp-2 max-w-xs">
                              {row.follow_up_notes}
                            </div>
                          )}
                        </td>

                        {/* When the call happened */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 text-xs text-slate-800 font-semibold">
                            <PhoneCall size={14} className="text-teal-600" />
                            <span>{row.follow_up_date}</span>
                            <Clock size={13} className="ml-1 text-slate-400" />
                            <span className="font-normal text-slate-500">
                              {row.follow_up_time.slice(0, 5)}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400">
                            Logged via {row.follow_up_type}
                          </div>
                        </td>

                        {/* Customer Promised Date */}
                        <td className="px-4 py-3">
                          {row.next_follow_up_date ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                                <CalendarCheck size={14} className="text-teal-600" />
                                {row.next_follow_up_date}
                              </div>
                              <span className="text-[11px] text-slate-500 block">
                                Target Commitment
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">No promised date</span>
                          )}
                        </td>

                        {/* 2-Day Reminder Alert Column */}
                        <td className="px-4 py-3">
                          {row.next_follow_up_date ? (
                            <div>
                              <div className="text-xs text-slate-600 font-medium">
                                Alert Date: {twoDaysBeforeDate}
                              </div>
                              {reminderInfo && (
                                <div
                                  className={`mt-1 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${reminderInfo.badgeClass}`}
                                >
                                  {reminderInfo.icon}
                                  <span>{reminderInfo.label}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3">
                          {row.is_completed ? (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                <CheckCircle size={12} /> Call Recorded
                              </span>
                              {row.completed_at && (
                                <div className="mt-1 text-[10px] text-slate-400">
                                  {new Date(row.completed_at).toLocaleDateString()}
                                </div>
                              )}
                            </div>
                          ) : isOverdue ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
                              <AlertCircle size={12} /> Overdue
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20">
                              Scheduled
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => {
                                setRescheduleItem(row)
                                setRescheduleForm({
                                  date: row.follow_up_date,
                                  time: row.follow_up_time.slice(0, 5),
                                  next_date: row.next_follow_up_date || '',
                                })
                              }}
                              className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                            >
                              Edit / Reschedule
                            </button>
                            {!row.is_completed && (
                              <>
                                <button
                                  onClick={() => completeFollowup(row.id)}
                                  className="rounded bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100"
                                >
                                  Mark Done
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Log / Schedule Call Modal */}
          {open && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={submit}
                className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
              >
                <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <PhoneCall className="text-teal-600" size={20} />
                    <h2 className="text-lg font-bold text-slate-900">Log Customer Call / Interaction</h2>
                  </div>
                </div>

                <div className="grid gap-4">
                  <label className="text-sm font-medium text-slate-700">
                    Customer <span className="text-red-500">*</span>
                    <select
                      required
                      value={form.customer_id}
                      onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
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

                  {/* Date and Time the call happened */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <span className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                      When did the call / interaction happen?
                    </span>
                    <div className="mt-2.5 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-500">Call Date *</label>
                        <input
                          required
                          type="date"
                          value={form.follow_up_date}
                          onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500">Call Time *</label>
                        <input
                          required
                          type="time"
                          value={form.follow_up_time}
                          onChange={(e) => setForm({ ...form, follow_up_time: e.target.value })}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Customer Promised Commitment Date Section */}
                  <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4">
                    <label className="block text-sm font-semibold text-teal-950">
                      Customer Promised Date (What date did the customer say?)
                    </label>
                    <p className="mt-0.5 text-xs text-teal-700">
                      If the customer said <em>"I will pay/confirm within this date"</em>, enter it here. The CRM will automatically trigger an alert 2 days before that date!
                    </p>
                    <input
                      type="date"
                      value={form.next_follow_up_date}
                      onChange={(e) =>
                        setForm({ ...form, next_follow_up_date: e.target.value })
                      }
                      className="mt-2 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />

                    {form.next_follow_up_date && (
                      <div className="mt-2.5 rounded-md bg-white p-2.5 text-xs text-teal-900 border border-teal-200 shadow-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Bell size={14} className="text-teal-600" />
                          <span>2-Day Advance Alert Date: {getTwoDaysBefore(form.next_follow_up_date)}</span>
                        </div>
                        <div className="text-[11px] text-teal-700">
                          The system will ring the 2-day reminder on{' '}
                          <strong>{getTwoDaysBefore(form.next_follow_up_date)}</strong> before the customer's promised deadline of{' '}
                          <strong>{form.next_follow_up_date}</strong>.
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm font-medium text-slate-700">
                      Interaction Type
                      <select
                        value={form.follow_up_type}
                        onChange={(e) => setForm({ ...form, follow_up_type: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      >
                        {[
                          'Phone Call',
                          'WhatsApp',
                          'First Contact',
                          'Office Visit',
                          'Email',
                          'Document Reminder',
                          'Application Update',
                        ].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>

                    <label className="text-sm font-medium text-slate-700">
                      Call Outcome
                      <select
                        value={form.follow_up_outcome}
                        onChange={(e) => setForm({ ...form, follow_up_outcome: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      >
                        {[
                          'Completed',
                          'Interested',
                          'Documents Required',
                          'Documents Received',
                          'Call Again',
                          'No Response',
                          'Not Interested',
                        ].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="text-sm font-medium text-slate-700">
                    Discussion Summary / Notes
                    <textarea
                      rows={3}
                      value={form.follow_up_notes}
                      onChange={(e) => setForm({ ...form, follow_up_notes: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      placeholder="e.g. Discussed loan documentation; customer promised to submit bank statements by target date..."
                    />
                  </label>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={form.mark_completed_now}
                      onChange={(e) => setForm({ ...form, mark_completed_now: e.target.checked })}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>Mark this call as already conducted & completed now</span>
                  </label>
                </div>

                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
                  >
                    Save Call Record
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Reschedule Modal */}
          {rescheduleItem && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form
                onSubmit={handleRescheduleSubmit}
                className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl"
              >
                <h3 className="text-base font-semibold text-slate-900">Edit Call / Reschedule</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Customer: {rescheduleItem.customers?.full_name || 'Customer'}
                </p>

                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-medium uppercase text-slate-500">
                    Call Date
                    <input
                      required
                      type="date"
                      value={rescheduleForm.date}
                      onChange={(e) =>
                        setRescheduleForm({ ...rescheduleForm, date: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs font-medium uppercase text-slate-500">
                    Call Time
                    <input
                      required
                      type="time"
                      value={rescheduleForm.time}
                      onChange={(e) =>
                        setRescheduleForm({ ...rescheduleForm, time: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs font-medium uppercase text-slate-500">
                    Customer Promised Date (Optional)
                    <input
                      type="date"
                      value={rescheduleForm.next_date}
                      onChange={(e) =>
                        setRescheduleForm({
                          ...rescheduleForm,
                          next_date: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleItem(null)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </>
  )
}
