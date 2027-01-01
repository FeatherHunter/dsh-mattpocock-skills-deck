import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { migrateLegacySnapshot } from '../src/workspace-snapshot/runtime/migrate-legacy.js'

const CHILD_TIMEOUT_MS = 60000

function runChild(args: string[], options: Record<string, unknown>): { status: number | null, stdout: string, stderr: string } {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, env: { ...process.env, MIGRATE_OPTIONS: JSON.stringify(options) } })
  const childError = (result as { error?: unknown }).error
  assert.equal(childError, undefined, '子进程不应超时或报错：' + String(childError || '') + ' stderr=' + String(result.stderr || ''))
  return { status: result.status, stdout: String(result.stdout || ''), stderr: String(result.stderr || '') }
}

const root = mkdtempSync(join(tmpdir(), 'snapshot-migration-'))
try {
  const sourceDir = join(root, 'old')
  const targetDir = join(root, 'new')
  mkdirSync(sourceDir)
  mkdirSync(targetDir)
  const source = join(sourceDir, 'github.sqlite')
  const target = join(targetDir, 'github.sqlite')
  // 真实崩溃残留夹具：子进程写完 WAL 后直接退出（process.exit），主库、WAL、SHM 三件套全留着，
  // SHM 是残留索引不是活动写者。迁移应只复制主库与 WAL、在副本上恢复，源三件套字节与 mtime 不变。
  const crashCode = "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync(process.argv[1]); db.exec(\"PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE meta (id INTEGER PRIMARY KEY, backend TEXT, repo_identity TEXT, workspace_root TEXT, lease_owner TEXT, lease_heartbeat_ms INTEGER, lease_expires_ms INTEGER); INSERT INTO meta VALUES (1, 'github', 'repo', 'root', NULL, NULL, NULL); CREATE TABLE sample (value TEXT); INSERT INTO sample VALUES ('来自 WAL');\"); process.exit(0)"
  const fixture = spawnSync(process.execPath, ['-e', crashCode, source], { timeout: CHILD_TIMEOUT_MS, encoding: 'utf8' })
  assert.equal(fixture.status, 0, fixture.stderr.toString())
  assert.equal(existsSync(source + '-wal'), true, '崩溃残留应有 WAL')
  assert.equal(existsSync(source + '-shm'), true, '崩溃残留应留着 SHM')
  const beforeNames = readdirSync(sourceDir).sort()
  const before = new Map(beforeNames.map(name => {
    const full: string = join(sourceDir, name)
    return [name, { bytes: readFileSync(full), mtimeMs: statSync(full).mtimeMs }]
  }))
  const options = { sourcePath: source, targetPath: target, identity: { backend: 'github', repoIdentity: 'repo', workspaceRoot: 'root' }, offlineConfirmed: true as const }
  const crashResult = migrateLegacySnapshot(options)
  assert.equal(crashResult.status, 'migrated', '崩溃残留（含 SHM）应完整恢复迁移，而不是被当成活动写者阻断：' + JSON.stringify(crashResult))
  const copy = new DatabaseSync(target, { readOnly: true })
  assert.equal((copy.prepare('SELECT value FROM sample').get() as { value: string }).value, '来自 WAL', 'WAL 已提交内容在副本上完整恢复')
  copy.close()
  assert.deepEqual(readdirSync(sourceDir).sort(), beforeNames, '源目录文件名集合不变')
  for (const [name, snap] of before) {
    assert.deepEqual(readFileSync(join(sourceDir, name)), snap.bytes, '源文件字节不变：' + name)
    assert.equal(statSync(join(sourceDir, name)).mtimeMs, snap.mtimeMs, '源文件 mtime 不变：' + name)
  }
  writeFileSync(target, '已有目标')
  const existsResult = migrateLegacySnapshot(options)
  assert.equal(existsResult.status, 'target-exists')
  assert.match((existsResult as { message?: string }).message || '', /绝不|不会覆盖|已有/, 'target-exists 应给出可操作的说明，而不是让人直接删数据')
  assert.equal(readFileSync(target, 'utf8'), '已有目标')
  const other = join(targetDir, 'other.sqlite')
  const mismatch = migrateLegacySnapshot({ ...options, targetPath: other, identity: { ...options.identity, repoIdentity: '别的仓库' } })
  assert.equal(mismatch.status, 'deferred')
  assert.match((mismatch as { reason?: string }).reason || '', /仓库身份|期望|实际/, '身份不匹配应给出期望与实际的诊断')
  assert.equal(migrateLegacySnapshot({ ...options, sourcePath: join(sourceDir, 'missing'), targetPath: other }).status, 'source-missing')
  const invalid = join(sourceDir, 'invalid.sqlite')
  writeFileSync(invalid, '不是数据库')
  assert.equal(migrateLegacySnapshot({ ...options, sourcePath: invalid, targetPath: other }).status, 'deferred')
  const linked = join(sourceDir, 'link.sqlite')
  try {
    symlinkSync(source, linked, 'file')
    assert.equal(migrateLegacySnapshot({ ...options, sourcePath: linked, targetPath: other }).status, 'deferred')
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '')) throw error
  }
  const busyTarget = join(targetDir, 'busy.sqlite')
  // -shm 不再阻断（崩溃残留）；-journal 与重建锁目录仍阻断（未恢复事务或正在重建）。
  writeFileSync(source + '-shm', '残留索引')
  assert.equal(migrateLegacySnapshot({ ...options, targetPath: busyTarget }).status, 'migrated', '只剩 -shm 残留时不应阻断')
  rmSync(busyTarget, { force: true })
  for (const suffix of ['-journal', '.rebuild-lock']) {
    writeFileSync(source + suffix, '锁')
    assert.equal(migrateLegacySnapshot({ ...options, targetPath: busyTarget }).status, 'deferred', suffix + ' 应仍阻断')
    rmSync(source + suffix)
  }
  assert.equal(migrateLegacySnapshot({ ...options, targetPath: busyTarget, offlineConfirmed: false as true }).status, 'deferred')
  const sourceLink = join(root, 'linked-parent')
  try {
    symlinkSync(sourceDir, sourceLink, 'junction')
    assert.equal(migrateLegacySnapshot({ ...options, sourcePath: join(sourceLink, 'github.sqlite'), targetPath: busyTarget }).status, 'deferred')
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '')) throw error
  }
  const targetLink = join(root, 'linked-target')
  try {
    symlinkSync(targetDir, targetLink, 'junction')
    assert.equal(migrateLegacySnapshot({ ...options, targetPath: join(targetLink, 'other.sqlite') }).status, 'deferred')
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '')) throw error
  }
  // 活租约阻断、过期租约放行、残缺租约放行：与在线开库 readLeaseState / isLeaseLive 同一口径。
  function leaseSource(name: string, owner: string | null, expires: number | null): string {
    const path = join(sourceDir, name)
    const db = new DatabaseSync(path)
    db.exec("CREATE TABLE meta (id INTEGER PRIMARY KEY, backend TEXT, repo_identity TEXT, workspace_root TEXT, lease_owner TEXT, lease_heartbeat_ms INTEGER, lease_expires_ms INTEGER); INSERT INTO meta VALUES (1, 'github', 'repo', 'root', ?, NULL, ?)")
    db.prepare('UPDATE meta SET lease_owner = ?, lease_expires_ms = ? WHERE id = 1').run(owner, expires)
    db.close()
    return path
  }
  const nowMs = Date.now()
  const livePath = leaseSource('lease-live.sqlite', '活写者', nowMs + 60000)
  assert.equal(migrateLegacySnapshot({ ...options, sourcePath: livePath, targetPath: busyTarget }).status, 'deferred', '活租约应阻断迁移')
  const expiredPath = leaseSource('lease-expired.sqlite', '旧写者', nowMs - 60000)
  assert.equal(migrateLegacySnapshot({ ...options, sourcePath: expiredPath, targetPath: busyTarget }).status, 'migrated', '过期租约不应永久堵死迁移')
  rmSync(busyTarget, { force: true })
  const brokenPath = leaseSource('lease-broken.sqlite', '残缺写者', null)
  assert.equal(migrateLegacySnapshot({ ...options, sourcePath: brokenPath, targetPath: busyTarget }).status, 'migrated', '残缺租约（无过期时间）不应堵死，且旧库不被改')
  rmSync(busyTarget, { force: true })
  // 复制期间来源变化仍被抓住（用注入的 identity getter 在拷贝后改 WAL，与旧测试同一手法）。
  const changed = migrateLegacySnapshot({ ...options, targetPath: busyTarget, identity: { ...options.identity, get backend() { writeFileSync(source + '-wal', '变化'); return 'github' as const } } })
  assert.equal(changed.status, 'deferred')
  assert.equal(existsSync(busyTarget), false)
  // 真并发双跑：两个子进程同时迁移同一目标，只许一份 migrated，另一份必须走硬链接 EEXIST 分支回 target-exists。
  // 源换成未被上面「变化」一节污染过的过期租约那份库，避免 WAL 被写坏后 integrity_check 红。
  const concurrentTarget = join(targetDir, 'concurrent.sqlite')
  const childModule = new URL('../src/workspace-snapshot/runtime/migrate-legacy.ts', import.meta.url).href
  const childCode = "import {migrateLegacySnapshot} from " + JSON.stringify(childModule) + ";const o=JSON.parse(process.env.MIGRATE_OPTIONS);process.on('message',()=>{process.stdout.write(JSON.stringify(migrateLegacySnapshot(o)));process.disconnect()});process.send('ready')"
  const concurrentOptions = { ...options, sourcePath: expiredPath, targetPath: concurrentTarget }
  const children = [0, 1].map(() => spawn(process.execPath, ['--import', './scripts/ts-hook.mts', '--input-type=module', '-e', childCode], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, MIGRATE_OPTIONS: JSON.stringify(concurrentOptions) } }))
  const readyPromises = children.map((child) => new Promise<void>((resolveP, rejectP) => {
    const timer = setTimeout(() => rejectP(new Error('子进程迟迟未就绪')), CHILD_TIMEOUT_MS)
    child.once('message', () => { clearTimeout(timer); resolveP() })
    child.once('error', (e) => { clearTimeout(timer); rejectP(e) })
    child.once('exit', (code) => { clearTimeout(timer); rejectP(new Error('子进程提前退出：' + code)) })
  }))
  const resultPromises = children.map((child) => new Promise<string>((resolveP, rejectP) => {
    let output = ''
    let errors = ''
    child.stdout.on('data', (chunk: Buffer) => { output += String(chunk) })
    child.stderr.on('data', (chunk: Buffer) => { errors += String(chunk) })
    child.on('error', rejectP)
    child.on('close', (code: number | null) => {
      if (code !== 0) { rejectP(new Error(errors || ('子进程退出码 ' + code))); return }
      try { resolveP(String(JSON.parse(output).status)) } catch (e) { rejectP(new Error('子进程输出不是 JSON：' + output + '；' + errors)) }
    })
  }))
  await Promise.all(readyPromises)
  for (const child of children) child.send('go')
  assert.deepEqual((await Promise.all(resultPromises)).sort(), ['migrated', 'target-exists'], '真并发双跑应一份成功、一份走 EEXIST 回 target-exists')
  const concurrentDb = new DatabaseSync(concurrentTarget, { readOnly: true })
  concurrentDb.close()
} finally {
  rmSync(root, { recursive: true, force: true })
}
