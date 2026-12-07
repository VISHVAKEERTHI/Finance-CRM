export type EmployeeRole = 'Admin' | 'Manager' | 'Employee' | 'Document Reviewer'

export const employeeDepartments = [
  'Business Development',
  'Sales',
  'Finance Operations',
  'Document Verification',
  'Customer Support',
  'Management',
  'IT / Technical',
  'Other',
]

export const departmentDesignations: Record<string, string[]> = {
  'Business Development': ['Business Development Executive', 'Team Leader', 'Other'],
  Sales: ['Sales Executive', 'Sales Manager', 'Team Leader', 'Other'],
  'Finance Operations': ['Finance Executive', 'Operations Manager', 'Team Leader', 'Other'],
  'Document Verification': ['Document Verification Executive', 'Team Leader', 'Other'],
  'Customer Support': ['Customer Support Executive', 'Team Leader', 'Other'],
  Management: ['Operations Manager', 'CRM Administrator', 'Team Leader', 'Other'],
  'IT / Technical': ['CRM Administrator', 'Team Leader', 'Other'],
  Other: ['Other'],
}

export const departmentRoles: Record<string, EmployeeRole[]> = {
  'Business Development': ['Employee', 'Manager'],
  Sales: ['Employee', 'Manager'],
  'Finance Operations': ['Employee', 'Manager'],
  'Document Verification': ['Employee', 'Manager', 'Document Reviewer'],
  'Customer Support': ['Employee', 'Manager'],
  Management: ['Employee', 'Manager', 'Admin'],
  'IT / Technical': ['Employee', 'Manager'],
  Other: ['Employee', 'Manager'],
}
