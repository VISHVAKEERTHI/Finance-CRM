import { useEffect, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../services/supabase'
import { AuthContext, type Profile, type UserRole } from './authContextState'
import { normalizeDepartmentName } from '../utils/departments'

export type { UserRole } from './authContextState'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchProfileData = async (user: User) => {
    if (!supabase) return
    try {
      const [profileRes, empRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('id,email,full_name,role,account_status')
          .eq('id', user.id)
          .maybeSingle(),
        supabase
          .from('employees')
          .select('id,auth_user_id,employee_code,admin_code,full_name,role,account_status,department,designation')
          .or(`auth_user_id.eq.${user.id},email.eq.${user.email}`)
          .maybeSingle(),
      ])

      const profileData = profileRes.data as Profile | null
      const empData = empRes.data as {
        id?: string
        auth_user_id?: string
        employee_code?: string | null
        admin_code?: string | null
        full_name?: string
        role?: UserRole
        account_status?: string
        department?: string | null
        designation?: string | null
      } | null

      // Auto-link employee record to auth_user_id if not linked yet
      if (empData?.id && empData.auth_user_id !== user.id) {
        void supabase.from('employees').update({ auth_user_id: user.id }).eq('id', empData.id)
      }

      if (profileData) {
        const resolvedName =
          empData?.full_name ||
          (user.user_metadata?.full_name as string) ||
          profileData.full_name

        const resolvedRole =
          (empData?.role as UserRole) ||
          profileData.role ||
          'Employee'

        const resolvedStatus =
          (empData?.account_status as 'Active' | 'Inactive' | 'Suspended') ||
          profileData.account_status ||
          'Active'

        setProfile({
          ...profileData,
          full_name: resolvedName,
          role: resolvedRole,
          account_status: resolvedStatus,
          department: normalizeDepartmentName(empData?.department) ?? empData?.department ?? null,
          designation: empData?.designation ?? null,
          employee_record_id: empData?.id ?? null,
          employee_code: empData?.employee_code ?? null,
          admin_code: empData?.admin_code ?? null,
        })
      } else if (empData) {
        setProfile({
          id: user.id,
          email: user.email || '',
          full_name: empData.full_name || (user.user_metadata?.full_name as string) || 'User',
          role: (empData.role || 'Employee') as UserRole,
          account_status: (empData.account_status as any) || 'Active',
          department: normalizeDepartmentName(empData.department) ?? empData.department ?? null,
          designation: empData.designation ?? null,
          employee_record_id: empData.id ?? null,
          employee_code: empData.employee_code ?? null,
          admin_code: empData.admin_code ?? null,
        })
      }
    } catch (e) {
      console.error('Error fetching profile data:', e)
    }
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfile(null)
      setLoading(false)
      return
    }

    let active = true
    setLoading(true)
    void (async () => {
      await fetchProfileData(session.user)
      if (active) {
        setLoading(false)
      }
    })()

    // Listen to changes made anywhere in the app
    const handleDataChanged = () => {
      if (session?.user) {
        void fetchProfileData(session.user)
      }
    }
    window.addEventListener('finance_crm_data_changed', handleDataChanged)

    return () => {
      active = false
      window.removeEventListener('finance_crm_data_changed', handleDataChanged)
    }
  }, [session])

  const refreshProfile = async () => {
    if (session?.user) {
      await fetchProfileData(session.user)
    }
  }

  const signIn = async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase environment variables are not configured.')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
  }

  const signOut = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        configured: isSupabaseConfigured,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

