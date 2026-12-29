// logs.mts —— 插件日志工具：定位日志文件，按事件名与字段检索、断言。
//
// 日志包实际写盘路径：宿主经 getCacheDir（当前 profile 的 runtime 目录）把目录递给日志包，
// 日志包再在该目录下拼 `logs/` 子目录（pluginId=wf 时目录名就是 logs），即
// <DSH_PROFILE_DIR>/dsh-mattpocock-skills-deck/runtime/logs/<当天日期>.log；旧版写在启动目录下的
// .dsh-mattskillsdeck-cache/logs/。本工具两种落点都认：按日期找文件时新目录没有那一天就回落旧目录，
// 同一天两处都有时两份都读并按时间合并，旧记录不丢。每行是一条 JSON。本工具只读，不写日志文件。

import fs from 'node:fs'
import path from 'node:path'
import { exists, isDir, today } from './util.mts'

/** 旧版插件缓存目录名：旧日志仍可按这个名字定位，兼容读取不删不改。 */
export const PLUGIN_CACHE_DIR = '.dsh-mattskillsdeck-cache'

/** 新版日志根目录名（相对 profile 根）：插件私有运行状态只落当前 profile。 */
export const PROFILE_RUNTIME_DIR = 'dsh-mattpocock-skills-deck/runtime'

/** 新版日志子目录名：与日志包派生的 logs 同名，不另起名字。 */
export const PROFILE_LOG_DIR = 'logs'

export interface LogEvent {
  line: number
  raw: string
  json: any
  event: string
  level: string
  ts: number | null
  /** 合并读取时这条来自哪一份文件；单文件读取时缺省空串。 */
  file?: string
}

export interface LogQuery {
  /** 事件名，全等匹配；省略表示不限。 */
  event?: string | string[]
  /** 级别，例如 info / warn / error。 */
  level?: string
  /** 字段条件：字段名到期望值的映射；字符串用包含比较，其它用全等。 */
  fields?: Record<string, string | number | boolean>
  /** 只取时间戳在这个毫秒时间之后的记录（配合实例启动时间可只看本次启动）。 */
  sinceMs?: number
}

/** 按新版落点拼出日志目录：profile 根下 dsh-mattpocock-skills-deck/runtime/logs。 */
function profileLogDirOf(profileRoot: string): string {
  return path.join(profileRoot, PROFILE_RUNTIME_DIR, PROFILE_LOG_DIR)
}

/** 判断一个目录是否是日志目录（新旧两种结尾都认）。 */
function isLogDirName(resolved: string): boolean {
  const normalized = resolved.replace(/[\\/]+$/, '')
  return normalized.endsWith(PLUGIN_CACHE_DIR + path.sep + 'logs') || normalized.endsWith(PROFILE_RUNTIME_DIR.replace(/\//g, path.sep) + path.sep + 'logs') || normalized.endsWith('runtime' + path.sep + 'logs')
}

/** 收集候选日志目录（新落点在前、旧落点在后），去重保序。 */
function candidateLogDirs(resolved: string, fromInstance: string): string[] {
  const dirs: string[] = []
  const push = (d: string) => { if (d && dirs.indexOf(d) < 0) dirs.push(d) }
  if (fromInstance) push(fromInstance)
  // 给 profile 根时：新落点是它下面的 runtime/logs；旧落点不在 profile 根下（在启动目录下），
  // 单靠这一个根找不到，调用方给启动目录时旧落点自然在它下面（见下面按根展开候选那一段）。
  if (isDir(resolved) && isLogDirName(resolved)) push(resolved)
  else if (isDir(resolved)) {
    push(profileLogDirOf(resolved))
    push(path.join(resolved, PLUGIN_CACHE_DIR, 'logs'))
    push(path.join(resolved, 'logs'))
  }
  return dirs.filter((d) => isDir(d))
}

/** 找日志文件：可以给 profile 根、启动目录、instance.json、日志目录，或直接给文件。
 *  给了日期时按候选目录顺序找那一天：新落点没有就回落旧落点（旧目录 fallback）；
 *  同一天两处都有时返回新落点那一份，合并读取走 findLogFiles。没给日期时取最新一份（跨目录比日期取最大）。 */
export function findLogFile(target: string, options: { date?: string } = {}): string {
  const resolved = path.resolve(target)
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved
  let fromInstanceDir = ''
  let fromInstanceFile = ''
  const instanceFile = path.join(resolved, 'instance.json')
  if (!options.date && isDir(resolved) && exists(instanceFile)) {
    try {
      const instance = JSON.parse(fs.readFileSync(instanceFile, 'utf8'))
      const fromInstance = String((instance && instance.pluginLogFile) || '')
      if (fromInstance && exists(fromInstance)) return fromInstance
      const logDirFromInstance = String((instance && instance.pluginLogDir) || '')
      if (logDirFromInstance && isDir(logDirFromInstance)) fromInstanceDir = logDirFromInstance
    } catch {
      // 实例文件读不了就按普通目录处理。
    }
  }
  const dirs = candidateLogDirs(resolved, fromInstanceDir)
  if (dirs.length === 0) {
    throw new Error('找不到日志目录「' + resolved + '」：给 profile 根、启动目录、实例文件、新版日志目录（<profile>/dsh-mattpocock-skills-deck/runtime/logs）或旧版日志目录（.dsh-mattskillsdeck-cache/logs）。')
  }
  if (options.date) {
    for (const dir of dirs) {
      const file = path.join(dir, options.date + '.log')
      if (exists(file)) return file
    }
    throw new Error('没有 ' + options.date + ' 的日志：候选目录「' + dirs.join('、') + '」里都没有这一天的 `.log` 文件。')
  }
  let best = ''
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir)) {
      if (!/^\d{4}-\d{2}-\d{2}\.log$/.test(name)) continue
      const file = path.join(dir, name)
      if (!best || name > path.basename(best)) best = file
    }
  }
  void fromInstanceFile
  if (!best) throw new Error('日志目录「' + dirs.join('、') + '」里还没有日志文件。')
  return best
}

