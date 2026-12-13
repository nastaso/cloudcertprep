import { describe, it, expect } from 'vitest'
import { loadAllQuestions } from './questions'
import { REMOVED_QUESTIONS } from './removed'
import { getCertDomains } from './certifications'
import { formatIsoDay } from '../lib/formatting'

describe('removed questions', () => {
  it.each(Object.keys(REMOVED_QUESTIONS))('%s: none is still in the bank, and each has a date, a reason and a link', async (cert) => {
    const live = new Set((await loadAllQuestions(cert)).map((q) => q.id))
    for (const q of REMOVED_QUESTIONS[cert]) {
      expect(live.has(q.id), `${q.id} is in the bank and in removed.json`).toBe(false)
      expect(Object.keys(getCertDomains(cert))).toContain(String(q.domainId))
      expect(q.question && q.explanation).toBeTruthy()
      for (const key of [q.answer].flat()) expect(Object.keys(q.options)).toContain(key)
      expect(q.removed?.on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(formatIsoDay(q.removed!.on)).not.toBe('Invalid Date')
      expect(q.removed?.reason).toMatch(/\.$/)
      expect(q.removed?.url).toMatch(/^https:\/\/github\.com\/nastaso\/cloudcertprep\/pull\/\d+$/)
    }
  })

  it('keeps aif-q329 for old Cloud Practitioner exams', () => {
    expect(REMOVED_QUESTIONS['clf-c02'].map((q) => q.id)).toContain('aif-q329')
  })
})
