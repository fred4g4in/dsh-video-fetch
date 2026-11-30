// Integration harness: exercise the registered tool exactly as the executor would.
import { apply } from '../index.js'

const registered = []
const ctx = {
  tools: { register: (definition) => { registered.push(definition); return () => {} } },
  workingDirectory: { ensure: async () => process.cwd() },
}

apply(ctx, {})
const tool = registered[0]
console.log('tool:', tool.name)
console.log('params required:', JSON.stringify(tool.parameters.required))
console.log('output required count:', tool.output.schema.required.length)

const controller = new AbortController()
const exec = { agent: undefined, signal: controller.signal, callId: 'test' }

const bad = await tool.execute({ url: 'not-a-link' }, exec)
console.log('bad-url ->', bad.ok, '|', bad.error)

const started = Date.now()
const good = await tool.execute({ url: process.argv[2] || 'https://v.douyin.com/iC1BBxX8HVA/', quality: '540' }, exec)
console.log('elapsed ms:', Date.now() - started)
console.log('result:', JSON.stringify(good, null, 1))
console.log('--- rendered content ---')
console.log(tool.output.render({}, good).map((block) => block.text).join('\n'))
