import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * The real validator (scripts/validate-questions.mjs, run by `npm run validate`
 * and prebuild) on a copy of the AZ-900 bank with one question broken at a
 * time: each AZ-900 format rule must fail the
 * run with its own message, and the untouched bank must pass. The rule
 * functions themselves are unit tested in questionFormats.test.ts; this proves
 * the validator wires every one of them in.
 */

type Q = Record<string, unknown>
type Bank = Q[][] // index 0 = domain1.json

const SCRIPT = join(process.cwd(), 'scripts', 'validate-questions.mjs')
const SOURCE = join(process.cwd(), 'src', 'data', 'az-900')
let root = ''

function readBank(): Bank {
  return [1, 2, 3].map(n => JSON.parse(readFileSync(join(SOURCE, `domain${n}.json`), 'utf8')) as Q[])
}

/** Write `bank` as the az-900 copy under the temp data dir and run the validator on it. */
function runOn(bank: Bank) {
  bank.forEach((questions, i) => {
    writeFileSync(join(root, 'az-900', `domain${i + 1}.json`), JSON.stringify(questions, null, 2))
  })
  const r = spawnSync(process.execPath, [SCRIPT], {
    env: { ...process.env, VALIDATE_DATA_DIR: root },
    encoding: 'utf8',
  })
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` }
}

/** A copy of the seed bank with question `id` changed by `edit`. */
function withEdit(id: string, edit: (q: Q) => void): Bank {
  const bank = readBank()
  const q = bank.flat().find(x => x.id === id)
  if (!q) throw new Error(`no ${id} in the az-900 seed bank`)
  edit(q)
  return bank
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'validate-az900-'))
  cpSync(SOURCE, join(root, 'az-900'), { recursive: true })
})

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

it('checks Nimbus labels in the exam file against the bank on disk', () => {
  const folder = join(root, 'nb-100')
  mkdirSync(folder)
  try {
    writeFileSync(join(folder, 'domain1.json'), '[]')
    writeFileSync(join(folder, 'exam.json'), JSON.stringify({
      code: 'nb-100', labels: { total: '5+', domains: { 1: '2+' } },
    }))
    const { status, out } = runOn(readBank())
    expect(out).toContain('nb-100/exam.json: total label "5+" is above the real count of 0')
    expect(out).toContain('nb-100/exam.json: domain 1 label "2+" is above the real count of 0')
    expect(status).toBe(1)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

describe('validate-questions on the AZ-900 bank', () => {
  it('passes the bank as it is', () => {
    const { status, out } = runOn(readBank())
    expect(out).toMatch(/az-900: \d+ unique questions/)
    expect(out).toContain('All questions valid.')
    expect(status).toBe(0)
  })

  it('passes a matching question that reuses a target when reuseTargets is set', () => {
    const { status, out } = runOn(withEdit('az-q027', q => {
      q.reuseTargets = true
      q.correctMatches = { A: '2', B: '2', C: '1', D: '3' }
    }))
    expect(out).toContain('All questions valid.')
    expect(status).toBe(0)
  })

  it('passes the allowlisted dotted names Microsoft.Storage and Az.Storage', () => {
    const { status, out } = runOn(withEdit('az-q021', q => {
      q.explanation = `${q.explanation as string} Microsoft.Storage and Az.Storage are named here.`
    }))
    expect(out).toContain('All questions valid.')
    expect(status).toBe(0)
  })

  const failures: [string, string, (q: Q) => void, string][] = [
    ['yesno with 2 statements', 'az-q008', q => {
      q.statements = (q.statements as string[]).slice(0, 2)
      q.correctYesNo = (q.correctYesNo as boolean[]).slice(0, 2)
    }, 'yesno needs exactly 3 statements for az-900, has 2'],
    ['yesno with a key per statement missing', 'az-q008', q => { q.correctYesNo = [true, false] },
      'correctYesNo has 2 values for 3 statements'],
    ['yesno with a filled option', 'az-q008', q => { q.options = { A: 'Yes', B: 'No', C: '', D: '' } },
      'yesno options must all be empty strings'],
    ['yesno with an answer key', 'az-q008', q => { q.answer = 'A' }, 'yesno answer must be an empty string'],
    ['dropdown with no blank', 'az-q026', q => { q.question = 'Checking a password is called what?' },
      'display "dropdown" needs exactly one ____ blank in the question, found 0'],
    ['dropdown on a choose two', 'az-q002', q => { q.display = 'dropdown'; q.question = `${q.question as string} ____` },
      'display "dropdown" is only for single questions, this one is multi'],
    ['an unknown display', 'az-q026', q => { q.display = 'radio' }, 'invalid display "radio"'],
    ['matching that reuses a target without reuseTargets', 'az-q027', q => {
      q.correctMatches = { A: '2', B: '2', C: '1', D: '3' }
    }, 'correctMatches must be one-to-one'],
    ['matching with reuseTargets on one target only', 'az-q027', q => {
      q.reuseTargets = true
      q.correctMatches = { A: '2', B: '2', C: '2', D: '2' }
    }, 'correctMatches with reuseTargets must use at least 2 distinct targets, uses 1'],
    ['reuseTargets on a single', 'az-q021', q => { q.reuseTargets = true },
      'reuseTargets is only for matching questions'],
    ['a question with no learnUrl', 'az-q021', q => { delete q.learnUrl },
      'learnUrl is required on every az-900 question'],
    ['a learnUrl off Microsoft Learn', 'az-q021', q => { q.learnUrl = 'https://docs.aws.amazon.com/' },
      'must be an https link on learn.microsoft.com or azure.microsoft.com'],
    ['an unknown type', 'az-q021', q => { q.type = 'truefalse' }, 'invalid type "truefalse"'],
    ['a single with an empty option', 'az-q001', q => { (q.options as Record<string, string>).C = '' },
      'option C is an empty string (a 3-option question leaves the key out)'],
    ['a dropdown typed single with isMultiAnswer true', 'az-q014', q => { q.type = 'single'; q.isMultiAnswer = true },
      'type "single" needs isMultiAnswer false'],
    ['a yesno with isMultiAnswer "false" as text', 'az-q008', q => { q.isMultiAnswer = 'false' },
      'isMultiAnswer must be true or false, is "false"'],
    ['a yesno with an empty options object', 'az-q008', q => { q.options = {} },
      'yesno options must be an object with A, B, C and D all empty strings'],
    ['a yesno with options as an array', 'az-q008', q => { q.options = [] }, 'missing options object'],
    ['an empty explanation', 'az-q001', q => { q.explanation = '' },
      'explanation is required on every az-900 question'],
    ['a missing space after a period', 'az-q021', q => { q.explanation = `${q.explanation as string} It scales.Reducing cost.` },
      'missing space after period ("...s.R...")'],
  ]

  it.each(failures)('fails %s (%s)', (_name, id, edit, message) => {
    const { status, out } = runOn(withEdit(id, edit))
    expect(out).toContain(`(${id}): `)
    expect(out).toContain(message)
    expect(status).toBe(1)
  })
})
