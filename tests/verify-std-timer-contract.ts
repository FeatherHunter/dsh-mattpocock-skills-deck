// 门禁归属: src/host/index.ts
// 门禁归属: src/refresh/contract/host-timer-ports.ts
// 门禁归属: src/refresh/registry/deck-tool-bridge.ts
// 门禁归属: src/refresh/rooms/host/refresh-runtime.ts
// 门禁归属: src/client/hostShim.ts
// 门禁归属: src/seam/timer.ts
// 门禁归属: src/deck/registration/register-options.ts
// 门禁归属: package/package.json
// tests/verify-std-timer-contract.ts —— DSH 0.4.0-rc.1 的 timer 服务改名回归：
// 宿主启动门不能再只认旧键 timer，取计时器服务必须先认新键 std:timer、再兜旧键。
//
// 背景（运行版 0.4.0-rc.1 的升级指南 v0.4.0-alpha.2/cordis-std-timer）：
//   timer 服务键改为 std:timer，ctx.timer 已移除，注入旧键 timer 的插件不再激活。
//   插件宿主入口的启动门若继续只取 ctx.get('timer')，在新版上永远取不到，宿主行
//   一直等不到齐、deck 工具的执行通道永远接不上（deck_context 回 not-wired）。
//
// 这一扇只守契约面，不碰业务：
//   ① 宿主启动门在只有 std:timer（没有旧键 timer）的上下文里能真正启动起来
//      （connection.fetch.register 收到 /api/dsws 路由才算启动完成）；
//   ② 无新键时仍能靠旧键 timer 启动（兼容旧版宿主；两键都没有时启动门如实挂起）；
//   ③ 共享层 resolveHostTimer 与 hostTimers 认新键（双键先后顺序都实测过）；
//   ④ 客户端 hostShim 与 seam/timer 同样先认新键再兜旧键；
//   ⑤ 探针服务清单同时点名新旧两键，取法优先走 get；
//   ⑥ 发布清单保留原来的 engines.dsh 下限（门禁内自带最小判据，不依赖本机绝对路径）。
//
// 用法：node --import ./scripts/ts-hook.mts tests/verify-std-timer-contract.ts
// 产物缺失时本门禁自己先跑一次 node scripts/build.mts（宿主入口读的是构建后的模块）；
// 自举构建失败直接抛错退出、不计入断言数，保证产物在不在盘上两种情况断言总数一致。
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { printGateResult } from './lib/gate-result.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const imp = (rel: string) => import(pathToFileURL(path.join(ROOT, rel)).href)
let failed = false
let total = 0
const check = (ok: boolean, msg: string): void => {
  total += 1
  console.log((ok ? '  PASS ' : '  FAIL ') + msg)
  if (!ok) failed = true
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * 宿主入口产物：启动门与路由注册都长在构建后的模块里。
 * 产物不在盘上先自举构建一次；构建失败直接抛错退出（下面还跑不下去），不走 check 计数——
 * 否则「产物在盘上」与「产物缺失后补上」两种跑法断言总数差一条，门禁计数对不齐。
 */
const HOST_PRODUCT = path.join(ROOT, 'package/lib/index.js')
if (!fs.existsSync(HOST_PRODUCT)) {
  console.log('  宿主入口产物不在盘上，先跑一次 node scripts/build.mts ……')
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mts')], { cwd: ROOT, stdio: 'inherit' })
  if (r.status !== 0) throw new Error('宿主入口产物缺失且自举构建失败（退出码 ' + String(r.status) + '）：请先手动跑 node scripts/build.mts 修好构建，再跑本门禁')
}
check(fs.existsSync(HOST_PRODUCT), '宿主入口产物 package/lib/index.js 在盘上')

/**
 * 最小 semver 下限判据：只认「运行版 >= 下限」这一种形状（本门禁只验 engines.dsh 的下限，
 * 不实现完整的 semver 区间语法）。不依赖本机 DSH 安装里的 semver 包——那条绝对路径在别的
 * 机器上不存在，门禁会跟着机器飘。比较按「主次修订三段数字 + 预发布标签」逐段比：
 * 无预发布 > 有预发布，同段预发布按数字段/文本段逐段比，数字段小于文本段。
 * 返回 null 表示下限写了本判据认不出的形状，调用方如实判红并写明，不猜。
 */
function satisfiesGteLowerBound(version: string, range: string): boolean | null {
  const m = /^\s*>=\s*(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?\s*$/.exec(range)
  if (!m) return null
  const parse = (v: string) => {
    const vm = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v)
    return vm ? { core: [Number(vm[1]), Number(vm[2]), Number(vm[3])], pre: vm[4] ? vm[4].split('.') : null } : null
  }
  const a = parse(version)
  const b = { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : null }
  if (!a) return null
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i]
  }
  if (a.pre === null && b.pre === null) return true
  if (a.pre === null) return true
  if (b.pre === null) return false
  const len = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < len; i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return false
    if (y === undefined) return true
    if (x === y) continue
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) return Number(x) > Number(y)
    if (xn) return false
    if (yn) return true
    return x > y
  }
  return true
}

