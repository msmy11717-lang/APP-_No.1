import type { AttributeName, AttributeAllocation } from './types'

export type Judgement = {
  attributes: AttributeAllocation[]
  weight: number
  amount: 1 | 2 | 3
  needs_question: boolean
  question: string | null
  reason: string
}

export async function judgeWithGemini(input: {
  action: string
  type: '継続' | 'Todo' | '逆アクション'
  frequency: '毎日' | '曜日指定'
  survey: Record<string, number[]>
  followups: { question: string; answer: string }[]
  apiKey: string
}): Promise<Judgement> {
  const { apiKey, ...safeInput } = input
  const prompt = `次の行動を判定し、必ずJSONだけを返してください。\n入力: ${JSON.stringify(safeInput)}\n出力形式: {"attributes":[{"name":"力","ratio":0.7}],"weight":3,"amount":1,"needs_question":false,"question":null,"reason":"短い理由"}\n属性名は 力,知性,性格,端麗さ,カリスマ性,将来性 のみ。ratioの合計は1。weightは1〜5。amountは1〜3。判断できない場合はneeds_question=trueにし、最大2回の短い追加質問をquestionに入れる。APIキーや個人情報は返さない。`

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
  })
  if (!response.ok) throw new Error(`Gemini API error: ${response.status}`)
  const data = await response.json()
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text
  if (!text) throw new Error('Geminiから判定を取得できませんでした')
  const parsed = JSON.parse(text) as Judgement
  const validAttributes = new Set<AttributeName>(['力', '知性', '性格', '端麗さ', 'カリスマ性', '将来性'])
  const ratioTotal = Array.isArray(parsed.attributes) ? parsed.attributes.reduce((total, item) => total + item.ratio, 0) : 0
  if (
    !Array.isArray(parsed.attributes) || parsed.attributes.length === 0 ||
    parsed.attributes.some(item => !validAttributes.has(item.name) || !Number.isFinite(item.ratio) || item.ratio < 0) ||
    Math.abs(ratioTotal - 1) > 0.02 ||
    !Number.isInteger(parsed.weight) || parsed.weight < 1 || parsed.weight > 5 ||
    ![1, 2, 3].includes(parsed.amount) || typeof parsed.needs_question !== 'boolean'
  ) {
    throw new Error('Geminiの応答形式が不正です')
  }
  return parsed
}
