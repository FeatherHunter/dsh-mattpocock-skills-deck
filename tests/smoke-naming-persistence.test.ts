// smoke-naming-persistence.test.ts — #265 命名守护跟踪态真实磁盘 IO 冒烟（重启续跑语义 · 崩溃窗口补强验证）
// 与 dispatch 冒烟同法装载 package/lib/index.js，但 fs 服务桥接 node:fs 真实文件：
//   注册 → 落盘立即存在（即时持久化，非防抖）→ 二次加载模块实例模拟 DSH 重启 → 计划单仍在
//   → renamed 回报后盘上账目更新（lastMachineTitle/stage）→ 单次预算跨重启成立
//   → locked 跨重启永不出单（手改保护不依赖内存）
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import pathMod from 'node:path'
// 完成记录（#1178）：本冒烟已在归属表里开闸，收尾要交一行 GATE-RESULT，
// 好让 npm run test:smoke 那条路（走 scripts/verify-chain.ts --script smoke）判「跑完了没有」。
// 显式写 .ts：说明符指到真源，不依赖装载钩子那一步（仓里既有写法，见 tests/verify-markdown-backend.ts）。
import { printGateResult } from './lib/gate-result.ts'

const origCwd = process.cwd()
const tmp = mkdtempSync(pathMod.join(tmpdir(), 'dsws-naming-io-'))
const previousProfile = process.env.DSH_PROFILE_DIR
process.env.DSH_PROFILE_DIR = pathMod.join(tmp, 'profile')
mkdirSync(process.env.DSH_PROFILE_DIR)
process.chdir(tmp)

let total = 0
let failures = 0
const check = (ok: unknown, msg: string): void => { total++; console.log((ok ? '  PASS ' : '  FAIL ') + msg); if (!ok) failures++ }
const sleep = (ms: number): Promise<void> => new Promise(function (res) { setTimeout(res, ms) })
// 「模拟 DSH 重启」在本冒烟里是**连续加载多个模块实例**：旧实例的定时器若还在跑，它和新实例会各自
// 持一份内存账目、互相覆盖同一个状态文件——真实重启里前一个进程已经死了，不会发生这种事。所以每换
// 一个实例之前都要先把上一个实例停手：先等它的防抖落盘窗口（1200 毫秒）走完，再清掉它排下的定时器。
const pendingTimers = new Set<ReturnType<typeof setTimeout>>()
async function killInstance(): Promise<void> {
  await sleep(1300)
  for (const h of pendingTimers) { try { clearTimeout(h) } catch (e) {} }
  pendingTimers.clear()
}
// #266：gh api 索引快照由 stub 返回（测试可控；新号出现模拟「面板关闭期间会话内建号」）
const GH_BASE = '{"number":1,"title":"既有一","state":"OPEN","updatedAt":"u1"}\n{"number":2,"title":"既有二","state":"CLOSED","updatedAt":"u2"}\n'
let ghIndexText = GH_BASE
// #1445：命名守护的索引取数已迁到 Tracker 只读会话（会话要求后端注册表能说出这个工作区是谁）。
// 真实探测在临时目录里认不出后端（只写 .git/config 不足以让它选中 github），所以这里像发布冒烟那样
// 直接注入一份假注册表：它认 acme/demo 这一个仓库，listPage 把 ghIndexText 解析成索引条目交回。
function makeFakeRegistry() {
  const ref = { backend: 'github', refId: 'acme/demo', name: 'acme/demo', url: 'https://github.com/acme/demo' }
  const room = {
    describe: () => ref,
    async listPage(_ref, _filter, opts) {
      // 一次给全量（测试数据只有一页）：nextCursor 恒为 null，翻页循环第一次就收口。
      const items = String(ghIndexText || '').split('\n').filter(function (line) { return line.trim() !== '' }).map(function (line) {
        const o = JSON.parse(line)
        return { key: String(o.number), title: o.title, state: o.state, updatedAt: o.updatedAt, isPullRequest: !!o.pull_request }
      })
      return { ok: true, data: { items: items, nextCursor: null, total: items.length } }
    },
  }
  return {
    // #1555：判定出口按注册表契约问 has；伪造表要照契约补上，否则“装没装”一问就判没装。
    has: (id) => String(id) === 'github',
    select: async () => ({ backendId: 'github', source: 'explicit', canWrite: true, reason: '测试注入：显式选过 GitHub', ref: ref }),
    describe: () => ref,
    get: (id) => (String(id) === 'github' ? room : null),
    modules: () => [{ id: 'github', budget: { kind: 'two-buckets', countsRequests: true, countsPoints: true, independentBuckets: true } }],
  }
}
// #596：宿主经 connection.fetch.register 注册一条精确路由 /api/dsws，端点名与入参装在请求体里。
// 调用一律走这条路由，与真机同路（不再直接抓 handler 函数，那样会绕过整个协议层）。
let route = null
// 每次「重启」都会加载一个新的模块实例，而它要等 rpcChannel.js 动态加载完才会注册自己的路由；
// 在那之前 route 仍指着上一个实例——上一个实例还活着，还持着自己那份内存账目。所以给每个实例一个
// 代号，等「路由的代号」与「本次期望的代号」对上了才算它接管，调用才不会落到上一个实例身上。
let routeGen = -1
let expectGen = 0

