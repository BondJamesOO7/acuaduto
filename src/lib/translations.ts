import { ar } from './translations/ar'
import { bn } from './translations/bn'
import { el } from './translations/el'
import { es } from './translations/es'
import { fr } from './translations/fr'
import { hi } from './translations/hi'
import { it } from './translations/it'
import { ko } from './translations/ko'
import { pt } from './translations/pt'
import { sw } from './translations/sw'
import { tr } from './translations/tr'
import { ur } from './translations/ur'
import { vi } from './translations/vi'
import { zh } from './translations/zh'

/** Texts are written in English in the code. A language without an entry shows the English text. */
export const translations: Record<string, Record<string, string>> = { pt, es, zh, fr, it, el, tr, vi, ko, hi, ar, bn, ur, sw }
