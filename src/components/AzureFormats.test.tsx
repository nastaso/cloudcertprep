import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { YesNoInput } from './YesNoInput'
import { DropdownStem } from './DropdownStem'
import { MatchingInput } from './MatchingInput'
import { QuestionReviewCard } from './QuestionReviewCard'
import { PassFailBanner } from './PassFailBanner'
import type { Question } from '../types'
import azDomain1 from '../data/az-900/domain1.json'
import azDomain2 from '../data/az-900/domain2.json'
import azDomain3 from '../data/az-900/domain3.json'

const statements = ['Statement one.', 'Statement two.', 'Statement three.']

const yesno = {
  id: 'az-q900',
  domainId: 1,
  type: 'yesno',
  question: 'For each of the following statements, select Yes if the statement is true. Otherwise, select No.',
  options: { A: '', B: '', C: '', D: '' },
  answer: '',
  statements,
  correctYesNo: [true, false, true],
  isMultiAnswer: false,
  explanation: 'Why.',
  learnUrl: 'https://learn.microsoft.com/en-us/azure/',
} as unknown as Question

const awsSingle = {
  id: 'q1',
  domainId: 1,
  question: 'Pick one.',
  options: { A: 'a', B: 'b', C: 'c', D: 'd' },
  answer: 'A',
  isMultiAnswer: false,
  explanation: 'Why.',
} as unknown as Question

describe('YesNoInput', () => {
  it('input: one radio group per statement, named by the statement, Yes and No each', () => {
    const html = renderToStaticMarkup(<YesNoInput mode="input" statements={statements} value={['2:N']} />)
    expect(html.match(/role="radiogroup"/g)).toHaveLength(3)
    expect(html.match(/type="radio"/g)).toHaveLength(6)
    // Each group is labelled by the element holding its statement.
    const labelled = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map(m => m[1])
    expect(labelled).toHaveLength(3)
    for (const [i, id] of labelled.entries()) {
      expect(html).toContain(`id="${id}" class="flex-1 min-w-0 text-text-primary font-medium">${statements[i]}</span>`)
    }
    // Row 2 has No checked, nothing else.
    expect(html.match(/checked=""/g)).toHaveLength(1)
  })

  it('result: says what was picked and the key per statement', () => {
    const html = renderToStaticMarkup(
      <YesNoInput mode="result" statements={statements} value={['1:Y', '2:Y']} correct={[true, false, true]} />,
    )
    expect(html).toContain('Your answer: Yes')
    expect(html).toContain('Correct: No')
    expect(html).toContain('Not answered')
    expect(html).toContain('Correct: Yes')
  })
})

describe('DropdownStem', () => {
  it('puts a labelled native select at the blank', () => {
    const html = renderToStaticMarkup(
      <h2>
        <DropdownStem question="A region is ____. Select the answer." options={{ A: 'a place', B: 'a zone', C: '', D: '' }} value="B" />
      </h2>,
    )
    expect(html).toMatch(/<span id="[^"]+">A region is <\/span><select[^>]*aria-label="Choose the word or phrase for the blank"/)
    expect(html).toMatch(/<span id="[^"]+">. Select the answer.<\/span>/)
    expect(html.match(/<option/g)).toHaveLength(3) // Select... + two non-empty options
  })

  it('is described by the sentence around the blank (screen readers hear the context)', () => {
    const html = renderToStaticMarkup(
      <DropdownStem question="A region is ____. Select the answer." options={{ A: 'a place', B: 'a zone' } as Record<string, string>} value={null} />,
    )
    const ids = /aria-describedby="([^"]+)"/.exec(html)![1].split(' ')
    expect(ids).toHaveLength(2)
    expect(html).toContain(`id="${ids[0]}">A region is </span>`)
    expect(html).toContain(`id="${ids[1]}">. Select the answer.</span>`)
  })
})

