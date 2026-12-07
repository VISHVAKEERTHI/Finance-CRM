import { useCallback, useEffect, useState, useRef } from 'react'
import { Bell, CalendarClock, FileCheck, CheckCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { supabase, isSupabaseConfigured } from '../../services/supabase'
import { addDaysToDateISO, getLocalDateISO } from '../../utils/financeCalculations'
import { useAuth } from '../../contexts/useAuth'

type NotificationItem = {
  id: string
  title: string
  subtitle: string
  time: string
  type: 'followup' | 'document'
  link: string
}

type FollowUpNotificationRow = {
  id: string
  follow_up_date: string
  follow_up_type: string
  next_follow_up_date: string | null
  is_completed: boolean
  customers: Array<{ full_name: string | null }> | null
}

export default function NotificationBell() {
  const { profile } = useAuth()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  const loadNotifications = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return
    setLoading(true)
    try {
      if (profile?.role === 'Document Reviewer') {
        const { data, error } = await supabase
          .from('customer_documents')
          .select('id,document_type,upload_date,updated_at,verification_status,customers(full_name)')
          .eq('reviewer_user_id', profile.id)
          .in('verification_status', ['Pending Verification', 'Resubmission Required'])
          .is('deleted_at', null)
          .eq('is_current', true)
          .order('updated_at', { ascending: false })
          .limit(10)
        if (error) throw error
        setItems((data || []).map((document) => ({
          id: `document-${document.id}`,
          title: document.verification_status === 'Resubmission Required'
            ? `Re-upload requested: ${document.document_type}`
            : `Review required: ${document.document_type}`,
          subtitle: `Customer: ${document.customers?.[0]?.full_name || 'Assigned customer'}`,
          time: new Date(document.updated_at || document.upload_date).toLocaleDateString(),
          type: 'document',
          link: document.verification_status === 'Resubmission Required' ? '/reviewer/reupload' : '/reviewer/pending',
        })))
        setLoadError('')
        return
      }

      const today = getLocalDateISO()
      const reminderThrough = addDaysToDateISO(today, 2)
      const [followupsRes, promisedFollowupsRes, docsRes] = await Promise.all([
        supabase
          .from('follow_ups')
          .select('id, follow_up_date, follow_up_type, next_follow_up_date, is_completed, customers(full_name)')
          .eq('is_completed', false)
          .order('follow_up_date', { ascending: true })
          .limit(10),
        supabase
          .from('follow_ups')
          .select('id, follow_up_date, follow_up_type, next_follow_up_date, is_completed, customers(full_name)')
          .not('next_follow_up_date', 'is', null)
          .gte('next_follow_up_date', today)
          .lte('next_follow_up_date', reminderThrough)
          .order('next_follow_up_date', { ascending: true })
          .limit(10),
        supabase
          .from('customer_documents')
          .select('id, document_type, upload_date, customers(full_name)')
          .eq('verification_status', 'Pending Verification')
          .is('deleted_at', null)
          .order('upload_date', { ascending: false })
          .limit(5),
      ])
      if (followupsRes.error) throw followupsRes.error
      if (promisedFollowupsRes.error) throw promisedFollowupsRes.error
      if (docsRes.error) throw docsRes.error

      const notifs: NotificationItem[] = []
      const followupRowsById = new Map<string, FollowUpNotificationRow>()
      for (const f of [...(followupsRes.data || []), ...(promisedFollowupsRes.data || [])]) {
        followupRowsById.set(f.id, f as FollowUpNotificationRow)
      }

      for (const f of followupRowsById.values()) {
        const isOverdue = f.follow_up_date < today && !f.is_completed
        const isToday = f.follow_up_date === today && !f.is_completed

        let title = `Follow-up: ${f.follow_up_type}`
        if (isOverdue) {
          title = `Overdue Follow-up: ${f.follow_up_type}`
        } else if (isToday) {
          title = `Today's Follow-up: ${f.follow_up_type}`
        }

        let isPromisedAlert = false
        if (f.next_follow_up_date) {
          const twoDaysStr = addDaysToDateISO(f.next_follow_up_date, -2)
          if (today >= twoDaysStr && today <= f.next_follow_up_date) {
            isPromisedAlert = true
            title = `🔔 2-Day Alert: Promised by ${f.next_follow_up_date}`
          }
        }

        if (isOverdue || isToday || isPromisedAlert) {
          notifs.push({
            id: `fu-${f.id}`,
            title,
            subtitle: `Customer: ${f.customers?.[0]?.full_name || 'Unknown'}`,
            time: f.next_follow_up_date ? `Promised on ${f.next_follow_up_date}` : f.follow_up_date,
            type: 'followup',
            link: '/followups',
          })
        }
      }

      if (docsRes.data) {
        for (const d of docsRes.data as any[]) {
          notifs.push({
            id: `doc-${d.id}`,
            title: `Review Required: ${d.document_type}`,
            subtitle: `Customer: ${d.customers?.full_name || 'Unknown'}`,
            time: new Date(d.upload_date).toLocaleDateString(),
            type: 'document',
            link: '/documents',
          })
        }
      }

      setItems(notifs)
      setLoadError('')
    } catch (error) {
      console.error('Unable to load notifications:', error)
      setLoadError(error instanceof Error ? error.message : 'Unable to load notifications')
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadNotifications()
    const interval = setInterval(loadNotifications, 60000)

    const handleDataChanged = () => {
      void loadNotifications()
    }
    window.addEventListener('finance_crm_data_changed', handleDataChanged)

    return () => {
      clearInterval(interval)
      window.removeEventListener('finance_crm_data_changed', handleDataChanged)
    }
  }, [loadNotifications])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus:outline-none"
        aria-label="Open notifications"
      >
        <Bell size={20} />
        {items.length > 0 && (
          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white ring-2 ring-white">
            {items.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white py-2 shadow-xl z-50">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
            <span className="text-sm font-semibold text-slate-800">Pending Actions</span>
            <span className="text-xs text-slate-400">
              {items.length} {items.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">Checking pending tasks...</div>
            ) : loadError ? (
              <div role="alert" className="p-4 text-center text-xs text-rose-700">{loadError}</div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-6 text-center text-slate-400">
                <CheckCircle size={24} className="text-emerald-500" />
                <p className="text-xs">{profile?.role === 'Document Reviewer' ? 'No pending document actions.' : 'All follow-ups and documents are up to date!'}</p>
              </div>
            ) : (
              items.map((item) => (
                <Link
                  key={item.id}
                  to={item.link}
                  onClick={() => setOpen(false)}
                  className="flex items-start gap-3 border-b border-slate-50 px-4 py-3 hover:bg-slate-50 transition"
                >
                  <div className="mt-0.5 rounded-md p-1.5 bg-teal-50 text-teal-600">
                    {item.type === 'followup' ? <CalendarClock size={16} /> : <FileCheck size={16} />}
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-semibold text-slate-800">{item.title}</p>
                    <p className="text-[11px] text-slate-500">{item.subtitle}</p>
                    <p className="mt-1 text-[10px] text-slate-400">{item.time}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
