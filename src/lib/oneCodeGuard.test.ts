import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

describe('exam and company names in templates', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'one-code-'))
    for (const dir of ['src/data', 'src/pages', 'src/layouts', 'src/components', 'scripts']) {
      mkdirSync(join(root, dir), { recursive: true })
    }
    writeFileSync(join(root, 'src/data/certifications.ts'), `export const CERTIFICATIONS = {
      'az-900': {
        code: 'az-900', shortName: 'Fundamentals', provider: 'azure', status: 'local',
      },
    }`)
    writeFileSync(join(root, 'src/data/providers.json'), JSON.stringify({
      aws: { label: 'AWS' },
      azure: { label: 'Azure', vendorName: 'Microsoft', footerName: 'Microsoft Azure' },
    }))
    writeFileSync(join(root, 'src/components/example.test.tsx'), "const code = 'az-900'")
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const file = 'src/pages/example.astro'
  function run(page: string, allow: { file: string; text: string; reason: string }[] = []) {
    writeFileSync(join(root, file), page)
    writeFileSync(join(root, 'scripts/one-code-allow.json'), JSON.stringify(allow))
    const log = join(root, 'guard.log')
    const fd = openSync(log, 'w')
    try {
      const result = spawnSync(process.execPath, ['scripts/check-one-code.mjs', '--root', root], {
        stdio: ['ignore', fd, fd],
      })
      if (result.error) throw result.error
      return { status: result.status, output: readFileSync(log, 'utf8') }
    } finally {
      closeSync(fd)
    }
  }

  it('accepts ordinary words and skips tests', () => {
    expect(run('<p>Local laws</p>').status).toBe(0)
  })

  it('reports the file, line and exam code', () => {
    const result = run('<p>Exam</p>\n<p>az-900</p>')
    expect(result.status).toBe(1)
    expect(result.output).toContain(file + ':2')
    expect(result.output).toContain('az-900')
  })

  it('checks component and layout code as well as frontmatter', () => {
    writeFileSync(join(root, 'src/components/menu.ts'), "const label = 'AWS'")
    writeFileSync(join(root, 'src/layouts/view.tsx'), 'const title = <p>Microsoft Azure</p>')
    const result = run("---\nconst code = 'AZ-900' // exam\n---")
    expect(result.status).toBe(1)
    expect(result.output).toContain('src/components/menu.ts:1 "AWS"')
    expect(result.output).toContain('src/layouts/view.tsx:1 "Microsoft Azure"')
    expect(result.output).toContain(file + ':2 "AZ-900"')
  })

  it('ignores comments in the frontmatter and markup', () => {
    expect(run(`---
// AZ-900
/* Microsoft
   Azure */
---
{/* Fundamentals */}
<!-- AWS -->`).status).toBe(0)
  })

  it('limits an exception to its exact text', () => {
    const allow = [{ file, text: 'Azure guide', reason: 'Existing title' }]
    expect(run('<p>Azure guide</p>', allow).status).toBe(0)
    const result = run('<p>Azure guide</p><a href="https://MICROSOFT.example">Fundamentals</a>', allow)
    expect(result.status).toBe(1)
    expect(result.output).toContain('MICROSOFT')
    expect(result.output).toContain('Fundamentals')
  })

  it('rejects an unused exception', () => {
    const result = run('<!-- Azure -->', [{ file, text: 'Azure', reason: 'Old title' }])
    expect(result.status).toBe(1)
    expect(result.output).toContain('Unused')
    expect(result.output).toContain(file)
  })
})
