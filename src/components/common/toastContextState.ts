import { createContext } from 'react'

export type Toast = {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
}

export type ToastContextValue = {
  addToast: (type: Toast['type'], message: string, timeoutMs?: number) => void
  removeToast: (id: string) => void
}

export const ToastContext = createContext<ToastContextValue | undefined>(undefined)
