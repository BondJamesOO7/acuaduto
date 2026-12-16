/// <reference types="bun" />
// Browser globals for tests that render components. Nothing here talks to the network.
const store = new Map<string, string>()
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
}
Object.assign(globalThis, { localStorage: storage })
const noop = () => ({ appendChild() {}, setAttribute() {}, style: {}, childNodes: [] })
Object.assign(globalThis, {
  document: { documentElement: { lang: '', dir: '', dataset: {} }, getElementsByTagName: () => [noop()], createElement: noop, createTextNode: () => ({}), head: noop(), body: noop() },
  window: Object.assign(globalThis, { matchMedia: () => ({ matches: false }) }),
})
