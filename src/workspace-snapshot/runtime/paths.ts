// runtime/paths.ts —— 工作区根的归一与默认库路径。
//
// 工作区根规则来自 #1841 的 ADR：从给定目录向上最多 64 层找 docs/agents/workspace.yaml，
// 第一个命中的目录就是根；一路到顶都没有，就把给定目录自己当根。宿主侧的实现是
// src/host/workspaceKey.ts:224-267 的 resolveWorkspaceRoot（异步、走文件服务）。
//
// 同步认根由共享路径模块提供，快照与其他私有存储使用同一套规则，不依赖宿主层。
import { join, resolve } from './node-builtins.js'
import type { SnapshotBackend } from '../model/types.js'
import { profileStorageRoot, storageIdentity, storageWorkspaceIdentity, storageWorkspaceRoot } from '../../shared/profile-storage.js'

/** 工作区标记文件。与 src/shared/config-store/src/workspace.ts:29 的常量同一含义。 */
export { WORKSPACE_MARKER_REL, WORKSPACE_ROOT_MAX_DEPTH } from '../../shared/profile-storage.js'

/** 快照缓存目录名（工作区根下）。 */
export const SNAPSHOT_CACHE_DIR = '.dsh-mattskillsdeck-cache'

/**
 * 把任意目录归一到工作区根。传相对路径时按进程当前目录展开；不解析符号链接——
 * 同一路径字符串在不同机器上是否指向同一处，由使用者保证。
 */
export function resolveSnapshotWorkspaceRoot(startDir: string): string {
  return storageWorkspaceRoot(startDir)
}

/** 旧路径只供兼容迁移读取，不能作为新库的落点。 */
export function legacySnapshotDbPath(workspaceRoot: string, backend: SnapshotBackend): string {
  return join(resolve(workspaceRoot), SNAPSHOT_CACHE_DIR, 'snapshot', `${backend}.sqlite`)
}

/** 默认库按 profile、工作区、后端与仓库身份隔离；缺少 profile 时明确失败。 */
export function defaultSnapshotDbPath(workspaceRoot: string, backend: SnapshotBackend, repoIdentity: string): string {
  const profile = profileStorageRoot()
  if (!profile) throw new Error('无法打开快照库：缺少有效的 DSH_PROFILE_DIR')
  const key = storageIdentity([storageWorkspaceIdentity(workspaceRoot), backend, repoIdentity])
  return join(profile, 'snapshots', key, `${backend}.sqlite`)
}
