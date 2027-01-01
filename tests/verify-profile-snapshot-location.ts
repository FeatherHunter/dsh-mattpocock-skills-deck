import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { openWorkspaceSnapshot } from '../src/workspace-snapshot/contract/index.js'
import { planCursorDir } from '../src/deck/shell/plan-cursor.js'
import { createFilePlanStore } from '../src/deck/shell/plan-cursor.js'
import { createTaskStore } from '../src/host/versionControlTaskStore.js'
import { createRepoKeys } from '../src/refresh/rooms/host/git-execution.js'
import { createOwnedRuntimeFileSystem, profileRuntimeRoot } from '../src/shared/profile-storage.js'
import { createNotificationStore } from '../src/refresh/rooms/host/notification-store.js'

const CLI_TIMEOUT_MS = 60000

function runCliFile(file: string, args: string[], env: Record<string, string | undefined>, cwd?: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, ['--import', './scripts/ts-hook.mts', file, ...args], { cwd: cwd || process.cwd(), env: { ...process.env, ...env }, encoding: 'utf8', timeout: CLI_TIMEOUT_MS })
}

const root = mkdtempSync(join(tmpdir(), 'snapshot-profile-test-'))
const previous = process.env.DSH_PROFILE_DIR
try {
  const workspace = join(root, 'workspace')
  const profile = join(root, 'profile')
  mkdirSync(workspace)
  mkdirSync(profile)
  process.env.DSH_PROFILE_DIR = profile
  // 直接运行测试的隔离探针：钩子应把 DSH_PROFILE_DIR 换成临时目录，而不是用传入的真实 profile。
  const probeEnv = { ...process.env, DSH_PROFILE_DIR: profile }
  delete probeEnv.DSH_TEST_PROFILE_ISOLATED
  const probe = spawnSync(process.execPath, ['--import', './scripts/ts-hook.mts', 'tests/fixtures/profile-isolation-probe.mts'], { cwd: process.cwd(), env: probeEnv, encoding: 'utf8', timeout: CLI_TIMEOUT_MS })
  assert.equal(probe.status, 0, probe.stderr)
  assert.notEqual(probe.stdout, profile, '直接运行测试时不能使用传入的真实 profile')
  const cacheDirs: string[] = []
  const repoKeys = () => createRepoKeys({ getPlatform: async () => ({ path: { join }, fs: { mkdir: async (p: string) => { cacheDirs.push(p) } } }) } as any)
  assert.ok((await repoKeys().getCacheDir())?.startsWith(profile), '运行缓存通过宿主入口落在当前 profile')
  const cli = (args: string[], env: Record<string, string | undefined> = {}) => runCliFile('scripts/migrate-snapshot.mts', args, env)
  const cliArgs = ['--profile', profile, '--workspace', workspace, '--backend', 'github', '--repo', 'owner/repo']
  assert.equal(cli(['--help']).status, 0, '离线迁移命令提供帮助')
  assert.match(String(runCliFile('scripts/migrate-snapshot.mts', ['--help'], {}).stdout), /先.*迁移.*再第一次打开新版|顺序要求/, '帮助应写清先迁移再第一次打开新版的顺序')
  assert.notEqual(cli(cliArgs).status, 0, '离线迁移必须明确确认旧写者已停止')
  // 没有离线确认时不应在 profile 里建出快照目录（迁移的唯一写入点是目标快照路径）。
  assert.equal(existsSync(join(profile, 'dsh-mattpocock-skills-deck', 'snapshots')), false, '没有离线确认时迁移不写入 profile 快照目录')
  assert.notEqual(cli([...cliArgs, '--offline-confirmed', '--target', join(root, 'arbitrary')]).status, 0, '不能指定任意目标')
  const legacyWorkspace = join(root, 'legacy-workspace')
  const legacyDir = join(legacyWorkspace, '.dsh-mattskillsdeck-cache', 'snapshot')
  mkdirSync(legacyDir, { recursive: true })
  const legacyPath = join(legacyDir, 'github.sqlite')
  const legacy = openWorkspaceSnapshot({ workspaceRoot: legacyWorkspace, backend: 'github', repoIdentity: 'owner/repo', dbPath: legacyPath })
  legacy.handle.close()
  // --profile 合法绝对路径且 shell 未预置 DSH_PROFILE_DIR 时，脚本应自设内部路径并完成迁移。
  const envWithoutProfile: Record<string, string | undefined> = { ...process.env }
  delete envWithoutProfile.DSH_PROFILE_DIR
  const migrated = spawnSync(process.execPath, ['--import', './scripts/ts-hook.mts', 'scripts/migrate-snapshot.mts', '--profile', profile, '--workspace', legacyWorkspace, '--backend', 'github', '--repo', 'owner/repo', '--offline-confirmed'], { cwd: process.cwd(), env: envWithoutProfile, encoding: 'utf8', timeout: CLI_TIMEOUT_MS })
  assert.equal(migrated.status, 0, migrated.stderr)
  assert.equal(JSON.parse(migrated.stdout).status, 'migrated', '显式离线命令导入旧库（--profile 自设内部路径）')
  assert.equal(existsSync(legacyPath), true, '离线迁移保留旧库')
  const repeated = cli(['--profile', profile, '--workspace', legacyWorkspace, '--backend', 'github', '--repo', 'owner/repo', '--offline-confirmed'])
  assert.equal(JSON.parse(repeated.stdout).status, 'target-exists', '已有目标时不覆盖')
  assert.match(String(JSON.parse(repeated.stdout).message || ''), /不会覆盖|绝不自动覆盖/, 'target-exists 应给出可操作的说明')
  assert.notEqual(cli(['--profile', root, '--workspace', workspace, '--backend', 'github', '--repo', 'owner/repo', '--offline-confirmed']).status, 0, '拒绝与环境变量不一致的 profile')
  const plan = planCursorDir(workspace, undefined, 'github', 'owner/repo')
  assert.ok(plan.startsWith(profile), '计划游标落在 profile 内')
  assert.notEqual(plan, planCursorDir(workspace, undefined, 'gitlab', 'owner/repo'), '不同后端的计划游标隔离')
  assert.notEqual(plan, planCursorDir(workspace, undefined, 'github', 'owner/another'), '不同仓库的计划游标隔离')
  const marked = join(root, 'marked-workspace')
  mkdirSync(join(marked, 'docs', 'agents'), { recursive: true })
  mkdirSync(join(marked, 'child'))
  writeFileSync(join(marked, 'docs', 'agents', 'workspace.yaml'), 'backend: github')
  assert.equal(planCursorDir(marked, undefined, 'github', 'owner/repo'), planCursorDir(join(marked, 'child'), undefined, 'github', 'owner/repo'), '同一工作区子目录共享游标')
  const opened = openWorkspaceSnapshot({ workspaceRoot: workspace, backend: 'github', repoIdentity: 'owner/repo' })
  opened.handle.close()
  assert.deepEqual(readdirSync(workspace), [], '打开快照库不能在工作区写入缓存')
  assert.notDeepEqual(readdirSync(profile), [], '快照库应当保存在当前 profile')
  const otherWorkspace = join(root, 'other-workspace')
  mkdirSync(otherWorkspace)
  const cases = [
    { workspaceRoot: workspace, backend: 'gitlab' as const, repoIdentity: 'owner/repo' },
    { workspaceRoot: workspace, backend: 'github' as const, repoIdentity: 'owner/another' },
    { workspaceRoot: otherWorkspace, backend: 'github' as const, repoIdentity: 'owner/repo' },
  ]
  cases.forEach((options) => {
    const result = openWorkspaceSnapshot(options)
    result.handle.close()
  })
  assert.equal(readdirSync(join(profile, 'dsh-mattpocock-skills-deck', 'snapshots')).length, 5, '工作区、后端和仓库各自隔离')
  const secondProfile = join(root, 'second-profile')
  mkdirSync(secondProfile)
  process.env.DSH_PROFILE_DIR = secondProfile
  const second = openWorkspaceSnapshot({ workspaceRoot: workspace, backend: 'github', repoIdentity: 'owner/repo' })
  second.handle.close()
  assert.equal(readdirSync(join(secondProfile, 'dsh-mattpocock-skills-deck', 'snapshots')).length, 1, '不同 profile 各有自己的快照库')
  delete process.env.DSH_PROFILE_DIR
  assert.equal(await repoKeys().getCacheDir(), null, '没有 profile 时运行缓存不可用')
  // 没有 profile 时不应再经宿主文件服务建目录：私有目录改走直写接口后 cacheDirs 只记宿主那一格，
  // 这一格在无 profile 时保持 0（有 profile 时的那次建目录已在前面的断言覆盖）。
  assert.equal(cacheDirs.length, 0, '没有 profile 时不创建运行缓存目录')
  assert.equal(planCursorDir(workspace, undefined, 'github', 'owner/repo'), '', '没有 profile 时计划游标退回内存')
  const calls: string[] = []
  const taskStore = createTaskStore({ dir: '', fs: {
    exists: async (path: string) => { calls.push(path); return false },
    mkdir: async (path: string) => { calls.push(path) },
    writeText: async (path: string) => { calls.push(path) },
  } })
  await taskStore.put({ taskId: 'task-1' })
  assert.deepEqual(calls, [], '缺少缓存目录时任务记录不读取或写入相对路径')
  assert.throws(() => openWorkspaceSnapshot({ workspaceRoot: workspace, backend: 'github', repoIdentity: 'owner/repo' }), /DSH_PROFILE_DIR/)
  const injectedPath = join(root, 'injected.sqlite')
  const injected = openWorkspaceSnapshot({ workspaceRoot: workspace, backend: 'github', repoIdentity: 'owner/repo', dbPath: injectedPath })
  injected.handle.close()
  assert.equal(existsSync(injectedPath), true, '保留显式测试路径注入')
  assert.deepEqual(readdirSync(workspace), [], '缺少 profile 时也不能在工作区写入')

  // ---- 拒绝 profile 的宿主文件服务替身：私有缓存仍落盘，工作区数据不经直写 ----
  process.env.DSH_PROFILE_DIR = profile
  const rejectingHostFs = {
    resolve: async () => { throw new Error('宿主文件服务拒绝 profile 路径') },
    readText: async () => { throw new Error('宿主文件服务拒绝 profile 路径') },
    writeText: async () => { throw new Error('宿主文件服务拒绝 profile 路径') },
    mkdir: async () => { throw new Error('宿主文件服务拒绝 profile 路径') },
  }
  const owned = createOwnedRuntimeFileSystem()
  const runtimeRoot = profileRuntimeRoot()
  assert.ok(runtimeRoot && runtimeRoot.startsWith(profile), '私有运行时根落在当前 profile 下')
  const ownedDir = owned.resolvePath(join(runtimeRoot!, 'deck-plans-test'))
  await owned.mkdir(ownedDir)
  const ownedFile = owned.resolvePath(join(ownedDir, 'probe.json'))
  await owned.writeText(ownedFile, JSON.stringify({ ok: true }))
  assert.equal(existsSync(ownedFile), true, '宿主文件服务拒绝时私有缓存仍经直写落盘')
  assert.equal(JSON.parse(await owned.readText(ownedFile)).ok, true)
  assert.throws(() => owned.resolvePath(join(root, 'outside.json')), /拒绝访问/, '私有接口拒绝当前 profile 私有目录之外的路径')
  // B1：空路径绝不解析成 profile 根；快照目录与插件根本身不在直写围栏内。
  assert.throws(() => owned.resolvePath(''), /不能为空/, '空路径应被私有接口拒绝，而不是解析成 profile 根')
  assert.throws(() => owned.resolvePath(join(profile, 'dsh-mattpocock-skills-deck', 'snapshots', 'x.sqlite')), /拒绝访问/, '快照目录不应在私有直写围栏内')
  assert.throws(() => owned.resolvePath(join(profile, 'dsh-mattpocock-skills-deck')), /拒绝访问/, '插件根本身不应在私有直写围栏内')
  assert.equal(planCursorDir(workspace, undefined, 'github', 'owner/repo') !== '', true, '正常身份应能算出计划游标目录（对照空结果）')
  assert.equal(planCursorDir('', undefined, 'github', 'owner/repo'), '', '缺少工作区时计划游标目录为空串（层间约定：空串是没有目录）')
  // 计划游标经私有直写接口落盘，不经宿主文件服务。
  const planDir = owned.resolvePath(join(runtimeRoot!, 'deck-plans', 'ws-test'))
  const planStore = createFilePlanStore({ io: { readText: (p: string) => owned.readText(owned.resolvePath(p)), writeText: (p: string, t: string) => owned.writeText(owned.resolvePath(p), t), mkdir: (p: string) => owned.mkdir(owned.resolvePath(p)) }, dir: planDir, workspaceKey: 'ws-test' })
  await planStore.save('plan-1', { planId: 'plan-1', mapKey: '1', keys: {}, edges: [], done: [] } as never)
  assert.equal(planStore.durable, true, '真写进盘之后 durable 才为真（探测+写入成功）')
  assert.equal(existsSync(join(planDir, 'deck-plan-ws-test-plan-1.json')), true, '计划游标经私有直写落盘')
  // B2：不可写时绝不假报落盘——写失败立刻降级内存，durable 为假且 load 仍能读回内存那一份。
  const readOnlyStore = createFilePlanStore({
    io: {
      readText: async () => { throw new Error('只读 profile') },
      writeText: async () => { throw new Error('只读 profile') },
      mkdir: async () => { throw new Error('只读 profile') },
    },
    dir: join(runtimeRoot!, 'deck-plans', 'readonly-ws'),
    workspaceKey: 'readonly-ws',
  })
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(readOnlyStore.durable, false, '不可写时 durable 必须为假，绝不声称已落盘')
  await readOnlyStore.save('plan-ro', { planId: 'plan-ro', mapKey: '9', keys: {}, edges: [], done: [] } as never)
  assert.equal(readOnlyStore.durable, false, '写入失败后 durable 仍为假')
  const roLoaded = await readOnlyStore.load('plan-ro')
  assert.equal((roLoaded as { mapKey?: string } | null)?.mapKey, '9', '降级内存后 load 仍能读回刚存的那一份')
  // 通知事件库经私有直写落盘（宿主 fs 替身全程拒绝也照常）。
  const notifStore = createNotificationStore({ ownedFs: owned, getRepoKey: () => 'owner/repo', getPlatform: () => ({ path: { join }, fs: { resolve: async (p: string) => p } }), fs: rejectingHostFs as never } as never)
  const noted = await notifStore.noteRefreshFailure(workspace, '测试失败')
  assert.ok(typeof noted === 'number' && noted >= 1, '通知事件库在宿主文件服务拒绝时仍能经直写记一条历史')
  const history = await notifStore.read(workspace)
  assert.ok(history.length >= 1, '通知历史能经直写读回')
  // 工作区方向仍走宿主文件服务：私有接口对工作区路径直接拒绝，证明工作区数据不误走直写。
  assert.throws(() => owned.resolvePath(join(workspace, 'docs', 'agents', 'workspace.yaml')), /拒绝访问/, '工作区数据不使用私有直写（路径被拒，走宿主文件服务）')

  // ---- 仓库外发布包副本实测迁移 CLI --help 与一次真实迁移（不带 ts-hook）----
  const pkgRoot = join(process.cwd(), 'package')
  if (existsSync(join(pkgRoot, 'scripts', 'migrate-snapshot.mts'))) {
    const outside = join(root, 'outside-package')
    mkdirSync(outside, { recursive: true })
    cpSync(join(pkgRoot, 'scripts'), join(outside, 'scripts'), { recursive: true })
    cpSync(join(pkgRoot, 'workspace-snapshot'), join(outside, 'workspace-snapshot'), { recursive: true })
    cpSync(join(pkgRoot, 'shared'), join(outside, 'shared'), { recursive: true })
    const help = spawnSync(process.execPath, [join(outside, 'scripts', 'migrate-snapshot.mts'), '--help'], { cwd: outside, encoding: 'utf8', timeout: CLI_TIMEOUT_MS, env: { ...process.env } })
    assert.equal(help.status, 0, help.stderr)
    assert.match(String(help.stdout), /--offline-confirmed/, '真包 CLI 帮助应给出用法')
    const pkgProfile = join(root, 'pkg-profile')
    mkdirSync(pkgProfile, { recursive: true })
    const pkgLegacyWorkspace = join(root, 'pkg-legacy-workspace')
    mkdirSync(join(pkgLegacyWorkspace, '.dsh-mattskillsdeck-cache', 'snapshot'), { recursive: true })
    const pkgLegacyPath = join(pkgLegacyWorkspace, '.dsh-mattskillsdeck-cache', 'snapshot', 'github.sqlite')
    const pkgLegacy = openWorkspaceSnapshot({ workspaceRoot: pkgLegacyWorkspace, backend: 'github', repoIdentity: 'owner/repo', dbPath: pkgLegacyPath })
    pkgLegacy.handle.close()
    const envPkg: Record<string, string | undefined> = { ...process.env }
    delete envPkg.DSH_PROFILE_DIR
    const pkgRun = spawnSync(process.execPath, [join(outside, 'scripts', 'migrate-snapshot.mts'), '--profile', pkgProfile, '--workspace', pkgLegacyWorkspace, '--backend', 'github', '--repo', 'owner/repo', '--offline-confirmed'], { cwd: outside, encoding: 'utf8', timeout: CLI_TIMEOUT_MS, env: envPkg })
    assert.equal(pkgRun.status, 0, pkgRun.stderr)
    assert.equal(JSON.parse(pkgRun.stdout).status, 'migrated', '真包副本（无 ts-hook）迁移 CLI 应完成一次真实迁移')
  }
} finally {
  if (previous === undefined) delete process.env.DSH_PROFILE_DIR
  else process.env.DSH_PROFILE_DIR = previous
  rmSync(root, { recursive: true, force: true })
}