/**
 * 真形状计时器服务：timeout 双签名，句柄是可调用撤销器（与 cordis-plugin-timer 同形）。
 * 排队是真的走全局时钟：登记回调后用 setTimeout 到点触发，触发前先把登记删掉
 * （到点已不在 pending 里）；撤销器只删登记——被撤销的回调不会触发，但全局那支
 * 空转的 setTimeout 仍会到点空跑一趟，无害。pendingCount 只数还没触发也没被撤的回调。
 */
function makeTimerService(tag: string) {
  const pending = new Set<() => void>()
  return {
    tag,
    pendingCount() { return pending.size },
    timeout(a: unknown, b?: unknown) {
      if (typeof a === 'function') {
        const fn = a as () => void
        pending.add(fn)
        setTimeout(() => { if (pending.delete(fn)) fn() }, Number(b) || 0)
        return function cancel() { pending.delete(fn) }
      }
      return new Promise<void>((res) => setTimeout(res, Number(a) || 0))
    },
    interval(fn: () => void) {
      const fn2 = fn as () => void
      pending.add(fn2)
      return function cancel() { pending.delete(fn2) }
    },
  }
}

const subprocessStub = {
  async resolveExecutable(name: string) { return String(name) },
  spawn() {
    return {
      stdout: { on: () => {} }, stderr: { on: () => {} }, on: () => {}, terminate: () => {},
      done: Promise.resolve({ exitCode: 0 }),
      collected: { stdout: { readFrom: () => ({ text: '' }) }, stderr: { readFrom: () => ({ text: '' }) } },
    }
  },
}
const fsStub = { readFileSync: () => '', writeFileSync: () => {}, existsSync: () => false, mkdirSync: () => {}, readdirSync: () => [], statSync: () => ({ isDirectory: () => false }) }

/**
 * 用一套假上下文把宿主入口跑一遍：
 * services 按「键名 → 服务」给；没有的键如实回 undefined，与新版宿主get 的行为一致。
 * ctx.inject 按 Cordis 的契约记下等待列表与回调——只有等到的键都齐了回调才触发，
 * 这样「启动门到底在等哪几个键」是可查的，不用猜。
 */
async function bootHostWith(services: Record<string, unknown>) {
  const modRaw: any = await imp('package/lib/index.js')
  const mod = modRaw.default ?? modRaw
  let route: any = null
  const injectWaits: string[][] = []
  const injectCbs: Array<() => void> = []
  const all = Object.assign({}, services, {
    connection: { fetch: { register: (r: unknown) => { route = r; return () => {} } } },
  }) as Record<string, unknown>
  const ctx: any = {
    get: (k: string) => all[k],
    effect: (fn: () => unknown) => { const r = fn(); return typeof r === 'function' ? r : () => {} },
    inject: (keys: string[], cb: () => void) => {
      injectWaits.push(Array.isArray(keys) ? keys.slice() : [])
      injectCbs.push(cb)
      const ready = (keys as string[]).every((k) => all[k] !== undefined)
      if (ready) cb()
      return { then: (ok: (v: unknown) => void) => { if (ready) ok(undefined); return { then: () => {} } } }
    },
  }
  ;(mod.apply ?? mod.default?.apply)(ctx)
  const t0 = Date.now()
  while (!route && Date.now() - t0 < 3000) await sleep(20)
  return { route, injectWaits, injectCbs }
}

/**
 * 启动门等待场景：先只给 subprocess（timer 两键都没有），启动门只能挂在 ctx.inject 上等；
 * 这时记下的等待列表就是「启动门到底在等哪几个键」的一手证据。随后补上 std:timer 并触发
 * 已齐的回调，路由应当随即注册。返回 routeHolder 以便补服务后仍能读到最新路由。
 */