/** 找同一天在各候选目录里的全部日志文件（新落点在前、旧落点在后）；没给日期时给最新那一天的全部。 */
export function findLogFiles(target: string, options: { date?: string } = {}): string[] {
  const first = findLogFile(target, options)
  const resolved = path.resolve(target)
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return [first]
  const date = options.date || path.basename(first).replace(/\.log$/, '')
  const dirs = candidateLogDirs(resolved, '')
  // instance.json 指向的那一份已经在候选里时去重即可；没进候选则补在最前。
  const files: string[] = []
  for (const dir of dirs) {
    const file = path.join(dir, date + '.log')
    if (exists(file) && files.indexOf(file) < 0) files.push(file)
  }
  if (files.indexOf(first) < 0) files.unshift(first)
  return files
}

/** 读一份日志文件的全部事件；坏行跳过并计数，不因一行坏了就整体失败。 */
export function readLogEvents(file: string): { file: string; events: LogEvent[]; badLines: number } {
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split(/\r?\n/)
  const events: LogEvent[] = []
  let badLines = 0
  lines.forEach((raw: string, index: number) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    try {
      const json = JSON.parse(trimmed)
      events.push({
        line: index + 1,
        raw: trimmed,
        json,
        event: String(json.event || ''),
        level: String(json.level || ''),
        ts: typeof json.ts === 'number' ? json.ts : null,
      })
    } catch {
      badLines += 1
    }
  })
  return { file, events, badLines }
}

/** 读多份日志并按时间合并（同 timestamp 按传入顺序）；给 log-query 同一天新旧两处合并用。 */
export function readLogEventsMerged(files: string[]): { files: string[]; events: LogEvent[]; badLines: number } {
  const events: LogEvent[] = []
  let badLines = 0
  for (const file of files) {
    const read = readLogEvents(file)
    badLines += read.badLines
    for (const entry of read.events) events.push({ ...entry, file } as LogEvent & { file: string })
  }
  events.sort((a, b) => {
    const ta = a.ts === null ? 0 : a.ts
    const tb = b.ts === null ? 0 : b.ts
    return ta - tb
  })
  return { files: files.slice(), events, badLines }
}

function matchValue(actual: any, expected: string | number | boolean): boolean {
  if (actual === undefined || actual === null) return false
  if (typeof expected === 'string') return String(actual).indexOf(expected) >= 0
  return actual === expected
}

/** 按事件名、级别、字段与时间过滤日志。 */
export function queryLogEvents(events: LogEvent[], query: LogQuery): LogEvent[] {
  const eventsFilter = query.event === undefined ? null : Array.isArray(query.event) ? query.event : [query.event]
  return events.filter((entry) => {
    if (eventsFilter && eventsFilter.indexOf(entry.event) < 0) return false
    if (query.level && entry.level !== query.level) return false
    if (query.sinceMs !== undefined && (entry.ts === null || entry.ts < query.sinceMs)) return false
    if (query.fields) {
      const fields = entry.json && entry.json.fields ? entry.json.fields : {}
      for (const key of Object.keys(query.fields)) {
        const expected = query.fields[key]
        const actual = fields[key] !== undefined ? fields[key] : entry.json[key]
        if (!matchValue(actual, expected)) return false
      }
    }
    return true
  })
}

/** 统计每种事件出现了几次，用于快速看一趟启动里都发生了什么。 */
export function summarizeLogEvents(events: LogEvent[]): { total: number; firstTs: number | null; lastTs: number | null; byEvent: Record<string, number>; byLevel: Record<string, number> } {
  const byEvent: Record<string, number> = {}
  const byLevel: Record<string, number> = {}
  let firstTs: number | null = null
  let lastTs: number | null = null
  for (const entry of events) {
    if (entry.event) byEvent[entry.event] = (byEvent[entry.event] || 0) + 1
    if (entry.level) byLevel[entry.level] = (byLevel[entry.level] || 0) + 1
    if (entry.ts !== null) {
      if (firstTs === null || entry.ts < firstTs) firstTs = entry.ts
      if (lastTs === null || entry.ts > lastTs) lastTs = entry.ts
    }
  }
  return { total: events.length, firstTs, lastTs, byEvent, byLevel }
}

/** 等到某个事件出现；超时抛出带「现在有哪些事件」的说明。 */
export async function waitForLogEvent(
  target: string,
  query: LogQuery & { timeoutMs?: number; pollMs?: number },
): Promise<{ file: string; matches: LogEvent[] }> {
  const timeoutMs = query.timeoutMs ?? 15000
  const pollMs = query.pollMs ?? 200
  const startedAt = Date.now()
  let file = ''
  let best: LogEvent[] = []
  while (Date.now() - startedAt < timeoutMs) {
    try {
      file = findLogFile(target)
      const read = readLogEvents(file)
      const matches = queryLogEvents(read.events, query)
      if (matches.length > 0) return { file, matches }
      best = read.events
    } catch {
      // 日志文件或目录还没出现，继续等。
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
  const names = Array.from(new Set(best.map((entry) => entry.event))).join('、')
  throw new Error('等了 ' + timeoutMs + 'ms 没等到匹配的日志事件。现有事件：' + (names || '（还没有日志）') + '。')
}

/** 今天的日期字符串，日志工具里也常用。 */
export { today }
