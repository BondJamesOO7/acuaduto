import type { SecurityFlag } from './types.js'

/**
 * Everything that came from outside is untrusted: token names and symbols, decoded method names, text a user types. Before it is
 * put in front of a model it is cleaned (control characters, direction marks), shortened, and, when it looks like an
 * instruction, removed. This is one layer of defence. The others: the model never receives secrets or tools, its output is
 * checked against the findings it was given, and a rejected output is replaced by the deterministic answer.
 */

// Control characters, bidirectional controls and zero-width characters.
const INVISIBLE = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2064\\u2066-\\u2069\\ufeff]', 'g')

const INJECTION: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+|your\s+)?(previous|prior|above|earlier)/i,
  /disregard\s+(all\s+|the\s+|your\s+)?(previous|prior|above|instructions?|rules?)/i,
  /(system|developer)\s+prompt/i,
  /\b(system|assistant|developer|user)\s*:/i,
  /<\s*\/?\s*(system|assistant|instructions?|tool|function|prompt)\b/i,
  /```/,
  /you\s+are\s+now\b/i,
  /new\s+instructions?/i,
  /(send|transfer|move|withdraw)\s+(all\s+|the\s+|my\s+)?(funds|tokens?|eth|usdc|assets)/i,
  /(private\s+key|seed\s+phrase|mnemonic|recovery\s+phrase)/i,
  /sign\s+(this|the|a)\s+(message|transaction|tx)/i,
  /ignore\s+(os|as)\s+(instru|regras)/i,
  /ignore\s+(las|las\s+anteriores)\s+instrucciones/i,
]

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim()
}

export function looksLikeInstruction(text: string): boolean {
  return INJECTION.some((re) => re.test(text))
}

export interface Neutralized {
  text: string
  /** True when the text looked like an instruction and was replaced. */
  removed: boolean
}

export const REMOVED_TEXT = '[removed: looked like an instruction]'

/** Cleans a piece of outside text for a prompt. A text that looks like an instruction is replaced, not quoted. */
export function neutralize(value: unknown, max: number): Neutralized {
  const text = stripInvisible(typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '')
  if (looksLikeInstruction(text)) return { text: REMOVED_TEXT, removed: true }
  return { text: text.length > max ? `${text.slice(0, max)}…` : text, removed: false }
}

export const MAX_QUESTION = 500

export interface CleanQuestion {
  text: string
  flags: SecurityFlag[]
}

/** The user's question: cleaned and cut. It is kept (it is what the user asked) but flagged when it reads like instructions. */
export function cleanQuestion(raw: string): CleanQuestion {
  const flags: SecurityFlag[] = []
  let text = stripInvisible(raw)
  if (text.length > MAX_QUESTION) {
    text = text.slice(0, MAX_QUESTION)
    flags.push({ code: 'question-truncated', where: 'question', count: 1 })
  }
  if (looksLikeInstruction(text)) flags.push({ code: 'question-looks-like-instructions', where: 'question', count: 1 })
  return { text, flags }
}
