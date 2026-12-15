import { useQuery } from '@tanstack/react-query'
import { useT } from '@/lib/i18n'
import { loadAssistantProvider } from '@/ai'
import { Card } from '@/ui/Card'
import { ComingSoon } from '@/ui/ComingSoon'

/** The AI assistant screen. It asks the server whether an assistant is configured and says so plainly when it is not. */
export function Assistant() {
  const t = useT()
  const provider = useQuery({ queryKey: ['assistant-provider'], queryFn: loadAssistantProvider, retry: false })
  return (
    <div className="space-y-4">
      <Card title={t('AI assistant')} description={t('An assistant that reads your context and helps you decide, and never signs or sends anything.')}>
        <p className="text-sm font-semibold" style={{ color: provider.data?.available ? 'var(--success)' : 'var(--subtle)' }}>
          {provider.isLoading ? t('Checking...') : provider.data?.available ? t('The assistant is ready.') : t('The assistant is not configured yet.')}
        </p>
      </Card>
      <ComingSoon
        title={t('What it will do')}
        description={t('Contextual help built on the same data you see in the other modules.')}
        planned={[t('Explain a wallet, a transaction or a protocol'), t('Answer questions about your projects and alerts'), t('Suggest next steps and show its sources')]}
      />
    </div>
  )
}
