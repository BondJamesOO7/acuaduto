import { Smartphone } from 'lucide-react'
import { useState } from 'react'
import { useT } from '@/lib/i18n'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
}

/** Android browsers offer the installation once, often before the page is drawn, so it is kept from the start. */
let offered: InstallPrompt | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offered = event as InstallPrompt
  })
}

/** Installs the web app where the browser allows it, and otherwise says how to do it by hand. */
export function InstallButton() {
  const t = useT()
  const [help, setHelp] = useState<'ios' | 'android' | null>(null)
  if (typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches) return null

  const android = () => {
    if (!offered) {
      setHelp('android')
      return
    }
    void offered.prompt()
    offered = null
  }
  const button = 'glass flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold'

  return (
    <div className="space-y-2 text-center">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('Free app for your phone, no app store needed')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => setHelp('ios')} className={button} style={{ color: 'var(--ink)' }}>
          <Smartphone className="size-4" aria-hidden="true" /> {t('Install on iPhone')}
        </button>
        <button type="button" onClick={android} className={button} style={{ color: 'var(--ink)' }}>
          <Smartphone className="size-4" aria-hidden="true" /> {t('Install on Android')}
        </button>
      </div>
      {help && (
        <p role="status" className="text-sm" style={{ color: 'var(--ink-2)' }}>
          {help === 'ios'
            ? t('On your iPhone, open this site in Safari, tap Share, then "Add to Home Screen".')
            : t('On your Android phone, open this site in Chrome, tap the menu, then "Install app" or "Add to Home screen".')}
        </p>
      )}
    </div>
  )
}
