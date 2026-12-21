import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analyzeExam,
  answerParts,
  findServices,
  buildMatchers,
  serviceForms,
  questionType,
  renderHtml,
  loadBank,
} from '../../scripts/coverage.mjs'

// Small made-up banks. Every question is { q, domain } as loadBank returns them.
type Q = Record<string, unknown>
const single = (id: string, domain: number, extra: Q = {}): { q: Q; domain: number } => ({
  q: { id, question: 'Q?', options: { A: 'a', B: 'b', C: 'c', D: 'd' }, answer: 'A', isMultiAnswer: false, ...extra },
  domain,
})

const twoDomains = {
  code: 'test',
  domains: [
    { id: 1, name: 'One', weightMin: 50, weightMax: 50 },
    { id: 2, name: 'Two', weightMin: 50, weightMax: 50 },
  ],
  tasks: [],
  services: null,
}

describe('domains', () => {
  it('counts, shares, expected counts and under/over flags', () => {
    const bank = [...Array.from({ length: 8 }, (_, i) => single(`d1-${i}`, 1)), single('d2-0', 2), single('d2-1', 2)]
    const r = analyzeExam(twoDomains, bank)
    expect(r.summary.total).toBe(10)
    expect(r.domains.map((d: { count: number }) => d.count)).toEqual([8, 2])
    expect(r.domains.map((d: { share: number }) => d.share)).toEqual([80, 20])
    expect(r.domains.map((d: { expected: number }) => d.expected)).toEqual([5, 5])
    expect(r.domains.map((d: { flag: string }) => d.flag)).toEqual(['over', 'under'])
  })

  it('a share inside the range plus the tolerance is ok, outside is flagged', () => {
    const exam = { ...twoDomains, domains: [{ id: 1, name: 'One', weightMin: 25, weightMax: 30 }, { id: 2, name: 'Two', weightMin: 70, weightMax: 75 }] }
    // 32% in domain 1: 2 points over 30 is ok at tolerance 2, flagged at tolerance 1
    const bank = [...Array.from({ length: 8 }, (_, i) => single(`a${i}`, 1)), ...Array.from({ length: 17 }, (_, i) => single(`b${i}`, 2))]
    expect(analyzeExam(exam, bank, { tolerance: 2 }).domains[0]).toMatchObject({ share: 32, flag: 'ok', expectedMin: 6.3, expectedMax: 7.5 })
    expect(analyzeExam(exam, bank, { tolerance: 1 }).domains[0].flag).toBe('over')
    // 68% in domain 2: 2 points under 70 is ok at tolerance 2, flagged at tolerance 1
    expect(analyzeExam(exam, bank, { tolerance: 2 }).domains[1]).toMatchObject({ share: 68, flag: 'ok' })
    expect(analyzeExam(exam, bank, { tolerance: 1 }).domains[1].flag).toBe('under')
  })

  it('a question in a domain the exam does not list is counted apart', () => {
    const r = analyzeExam(twoDomains, [single('x', 1), single('lost', 9)])
    expect(r.unknownDomain).toEqual(['lost'])
    expect(r.domains[0].count + r.domains[1].count).toBe(1)
  })

  it('compares the share before rounding: 109 of 419 (26.01%) is over 24 plus 2', () => {
    const exam = { ...twoDomains, domains: [{ id: 1, name: 'One', weightMin: 76, weightMax: 76 }, { id: 2, name: 'Two', weightMin: 24, weightMax: 24 }] }
    const bank = [...Array.from({ length: 310 }, (_, i) => single(`a${i}`, 1)), ...Array.from({ length: 109 }, (_, i) => single(`b${i}`, 2))]
    const r = analyzeExam(exam, bank)
    expect(r.domains[1]).toMatchObject({ share: 26, flag: 'over' })
    expect(r.domains[0]).toMatchObject({ share: 74, flag: 'under' })
  })

  it('a single-file bank without domainId says so on the page', () => {
    const r = analyzeExam(twoDomains, [{ q: { id: 'a', question: 'q', options: { A: 'x' }, answer: 'A' }, domain: NaN }])
    expect(r.summary.unknownDomain).toBe(1)
    expect(renderHtml({ generated: 'now', exams: [r] })).toContain('1 of 1 questions are in no listed domain')
  })

  it('an empty bank flags nothing', () => {
    const exam = { ...twoDomains, tasks: [{ id: '1.1', domainId: 1, name: 't' }, { id: '2.1', domainId: 2, name: 'u' }] }
    const r = analyzeExam(exam, [])
    expect(r.summary).toMatchObject({ total: 0, gaps: null, overweight: null, domainsOff: 0 })
  })

  it('duplicate ids are listed', () => {
    const r = analyzeExam(twoDomains, [single('x5', 1), single('x5', 2), single('y', 1)])
    expect(r.duplicateIds).toEqual(['x5'])
    expect(r.summary.duplicateIds).toBe(1)
    expect(renderHtml({ generated: 'now', exams: [r] })).toContain('1 ids are used by more than one question')
  })
})

