import { createContext } from 'react'
import type { Session, User } from '@supabase/supabase-js'

export type UserRole = 'Admin' | 'Manager' | 'Employee' | 'Document Reviewer'

export type Profile = {
  id: string
  email: string
  full_name: string
  role: UserRole
  account_status: 'Active' | 'Inactive' | 'Suspended'
  department?: string | null
  designation?: string | null
  employee_record_id?: string | null
  employee_code?: string | null
  admin_code?: string | null
}

export type AuthValue = {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  configured: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

export const AuthContext = createContext<AuthValue | undefined>(undefined)
