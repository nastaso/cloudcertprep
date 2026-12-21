function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return 0
  const groups = w.replace(/e$/, '').match(/[aeiouy]+/g)
  return Math.max(1, groups ? groups.length : 1)
}

export function fkGrade(text) {
  const sentences = text.split(/[.!?]+/).map(s => s.trim()).filter(s => s.split(/\s+/).filter(Boolean).length > 1)
  const words = text.split(/\s+/).filter(w => /[a-zA-Z]/.test(w))
  if (sentences.length === 0 || words.length === 0) return null
  const syl = words.reduce((n, w) => n + syllables(w), 0)
  return 0.39 * (words.length / sentences.length) + 11.8 * (syl / words.length) - 15.59
}
