import { describe, it, expect } from 'vitest'
import { checkMultiAnswerKey } from '../../scripts/multi-answer-key.mjs'

describe('checkMultiAnswerKey', () => {
  it.each([
    [[]],
    [['A']],
    [['A', 'A']],
  ])('refuses %j', (answer) => {
    expect(checkMultiAnswerKey(answer)).toEqual(expect.any(String))
  })

  it('accepts ["A", "B"]', () => {
    expect(checkMultiAnswerKey(['A', 'B'])).toBeNull()
  })
})