// fs 服务适配器：resolve 直通路径 + readText/writeText 走真实文件系统
const fsSvc = {
  resolve: async (key) => String(key),
  readText: async (p) => readFileSync(String(p), 'utf8'),
  writeText: async (t, content) => { mkdirSync(pathMod.dirname(String(t)), { recursive: true }); writeFileSync(String(t), content, 'utf8') },
  mkdir: async () => {},
}
// 注入 platform 命中 getPlatform 的注入分支（原样返回注入对象），path 用真实 node:path
const platformSvc = {
  getHome: async () => tmp,
  path: pathMod,
  fs: fsSvc,
  resolveExecutable: async () => 'gh',
  env: { get: () => undefined },
}

function makeCtx(gen: number) {
  const subprocess = { async resolveExecutable() { return 'gh' }, spawn() { return { stdout: { on: () => {} }, stderr: { on: () => {} }, on: () => {}, terminate: () => {}, done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text: ghIndexText }) }, stderr: { readFrom: () => ({ text: '' }) } } } } }
  // host 的真实 timer 服务双签名：timeout(fn, ms) 节流 / timeout(ms) → Promise（runGh 超时竞速用）
  const timer = { timeout: (a, b) => (typeof a === 'function' ? (function () { const h = setTimeout(function () { pendingTimers.delete(h); a() }, b); pendingTimers.add(h); return h })() : new Promise(function (res) { setTimeout(res, a) })) }
  const services = { subprocess, timer, fs: fsSvc, platform: platformSvc, trackerRegistry: makeFakeRegistry(), connection: { fetch: { register: (r) => { route = r; routeGen = gen; return () => {} } } } }
  return { get: (k) => services[k], effect: (fn) => { const r = fn(); return typeof r === 'function' ? r : () => {} } }
}

// 通道注册经 ./rpcChannel.js 动态加载完成（宿主禁止静态 import 的既有约定），等它落地再发调用。
async function waitRoute(): Promise<boolean> {
  const t0 = Date.now()
  while (Date.now() - t0 < 3000) {
    if (route && typeof route.fetch === 'function' && routeGen === expectGen) return true
    await sleep(20)
  }
  return false
}

