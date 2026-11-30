// Structural harness: load client.js the way the browser loader does and assert
// that both slot registrations arrive with the expected options.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')

let loaded
const context = {
  window: {
    __ModuleLoader__: {
      load(entry) { loaded = entry },
    },
  },
  navigator: { language: 'zh-CN', clipboard: undefined },
  document: { createElement: () => ({ style: {}, select() {}, value: '' }), body: { appendChild() {}, removeChild() {} } },
  fetch: async () => ({ json: async () => ({ ok: true }) }),
  setInterval: () => 0,
  clearInterval: () => {},
  setTimeout: () => 0,
  console,
}
vm.createContext(context)
vm.runInContext(source, context)

if (!loaded) throw new Error('client.js did not call __ModuleLoader__.load')
if (loaded.id !== 'dsh-video-fetch') throw new Error(`unexpected module id ${loaded.id}`)

const reactStub = {
  createElement: (...args) => ({ args }),
  useState: (initial) => [initial, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useRef: (value) => ({ current: value }),
}
const module = loaded.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error(`unexpected require(${name})`)
})

const registrations = []
const dictionaries = []
const ctx = {
  effect: (factory) => factory(),
  locale: {
    register: (ns, dicts) => { dictionaries.push([ns, Object.keys(dicts)]); return () => {} },
    bind: () => (key) => key,
  },
  slots: {
    inject: (slot, factory) => factory(),
    register: (options, component) => {
      registrations.push({ options, hasComponent: typeof component === 'function' })
      return () => {}
    },
  },
}

module.apply(ctx)

console.log('inject:', JSON.stringify(module.inject))
console.log('dictionaries:', JSON.stringify(dictionaries))
for (const { options, hasComponent } of registrations) {
  console.log('slot:', options.name, '| key/id:', options.key ?? options.id,
    '| order:', options.order ?? '-', '| locale:', options.locale, '| component:', hasComponent,
    '| label:', typeof options.label === 'function' ? options.label() : '-')
}
const panel = registrations.find((r) => r.options.name === 'main')
const nav = registrations.find((r) => r.options.name === 'sidebar.panellist')
if (!panel || !nav) throw new Error('missing main panel or sidebar entry registration')
if (panel.options.key !== nav.options.id) throw new Error('panel key and sidebar id diverge')
console.log('OK: sidebar id and main panel key agree on', panel.options.key)
