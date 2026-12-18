/**
 * Vercel runs the files in api/ as plain Node ES modules, where a relative import needs its ".js" ending.
 * A missing ending crashes the function (ERR_MODULE_NOT_FOUND) even though Vite and TypeScript are happy.
 * This walks every import reachable from api/ and fails on any relative import without the ending, and on any import
 * through the browser alias "@/" (Node does not know it), which is how a server file that reaches a browser module breaks.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const seen = new Set<string>()
const problems: string[] = []
const importRe = /(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\s+['"](\.[^'"]+)['"]/g

function visit(file: string) {
  if (seen.has(file)) return
  seen.add(file)
  const source = readFileSync(file, 'utf8')
  if (/^(?:import|export)\b[^'"]*?from\s+['"]@\//m.test(source)) problems.push(`${file}: imports through the browser alias "@/", which Node cannot load`)
  for (const match of source.matchAll(importRe)) {
    const spec = match[1] ?? match[2]
    if (!/\.(js|json|mjs)$/.test(spec)) {
      problems.push(`${file}: "${spec}" needs a .js ending`)
      continue
    }
    const target = normalize(join(dirname(file), spec))
    const ts = target.replace(/\.js$/, '.ts')
    const found = [ts, `${ts}x`, target].find((c) => existsSync(c))
    if (found) visit(found)
    else problems.push(`${file}: "${spec}" points to a file that does not exist`)
  }
}

function entries(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? entries(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []))
}
// The Intelligence Core runs on the server too (and will sit behind a future API), so it is held to the same rules.
for (const file of [...entries('api'), 'server/intelligence/index.ts', 'server/reasoning/index.ts', 'server/intelligence-api/index.ts']) visit(file)

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`api imports OK (${seen.size} files)`)
