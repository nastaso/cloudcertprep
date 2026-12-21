/**
 * The kickers and headings of an exam or domain page, with the exam's own words
 * swapped for placeholders. Two exams follow the same pattern when their lists
 * are equal. Used by e2e/exam-pages.spec.ts and test-made-up-exam.mjs.
 *
 * Only these may differ, and nothing else is ever to be added without a reason:
 * - the samples section: search data asks for sample questions on AZ-900, so an
 *   exam may show a list of samples where another shows one explained question
 * - the blog block: it appears with the first post about the exam
 */
const MAY_DIFFER = [
  /^(Explanations|Samples)$/,
  /^(Every question includes a detailed explanation|CODE sample questions)$/,
  /^(Guides|Latest from the blog|Latest blog posts)$/,
]

/** `words`: { code, label, partInFull, partName, domain } of the exam (`domain` on a domain page). */
export function pagePattern(texts, { code, label, partInFull, partName, domain }) {
  const swap = (text, word, placeholder) => text.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), placeholder)
  return texts
    .map(text => text.trim().replace(/\s+/g, ' '))
    .map(text => swap(text, code, 'CODE'))
    .map(text => [`${partInFull}s`, partInFull, `${partName}s`, partName].reduce((t, word) => swap(t, word, 'PART'), text))
    // The company's name in front of a domain name keeps two pages of one site
    // apart in search ("Azure cloud concepts").
    .map(text => (domain ? swap(swap(text, `${label} ${domain}`, 'NAME'), domain, 'NAME') : text))
    .filter(text => !MAY_DIFFER.some(pattern => pattern.test(text)))
}
