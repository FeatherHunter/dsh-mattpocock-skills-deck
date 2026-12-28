// 用真实宿主入口验证服务改名后仍会注册通道。慢启动的诊断计时器不应拖住测试进程。
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import plugin from '../src/host/index.ts'

async function verify(key: string, late: boolean) {
  let registrations = 0
  const services: Record<string, unknown> = {
    subprocess: {},
    connection: { fetch: { register() { registrations++; return () => {} } } },
  }
  const hooks: Array<() => void> = []
  const ctx = {
    get: (name: string) => services[name],
    effect: (fn: () => unknown) => fn(),
    inject(keys: string[], fn: () => void) {
      hooks.push(() => { if (keys.every(k => services[k] !== undefined)) fn() })
    },
  }
  if (!late) services[key] = {}
  plugin.apply(ctx)
  if (late) {
    services[key] = {}
    hooks.forEach(run => run())
  }
  const deadline = Date.now() + 3000
  while (!registrations && Date.now() < deadline) await delay(20)
  assert.equal(registrations, 1, `${key} ${late ? '晚到' : '已就绪'}时应注册宿主通道`)
  // 兼容插件可能随后补齐另一个名字，不能重复装配。
  services[key === 'timer' ? 'std:timer' : 'timer'] = services[key]
  hooks.forEach(run => run())
  await delay(20)
  assert.equal(registrations, 1, '两个名字同时存在也只注册一次')
}

for (const key of ['timer', 'std:timer']) {
  for (const late of [false, true]) {
    await verify(key, late)
    console.log('PASS', key, late ? '晚到' : '已就绪')
  }
}
process.exit(0)
