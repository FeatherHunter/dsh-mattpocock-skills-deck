import { DatabaseSync } from 'node:sqlite'
import type { SnapshotIdentity } from '../persistence/schema.js'
import { readLeaseState, isLeaseLive } from './lease.js'

// 与同层 node-builtins 一样从 Node 取得内建能力，避免把 fs/path 声明泄漏到宿主类型检查。
declare const process: { getBuiltinModule(id: string): any }
declare const Buffer: { alloc(size: number): Uint8Array }
const { createHash } = process.getBuiltinModule('node:crypto')
const { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdtempSync, openSync, readSync, rmSync, writeSync } = process.getBuiltinModule('node:fs')
const { dirname, join, parse, resolve } = process.getBuiltinModule('node:path')

/** 仅供显式离线导入：调用方必须确认旧写者已停止且两端目录不受不可信进程控制。 */
export interface LegacySnapshotMigrationOptions {
  sourcePath: string
  targetPath: string
  identity: SnapshotIdentity
  offlineConfirmed: boolean
  /** 注入时钟（毫秒）；缺省用 Date.now。只影响「活租约」的判定，与在线开库同一口径。 */
  now?: () => number
}

/** 失败时调用方应保留旧库并回落在线路径，而不是创建空库覆盖它。 */
export type LegacySnapshotMigrationResult =
  | { status: 'migrated' | 'target-exists' | 'source-missing', message?: string }
  | { status: 'deferred', reason: string, message?: string }

function assertPlainPath(path: string): void {
  const absolute = resolve(path)
  const root = parse(absolute).root
  let current = root
  for (const part of absolute.slice(root.length).split(/[\\/]+/).filter(Boolean)) {
    current = join(current, part)
    if (lstatSync(current).isSymbolicLink()) throw new Error('路径包含符号链接，拒绝迁移以免跟随到目录之外：' + current)
  }
}

interface SourceFile {
  fingerprint: string
  size: number
  dev: bigint
  ino: bigint
  mtimeNs: bigint
  ctimeNs: bigint
}

/** 只记指纹不读全文：大库流式拷贝时只算摘要与大小，不把整份文件装进内存。 */
function openSource(path: string): { fd: number, info: SourceFile } | null {
  let fd: number | undefined
  try {
    assertPlainPath(path)
    const named = lstatSync(path, { bigint: true })
    const openedFd: number = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
    fd = openedFd
    const stat = fstatSync(openedFd, { bigint: true })
    if (!named.isFile() || !stat.isFile() || stat.nlink !== 1n || named.dev !== stat.dev || named.ino !== stat.ino || named.size !== stat.size || named.mtimeNs !== stat.mtimeNs || named.ctimeNs !== stat.ctimeNs) throw new Error('来源不是可信普通文件（符号链接、硬链接或正在变化）：' + path)
    return { fd: openedFd, info: { fingerprint: '', size: Number(stat.size), dev: stat.dev, ino: stat.ino, mtimeNs: stat.mtimeNs, ctimeNs: stat.ctimeNs } }
  } catch (error) {
    if (fd !== undefined) closeSync(fd)
    if ((error as { code?: string }).code === 'ENOENT') return null
    throw error
  }
}

function fingerprintOf(path: string): string | null {
  const opened = openSource(path)
  if (!opened) return null
  try {
    const hash = createHash('sha256')
    const buffer = Buffer.alloc(1024 * 1024)
    let position = 0
    for (;;) {
      const read = readSync(opened.fd, buffer, 0, buffer.length, position)
      if (read === 0) break
      hash.update(buffer.subarray(0, read))
      position += read
    }
    const after = fstatSync(opened.fd, { bigint: true })
    if (after.size !== BigInt(opened.info.size) || after.mtimeNs !== opened.info.mtimeNs || after.ctimeNs !== opened.info.ctimeNs) throw new Error('来源正在变化：' + path)
    return [opened.info.dev, opened.info.ino, opened.info.size, opened.info.mtimeNs, opened.info.ctimeNs, hash.digest('hex')].join(':')
  } finally {
    closeSync(opened.fd)
  }
}