describe('task statements', () => {
  const exam = {
    code: 't',
    domains: [{ id: 1, name: 'One', weightMin: 100, weightMax: 100 }],
    tasks: ['1.1', '1.2', '1.3', '1.4'].map((id) => ({ id, domainId: 1, name: `task ${id}` })),
    services: null,
  }
  const tagged = (task: string, n: number) => Array.from({ length: n }, (_, i) => single(`${task}-${i}`, 1, { taskStatement: task }))

  it('under 90% tagged the tasks are not judged', () => {
    // 3 of 10 tagged: a task with 3 would read as overweight against a split of 0.75
    const r = analyzeExam(exam, [...tagged('1.1', 3), ...Array.from({ length: 7 }, (_, i) => single(`u${i}`, 1))])
    expect(r.tasksJudged).toBe(false)
    expect(r.tasks.map((t: { flag: string }) => t.flag)).toEqual(['few tags', 'few tags', 'few tags', 'few tags'])
    expect(r.summary).toMatchObject({ gaps: null, overweight: null, untaggedTask: 7 })
    expect(renderHtml({ generated: 'now', exams: [r] })).toContain('so tasks are not judged')
  })

  it('a task tag of the wrong type is listed as unknown, not untagged', () => {
    const r = analyzeExam(exam, [single('x5', 1, { taskStatement: 1.1 }), single('n', 1, { taskStatement: null })])
    expect(r.unknownTask).toEqual([{ id: 'x5', task: '1.1 (number, not text)' }])
    expect(r.untaggedTask).toEqual(['n'])
  })

  it('a tag from another domain does not fill the task', () => {
    const two = { ...exam, domains: [{ id: 1, name: 'One', weightMin: 50, weightMax: 50 }, { id: 2, name: 'Two', weightMin: 50, weightMax: 50 }], tasks: [{ id: '1.1', domainId: 1, name: 'a' }, { id: '2.1', domainId: 2, name: 'b' }] }
    const r = analyzeExam(two, [single('a', 1, { taskStatement: '1.1' }), single('b', 2, { taskStatement: '1.1' })])
    expect(r.tasks[0]).toMatchObject({ count: 1, shareOfDomain: 100 })
    expect(r.tasks[1]).toMatchObject({ count: 0, flag: 'gap' })
    expect(r.taskDomainMismatch).toEqual([{ id: 'b', task: '1.1', domain: 2 }])
  })

  it('flags gap (0 or under half the even split) and overweight (over twice it)', () => {
    // 20 tagged questions, 4 tasks: even split 5, gap under 2.5, overweight over 10
    const r = analyzeExam(exam, [...tagged('1.2', 2), ...tagged('1.3', 11), ...tagged('1.4', 7)])
    const flags = Object.fromEntries(r.tasks.map((t: { id: string; flag: string }) => [t.id, t.flag]))
    expect(flags).toEqual({ '1.1': 'gap', '1.2': 'gap', '1.3': 'overweight', '1.4': 'ok' })
    expect(r.tasks[0].evenSplit).toBe(5)
    expect(r.tasks[2].shareOfDomain).toBe(55)
    expect(r.summary).toMatchObject({ gaps: 2, overweight: 1 })
  })

  it('exactly half and exactly twice the split are not flagged', () => {
    // 4 tasks, 16 tagged: split 4; 2 is half (ok), 8 is twice (ok)
    const r = analyzeExam(exam, [...tagged('1.1', 2), ...tagged('1.2', 8), ...tagged('1.3', 3), ...tagged('1.4', 3)])
    expect(r.tasks.map((t: { flag: string }) => t.flag)).toEqual(['ok', 'ok', 'ok', 'ok'])
  })

  it('counts and lists untagged, unknown and other-domain task tags without failing', () => {
    const r = analyzeExam(
      { ...exam, domains: [...exam.domains, { id: 2, name: 'Two', weightMin: 0, weightMax: 0 }] },
      [single('no-tag', 1), single('empty', 1, { taskStatement: '' }), single('bad', 1, { taskStatement: '9.9' }), single('moved', 2, { taskStatement: '1.1' })],
    )
    expect(r.untaggedTask).toEqual(['no-tag', 'empty'])
    expect(r.summary.untaggedTask).toBe(2)
    expect(r.unknownTask).toEqual([{ id: 'bad', task: '9.9' }])
    expect(r.taskDomainMismatch).toEqual([{ id: 'moved', task: '1.1', domain: 2 }])
    expect(r.taggedTask).toBe(1)
  })
})

