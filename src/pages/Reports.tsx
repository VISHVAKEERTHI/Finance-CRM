import { useState, useEffect, useCallback } from 'react'
import { Download, FileSpreadsheet, Filter, RefreshCw } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import SetupNotice from '../components/common/SetupNotice'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { useToast } from '../components/common/useToast'

const availableTables = [
  { value: 'customers', label: 'Customers' },
  { value: 'finance_applications', label: 'Finance Applications' },
  { value: 'loans', label: 'Loan Accounts & Disbursed Portfolios' },
  { value: 'loan_repayment_schedules', label: 'EMI Repayment Schedules' },
  { value: 'loan_repayments', label: 'Repayment Receipts & Collections' },
  { value: 'follow_ups', label: 'Follow-ups' },
  { value: 'customer_documents', label: 'Customer Documents' },
  { value: 'employees', label: 'Employees' },
]

export default function Reports() {
  const { addToast } = useToast()
  const [table, setTable] = useState('customers')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([])
  const [totalCount, setTotalCount] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const fetchPreview = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return
    setLoading(true)
    setError('')
    try {
      let query = supabase.from(table).select('*', { count: 'exact' })
      if (start) query = query.gte('created_at', `${start}T00:00:00`)
      if (end) query = query.lte('created_at', `${end}T23:59:59`)
      
      const { data, count, error: err } = await query.order('created_at', { ascending: false }).limit(10)
      if (err) throw err
      
      setPreviewRows((data as Record<string, unknown>[]) || [])
      setTotalCount(count ?? 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to query records')
    } finally {
      setLoading(false)
    }
  }, [table, start, end])

  useEffect(() => {
    void fetchPreview()
  }, [fetchPreview])

  const exportCsv = async () => {
    if (!supabase) return
    setExporting(true)
    setError('')
    try {
      let query = supabase.from(table).select('*')
      if (start) query = query.gte('created_at', `${start}T00:00:00`)
      if (end) query = query.lte('created_at', `${end}T23:59:59`)

      const { data, error: err } = await query.order('created_at', { ascending: false })
      if (err) throw err
      const rows = data || []
      if (rows.length === 0) {
        addToast('info', 'No records found to export for the given criteria')
        return
      }

      const columns = Object.keys(rows[0])
      const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
      const csv = [
        columns.join(','),
        ...rows.map((row) =>
          columns.map((col) => escape((row as Record<string, unknown>)[col])).join(',')
        ),
      ].join('\n')

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${table}-report-${new Date().toISOString().slice(0, 10)}.csv`
      anchor.click()
      URL.revokeObjectURL(url)
      addToast('success', `Exported ${rows.length} rows to CSV`)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to export report'
      setError(msg)
      addToast('error', msg)
    } finally {
      setExporting(false)
    }
  }

  const columns = previewRows.length > 0 ? Object.keys(previewRows[0]).slice(0, 7) : []

  return (
    <>
      <PageHeader
        title="Reports & Analytics Export"
        description="Filter, preview, and generate CSV reports for audit and operations"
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

          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4 text-sm font-semibold text-slate-800">
              <Filter size={18} className="text-teal-600" /> Filter Criteria
            </div>
            <div className="grid gap-4 md:grid-cols-4">
              <div>
                <label className="text-xs font-medium uppercase text-slate-500">Report Entity</label>
                <select
                  value={table}
                  onChange={(e) => setTable(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                >
                  {availableTables.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium uppercase text-slate-500">From Date</label>
                <input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium uppercase text-slate-500">To Date</label>
                <input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div className="flex items-end gap-2">
                <button
                  onClick={fetchPreview}
                  disabled={loading}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  title="Refresh preview"
                >
                  <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                </button>
                <button
                  onClick={exportCsv}
                  disabled={exporting || loading}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                >
                  <Download size={16} />
                  {exporting ? 'Exporting...' : 'Export CSV'}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/50 px-5 py-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={18} className="text-slate-500" />
                <span className="text-sm font-semibold text-slate-800">
                  Data Preview{' '}
                  <span className="text-xs font-normal text-slate-500">
                    (Showing up to 10 of {totalCount ?? 0} total records)
                  </span>
                </span>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-sm text-slate-400">Loading preview data...</div>
            ) : previewRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No records found matching the specified filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      {columns.map((c) => (
                        <th key={c} className="px-4 py-3 whitespace-nowrap">
                          {c.replaceAll('_', ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, idx) => (
                      <tr key={idx} className="border-t border-slate-100 hover:bg-slate-50/50">
                        {columns.map((c) => (
                          <td key={c} className="px-4 py-2.5 max-w-xs truncate text-slate-700">
                            {row[c] !== null && typeof row[c] === 'object'
                              ? JSON.stringify(row[c])
                              : String(row[c] ?? '-')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
