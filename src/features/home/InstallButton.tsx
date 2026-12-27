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
  const [help, setHelp] = useState(false)
  if (typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches) return null

  const install = () => {
    if (!offered) {
      setHelp(true)
      return
    }
    void offered.prompt()
    offered = null
  }

  return (
    <div className="space-y-2 text-center">
      <button type="button" onClick={install} className="glass mx-auto flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
        <Smartphone className="size-4" aria-hidden="true" /> {t('Install app')}
      </button>
      {help && (
        <div role="status" className="space-y-1 text-xs" style={{ color: 'var(--muted)' }}>
          <p>{t('iPhone or iPad: tap Share, then "Add to Home Screen".')}</p>
          <p>{t('Android: open the browser menu, then "Install app" or "Add to Home screen".')}</p>
        </div>
      )}
    </div>
  )
}
