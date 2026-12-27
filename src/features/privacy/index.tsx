import { Link } from '@/app/router'
import { BRAND } from '@/config/brand'
import { useI18n } from '@/lib/i18n'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'

/** Written in three languages; the others read the English text. Keep it true to what the code does. */
const TEXT = {
  en: {
    title: 'Privacy', back: 'Back',
    items: [
      'Acuaduto only reads public blockchain data. It never asks for a seed phrase or private key and never signs or sends a transaction.',
      'An address you look up is sent to our server, which asks public services about it (blockchain nodes, indexers and price sources). Answers may be cached for a while.',
      'Token checks send only the network and the token contract to GoPlus Security, not your wallet address.',
      'Your language, theme, followed addresses, history and spam marks are saved in your browser. Clearing the browser data removes them.',
      'Visits are counted with Vercel Web Analytics, without cookies: pages, referring sites, country and device type. Wallet addresses are removed from the page address before it is sent.',
      'Your IP address is used to limit abusive traffic. The hosting and data providers also receive technical request data under their own policies. Fonts are loaded from Google.',
      'The assistant works with fixed rules. If an external AI provider is turned on, what you ask and the related public data may be sent to it.',
    ],
  },
  pt: {
    title: 'Privacidade', back: 'Voltar',
    items: [
      'O Acuaduto apenas lê dados públicos de blockchains. Nunca pede frase de recuperação ou chave privada e nunca assina nem envia transações.',
      'O endereço que você consulta é enviado ao nosso servidor, que pergunta sobre ele a serviços públicos (nós das redes, indexadores e fontes de preço). As respostas podem ficar em cache por um tempo.',
      'A verificação de tokens envia à GoPlus Security apenas a rede e o contrato do token, não o endereço da sua carteira.',
      'Idioma, tema, endereços acompanhados, histórico e marcações de spam ficam salvos no seu navegador. Limpar os dados do navegador apaga tudo.',
      'As visitas são contadas com o Vercel Web Analytics, sem cookies: páginas, sites de origem, país e tipo de aparelho. Endereços de carteira são retirados do endereço da página antes do envio.',
      'Seu endereço IP é usado para limitar tráfego abusivo. Os provedores de hospedagem e de dados também recebem dados técnicos das requisições, conforme as políticas deles. As fontes de texto vêm do Google.',
      'O assistente funciona com regras fixas. Se um provedor externo de IA for ativado, sua pergunta e os dados públicos relacionados podem ser enviados a ele.',
    ],
  },
  es: {
    title: 'Privacidad', back: 'Volver',
    items: [
      'Acuaduto solo lee datos públicos de blockchains. Nunca pide la frase semilla ni la clave privada y nunca firma ni envía transacciones.',
      'La dirección que consultas se envía a nuestro servidor, que pregunta por ella a servicios públicos (nodos, indexadores y fuentes de precios). Las respuestas pueden guardarse en caché un tiempo.',
      'La comprobación de tokens envía a GoPlus Security solo la red y el contrato del token, no la dirección de tu cartera.',
      'Idioma, tema, direcciones seguidas, historial y marcas de spam se guardan en tu navegador. Borrar los datos del navegador los elimina.',
      'Las visitas se cuentan con Vercel Web Analytics, sin cookies: páginas, sitios de origen, país y tipo de dispositivo. Las direcciones de cartera se quitan de la dirección de la página antes del envío.',
      'Tu dirección IP se usa para limitar el tráfico abusivo. Los proveedores de alojamiento y de datos también reciben datos técnicos según sus políticas. Las fuentes tipográficas vienen de Google.',
      'El asistente funciona con reglas fijas. Si se activa un proveedor externo de IA, tu pregunta y los datos públicos relacionados pueden enviarse a él.',
    ],
  },
}

export function privacyTitle(lang: string): string {
  return lang === 'pt' ? TEXT.pt.title : lang === 'es' ? TEXT.es.title : TEXT.en.title
}

export function Privacy() {
  const { lang } = useI18n()
  const text = lang === 'pt' ? TEXT.pt : lang === 'es' ? TEXT.es : TEXT.en
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <Link to="/" className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>{text.back}</Link>
        <LanguageSwitcher />
      </header>
      <h1 className="display text-3xl font-semibold" style={{ color: 'var(--ink)' }}>{BRAND.name} · {text.title}</h1>
      <ul className="list-disc space-y-3 pl-5 text-sm" style={{ color: 'var(--ink-2)' }}>
        {text.items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  )
}
