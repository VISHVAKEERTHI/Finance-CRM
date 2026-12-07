export type InterestType = 'Reducing Balance' | 'Flat'

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

export function getLocalDateISO(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDaysToDateISO(date: string, days: number): string {
  const parsedDate = new Date(`${date}T00:00:00Z`)
  parsedDate.setUTCDate(parsedDate.getUTCDate() + days)
  return parsedDate.toISOString().slice(0, 10)
}

export function calculateDaysPastDue(dueDate: string, paidAmount: number, totalAmount: number, today = getLocalDateISO()): number {
  if (roundMoney(paidAmount) >= roundMoney(totalAmount)) return 0
  const due = Date.parse(`${dueDate}T00:00:00Z`)
  const current = Date.parse(`${today}T00:00:00Z`)
  if (!Number.isFinite(due) || !Number.isFinite(current) || current <= due) return 0
  return Math.floor((current - due) / 86400000)
}

export type InstallmentScheduleItem = {
  installment_number: number
  due_date: string
  opening_balance: number
  principal_amount: number
  interest_amount: number
  total_installment: number
  closing_balance: number
}

export type LoanCalculationSummary = {
  principalAmount: number
  interestRate: number
  tenureMonths: number
  interestType: InterestType
  emiAmount: number
  totalInterest: number
  totalRepayable: number
  maturityDate: string
  schedule: InstallmentScheduleItem[]
}

/**
 * Calculates standard Equated Monthly Installment (EMI)
 */
export function calculateEMI(
  principal: number,
  annualRatePercentage: number,
  tenureMonths: number,
  interestType: InterestType = 'Reducing Balance'
): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualRatePercentage) || !Number.isInteger(tenureMonths) || principal <= 0 || annualRatePercentage < 0 || tenureMonths <= 0) return 0
  if (interestType !== 'Flat' && interestType !== 'Reducing Balance') return 0
  if (annualRatePercentage === 0) return roundMoney(principal / tenureMonths)

  if (interestType === 'Flat') {
    const totalInterest = roundMoney((principal * annualRatePercentage * (tenureMonths / 12)) / 100)
    const totalPayable = principal + totalInterest
    return roundMoney(totalPayable / tenureMonths)
  }

  // Reducing Balance Formula: P * r * (1+r)^n / ((1+r)^n - 1)
  const monthlyRate = annualRatePercentage / (12 * 100)
  const factor = Math.pow(1 + monthlyRate, tenureMonths)
  const emi = (principal * monthlyRate * factor) / (factor - 1)
  return roundMoney(emi)
}

/**
 * Adds months to a YYYY-MM-DD date safely
 */
