import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { QuestionReviewCard } from './QuestionReviewCard'
import type { Question } from '../types'

// Issue #204 (also #355, #367, #368): on a multi-answer question the correct
// option the user did not pick looked the same as the one they did pick.
const q280 = {
  id: 'q280',
  domainId: 2,
  question: 'Which AWS features act as firewalls?',
  options: {
    A: 'Network Access Control Lists (NACLs)',
    B: 'Key Pairs',
    C: 'Access Keys',
    D: 'IAM Policies',
    E: 'Security Groups',
  },
  answer: ['A', 'E'],
  isMultiAnswer: true,
  explanation: 'NACLs and security groups filter traffic.',
} as unknown as Question

function optionRow(html: string, text: string): string {
  const start = html.indexOf(text)
  const end = html.indexOf('</button>', start)
  return html.slice(start, end)
}

describe('QuestionReviewCard option states', () => {
  it('marks a correct option the user did not pick as not picked (#204)', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={q280} userAnswer="A,B" isCorrect={false} questionNumber={1} totalQuestions={65} />,
    )
    expect(optionRow(html, 'Network Access Control Lists')).toContain('Your answer, correct')
    expect(optionRow(html, 'Key Pairs')).toContain('Your answer, wrong')
    expect(optionRow(html, 'Security Groups')).toContain('Correct answer, not picked')
    expect(optionRow(html, 'Access Keys')).not.toContain('Your answer')
    expect(optionRow(html, 'Access Keys')).not.toContain('not picked')
  })

  it('a partly right answer with no wrong pick still says which correct one was missed', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={q280} userAnswer={['E']} isCorrect={false} questionNumber={1} totalQuestions={65} />,
    )
    expect(optionRow(html, 'Security Groups')).toContain('Your answer, correct')
    expect(optionRow(html, 'Network Access Control Lists')).toContain('Correct answer, not picked')
  })

  it('an unanswered question shows every correct option as not picked', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={q280} userAnswer="" isCorrect={false} questionNumber={1} totalQuestions={65} />,
    )
    expect(html).not.toContain('Your answer')
    expect(html.match(/Correct answer, not picked/g)).toHaveLength(2)
  })

  it('shows the "(Select N)" hint on a multi-answer question, as the exam screen does', () => {
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={q280} userAnswer="A" isCorrect={false} questionNumber={1} totalQuestions={65} />,
    )
    expect(html).toContain('(Select 2)')
  })

  it('shows no select hint on a single-answer question', () => {
    const single = { ...q280, answer: 'A', isMultiAnswer: false } as unknown as Question
    const html = renderToStaticMarkup(
      <QuestionReviewCard question={single} userAnswer="A" isCorrect={true} questionNumber={1} totalQuestions={65} />,
    )
    expect(html).not.toContain('(Select')
  })
})
