import type { Lang } from '@/lib/i18n'

const WORDS: Record<'pt' | 'es' | 'en', string[]> = {
  pt: ['quais', 'qual', 'você', 'voce', 'carteira', 'sessões', 'sessoes', 'não', 'nao', 'tem', 'há', 'mostre', 'aconteceu', 'por', 'que', 'uma', 'está', 'os', 'as', 'padrões', 'padroes', 'contratos', 'recente', 'mudanças', 'mudancas', 'falta', 'isso', 'explique', 'mais'],
  es: ['qué', 'cuál', 'cuáles', 'cómo', 'dónde', 'billetera', 'sesiones', 'hay', 'muestra', 'últimas', 'ultimas', 'los', 'las', 'una', 'está', 'patrones', 'contratos', 'reciente', 'cambios', 'falta', 'eso', 'explica', 'más', 'tiene', 'qué'],
  en: ['what', 'which', 'how', 'are', 'is', 'the', 'show', 'any', 'has', 'have', 'were', 'does', 'this', 'that', 'wallet', 'sessions', 'patterns', 'contracts', 'recent', 'changes', 'missing', 'explain', 'more', 'why', 'there'],
}
const MARKS: Record<'pt' | 'es', RegExp> = { pt: /[ãõç]/, es: /[¿¡ñ]/ }

/**
 * The language a question is written in, from its words, so the answer can be given in it. Only English, Portuguese and Spanish
 * are told apart; when the words do not decide, the language of the interface is used. It is a heuristic and only chooses a language.
 */
export function detectLanguage(text: string, fallback: Lang): Lang {
  const tokens = text.toLowerCase().match(/[\p{L}]+/gu) ?? []
  const score = { pt: 0, es: 0, en: 0 }
  for (const token of tokens) for (const lang of ['pt', 'es', 'en'] as const) if (WORDS[lang].includes(token)) score[lang] += 1
  if (MARKS.pt.test(text.toLowerCase())) score.pt += 2
  if (MARKS.es.test(text.toLowerCase())) score.es += 2
  const best = (Object.entries(score) as Array<['pt' | 'es' | 'en', number]>).sort((a, b) => b[1] - a[1])
  if (best[0][1] === 0 || best[0][1] === best[1][1]) return fallback
  return best[0][0]
}