/** 流式拷贝一份来源到临时副本：64KiB 分块读写并更新摘要，不把整GB文件装进内存。 */
function copySteady(sourcePath: string, targetPath: string): SourceFile {
  const opened = openSource(sourcePath)
  if (!opened) throw new Error('来源文件不存在：' + sourcePath)
  let outFd: number | undefined
  try {
    outFd = openSync(targetPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600)
    const hash = createHash('sha256')
    const buffer = Buffer.alloc(64 * 1024)
    let position = 0
    let written = 0
    for (;;) {
      const read = readSync(opened.fd, buffer, 0, buffer.length, position)
      if (read === 0) break
      let offset = 0
      while (offset < read) {
        const count = writeSync(outFd, buffer, offset, read - offset, position + offset)
        if (count <= 0) throw new Error('写入临时副本失败：写入了 0 字节')
        offset += count
      }
      hash.update(buffer.subarray(0, read))
      position += read
      written += read
    }
    const after = fstatSync(opened.fd, { bigint: true })
    if (after.size !== BigInt(opened.info.size) || after.mtimeNs !== opened.info.mtimeNs || after.ctimeNs !== opened.info.ctimeNs) throw new Error('复制期间来源发生变化：' + sourcePath)
    opened.info.fingerprint = [opened.info.dev, opened.info.ino, opened.info.size, opened.info.mtimeNs, opened.info.ctimeNs, hash.digest('hex')].join(':')
    opened.info.size = written
    fsyncSync(outFd)
    return opened.info
  } finally {
    if (outFd !== undefined) closeSync(outFd)
    closeSync(opened.fd)
  }
}

