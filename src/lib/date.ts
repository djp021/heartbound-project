import type { ISODate } from '../types'

export function isoToday(): ISODate {
  const d = new Date()
  const yyyy = String(d.getFullYear())
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}` as ISODate
}

export function isoAddDays(date: ISODate, deltaDays: number): ISODate {
  const d = new Date(`${date}T00:00:00`)
  d.setDate(d.getDate() + deltaDays)
  const yyyy = String(d.getFullYear())
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}` as ISODate
}

export function compareIsoDates(a: ISODate, b: ISODate): number {
  // ISO date strings sort lexicographically.
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