async function bootHostWaitingThenAddStdTimer(timerNew: unknown) {
  const modRaw: any = await imp('package/lib/index.js')
  const mod = modRaw.default ?? modRaw
  const holder: { route: any } = { route: null }
  const injectWaits: string[][] = []
  const injectCbs: Array<{ keys: string[]; cb: () => void }> = []
  const all: Record<string, unknown> = {
    subprocess: subprocessStub,
    fs: fsStub,
    connection: { fetch: { register: (r: unknown) => { holder.route = r; return () => {} } } },
  }
  const ctx: any = {
    get: (k: string) => all[k],
    effect: (fn: () => unknown) => { const r = fn(); return typeof r === 'function' ? r : () => {} },
    inject: (keys: string[], cb: () => void) => {
      const ks = Array.isArray(keys) ? keys.slice() : []
      injectWaits.push(ks)
      injectCbs.push({ keys: ks, cb })
      const ready = ks.every((k) => all[k] !== undefined)
      if (ready) cb()
      return { then: (ok: (v: unknown) => void) => { if (ready) ok(undefined); return { then: () => {} } } }
    },
  }
  ;(mod.apply ?? mod.default?.apply)(ctx)
  await sleep(50)
  const waitedBeforeTimer = injectWaits.map((w) => w.slice())
  // 补上新版的 std:timer（旧键 timer 始终不给），再触发键已齐的那些回调。
  all['std:timer'] = timerNew
  for (const w of injectCbs) {
    if (w.keys.every((k) => all[k] !== undefined)) w.cb()
  }
  const t0 = Date.now()
  while (!holder.route && Date.now() - t0 < 3000) await sleep(20)
  return { route: holder.route, waitedBeforeTimer }
}

console.log('# std:timer 契约：新版宿主只有 std:timer 时宿主行也要能启动')

// ── ① 新版宿主：只有 std:timer，没有旧键 timer → 必须能启动 ──
{
  const timerNew = makeTimerService('new')
  const { route } = await bootHostWith({ subprocess: subprocessStub, 'std:timer': timerNew, fs: fsStub })
  check(!!route && route.path === '/api/dsws', '只有 std:timer（无旧键 timer）时宿主行启动完成，/api/dsws 路由已注册')
  // 服务齐备时启动门直接启动、不会走等待列表，所以「等哪几个键」要用缺 timer 时挂起的场景看：
  // 先只给 subprocess（两键都没有），启动门只能等；再补 std:timer，路由应当随即注册。
  const waited = await bootHostWaitingThenAddStdTimer(timerNew)
  const waitedFlat = waited.waitedBeforeTimer.flat()
  check(waitedFlat.includes('std:timer'), 'timer 缺席时启动门等待列表认新键 std:timer（实得 ' + JSON.stringify(waited.waitedBeforeTimer) + '）')
  check(!!waited.route && waited.route.path === '/api/dsws', '补上 std:timer 后已挂起的启动门随即启动完成，路由已注册')
}

// ── ② 旧版宿主：只有旧键 timer → 仍能启动（向后兼容）──
{
  const timerOld = makeTimerService('old')
  const { route } = await bootHostWith({ subprocess: subprocessStub, timer: timerOld, fs: fsStub })
  check(!!route && route.path === '/api/dsws', '只有旧键 timer（无 std:timer）时宿主行仍能启动（旧版兼容）')
}

// ── ③ 两键都没有 → 启动门如实挂起（不假装启动、不抛）──
{
  const { route } = await bootHostWith({ subprocess: subprocessStub, fs: fsStub })
  check(!route, '两键都没有时启动门挂起：没有注册路由（与旧行为一致，不静默假启动）')
}

