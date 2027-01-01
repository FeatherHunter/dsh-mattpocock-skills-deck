// tests/verify-notification-events.ts —— 门禁：通知事件库（票 #1693，规格 #1681 阶段 2）
//
// 为什么要有它：降级与失败现在只有临时提示，关掉面板或重启就丢历史；这张票把通知做成事件库
// （宿主落盘、工作区共享），但铁律是「当前是否降级永远从快照派生，事件库只记历史」。这扇门禁
// 同时守住这两件事，不然改天有人把「读事件库判降级」当成顺手优化，重启时就会配错对。
//
// 它守六件事（票面「做完判据」逐条对应）：
//   ① 四类事件（降级开始、降级恢复、刷新失败、写失败）都落盘，且同一工作区的另一条路径能读回
//      （模拟重启：同一个临时目录再开一个 store 实例）；
//   ② 事件身份 =（仓库、类型、开始时刻）；恢复只配「未闭合且开始时刻最晚」的一条，重启后不配错，
//      跨仓库不配；没有未闭合的开始就不伪造恢复；
//   ③ 去重只合并瞬时事件、清理只清已闭合的历史，未闭合的降级开始一条不少；
//   ④ 当前是否降级只认快照的 fallback:'rest'（复用 fallbackStandingOf），事件库说降级而快照说
//      没降级时按快照，并把「历史与快照不一致」单列出来（负例能红）；
//   ⑤ 时间参数住中央 YAML（保留期 ttl、去重窗 intervals），条数上限与文本上限是代码常量；
//      两个新模块里没有一个定时器（静态扫描 setInterval / setTimeout）；
//   ⑥ 真实接线：createIssueList 的 adoptSnapshot 漏斗、createSessionRefresh 的失败分支、
//      createDeckExec 的写失败分支都真的把事件交给事件库（用假依赖 + 真 store 跑一遍）。
//
// 反例测试（test-the-test）：把「未闭合的降级开始不被清理」那条断言临时改成相反，等它红一次再修回。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { printGateResult } from './lib/gate-result.ts'
import { createOwnedRuntimeFileSystem, storageIdentity, storageWorkspaceIdentity } from '../src/shared/profile-storage.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GATE = 'verify-notification-events'
let total = 0
let failed = 0

function check(ok: unknown, msg: string): void {
  total += 1
  if (ok) {
    console.log('  PASS ' + msg)
    return
  }
  failed += 1
  console.log('  FAIL ' + msg)
}

const srcText = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const exists = (rel: string): boolean => fs.existsSync(path.join(ROOT, rel))
async function imp(rel: string): Promise<any> {
  return await import(pathToFileURL(path.join(ROOT, rel)).href)
}
function section(title: string): void { console.log('\n## ' + title) }
// 事件正文只许是结构化内容（机器码与短参数），不许出现中文界面文案：这个判据用来看落盘 JSON。
const hasCjk = (v: unknown): boolean => /[\u4e00-\u9fff]/.test(String(v))
// 静态扫描只看看代码行：注释里出现中文是正常的（注释是给人看的），代码里出现中文才可能是写死的文案。
const codeOnly = (src: string): string => String(src)
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split(/\r?\n/)
  .map((line: string) => line.replace(/\/\/.*$/, ''))
  .join('\n')

const KERNEL = 'src/refresh/kernel/notification-events.ts'
const STORE = 'src/refresh/rooms/host/notification-store.ts'
const INSTANT = 'refresh-failed'
const WRITE = 'write-failed'
const START = 'degraded-start'
const RECOVERY = 'degraded-recovery'

