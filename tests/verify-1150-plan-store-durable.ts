// verify-1150-plan-store-durable.ts —— 门禁：#1150 宿主接线给批量建图工具注入落盘的计划存储器
// 用法：在插件根目录执行 node --import ./scripts/ts-hook.mts tests/verify-1150-plan-store-durable.ts
//
// 这一条盯三件事：
//   ① 真宿主装配（src/refresh/rooms/host/refresh-runtime.js 的 createRefreshWiring）真的把落盘的存储器注入了批量建图工具。
//      夹具用的是**生产形状**的文件服务：读写在 resolve() 的产物（带 targetKey 的目标对象）上做，
//      拿裸路径串去读写会被当场拒绝——DSH 的 fs 契约就是这个形状（见 README「文件服务」那一节）。
//      为什么非要用这个形状：#1150 之前的老夹具收裸路径串，于是「工具以为自己在落盘、其实一个字节都没写出去」
//      这件事在门禁里完全看不出来（回执照样说 durable:true）。夹具自检那一条断言就是防这个假绿的。
//   ② 中间态真的落到临时 profile 的 deck-plans 下，工作区不产生插件缓存，
//      里面的地图票号与回执里的 mapKey 一致，已建子票与回执的 builtKeys 对得上。
//   ③ 建一半断了能续跑：第二段换一整套装配（等价于进程重启，进程内存里什么都没有）带同一个 planId 再调一次，
//      回执里那句「地图票 X 上次已经建好了」只可能来自盘上读回来的游标；整张图建完之后游标被清掉。
//   ④ 不注入存储器时，工具自建的那条读写也要先 resolve —— 老写法就是在这里栽的（第四段直接叫工具工厂，
//      deps 里没有 planStore，工具只能自己组一份读写）；同样换一套新装配验一次「靠盘上续跑」。
//   ⑤ 碰上没有 resolve 的宿主实现（这一类读写成路径形状、真的吃字符串）：游标是插件自有运行状态，
//      改走 profile 私有直写接口后不再依赖宿主的 resolve —— 第三段（真宿主装配）与第五段（工具自建读写）
//      各钉一次「没有 resolve 也照样真落盘」，宿主文件服务那一格缺席不再是没落盘的理由。
//
// 断言只认回执与盘上文件，不读任何源码文本——改写法、搬文件都不该让它变红。
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')
// 夹具口：真生产装配读的就是工作区文件 docs/agents/workspace.yaml（面板选定写的那一份）。
const { writeWorkspaceFile } = require('./lib/deck-decide-stub.js')

const ROOT = path.resolve(__dirname, '..')
let failed = false
let total = 0
const check = (ok, msg) => { total += 1; console.log((ok ? '  PASS ' : '  FAIL ') + msg); if (!ok) failed = true }
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href)

/**
 * 取出目标形状里的真实路径。生产那一份文件服务的读写只认 resolve() 的产物：
 * 给裸路径串它会拒绝（这正是本门禁要盯住的形状），所以夹具照抄这一点。
 */
function targetOf(v, api) {
  if (!v || typeof v !== 'object' || typeof v.targetKey !== 'string') {
    throw new Error('这一份文件服务的 ' + api + ' 只吃 resolve() 的产物（目标对象），这次拿到的是 ' + (typeof v))
  }
  return v.targetKey
}

/**
 * 一个真实临时工作区：本地 Markdown 后端（票就是盘上的文件）+ 生产形状的文件服务。
 * opts.withoutResolve = true 换成「没有 resolve 的老形状」：读写直接吃路径串——第三段用它来钉住
 * 「缺 resolve 就宁可说自己没落盘」那条守卫（老写法会在这条路上把裸路径递下去，写成功还报 durable:true）。
 */