// ── ④ 共享层取法双键实测（先后顺序：新键晚到与旧键晚到都验证过；桥接与运行时都走这一份）──
{
  const ports: any = await imp('src/refresh/contract/host-timer-ports.ts')
  check(typeof ports.resolveHostTimer === 'function', '共享层导出 resolveHostTimer（新键优先、旧键兜底的唯一取法）')
  if (typeof ports.resolveHostTimer === 'function') {
    const tNew = makeTimerService('new')
    const tOld = makeTimerService('old')
    const both = { get: (k: string) => (k === 'std:timer' ? tNew : k === 'timer' ? tOld : undefined) }
    check(ports.resolveHostTimer(both) === tNew, '两键都在时 resolveHostTimer 取新键 std:timer')
    const onlyNew = { get: (k: string) => (k === 'std:timer' ? tNew : undefined) }
    check(ports.resolveHostTimer(onlyNew) === tNew, '只有新键时 resolveHostTimer 取到 std:timer')
    const onlyOld = { get: (k: string) => (k === 'timer' ? tOld : undefined) }
    check(ports.resolveHostTimer(onlyOld) === tOld, '只有旧键时 resolveHostTimer 兜底取旧键 timer')
    const none = { get: () => undefined }
    check(ports.resolveHostTimer(none) === undefined, '两键都没有时 resolveHostTimer 回 undefined（调用方按缺席处理）')
    const noGet = { noGet: true }
    check(ports.resolveHostTimer(noGet) === undefined, '上下文没有 get 时 resolveHostTimer 回 undefined（不抛）')
    // 先旧后新：上下文先只有旧键（旧版宿主词形），后补新键——补齐后必须切到新键（新版宿主词形）。
    const orderHolder: { svc: Record<string, unknown> } = { svc: { timer: tOld } }
    const orderCtx = { get: (k: string) => orderHolder.svc[k] }
    check(ports.resolveHostTimer(orderCtx) === tOld, '先只有旧键时取到旧键 timer（旧版宿主词形）')
    orderHolder.svc['std:timer'] = tNew
    check(ports.resolveHostTimer(orderCtx) === tNew, '后补新键 std:timer 后改取新键（新版宿主词形）')
    // 先新后旧反向：先只有新键，后把旧键也放进来——必须仍取新键，不被后到的旧键顶掉。
    const orderHolder2: { svc: Record<string, unknown> } = { svc: { 'std:timer': tNew } }
    const orderCtx2 = { get: (k: string) => orderHolder2.svc[k] }
    check(ports.resolveHostTimer(orderCtx2) === tNew, '先只有新键时取到新键 std:timer')
    orderHolder2.svc['timer'] = tOld
    check(ports.resolveHostTimer(orderCtx2) === tNew, '后补旧键 timer 后仍取新键 std:timer（新键优先不被后到者顶掉）')
    // 桥接取法同一份：hostTimers 包出来的计时器真能排、真能撤（桥接与运行时都走这一份）。
    const wrapped: any = typeof ports.hostTimers === 'function' ? ports.hostTimers(tNew) : null
    check(!!wrapped && typeof wrapped.setTimeout === 'function' && typeof wrapped.clearTimeout === 'function', 'hostTimers 把计时器服务包成 setTimeout/clearTimeout 两口')
    if (wrapped) {
      let fired = false
      const handle = wrapped.setTimeout(() => { fired = true }, 5)
      wrapped.clearTimeout(handle)
      await sleep(30)
      check(fired === false && tNew.pendingCount() === 0, '经 hostTimers 排的等待能被撤掉（撤后不触发、服务上无残留）')
      let fired2 = false
      wrapped.setTimeout(() => { fired2 = true }, 5)
      await sleep(30)
      check(fired2 === true, '经 hostTimers 排的等待到点真触发（真计时器服务，不是空壳）')
    }
  }
}

// ── ⑤ 客户端 hostShim 与 seam/timer 同样先认新键 ──
{
  const shimText = fs.readFileSync(path.join(ROOT, 'src/client/hostShim.ts'), 'utf8')
  check(shimText.includes("ctx.get('std:timer')"), "客户端 hostShim 先取 ctx.get('std:timer')")
  check(shimText.includes("ctx.get('timer')"), "客户端 hostShim 仍保留旧键 ctx.get('timer') 兜底")
  const seamText = fs.readFileSync(path.join(ROOT, 'src/seam/timer.ts'), 'utf8')
  check(seamText.includes("get('std:timer')"), "seam/timer 先取 get('std:timer')")
  check(seamText.includes("get('timer')"), "seam/timer 仍保留旧键 get('timer') 兜底")
}

