/**
 * The only place that reads build-time environment variables. Everything here is public (it ships to the browser), so
 * secrets never go through this file. Server secrets are read in server/ and api/ with process.env.
 */
export const ENV = {
  /** Base URL of the serverless functions. Empty means "same origin", which is right once deployed. */
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, ''),
  rpcUrls: {
    'base-sepolia': import.meta.env.VITE_RPC_URL_BASE_SEPOLIA || undefined,
  } as Record<string, string | undefined>,
} as const
