import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth'

export default function Login() {
  const { configured, session, signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (configured && session) return <Navigate to="/dashboard" replace />

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await signIn(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-slate-100 p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
        <div className="mb-8">
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-teal-500 font-bold text-white">FC</div>
          <h1 className="text-2xl font-semibold text-slate-900">Sign in to Finance CRM</h1>
          <p className="mt-2 text-sm text-slate-500">Use your authorized employee account.</p>
        </div>
        {!configured && (
          <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Supabase environment variables are not configured.
          </div>
        )}
        {error && <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">Email</label>
        <input id="email" required type="email" value={email} onChange={(event) => setEmail(event.target.value)}
          className="mb-5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-500" />
        <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">Password</label>
        <input id="password" required type="password" value={password} onChange={(event) => setPassword(event.target.value)}
          className="mb-6 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-500" />
        <button disabled={!configured || submitting} className="w-full rounded-lg bg-[#102a43] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