describe('Reusable matching values (reuseTargets)', () => {
  const props = { options: { A: 'a', B: 'b' }, targets: { 1: 'one', 2: 'two' }, value: ['A:1'], correctMatches: { A: '1', B: '1' } } as const
  const reuse = /may be used once, more than once, or not at all/

  it('MatchingInput prints no reuse hint in input, result or compact mode', () => {
    for (const html of [
      renderToStaticMarkup(<MatchingInput mode="input" {...props} />),
      renderToStaticMarkup(<MatchingInput mode="input" {...props} compact />),
      renderToStaticMarkup(<MatchingInput mode="result" {...props} />),
      renderToStaticMarkup(<MatchingInput mode="result" {...props} compact />),
    ]) {
      expect(html).not.toMatch(reuse)
      expect(html).not.toContain('aria-describedby')
    }
  })

  it('every reusable AZ-900 matching question says it once, in its own text', () => {
    const bank = [...azDomain1, ...azDomain2, ...azDomain3] as unknown as Question[]
    const reusable = bank.filter(q => q.reuseTargets)
    expect(reusable).toHaveLength(42)
    for (const q of reusable) expect(q.question, q.id).toMatch(reuse)
  })

  it('the review card prints the sentence once, from the question text', () => {
    const matching = {
      id: 'az-q901', domainId: 1, type: 'matching', reuseTargets: true,
      question: 'Match each task. Each value may be used once, more than once, or not at all.',
      options: { A: 'a', B: 'b' }, targets: { 1: 'one', 2: 'two' }, correctMatches: { A: '1', B: '1' },
      answer: '', isMultiAnswer: false, explanation: 'Why.', learnUrl: 'https://learn.microsoft.com/en-us/azure/',
    } as unknown as Question
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={matching} userAnswer="A:1,B:2" isCorrect={false} questionNumber={1} totalQuestions={36} certCode="az-900" />,
    )
    expect(html.match(new RegExp(reuse.source, 'g'))).toHaveLength(1)
  })
})

describe('QuestionReviewCard on AZ-900 (partial credit)', () => {
  it('shows points, a PARTLY RIGHT badge, the statements and the Learn more link', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={yesno} userAnswer="1:Y,2:Y,3:Y" isCorrect={false} questionNumber={1} totalQuestions={36} certCode="az-900" />,
    )
    expect(html).toContain('2 of 3 points')
    expect(html).toContain('PARTLY RIGHT')
    expect(html).toContain('Statement two.')
    expect(html).toContain('href="https://learn.microsoft.com/en-us/azure/"')
    expect(html).toContain('Learn more at Microsoft')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain('No points for part of an answer')
  })

  it('AWS cards show no points line', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={awsSingle} userAnswer="A" isCorrect={true} questionNumber={1} totalQuestions={65} certCode="clf-c02" />,
    )
    expect(html).not.toContain(' point')
    expect(html).not.toContain('Learn more')
  })

  it('never renders an empty option as an answer button (3-option singles)', () => {
    const three = { ...awsSingle, id: 'az-q901', options: { A: 'a', B: 'b', C: 'c', D: '' }, learnUrl: 'https://learn.microsoft.com/en-us/azure/' } as unknown as Question
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={three} userAnswer="A" isCorrect={true} questionNumber={1} totalQuestions={36} certCode="az-900" />,
    )
    const withFour = renderToStaticMarkup(
      <QuestionReviewCard question={{ ...three, options: { A: 'a', B: 'b', C: 'c', D: 'd' } } as Question} userAnswer="A" isCorrect={true} questionNumber={1} totalQuestions={36} certCode="az-900" />,
    )
    const buttons = (h: string) => (h.match(/<button/g) ?? []).length
    expect(buttons(withFour) - buttons(html)).toBe(1)
  })
})

describe('PassFailBanner benchmark', () => {
  it('reads ABOVE/BELOW the benchmark instead of PASSED/FAILED', () => {
    const above = renderToStaticMarkup(<PassFailBanner passed scaledScore={760} percent={73} benchmark={700} />)
    expect(above).toContain('ABOVE 700')
    expect(above).toContain('practice benchmark')
    expect(above).not.toContain('PASSED')
    const below = renderToStaticMarkup(<PassFailBanner passed={false} scaledScore={500} percent={44} benchmark={700} />)
    expect(below).toContain('BELOW 700')
  })
  it('reads AT 700 for a score of exactly 700 (42 of 63 points), not ABOVE', () => {
    const at = renderToStaticMarkup(<PassFailBanner passed scaledScore={700} percent={66.7} benchmark={700} />)
    expect(at).toContain('AT 700')
    expect(at).not.toContain('ABOVE')
  })
  it('AWS banner unchanged', () => {
    const html = renderToStaticMarkup(<PassFailBanner passed scaledScore={760} percent={73} />)
    expect(html).toContain('PASSED')
    expect(html).toContain('% correct')
  })
})