describe('services', () => {
  const vocab = [
    { name: 'Azure Blob Storage', aliases: ['Blob storage'] },
    { name: 'Azure Monitor', aliases: [] },
    { name: 'Azure Monitor alerts', aliases: [] },
    { name: 'Azure Files', aliases: [] },
    { name: 'Azure File Sync', aliases: [] },
    { name: 'Azure Arc', aliases: [] },
  ]
  const exam = { code: 's', domains: [{ id: 1, name: 'One', weightMin: 100, weightMax: 100 }], tasks: [], services: vocab }
  const q = (id: string, opts: Record<string, string>, answer: string | string[], extra: Q = {}) => ({
    q: { id, question: 'Which one?', options: opts, answer, isMultiAnswer: Array.isArray(answer), ...extra },
    domain: 1,
  })
  const row = (r: { services: { name: string }[] }, name: string) => r.services.find((s) => s.name === name)

  it('right through an alias, wrong only, stem only, never correct, never used', () => {
    const r = analyzeExam(exam, [
      q('q1', { A: 'Blob storage', B: 'Azure Files' }, 'A', { services: ['Azure Blob Storage'] }),
      q('q2', { A: 'Azure Monitor', B: 'Azure Files' }, 'A'),
      q('q3', { A: 'x', B: 'y' }, 'A', { question: 'You use Azure Files. Which tier?' }),
    ])
    expect(row(r, 'Azure Blob Storage')).toMatchObject({ tagged: ['q1'], right: ['q1'], wrongOnly: [], flag: 'ok' })
    expect(row(r, 'Azure Files')).toMatchObject({ right: [], namedOnly: ['q3'], wrongOnly: ['q1', 'q2'], flag: 'never correct' })
    expect(row(r, 'Azure Monitor')).toMatchObject({ right: ['q2'], flag: 'ok' })
    expect(row(r, 'Azure Arc')).toMatchObject({ tagged: [], right: [], namedOnly: [], wrongOnly: [], flag: 'never used' })
    expect(r.untaggedServices).toEqual(['q2', 'q3'])
    expect(r.summary).toMatchObject({ neverCorrect: 1, neverUsed: 3, untaggedServices: 2 })
  })

  it('a name inside a longer service name does not count', () => {
    const m = buildMatchers(vocab)
    expect([...findServices('Create Azure Monitor alerts for the VM', m)]).toEqual(['Azure Monitor alerts'])
    expect([...findServices('Azure Monitor and Azure Monitor alerts', m)].sort()).toEqual(['Azure Monitor', 'Azure Monitor alerts'])
    expect([...findServices('Use Azure File Sync', m)]).toEqual(['Azure File Sync'])
    expect([...findServices('Azure Filesystem', m)]).toEqual([])
    expect([...findServices('blob storage', m)]).toEqual([]) // case sensitive, like coverage.py
  })

  it('right beats stem beats wrong for the same question', () => {
    const r = analyzeExam(exam, [
      q('q1', { A: 'Azure Arc', B: 'Azure Arc again' }, 'B', { question: 'Is Azure Arc right?' }),
      q('q2', { A: 'Azure Arc', B: 'none' }, 'B', { question: 'Is Azure Arc right?' }),
    ])
    expect(row(r, 'Azure Arc')).toMatchObject({ right: ['q1'], namedOnly: ['q2'], wrongOnly: [] })
  })

  it('tags outside the vocabulary are listed', () => {
    const r = analyzeExam(exam, [q('q1', { A: 'a' }, 'A', { services: ['Azure Nothing'] })])
    expect(r.unknownServiceTags).toEqual([{ id: 'q1', tag: 'Azure Nothing' }])
    expect(r.untaggedServices).toEqual([])
  })

  it('provider prefixes, S3 Glacier, digits in abbreviations, generic words and underscores', () => {
    const aws = buildMatchers([
      { name: 'Amazon Q' }, { name: 'Amazon Q Business' }, { name: 'Amazon S3' }, { name: 'Amazon S3 Glacier' },
      { name: 'Amazon WorkSpaces' }, { name: 'Amazon WorkSpaces Secure Browser' }, { name: 'Amazon Augmented AI (Amazon A2I)' },
      { name: 'AWS Batch' }, { name: 'AWS Backup' },
    ])
    const names = (t: string) => [...findServices(t, aws)].sort()
    expect(names('Amazon Q Business')).toEqual(['Amazon Q Business'])
    expect(names('Use Amazon Q and Amazon Q Business')).toEqual(['Amazon Q', 'Amazon Q Business'])
    expect(names('Amazon S3 Glacier Deep Archive')).toEqual(['Amazon S3 Glacier'])
    expect(names('S3 Glacier Flexible Retrieval')).toEqual(['Amazon S3 Glacier'])
    expect(names('Amazon WorkSpaces Web')).toEqual(['Amazon WorkSpaces Secure Browser'])
    expect(names('Amazon A2I')).toEqual(['Amazon Augmented AI (Amazon A2I)'])
    expect(names('Batch normalization and Backup and restore')).toEqual([])
    expect(names('AWS Batch and AWS Backup')).toEqual(['AWS Backup', 'AWS Batch'])
    expect(names('Set S3_BUCKET_NAME')).toEqual([])
  })

  it('short forms follow coverage.py', () => {
    expect(serviceForms('Amazon Simple Notification Service (Amazon SNS)')).toEqual(['Simple Notification Service', 'SNS'])
    expect(serviceForms('AWS Identity and Access Management (IAM)')).toEqual(['Identity and Access Management', 'IAM'])
    expect(serviceForms('Amazon EC2')).toEqual(['EC2', 'Elastic Compute Cloud'])
    expect(serviceForms('Azure Files', ['Azure file shares'])).toEqual(['Azure Files', 'Azure file shares'])
  })
})

