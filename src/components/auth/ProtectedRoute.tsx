import { useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../../contexts/useAuth'
import type { UserRole } from '../../contexts/authContextState'

export default function ProtectedRoute({ allowedRoles }: { allowedRoles?: readonly UserRole[] }) {
  const { configured, loading, profile, session, signOut } = useAuth()
  const [signOutError, setSignOutError] = useState('')
  if (!configured) return <Navigate to="/login" replace />
  if (loading) return <div className="grid min-h-screen place-items-center text-slate-500">Loading...</div>
  if (!session) return <Navigate to="/login" replace />
  if (allowedRoles && (!profile || !allowedRoles.includes(profile.role))) {
    return <Navigate to="/dashboard" replace />
  }
  if (profile?.account_status && profile.account_status !== 'Active') {
    const handleSignOut = async () => {
      setSignOutError('')
      try {
        await signOut()
      } catch (error) {
        setSignOutError(error instanceof Error ? error.message : 'Unable to sign out')
      }
    }

    return <div className="grid min-h-screen place-items-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-6 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">Account inactive</h1>
        <p className="mt-2 text-sm text-slate-600">Your account is not active. Contact an administrator if you believe this is a mistake.</p>
        {signOutError && <p role="alert" className="mt-3 text-sm text-red-700">{signOutError}</p>}
        <button onClick={() => void handleSignOut()} className="mt-5 rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white">
          Sign out
        </button>
      </div>
    </div>
  }
  return <Outlet />
}
