export const departmentWorkspaces = [
  { slug: 'management', name: 'Management', description: 'Executive and company-wide oversight' },
  { slug: 'business-development', name: 'Business Development', description: 'Leads and business acquisition' },
  { slug: 'sales', name: 'Sales', description: 'Sales pipeline and applications' },
  { slug: 'finance-operations', name: 'Finance Operations', description: 'Loans, EMI and collections' },
  { slug: 'document-verification', name: 'Document Verification', description: 'KYC and document review' },
  { slug: 'customer-support', name: 'Customer Support', description: 'Tickets and customer complaints' },
  { slug: 'it-technical', name: 'IT / Technical', description: 'Technical issues and system support' },
  { slug: 'other', name: 'Other', description: 'Configurable department workspace' },
] as const

export type DepartmentName = typeof departmentWorkspaces[number]['name']
export type DepartmentSlug = typeof departmentWorkspaces[number]['slug']

export function normalizeDepartmentName(name: string | null | undefined): DepartmentName | null {
  if (!name) return null
  const normalized = name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
  return departmentWorkspaces.find((department) =>
    department.name.toLowerCase().replace(/[\s&/_-]+/g, ' ') === normalized
  )?.name ?? null
}

export function getDepartmentBySlug(slug: string | undefined) {
  return departmentWorkspaces.find((department) => department.slug === slug)
}

export function getDepartmentSlug(name: string | null | undefined) {
  const normalizedName = normalizeDepartmentName(name)
  return departmentWorkspaces.find((department) => department.name === normalizedName)?.slug
}