// 按客户端真实形状发一次调用：POST 到 /api/dsws，体是 DSH 的 client-request 信封，
// 内层 payload 装 { method: 端点名, payload: 入参 }；从回包里取出端点原始返回值。
async function callHandler(endpoint: string, args: Record<string, unknown>) {
  if (!(await waitRoute())) throw new Error('通道未注册：connection.fetch.register 没被调用')
  const res = await route.fetch({
    method: 'POST',
    url: 'http://127.0.0.1/api/dsws',
    json: async () => ({ type: 'client-request', rpcId: 'naming-io-' + endpoint, method: 'dsws', payload: { method: endpoint, payload: args } }),
  })
  const env = await res.json()
  if (!env || env.type !== 'server-response') throw new Error('回包不是 server-response 信封：' + JSON.stringify(env))
  // 回包是 {type, rpcId, result:{ok, value}}；调用方要看的是端点的原始返回值，即 result.value。
  return env.result && env.result.value
}

try {
  // ---- 实例一：注册 + 即时落盘 ----
  const m1 = (await import('../package/lib/index.js')).default ?? (await import('../package/lib/index.js'))
  expectGen = 1
  ;((m1.apply ?? m1.default?.apply))(makeCtx(1))
  check(await waitRoute(), '实例一 dispatch 就绪')
  check(!!route && route.path === '/api/dsws', '通道注册在 /api/dsws（客户端请求路径与宿主注册路径同源）')

  const reg = await callHandler('namingRegister', { sessionId: 'io-s1', baselineTitle: '[New] 新建需求', cwd: '', hint: '续跑线索样例' })
  check(reg.ok === true, 'namingRegister 受理')

  const stateFile = pathMod.join(process.env.DSH_PROFILE_DIR!, 'dsh-mattpocock-skills-deck', 'runtime', 'naming-guardian.json')
  check(existsSync(stateFile) && !existsSync(pathMod.join(process.cwd(), '.dsh-mattskillsdeck-cache')), '注册后账目立即写入临时 profile，不写进工作区')
  if (existsSync(stateFile)) {
    const j = JSON.parse(readFileSync(stateFile, 'utf8'))
    check(j.version === 1 && j.sessions && !!j.sessions['io-s1'], '盘上结构含受踪会话')
    check(j.sessions['io-s1'] && j.sessions['io-s1'].baselineTitle === '[New] 新建需求' && j.sessions['io-s1'].hint === '续跑线索样例', '盘上账目携带基准占位与面包屑线索')
    check(j.sessions['io-s1'] && j.sessions['io-s1'].stage === 'placeholder' && j.sessions['io-s1'].locked === false, '初账档位=placeholder 且未锁')
  }

  // ---- 实例二（模拟 DSH 重启）：全新模块加载，内存为空，必须从盘恢复 ----
  await killInstance()  // 先让上一个实例停手，再加载新实例（模拟重启）
  const url2 = '../package/lib/index.js?restart=1'
  const mod2Raw = await import(url2)
  const m2 = mod2Raw.default ?? mod2Raw
  expectGen = 2
  ;((m2.apply ?? m2.default?.apply))(makeCtx(2))
  check(await waitRoute(), '实例二 dispatch 就绪（新模块实例，模拟重启）')

  const plan = await callHandler('namingPlan', {})
  check(plan.ok === true && Array.isArray(plan.orders) && plan.orders.length === 1 && plan.orders[0].sessionId === 'io-s1' && plan.orders[0].kind === 'draft' && plan.orders[0].hint === '续跑线索样例', '重启后计划单从盘恢复且携线索（续跑语义）')
  check(plan.orders[0] && plan.orders[0].lock && plan.orders[0].lock.baselineTitle === '[New] 新建需求', '重启后值比对锁基准随单恢复')

  // ---- 实例二内完成草稿升级 → 盘上账目即时更新 ----
  const resRen = await callHandler('namingResult', { sessionId: 'io-s1', outcome: 'renamed', title: '[草稿] 续跑线索样例' })
  check(resRen.ok === true, 'renamed 回报受理')
  const j2 = JSON.parse(readFileSync(stateFile, 'utf8'))
  check(j2.sessions['io-s1'].stage === 'draft' && j2.sessions['io-s1'].lastMachineTitle === '[草稿] 续跑线索样例', '盘上账目记录档位跃迁与机器最后写入值')
  const planDone = await callHandler('namingPlan', {})
  check(planDone.ok === true && planDone.orders.every(function (o) { return o.sessionId !== 'io-s1' }), '草稿档完成后不再出 P1 单（P1 至多一次跨重启成立）')

  // ---- 锁定跨重启：手改保护不依赖内存 ----
  await callHandler('namingRegister', { sessionId: 'io-s3', baselineTitle: '[New] New Bug', cwd: '' })
  await callHandler('namingResult', { sessionId: 'io-s3', outcome: 'locked' })
  const j3 = JSON.parse(readFileSync(stateFile, 'utf8'))
  check(j3.sessions['io-s3'] && j3.sessions['io-s3'].locked === true, '锁定即时落盘')

  await killInstance()  // 先让上一个实例停手，再加载新实例（模拟重启）
  const url3 = '../package/lib/index.js?restart=2'
  const mod3Raw = await import(url3)
  const m3 = mod3Raw.default ?? mod3Raw
  expectGen = 3
  ;((m3.apply ?? m3.default?.apply))(makeCtx(3))
  const planLock = await callHandler('namingPlan', {})
  check(planLock.ok === true && Array.isArray(planLock.orders) && planLock.orders.every(function (o) { return o.sessionId !== 'io-s3' }), '再次重启后 locked 会话仍永不出单（值比对锁持久化成立）')
  // ---- #266：索引差值底座跨重启（面板关闭期间建号 → 重启后 attributed）----
  // 实例一内：注册 io-s4（repoKey acme/demo）+ 基线建档（GH_BASE，无归属，索引落盘）
  // 目录必须是真实存在的一处（这里用本文件开头造出来的临时目录）。2026-10-12 的 #1003 之后，
  // 空目录会被宿主如实拒绝（src/refresh/rooms/host/git-execution.ts:75-78 在起 gh 之前就返回失败），
  // 命名守护拉不到议题索引，索引底座就落不了盘，后面的跨重启差值也无从算起。
  const reg4 = await callHandler('registerNewSessionWatcher', { sessionId: 'io-s4', baselineTitle: '[New] New Bug', cwd: tmp, repoKey: 'acme/demo', hint: '关闭期间建的需求' })
  check(reg4.ok === true, 'registerNewSessionWatcher 受理（#266 实例一）')
  await callHandler('awaitCreatedIssue', { sessionId: 'io-s4' })
  await sleep(2600)  // 注册 nudge 结算（基线，800ms 窗）+ 1.2s 防抖落盘窗口
  {
    const jIdx = JSON.parse(readFileSync(stateFile, 'utf8'))
    check(jIdx.indexes && jIdx.indexes['acme/demo'] && jIdx.indexes['acme/demo']['2'], '索引快照随账目落盘（差值底座持久化）')
  }
  // 模拟「面板关闭（DSH 进程被重启）期间会话内建号」：新实例加载盘上账 → 索引含新号 77
  ghIndexText = GH_BASE + '{"number":77,"title":"关闭期间建的需求","state":"OPEN","updatedAt":"u77"}\n'
  await killInstance()  // 先让上一个实例停手，再加载新实例（模拟重启）
  const mod4Raw = await import('../package/lib/index.js?restart=266')
  const m4 = mod4Raw.default ?? mod4Raw
  expectGen = 4
  ;((m4.apply ?? m4.default?.apply))(makeCtx(4))
  const await4 = await callHandler('awaitCreatedIssue', { sessionId: 'io-s4' })
  // 重启后的首轮扫描（随 apply 启动的兜底跳）就可能已经把「面板关闭期间建的新号」结算掉了：那时
  // io-s4 已经拿到编号，这条通话如实回报「不再等待」（watching=false、stage=numbered）。所以这里只
  // 钉住「它给了自洽的答复、会话还在账上」，编号到底有没有落定由下一条断言验。
  check(!!await4 && await4.ok === true && (await4.watching === true || await4.stage === 'numbered'), '重启后 io-s4 仍在账上（等待中，或已被重启后的首轮扫描结算为编号档）')
  await sleep(600)
  const plan4 = await callHandler('namingPlan', {})
  const order4 = (plan4 && Array.isArray(plan4.orders)) ? plan4.orders.find(function (o) { return o.sessionId === 'io-s4' }) : null
  check(!!order4 && order4.kind === 'numbered' && order4.number === 77 && order4.title === '关闭期间建的需求', '重启后差值结算 → numbered 订单（#266 跨重启归属）')
  const res4 = await callHandler('namingResult', { sessionId: 'io-s4', outcome: 'renamed', title: '[#77] 关闭期间建的需求' })
  check(!!res4 && res4.ok === true, '重启后 numbered renamed 回报受理')
  const plan4Done = await callHandler('namingPlan', {})
  check(!!plan4Done && Array.isArray(plan4Done.orders) && plan4Done.orders.every(function (o) { return o.sessionId !== 'io-s4' }), '重启后落定收敛不再出单')
  await callHandler('cancelNewSessionWatcher', { sessionId: 'io-s4' })
  const plan4Prune = await callHandler('namingPlan', {})
  check(!!plan4Prune && Array.isArray(plan4Prune.orders) && plan4Prune.orders.every(function (o) { return o.sessionId !== 'io-s4' }), '取消监视后清账（终局清理通道可用）')
  // ---- #267：有限重试 + 面板级定败可见性（真实磁盘跨重启的预算持久化 · 值比对化解收尾）----
  // 剧本：连败三次达上限 → 定败出面板级清单（不再出单）→ 跨重启清单仍在 → 用户手改 → 值比对
  // 锁终局化解，提醒撤下。全程零 sleep 依赖（冷却窗以「不出单」断言，不等待墙上时钟）。
  const regS = await callHandler('namingRegister', { sessionId: 'io-s5', baselineTitle: '[New] 新建需求', cwd: '', hint: '定败样例' })
  check(regS.ok === true, '#267 注册受踪（io-s5）')
  const fA = await callHandler('namingResult', { sessionId: 'io-s5', outcome: 'failed', error: 'face 拒绝 #1' })
  check(!!fA && fA.ok === true && fA.exhausted === false, '#267 fail#1 受理且回执未达上限')
  const jF1 = JSON.parse(readFileSync(stateFile, 'utf8'))
  check(jF1.sessions['io-s5'] && jF1.sessions['io-s5'].failCount === 1 && typeof jF1.sessions['io-s5'].lastFailAt === 'number' && jF1.sessions['io-s5'].lastError === 'face 拒绝 #1', '#267 失败入账即时落盘（计数/时刻/摘要 · 预算跨重启底座）')
  const planC = await callHandler('namingPlan', {})
  check(!!planC && Array.isArray(planC.orders) && planC.orders.every(function (o) { return o.sessionId !== 'io-s5' }), '#267 冷却窗内不重复出单（瞬时故障自愈窗口生效）')
  // 重启一（实例 267a）：预算与冷却随盘恢复 —— 不因 DSH 重启归零、不重复出单
  await killInstance()  // 先让上一个实例停手，再加载新实例（模拟重启）
  const mod6Raw = await import('../package/lib/index.js?restart=267a')
  const m6 = mod6Raw.default ?? mod6Raw
  expectGen = 5
  ;((m6.apply ?? m6.default?.apply))(makeCtx(5))
  const planCR = await callHandler('namingPlan', {})
  check(!!planCR && Array.isArray(planCR.orders) && planCR.orders.every(function (o) { return o.sessionId !== 'io-s5' }), '#267 重启后冷却窗依旧生效（预算从盘恢复，未归零）')
  await callHandler('namingResult', { sessionId: 'io-s5', outcome: 'failed', error: 'face 拒绝 #2' })
  const fB = await callHandler('namingResult', { sessionId: 'io-s5', outcome: 'failed', error: 'face 拒绝 #3' })
  check(!!fB && fB.ok === true && fB.exhausted === true, '#267 连败第三次回执标注定败')
  const planX = await callHandler('namingPlan', {})
  check(!!planX && Array.isArray(planX.orders) && planX.orders.every(function (o) { return o.sessionId !== 'io-s5' }), '#267 定败后永不再出单（有限重试耗尽即收敛）')
  const fx5 = (planX && Array.isArray(planX.failures)) ? planX.failures.find(function (f) { return f.sessionId === 'io-s5' }) : null
  check(!!fx5 && fx5.count === 3 && fx5.error === 'face 拒绝 #3' && fx5.kind === 'draft' && fx5.hint === '定败样例', '#267 面板级定败清单携完整画像（次数/末次错误/档位形态/线索）')
  check(!!fx5 && !!fx5.lock && fx5.lock.baselineTitle === '[New] 新建需求', '#267 定败画像附值比对锁信息（协商化解依据随清单下发）')
  // 重启二（实例 267b）：定败清单仍在 —— 面板提醒跨重启不丢；依旧零出单
  await killInstance()  // 先让上一个实例停手，再加载新实例（模拟重启）
  const mod7Raw = await import('../package/lib/index.js?restart=267b')
  const m7 = mod7Raw.default ?? mod7Raw
  expectGen = 6
  ;((m7.apply ?? m7.default?.apply))(makeCtx(6))
  const planXR = await callHandler('namingPlan', {})
  const fx5r = (planXR && Array.isArray(planXR.failures)) ? planXR.failures.find(function (f) { return f.sessionId === 'io-s5' }) : null
  check(!!fx5r && fx5r.count === 3, '#267 重启后定败清单仍在（面板级提醒跨重启不丢账）')
  check(!!planXR && Array.isArray(planXR.orders) && planXR.orders.every(function (o) { return o.sessionId !== 'io-s5' }), '#267 重启后定败目标仍永不出单')
  // 化解路 A（主路）：用户手改 → 界面半值比对判锁回报 locked → 终局并撤下提醒
  const man = await callHandler('namingResult', { sessionId: 'io-s5', outcome: 'locked' })
  check(!!man && man.ok === true, '#267 手改锁定回报受理（值比对锁真检测由界面半执行）')
  const planM = await callHandler('namingPlan', {})
  check(!!planM && Array.isArray(planM.failures) && !planM.failures.some(function (f) { return f.sessionId === 'io-s5' }), '#267 化解后定败清单撤下（横幅自动消失语义）')
  check(!!planM && Array.isArray(planM.orders) && planM.orders.every(function (o) { return o.sessionId !== 'io-s5' }), '#267 锁定终局后永不出单（手改永不被覆盖闭环）')
  const jFM = JSON.parse(readFileSync(stateFile, 'utf8'))
  check(jFM.sessions['io-s5'] && jFM.sessions['io-s5'].locked === true, '#267 锁定终局即时落盘')
} catch (e) {
  check(false, 'IO 冒烟异常: ' + String((e && e.stack || e)).split('\n').slice(0, 4).join(' | '))
} finally {
  try { process.chdir(origCwd) } catch (e) {}
  if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
  else process.env.DSH_PROFILE_DIR = previousProfile
  try { rmSync(tmp, { recursive: true, force: true }) } catch (e) {}
}

console.log(failures ? '\nnaming 持久化冒烟失败 ' + failures + ' 项' : '\nnaming 持久化冒烟全部通过')
printGateResult('smoke-naming-persistence', total, failures ? 1 : 0)
process.exit(failures ? 1 : 0)
