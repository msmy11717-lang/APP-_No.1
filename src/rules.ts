import type { AttributeName, AttributeAllocation } from './types'
import { ATTRIBUTES } from './types'

export function amountMultiplier(amount: 1 | 2 | 3) {
  return amount === 1 ? 1 : amount === 2 ? 1.5 : 2
}

export function awardPoints(weight: number, amount: 1 | 2 | 3) {
  return Math.round(10 * weight * amountMultiplier(amount))
}

export function splitPoints(total: number, allocations: AttributeAllocation[]) {
  const sum = allocations.reduce((n, item) => n + item.ratio, 0)
  if (!sum) return allocations.map(item => ({ name: item.name, delta: 0 }))
  return allocations.map(item => ({ name: item.name, delta: Math.round(total * item.ratio / sum) }))
}

export function lvFromExp(initialLv: number, exp: number) {
  return Math.max(0, Math.min(100, initialLv + Math.floor(exp / 100)))
}

export function expNeededForNextLv(exp: number) {
  return 100 - ((exp % 100 + 100) % 100)
}

export function clampDayDecrease(delta: number) {
  return Math.max(-50, delta)
}

export function toDateKey(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDays(dateKey: string, days: number) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

export function emptyExp(initialLv: Record<AttributeName, number>) {
  return Object.fromEntries(ATTRIBUTES.map(name => [name, 0])) as Record<AttributeName, number>
}
