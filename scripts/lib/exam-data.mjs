import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA_DIR = fileURLToPath(new URL('../../src/data/', import.meta.url))

export function readProviders(dir = DATA_DIR) {
  return JSON.parse(readFileSync(join(dir, 'providers.json'), 'utf8'))
}

export function readExam(code, dir = DATA_DIR) {
  try {
    return JSON.parse(readFileSync(join(dir, code, 'exam.json'), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return { code }
    throw error
  }
}