// ---------------------------------------------------------------------------
// 0. 文件与静态口径：事件库与快照同目录独立文件；两个新模块不排定时器；时间参数走中央 YAML。
// ---------------------------------------------------------------------------
section('0 文件与静态口径')
check(exists(KERNEL), '纯逻辑模块存在：' + KERNEL)
check(exists(STORE), '落盘模块存在：' + STORE)
const kernelSrc = exists(KERNEL) ? srcText(KERNEL) : ''
const storeSrc = exists(STORE) ? srcText(STORE) : ''
check(!/setInterval|setTimeout/.test(kernelSrc), '纯逻辑模块里没有任何定时器（不新增后台节拍）')
check(!/setInterval|setTimeout/.test(storeSrc), '落盘模块里没有任何定时器（清理挂在写入与读取两头）')
check(!hasCjk(codeOnly(storeSrc)), '落盘模块的代码里没有中文界面文案：只写机器码与短参数，文案在客户端按词条渲染')
check(storeSrc.includes('NOTIFICATION_EVENT_DEDUPE_MS'), '去重窗引用中央生成的常量，不自己写数字')
check(storeSrc.includes('NOTIFICATION_EVENT_RETENTION_MS'), '保留期引用中央生成的常量，不自己写数字')
check(srcText('config/intervals.yaml').includes('notificationEventDedupeMs:'), '去重窗住 config/intervals.yaml')
check(srcText('config/ttl.yaml').includes('notificationEventRetentionMs:'), '保留期住 config/ttl.yaml')
check(srcText('scripts/generate-time-config.mts').includes("'NOTIFICATION_EVENT_DEDUPE_MS'") && srcText('scripts/generate-time-config.mts').includes("'NOTIFICATION_EVENT_RETENTION_MS'"), '两个键都登记进时间配置生成器的 KEYS 表')
const indexSrc = srcText('src/host/index.ts')
const hostNotifSrc = srcText('src/host/notifications.ts')
const notifStoreLoader = "import('../refresh/rooms/host/notification-store.js')"
check(indexSrc.includes("import('./notifications.js')") && indexSrc.includes(notifStoreLoader), '#1681：宿主入口是唯一装配点：懒加载接线叶子，也把事件库的加载钩子交给它（refresh-outside-only-contract 只许入口深引刷新房）')
check(hostNotifSrc.includes('loadStore') && hostNotifSrc.includes('createNotificationStore') && !/import\s*\([^)]*refresh\/rooms/.test(hostNotifSrc) && !/from\s+['"][^'"]*refresh\/rooms/.test(hostNotifSrc), '#1681：事件库加载落在 src/host/notifications.ts，且叶子自己不深引刷新房（加载钩子由入口注入；只查 import 形式，注释里可以解释这条规则）')
check(indexSrc.includes('noteSnapshot'), '宿主入口把降级开始/恢复的记事件口注入列表取数')
check(indexSrc.includes('noteRefreshFailure'), '宿主入口把刷新失败记事件口注入刷新路')
check(indexSrc.includes('noteWriteFailure'), '宿主入口把写失败记事件口注入代执行')
check(srcText('src/refresh/rooms/host/issue-list-fetch.ts').includes('noteSnapshot'), '列表取数的 adoptSnapshot 漏斗会记降级开始/恢复')
check(srcText('src/refresh/kernel/write-event-detection.ts').includes('isDeckWriteTool'), '写工具表对外可判定（isDeckWriteTool）')
// #1835：两类以前没有历史的失败（探测失败、快照取数失败）由宿主两个失败出口补记；这里先静态确认出口真的接了记事件口，
// 真实的失败段判重与落盘在 section 3 用假依赖 + 真 store 跑。
check(srcText('src/refresh/rooms/host/probe-handler.ts').includes('noteRefreshFailure'), '探测失败的宿主出口把历史记进事件库（#1835）')
check(srcText('src/refresh/rooms/host/session-snapshot-cache.ts').includes('noteRefreshFailure'), '快照取数失败的宿主出口把历史记进事件库（#1835）')

// ---------------------------------------------------------------------------
// 1. 纯逻辑：身份、配对、去重、清理、解析、当前状态从快照派生
// ---------------------------------------------------------------------------
section('1 纯逻辑：身份与恢复配对')
let K: any = null
try { K = await imp(KERNEL) } catch (e) { console.log('  （纯逻辑模块加载失败：' + String(e) + '）') }
check(!!K, '纯逻辑模块能被加载')
if (K) {
  check(K.NOTIFICATION_EVENT_SCHEMA === 1, '事件文件版本是 1（与快照信封同一种版本口径）')
  check(Array.isArray(K.NOTIFICATION_EVENT_TYPES) && K.NOTIFICATION_EVENT_TYPES.length === 4, '四类事件都在类型表里')
  check(K.NOTIFICATION_EVENT_TYPES.join(',') === [START, RECOVERY, INSTANT, WRITE].join(','), '四类事件的名字与票面一致')
  check(K.NOTIFICATION_EVENT_MAX_EVENTS === 500, '条数上限是代码常量 500（票面：上限不用时间配置）')
  check(K.NOTIFICATION_EVENT_MAX_TEXT === 200, '文本裁剪上限是代码常量 200（日志不落长原文）')

  const id1 = K.eventIdOf('acme/demo', WRITE, 1000)
  check(typeof id1 === 'string' && id1.length > 0, '事件身份能拼出字符串')
  check(id1 === K.eventIdOf('acme/demo', WRITE, 1000), '同三要素（仓库、类型、开始时刻）恒等')
  check(id1 !== K.eventIdOf('acme/demo', INSTANT, 1000), '类型不同即不同身份')
  check(id1 !== K.eventIdOf('other/repo', WRITE, 1000), '仓库不同即不同身份')
  check(id1 !== K.eventIdOf('acme/demo', WRITE, 1001), '开始时刻不同即不同身份')

  const startAt = (now: number, repo?: string) => ({ repo: repo || 'acme/demo', now: now, code: START, params: { reason: 'other' } })
  check(K.openDegradedStartOf([]) === null, '空历史里没有未闭合的降级开始')
  let evs = K.appendDegradedStart([], startAt(1000))
  check(evs.length === 1 && evs[0].type === START && evs[0].repo === 'acme/demo', '降级开始落一条事件')
  check(evs[0].endedAt === null && evs[0].count === 1, '降级开始默认未闭合、次数 1')
  check(evs[0].code === START && evs[0].params && evs[0].params.reason === 'other', '事件正文只存机器码与短参数（降级原因记成 quota/other 枚举）')
  check(!('summary' in evs[0]) && !('detail' in evs[0]), '新事件不再写 summary/detail 这类界面文案字段')
  check(!hasCjk(JSON.stringify(evs[0])), '新事件落进 JSON 的中文文案为零（文案由客户端按词条渲染）')
  check(K.appendDegradedStart(evs, startAt(1500)).length === 1, '已有一条未闭合的降级开始时不重复记（同一段降级只有一个开始）')
  evs = K.appendDegradedStart(evs, startAt(1600))
  evs = K.appendDegradedRecovery(evs, startAt(2000))
  check(evs.filter((e: any) => e.type === START).length === 1 && evs.filter((e: any) => e.type === RECOVERY).length === 1, '恢复时开始闭合、另记一条恢复事件')
  check(evs[0].endedAt === 2000, '被闭合的开始带上恢复时刻')
  const rec = evs.filter((e: any) => e.type === RECOVERY)[0]
  check(rec && rec.startedAt === evs[0].endedAt, '恢复事件与它配对的那条开始用同一时刻，重启后能对上')
  check(K.appendDegradedRecovery(evs, startAt(2100)).length === evs.length, '没有未闭合的开始时不伪造恢复')
  evs = K.appendDegradedStart(evs, startAt(2200))
  check(K.openDegradedStartOf(evs) !== null && K.openDegradedStartOf(evs).startedAt === 2200, '新一段降级重新开一条未闭合的开始')

  const openEvent = (at: number) => ({ id: K.eventIdOf('acme/demo', START, at), type: START, repo: 'acme/demo', startedAt: at, endedAt: null, count: 1, code: START, params: {}, updatedAt: at })
  const two = [openEvent(1000), openEvent(2000)]
  const open = K.openDegradedStartOf(two)
  check(open !== null && open.startedAt === 2000, '有两条未闭合时只挑开始时刻最晚的那条配对')
  const closedLater = K.appendDegradedRecovery(two, startAt(2500))
  check(closedLater.filter((e: any) => e.type === START && e.startedAt === 2000)[0].endedAt === 2500, '恢复只闭合最晚那条开始')
  check(closedLater.filter((e: any) => e.type === START && e.startedAt === 1000)[0].endedAt === null, '更早那条未闭合的开始原样保留')
  const closedAll = K.appendDegradedRecovery(closedLater, startAt(2600))
  check(closedAll.filter((e: any) => e.type === START).every((e: any) => e.endedAt !== null), '再来一次恢复把剩下那条也闭合')
  check(K.appendDegradedRecovery(K.appendDegradedStart([], startAt(1000)), startAt(1100, 'other/repo')).filter((e: any) => e.repo === 'acme/demo')[0].endedAt === null, '跨仓库的恢复不会误配别人的降级开始')

  section('1b 纯逻辑：去重与清理')
  const inst = (now: number, dedupeMs?: number) => ({ repo: 'acme/demo', now: now, type: INSTANT, code: INSTANT, params: { reason: '超时' }, dedupeMs: dedupeMs || 600 })
  let dedup = K.appendInstant([], inst(1000))
  check(dedup.length === 1 && dedup[0].count === 1, '第一条瞬时事件落一条')
  dedup = K.appendInstant(dedup, inst(1500))
  check(dedup.length === 1 && dedup[0].count === 2, '去重窗内重复出现并入上一条：只把次数加一')
  check(dedup[0].startedAt === 1000 && dedup[0].updatedAt === 1500, '并入时保留首次开始时刻、更新最后时刻')
  dedup = K.appendInstant(dedup, inst(2100))
  check(dedup.length === 2, '超出去重窗后再出现记新的一条')
  const mixed = K.appendInstant(K.appendInstant([], inst(1000)), { repo: 'acme/demo', now: 1001, type: WRITE, code: WRITE, params: { reason: '拒绝' }, dedupeMs: 600 })
  check(mixed.length === 2, '不同类型的瞬时事件不互相合并')
  // #1835：同一类型里的不同环节（探测失败 / 取数失败）是两件事，不能按「同仓库同类型」合并成一条，
  // 否则后到那条的环节信息会被吞掉（票面拍板 Q1 明确禁止）。
  const stageProbe = (now: number) => ({ repo: 'acme/demo', now: now, type: INSTANT, code: 'refresh-failed.probe', params: { kind: 'network' }, dedupeMs: 600 })
  const stageSnap = (now: number) => ({ repo: 'acme/demo', now: now, type: INSTANT, code: 'refresh-failed.snapshot', params: { kind: 'fetch-failed' }, dedupeMs: 600 })
  const stageBoth = K.appendInstant(K.appendInstant([], stageProbe(1000)), stageSnap(1001))
  check(stageBoth.length === 2 && stageBoth[0].code === 'refresh-failed.probe' && stageBoth[1].code === 'refresh-failed.snapshot', '同类型不同环节的失败不互相吞并（去重键含机器码）')
  const stageMerged = K.appendInstant(stageBoth, stageProbe(1500))
  check(stageMerged.length === 2 && stageMerged.filter((e: any) => e.code === 'refresh-failed.probe')[0].count === 2, '同一环节在去重窗内仍按原规则合并、次数加一')
  const stageLegacyMerge = K.appendInstant([{ id: K.eventIdOf('acme/demo', INSTANT, 1000), type: INSTANT, repo: 'acme/demo', startedAt: 1000, endedAt: 1000, count: 1, summary: '旧', detail: '', updatedAt: 1000 }], { repo: 'acme/demo', now: 1500, type: INSTANT, code: 'refresh-failed', params: { reason: 'x' }, dedupeMs: 600 })
  check(stageLegacyMerge.length === 1 && stageLegacyMerge[0].count === 2, '旧事件没有机器码时按类型归一，仍能与同类型的新事件合并（兼容旧文件）')
  const stageSameMs = K.appendInstant(K.appendInstant([], stageProbe(1000)), stageSnap(1000))
  check(stageSameMs.length === 2 && stageSameMs[0].id !== stageSameMs[1].id, '同一毫秒追加两条不同环节的事件：身份不撞（未读标记与列表键不串）')

  const closed = { id: K.eventIdOf('acme/demo', INSTANT, 1000), type: INSTANT, repo: 'acme/demo', startedAt: 1000, endedAt: 1100, count: 1, summary: '旧', detail: '', updatedAt: 1100 }
  const openOld = { id: K.eventIdOf('acme/demo', START, 1200), type: START, repo: 'acme/demo', startedAt: 1200, endedAt: null, count: 1, summary: '降级', detail: '', updatedAt: 1200 }
  const pruned = K.pruneNotificationEvents([closed, openOld], { now: 100000, retentionMs: 10000, maxEvents: 500 })
  check(pruned.length === 1 && pruned[0].type === START, '按保留期清掉过期的已闭合事件')
  check(pruned[0].endedAt === null, '未闭合的降级开始即使很旧也一条不少（恢复配对只认它）')
  const many = []
  for (let i = 1; i <= 5; i += 1) many.push({ id: K.eventIdOf('acme/demo', INSTANT, i * 1000), type: INSTANT, repo: 'acme/demo', startedAt: i * 1000, endedAt: i * 1000 + 10, count: 1, summary: 'x', detail: '', updatedAt: i * 1000 })
  const capped = K.pruneNotificationEvents(many, { now: 6000, retentionMs: 100000, maxEvents: 3 })
  check(capped.length === 3, '条数超过上限时从最旧的已闭合事件开始删')
  check(capped[capped.length - 1].startedAt === 5000, '留下的都是较新的事件（最新的那条一定在）')
  const cappedOpen = K.pruneNotificationEvents([openOld, many[0]], { now: 6000, retentionMs: 100000, maxEvents: 1 })
  check(cappedOpen.some((e: any) => e.type === START), '上限收紧到 1 时也不删未闭合的降级开始')

  section('1c 纯逻辑：读回、坏文件与当前状态')
  const goodFile = { schema: 1, repo: 'acme/demo', events: [openOld], writtenAtMs: 1200 }
  check(K.parseNotificationEventFile('nope', 'acme/demo').length === 0, '不是对象的文件当空历史（不崩）')
  check(K.parseNotificationEventFile({ schema: 99, repo: 'acme/demo', events: [openOld] }, 'acme/demo').length === 0, '版本不认识的文件当空历史（下一次写入重写）')
  check(K.parseNotificationEventFile(goodFile, 'acme/demo').length === 1, '合法文件能完整读回历史')
  check(K.parseNotificationEventFile({ schema: 1, repo: 'acme/demo', events: [openOld, { ...openOld, repo: 'other/repo' }] }, 'acme/demo').length === 1, '别的仓库的事件不混进本仓库历史')
  check(K.parseNotificationEventFile({ schema: 1, repo: 'acme/demo', events: [openOld, { ...openOld, type: 'bogus' }] }, 'acme/demo').length === 1, '类型不认识的条目丢弃，不影响其余历史')
  const oldRead = K.parseNotificationEventFile(goodFile, 'acme/demo')[0]
  check(oldRead.code === START && oldRead.params && Object.keys(oldRead.params).length === 0, '旧文件没有 code/params 也能读：代码回事件类型名、参数空对象')
  check(oldRead.summary === '降级', '旧文件里的文案读回来兼容保留（只给排查看，不作为界面文案）')
  const built = K.buildNotificationEventFile('acme/demo', [openOld], 1234)
  check(built.schema === 1 && built.repo === 'acme/demo' && built.writtenAtMs === 1234 && built.events.length === 1, '落盘文件形状：版本、仓库、事件、写入时刻')
  const healthy = { fallback: 'github' }
  check(K.currentDegradedOf({ fallback: 'rest' }, []).degraded === true, '当前是否降级只认快照的 fallback:rest')
  check(K.currentDegradedOf({ fallback: 'rest' }, []).historyMismatch === true, '快照说降级、历史里却没有未闭合开始时单列「不一致」，不伪造开始')
  const snapHealthyEventOpen = K.currentDegradedOf(healthy, [openOld])
  check(snapHealthyEventOpen.degraded === false, '快照说没降级时不从事件库读降级（按快照）')
  check(snapHealthyEventOpen.historyMismatch === true, '快照与历史不一致时如实标出来（负例的判据）')
  check(K.currentDegradedOf({ fallback: 'rest' }, [openOld]).historyMismatch === false, '快照与历史一致时不误报不一致')
  check(K.normalizeRepoKey({ owner: 'Acme', name: 'Demo' }) === 'Acme/Demo' && K.normalizeRepoKey('acme/demo') === 'acme/demo', '仓库键统一成 owner/name 字符串')
  check(K.normalizeRepoKey(null) === '' && K.normalizeRepoKey('') === '', '拿不到仓库时回空串（没有仓库就不产事件）')
  check(K.clipNotificationText('  a   b  ', 10) === 'a b', '事件文本压成一行并去首尾空白')
  check(K.clipNotificationText('x'.repeat(500), 20).length === 20, '事件文本超长按上限裁剪（长原文不落盘）')
  check(K.notificationCodeOf('', START) === START && K.notificationCodeOf('write-failed', WRITE) === 'write-failed', '事件代码缺省回事件类型名，给了就用机器码')
  const dirtyCode = K.notificationCodeOf(' x; drop table ', WRITE)
  check(dirtyCode.length <= 60 && !/[^A-Za-z0-9._:-]/.test(dirtyCode), '事件代码只留安全字符并截到 60 字')
  const sanitized = K.sanitizeNotificationParams({ tool: 'deck_issue_patch', n: 3, ok: true, nested: { a: 1 }, long: 'y'.repeat(300) })
  check(sanitized.tool === 'deck_issue_patch' && sanitized.n === '3' && sanitized.ok === 'true', '事件参数只留标量（数字布尔转字符串），嵌套对象丢弃')
  check(sanitized.long.length <= 80, '参数里的长字符串按上限裁剪（不落长原文）')
  check(Object.keys(K.sanitizeNotificationParams({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7 })).length === 6, '事件参数最多留 6 个键')
}

// ---------------------------------------------------------------------------
// 2. 落盘：同目录独立文件、工作区共享、模拟重启、去重、清理、坏文件
// ---------------------------------------------------------------------------
section('2 落盘与工作区共享')
let S: any = null
let tmp = ''
try { S = await imp(STORE) } catch (e) { console.log('  （落盘模块加载失败：' + String(e) + '）') }
check(!!S, '落盘模块能被加载')
if (S) {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notif-1693-'))
  let clock = 1000000
  const repoKeys: Record<string, any> = { '/ws': { owner: 'acme', name: 'demo' }, '/ws2': { owner: 'other', name: 'repo' }, '/ws3': { owner: 'acme', name: 'stage' } }
  const fsFacade = {
    resolve: async (p: string) => p,
    readText: async (p: string) => { try { return fs.readFileSync(p, 'utf8') } catch (e) { return '' } },
    writeText: async (p: string, t: string) => { fs.writeFileSync(p, t) },
  }
  const platform = { fs: { resolve: async (p: string) => p }, path: { join: (...xs: string[]) => path.join(...xs) } }
  // 事件库是插件自有运行状态：经 profile 私有直写接口落盘，不经宿主文件服务。
  // 本门禁临时目录当作 profile 根（DSH_PROFILE_DIR），事件文件落在 tmp/dsh-mattpocock-skills-deck/runtime 下。
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmp
  const ownedFs = createOwnedRuntimeFileSystem()
  const depsOf = (extra?: any) => Object.assign({
    ownedFs: ownedFs,
    getPlatform: async () => platform,
    getCacheDir: async () => path.join(tmp, 'dsh-mattpocock-skills-deck', 'runtime'),
    getRepoKey: async (cwd: string) => (repoKeys[cwd] ? repoKeys[cwd] : null),
    logCtx: null,
    now: () => clock,
    retentionMs: 600000,
    dedupeMs: 60000,
    maxEvents: 10,
  }, extra || {})
  const store = S.createNotificationStore(depsOf())
  const runtimeDirOf = () => path.join(tmp, 'dsh-mattpocock-skills-deck', 'runtime')
  const fileOf = (owner: string, name: string) => {
    const cwd = owner === 'other' ? '/ws2' : name === 'stage' ? '/ws3' : '/ws'
    return path.join(runtimeDirOf(), 'notification-events__' + storageIdentity([storageWorkspaceIdentity(cwd), 'github', owner + '/' + name]) + '.json')
  }

  await store.noteSnapshot({ fallback: 'rest', fallbackReason: '主路失败' }, '/ws')
  check(fs.existsSync(fileOf('acme', 'demo')), '事件库落在当前 profile 私有目录，独立成文件')
  check(fs.readdirSync(runtimeDirOf()).filter((x: string) => x.startsWith('notification-events__')).length === 1, '一个工作区和仓库一份文件')
  const text1 = fs.readFileSync(fileOf('acme', 'demo'), 'utf8')
  let parsed: any = null
  try { parsed = JSON.parse(text1) } catch (e) {}
  check(parsed && parsed.schema === 1 && parsed.repo === 'acme/demo', '落盘内容是带版本与仓库的文件（复用快照信封的版本语义）')
  let ev = await store.read('/ws')
  check(ev.length === 1 && ev[0].type === START && ev[0].endedAt === null, '降级开始读得回来且未闭合')
  check(ev[0].code === START && ev[0].params && ev[0].params.reason === 'other', '降级开始只记原因枚举（非配额记 other），不带界面文案')
  check(!hasCjk(JSON.stringify(ev[0])) && !('summary' in ev[0]), '落盘事件里没有中文界面文案，也没有 summary 字段')
  await store.noteSnapshot({ fallback: 'rest' }, '/ws')
  ev = await store.read('/ws')
  check(ev.length === 1, '降级常驻期间反复写快照不重复记开始')
  await store.noteSnapshot({ fallback: 'github' }, '/ws')
  ev = await store.read('/ws')
  check(ev.length === 2 && ev.filter((e: any) => e.type === START)[0].endedAt !== null, '恢复时开始闭合并另记一条恢复')
  check(ev.filter((e: any) => e.type === RECOVERY).length === 1, '恢复事件只有一条')

  section('2b 模拟重启：新实例读同一目录、配对不配错')
  clock += 1000
  const store2 = S.createNotificationStore(depsOf())
  const reread = await store2.read('/ws')
  check(reread.length === 2, '重启后（新实例）能读回同一份历史')
  await store2.noteSnapshot({ fallback: 'rest' }, '/ws')
  let ev2 = await store2.read('/ws')
  check(ev2.filter((e: any) => e.type === START && e.endedAt === null).length === 1, '重启后新的降级能重新开一条未闭合的开始')
  clock += 500
  await S.createNotificationStore(depsOf()).noteSnapshot({ fallback: 'github' }, '/ws')
  ev2 = await store2.read('/ws')
  const reopened = ev2.filter((e: any) => e.type === START && e.endedAt === null)
  check(reopened.length === 0, '重启后恢复只配未闭合且开始时刻最晚的一条，不配错对')
  check(ev2.filter((e: any) => e.type === RECOVERY).length === 2, '两段降级各得一条恢复')

  section('2c 去重与写失败')
  clock += 1000
  await store.noteRefreshFailure('/ws', new Error('超时'))
  await store.noteRefreshFailure('/ws', new Error('超时'))
  let ev3 = await store.read('/ws')
  let refreshEvents = ev3.filter((e: any) => e.type === INSTANT)
  check(refreshEvents.length === 1 && refreshEvents[0].count === 2, '去重窗内两次刷新失败合并成一条、次数 2')
  clock += 120000
  await store.noteRefreshFailure('/ws', new Error('又超时'))
  ev3 = await store.read('/ws')
  refreshEvents = ev3.filter((e: any) => e.type === INSTANT)
  check(refreshEvents.length === 2, '超出去重窗后再记一条')
  await store.noteWriteFailure({ tool: 'deck_issue_patch', cwd: '/ws', status: 'failed', reason: 'rejected-by-host' })
  ev3 = await store.read('/ws')
  const writeEvents = ev3.filter((e: any) => e.type === WRITE)
  check(writeEvents.length === 1 && writeEvents[0].code === WRITE && writeEvents[0].params.tool === 'deck_issue_patch', '写失败落盘且把工具名记进结构化参数')
  check(!hasCjk(JSON.stringify(writeEvents[0])), '写失败事件里没有中文界面文案（文案在客户端按词条渲染）')
  check(writeEvents[0].code.length <= 60 && JSON.stringify(writeEvents[0].params).length <= 200, '事件代码与参数都按上限裁剪')

  section('2c2 两类环节失败的机器码与去重键')
  clock += 1000
  await store.noteRefreshFailure('/ws3', null, { stage: 'probe', kind: 'network' })
  await store.noteRefreshFailure('/ws3', null, { stage: 'snapshot', kind: 'fetch-failed' })
  let stageEv = await store.read('/ws3')
  check(stageEv.length === 2, '同一去重窗内探测失败与取数失败各留一条，后到的一条不被吞掉')
  check(stageEv[0].code === 'refresh-failed.probe' && stageEv[0].params.kind === 'network', '探测失败落盘时把环节与原因类别记成机器码')
  check(stageEv[1].code === 'refresh-failed.snapshot' && stageEv[1].params.kind === 'fetch-failed', '取数失败落盘时把环节与原因类别记成机器码')
  check(!hasCjk(JSON.stringify(stageEv)), '两类环节失败的历史里没有中文界面文案')
  await store.noteRefreshFailure('/ws3', null, { stage: 'probe', kind: 'network' })
  stageEv = await store.read('/ws3')
  check(stageEv.filter((e: any) => e.code === 'refresh-failed.probe').length === 1 && stageEv.filter((e: any) => e.code === 'refresh-failed.probe')[0].count === 2, '同一环节在去重窗内合并成一条、次数 2')
  clock += 120000
  await store.noteRefreshFailure('/ws3', null, { stage: 'probe', kind: 'env' })
  stageEv = await store.read('/ws3')
  check(stageEv.filter((e: any) => e.code === 'refresh-failed.probe').length === 2, '超出去重窗后同一环节再记一条')
  await store.noteRefreshFailure('/ws3', null, { stage: 'x'.repeat(80), kind: 'network' })
  stageEv = await store.read('/ws3')
  const clamped = stageEv[stageEv.length - 1]
  check(!!clamped && clamped.code.length <= 60 && clamped.code.indexOf('refresh-failed.') === 0, '环节名很长时事件代码仍截到 60 字上限内（界面不会拿到超长机器码）')

  section('2d 工作区隔离、拿不到仓库、坏文件、清理')
  await store.noteSnapshot({ fallback: 'rest' }, '/ws2')
  const evOther = await store.read('/ws2')
  check(evOther.length === 1 && evOther[0].repo === 'other/repo', '另一个仓库的事件落在自己的文件里（按工作区共享、互不串）')
  check(fs.existsSync(fileOf('other', 'repo')), '第二个仓库也有自己的事件文件')
  const evWsStill = await store.read('/ws')
  check(evWsStill.filter((e: any) => e.type === START && e.endedAt === null).length === 0, '另一个仓库记降级不影响本仓库未闭合状态')
  const noRepoEvents = await store.noteRefreshFailure('/no-repo', new Error('x'))
  check(noRepoEvents === null, '拿不到仓库坐标时不产事件（markdown 这类没有 GitHub 仓库的后端不记历史）')
  check((await store.read('/no-repo')).length === 0, '拿不到仓库时读回空历史')
  fs.writeFileSync(fileOf('acme', 'demo'), '{ this is not json')
  check((await store.read('/ws')).length === 0, '坏 JSON 当空历史，不崩')
  await store.noteRefreshFailure('/ws', new Error('坏文件后第一条'))
  const rewritten = JSON.parse(fs.readFileSync(fileOf('acme', 'demo'), 'utf8'))
  check(rewritten.schema === 1 && Array.isArray(rewritten.events) && rewritten.events.length === 1, '坏文件之后的下一笔写入重写成合法文件')

  clock += 1000000
  fs.writeFileSync(fileOf('acme', 'demo'), JSON.stringify({ schema: 1, repo: 'acme/demo', events: [
    { id: K.eventIdOf('acme/demo', INSTANT, 1000), type: INSTANT, repo: 'acme/demo', startedAt: 1000, endedAt: 1100, count: 1, summary: '旧', detail: '', updatedAt: 1100 },
  ], writtenAtMs: 1100 }))
  const prunedOnRead = await store.read('/ws')
  check(prunedOnRead.length === 0, '读取时清理：已闭合且超过保留期的历史不再返回')
  const afterReadFile = JSON.parse(fs.readFileSync(fileOf('acme', 'demo'), 'utf8'))
  check(afterReadFile.events.length === 0, '清理挂在读取节拍上：清理结果当场落盘')

  section('2e 并发串行走一条链、写入失败不抛')
  const store3 = S.createNotificationStore(depsOf())
  clock += 5000
  await Promise.all([store3.noteRefreshFailure('/ws', new Error('并发')), store3.noteRefreshFailure('/ws', new Error('并发')), store3.noteRefreshFailure('/ws', new Error('并发')), store3.noteRefreshFailure('/ws', new Error('并发')), store3.noteRefreshFailure('/ws', new Error('并发'))])
  const evCon = (await store3.read('/ws')).filter((e: any) => e.type === INSTANT)
  check(evCon.length === 1 && evCon[0].count === 5, '并发写入串成一条链：五次瞬时事件合并成一条、次数 5')
  const brokenOwned = { resolvePath: (p: string) => p, exists: async () => false, readText: async () => { throw new Error('read down') }, writeText: async () => { throw new Error('write down') }, mkdir: async () => {} }
  const storeBroken = S.createNotificationStore(depsOf({ ownedFs: brokenOwned }))
  const brokenNote = await storeBroken.noteRefreshFailure('/ws', new Error('x'))
  check(brokenNote === null, '事件库读写失败时安静返回，不影响主流程')
  check((await storeBroken.read('/ws')).length === 0, '读盘失败时回空历史，不抛')

  section('2f 只有新事件落盘才记一手日志（清理不伪造历史行）')
  clock += 1000
  const firedNames: string[] = []
  const logCtx = { fire: (level: string, name: string) => { firedNames.push(String(name)) } }
  const storeLogged = S.createNotificationStore(depsOf({ logCtx: logCtx }))
  fs.writeFileSync(fileOf('acme', 'demo'), JSON.stringify({ schema: 1, repo: 'acme/demo', events: [
    { id: K.eventIdOf('acme/demo', INSTANT, 1000), type: INSTANT, repo: 'acme/demo', startedAt: 1000, endedAt: 1100, count: 1, summary: '旧', detail: '', updatedAt: 1100 },
  ], writtenAtMs: 1100 }))
  const prunedQuiet = await storeLogged.read('/ws')
  check(prunedQuiet.length === 0 && firedNames.length === 0, '读盘触发清理时只落盘、不打 notification.event 日志（清理不是新历史）')
  clock += 1000
  await storeLogged.noteRefreshFailure('/ws', new Error('boom'))
  check(firedNames.length === 1 && firedNames[0] === 'notification.event', '真正记一条新事件时才打一行 notification.event 日志')
  const loggedFile = JSON.parse(fs.readFileSync(fileOf('acme', 'demo'), 'utf8'))
  check(loggedFile.events.length === 1 && loggedFile.events[0].code === INSTANT, '这一行日志对应的是盘上真实存在的新事件')
}

// ---------------------------------------------------------------------------
// 3. 真实接线：三个漏斗把事件交给事件库（假依赖 + 真 store）
// ---------------------------------------------------------------------------
section('3 真实接线：降级开始/恢复、刷新失败、写失败')
if (S) {
  let clock = 5000000
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'notif-wire-1693-'))
  const fsFacade = {
    resolve: async (p: string) => p,
    readText: async (p: string) => { try { return fs.readFileSync(p, 'utf8') } catch (e) { return '' } },
    writeText: async (p: string, t: string) => { fs.writeFileSync(p, t) },
  }
  const platform = { fs: { resolve: async (p: string) => p }, path: { join: (...xs: string[]) => path.join(...xs) } }
  const prevProfile2 = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmp2
  const wireOwned = createOwnedRuntimeFileSystem()
  const wireStore = S.createNotificationStore({ ownedFs: wireOwned, fs: fsFacade, getPlatform: async () => platform, getCacheDir: async () => path.join(tmp2, 'dsh-mattpocock-skills-deck', 'runtime'), getRepoKey: async () => ({ owner: 'acme', name: 'demo' }), logCtx: null, now: () => clock, retentionMs: 600000, dedupeMs: 60000, maxEvents: 10 })
  void prevProfile2
  const repo = { owner: 'acme', name: 'demo' }

  const listMod = await imp('src/refresh/rooms/host/issue-list-fetch.ts')
  const list = listMod.createIssueList({
    getRepoKey: async () => repo,
    setCache: () => {},
    issueIndexFromSnapshot: () => [],
    issueIndexChanged: () => false,
    rememberIssueIndex: () => {},
    readDiskCache: () => null,
    logCtx: null,
    noteSnapshot: async (snap: any, cwd: any) => await wireStore.noteSnapshot(snap, cwd),
  })
  await list.adoptSnapshot({ repo: repo, fallback: 'rest', fallbackReason: '主路失败' }, '/ws')
  let wireEvents = await wireStore.read('/ws')
  check(wireEvents.filter((e: any) => e.type === START && e.endedAt === null).length === 1, '列表取数采纳降级快照时会记一条未闭合的降级开始')
  await list.adoptSnapshot({ repo: repo }, '/ws')
  wireEvents = await wireStore.read('/ws')
  check(wireEvents.filter((e: any) => e.type === RECOVERY).length === 1, '采纳恢复正常后的快照时记一条恢复（与当前状态同一个派生口）')

  const refreshMod = await imp('src/refresh/rooms/host/session-refresh-schedule.ts')
  const refresh = refreshMod.createSessionRefresh({
    canonicalKey: async (c: string) => c,
    selectEarly: async () => { throw new Error('早选失败') },
    errText: (e: any) => String((e && e.message) || e),
    getCache: () => null,
    setCache: () => {},
    logCtx: null,
    envelope: { buildSnap: () => ({}), withWorkRouteTable: async (r: any) => r },
    noteRefreshFailure: async (cwd: any, err: any) => await wireStore.noteRefreshFailure(cwd, err),
  })
  const refreshed = await refresh.handleRefresh({ cwd: '/ws' })
  check(refreshed && refreshed.ok === false, '刷新失败仍然如实回失败（不假装成功）')
  wireEvents = await wireStore.read('/ws')
  check(wireEvents.filter((e: any) => e.type === INSTANT).length === 1, '刷新失败会记进事件库')
  check(wireEvents.filter((e: any) => e.type === INSTANT)[0].params.reason.indexOf('早选失败') >= 0, '刷新失败的原因以短参数记进事件（诊断文本，不是界面文案）')

  const deckMod = await imp('src/deck/registration/host-delegate.ts')
  const failingTable = async () => ({ tools: {
    deck_issue_patch: { run: async () => ({ status: 'failed', text: '拒绝', reason: 'nope' }) },
    deck_issue_get: { run: async () => ({ status: 'failed', text: '拒绝', reason: 'nope' }) },
  } })
  const deck = deckMod.createDeckExec({ getTable: failingTable, logCtx: null, noteWriteFailure: async (info: any) => await wireStore.noteWriteFailure(info) })
  await deck.handleDeckExec({ tool: 'deck_issue_patch', args: {}, session: { cwd: '/ws' } })
  let deckEvents = (await wireStore.read('/ws')).filter((e: any) => e.type === WRITE)
  check(deckEvents.length === 1 && deckEvents[0].params.tool === 'deck_issue_patch', '写工具失败会记进事件库（写失败一类，工具名记进参数）')
  await deck.handleDeckExec({ tool: 'deck_issue_get', args: {}, session: { cwd: '/ws' } })
  deckEvents = (await wireStore.read('/ws')).filter((e: any) => e.type === WRITE)
  check(deckEvents.length === 1, '读工具失败不记成写失败（只记写工具）')
  const deckSilent = deckMod.createDeckExec({ getTable: failingTable, logCtx: null })
  await deckSilent.handleDeckExec({ tool: 'deck_issue_patch', args: {}, session: { cwd: '/ws' } })
  check((await wireStore.read('/ws')).filter((e: any) => e.type === WRITE).length === 1, '没有接事件库时写失败静默跳过，不影响失败回执')

  // ── 3b/3c/3d #1835：探测失败与快照取数失败的真实出口 ──
  // 为什么放在这一节：事件库纯逻辑对了不等于出口接了；这里用真实 createProbeHandler /
  // createSessionSnapshot（假依赖）+ 真 store，把「失败 → 记一条 → 同一段不再刷行 → 恢复后新一段再记」
  // 整条路径跑一遍。每个用例用自己的临时目录与固定仓库键，不污染上面的接线用例。
  const stageTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notif-wire-1835-'))
  const stageFs = {
    resolve: async (p: string) => p,
    readText: async (p: string) => { try { return fs.readFileSync(p, 'utf8') } catch (e) { return '' } },
    writeText: async (p: string, t: string) => { fs.writeFileSync(p, t) },
  }
  const stagePlatform = { fs: { resolve: async (p: string) => p }, path: { join: (...xs: string[]) => path.join(...xs) } }
  let stageClock = 8000000
  const mkStageStore = function (repoName: string) {
    const dir = path.join(stageTmp, repoName)
    fs.mkdirSync(dir, { recursive: true })
    // 与上面同一口径：事件文件落在 dir/dsh-mattpocock-skills-deck/runtime 下（dir 当 profile 根）。
    process.env.DSH_PROFILE_DIR = dir
    const stageOwned = createOwnedRuntimeFileSystem()
    return S.createNotificationStore({ ownedFs: stageOwned, fs: stageFs, getPlatform: async () => stagePlatform, getCacheDir: async () => path.join(dir, 'dsh-mattpocock-skills-deck', 'runtime'), getRepoKey: async () => ({ owner: 'acme', name: repoName }), logCtx: null, now: () => stageClock, retentionMs: 600000, dedupeMs: 60000, maxEvents: 10 })
  }

  section('3b 真实接线：探测失败的失败段判重')
  const probeStore = mkStageStore('probe')
  const probeMod = await imp('src/refresh/rooms/host/probe-handler.ts')
  let probeShouldFail = true
  let probeWritePatch: any = null
  const probe = probeMod.createProbeHandler({
    canonicalKey: async (c: string) => c,
    selectEarly: async () => null,
    isComposerSelection: () => false,
    getTrackerRegistry: async () => ({ get: () => null }),
    getPlatform: async () => ({ ident: 'test' }),
    ctx: { get: () => null },
    detectionExec: () => {},
    fetchIssueIndexWindowed: async () => (probeShouldFail ? { ok: false, error: { kind: 'network' } } : { ok: true, changed: false, repo: { owner: 'acme', name: 'probe' }, count: 0 }),
    issueIndexChanged: () => false,
    rememberIssueIndex: () => {},
    commitIssueIndex: () => {},
    getCache: () => null,
    setCache: () => {},
    lastIssueIndexByRepo: {},
    lastProbeAtByRepo: {},
    deltaRefresh: async () => null,
    takeWritePatch: async () => probeWritePatch,
    errText: (e: any) => String((e && e.message) || e),
    noteRefreshFailure: (cwd: any, e: any, info: any) => probeStore.noteRefreshFailure(cwd, e, info),
  })
  const probeFail1 = await probe.handleProbe({ cwd: '/ws-probe' })
  check(probeFail1 && probeFail1.ok === false, '探测失败仍然如实回失败（原有回包不变）')
  let probeEvents = await probeStore.read('/ws-probe')
  check(probeEvents.length === 1, '探测失败第一次就记进事件库（不是每 5 秒一条）')
  check(probeEvents[0].type === INSTANT && probeEvents[0].code === 'refresh-failed.probe', '探测失败复用刷新失败类型、机器码标出「探测」环节')
  check(probeEvents[0].params && probeEvents[0].params.kind === 'network', '探测失败把原因类别记成机器码（network）')
  check(!hasCjk(JSON.stringify(probeEvents[0])), '探测失败历史里没有中文界面文案')
  await probe.handleProbe({ cwd: '/ws-probe' })
  await probe.handleProbe({ cwd: '/ws-probe' })
  probeEvents = await probeStore.read('/ws-probe')
  check(probeEvents.filter((e: any) => e.type === INSTANT).length === 1, '同一段探测失败连续发生只留一条（不按 5 秒拍刷历史）')
  probeShouldFail = false
  const probeOkReply = await probe.handleProbe({ cwd: '/ws-probe' })
  check(probeOkReply && probeOkReply.ok === true, '探测恢复后照旧回成功')
  stageClock += 120000
  probeShouldFail = true
  await probe.handleProbe({ cwd: '/ws-probe' })
  probeEvents = await probeStore.read('/ws-probe')
  check(probeEvents.filter((e: any) => e.type === INSTANT).length === 2, '恢复后的新一段失败再记一条（失败段判重不把两段并成一段）')
  // 写事件补好的快照直接交付（mode:'patch'）这一拍根本没探测，不能当成恢复；否则一段没结束的失败会被切碎。
  // #1891：写事件补丁交给探针的是「变化的行号 + 版本」，整份快照不再随回包走。
  probeWritePatch = { rows: [], version: 'v-probe', at: 1 }
  const patchReply = await probe.handleProbe({ cwd: '/ws-probe' })
  check(patchReply && patchReply.ok === true && patchReply.mode === 'patch', '写事件补好的快照直接交付仍走 patch 快路径')
  stageClock += 120000
  probeShouldFail = true
  await probe.handleProbe({ cwd: '/ws-probe' })
  probeEvents = await probeStore.read('/ws-probe')
  check(probeEvents.filter((e: any) => e.type === INSTANT).length === 2, 'patch 快路径不算恢复：同一段失败没有被切成两段')

  section('3c 真实接线：快照取数失败的失败段判重')
  const snapStore = mkStageStore('snap')
  const snapMod = await imp('src/refresh/rooms/host/session-snapshot-cache.ts')
  let snapShouldFail = true
  // #1893：宿主内存副本退役后，首屏的本地数据来自快照库回放；这个变量模拟「库里有/没有回放」。
  let snapLibReplay: any = null
  const snapHandler = snapMod.createSessionSnapshot({
    envelope: { buildSnap: (x: any) => x, adoptSnapLog: (x: any) => x, withWorkRouteTable: async (r: any) => r },
    canonicalKey: async (c: string) => c,
    selectEarly: async () => ({ backendId: 'github' }),
    isComposerSelection: () => false,
    getTrackerRegistry: async () => ({ get: () => ({}), modules: () => [] }),
    getPlatform: async () => ({}),
    ctx: { get: () => null },
    getSnapshotLibrary: async () => ({
      readSnapshotReplay: async () => snapLibReplay,
      readSnapshotDiagnostics: async () => [],
      recordIssueRows: async () => ({ ok: true, rows: 0, mergeVersion: null }),
    }),
    upcaseSnapStates: (v: any) => v,
    computeLevels: () => ({ byNumber: {}, byKey: {} }),
    groupTickets: () => ({ total: 0, open: 0, closed: 0, frontier: 0, claimed: 0, blocked: 0, levels: [], levelOf: {} }),
    getRepoRoot: async () => '/w',
    getRepoKey: async () => { if (snapShouldFail) { const err: any = new Error('取数失败'); err.fail = { kind: 'quota-exhausted' }; throw err } return { owner: 'acme', name: 'snap' } },
    readDiskCache: async () => null,
    writeDiskCache: () => {},
    adoptSnapshot: (snap: any) => snap,
    detectionExec: () => {},
    getGhPath: () => null,
    getGhLastError: () => null,
    errText: (e: any) => String((e && e.message) || e),
    DEFAULT_CWD: '/w',
    logCtx: null,
    noteRefreshFailure: (cwd: any, e: any, info: any) => snapStore.noteRefreshFailure(cwd, e, info),
  })
  const snapFailReply = await snapHandler.handleSnapshot({ cwd: '/ws-snap' })
  check(snapFailReply && snapFailReply.ok === false && snapFailReply.failKind === 'quota-exhausted', '取数失败仍然如实回失败与种类（原有回包不变）')
  let snapEvents = await snapStore.read('/ws-snap')
  check(snapEvents.length === 1 && snapEvents[0].code === 'refresh-failed.snapshot', '取数失败进历史，机器码标出「取数」环节')
  check(snapEvents[0].params && snapEvents[0].params.kind === 'quota-exhausted', '取数失败的原因类别记成机器码（quota-exhausted）')
  check(!hasCjk(JSON.stringify(snapEvents[0])), '取数失败历史里没有中文界面文案')
  // 恢复：库里出现一份回放（不是拿内存副本兜底），这一趟不再取数、照旧回成功。
  snapShouldFail = false
  snapLibReplay = { snapshot: { ok: true, maps: [], issues: [], thinTickets: [], labels: [], repository: { refId: 'acme/snap' }, selection: { backendId: 'github', rev: 0 }, generatedMs: stageClock }, lastKnownAtMs: stageClock }
  const snapOkReply = await snapHandler.handleSnapshot({ cwd: '/ws-snap' })
  check(snapOkReply && snapOkReply.ok !== false, '取数恢复后照旧回成功（库里有回放即成功）')
  stageClock += 120000
  snapShouldFail = true
  snapLibReplay = null
  await snapHandler.handleSnapshot({ cwd: '/ws-snap' })
  snapEvents = await snapStore.read('/ws-snap')
  check(snapEvents.filter((e: any) => e.code === 'refresh-failed.snapshot').length === 2, '恢复后的新一段取数失败再记一条')

  section('3d 两类环节在同一去重窗里互不吞并')
  const bothStore = mkStageStore('both')
  await Promise.all([
    bothStore.noteRefreshFailure('/ws-both', null, { stage: 'probe', kind: 'network' }),
    bothStore.noteRefreshFailure('/ws-both', null, { stage: 'snapshot', kind: 'fetch-failed' }),
  ])
  const bothEvents = await bothStore.read('/ws-both')
  check(bothEvents.length === 2 && bothEvents[0].code !== bothEvents[1].code, '同一去重窗内探测与取数各一条，后到的环节信息没有被吞掉')
}

console.log('\nverify-notification-events：共 ' + total + ' 条断言，失败 ' + failed + ' 条')
printGateResult(GATE, total, failed ? 1 : 0)
process.exit(failed ? 1 : 0)
