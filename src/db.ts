import Dexie, { type Table } from 'dexie'
import type { ActionItem, ExecutionRecord, ExpChange, LvHistory, AppSettings, SurveyAnswer, FollowUp } from './types'

export class AppDatabase extends Dexie {
  actions!: Table<ActionItem, string>
  records!: Table<ExecutionRecord, string>
  expChanges!: Table<ExpChange, string>
  lvHistory!: Table<LvHistory, string>
  settings!: Table<AppSettings, string>
  surveyAnswers!: Table<SurveyAnswer, string>
  followups!: Table<FollowUp, string>

  constructor() {
    super('selfGrowthDailyManager')
    this.version(1).stores({
      actions: 'id, kind, active, createdAt',
      records: 'id, actionId, date, result',
      expChanges: 'id, date, attribute, recordId',
      lvHistory: 'id, date, attribute',
      settings: 'id',
    })
    this.version(2).stores({
      surveyAnswers: 'id, questionId, answeredAt',
      followups: 'id, actionId, answeredAt',
    })
  }
}

export const db = new AppDatabase()

export async function ensureDefaults() {
  const existing = await db.settings.get('settings')
  if (!existing) {
    await db.settings.put({
      id: 'settings',
      restWeekday: null,
      lastMissCheckDate: null,
      initialLv: { '力': 30, '知性': 30, '性格': 30, '端麗さ': 30, 'カリスマ性': 30, '将来性': 30 },
      initialSetupComplete: false,
      apiKey: '',
    })
  } else if (existing.initialSetupComplete === undefined || existing.apiKey === undefined) {
    await db.settings.update('settings', {
      initialSetupComplete: existing.initialSetupComplete ?? false,
      apiKey: existing.apiKey ?? '',
    })
  }
}
