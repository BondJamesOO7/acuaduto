/**
 * Finds interface texts that are missing from a language file, so no screen shows English by accident.
 * It reads every t('...'), T('...') and tr('...') in src/ and checks the language files.
 * Run it with `bun run check:i18n`.
 *
 * REQUIRED languages fail the check when a text is missing. The other languages are reported as a count only: they are
 * translated module by module, and an untranslated text falls back to English.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const REQUIRED = ['pt', 'es']
const OPTIONAL = ['zh', 'fr', 'it', 'el', 'tr', 'vi', 'ko', 'hi', 'ar', 'bn', 'ur', 'sw']

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== 'translations') walk(path, out)
    } else if (/\.(ts|tsx)$/.test(name)) out.push(path)
  }
  return out
}

const keys = new Set<string>()
const patterns = [/\b(?:tr|T|t)\(\s*'((?:[^'\\]|\\.)*)'/g, /\b(?:tr|T|t)\(\s*"((?:[^"\\]|\\.)*)"\s*[,)]/g]
for (const file of walk('src')) {
  const source = readFileSync(file, 'utf8')
  for (const re of patterns) for (const m of source.matchAll(re)) keys.add(m[1].replace(/\\'/g, "'"))
}
const texts = [...keys].filter((k) => /[A-Za-z]{3}/.test(k))

const missingIn = (lang: string) => {
  const table = readFileSync(`src/lib/translations/${lang}.ts`, 'utf8')
  return texts.filter((k) => !table.includes(`${JSON.stringify(k)}:`))
}

let failed = false
for (const lang of REQUIRED) {
  const lost = missingIn(lang)
  if (lost.length > 0) {
    failed = true
    console.error(`${lang}: ${lost.length} missing`)
    for (const k of lost.slice(0, 10)) console.error(`  - ${k.slice(0, 100)}`)
  }
}
for (const lang of OPTIONAL) {
  const lost = missingIn(lang).length
  if (lost > 0) console.log(`${lang}: ${lost} of ${texts.length} texts not translated yet (English is shown)`)
}
if (failed) process.exit(1)
console.log(`translations OK (${texts.length} texts, required: ${REQUIRED.join(', ')})`)
