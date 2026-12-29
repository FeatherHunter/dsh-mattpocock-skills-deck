// verify-log-locate-fallback.ts —— 门禁：日志工具按日期回退旧目录与同日两处合并。
// 实际写入路径：日志包在缓存目录（profile runtime）下拼 logs 子目录；旧版在启动目录缓存下。
// 本门禁只用临时目录造两处文件：
//   ① 新目录没有指定日期时 findLogFile 回落旧目录那一份；
//   ② 同一天两处都有时 findLogFiles 两份都回、readLogEventsMerged 按时间合并且坏行计数不丢；
//   ③ 没给日期时跨目录取最新一天；
//   ④ 直接给文件路径、直接给日志目录本身仍照常工作。
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findLogFile, findLogFiles, readLogEventsMerged } from '../scripts/real-machine/lib/logs.mts'

const root = mkdtempSync(join(tmpdir(), 'log-locate-'))
try {
  // 同一个根下同时摆新旧两处落点（工具按一个根展开候选目录时两处都认），与单个整机根的实际形态一致。
  const profile = root
  const newLogs = join(profile, 'dsh-mattpocock-skills-deck', 'runtime', 'logs')
  const oldLogs = join(root, '.dsh-mattskillsdeck-cache', 'logs')
  mkdirSync(newLogs, { recursive: true })
  mkdirSync(oldLogs, { recursive: true })
  const line = (ts: number, event: string) => JSON.stringify({ v: 3, ts, level: 'info', event, fields: {} }) + '\n'

  // ① 只有旧目录有那一天：给启动目录(根，旧落点在它下面)时回落旧目录。
  writeFileSync(join(oldLogs, '2026-01-01.log'), line(1000, 'old.only'))
  assert.equal(findLogFile(root, { date: '2026-01-01' }), join(oldLogs, '2026-01-01.log'), '新目录没有指定日期时应回落旧目录')

  // ② 同一天两处都有：给共同父目录(根)时两处都在候选里，两份都回并按时间合并，坏行计数。
  writeFileSync(join(newLogs, '2026-01-02.log'), line(2000, 'new.b') + '不是JSON行\n' + line(3000, 'new.c'))
  writeFileSync(join(oldLogs, '2026-01-02.log'), line(1000, 'old.a') + line(4000, 'old.d'))
  const both = findLogFiles(root, { date: '2026-01-02' })
  assert.equal(both.length, 2, '同一天两处都有时应回两份：' + both.join(','))
  assert.equal(both[0], join(newLogs, '2026-01-02.log'), '合并顺序新落点在前')
  const merged = readLogEventsMerged(both)
  assert.deepEqual(merged.events.map((e) => e.event), ['old.a', 'new.b', 'new.c', 'old.d'], '合并应按时间排序，新旧记录都不丢')
  assert.equal(merged.badLines, 1, '坏行应计数而不是静默吞掉')
  assert.equal(findLogFile(profile, { date: '2026-01-02' }), join(newLogs, '2026-01-02.log'), '单文件入口优先新落点那一份')

  // ③ 没给日期：给共同父目录时跨目录取最新一天；给 profile 根时只在新落点里取最新。
  writeFileSync(join(oldLogs, '2026-01-03.log'), line(5000, 'old.latest'))
  assert.equal(findLogFile(root), join(oldLogs, '2026-01-03.log'), '没给日期时应跨目录取日期最大的一份')
  assert.equal(findLogFile(profile), join(oldLogs, '2026-01-03.log'), '单个整机根下没给日期时应跨目录取日期最大的一份')

  // ④ 直接给文件 / 直接给日志目录本身。
  assert.equal(findLogFile(join(newLogs, '2026-01-02.log')), join(newLogs, '2026-01-02.log'))
  assert.equal(findLogFile(newLogs, { date: '2026-01-02' }), join(newLogs, '2026-01-02.log'))
  assert.equal(findLogFile(oldLogs, { date: '2026-01-02' }), join(oldLogs, '2026-01-02.log'))
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log('全部通过 — 日志按日期回退旧目录、同日两处合并（verify-log-locate-fallback）')
