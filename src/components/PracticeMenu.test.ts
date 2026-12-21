import { describe, expect, it } from 'vitest'
import { CERTIFICATIONS } from '../data/certifications'
import { itemsFor } from './practice-menu-items'

// The AZ-900 rows are listed only when the switch is on, so these cases use the
// live form of the entry whatever the switch says today.
const az = { ...CERTIFICATIONS['az-900'], status: 'active' as const }
const clf = CERTIFICATIONS['clf-c02']

describe('Practice menu items', () => {
  it('gives the Dashboard link to every exam but a hidden one, when signed in', () => {
    expect(itemsFor(clf, true).map(i => i.label)).toEqual(['Dashboard', 'Practice exam', 'Domain practice'])
    expect(itemsFor(az, true).map(i => i.label)).toEqual(['Dashboard', 'Practice exam', 'Skill area practice'])
    expect(itemsFor({ ...az, status: 'local' }, true).map(i => i.label)).toEqual(['Practice exam', 'Skill area practice'])
    expect(itemsFor(az, false).map(i => i.label)).toEqual(['Practice exam', 'Skill area practice'])
  })

  it('uses the exam format independently of the provider', () => {
    expect(itemsFor({ ...clf, examFormat: undefined }, false)[0].desc).toBe('65 questions, timed, scored')
    expect(itemsFor({ ...az, examFormat: clf.examFormat }, false)[0].desc).toBe('Full-length, timed, scored')
  })

  it('never calls the AZ-900 mock full length and says skill area; AWS keeps its text', () => {
    expect(itemsFor(az, false).map(i => i.desc)).toEqual(['36 questions, timed, scored', 'One skill area at a time'])
    expect(itemsFor(clf, false).map(i => i.desc)).toEqual(['Full-length, timed, scored', 'One domain at a time'])
  })
})
