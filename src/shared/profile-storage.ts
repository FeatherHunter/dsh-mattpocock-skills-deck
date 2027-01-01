// 插件私有运行数据只落在当前 DSH profile；缺少可信的绝对路径时不猜工作目录。
// 例外登记：用户亲手选的后端与布局偏好（src/host/choiceStore.ts 的 choices.json）是用户偏好，
// 不是按 profile 分开的运行期缓存，刻意保留在用户主目录下跨 profile 全局存放，不迁入 profile。
// 工作区里的数据（Markdown 票据、配置文件）仍由宿主文件服务读写，不经这里的直写接口。
declare const process: {
  env?: Record<string, string | undefined>
  platform?: string
  getBuiltinModule(id: string): any
} | undefined

/** 返回当前 profile 下的插件目录；无 profile 或路径不是绝对路径时返回空值。 */
export function profileStorageRoot(): string | null {
  if (typeof process === 'undefined' || !process || !process.env) return null
  const profile = process.env.DSH_PROFILE_DIR
  if (typeof profile !== 'string' || !profile.trim()) return null
  const path = process.getBuiltinModule('node:path')
  if (!path.isAbsolute(profile)) return null
  return path.join(path.normalize(profile), 'dsh-mattpocock-skills-deck')
}

/** 插件私有运行缓存的根目录：只从当前 profile 派生，缺少可信绝对路径时返回空值。 */
export function profileRuntimeRoot(): string | null {
  const root = profileStorageRoot()
  if (!root) return null
  if (typeof process === 'undefined' || !process) throw new Error('无法获取插件存储所需的运行环境')
  const path = process.getBuiltinModule('node:path')
  return path.join(root, 'runtime')
}

export interface OwnedRuntimeFileSystem {
  resolvePath(path: string): string
  exists(path: string): Promise<boolean>
  readText(path: string): Promise<string>
  writeText(path: string, text: string): Promise<void>
  mkdir(path: string): Promise<void>
}

type OwnedRuntimeFilePort = {
  mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
  readFile(path: string, encoding: string): Promise<unknown>
  writeFile(path: string, data: string, options?: { encoding: string; flag: string }): Promise<unknown>
  rename(from: string, to: string): Promise<unknown>
  unlink(path: string): Promise<unknown>
  access(path: string): Promise<unknown>
  open(path: string, flags: string): Promise<{ sync(): Promise<void>; close(): Promise<void> }>
  lstat(path: string): Promise<{ isSymbolicLink(): boolean; isDirectory(): boolean }>
  realpath(path: string): Promise<string>
}

function ownedRuntimePort(): OwnedRuntimeFilePort {
  if (typeof process === 'undefined' || !process) throw new Error('无法获取插件存储所需的运行环境')
  return process.getBuiltinModule('node:fs/promises') as OwnedRuntimeFilePort
}

function ownedRuntimePathModule(): { isAbsolute(path: string): boolean; join(...parts: string[]): string; resolve(path: string, ...rest: string[]): string; dirname(path: string): string; sep: string; relative(from: string, to: string): string } {
  if (typeof process === 'undefined' || !process) throw new Error('无法获取插件存储所需的运行环境')
  return process.getBuiltinModule('node:path')
}

/** 私有直写只放行这几棵子树（相对插件私有根）：快照库目录与插件根本身都不在内。 */
export const OWNED_RUNTIME_ALLOWED_DIRS = ['runtime', 'deck-plans'] as const

/**
 * 插件自有运行状态的窄文件接口：只读写当前 profile 的 runtime 目录，路径逃逸直接拒绝。
 * 宿主文件服务的写策略只管工作区，profile 通常不在允许范围内，所以私有缓存不经它落盘。
 * 工作区里的数据（Markdown 票据、配置文件）仍由调用方走宿主文件服务，不经这一口。
 */
