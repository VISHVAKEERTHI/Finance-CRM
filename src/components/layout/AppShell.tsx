import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/useAuth'
import NotificationBell from '../common/NotificationBell'
import {
  Banknote, BarChart3, Building2, CalendarClock, FileText, LayoutDashboard,
  LogOut, Menu, Settings as SettingsIcon, ShieldCheck, User, UserRound, Users, X,
  Bell, ClipboardCheck, History, RotateCcw, UserSearch, XCircle,
} from 'lucide-react'
import { getDepartmentSlug } from '../../utils/departments'

export default function AppShell() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  const staffId = profile?.admin_code
    ? { label: 'Admin ID', value: profile.admin_code }
    : profile?.employee_code
      ? { label: 'Employee ID', value: profile.employee_code }
      : { label: profile?.role === 'Admin' ? 'Admin ID' : 'Employee ID', value: 'Not assigned' }

  const logout = async () => {
    await signOut()
    navigate('/login', { replace: true })
  }

  const navigation = profile?.role === 'Document Reviewer'
    ? [
        { to: '/departments/document-verification', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/reviewer/pending', label: 'Pending Documents', icon: ClipboardCheck },
        { to: '/reviewer/assignments', label: 'My Assignments', icon: CalendarClock },
        { to: '/reviewer/all', label: 'All Documents', icon: FileText },
        { to: '/reviewer/customers', label: 'Customer Profiles', icon: UserSearch },
        { to: '/reviewer/reupload', label: 'Re-upload Requests', icon: RotateCcw },
        { to: '/reviewer/rejected', label: 'Rejected Documents', icon: XCircle },
        { to: '/reviewer/history', label: 'Verification History', icon: History },
        { to: '/reviewer/notifications', label: 'Notifications', icon: Bell },
        { to: '/profile', label: 'My Profile', icon: User },
      ]
    : [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        {
          to: profile?.role === 'Admin' || !getDepartmentSlug(profile?.department)
            ? '/departments'
            : `/departments/${getDepartmentSlug(profile?.department)}`,
          label: profile?.role === 'Admin' ? 'Department Portals' : 'My Department',
          icon: Building2,
        },
        { to: '/customers', label: 'Customers', icon: Users },
        { to: '/applications', label: 'Finance Applications', icon: Building2 },
        { to: '/loans', label: 'Loans & Repayments', icon: Banknote },
        { to: '/followups', label: 'Follow-ups', icon: CalendarClock },
        { to: '/documents', label: 'Documents', icon: FileText },
        ...(profile?.role === 'Admin'
          ? [
              { to: '/employees', label: 'Employees', icon: UserRound },
              { to: '/role-management', label: 'Role Management', icon: ShieldCheck },
            ]
          : []),
        { to: '/profile', label: 'My Profile', icon: User },
        { to: '/reports', label: 'Reports', icon: BarChart3 },
        { to: '/settings', label: 'Settings', icon: SettingsIcon },
      ]

  return (
    <div className="min-h-screen bg-slate-100">
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#102a43] text-white transition-transform lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-20 items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-teal-500 font-bold">FC</div>
            <div><div className="font-semibold">Finance CRM</div><div className="text-xs text-slate-300">Follow-up Suite</div></div>
          </div>
          <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
        </div>
        <nav className="max-h-[calc(100vh-10rem)] space-y-1 overflow-y-auto px-3 py-4">
          {navigation.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition ${isActive ? 'bg-teal-500 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
              <Icon size={19} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <button onClick={logout} className="absolute bottom-5 left-3 right-3 flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-slate-300 hover:bg-white/10">
          <LogOut size={19} /> Logout
        </button>
      </aside>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-8">
          <button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <div className="text-sm font-medium text-slate-500">
            {profile?.role === 'Document Reviewer' ? 'Finance CRM · Document Review' : 'Finance Customer Follow-up CRM'}
          </div>
          <div className="flex items-center gap-4">
            <NotificationBell />
            <div className="hidden text-right sm:block">
              <div className="text-sm font-medium text-slate-800">{profile?.full_name || 'User'}</div>
              <div className="text-xs text-slate-500">{profile?.role || 'Staff'}</div>
              <div className="text-xs text-slate-500">{staffId.label}: {staffId.value}</div>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-100 text-sm font-semibold text-teal-700">
              {profile?.full_name?.trim().split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'CRM'}
            </div>
          </div>
        </header>
        <main className="p-4 lg:p-8"><Outlet /></main>
      </div>
    </div>
  )
}