export function addMonthsToDate(dateStr: string, monthsToAdd: number): string {
  if (!dateStr || !Number.isInteger(monthsToAdd)) return ''
  const parts = dateStr.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return ''
  const [year, month, day] = parts
  const parsed = new Date(year, month - 1, day)
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return ''
  // Clamp to the last valid day of the target month (e.g. Jan 31 -> Feb 28/29).
  const targetMonth = month - 1 + monthsToAdd
  const lastDay = new Date(year, targetMonth + 1, 0).getDate()
  const date = new Date(year, targetMonth, Math.min(day, lastDay))
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Generates month-by-month loan amortization schedule
 */
export function generateAmortizationSchedule(
  principal: number,
  annualRatePercentage: number,
  tenureMonths: number,
  interestType: InterestType = 'Reducing Balance',
  firstEmiDateStr: string
): InstallmentScheduleItem[] {
  const schedule: InstallmentScheduleItem[] = []
  if (!Number.isFinite(principal) || !Number.isFinite(annualRatePercentage) || !Number.isInteger(tenureMonths) || principal <= 0 || annualRatePercentage < 0 || tenureMonths <= 0 || tenureMonths > 600 || !firstEmiDateStr) return schedule
  if (interestType !== 'Flat' && interestType !== 'Reducing Balance') return schedule

  const emi = calculateEMI(principal, annualRatePercentage, tenureMonths, interestType)
  let currentBalance = principal

  if (interestType === 'Flat') {
    const totalInterest = roundMoney((principal * annualRatePercentage * (tenureMonths / 12)) / 100)
    const monthlyPrincipal = Math.floor((principal / tenureMonths) * 100) / 100
    const monthlyInterest = Math.floor((totalInterest / tenureMonths) * 100) / 100

    let principalSum = 0

    for (let i = 1; i <= tenureMonths; i++) {
      const isLast = i === tenureMonths
      const opening = currentBalance
      
      const pAmt = isLast ? roundMoney(principal - principalSum) : monthlyPrincipal
      principalSum += pAmt
      
      const iAmt = isLast 
        ? roundMoney(totalInterest - monthlyInterest * (tenureMonths - 1)) 
        : monthlyInterest
        
      const installmentTotal = roundMoney(pAmt + iAmt)
      const closing = isLast ? 0 : Math.max(0, roundMoney(opening - pAmt))
      currentBalance = closing

      schedule.push({
        installment_number: i,
        due_date: addMonthsToDate(firstEmiDateStr, i - 1),
        opening_balance: opening,
        principal_amount: pAmt,
        interest_amount: iAmt,
        total_installment: installmentTotal,
        closing_balance: closing,
      })
    }

    return schedule
  }

  // Reducing Balance Schedule
  const monthlyRate = annualRatePercentage / (12 * 100)

  for (let i = 1; i <= tenureMonths; i++) {
    const isLast = i === tenureMonths
    const opening = currentBalance

    if (isLast) {
      const iAmt = roundMoney(opening * monthlyRate)
      const pAmt = opening
      const installmentTotal = roundMoney(pAmt + iAmt)
      schedule.push({
        installment_number: i,
        due_date: addMonthsToDate(firstEmiDateStr, i - 1),
        opening_balance: opening,
        principal_amount: pAmt,
        interest_amount: iAmt,
        total_installment: installmentTotal,
        closing_balance: 0,
      })
      break
    }

    const iAmt = roundMoney(opening * monthlyRate)
    const pAmt = Math.min(opening, Math.max(0, roundMoney(emi - iAmt)))
    const installmentTotal = roundMoney(pAmt + iAmt)
    const closing = Math.max(0, roundMoney(opening - pAmt))
    currentBalance = closing

    schedule.push({
      installment_number: i,
      due_date: addMonthsToDate(firstEmiDateStr, i - 1),
      opening_balance: opening,
      principal_amount: pAmt,
      interest_amount: iAmt,
      total_installment: installmentTotal,
      closing_balance: closing,
    })
  }

  return schedule
}

/**
 * Calculates full summary of loan terms and schedules
 */
export function calculateLoanSummary(
  principal: number,
  annualRatePercentage: number,
  tenureMonths: number,
  interestType: InterestType = 'Reducing Balance',
  firstEmiDateStr: string = getLocalDateISO()
): LoanCalculationSummary {
  const emiAmount = calculateEMI(principal, annualRatePercentage, tenureMonths, interestType)
  const schedule = generateAmortizationSchedule(
    principal,
    annualRatePercentage,
    tenureMonths,
    interestType,
    firstEmiDateStr
  )

  // Keep paise precision; database columns use numeric(14,2).
  const totalInterest = Math.round(
    schedule.reduce((sum, item) => sum + item.interest_amount, 0) * 100
  ) / 100
  const totalRepayable = roundMoney(principal + totalInterest)
  const maturityDate = schedule.length > 0 
    ? schedule[schedule.length - 1].due_date 
    : addMonthsToDate(firstEmiDateStr, tenureMonths)

  return {
    principalAmount: principal,
    interestRate: annualRatePercentage,
    tenureMonths,
    interestType,
    emiAmount,
    totalInterest,
    totalRepayable,
    maturityDate,
    schedule,
  }
}
