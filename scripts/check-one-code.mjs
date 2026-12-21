import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { root: { type: 'string' } } })
const root = resolve(values.root ?? join(import.meta.dirname, '..'))
const read = file => readFileSync(join(root, file), 'utf8')
const allow = JSON.parse(read('scripts/one-code-allow.json'))
const used = new Set()

// Preserve line numbers and quoted URLs while dropping comments in markup and code.
function withoutComments(source) {
  return source.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*/g,
    part => part.startsWith('/') || part.startsWith('<') ? part.replace(/[^\n]/g, ' ') : part)
}

const names = new Set()
const registry = withoutComments(read('src/data/certifications.ts'))
for (const [, code] of registry.matchAll(/'([a-z]+-[a-z0-9]+)':\s*\{/g)) names.add(code)
for (const [, name] of registry.matchAll(/\b(?:code|shortName|provider):\s*'([^']+)'/g)) names.add(name)
for (const [code, provider] of Object.entries(JSON.parse(read('src/data/providers.json')))) {
  for (const name of [code, provider.label, provider.vendorName, provider.footerName]) {
    if (name) names.add(name)
  }
}
const words = [...names].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
const pattern = new RegExp(`\\b(?:${words.join('|')})\\b`, 'gi')

function check(file) {
  const source = read(file)
  const lines = source.split('\n')
  for (const [i, line] of withoutComments(source).split('\n').entries()) {
    for (const hit of line.matchAll(pattern)) {
      const match = allow.find(entry => {
        if (entry.file !== file || !entry.reason?.trim()) return false
        if (entry.text === undefined) return true
        // The allowed fragment must cover this particular hit.
        const start = lines[i].lastIndexOf(entry.text, hit.index)
        return start >= 0 && start + entry.text.length >= hit.index + hit[0].length
      })
      if (match) used.add(match)
      else {
        console.error(`${file}:${i + 1} "${hit[0]}" belongs in src/data. Move it there or explain the exception in scripts/one-code-allow.json.`)
        process.exitCode = 1
      }
    }
  }
}

for (const folder of ['src/pages', 'src/components', 'src/layouts']) {
  const dir = join(root, folder)
  if (!existsSync(dir)) continue
  for (const file of readdirSync(dir, { recursive: true })) {
    if (/\.(astro|tsx?)$/.test(file) && !file.includes('.test.')) check(`${folder}/${file.replaceAll('\\', '/')}`)
  }
}
for (const entry of allow) {
  if (used.has(entry)) continue
  console.error(`Unused exception for ${entry.file} ${entry.text ?? ''}. Remove it or fix its text and reason in scripts/one-code-allow.json.`)
  process.exitCode = 1
}
if (!process.exitCode) console.log('Exam and company names checked.')