export function createOwnedRuntimeFileSystem(): OwnedRuntimeFileSystem {
  const port = ownedRuntimePort()
  const path = ownedRuntimePathModule()
  function root(): string {
    const value = profileRuntimeRoot()
    if (!value) throw new Error('无法访问插件私有运行缓存：缺少有效的 DSH_PROFILE_DIR')
    return value
  }
  function foldCase(p: string): string {
    return (typeof process !== 'undefined' && process && (process as { platform?: string }).platform === 'win32' ? p.toLowerCase() : p)
  }
  async function syncDir(dir: string): Promise<void> {
    let handle: { sync(): Promise<void>; close(): Promise<void> } | undefined
    try {
      handle = await port.open(dir, 'r')
      try { await handle.sync() } catch { /* Windows 对目录句柄 fsync 可能 EPERM：文件本身的同步仍是主要保证。 */ }
    } catch { /* 目录同步在部分平台不可用；文件本身的同步仍是主要保证。 */ }
    finally { if (handle) { try { await handle.close() } catch { /* 关闭失败不改变已落盘的事实。 */ } } }
  }
  /** 逐层校验已存在祖先不是符号链接，并把已存在部分与真实路径比对（junction 也在内）。 */
  async function assertPlainAncestors(resolved: string, pluginRoot: string): Promise<void> {
    const foldedRoot = foldCase(pluginRoot)
    let current = resolved
    for (;;) {
      let stat: { isSymbolicLink(): boolean; isDirectory(): boolean } | undefined
      try { stat = await port.lstat(current) } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') {
          const parent = path.dirname(current)
          if (parent === current) return
          current = parent
          continue
        }
        throw error
      }
      if (stat.isSymbolicLink()) throw new Error('私有缓存路径包含符号链接或 junction，拒绝访问：' + current)
      // 已存在祖先的真实路径必须仍在插件私有根内（防 junction 指向围栏外）。
      let real = ''
      try { real = await port.realpath(current) } catch { real = current }
      const foldedReal = foldCase(path.resolve(real))
      const foldedCurrent = foldCase(path.resolve(current))
      if (foldedReal !== foldedCurrent && !foldedReal.startsWith(foldedRoot)) throw new Error('私有缓存路径的真实位置在插件私有目录之外，拒绝访问：' + current)
      return
    }
  }
  function checked(candidate: string): string {
    // 空路径没有可写的对象：直接拒绝，绝不把它当成根目录（层间约定：空串是「没有目录」）。
    if (typeof candidate !== 'string' || !candidate.trim()) throw new Error('私有缓存路径不能为空')
    const rootValue = root()
    const pluginRoot = path.resolve(profileStorageRoot() || rootValue)
    const raw = candidate
    const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(pluginRoot, raw)
    // 收窄围栏：只允许 runtime/ 与 deck-plans/ 两棵子树；快照目录、插件根本身、工作区路径全拒绝。
    const rel = foldCase(path.relative(pluginRoot, resolved)).replace(/\\/g, '/')
    const top = rel.split('/')[0]
    const allowed = (OWNED_RUNTIME_ALLOWED_DIRS as readonly string[]).indexOf(top) >= 0
    if (rel.startsWith('..') || !allowed) throw new Error('拒绝访问当前 profile 私有目录之外的路径')
    return resolved
  }
  return {
    resolvePath(candidate: string): string {
      return checked(candidate)
    },
    async exists(candidate: string): Promise<boolean> {
      try {
        await port.access(checked(candidate))
        return true
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') return false
        throw error
      }
    },
    async readText(candidate: string): Promise<string> {
      const target = checked(candidate)
      await assertPlainAncestors(path.dirname(target), path.resolve(profileStorageRoot() || root()))
      return String(await port.readFile(target, 'utf8'))
    },
    async writeText(candidate: string, text: string): Promise<void> {
      const target = checked(candidate)
      const pluginRoot = path.resolve(profileStorageRoot() || root())
      const crypto = (typeof process !== 'undefined' && process) ? process.getBuiltinModule('node:crypto') : null
      const tag = crypto && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(Date.now()) + '-' + String(Math.random()).slice(2)
      const temporary = target + '.' + tag + '.tmp'
      await port.mkdir(path.dirname(target), { recursive: true })
      await assertPlainAncestors(path.dirname(target), pluginRoot)
      try {
        await port.writeFile(temporary, String(text), { encoding: 'utf8', flag: 'wx' })
        // Windows 上对只读句柄 fsync 必然 EPERM（实测 r 失败、r+ 成功）：直接开可写句柄同步，仍失败才算落盘失败。
        let handle: { sync(): Promise<void>; close(): Promise<void> } | undefined
        try {
          handle = await port.open(temporary, 'r+')
          await handle.sync()
        } finally { if (handle) { try { await handle.close() } catch { /* 关闭失败不改变已写入的事实。 */ } } }
        await port.rename(temporary, target)
        await syncDir(path.dirname(target))
      } catch (error) {
        try { await port.unlink(temporary) } catch { /* 临时文件清理失败不改变原始写入错误。 */ }
        throw error
      }
    },
    async mkdir(candidate: string): Promise<void> {
      const target = checked(candidate)
      await port.mkdir(target, { recursive: true })
      await assertPlainAncestors(target, path.resolve(profileStorageRoot() || root()))
    },
  }
}

/** 对身份使用完整 SHA-256，避免不同工作区或仓库因短散列碰撞共享文件。 */
export function storageIdentity(parts: string[]): string {
  if (typeof process === 'undefined' || !process) throw new Error('无法获取插件存储所需的运行环境')
  const crypto = process.getBuiltinModule('node:crypto')
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export const WORKSPACE_MARKER_REL = 'docs/agents/workspace.yaml'
export const WORKSPACE_ROOT_MAX_DEPTH = 64

/** 按工作区标记向上找根；没有标记时使用传入目录。 */
export function storageWorkspaceRoot(root: string): string {
  if (typeof process === 'undefined' || !process) throw new Error('无法获取插件存储所需的运行环境')
  const path = process.getBuiltinModule('node:path')
  const fs = process.getBuiltinModule('node:fs')
  const start = path.resolve(root)
  let current = start
  for (let depth = 0; depth < WORKSPACE_ROOT_MAX_DEPTH; depth += 1) {
    if (fs.existsSync(path.join(current, WORKSPACE_MARKER_REL))) return current
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return start
}

/** 统一 Windows 路径的大小写，避免同一工作区因大小写不同被分成两份。 */
export function storageWorkspaceIdentity(root: string): string {
  const normalized = storageWorkspaceRoot(root).replace(/\\/g, '/')
  return typeof process !== 'undefined' && process?.platform === 'win32' ? normalized.toLowerCase() : normalized
}