describe('question shapes', () => {
  const vocab = [{ name: 'Azure Key Vault', aliases: ['Key Vault'] }, { name: 'Azure Policy', aliases: [] }, { name: 'Azure DNS', aliases: [] }]
  const exam = { code: 'y', domains: [{ id: 1, name: 'One', weightMin: 100, weightMax: 100 }], tasks: [], services: vocab }

  it('yesno: Yes statements are right text, No statements wrong text, statements counted', () => {
    const yn = {
      id: 'y1', type: 'yesno', question: 'For each statement, select Yes if it is true.', options: { A: '', B: '', C: '', D: '' }, answer: '', isMultiAnswer: false,
      statements: ['Key Vault stores secrets.', 'Azure Policy stores secrets.', 'Azure DNS hosts zones.'], correctYesNo: [true, false, true], seriesId: 's1',
    }
    expect(answerParts(yn)).toEqual({ type: 'yesno', right: ['Key Vault stores secrets.', 'Azure DNS hosts zones.'], wrong: ['Azure Policy stores secrets.'], stem: ['For each statement, select Yes if it is true.'] })
    const one = { ...yn, id: 'y2', statements: ['Solution: use Azure Policy.'], correctYesNo: [false], seriesId: 's1' }
    const r = analyzeExam(exam, [{ q: yn, domain: 1 }, { q: one, domain: 1 }])
    expect(r.yesno).toEqual({ questions: 2, statements: 4, yes: 2, no: 2, byStatementCount: { 1: 1, 3: 1 }, series: 1, inSeries: 2, malformed: [] })
    expect(r.services.find((s: { name: string }) => s.name === 'Azure Policy')).toMatchObject({ right: [], wrongOnly: ['y1', 'y2'], flag: 'never correct' })
    expect(r.formats.find((f: { type: string }) => f.type === 'yesno')).toEqual({ type: 'yesno', count: 2, share: 100 })
  })

  it('matching: paired items and targets are right, an unpaired target is wrong', () => {
    const m = {
      id: 'm1', type: 'matching', question: 'Match each need to a service.', answer: '', isMultiAnswer: false,
      options: { A: 'Store a secret', B: 'Enforce a rule', C: '', D: '' },
      targets: { 1: 'Azure Key Vault', 2: 'Azure Policy', 3: 'Azure DNS' },
      correctMatches: { A: '1', B: '2' },
    }
    expect(answerParts(m)).toMatchObject({ right: ['Store a secret', 'Enforce a rule', 'Azure Key Vault', 'Azure Policy'], wrong: ['Azure DNS'] })
    const r = analyzeExam(exam, [{ q: m, domain: 1 }])
    expect(r.services.map((s: { name: string; flag: string }) => [s.name, s.flag])).toEqual([['Azure Key Vault', 'ok'], ['Azure Policy', 'ok'], ['Azure DNS', 'never correct']])
  })

  it('ordering: every option is right text', () => {
    expect(answerParts({ type: 'ordering', question: 'Order', options: { A: 'one', B: 'two', C: '' }, correctOrder: ['B', 'A'] })).toMatchObject({ right: ['one', 'two'], wrong: [] })
  })

  it('multi: every keyed option is right text, inferred without a type field', () => {
    const q = { question: 'Pick two', options: { A: 'a', B: 'b', C: 'c' }, answer: ['A', 'C'], isMultiAnswer: true }
    expect(questionType(q)).toBe('multi')
    expect(answerParts(q)).toMatchObject({ right: ['a', 'c'], wrong: ['b'] })
  })

  it('unknown types and broken entries count as other and never crash', () => {
    const hot = { id: 'h1', type: 'hotspot', question: 'Pick an area', options: { A: 'Azure DNS' }, answer: 'A' }
    expect(questionType(hot)).toBe('other')
    expect(questionType(null)).toBe('other')
    expect(questionType('text')).toBe('other')
    const r = analyzeExam(exam, [{ q: hot, domain: 1 }, { q: null, domain: 1 } as unknown as { q: Q; domain: number }, { q: { id: 'y', type: 'yesno', question: 'no statements' }, domain: 1 }])
    expect(r.formats.find((f: { type: string }) => f.type === 'other').count).toBe(2)
    expect(r.otherTypes).toEqual([{ id: 'h1', type: 'hotspot' }, { id: '#2', type: '(not a question object)' }])
    // the hotspot text has no known role, so the service counts as named, never right or wrong
    expect(r.services.find((s: { name: string }) => s.name === 'Azure DNS')).toMatchObject({ right: [], namedOnly: ['h1'], wrongOnly: [] })
    expect(r.yesno).toMatchObject({ questions: 1, statements: 0, malformed: ['y'] })
  })

  it('a type that is an object is reported without crashing', () => {
    const odd = JSON.parse('{"id":"x","type":{"toString":null}}')
    const m = JSON.parse('{"id":"m","type":"matching","options":{"A":"a"},"targets":{"1":"t"},"correctMatches":{"A":{"toString":null}}}')
    const r = analyzeExam(exam, [{ q: odd, domain: 1 }, { q: m, domain: 1 }])
    expect(r.otherTypes).toEqual([{ id: 'x', type: '{"toString":null}' }])
    expect(answerParts(m)).toMatchObject({ right: ['a'], wrong: ['t'] })
  })

  it('yesno: extra, missing or non-boolean answers are not counted and are listed', () => {
    const base = { type: 'yesno', question: 'Q', options: {}, answer: '' }
    const r = analyzeExam(exam, [
      { q: { ...base, id: 'extra', statements: ['x'], correctYesNo: [true, false] }, domain: 1 },
      { q: { ...base, id: 'text', statements: ['Azure Policy denies'], correctYesNo: ['Yes'] }, domain: 1 },
      { q: { ...base, id: 'ok', statements: ['a', 'b'], correctYesNo: [false, true] }, domain: 1 },
    ])
    expect(r.yesno).toMatchObject({ statements: 4, yes: 2, no: 1, malformed: ['extra', 'text'] })
    expect(renderHtml({ generated: 'now', exams: [r] })).toContain('2 yes/no questions do not have one true or false answer per statement')
  })
})

