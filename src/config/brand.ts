/** The product identity lives here and in index.html, so renaming the product is a one place change. */
export const BRAND = {
  /** Working name. Change it here when the final name is chosen. */
  name: import.meta.env.VITE_APP_NAME || 'Meridian',
} as const
