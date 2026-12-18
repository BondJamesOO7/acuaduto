import { ApiFailure } from './errors.js'
import { createIntelligenceHandler } from './handler.js'
import type { Endpoint, HandlerDeps } from './handler.js'
import { parseAsk, parseFinding, parseFindings, parseKnowledge, parseOverview } from './parse.js'
import { sharedApiRuntime } from './runtime.js'
import type { ApiRuntime } from './runtime.js'

type Getter = () => ApiRuntime

/** The six endpoints. `get` lets tests inject a runtime built from fixtures; production uses the shared one. */
export function endpoints(get: Getter = sharedApiRuntime) {
  const make = (endpoint: Endpoint) => createIntelligenceHandler(endpoint, (): HandlerDeps => get())
  return {
    overview: make({
      method: 'GET',
      limiter: 'read',
      run: ({ query }) => {
        const p = parseOverview(query)
        if (p.kind !== 'overview') throw new ApiFailure('internal_error')
        return get().facade.overview(p.target, p.refresh)
      },
    }),
    findings: make({
      method: 'GET',
      limiter: 'read',
      run: ({ query }) => {
        const p = parseFindings(query)
        if (p.kind !== 'findings') throw new ApiFailure('internal_error')
        return get().facade.findings(p)
      },
    }),
    finding: make({
      method: 'GET',
      limiter: 'read',
      run: ({ query }) => {
        const p = parseFinding(query)
        if (p.kind !== 'finding') throw new ApiFailure('internal_error')
        return get().facade.finding(p)
      },
    }),
    knowledge: make({
      method: 'GET',
      limiter: 'read',
      run: ({ query }) => {
        const p = parseKnowledge(query)
        if (p.kind !== 'knowledge') throw new ApiFailure('internal_error')
        return get().facade.knowledgeQuery(p)
      },
    }),
    ask: make({
      method: 'POST',
      limiter: 'ask',
      run: ({ body, authorization }) => get().facade.ask(parseAsk(body), authorization),
    }),
    status: make({
      method: 'GET',
      limiter: 'read',
      run: ({ query, authorization }) => {
        if (Object.keys(query).length > 0) throw new ApiFailure('invalid_parameter')
        return Promise.resolve({ data: get().facade.status(authorization) })
      },
    }),
  }
}
