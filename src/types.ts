export const ATTRIBUTES = ['力', '知性', '性格', '端麗さ', 'カリスマ性', '将来性'] as const
export type AttributeName = (typeof ATTRIBUTES)[number]
export type ActionKind = '継続' | 'Todo' | '逆アクション'
export type Frequency = '毎日' | '曜日指定'

export type AttributeAllocation = { name: AttributeName; ratio: number }

export interface ActionItem {
  id: string
  name: string
  kind: ActionKind
  frequency: Frequency
  weekday?: number
  allocations: AttributeAllocation[]
  weight: number
  amount: 1 | 2 | 3
  active: boolean
  createdAt: string
}

export interface ExecutionRecord {
  id: string
  actionId: string
  date: string
  result: '達成' | '未達成' | '実行してしまった'
}

export interface ExpChange {
  id: string
  date: string
  attribute: AttributeName
  delta: number
  recordId: string
}

export interface LvHistory {
  id: string
  date: string
  attribute: AttributeName
  lv: number
}

export interface AppSettings {
  id: 'settings'
  restWeekday: number | null
  lastMissCheckDate: string | null
  initialLv: Record<AttributeName, number>
  initialSetupComplete: boolean
  apiKey: string
}

export interface ExportData {
  version: 1
  exportedAt: string
  actions: ActionItem[]
  records: ExecutionRecord[]
  expChanges: ExpChange[]
  lvHistory: LvHistory[]
  settings: AppSettings[]
}

export interface SurveyAnswer {
  id: string
  questionId: number
  answer: number
  answeredAt: string
}

export interface FollowUp {
  id: string
  actionId: string
  question: string
  answer: string
  answeredAt: string
}