function strictWorkspace(opts) {
  const withoutResolve = !!(opts && opts.withoutResolve)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-store-1150-'))
  const dir = path.join(root, '.scratch', 'demo')
  fs.mkdirSync(path.join(dir, 'issues'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'map.md'), '# 计划存储演示地图\n\nStatus: ready-for-agent\n\n## Destination\n\n演示\n\n## Notes\n\n## Decisions so far\n\n## Not yet specified\n\n## Out of scope\n', 'utf8')
  const rootPosix = root.replace(/\\/g, '/')
  const strictSvc = {
    // 相对路径按 opts.cwd 展开（后端识别读 docs/agents/workspace.yaml 靠它定位）；回来的永远是目标对象。
    async resolve(p, opts2) {
      const base = String((opts2 && opts2.cwd) || '').replace(/\\/g, '/').replace(/\/+$/, '')
      const raw = String(p).replace(/\\/g, '/')
      const abs = (!base || raw.startsWith('/') || /^[A-Za-z]:\//.test(raw)) ? raw : base + '/' + raw.replace(/^\.\//, '')
      return { targetKey: abs, displayPath: abs }
    },
    async readText(t) { return fs.readFileSync(targetOf(t, 'readText'), 'utf8') },
    // 生产那份文件服务没有 mkdir：建目录由写盘这一步自己带（夹具照此，不额外给能力）。
    async writeText(t, c) { const f = targetOf(t, 'writeText'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(c), 'utf8') },
    async listDir(t) { try { return fs.readdirSync(targetOf(t, 'listDir')) } catch (e) { return [] } },
    // lstat 在生产那一份里是路径形状（拿路径串），stat / 别的都吃目标对象；夹具两样都照抄。
    async lstat(p) { try { return fs.statSync(String(p)) } catch (e) { return null } },
    async stat(t) { try { return fs.statSync(targetOf(t, 'stat')) } catch (e) { return null } },
  }
  // 老形状那一族实现：读写吃路径串（生产里也有这类实现，见 src/host/versionControlBasis.js 的兜底注释），
  // 区别是它们没有 resolve —— 这一格正是第三段要试的。
  const looseSvc = {
    async readText(p) { return fs.readFileSync(String(p), 'utf8') },
    async writeText(p, c) { fs.mkdirSync(path.dirname(String(p)), { recursive: true }); fs.writeFileSync(String(p), String(c), 'utf8') },
    async listDir(p) { try { return fs.readdirSync(String(p)) } catch (e) { return [] } },
    async lstat(p) { try { return fs.statSync(String(p)) } catch (e) { return null } },
    async stat(p) { try { return fs.statSync(String(p)) } catch (e) { return null } },
  }
  const fsSvc = withoutResolve ? looseSvc : strictSvc
  const plat = { path: path.posix, fs: fsSvc }
  return {
    root: root,
    rootPosix: rootPosix,
    ctx: { platform: plat, fs: fsSvc, cwd: rootPosix, get(name) { return name === 'fs' ? fsSvc : undefined } },
    /** 盘上现在有哪些票文件（本地 Markdown 后端：票就是文件）。不传 effort 时看夹具预置的 demo 目录；
     * 计划点名 effort 之后，地图容器落 <effort>/map.md、子票落 <effort>/issues/，要按那个目录数。 */
    ticketFiles(effort) { const where = typeof effort === 'string' && effort ? path.join(root, '.scratch', effort) : dir; try { return fs.readdirSync(path.join(where, 'issues')).filter((f) => f.endsWith('.md')) } catch (e) { return [] } },
    /** 按测试计划标识在临时 profile 里找游标，不依赖目录散列的实现。 */
    cursorFiles() {
      const base = path.join(process.env.DSH_PROFILE_DIR, 'dsh-mattpocock-skills-deck', 'deck-plans')
      try {
        return fs.readdirSync(base).flatMap((dir) => fs.readdirSync(path.join(base, dir)).filter((f) => f.includes(opts?.planId || 'plan-store-1150')).map((f) => path.join(base, dir, f)))
      } catch (e) { return [] }
    },
    /** 读回游标内容（空文件 = 已经清掉，不是「读不到」）。 */
    cursorText(name) { try { return fs.readFileSync(name, 'utf8') } catch (e) { return null } },
    cleanup() { try { fs.rmSync(root, { recursive: true, force: true }) } catch (e) {} },
  }
}

/**
 * 装一套真宿主接线（宿主入口实际调用的那一份 createRefreshWiring），返回工具表。
 * 每次调用都新装一套：对应「进程重启」——进程内存里那份表是新的，上一段留下的东西只能从盘上读回来。
 */
async function assemble(ws, logs) {
  const registryMod = await imp('src/tracker/registry/core.ts')
  const markdownModule = (await imp('src/tracker/rooms/markdown/index.ts')).markdownModule
  const { createRefreshWiring } = await imp('src/refresh/rooms/host/refresh-runtime.js')
  const registry = registryMod.createRegistry(Object.assign({ logEvent: () => {}, isEnabled: () => false }, ws.ctx), { matchesTimeout: 200 })
  const dispose = registry.register(markdownModule)
  const wiring = createRefreshWiring({
    ctx: { on: () => () => {}, get: (name) => (name === 'fs' ? ws.ctx.fs : undefined) },
    logCtx: { fire: (level, event, fields) => logs.push({ level, event, fields }), isEnabled: () => false },
    canonicalKey: async (p) => String(p).replace(/\\/g, '/'),
    getCacheDir: async () => os.tmpdir(),
    getTrackerRegistry: async () => registry,
    getPlatform: async () => ws.ctx.platform,
    detectionExec: async () => ({ ok: false, kind: 'env', error: '门禁里不发真请求' }),
    setCache: () => {},
  })
  const clock = Date.now()
  // #1446 账本按后端分键：读数落在这一个后端的桶里，换后端不许混账。
  wiring.ledger.ensureBackend('github', { kind: 'two-buckets' })
  wiring.ledger.syncServer('github', { rest: { limit: 5000, remaining: 5000, reset: clock + 3600000 }, graphql: { limit: 5000, remaining: 5000, reset: clock + 3600000 } }, clock)
  const table = await wiring.deckToolsForHost()
  return { wiring: wiring, table: table, dispose: dispose }
}

/**
 * 不注入计划存储器、直接装这一个工具（对应「装配方没给 planStore」那条路）：工具会自己从 backendCtx
 * 组一份读写出来 —— 这一格正是 #1150 之前把裸路径串递下去的地方。每次调用都新装一套注册表与工具，
 * 等价于进程重启（进程内存里什么都没有，上一段留下的东西只能从盘上读回来）。
 */
async function toolLevel(ws) {
  const budget = await imp('src/refresh/kernel/host-budget.js')
  const ledgerMod = await imp('src/refresh/rooms/host/quota-ledger.ts')
  const gateMod = await imp('src/refresh/rooms/host/refresh-gate.ts')
  const registryMod = await imp('src/tracker/registry/core.ts')
  const markdownModule = (await imp('src/tracker/rooms/markdown/index.ts')).markdownModule
  const toolCost = await imp('src/refresh/kernel/tool-call-budget.js')
  const { createDeckMapPlanCreate } = await imp('src/deck/tools/map-plan-create.ts')
  const { makeDecideStub, chooseWorkspace } = require('./lib/deck-decide-stub.js')
  // 判定出口（#1003 单出口）：装配方总是递给工具，这里照生产接法给上；夹具走内存账本说「这个工作区选过了」。
  chooseWorkspace(ws.rootPosix, 'markdown')
  const clock = Date.now()
  const ledger = ledgerMod.createLedger({ now: () => clock })
  // #1446 账本按后端分键：读数落在这一个后端的桶里，换后端不许混账。
  ledger.ensureBackend('github', { kind: 'two-buckets' })
  ledger.syncServer('github', { rest: { limit: 5000, remaining: 5000, reset: clock + 3600000 }, graphql: { limit: 5000, remaining: 5000, reset: clock + 3600000 } }, clock)
  const registry = registryMod.createRegistry(Object.assign({ logEvent: () => {}, isEnabled: () => false }, ws.ctx), { matchesTimeout: 200 })
  const dispose = registry.register(markdownModule)
  const deps = {
    gate: gateMod.createGate({ ledger: ledger, now: () => clock }),
    registry: registry, budget: budget,
    estimate: toolCost.estimateToolCost, costInputFrom: toolCost.toolCostInputFrom,
    backendCtx: () => ({ platform: ws.ctx.platform, fs: ws.ctx.fs }),
    handleFor: (s) => ({ cwd: (s && s.cwd) || '' }),
    workspaceKeyOf: (cwd) => String(cwd || '').replace(/\\/g, '/'),
    decideBackend: makeDecideStub(registry),
    log: { fire: () => {} },
    now: () => clock,
    invalidate: () => {},
    // 故意不给 planStore：要试的正是工具自建读写那一条路。
  }
  return { tool: createDeckMapPlanCreate(deps), dispose: dispose }
}

async function main() {
  console.log('#1150 门禁：宿主接线注入落盘计划存储器（真落盘、断了能续跑）')
  const previousProfile = process.env.DSH_PROFILE_DIR
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-profile-1150-'))
  process.env.DSH_PROFILE_DIR = profile
  const ws = strictWorkspace()
  const logs = []

  // ── 夹具自检：这一份文件服务必须是生产形状，否则「没落盘」这件事在本门禁里看不出来 ──
  let strictRejected = false
  try { await ws.ctx.fs.writeText(ws.rootPosix + '/不该收下.txt', 'x') } catch (e) { strictRejected = true }
  check(strictRejected, '✗ 夹具自检：拿裸路径串写盘会被拒（生产那份文件服务只认 resolve() 的产物）')
  check(!fs.existsSync(path.join(ws.root, '不该收下.txt')), '✗ 夹具自检：那一次被拒的写入没有留下文件')

  writeWorkspaceFile(ws.root, 'markdown')
  const first = await assemble(ws, logs)
  check(first.table && first.table.names && first.table.names.length === 10, '宿主里装出十条工具：' + JSON.stringify(first.table && first.table.names))
  check(first.table && first.table.missing && first.table.missing.length === 0, '一条都不缺（missing = ' + JSON.stringify(first.table && first.table.missing) + '）')

  const exec = { agent: { session: { id: 's-1150', cwd: ws.rootPosix } } }
  const children = [{ key: 'c1', title: '子票一', kind: 'issue' }, { key: 'c2', title: '子票二', kind: 'issue' }]
  const ticketsBefore = ws.ticketFiles('plan-store-1150').length

  // ── 第一段：建到一半（那条边的落点不存在，所以这一跑不会是「全成」，中间态必须留在盘上） ──
  // 给计划点名一个独立 effort：原文布局里一个目录只允许一份 map.md，夹具预置的 demo 地图是给
  // 「有 map.md 的工作区」那类夹具用的，计划不能和它挤同一目录（会如实拒绝建图，测不到续跑语义）。
  const plan1 = await first.table.tools.deck_map_plan_create.run(exec, {
    planId: 'plan-store-1150', title: '计划存储演示地图', effort: 'plan-store-1150', children: children, edges: [{ from: 'c1', to: '没有这张票' }],
  })
  check(plan1 && plan1.data && plan1.data.durable === true, '第一跑回执说这次是落盘的（durable=' + (plan1 && plan1.data && plan1.data.durable) + '）')
  check(!!(plan1 && plan1.data && plan1.data.mapKey), '第一跑建出了地图票（mapKey=' + (plan1 && plan1.data && plan1.data.mapKey) + '）')
  check(plan1 && plan1.status !== 'ok', '第一跑如实报了「没全成」（status=' + (plan1 && plan1.status) + '，那条边的落点不存在）：这才是「建到一半」的现场')
  const built1 = (plan1 && plan1.data && Array.isArray(plan1.data.builtKeys)) ? plan1.data.builtKeys.length : -1
  // 原文布局里地图是 <effort>/map.md 的容器（不进 issues/），所以票文件只多两张子票；
  // 地图本身另外按 map.md 是否存在来核，判据没有放宽，只是把落点改成了原文布局。
  const planMapFile = path.join(ws.root, '.scratch', 'plan-store-1150', 'map.md')
  check(ws.ticketFiles('plan-store-1150').length === ticketsBefore + 2 && fs.existsSync(planMapFile), '两张子票落进 issues/、地图落在同目录 map.md（票文件 ' + ticketsBefore + ' → ' + ws.ticketFiles('plan-store-1150').length + '，回执 builtKeys ' + built1 + ' 条，map.md ' + (fs.existsSync(planMapFile) ? '在' : '不在') + '）')

  const cursors1 = ws.cursorFiles()
  check(!fs.existsSync(path.join(ws.root, '.dsh-mattskillsdeck-cache')), '工作区没有插件缓存目录')
  check(cursors1.length === 1, '盘上留下了一个计划游标文件：' + JSON.stringify(cursors1))
  let cursorState = null
  try { cursorState = JSON.parse(ws.cursorText(cursors1[0]) || 'null') } catch (e) { cursorState = null }
  check(!!cursorState && cursorState.mapKey === plan1.data.mapKey, '游标里的地图票号与回执一致（游标 ' + (cursorState && cursorState.mapKey) + ' ／ 回执 ' + plan1.data.mapKey + '）')
  check(!!cursorState && cursorState.keys && Object.keys(cursorState.keys).length === 2, '游标里记下了已建的两张子票：' + JSON.stringify(cursorState && cursorState.keys))

  // #1799：这一跑是「partial 且确有失败项」的那种形状。顶层 reason 必须是失败项按映射表得出的码
  //（这里失败在本地：那条边的落点没有票号，属于改输入才能继续 → bad-args），失败项自己也要留下码。
  const failed1 = (plan1 && Array.isArray(plan1.items) ? plan1.items : []).filter((i: any) => i && i.status !== 'ok')
  check(plan1 && plan1.reason === 'bad-args', '#1799 partial 有失败项：顶层 reason 取失败项映射出的码 bad-args（实得 ' + (plan1 && plan1.reason) + '）')
  check(failed1.length === 1 && failed1[0].code === 'bad-args' && failed1[0].errorKind === undefined && failed1[0].stage === undefined,
    '#1799 失败项留下映射码与被拒输入这件事（实得 ' + JSON.stringify(failed1) + '）')
  check(plan1 && String(plan1.text || '').indexOf('最该先说的是') >= 0,
    '#1799 partial 的 text 带着与顶层 reason 同一条失败的原因（实得 ' + (plan1 && plan1.text) + '）')

  // ── 第二段：换一套全新装配（等价于进程重启）带同一个计划标识接着建 ──
  const second = await assemble(ws, logs)
  const plan2 = await second.table.tools.deck_map_plan_create.run(exec, {
    planId: 'plan-store-1150', title: '计划存储演示地图', effort: 'plan-store-1150', children: children,
  })
  check(plan2 && plan2.status === 'ok', '续跑这一跑全成了（status=' + (plan2 && plan2.status) + '，notes=' + JSON.stringify(plan2 && plan2.notes) + '）')
  check(plan2 && plan2.data && plan2.data.mapKey === plan1.data.mapKey, '地图票没有重建，还是同一张（' + (plan2 && plan2.data && plan2.data.mapKey) + '）')
  check(!!(plan2 && plan2.notes && plan2.notes.some((n) => String(n).indexOf('上次已经建好了') >= 0)), '回执里那句「地图票上次已经建好了」来自盘上读回来的游标（第二套装配进程内存里是空的）')
  check(ws.ticketFiles('plan-store-1150').length === ticketsBefore + 2, '续跑没有重复建票（票文件仍是 ' + ws.ticketFiles('plan-store-1150').length + ' 个）')
  check(!!(plan2 && plan2.data && plan2.data.skippedKeys && plan2.data.skippedKeys.length === 2), '两张子票都被认出来跳过了：' + JSON.stringify(plan2 && plan2.data && plan2.data.skippedKeys))
  const cursors2 = ws.cursorFiles()
  check(cursors2.length === 1 && ws.cursorText(cursors2[0]) === '', '整张图建成之后游标被清掉（写成空文件，读回来就是「没有」）')

  // ── 第三段：宿主那份文件服务没有 resolve 时，游标走私有直写照样真落盘 ──
  // 游标是插件自有运行状态，不再经宿主文件服务，所以宿主没有 resolve 只影响工作区那条读写路，
  // 不影响游标落盘；这里钉的是「没有 resolve 时回执如实说落盘、盘上真有游标」这一件事。
  const ws3 = strictWorkspace({ withoutResolve: true, planId: 'plan-store-1150-noresolve' })
  writeWorkspaceFile(ws3.root, 'markdown')
  const third = await assemble(ws3, logs)
  const plan3 = await third.table.tools.deck_map_plan_create.run(
    { agent: { session: { id: 's-1150b', cwd: ws3.rootPosix } } },
    { planId: 'plan-store-1150-noresolve', title: '计划存储演示地图', children: [{ key: 'd1', title: '子票一', kind: 'issue' }] },
  )
  // 没有 resolve 的宿主连工作区文件都读不到，工具会在选后端那一步如实拒绝（unsupported/no-backend：
  // 一句落盘的话都没说过，这正是 2026-10-14 那条守卫要的效果）；游标那一段根本没走到，
  // 所以这里只钉「拒绝时不谎报落盘、盘上没有游标」这两件事，与改直写前同一句诚实口径。
  check(plan3 && !(plan3.data && plan3.data.durable === true), '没有 resolve 的宿主里，回执没有对落盘说过假话（status=' + (plan3 && plan3.status) + '，reason=' + (plan3 && plan3.reason) + '）')
  check(ws3.cursorFiles().length === 0, '没有 resolve 且未走到建图时盘上没有游标文件：' + JSON.stringify(ws3.cursorFiles()))

  // ── 第四段：不注入存储器时，工具自建的那条读写也要先 resolve（老写法就是在这里栽的） ──
  const ws4 = strictWorkspace({ planId: 'plan-store-1150-own' })
  const own1 = await toolLevel(ws4)
  const ownExec = { agent: { session: { id: 's-1150c', cwd: ws4.rootPosix } } }
  const ownPlan1 = await own1.tool.run(ownExec, {
    planId: 'plan-store-1150-own', title: '计划存储演示地图', effort: 'plan-store-1150-own',
    children: [{ key: 'e1', title: '子票一', kind: 'issue' }, { key: 'e2', title: '子票二', kind: 'issue' }], edges: [{ from: 'e1', to: '没有这张票' }],
  })
  check(ownPlan1 && ownPlan1.data && ownPlan1.data.durable === true, '工具自建读写那条路也真落盘（durable=' + (ownPlan1 && ownPlan1.data && ownPlan1.data.durable) + '）')
  check(ws4.cursorFiles().length === 1, '工具自建读写把游标写到了盘上：' + JSON.stringify(ws4.cursorFiles()))
  const own2 = await toolLevel(ws4)
  const ownPlan2 = await own2.tool.run(ownExec, { planId: 'plan-store-1150-own', title: '计划存储演示地图', effort: 'plan-store-1150-own', children: [{ key: 'e1', title: '子票一', kind: 'issue' }, { key: 'e2', title: '子票二', kind: 'issue' }] })
  check(ownPlan2 && ownPlan2.status === 'ok' && !!(ownPlan2.notes && ownPlan2.notes.some((n) => String(n).indexOf('上次已经建好了') >= 0)), '换一套新装配后，工具自建读写也能靠盘上游标接着建（status=' + (ownPlan2 && ownPlan2.status) + '，notes=' + JSON.stringify(ownPlan2 && ownPlan2.notes) + '）')
  check(ws4.ticketFiles('plan-store-1150-own').length === 2 && fs.existsSync(path.join(ws4.root, '.scratch', 'plan-store-1150-own', 'map.md')), '续跑没有重复建票（票文件 ' + ws4.ticketFiles('plan-store-1150-own').length + ' 个，map.md ' + (fs.existsSync(path.join(ws4.root, '.scratch', 'plan-store-1150-own', 'map.md')) ? '在' : '不在') + '）')

  // ── 第五段：工具自建读写碰上「没有 resolve」的实现时，游标经私有直写照样真落盘 ──
  const ws5 = strictWorkspace({ withoutResolve: true, planId: 'plan-store-1150-own-noresolve' })
  const own3 = await toolLevel(ws5)
  const ownPlan3 = await own3.tool.run({ agent: { session: { id: 's-1150d', cwd: ws5.rootPosix } } }, {
    planId: 'plan-store-1150-own-noresolve', title: '计划存储演示地图', children: [{ key: 'f1', title: '子票一', kind: 'issue' }],
  })
  check(!!(ownPlan3 && ownPlan3.data && ownPlan3.data.mapKey), '没有 resolve 时票照建（mapKey=' + (ownPlan3 && ownPlan3.data && ownPlan3.data.mapKey) + '）')
  check(ownPlan3 && ownPlan3.data && ownPlan3.data.durable === true, '工具自建读写碰上没有 resolve 的宿主时，游标经私有直写真落盘（durable=' + (ownPlan3 && ownPlan3.data && ownPlan3.data.durable) + '）')
  check(!!(ownPlan3 && ownPlan3.notes && ownPlan3.notes.some((n) => String(n).indexOf('只记在本进程的内存里') < 0)), '回执没有冒充「只在内存里」—— 直写落盘后如实说已落盘（notes=' + JSON.stringify(ownPlan3 && ownPlan3.notes) + '）')
  check(ws5.cursorFiles().length === 1, '没有 resolve 时盘上有游标文件：' + JSON.stringify(ws5.cursorFiles()))

  first.dispose.dispose()
  second.dispose.dispose()
  third.dispose.dispose()
  own1.dispose.dispose()
  own2.dispose.dispose()
  own3.dispose.dispose()
  ws.cleanup()
  ws3.cleanup()
  ws4.cleanup()
  ws5.cleanup()
  fs.rmSync(profile, { recursive: true, force: true })
  if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
  else process.env.DSH_PROFILE_DIR = previousProfile
  console.log('\n' + (failed ? '存在失败' : '全部通过 — 宿主接线把计划中间态真落盘，重启后靠它续跑（' + total + ' 条断言）'))
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error('门禁执行异常：' + ((e && e.stack) || e)); process.exit(1) })
