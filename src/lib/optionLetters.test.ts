import { describe, it, expect } from 'vitest'
import { findOptionLetter } from '../../scripts/option-letters.mjs'

const options = { A: 'Transparency', B: 'Fairness', C: 'Privacy and security', D: 'It guarantees repeatable outputs' }

describe('findOptionLetter', () => {
  it.each([
    ['so option A reverses the relationship.', 'option A'],
    ['making option C an accurate description.', 'option C'],
    ['Options B and D describe other services.', 'Options B'],
    ['Option (C) describes object storage.', 'Option (C)'],
    ['Choice C requires managing the instances.', 'Choice C'],
    ['The correct choices are B and D.', 'choices are B'],
    ['The correct answer is B.', 'answer is B'],
    ['The right answer is A because it scales.', 'answer is A'],
    ['The correct answer C scales by itself.', 'answer C'],
    ['The right one.\nA (Transparency) is about informed choices.', 'A (Transparency)'],
    ['It is wrong. D (It guarantees repeatable outputs) is wrong.', 'D (It guarantees repeatable outputs)'],
  ])('stops on: %s', (text, words) => {
    expect(findOptionLetter(text, options)).toEqual({ words, sure: true })
  })

  it.each([
    'The right one.\nB is wrong because it stores files.',
    'It stores files. A, C, and D are databases.',
    'The right one.\nB stores files.',
    'The right one.\nB) Amazon S3 stores objects.',
    'The right one.\nB: Amazon S3 stores objects.',
    'The right one.\nB (managed storage) is wrong.',
    'You train the model (A) and deploy it (C).',
    'Both A and B need a server.',
    'Neither A nor B scales.',
    'Unlike B, Amazon S3 stores objects.',
    // Normal English that looks the same: a warning, never a stop.
    'The resolver can answer A record queries from its cache.',
    'The resolver can answer A, AAAA, and MX queries.',
    'A is the DNS record type for an IPv4 address.',
    'A (Address) records return IPv4 addresses.',
    'In an A/B test, both A and B receive traffic.',
  ])('only warns on: %s', (text) => {
    expect(findOptionLetter(text, options)?.sure).toBe(false)
  })

  it.each([
    'Transparency is about informed choices. Amazon S3 (object storage) keeps files.',
    'A (managed) service removes the patching work.',
    'A company can choose another option. A Region has several Availability Zones.',
    'An A record maps a name to an address. Plan A (Basic) has no support.',
    'This is the best answer. Enterprise Support adds a TAM.',
    'The option Amazon EC2 needs patching. The choice C++ developers make is another one.',
    'Both Amazon EC2 and AWS Lambda run code. Both a and b are variables.',
    'C5 instances are compute optimized.',
  ])('leaves alone: %s', (text) => {
    expect(findOptionLetter(text, options)).toBeNull()
  })

  it('needs more than one shared word to call a bracket the option', () => {
    expect(findOptionLetter('An A (Address) record maps a name.', { A: 'Address resolution' })?.sure).not.toBe(true)
  })

  it('does not crash on a malformed option', () => {
    expect(() => findOptionLetter('It is fast. B (cache) reduces latency.', { B: 42 as unknown as string })).not.toThrow()
  })
})
