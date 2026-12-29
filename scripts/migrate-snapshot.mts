// 显式离线导入旧快照；绝不由插件启动流程自动调用。
import fs from 'node:fs'
import path from 'node:path'

const { lstatSync, mkdirSync } = fs
const { dirname, isAbsolute, join, parse, resolve } = path

const usage = [
  '用法：node <插件目录>/scripts/migrate-snapshot.mts --profile <当前profile绝对路径> --workspace <工作区绝对路径> --backend <github|gitlab|markdown> --repo <仓库身份> --offline-confirmed',
  '源码树运行时需加 --import ./scripts/ts-hook.mts。',
  '顺序要求：先在所有旧版本窗口都已退出的前提下运行这条迁移，再第一次打开新版。',
  '若新版已经先打开过一次，它会建一份新的空库，迁移就会因「目标已存在」而停下——绝不自动覆盖，也请不要直接删数据文件。',
  '  - 目标已存在时，先确认那份新库是不是你要保留的最新数据；不是要导入的旧数据时，请先备份它再处理，或关掉它改用在线刷新重建。',
  '  - 本命令只在离线确认后复制旧库的主文件与 WAL，源目录三件套一个字节都不会动；已有目标绝不覆盖。',
].join('\n')

/** 逐层拒绝符号链接，再创建缺失目录；不得让递归建目录穿过已有链接。 */
function ensurePlainDirectory(dir: string): void {
  const root = parse(dir).root
  let current = root
  for (const part of dir.slice(root.length).split(/[\\/]+/).filter(Boolean)) {
    current = join(current, part)
    try {
      const stat = lstatSync(current)
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('目录包含链接或非目录')
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error
      mkdirSync(current)
      const stat = lstatSync(current)
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('新目录不可信')
    }
  }
}

try {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(usage + '\n')
  } else {
    const values = new Map<string, string>()
    let confirmed = false
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]
      if (arg === '--offline-confirmed' && !confirmed) { confirmed = true; continue }
      if (!['--profile', '--workspace', '--backend', '--repo'].includes(arg) || values.has(arg) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('参数无效或重复')
      values.set(arg, args[++i])
    }
    const profile = values.get('--profile') || ''
    const workspace = values.get('--workspace') || ''
    const backend = values.get('--backend') || ''
    const repo = values.get('--repo') || ''
    if (!confirmed) throw new Error('必须明确传入 --offline-confirmed：请先关掉所有仍在写旧库的窗口，再重试')
    if (!isAbsolute(profile) || !isAbsolute(workspace) || !repo.trim() || !['github', 'gitlab', 'markdown'].includes(backend)) throw new Error('profile、工作区、后端或仓库身份无效：profile 与工作区必须是绝对路径，backend 只能是 github/gitlab/markdown')
    const samePath = (a: string, b: string): boolean => process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b)
    const currentProfile = process.env.DSH_PROFILE_DIR || ''
    if (currentProfile) {
      if (!isAbsolute(currentProfile) || !samePath(profile, currentProfile)) {
        throw new Error('指定的 --profile 与环境变量 DSH_PROFILE_DIR 不一致，拒绝迁移以免写错 profile：--profile=' + resolve(profile) + '，DSH_PROFILE_DIR=' + (isAbsolute(currentProfile) ? resolve(currentProfile) : '（不是绝对路径：' + currentProfile + '）') + '。请让 --profile 与 DSH_PROFILE_DIR 写成同一个绝对路径，或先去掉其中一个再重试')
      }
    } else {
      // 未预置 DSH_PROFILE_DIR 时由本命令自己设好内部路径，省去先在 shell 里设变量这一步。
      process.env.DSH_PROFILE_DIR = resolve(profile)
    }
    const sourceTree = fs.existsSync(new URL('../src/workspace-snapshot/runtime/paths.ts', import.meta.url))
    const pathsModule = sourceTree ? '../src/workspace-snapshot/runtime/paths.js' : '../workspace-snapshot/runtime/paths.js'
    const { defaultSnapshotDbPath, legacySnapshotDbPath, resolveSnapshotWorkspaceRoot } = await import(pathsModule)
    const root = resolveSnapshotWorkspaceRoot(workspace)
    const typedBackend = backend as 'github' | 'gitlab' | 'markdown'
    const sourcePath = legacySnapshotDbPath(root, typedBackend)
    const targetPath = defaultSnapshotDbPath(root, typedBackend, repo)
    ensurePlainDirectory(dirname(targetPath))
    // 脚本直接由 Node 运行；动态加载避免把快照树的 Node 类型声明带入脚本编译单元。
    const migrationModule = sourceTree ? '../src/workspace-snapshot/runtime/migrate-legacy.js' : '../workspace-snapshot/runtime/migrate-legacy.js'
    const { migrateLegacySnapshot } = await import(migrationModule)
    const result = migrateLegacySnapshot({ sourcePath, targetPath, identity: { workspaceRoot: root, backend: typedBackend, repoIdentity: repo }, offlineConfirmed: true })
    process.stdout.write(JSON.stringify(result) + '\n')
    if (result.status === 'deferred') process.exitCode = 1
  }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n' + usage + '\n')
  process.exitCode = 1
}