describe('html', () => {
  it('escapes text and carries no em or en dash', () => {
    const exam = { code: 'x<1>', title: 'A & B', domains: [{ id: 1, name: '<b>One</b>', weightMin: 100, weightMax: 100 }], tasks: [], services: null }
    const html = renderHtml({ generated: 'now', exams: [analyzeExam(exam, [single('<script>', 2)])] })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>One</b>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('href="#exam-x&lt;1&gt;"')
    expect(html).not.toMatch(/[\u2013\u2014]/)
  })
})

describe('command line', () => {
  const script = join(process.cwd(), 'scripts/coverage.mjs')

  it('runs on every registered bank and writes both files (also proves Node can import the registry)', () => {
    const out = mkdtempSync(join(tmpdir(), 'coverage-'))
    const res = spawnSync(process.execPath, [script, '--out', out], { encoding: 'utf8' })
    expect(res.status, res.stderr).toBe(0)
    const report = JSON.parse(readFileSync(join(out, 'coverage.json'), 'utf8'))
    const codes = report.exams.map((e: { code: string }) => e.code)
    expect(codes).toEqual(expect.arrayContaining(['clf-c02', 'aif-c01']))
    for (const e of report.exams) expect(e.domains.reduce((a: number, d: { count: number }) => a + d.count, 0) + e.unknownDomain.length).toBe(e.summary.total)
    for (const code of ['clf-c02', 'aif-c01']) {
      const e = report.exams.find((x: { code: string }) => x.code === code)
      expect(e.summary.total).toBeGreaterThan(100)
      expect(e.unknownDomain).toEqual([])
      for (const d of e.domains) expect(d.count, `${code} domain ${d.id}`).toBeGreaterThan(0)
    }
    expect(existsSync(join(out, 'index.html'))).toBe(true)
  })

  it('takes an unregistered exam from a guide, a vocabulary and one bank file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coverage-'))
    writeFileSync(join(dir, 'guide.json'), JSON.stringify({ title: 'Made up', domains: [{ id: 1, name: 'One', weightMin: 40, weightMax: 60, objectives: [{ id: '1.1', name: 'Only task' }] }] }))
    writeFileSync(join(dir, 'services.json'), JSON.stringify({ services: [{ name: 'Azure DNS', aliases: [] }] }))
    writeFileSync(join(dir, 'bank.json'), JSON.stringify([{ id: 'z1', domainId: 1, type: 'yesno', question: 'Q', statements: ['Azure DNS hosts zones.'], correctYesNo: [true], taskStatement: '1.1', services: ['Azure DNS'] }]))
    const res = spawnSync(process.execPath, [script, '--out', join(dir, 'out'), '--exam', 'zz-1', '--bank', join(dir, 'bank.json'), '--guide', join(dir, 'guide.json'), '--services', join(dir, 'services.json')], { encoding: 'utf8' })
    expect(res.status, res.stderr).toBe(0)
    const e = JSON.parse(readFileSync(join(dir, 'out', 'coverage.json'), 'utf8')).exams.find((x: { code: string }) => x.code === 'zz-1')
    expect(e.summary).toMatchObject({ total: 1, untaggedTask: 0, gaps: 0, neverCorrect: 0 })
    expect(e.tasks).toEqual([expect.objectContaining({ id: '1.1', domainId: 1, name: 'Only task', count: 1, flag: 'ok' })])
    expect(e.taggedTask).toBe(1)
    expect(e.unknownTask).toEqual([])
    expect(e.domains[0]).toMatchObject({ count: 1, weightMin: 40, weightMax: 60, flag: 'over' })
  })

  it('a folder bank keeps the file domain and lists a domainId that disagrees', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coverage-'))
    writeFileSync(join(dir, 'domain1.json'), JSON.stringify([{ id: 'x', domainId: 2 }, { id: 'y' }]))
    const bank = loadBank(dir)
    expect(bank.map((b: { domain: number }) => b.domain)).toEqual([1, 1])
    const r = analyzeExam(twoDomains, bank)
    expect(r.domainIdMismatch).toEqual([{ id: 'x', file: 1, domainId: 2 }])
  })

  it('exits 2 on an empty bank file and names it as empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coverage-'))
    mkdirSync(join(dir, 'bank'))
    writeFileSync(join(dir, 'bank', 'domain1.json'), '')
    writeFileSync(join(dir, 'guide.json'), JSON.stringify({ domains: [{ id: 1, name: 'One', weightMin: 100, weightMax: 100 }] }))
    const res = spawnSync(process.execPath, [script, '--out', join(dir, 'out'), '--exam', 'zz-1', '--bank', join(dir, 'bank'), '--guide', join(dir, 'guide.json')], { encoding: 'utf8' })
    expect(res.status).toBe(2)
    expect(res.stderr).toMatch(/is an empty file/)
  })

  it('exits 2 when --services comes without --guide', () => {
    const res = spawnSync(process.execPath, [script, '--out', mkdtempSync(join(tmpdir(), 'coverage-')), '--exam', 'clf-c02', '--services', '/nonexistent/services.json'], { encoding: 'utf8' })
    expect(res.status).toBe(2)
    expect(res.stderr).toMatch(/--services needs --guide/)
  })

  it('exits 2 when an input cannot be read', () => {
    const res = spawnSync(process.execPath, [script, '--out', mkdtempSync(join(tmpdir(), 'coverage-')), '--exam', 'zz-1', '--bank', '/nonexistent/bank.json', '--guide', '/nonexistent/guide.json'], { encoding: 'utf8' })
    expect(res.status).toBe(2)
    expect(res.stderr).toMatch(/cannot read guide/)
  })
})