/** 同步单个文件本身（checkpoint 之后副本主库被改写过，目录同步盖不住这一格）。Windows 上对只读句柄 fsync 必然 EPERM（实测 r 失败、r+ 成功），直接开可写句柄同步。 */
function syncFile(path: string): void {
  let fd: number | undefined
  try {
    fd = openSync(path, constants.O_RDWR)
    fsyncSync(fd)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function syncDirectory(dir: string): void {
  let fd: number | undefined
  try {
    fd = openSync(dir, constants.O_RDONLY)
    fsyncSync(fd)
  } catch {
    // 目录同步在部分平台不可用；文件本身的同步仍是主要保证，不因此丢掉已落盘的副本。
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/**
 * 只把「还在重建或正在写」当作阻断信号：-shm 不等于活动写者，它只是共享内存索引的残留，
 * 进程崩溃后会留着。离线确认后只复制主库与 WAL（绝不动源 -shm），在临时副本上重建恢复。
 */
function assertNoWriterSigns(source: string): void {
  for (const suffix of ['-journal', '.rebuild-lock']) {
    try { lstatSync(source + suffix) } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue
      throw error
    }
    throw new Error('旧库存在未恢复事务或正在重建的迹象，先等重建结束并确认无写者后再迁移：' + suffix)
  }
}

/** 身份不匹配给可操作的诊断：期望与实际各写哪一格，不回原文路径之外的多余信息。 */
function identityProblem(db: InstanceType<typeof DatabaseSync>, expected: SnapshotIdentity): string | null {
  const row = db.prepare('SELECT backend, repo_identity, workspace_root FROM meta WHERE id = 1').get() as Record<string, unknown> | undefined
  if (!row) return '旧库缺少 meta 行，无法确认身份；期望后端=' + expected.backend + '、仓库=' + expected.repoIdentity + '、工作区=' + expected.workspaceRoot + '，实际没有可核对的身份行'
  const parts: string[] = []
  if (row.backend !== expected.backend) parts.push('后端：期望「' + expected.backend + '」、实际「' + String(row.backend) + '」')
  if (row.repo_identity !== expected.repoIdentity) parts.push('仓库身份：期望「' + expected.repoIdentity + '」、实际「' + String(row.repo_identity) + '」')
  if (row.workspace_root !== expected.workspaceRoot) parts.push('工作区：期望「' + expected.workspaceRoot + '」、实际「' + String(row.workspace_root) + '」')
  if (parts.length === 0) return null
  return '旧库身份与这次迁移要导入的身份不匹配（' + parts.join('；') + '）。这说明要么 --workspace/--repo 写错了工作区，要么这份旧库本就不是这个工作区的；请核对后重试，不要改旧库内容来凑匹配'
}

/**
 * 一次性导入旧快照；不能阻止离线检查后的写入，生产自动路径应回落在线刷新。
 * 流程：流式拷贝主库与 WAL 到同目录临时副本 → 副本上完整性检查、身份核对、活租约判断
 * → WAL 恢复并提交 → fsync 文件与目录 → 硬链接原子发布（已有目标绝不覆盖）。
 * 源目录三件套（主库、WAL、SHM）在此全程只读，字节与修改时间都不会变。
 */
export function migrateLegacySnapshot(options: LegacySnapshotMigrationOptions): LegacySnapshotMigrationResult {
  let temporary: string | undefined
  try {
    const source = resolve(options.sourcePath)
    const target = resolve(options.targetPath)
    const now = typeof options.now === 'function' ? options.now : () => Date.now()
    try {
      lstatSync(target)
      return {
        status: 'target-exists',
        message: '目标位置已有快照库，迁移不会覆盖它：' + target + '。这通常是因为新版已经先打开过一次并建了空库（导入必须在第一次打开新版之前完成）。请确认这个目标库是否是你要保留的最新数据：若不是你需要的旧数据，请先备份它再按说明处理，或关掉副本改到别处；不要直接删数据文件来让迁移继续。旧库仍在原处：' + source + '，可改用在线刷新重建。',
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error
    }
    if (options.offlineConfirmed !== true) throw new Error('需要明确确认旧写者已停止且路径可信：请先关掉所有仍在写旧库的窗口，再加 --offline-confirmed 重试')
    assertPlainPath(dirname(target))
    assertNoWriterSigns(source)
    const mainBefore = fingerprintOf(source)
    if (mainBefore === null) return { status: 'source-missing', message: '旧库不存在，无可迁移内容：' + source + '。若你以为它应当存在，先确认工作区路径与旧版缓存目录是否对得上；在线刷新仍会重建新库。' }
    const walBefore = fingerprintOf(source + '-wal')
    assertNoWriterSigns(source)
    temporary = mkdtempSync(join(dirname(target), '.snapshot-migration-'))
    const copy = join(temporary, 'snapshot.sqlite')
    copySteady(source, copy)
    if (walBefore !== null) copySteady(source + '-wal', copy + '-wal')
    if (fingerprintOf(source) !== mainBefore || fingerprintOf(source + '-wal') !== walBefore) throw new Error('复制期间来源发生变化，放弃这次迁移并保留旧库')
    assertNoWriterSigns(source)
    const db = new DatabaseSync(copy)
    try {
      // 副本打开时 SQLite 会在副本目录重建 -shm 并恢复 WAL；只读源不受影响。
      const check = db.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[]
      if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') throw new Error('副本完整性检查未通过（可能旧库已损坏，或 WAL 尚未恢复完整）；旧库保持原样，请先在旧版打开一次完成恢复，或改走在线重建')
      const problem = identityProblem(db, options.identity)
      if (problem) throw new Error(problem)
      const columns = db.prepare("PRAGMA table_info(meta)").all() as { name: string }[]
      if (columns.some(column => column.name === 'lease_owner')) {
        // 与在线开库同一口径（lease.ts 的 readLeaseState / isLeaseLive）：只有未过期的活租约阻断；
        // 过期或残缺（无过期时间）的残留租约不永久堵死，坏元数据（读不出来）保守阻断、不误判成已停止；
        // 旧库本身绝不改一个字节。
        let leaseProblem: string | null = null
        try {
          const state = readLeaseState(db as never)
          if (state.owner !== null && isLeaseLive(state, now())) leaseProblem = '旧库留有活的写者租约（持有者已脱敏记录，请等租约过期或关掉旧窗口后重试；过期与残缺租约会自动放行）'
        } catch (leaseError) {
          leaseProblem = '旧库租约元数据无法读取：' + (leaseError instanceof Error ? leaseError.message : String(leaseError)) + '；为避免把活写者误判成已停止，这次不迁移'
        }
        if (leaseProblem) throw new Error(leaseProblem)
      }
      // WAL 恢复并把已提交的页吸收进主库；源 WAL 文件不截断、不删除，提交内容在副本上保留。
      const checkpoint = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy?: number } | undefined
      if (checkpoint && checkpoint.busy !== 0) throw new Error('副本 WAL 恢复未完成（busy），旧库保持原样，请稍后重试')
    } finally { db.close() }
    // checkpoint 已把 WAL 页吸收进副本主库并可能改写副本文件：发布前重新同步副本本身（不只同步目录），断电不留半截目标。
    syncFile(copy)
    if (fingerprintOf(source) !== mainBefore || fingerprintOf(source + '-wal') !== walBefore) throw new Error('验证期间来源发生变化，放弃这次迁移并保留旧库')
    assertNoWriterSigns(source)
    // 发布前同步临时文件与目标目录：断电时要么没有目标，要么是已同步的完整副本，不留半截目标。
    syncDirectory(temporary as string)
    syncDirectory(dirname(target))
    try { linkSync(copy, target) } catch (error) {
      if ((error as { code?: string }).code === 'EEXIST') {
        return {
          status: 'target-exists',
          message: '另一个进程已在迁移期间建好目标库，迁移不会覆盖它：' + target + '。请确认那份目标库是你需要的最新数据；旧库仍在原处：' + source + '，不要直接删数据文件。',
        }
      }
      throw error
    }
    syncDirectory(dirname(target))
    return { status: 'migrated' }
  } catch (error) {
    return { status: 'deferred', reason: error instanceof Error ? error.message : String(error) }
  } finally {
    if (temporary) {
      try { rmSync(temporary, { recursive: true, force: true }) } catch { /* 不覆盖迁移结果，遗留的临时目录可稍后清理。 */ }
    }
  }
}
