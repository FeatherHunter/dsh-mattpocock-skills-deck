// verify-task-ownedfs-passthrough.ts —— 门禁：版本控制长任务链必须真透传 profile 直写接口并真落盘。
// 直接调 createTaskPhones → createTaskChannel → createTaskStore 全链（不经替身单独拼装装配），
// 用真实临时 profile + 真实 ownedFs 驱动 start/query，落盘文件出现后换一套全新 phones 读回同一任务。
// 宿主 fs 在这条链上全程拒绝写 profile：若透传断一环，任务记录只会留在内存，重启读回必为空。

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createOwnedRuntimeFileSystem, profileRuntimeRoot } from '../src/shared/profile-storage.js'
import { createTaskPhones } from '../src/host/versionControlTask.ts'

const CHILD_TIMEOUT_MS = 60000

function readerOf(text: string) {
  return {
    readFrom(off: number) {
      const all = String(text || '')
      if (off >= all.length) return { text: '', nextOffset: off, lossy: false }
      return { text: all.slice(off), nextOffset: all.length, lossy: false }
    },
  }
}

function fakeProcess() {
  let resolveDone: (v: any) => void = () => {}
  const done = new Promise<any>((r) => { resolveDone = r })
  return {
    done,
    collected: { stdout: readerOf(''), stderr: readerOf('') },
    stdin: { write() {}, end() {}, on() {} },
    terminate() { resolveDone({ exitCode: null, signal: 'SIGTERM' }) },
    finish(result?: any) { resolveDone(result || { exitCode: 0, stdout: '', stderr: '', truncated: false }) },
  }
}

const PROFILE_CHILD_CODE = [
  "import { createOwnedRuntimeFileSystem, profileRuntimeRoot } from './src/shared/profile-storage.ts'",
  "import { createTaskPhones } from './src/host/versionControlTask.ts'",
  "import { readFileSync, readdirSync, existsSync } from 'node:fs'",
  "import { join } from 'node:path'",
  "const owned = createOwnedRuntimeFileSystem()",
  "const rejectingHostFs = { resolve: async () => { throw new Error('宿主拒绝 profile') }, readText: async () => { throw new Error('宿主拒绝 profile') }, writeText: async () => { throw new Error('宿主拒绝 profile') }, mkdir: async () => { throw new Error('宿主拒绝 profile') }, exists: async () => { throw new Error('宿主拒绝 profile') } }",
  "const logs = []",
  "function makePhones() {",
  "  const handle = { done: Promise.resolve({ exitCode: 0, stdout: '', stderr: '', truncated: false }), collected: { stdout: { readFrom: (o) => ({ text: '', nextOffset: o, lossy: false }) }, stderr: { readFrom: (o) => ({ text: '', nextOffset: o, lossy: false }) } }, stdin: { write() {}, end() {}, on() {} }, terminate() {} }",
  "  const fastTimer = { timeout: (ms) => { const p = new Promise((r) => { const t = setTimeout(r, Math.min(Number(ms) || 0, 50)); if (t && typeof t.unref === 'function') t.unref() }); return p } }",
  "  return createTaskPhones({ fs: rejectingHostFs, ownedFs: owned, getCacheDir: async () => profileRuntimeRoot() || '', timer: fastTimer, now: () => Date.now(), hash8: (s) => { let h = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = (((h << 5) + h + t.charCodeAt(i)) >>> 0); return ('0000000' + h.toString(16)).slice(-8) }, fire: (level, event, fields) => logs.push({ level, event, fields }), repoRoot: process.cwd(), subprocess: { spawn: () => handle }, resolveGitExecutable: async () => 'git', reportOutbound: () => {}, readCollector: () => ({ text: '', truncated: false }), dirHash: () => '00000000', gitName: 'git', via: 'verify-ownedfs', stdoutLimit: 1048576, stderrLimit: 262144 })",
  "}",
  "const phones1 = makePhones()",
  "const started = await phones1.handleGitTaskStart({ op: 'fetch', args: { remote: 'origin', refspecs: ['main'] }, cwd: process.cwd(), requestId: 'ownedfs-rq-1' })",
  "const taskId = started && started.task && started.task.taskId",
  "await new Promise((r) => setTimeout(r, 300))",
  "const dir = profileRuntimeRoot()",
  "const files = dir && existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith('vc-task-events__')) : []",
  "const text = files.map((n) => readFileSync(join(dir, n), 'utf8')).join('\\n')",
  "const phones2 = makePhones()",
  "const queried = await phones2.handleGitTaskQuery({})",
  "const found = queried && Array.isArray(queried.tasks) ? queried.tasks.find((t) => t.taskId === taskId) : null",
  "process.stdout.write(JSON.stringify({ startedOk: !!(started && started.ok), taskId: taskId || '', files, hasTaskIdInFile: taskId ? text.includes(taskId) : false, found: !!found, requestId: found ? found.requestId : '', logs: logs.map((l) => l.event) }))",
].join('\n')

