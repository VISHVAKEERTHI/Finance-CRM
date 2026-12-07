import { Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/layout/AppShell'
import Dashboard from './pages/Dashboard'
import Customers from './pages/Customers'
import Applications from './pages/Applications'
import Followups from './pages/Followups'
import Documents from './pages/Documents'
import Loans from './pages/Loans'
import Employees from './pages/Employees'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import RoleManagement from './pages/RoleManagement'
import Profile from './pages/Profile'
import Login from './pages/Login'
import ProtectedRoute from './components/auth/ProtectedRoute'
import ReviewerWorkspace, { type ReviewerWorkspaceView } from './pages/ReviewerWorkspace'
import DepartmentPortal from './pages/DepartmentPortal'
import DepartmentWorkItems from './pages/DepartmentWorkItems'
import { useAuth } from './contexts/useAuth'

const crmRoles = ['Admin', 'Manager', 'Employee'] as const

const reviewerViews: Array<{ path: string; view: ReviewerWorkspaceView }> = [
  { path: '/reviewer/pending', view: 'pending' },
  { path: '/reviewer/assignments', view: 'assignments' },
  { path: '/reviewer/all', view: 'all' },
  { path: '/reviewer/customers', view: 'customers' },
  { path: '/reviewer/reupload', view: 'reupload' },
  { path: '/reviewer/rejected', view: 'rejected' },
  { path: '/reviewer/history', view: 'history' },
  { path: '/reviewer/notifications', view: 'notifications' },
]

function DocumentsRoute() {
  const { profile } = useAuth()
  return profile?.role === 'Document Reviewer'
    ? <Navigate to="/reviewer/all" replace />
    : <Documents />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/departments" element={<DepartmentPortal />} />
          <Route path="/departments/:department" element={<DepartmentPortal />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/documents" element={<DocumentsRoute />} />

          <Route element={<ProtectedRoute allowedRoles={crmRoles} />}>
            <Route path="/customers" element={<Customers />} />
            <Route path="/applications" element={<Applications />} />
            <Route path="/loans" element={<Loans />} />
            <Route path="/followups" element={<Followups />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/support-tickets" element={<DepartmentWorkItems department="Customer Support" />} />
            <Route path="/it-requests" element={<DepartmentWorkItems department="IT / Technical" />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['Admin']} />}>
            <Route path="/employees" element={<Employees />} />
            <Route path="/role-management" element={<RoleManagement />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['Document Reviewer']} />}>
            {reviewerViews.map(({ path, view }) => (
              <Route key={path} path={path} element={<ReviewerWorkspace view={view} />} />
            ))}
          </Route>
        </Route>
      </Route>
    </Routes>
  )
}
