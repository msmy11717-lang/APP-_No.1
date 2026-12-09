import { describe, expect, it, vi } from 'vitest'
import { SURVEY_QUESTIONS, suggestedWeight, adjustedWeightByCompletion, needsFollowupByCompletion } from './survey'
import { completionRateForPeriod } from './survey'
import { judgeWithGemini } from './gemini'

describe('段階1b', () => {
  it('アンケートは属性別18問と共通2問の計20問', () => {
    expect(SURVEY_QUESTIONS).toHaveLength(20)
    expect(SURVEY_QUESTIONS.filter(q => q.attribute === '共通')).toHaveLength(2)
  })

  it('アンケート回答から重みの初期値を提案する', () => {
    expect(suggestedWeight([5, 5, 5])).toBe(1)
    expect(suggestedWeight([1, 1, 1])).toBe(5)
    expect(suggestedWeight([3, 3, 3])).toBe(3)
  })

  it('回答がない属性では中間の重み3を提案する', () => {
    expect(suggestedWeight([])).toBe(3)
  })

  it('達成率90%以上なら重みを1下げる', () => {
    expect(adjustedWeightByCompletion(3, 0.9)).toBe(2)
    expect(adjustedWeightByCompletion(1, 1)).toBe(1)
  })

  it('達成率30%未満なら追加QAを行う', () => {
    expect(needsFollowupByCompletion(0.29)).toBe(true)
    expect(needsFollowupByCompletion(0.3)).toBe(false)
  })

  it('直近4週間の予定曜日と休息日を除外して達成率を計算する', () => {
    expect(completionRateForPeriod({
      actionCreatedAt: '2026-12-01T10:00:00.000Z',
      frequency: '曜日指定',
      weekday: 1,
      restWeekday: null,
      records: [
        { date: '2026-12-07', result: '達成' },
        { date: '2026-11-30', result: '未達成' },
      ],
      today: '2026-12-09',
    })).toBe(1)
  })

  it('Geminiリクエスト本文にAPIキーを含めない', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        attributes: [{ name: '力', ratio: 1 }], weight: 3, amount: 1,
        needs_question: false, question: null, reason: '運動の行動です',
      }) }] } }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    await judgeWithGemini({
      action: '筋トレ', type: '継続', frequency: '毎日',
      survey: { '力': [3], '共通': [4] }, followups: [], apiKey: 'secret-test-key',
    })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).not.toContain('secret-test-key')
    expect(options.headers['x-goog-api-key']).toBe('secret-test-key')
    expect(options.body).not.toContain('secret-test-key')
    vi.unstubAllGlobals()
  })
})