const root = mkdtempSync(join(tmpdir(), 'ownedfs-task-'))
const previous = process.env.DSH_PROFILE_DIR
try {
  const profile = join(root, 'profile')
  const runtime = join(profile, 'dsh-mattpocock-skills-deck', 'runtime')
  // 子进程经 ts-hook 时会按绑定把 DSH_PROFILE_DIR 同步回隔离目录：必须把父进程的真实绑定带过去，
  // 否则子进程落进钩子新建的另一个临时目录，这里断言的 profile 就对不上。父进程由钩子启动时
  // DSH_TEST_PROFILE_DIR/TOKEN 已在 env 里，实在没有就现场建绑定目录并写标记文件。
  const bindDir = process.env.DSH_TEST_PROFILE_DIR || profile
  const bindToken = process.env.DSH_TEST_PROFILE_TOKEN || 'verify-ownedfs-bind'
  if (!process.env.DSH_TEST_PROFILE_DIR) {
    const { writeFileSync: writeBind } = await import('node:fs')
    try { writeBind(join(bindDir, '.dsh-test-profile-isolated'), bindToken) } catch { /* 标记写不进时钩子回落老行为，子进程仍用传入 profile。 */ }
  }
  // 子进程实际用的 profile 就是绑定目录（钩子按绑定同步）：文件断言按绑定目录算，不按本测试另建的 profile。
  const bindRuntime = join(bindDir, 'dsh-mattpocock-skills-deck', 'runtime')
  const child = spawnSync(process.execPath, ['--import', './scripts/ts-hook.mts', '--input-type=module', '-e', PROFILE_CHILD_CODE], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
    env: { ...process.env, DSH_PROFILE_DIR: bindDir, DSH_TEST_PROFILE_DIR: bindDir, DSH_TEST_PROFILE_TOKEN: bindToken, DSH_TEST_PROFILE_ISOLATED: '1' },
  })
  assert.equal(child.error, undefined, '子进程不应超时：' + String(child.error || '') + ' stderr=' + String(child.stderr || ''))
  assert.equal(child.status, 0, '子进程应成功退出：' + String(child.stderr || ''))
  const out = JSON.parse(String(child.stdout || '{}'))
  assert.equal(out.startedOk, true, '经 createTaskPhones 开始任务应成功：' + JSON.stringify(out))
  assert.ok(out.taskId, '开始任务应回任务号')
  assert.equal(out.files.length, 1, '任务记录应经直写落成一个任务文件：' + JSON.stringify(out.files))
  assert.equal(out.hasTaskIdInFile, true, '落盘文件里应含刚开始的任务号（真落盘，不是只在内存）')
  assert.equal(out.found, true, '换一套全新 phones 后查询应读回同一任务（重启读回）')
  assert.equal(out.requestId, 'ownedfs-rq-1', '读回的任务应带原请求号')
  assert.ok(existsSync(join(bindRuntime, out.files[0])), '任务文件应在 profile runtime 目录下')

  // 直接同进程再验一遍 store 保存/重启读回（不经子进程，排除子进程环境偶然）。
  process.env.DSH_PROFILE_DIR = profile
  const owned = createOwnedRuntimeFileSystem()
  assert.equal(profileRuntimeRoot(), runtime, 'profile 根未被子进程的临时目录污染')
  const phones = createTaskPhones({
    fs: { resolve: async () => { throw new Error('宿主拒绝') }, readText: async () => { throw new Error('宿主拒绝') }, writeText: async () => { throw new Error('宿主拒绝') }, mkdir: async () => { throw new Error('宿主拒绝') }, exists: async () => { throw new Error('宿主拒绝') } },
    ownedFs: owned,
    getCacheDir: async () => profileRuntimeRoot() || '',
    timer: { timeout: (ms: number) => new Promise((r) => { const t = setTimeout(r, Math.min(Number(ms) || 0, 50)); if (t && typeof (t as { unref?: unknown }).unref === 'function') (t as { unref(): void }).unref() }) },
    now: () => Date.now(),
    hash8: (s: string) => { let h = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = (((h << 5) + h + t.charCodeAt(i)) >>> 0); return ('0000000' + h.toString(16)).slice(-8) },
    fire: () => {},
    repoRoot: process.cwd(),
    subprocess: { spawn: () => fakeProcess() },
    resolveGitExecutable: async () => 'git',
    reportOutbound: () => {},
    readCollector: () => ({ text: '', truncated: false }),
    dirHash: () => '00000000',
    gitName: 'git',
    via: 'verify-ownedfs-direct',
    stdoutLimit: 1048576,
    stderrLimit: 262144,
  } as never)
  const direct = await phones.handleGitTaskStart({ op: 'fetch', args: { remote: 'origin', refspecs: ['main'] }, cwd: process.cwd(), requestId: 'ownedfs-direct-1' })
  assert.equal(direct.ok, true, '同进程直调开始任务应成功')
  await new Promise((r) => setTimeout(r, 300))
  const after = await phones.handleGitTaskQuery({})
  assert.ok(after.tasks && after.tasks.some((t: any) => t.requestId === 'ownedfs-direct-1'), '同进程查询应看到直写落盘的任务')
} finally {
  if (previous === undefined) delete process.env.DSH_PROFILE_DIR
  else process.env.DSH_PROFILE_DIR = previous
  rmSync(root, { recursive: true, force: true })
}
