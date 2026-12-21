/**
 * Pinned count labels: the "450+" and "95+" style numbers a page
 * prints. A label may sit below the real count (room for a retired question)
 * but never above it, so a page never promises more than the bank holds.
 * Pure functions, shared by the question validator (build failure) and the
 * unit tests.
 */

/** The number of an "N+" label, or null when the text is not in that form. */
export function parsePinnedLabel(label) {
  const m = /^(\d+)\+$/.exec(String(label ?? ''))
  return m ? Number(m[1]) : null
}

/**
 * Check `labels` ({ total, domains: { <id>: label } }) against the real counts
 * ({ total, domains: { <id>: count } }). Returns one message per problem, so
 * an empty array means every label is true.
 */
export function findLabelViolations(labels, real) {
  const out = []
  const check = (name, label, count) => {
    const n = parsePinnedLabel(label)
    if (n === null) {
      out.push(`${name} label "${label}" must be a whole number followed by "+", like "450+"`)
    } else if (n > count) {
      out.push(`${name} label "${label}" is above the real count of ${count}`)
    }
  }
  check('total', labels?.total, real.total)
  for (const id of Object.keys(real.domains)) {
    const label = labels?.domains?.[id]
    if (label === undefined) out.push(`domain ${id} has no pinned label`)
    else check(`domain ${id}`, label, real.domains[id])
  }
  return out
}
