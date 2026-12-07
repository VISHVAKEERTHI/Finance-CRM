import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey)

function getTabAuthStorage() {
  if (typeof window === 'undefined') return { storage: undefined, storageKey: undefined }

  const storage = window.sessionStorage
  const namespaceKey = 'finance-crm-auth-storage-key'
  const previousStorageKey = storage.getItem(namespaceKey)
  // Supabase broadcasts auth changes by storage key; rotate it while migrating this tab's session.
  const storageKey = `finance-crm-${crypto.randomUUID()}-auth-token`

  if (previousStorageKey) {
    const previousKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key): key is string => key === previousStorageKey || Boolean(key?.startsWith(`${previousStorageKey}-`)))

    for (const previousKey of previousKeys) {
      const value = storage.getItem(previousKey)
      if (value !== null) {
        storage.setItem(`${storageKey}${previousKey.slice(previousStorageKey.length)}`, value)
      }
      storage.removeItem(previousKey)
    }
  }

  storage.setItem(namespaceKey, storageKey)
  return { storage, storageKey }
}

const authStorage = getTabAuthStorage()

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: authStorage,
    })
  : null
