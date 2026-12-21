import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { CERTIFICATIONS } from '../data/certifications'
import { MockExam } from '../pages/_MockExam'
import { DomainPractice } from '../pages/_DomainPractice'

const { auth, cert, seo } = vi.hoisted(() => ({ auth: vi.fn(), cert: vi.fn(), seo: vi.fn() }))
vi.mock('../hooks/useAuth', () => ({ useAuth: auth }))
vi.mock('../hooks/useCert', () => ({ useCert: cert }))
vi.mock('../hooks/useSEO', () => ({ useSEO: seo }))
vi.mock('../lib/supabase', () => ({ getSupabase: vi.fn() }))

function renderPractice(code: string, signedIn: boolean, search = '', exam = CERTIFICATIONS[code]) {
  cert.mockReturnValue(exam)
  auth.mockReturnValue({ user: signedIn ? { id: 'learner' } : null, loading: false })
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/${exam.provider}/${code}/domain-practice${search}`]}>
      <DomainPractice />
    </MemoryRouter>,
  )
}

describe.each([false, true])('practice copy with signedIn=%s', signedIn => {
  it('shows the AZ-900 skill-area counts and, while the exam is hidden, that nothing is saved', () => {
    const hidden = { ...CERTIFICATIONS['az-900'], status: 'local' as const }
    const selection = renderPractice('az-900', signedIn, '', hidden)
    expect(selection).toContain('AZ-900 Skill Area Practice')
    expect(selection).toContain('Practice questions from a specific skill area')
    for (const domain of CERTIFICATIONS['az-900'].domains) {
      expect(selection).toContain(`Practice ${domain.name}: ${domain.questionCount} questions"`)
    }
    const config = renderPractice('az-900', signedIn, '?domain=1', hidden)
    expect(config).toContain('You get feedback after each question. AZ-900 results are not saved yet.')
    expect(selection + config).not.toMatch(/mastery|smart practice|spaced repetition|sign in to save/i)
    expect(seo).toHaveBeenLastCalledWith({
      title: 'AZ-900 Skill Area Practice · CloudCertPrep',
      description: 'Practice Microsoft Azure Fundamentals questions by skill area. Get feedback and an explanation after each answer.',
      canonical: null,
    })
  })

  it.each(['clf-c02', 'aif-c01'])('keeps %s practice copy', code => {
    const selection = renderPractice(code, signedIn)
    expect(selection).toContain(`${CERTIFICATIONS[code].shortName} Domain Practice`)
    expect(selection).toContain('Practice questions from a specific domain')
    const config = renderPractice(code, signedIn, '?domain=1')
    expect(config).toContain(signedIn
      ? 'Questions you consistently get right will appear less often.'
      : 'Sign in to save per-domain mastery and unlock spaced repetition, which repeats the questions you get wrong.')
    expect(seo).toHaveBeenLastCalledWith(expect.objectContaining({
      title: `${CERTIFICATIONS[code].shortName} Domain Practice with Spaced Repetition · CloudCertPrep`,
      description: expect.stringContaining('Instant feedback, explanations, adaptive spaced repetition.'),
    }))
  })
})

it('says skill area in the saving lines of AZ-900', () => {
  expect(renderPractice('az-900', false)).toContain('Sign in to save per-skill-area mastery')
  expect(renderPractice('az-900', true, '?domain=1')).toContain('Smart Practice:')
  expect(seo).toHaveBeenLastCalledWith(expect.objectContaining({
    title: 'AZ-900 Skill Area Practice with Spaced Repetition · CloudCertPrep',
  }))
})

it.each([
  ['az-900', 'Skill area breakdown', '25 to 30%'],
  ['clf-c02', 'Domain breakdown', '24%'],
  ['aif-c01', 'Domain breakdown', '20%'],
])('shows the %s breakdown and weight on both mock layouts', (code, heading, weight) => {
  cert.mockReturnValue(CERTIFICATIONS[code])
  auth.mockReturnValue({ user: null, loading: false })
  const html = renderToStaticMarkup(<MemoryRouter><MockExam /></MemoryRouter>)
  expect(html).toContain(heading)
  expect(html).toContain(`· ${weight}</span>`)
  expect(html).toContain(`>${weight}</span>`)
})
