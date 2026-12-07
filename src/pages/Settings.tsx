import { useState } from 'react'
import { Shield, Database, User, CheckCircle2, AlertTriangle, RefreshCw, HelpCircle, ExternalLink } from 'lucide-react'
import PageHeader from '../components/common/PageHeader'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { useAuth } from '../contexts/useAuth'
import { useToast } from '../components/common/useToast'

export default function Settings() {
  const { profile, user } = useAuth()
  const { addToast } = useToast()
  const [checking, setChecking] = useState(false)
  const [dbStatus, setDbStatus] = useState<'healthy' | 'error' | null>(null)
  const [diagnosticMsg, setDiagnosticMsg] = useState('')
  const [troubleshootHint, setTroubleshootHint] = useState<string | null>(null)

  const checkConnection = async () => {
    if (!supabase) return
    setChecking(true)
    setDiagnosticMsg('')
    setTroubleshootHint(null)

    try {
      // 1. First test basic HTTP / Auth connectivity
      const { error: sessionError } = await supabase.auth.getSession()
      if (sessionError) {
        throw sessionError
      }

      // 2. Test database table accessibility
      const { error: dbError } = await supabase.from('profiles').select('id').limit(1)

      if (dbError) {
        // Check if database is reachable but table doesn't exist yet
        if (dbError.code === '42P01' || dbError.message?.toLowerCase().includes('does not exist')) {
          setDbStatus('error')
          setDiagnosticMsg(`Table missing: ${dbError.message} (Code: ${dbError.code})`)
          setTroubleshootHint(
            'The database connection was reached, but the CRM tables are missing. Please apply the migration files located in supabase/migrations/ via the Supabase SQL Editor.'
          )
          addToast('error', 'Connected, but CRM tables do not exist yet in your database.')
          return
        }

        // Check if RLS or role table permissions blocked access
        if (dbError.code === '42501' || dbError.message?.toLowerCase().includes('permission denied')) {
          setDbStatus('healthy')
          setDiagnosticMsg(
            `Database connected & table exists: [42501] ${dbError.message}`
          )
          setTroubleshootHint(
            'Connection to PostgreSQL succeeded! To allow authenticated users to query CRM data, run this in your Supabase SQL Editor: \n\nGRANT USAGE ON SCHEMA public TO anon, authenticated;\nGRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;\nGRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;'
          )
          addToast('info', 'Database is reachable. Table permissions grant required.')
          return
        }

        // Check if RLS blocked unauthenticated access
        if (dbError.code === 'PGRST301' || dbError.message?.includes('JWT')) {
          setDbStatus('healthy')
          setDiagnosticMsg('Connected (RLS authenticated restriction active)')
          addToast('success', 'Backend is active and secure.')
          return
        }

        throw dbError
      }

      setDbStatus('healthy')
      setDiagnosticMsg('All services operational and reachable')
      addToast('success', 'Database connection verified successfully')
    } catch (err: unknown) {
      console.error('Supabase connection diagnostic error:', err)
      setDbStatus('error')

      const rawMsg =
        (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string'
          ? (err as { message: string }).message
          : null) ||
        (err instanceof Error ? err.message : null) ||
        (typeof err === 'string' ? err : null) ||
        JSON.stringify(err)

      const errCode =
        err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string'
          ? (err as { code: string }).code
          : ''

      const errDetails =
        err && typeof err === 'object' && 'details' in err && typeof (err as { details: unknown }).details === 'string'
          ? (err as { details: string }).details
          : ''

      const formatted = `${errCode ? `[${errCode}] ` : ''}${rawMsg}${errDetails ? ` - ${errDetails}` : ''}`
      setDiagnosticMsg(formatted)

      if (rawMsg.includes('Failed to fetch') || rawMsg.includes('NetworkError') || rawMsg.includes('Load failed')) {
        setTroubleshootHint(
          'Could not reach Supabase endpoint. Common causes: 1) The project is paused in Supabase Dashboard (click "Restore project"), 2) The VITE_SUPABASE_URL in .env.local has a typo, 3) An adblocker or network firewall is blocking supabase.co requests.'
        )
      } else if (rawMsg.toLowerCase().includes('apikey') || rawMsg.toLowerCase().includes('invalid api key')) {
        setTroubleshootHint(
          'The VITE_SUPABASE_ANON_KEY in your .env.local file is invalid or expired. Copy the anon/public key from Supabase Dashboard > Project Settings > API.'
        )
      } else if (rawMsg.toLowerCase().includes('does not exist') || errCode === '42P01') {
        setTroubleshootHint(
          'Database reached, but required CRM tables are missing. Go to Supabase SQL Editor and run supabase/migrations/202611250001_init.sql.'
        )
      } else {
        setTroubleshootHint(
          `Supabase returned: "${rawMsg}". Check your Supabase Dashboard to confirm your project status and settings.`
        )
      }

      addToast('error', `Connection failed: ${rawMsg}`)
    } finally {
      setChecking(false)
    }
  }

  const rawUrl = import.meta.env.VITE_SUPABASE_URL || ''
  const maskedUrl = rawUrl ? `${rawUrl.slice(0, 22)}...` : 'Not defined'

  return (
    <>
      <PageHeader
        title="Settings & System Diagnostics"
        description="Configuration status, database connectivity and account details"
      />

      <div className="grid gap-6 md:grid-cols-2">
        {/* Supabase Status */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-teal-50 p-2.5 text-teal-600">
              <Database size={22} />
            </div>
            <div>
              <h2 className="font-semibold text-slate-800">Database & API Backend</h2>
              <p className="text-xs text-slate-500">Supabase client integration</p>
            </div>
          </div>

          <div className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Configuration</span>
              {isSupabaseConfigured ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 size={16} /> Configured (.env)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600">
                  <AlertTriangle size={16} /> Missing environment keys
                </span>
              )}
            </div>

            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">API Endpoint</span>
              <span className="font-mono text-xs text-slate-500">{maskedUrl}</span>
            </div>

            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Connection Health</span>
              <span className="text-xs font-medium">
                {dbStatus === 'healthy' ? (
                  <span className="text-emerald-600 font-semibold">Connected & Responsive</span>
                ) : dbStatus === 'error' ? (
                  <span className="text-rose-600 font-semibold">Unreachable</span>
                ) : (
                  <span className="text-slate-400">Untested</span>
                )}
              </span>
            </div>

            {diagnosticMsg && (
              <div
                className={`rounded-lg p-3 text-xs font-mono break-all ${
                  dbStatus === 'healthy'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                <span className="font-semibold font-sans">Diagnostic details:</span> {diagnosticMsg}
              </div>
            )}

            {troubleshootHint && (
              <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200 whitespace-pre-line font-mono">
                <div className="flex items-center gap-1.5 font-semibold text-amber-800 mb-1 font-sans">
                  <HelpCircle size={14} /> How to fix:
                </div>
                {troubleshootHint}
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              onClick={checkConnection}
              disabled={checking || !isSupabaseConfigured}
              className="flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
            >
              <RefreshCw size={14} className={checking ? 'animate-spin' : ''} />
              {checking ? 'Testing Connection...' : 'Test Connection'}
            </button>

            <a
              href="https://supabase.com/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-teal-600 hover:underline"
            >
              Open Supabase Dashboard <ExternalLink size={13} />
            </a>
          </div>
        </div>

        {/* Security & Access */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
              <Shield size={22} />
            </div>
            <div>
              <h2 className="font-semibold text-slate-800">Security & Compliance</h2>
              <p className="text-xs text-slate-500">Row Level Security & policies</p>
            </div>
          </div>

          <div className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Storage Protection</span>
              <span className="text-xs font-medium text-emerald-700">Private Bucket (Signed URLs)</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Data Access Gating</span>
              <span className="text-xs font-medium text-emerald-700">Enforced by Postgres RLS</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Online Payments</span>
              <span className="text-xs font-medium text-slate-500">Disabled (Audit Only)</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-600">Session Type</span>
              <span className="text-xs font-medium text-slate-700">Supabase JWT Auth</span>
            </div>
          </div>
        </div>

        {/* User Session Profile Details */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:col-span-2">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-teal-50 p-2.5 text-teal-600">
              <User size={22} />
            </div>
            <div>
              <h2 className="font-semibold text-slate-800">Current Session Details</h2>
              <p className="text-xs text-slate-500">Authenticated user identity</p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 md:grid-cols-4 text-sm">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-400 uppercase font-semibold">User</div>
              <div className="mt-1 font-medium text-slate-800 truncate">{profile?.full_name || 'Anonymous'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-400 uppercase font-semibold">Email</div>
              <div className="mt-1 font-medium text-slate-800 truncate">{profile?.email || user?.email || 'N/A'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-400 uppercase font-semibold">Assigned Role</div>
              <div className="mt-1 font-medium text-teal-700">{profile?.role || 'Staff'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-400 uppercase font-semibold">Status</div>
              <div className="mt-1 font-medium text-slate-800">{profile?.account_status || 'Active'}</div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
