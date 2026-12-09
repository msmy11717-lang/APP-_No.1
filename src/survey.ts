import type { AttributeName } from './types'

export type SurveyQuestion = { id: number; attribute: AttributeName | '共通'; text: string }

export const SURVEY_QUESTIONS: SurveyQuestion[] = [
  { id: 1, attribute: '力', text: '筋トレをする' },
  { id: 2, attribute: '力', text: '階段を使う、歩くなど日常で体を動かす' },
  { id: 3, attribute: '力', text: '汗をかくほどの運動をする' },
  { id: 4, attribute: '知性', text: '本を読む' },
  { id: 5, attribute: '知性', text: '動画や講座で新しいことを学ぶ' },
  { id: 6, attribute: '知性', text: '外国語を勉強する' },
  { id: 7, attribute: '性格', text: '困っている人を手伝う' },
  { id: 8, attribute: '性格', text: '身近な人に感謝を言葉で伝える' },
  { id: 9, attribute: '性格', text: '人の話を最後まで聞く' },
  { id: 10, attribute: '端麗さ', text: 'スキンケアをする' },
  { id: 11, attribute: '端麗さ', text: '服装や髪型を整える' },
  { id: 12, attribute: '端麗さ', text: '食事の内容や量に気をつける' },
  { id: 13, attribute: 'カリスマ性', text: '部屋の掃除や片付けをする' },
  { id: 14, attribute: 'カリスマ性', text: '決まった時間に起きる' },
  { id: 15, attribute: 'カリスマ性', text: '部屋のインテリアを整える' },
  { id: 16, attribute: '将来性', text: '家計や資産の管理をする' },
  { id: 17, attribute: '将来性', text: '仕事やキャリアについて勉強・計画する' },
  { id: 18, attribute: '将来性', text: '将来のために今の楽しみを我慢する' },
  { id: 19, attribute: '共通', text: '新しい習慣を始める' },
  { id: 20, attribute: '共通', text: '一度決めたことを毎日続ける' },
]

export function suggestedWeight(answerValues: number[]) {
  if (!answerValues.length) return 3
  const average = answerValues.reduce((sum, value) => sum + value, 0) / answerValues.length
  return Math.max(1, Math.min(5, 6 - Math.round(average)))
}

export function adjustedWeightByCompletion(currentWeight: number, completionRate: number) {
  if (completionRate >= 0.9) return Math.max(1, currentWeight - 1)
  return currentWeight
}

export function needsFollowupByCompletion(completionRate: number) {
  return completionRate < 0.3
}

export function completionRateForPeriod(input: {
  actionCreatedAt: string
  frequency: '毎日' | '曜日指定'
  weekday?: number
  restWeekday: number | null
  records: { date: string; result: string }[]
  today: string
}) {
  const firstDay = input.actionCreatedAt.slice(0, 10) > addDays(input.today, -28)
    ? input.actionCreatedAt.slice(0, 10)
    : addDays(input.today, -28)
  const lastDay = addDays(input.today, -1)
  let scheduled = 0
  let completed = 0

  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    const weekday = new Date(`${day}T12:00:00`).getDay()
    if (input.restWeekday === weekday) continue
    if (input.frequency === '曜日指定' && input.weekday !== weekday) continue
    scheduled += 1
    if (input.records.some(record => record.date === day && record.result === '達成')) completed += 1
  }

  return scheduled === 0 ? null : completed / scheduled
}

function addDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
