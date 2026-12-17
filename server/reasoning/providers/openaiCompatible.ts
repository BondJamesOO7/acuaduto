import { ProviderError } from '../../../src/shared/intelligence/reasoning/types.js'
import type { ProviderRequest, ProviderResponse, ReasoningProvider } from '../../../src/shared/intelligence/reasoning/types.js'

export interface OpenAiCompatibleConfig {
  baseUrl: string
  host: string
  model: string
  apiKey: string
}

const MAX_RESPONSE_BYTES = 200_000

function statusToError(status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError('unauthorized')
  if (status === 429) return new ProviderError('rate_limited')
  if (status === 408 || status === 504) return new ProviderError('timeout')
  if (status >= 500) return new ProviderError('unavailable')
  return new ProviderError('bad_response')
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * An adapter for any service that speaks the OpenAI chat completions protocol. It sends one system and one user message, no
 * tools and no functions, so the model has nothing to call. The only host it may reach is the configured one, over https,
 * with no redirects. The key goes in the Authorization header only; it is never in a URL, a log or an error, and an error never
 * carries the body the service returned.
 */
export function createOpenAiCompatibleProvider(config: OpenAiCompatibleConfig, fetchImpl: typeof fetch = fetch): ReasoningProvider {
  const base = config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`
  const url = new URL('chat/completions', base)
  return {
    id: 'openai-compatible',
    model: config.model,
    async complete(request: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse> {
      if (url.protocol !== 'https:' || url.hostname !== config.host || url.username || url.password || url.port) throw new ProviderError('unavailable')
      let res: Response
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          redirect: 'error',
          signal,
          headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${config.apiKey}` },
          body: JSON.stringify({
            model: config.model,
            temperature: 0,
            max_tokens: request.maxOutputTokens,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.user },
            ],
          }),
        })
      } catch (error) {
        throw new ProviderError(error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'unavailable')
      }
      if (!res.ok) throw statusToError(res.status)
      const length = Number(res.headers.get('content-length'))
      if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new ProviderError('bad_response')
      let body: unknown
      try {
        const text = await res.text()
        if (text.length > MAX_RESPONSE_BYTES) throw new ProviderError('bad_response')
        body = JSON.parse(text)
      } catch (error) {
        throw error instanceof ProviderError ? error : new ProviderError('bad_response')
      }
      const choice = isObj(body) && Array.isArray(body.choices) ? (body.choices[0] as unknown) : null
      const message = isObj(choice) && isObj(choice.message) ? choice.message : null
      if (!message || typeof message.content !== 'string') throw new ProviderError('bad_response')
      const usage = isObj(body) && isObj(body.usage) ? body.usage : null
      const input = usage && typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null
      const output = usage && typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null
      return { text: message.content, usage: input !== null && output !== null ? { inputTokens: input, outputTokens: output } : null, model: config.model }
    },
  }
}