// ── ⑥ 探针双键、get 优先与旧输出形状 ──
{
  const reg: any = await imp('src/deck/registration/register-options.ts')
  const list: string[] = Array.isArray(reg.PROBE_SERVICES) ? reg.PROBE_SERVICES.slice() : []
  check(list.includes('std:timer'), '探针服务清单 PROBE_SERVICES 含新键 std:timer（实得 ' + JSON.stringify(list) + '）')
  check(list.includes('timer'), '探针服务清单 PROBE_SERVICES 同时含旧键 timer（新旧两版宿主都要能报在不在，不能互相替换）')
  const ctxOnlyNew: any = { get: (k: string) => (k === 'std:timer' ? makeTimerService('new') : undefined) }
  const probed: any = typeof reg.probeServices === 'function' ? reg.probeServices(ctxOnlyNew) : null
  check(!!probed && probed['std:timer'] === true, "探针在只有 std:timer 的上下文里报 std:timer=true（实得 " + String(probed && probed['std:timer']) + '）')
  const ctxOnlyOld: any = { get: (k: string) => (k === 'timer' ? makeTimerService('old') : undefined) }
  const probedOld: any = typeof reg.probeServices === 'function' ? reg.probeServices(ctxOnlyOld) : null
  check(!!probedOld && probedOld['timer'] === true, "探针在只有旧键 timer 的上下文里报 timer=true（实得 " + String(probedOld && probedOld['timer']) + '）')
  // get 优先：属性上为空、get 里给真值——探针必须信 get（正门），不先直读未声明属性。
  const getFirstCtx: any = { timer: undefined, 'std:timer': undefined, get: (k: string) => (k === 'timer' ? makeTimerService('old') : k === 'std:timer' ? makeTimerService('new') : undefined) }
  const probedGet: any = typeof reg.probeServices === 'function' ? reg.probeServices(getFirstCtx) : null
  check(!!probedGet && probedGet['timer'] === true && probedGet['std:timer'] === true, '探针优先走 get：属性为空、get 有值时两键都报 true')
  // 没有 get 时直读属性兜底（旧词形上下文保持可用）。
  const attrCtx: any = { timer: makeTimerService('old') }
  const probedAttr: any = typeof reg.probeServices === 'function' ? reg.probeServices(attrCtx) : null
  check(!!probedAttr && probedAttr['timer'] === true, '没有 get 时探针直读属性兜底报 timer=true')
  // 直读会抛错的上下文（带校验的代理）：get 有值时不能被属性读取带崩，逐键记有无照常返回。
  const guarded = new Proxy({ get: (k: string) => (k === 'timer' ? makeTimerService('old') : undefined) }, {
    get(target: any, prop: string | symbol) {
      if (prop === 'get') return target.get
      throw new Error('未声明属性 ' + String(prop) + ' 不可直读')
    },
  })
  const probedGuarded: any = typeof reg.probeServices === 'function' ? reg.probeServices(guarded) : null
  check(!!probedGuarded && probedGuarded['timer'] === true && probedGuarded['std:timer'] === false, '探针在直读属性会抛错的上下文里靠 get 正常点名（timer=true、std:timer=false，不整支带崩）')
  // 旧输出形状兼容：键集恰好等于清单、值全是布尔——旧版读端逐键读不破。
  const shapeKeys: string[] = probed ? Object.keys(probed).sort() : []
  const wantedShape: string[] = list.slice().sort()
  check(JSON.stringify(shapeKeys) === JSON.stringify(wantedShape) && Object.values(probed || {}).every((v) => typeof v === 'boolean'), '探针输出键集等于清单且值全为布尔（旧输出形状逐键兼容）')
}

// ── ⑦ 发布清单保留原来的 engines.dsh 下限 ──
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package/package.json'), 'utf8')) as any
  const range = String((pkg.engines && pkg.engines.dsh) || '')
  check(range.length > 0, 'package/package.json 有 engines.dsh 声明（实得「' + range + '」）')
  check(range === '>=0.2.0-rc.2', 'engines.dsh 保持原下限 >=0.2.0-rc.2 不收窄（实得「' + range + '」）')
  const accepted = satisfiesGteLowerBound('0.4.0-rc.1', range)
  check(accepted === true, 'engines.dsh 下限放行运行版 0.4.0-rc.1（门禁内判据实测，accepted=' + String(accepted) + '）')
  // 负控：收窄后的 ^0.4.0-rc.1 不在本判据认的下限形状内（认不出形状回 null，门禁不猜通过）。
  check(satisfiesGteLowerBound('0.4.0-rc.1', '^0.4.0-rc.1') === null, '负控：^0.4.0-rc.1 这种收窄写法不被误判放行（回 null 如实判红）')
  check(satisfiesGteLowerBound('0.1.0', '>=0.2.0-rc.2') === false, '负控：低于下限的版本 0.1.0 不放行')
}

console.log('  通过 ' + (total - (failed ? 1 : 0)) + '/' + total + ' 条（失败 ' + (failed ? '有' : '无') + '）')
printGateResult('verify-std-timer-contract', total, failed ? 1 : 0)
if (failed) process.exit(1)
