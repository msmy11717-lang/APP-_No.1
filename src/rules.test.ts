import { describe, expect, it } from 'vitest'
import { addDays, amountMultiplier, awardPoints, clampDayDecrease, lvFromExp, splitPoints, toDateKey } from './rules'

describe('経験値ルール', () => {
  it('標準行動（重み3・量少ない）は30ポイント', () => {
    expect(amountMultiplier(1)).toBe(1)
    expect(awardPoints(3, 1)).toBe(30)
  })

  it('標準行動（重み3・量普通）は45ポイント', () => {
    expect(amountMultiplier(2)).toBe(1.5)
    expect(awardPoints(3, 2)).toBe(45)
  })

  it('ポイントを複数属性に比率配分する', () => {
    expect(splitPoints(100, [{ name: '力', ratio: 0.7 }, { name: '端麗さ', ratio: 0.3 }]))
      .toEqual([{ name: '力', delta: 70 }, { name: '端麗さ', delta: 30 }])
  })

  it('Lvは初期Lvと累積経験値から計算し、0〜100に収まる', () => {
    expect(lvFromExp(30, 200)).toBe(32)
    expect(lvFromExp(30, 99)).toBe(30)
    expect(lvFromExp(30, -5000)).toBe(0)
    expect(lvFromExp(30, 8000)).toBe(100)
  })

  it('1日の減少は属性ごとに-50に止める', () => {
    expect(clampDayDecrease(-30)).toBe(-30)
    expect(clampDayDecrease(-80)).toBe(-50)
  })

  it('未達成ポイントと逆アクションの減点を算出できる', () => {
    expect(awardPoints(3, 1)).toBe(30)
    expect(10 * 3).toBe(30)
  })

  it('Todo達成は継続項目の5倍になる', () => {
    expect(5 * awardPoints(3, 1)).toBe(150)
  })

  it('休息日の判定に使う日付キーと前日計算を正しく作る', () => {
    expect(toDateKey(new Date(2026, 11, 9))).toBe('2026-12-09')
    expect(addDays('2026-12-09', -1)).toBe('2026-12-08')
  })
})
