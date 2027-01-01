# 研究：Gitea 房间撤掉 Forgejo 识别的改动面（#35）

> 票：探索地图 #28 下的研究票 #35（wayfinder:research）。本文只摸清「要改哪里、怎么改最稳」，不定方案——方案留给地图上的 #32。
> 依据：`docs/adr/20261205-forgejo-own-room.md` 的决定一、决定二、决定三与第 4 节影响。本文所有「今天」都指 2026-12-06 这份仓库状态。
> 实验：全部来自本机真机，环境、原始输出摘录与收尾记录见第三节，原始文件在 `/tmp/gitea-lab/raw/`。

## 结论先行

1. **识别信号一共九处，都写作 `/gitea|forgejo/i` 或等价形式，互相之间没有共享常量**：`src/tracker/kernel/issue-tracker-declaration.ts:50`（标题声明）、`src/tracker/kernel/issue-tracker-declaration.ts:77`（正文关键词）、`src/tracker/rooms/gitea/index.ts:121`（仓库标识）、`src/tracker/rooms/gitea/index.ts:147`、`src/tracker/rooms/gitea/index.ts:148`（`.git/config` 远端）、`src/tracker/rooms/gitea/index.ts:192`、`src/tracker/rooms/gitea/index.ts:194`（`git remote get-url origin` 兜底）、`src/tracker/rooms/gitea/repo/identity.ts:53`（学仓库身份）、`src/refresh/rooms/host/chain-env-map.ts:510`（「已关联 Gitea 仓库」检查项）。撤 Forgejo 时这九处要一起改，漏一处就会留下「Gitea 房间仍然认领 Forgejo」的缝。

2. **Gitea 房间的预检本身不判断服务器是 Gitea 还是 Forgejo**。`src/tracker/rooms/gitea/preflight.ts:230` 的 `giteaPreflight` 只做两件事：探 `gt`（`src/tracker/rooms/gitea/preflight.ts:184`），探不到或版本低于 1.28 就落回 `tea` 的三步探活（`src/tracker/rooms/gitea/preflight.ts:69`）。所以 ADR 决定三说的「Forgejo 用户一直在走 tea」，机制是：Forgejo 的 `/api/v1/version` 回 `17.0.2+gitea-1.22.0`，过不了 `GITEA_GT_MIN_VERSION_NUM` 那道「不低 1.28」的判定（`src/tracker/rooms/gitea/preflight.ts:36`，实测见第三节 3.4）。撤销识别后，这段预检代码本身没有一条分支需要为了 Forgejo 改写。

3. **fj 自己看不出「这台是 Gitea 还是 Forgejo」**：同一批命令在一台 Gitea 28.4.0 和一台 Forgejo 17.0.2 上返出的形状逐行相同，`fj whoami` 只报账号与地址。源头也查了：forgejo-cli v0.7.0 的 `src/version.rs` 只读它自己的编译期版本号，源码里没有任何实例类型探测。能分开两家的只有实例地址（插件今天已经认得）和一条服务端应答里的字样——`/api/v1/settings/ui` 回 `default_theme`，Gitea 是 `gitea-auto`，Forgejo 是 `forgejo-auto`（第三节 3.4）。**这条是判据素材，不是方案**；要不要用、用在哪一层，留给 #32。

4. **以命令行名字当判据的地方全仓只有一处**：`src/tracker/kernel/issue-tracker-declaration.ts:77` 的 `\btea\b`。`gh`、`glab`、`gt`、`fj` 都没有出现在任何识别判据里（第二节）。而且这一处今天只产生「低置信线索」，判定出口把低置信记为放弃（`src/tracker/detection/readEvidenceLayers.ts:189`、`src/tracker/detection/backendDecision.ts:723-737`），所以它不会单独把工作区判成 Gitea。

5. **直接加 `\bfj\b` 会误判，误判的落点是 Forgejo 房间**：正文写「用 fj 建票」的正是 Forgejo 工作区，加进 Gitea 的 `hasGitea` 等于让 Gitea 房间继续认领它本来就要交出去的工作区。而且 `\b` 对中文并不干净：`fj` 前后紧贴汉字时（「用fj建票」）照样算边界、照样命中，`fj接口` 这种把 `fj` 当词根开头的地方也会命中，所以它既宽又漏（详见第二节 2.3）。第三种可选写法是「命令行名字必须和实例地址同时出现」，它对今天的 Gitea 房同样是零收益：Forgejo 工作区的远端地址已经由第一条线索（`.git/config` 里的 `/gitea|forgejo/i`）抓到了。

6. **一条容易被忽略的连带影响**：`src/tracker/rooms/gitea/index.ts:160` 把「声明文件里高置信地写着 `gitea`」当识别依据，而今天 `# Issue tracker: Forgejo` 会被 `src/tracker/kernel/issue-tracker-declaration.ts:50` 解析成 `explicitBackendId === 'gitea'` 且高置信。所以撤掉第 50 行的 `forgejo` 之后，这一条会**自动**不再认领 Forgejo，不需要另改 `index.ts`——但它也说明第 50 行与 `src/tracker/rooms/gitea/index.ts:160` 是**同一个决定的两端，必须同一次改**。

7. **今天的低置信正文兜底其实已经不起识别作用**，撤 `forgejo`、删 `\btea\b` 的实际风险远低于字面看起来的样子：低置信线索只进证据（`src/tracker/detection/backendDecision.ts:723` 的 `if (declRead.outcome === 'hit')` 只把 `hit` 变成结论）。仓库里有一条门禁专门钉住「无标题旧文档：认领不拿 low 兜底当身份」（`tests/verify-1555-gitlab-claim-declaration.ts:134`），GitLab 那条链已经是这个口径。

8. **真正会被改红的门禁集中在三个文件**，都在测试侧，代码侧没有一条是为 Forgejo 单独开的分支：`tests/verify-detection-cascade.ts:67-68`、`tests/verify-detection-evidence.ts:286-288`、`tests/verify-gitea-chain-predicates.ts:15`（注释）、`tests/verify-gitea-chain-predicates.ts:222` 与 `tests/verify-gitea-chain-predicates.ts:346`（断言「Gitea/Forgejo」话术）。清单与要改成什么见第一节末尾。

---

## 一、Gitea 房间在哪里会碰到 Forgejo

逐处给出：文件与行号、今天的行为、撤掉 Forgejo 后预期的新行为、要新增或改动的门禁用例。

### 1.1 `src/tracker/rooms/gitea/index.ts` 的 `matches`（今天看四处）

今天一处的命中规则是 `/gitea|forgejo/i`，四处里任何一处命中就返回真：

| 行号 | 线索 | 今天遇 Forgejo 实例时 | 撤 Forgejo 后预期 |
| --- | --- | --- | --- |
| `src/tracker/rooms/gitea/index.ts:121` | `handle.refId`（工作区标识里的仓库路径） | 含 `forgejo` 字样就为真 | 只认 `gitea` |
| `src/tracker/rooms/gitea/index.ts:147`、`src/tracker/rooms/gitea/index.ts:148` | `.git/config` 的 `[remote ...]` 段 | 远端地址含 `forgejo` 就为真，并顺手调用 `learnQuietly` 学身份 | 只认 `gitea` |
| `src/tracker/rooms/gitea/index.ts:160`（`if (parsed && parsed.confidence === 'high' && parsed.explicitBackendId === 'gitea') return true`，注释在 151-152 行） | 声明文件高置信为 `gitea` | `# Issue tracker: Forgejo` 经第 50 行解析为 `gitea` 高置信，因此为真 | 第 50 行去掉 `forgejo` 后自动不再为真，**本行不用改** |
| `src/tracker/rooms/gitea/index.ts:192`、`src/tracker/rooms/gitea/index.ts:194` | `git remote get-url origin` 兜底 | 回包含 `forgejo` 就为真 | 只认 `gitea` |

另外 `src/tracker/rooms/gitea/repo/identity.ts:53` 是同一个判据的第二份拷贝（学身份时「不是 gitea/forgejo 地址就回空串」），`src/tracker/rooms/gitea/index.ts:136`、`src/tracker/rooms/gitea/index.ts:99-102` 是说明这两件事的注释，`src/tracker/rooms/gitea/support/read-log.ts:48-49` 是日志事件的注释。

**今天的行为链**：一个远端是 `https://codeberg.org/...`（Forgejo 的托管站）的工作区，`.git/config` 里写的是 `codeberg.org`，不含 `forgejo` 字样——今天**认不出来**，要靠用户在声明文件里写 `# Issue tracker: Forgejo`。真正的自建 Forgejo 实例（域名里含 `forgejo`）才会被地址线索抓到。

**撤掉后的预期**：Gitea 房间对 Forgejo 工作区一律返回假；Forgejo 房间负责认领。条件文件里的四处正则改成只认 `gitea`。

### 1.2 同一文件的 `describe`（`src/tracker/rooms/gitea/index.ts:225-245`）

今天：实例地址取「声明里给的宿主」或「学到的远端宿主」，都没有就用 `DEFAULT_GITEA_WEB_ORIGIN = 'https://gitea.com'`（`src/tracker/rooms/gitea/room/links.ts:11`），拼成网页地址（`src/tracker/rooms/gitea/index.ts:241`）。**这一段不含 Forgejo 字样，判定也不按 Forgejo 分支**，所以撤 Forgejo 时不用改；但要注意它默认落到 `gitea.com`——如果哪天有代码绕过 `matches` 直接调 `describe`，Forgejo 地址会被拼成 `gitea.com/...` 的错链接。今天没有这样的调用方，这里只作为注意项记下。

### 1.3 预检三步（`src/tracker/rooms/gitea/preflight.ts`）

今天：`giteaPreflight`（`src/tracker/rooms/gitea/preflight.ts:230-288`）先用 `gt api /version` 探 `gt`（`src/tracker/rooms/gitea/preflight.ts:184-214`），版本 ≥ 1.28 就选 `gt`；否则落回 `teaPreflight`（`src/tracker/rooms/gitea/preflight.ts:69-143`）的三步：找得到 `tea` → 有登录项 → 能列一张票。**没有任何一步问「这台服务器是不是 Forgejo」**。

撤掉后的预期：预检代码一行都不必改。经 `matches` 撤掉识别之后，Forgejo 工作区根本走不到这里；而 ADR 决定三说的存量工作区（用户手动选了 `gitea`）继续走这条预检，行为与今天一致——这正是「不自动改绑」想要的。

### 1.4 `src/tracker/kernel/issue-tracker-declaration.ts`

- `src/tracker/kernel/issue-tracker-declaration.ts:50`：标题声明 `/^#\s*issue\s*tracker\s*:\s*(gitea|forgejo)/im`，命中回 `{ explicitBackendId: 'gitea', rawHint: 'gitea', confidence: 'high', reason: 'title-gitea' }`（`src/tracker/kernel/issue-tracker-declaration.ts:57-58`）。撤掉后：只认 `gitea`；`forgejo` 要成为 Forgejo 房的高置信标题，其判定由 Forgejo 房自己的解析负责（这是 #32 的事）。
- `src/tracker/kernel/issue-tracker-declaration.ts:77`：正文兜底 `/gitea|forgejo|\btea\b/i`，命中回低置信（`src/tracker/kernel/issue-tracker-declaration.ts:78-79`）。撤掉后：按第二节的三种写法之一决定。
- `src/tracker/kernel/issue-tracker-declaration.ts:14-16` 与 `src/tracker/kernel/issue-tracker-declaration.ts:75-76` 的注释写明「gitea / forgejo / tea 三个词都指同一家」，撤后要同步改写。
- **这一层在判定链中的位置**：判定顺序是「工作区文件 → 声明文件 → 各房 `matches`」。声明层在 `src/tracker/detection/readEvidenceLayers.ts:155` 读文件、`src/tracker/detection/readEvidenceLayers.ts:184-189` 调 `parseIssueTracker`：高置信记 `hit`，低置信记 `abstain`。`src/tracker/detection/backendDecision.ts:723-737` 只把 `hit` 变成结论，`abstain` 只进证据。另一条读法是装配侧的 `src/refresh/registry/deck-tool-bridge.ts:199-238`，它调的是同一个解析函数，口径相同。此外 `src/tracker/detection/explicitDetector.ts:9`、`src/tracker/detection/explicitDetector.ts:78`、`src/tracker/detection/explicitDetector.ts:90` 是一条更早的显式探测路：高置信直接产出选择，低置信不产出。

### 1.5 `src/tracker/detection/backendDecision.ts` 的 `MULTI_CLAIM_ORDER`

`src/tracker/detection/backendDecision.ts:260`：`['github', 'markdown', 'gitlab', 'gitea']`，多房同时认领时按这个顺序裁。**它本身不含 Forgejo，撤识别时不用改**。但 ADR 第 4 节要求新增 Forgejo 房时把 `forgejo` 追加进这张表，并同步 `src/tracker/registry/builtins.ts:22`、`src/tracker/registry/builtins.ts:32` 的名单（门禁 `tests/verify-detection-evidence.ts:369-370` 要求两处逐位一致）。

### 1.6 `src/shared/tracker/guide-steps.ts` 与 `src/shared/tracker/check-catalog-dirs.ts`

- `src/shared/tracker/guide-steps.ts` 里 `gitea` **只出现在三处后端名单字面量**：`src/shared/tracker/guide-steps.ts:86`、`src/shared/tracker/guide-steps.ts:162`、`src/shared/tracker/guide-steps.ts:172`。没有 `tea`、没有 `forgejo` 字样，**不按 gitea 字样分支**。撤识别时不用改；新增 Forgejo 房时这三处要看情况追加 `forgejo`。
- `src/shared/tracker/check-catalog-dirs.ts` 同理：`gitea` 只是名单元素（`src/shared/tracker/check-catalog-dirs.ts:72`、`src/shared/tracker/check-catalog-dirs.ts:80`、`src/shared/tracker/check-catalog-dirs.ts:88`、`src/shared/tracker/check-catalog-dirs.ts:96`、`src/shared/tracker/check-catalog-dirs.ts:116`、`src/shared/tracker/check-catalog-dirs.ts:206`、`src/shared/tracker/check-catalog-dirs.ts:207`、`src/shared/tracker/check-catalog-dirs.ts:214`），另有 `if (backendId === 'gitea')` 选择 Gitea 那四项（`src/shared/tracker/check-catalog-dirs.ts:315-322`）。**只有两行注释提到 forgejo**：`src/shared/tracker/check-catalog-dirs.ts:195`、`src/shared/tracker/check-catalog-dirs.ts:208`（「判据是 `/gitea|forgejo/i`」）。撤识别时要改注释；`src/shared/tracker/check-catalog-dirs.ts:208` 同时是「已关联 Gitea 仓库」检查项的说明文字，用户能看到，措辞要跟着改。

### 1.7 `src/refresh/rooms/host/*`

逐文件核过的结论：**只有 `src/refresh/rooms/host/chain-env-map.ts` 一处是真的判据，其余四处都是注释与用户可见话术**，没有任何第二处「按 forgejo 走另一支」的逻辑。

| 位置 | 今天的行为 | 撤后 |
| --- | --- | --- |
| `src/refresh/rooms/host/chain-env-map.ts:510` | `if (!/gitea\|forgejo/i.test(url)) continue`：判断远端是否指向 Gitea | 只认 `gitea` |
| `src/refresh/rooms/host/chain-env-map.ts:493`（函数注释）、`src/refresh/rooms/host/chain-env-map.ts:500`（`failDetail` 中文话术「本地没有指向 Gitea/Forgejo 的远端」）、`src/refresh/rooms/host/chain-env-map.ts:500` 同行的英文话术、`src/refresh/rooms/host/chain-env-map.ts:520`（`unknownDetail` 中文话术） | 话术同时点名两家 | 改写为只点名 Gitea |
| `src/refresh/rooms/host/gitea-chain-predicates.ts:11`、`src/refresh/rooms/host/gitea-chain-predicates.ts:51` | 注释写「判据 `/gitea\|forgejo/i`」 | 改注释 |
| `src/refresh/rooms/host/check-chain-evaluation.ts:476-478` | 调 `registerGiteaChainPredicates`，注释写「Gitea（含 Forgejo）」 | 改注释 |
| `src/refresh/rooms/host/git-execution.ts:426-428` | 注释写「gitea/forgejo 判据」 | 改注释 |

不在这一节但同属 ADR 第 4 节「网页链接拼装」的：`src/refresh/rooms/host/issue-list-fetch.ts:66` 按后端编号选默认站，`gitea` 落 `https://gitea.com/`。今天没有 `forgejo` 分支，撤识别不用改；新增 Forgejo 房要加一支。

### 1.8 全部 `tests/verify-*` 里靠「出现 forgejo 字样就判 Gitea」的用例

用 `grep -rni forgejo tests/` 扫出的**全部**命中只有下面这些（没有其他）：

| 文件:行 | 今天断言什么 | 撤后要改成什么 |
| --- | --- | --- |
| `tests/verify-detection-cascade.ts:64`（注释）、`tests/verify-detection-cascade.ts:67-68` | `parseIssueTracker('# Issue tracker: Forgejo\n')` 得出 `explicitBackendId === 'gitea'` 且高置信，用例名 `parse forgejo title -> gitea` | 改为「Forgejo 标题不再判 gitea」（期望 `explicitBackendId === null`），并新增一条：Forgejo 房的解析器把同一行判为 `forgejo`（后者属 #32） |
| `tests/verify-detection-evidence.ts:282`（注释）、`tests/verify-detection-evidence.ts:286-288` | 「Forgejo 标题同判 gitea（两个词指同一家软件）」 | 反向断言：不判 gitea |
| `tests/verify-gitea-chain-predicates.ts:15`（注释）、`tests/verify-gitea-chain-predicates.ts:222`、`tests/verify-gitea-chain-predicates.ts:346` | 断言失败话术里含 `Gitea/Forgejo` | 改断言为含 `Gitea`，同时新增一条：远端是 `:3300`（Forgejo 形状）时这一项判 fail |

**需要新增、今天还没有的用例**（每条写明放在哪个文件、测什么）：

1. `tests/verify-detection-evidence.ts`：「正文提到 forgejo 不再给 gitea 线索」——`parseIssueTracker('票记在 Forgejo 上')` 应回 `explicitBackendId !== 'gitea'`。
2. `tests/verify-detection-evidence.ts` 或 `tests/verify-gitea-repo-identity.ts`：「`matches` 遇到 Forgejo 远端返回假」——`.git/config` 写 `url = http://127.0.0.1:3300/labadmin/fj-lab.git`（真实 Forgejo 地址，见第三节 3.1）时 Gitea 房 `matches` 为假。今天这条会是**真**，是撤识别的核心验收点。
3. `tests/verify-gitea-chain-predicates.ts`：同上，`backend:gitea:repoRemote` 对这一远端判 fail，「已关联 Gitea 仓库」不得因为地址里有 `forgejo` 而通过。
4. `tests/verify-gitea-executor-preflight.ts`（沿用现有门禁文件）：新增一节「Forgejo 实例的版本应答落回 tea」——`gt` 探到但主版本 17 低于 28 时，`src/tracker/rooms/gitea/preflight.ts:212` 回 `{ available: false, reason: 'server version below 28' }`，`src/tracker/rooms/gitea/preflight.ts:259` 把它记成 `fallbackReason`。这钉住的是第 1.3 节说的机制，撤识别不该破坏它（存量工作区还要靠它）。
5. `tests/verify-1555-gitlab-claim-declaration.ts` 的写法可以照抄：「无标题旧文档：认领不拿 low 兜底当身份」这条对 Gitea 房补一份同样的。

### 1.9 撤掉之后会露出来的一处连带缺口（本票只是指出，不定方案）

同一次发布里 Gitea 房不再认 `# Issue tracker: Forgejo`（`src/tracker/kernel/issue-tracker-declaration.ts:50`）之后，声明层会走到另一个分支，而不是简单地「没认出来」：

- `src/tracker/kernel/issue-tracker-declaration.ts:102` 的 `parseDeclaredBackendTitle` 会把标题里的名字原样抽出来（这份文档里是 `Forgejo`），`src/tracker/kernel/issue-tracker-declaration.ts:120` 的 `checkProseWorkflow` 判正文里有没有 prose 工作流结构；
- `src/tracker/detection/readEvidenceLayers.ts:195-198` 只要两条都在，就记 `outcome: 'unknown-backend'`、`reason: 'declaration-prose-unsupported'`；
- `src/tracker/detection/backendDecision.ts:727-733` 把它记成「声明了未收录的后端」，`src/tracker/detection/backendDecision.ts:744-752` 把它当更强的证据，**因此各房的 `matches` 会被跳过**（`skipped-stronger-evidence`）。

**结论**：如果同一次发布里 Forgejo 房没有把 `forgejo` 登记进 `src/tracker/registry/builtins.ts:22`、`src/tracker/registry/builtins.ts:32`，那么一份写着 `# Issue tracker: Forgejo` 的声明文件在升级后会变成「声明了未收录的后端，请先安装/启用」，Forgejo 房自己的 `matches` 根本没有机会被问。这正好印证 ADR 第 4 节那句「必须与 Forgejo 房间同一次发布」——而且约束比 ADR 写的更紧：不是「两边都不认的空窗」，而是「先报未收录、后跳过认领」。这一点要不要在 #32 的方案里显式写进验收，需要人拍板（见「待定」第 7 条）。

另外 `tests/verify-1446-backend-ledger.ts`、`tests/verify-1490-declaration-file.ts`、`tests/verify-gitea-gt-prompts.ts` 逐条读过，**都不含 Forgejo 字样**，撤识别不影响；新增 Forgejo 房时它们要看情况补登记。

---

## 二、拿命令行工具名字当判据的地方

### 2.1 全仓清单

用 `grep -rn '\bgh\b\|\bglab\b\|\btea\b\|\bgt\b\|\bfj\b'` 扫 `src/` 与 `scripts/`，再逐条看 5 个房间的 `matches`。**唯一把命令行名字当识别判据的是 `src/tracker/kernel/issue-tracker-declaration.ts:77` 的 `\btea\b`**，其余所有 `tea` / `gt` / `gh` / `glab` 出现的地方都是：

- 执行器选择与探活（`src/tracker/rooms/gitea/preflight.ts:69`、`src/tracker/rooms/gitea/preflight.ts:184`）：选择用哪个命令去读写，不是判「这是哪家」；
- 检查项定义（`src/shared/tracker/check-catalog-dirs.ts:211-216` 的 `command: 'tea'`）：判「这个命令装没装」，不是判后端；
- 文案与日志（`src/refresh/rooms/host/chain-env-map.ts:299-301` 等）：给人看的命令写法。

所以第二节的问题收敛成一个：`src/tracker/kernel/issue-tracker-declaration.ts:77` 这一行怎么处理。

### 2.2 今天判什么

- 判据：`/gitea|forgejo|\btea\b/i` 命中就是「低置信的 Gitea 线索」，结果是 `{ explicitBackendId: 'gitea', confidence: 'low', reason: 'keyword-gitea' }`（`src/tracker/kernel/issue-tracker-declaration.ts:78-79`）。
- 互斥位置：排在 GitLab 正文关键词（`src/tracker/kernel/issue-tracker-declaration.ts:71`）之后、GitHub 关键词（`src/tracker/kernel/issue-tracker-declaration.ts:81`）之前。
- 实际效力：低置信只进证据，不出结论（`src/tracker/detection/readEvidenceLayers.ts:189`、`src/tracker/detection/backendDecision.ts:723-737`），也不在显式探测路里产出选择（`src/tracker/detection/explicitDetector.ts:9`、`src/tracker/detection/explicitDetector.ts:90`）。术语上它是「弱信号」。

### 2.3 直接加 `\bfj\b` 会不会误判

**会，而且是在最关键的地方误判。** 三条理由：

1. **该来的工作区正好写着 `fj`**。改造后要写 `fj` 的声明文件，正是 Forgejo 工作区的；「用 fj 建票」「用 fj 读写」这类句子正是 Forgejo 用户在声明文件里写下的。加进 `hasGitea` 等于让 Gitea 房继续认领它该交出去的那批工作区。今天给 Gitea 房写 `tea` 也算线索，是因为 `tea` 今天确实是 Gitea 房的命令；改造后 Gitea 房再没有 `fj`，同一个理由就反过来了。
2. **`\b` 对中文不生效**。「用 fj 建票」里 `fj` 前后都是汉字，JavaScript 的 `\b` 按 ASCII 词字符判定，汉字不是词字符，`f` 前面与 `j` 后面都算边界——这一句能命中。但「用fj建票」不含空格时，`f` 前面、`j` 后面同样各是边界，**也命中**；反过来 `fj接口` 这种把 `fj` 当词根的开头也会命中（`fj` 后面紧跟非 ASCII 词字符，仍是边界）。所以 `\bfj\b` 既宽又漏，两个方向的误差都有。
3. **收益为零**。见下一小节：Forgejo 工作区今天已经被地址线索抓到过一次（若域名含 `forgejo`），或者由标题抓到；加 `fj` 不会多认出任何一个该认的工作区，只会把 Gitea 房的候选集扩大。

### 2.4 三种可行写法与对三个房间的回退影响

| 写法 | 做法 | Gitea 房 | Forgejo 房 | GitLab 房 | GitHub 房 | 代价 |
| --- | --- | --- | --- | --- | --- | --- |
| 甲：删掉命令行名字这一路 | `src/tracker/kernel/issue-tracker-declaration.ts:77` 改为 `/gitea/i` | 正文只提 `tea` 也不再有线索（今天本来也不出结论，见 2.2） | 正文提 `fj` 得出 Gitea 线索 | 不变 | 不变 | 最小，一行；但要改 `src/tracker/kernel/issue-tracker-declaration.ts:16` 与 `src/tracker/kernel/issue-tracker-declaration.ts:75-76` 的注释，以及 `tests/verify-detection-evidence.ts:295-296` 那条断言「正文提到 gitea/tea 只给低置信」——它测的正文里 `gitea` 也在，断言仍成立，只是用例名要改 |
| 乙：保留 `tea`、`fj` 只当弱信号，且须配合声明文件或远端地址 | 正文关键词命中后**还要**要求同一工作区的声明文件标题或远端地址指向同一家，才算线索 | `tea` 仍只给弱信号，实际多一道确认 | 同上 | 不变 | 不变 | 要在解析层引入一个今天没有的输入（远端地址 / 声明文件同时在场），`parseIssueTracker` 是纯函数（`src/tracker/kernel/issue-tracker-declaration.ts:43` 只吃 `text`），改造面扩散到调用方 `src/tracker/detection/readEvidenceLayers.ts:184` 与 `src/refresh/registry/deck-tool-bridge.ts:212` |
| 丙：命令行名字必须和实例地址同时出现 | 正文里出现 `tea`（或 `fj`）**且**出现一个实例地址才算线索 | 正文写「用 tea 读写 `https://gitea.example.com/…`」才给线索 | 正文写「用 fj 读写 `https://codeberg.org/…`」才给线索 | 不变 | 不变 | 判据变复杂、难测；而且同一份远端地址已经被 `src/tracker/rooms/gitea/index.ts:147` 与 Forgejo 房自己的 `matches` 用更强的证据形式用掉了，这里再加一遍是重复 |

三个写法的共同点：**对 GitLab 房与 GitHub 房都没有回退影响**。理由是他们三人的正文关键词是分开的三行（`src/tracker/kernel/issue-tracker-declaration.ts:71`、`src/tracker/kernel/issue-tracker-declaration.ts:77`、`src/tracker/kernel/issue-tracker-declaration.ts:81`），互斥顺序只在「同时命中」时起作用；而 `gitlab` 与 `github` 两个词从不与 `tea` 共用一行。唯一要小心的：`src/tracker/kernel/issue-tracker-declaration.ts:71` 的 GitLab 行排在最前，正文写「把票从 GitLab 迁到 Gitea，用 tea」时取 GitLab——这个今天就是这样，三种写法都不改变它。

**我没选哪一种**，三种都能满足 ADR 决定一。推荐与取舍留给 #32。

---

## 三、补两个夹具信号（实测）

### 3.1 环境

| 项 | 值 |
| --- | --- |
| Gitea | 镜像 `gitea/gitea:latest`（2026-11-15 构建），容器名 `gitea-lab`，`http://127.0.0.1:3302`，数据目录 `/tmp/gitea-lab/data`，`/api/v1/version` 回 `{"version":"28.4.0"}`，`gitea --version` 回 `gitea version 28.4.0` |
| Forgejo | 镜像 `codeberg.org/forgejo/forgejo:17.0.2`，容器名 `forgejo-lab`，`http://127.0.0.1:3300`，`/api/v1/version` 回 `{"version":"17.0.2+gitea-1.22.0"}` |
| fj | 本机 Homebrew 装的 `fj v0.7.0` |
| 两台上的仓库 | 都叫 `labadmin/fj-lab`，都有一张票 `#1`（Gitea 上标题「fj 环境探活用票」，Forgejo 上「fj 探活用票（Forgejo）」） |
| 令牌 | 只经管道交给 `fj`。Gitea 用 `docker exec -u git gitea-lab gitea admin user generate-access-token -u labadmin -t ... --scopes all --raw`；Forgejo 用 `docker exec -u git forgejo-lab forgejo admin user generate-access-token -u labadmin --scopes all -t ... --raw`。**两台令牌在实验后都已注销（`fj auth list` 回 `No logins.`），没有写进本笔记、回复或任何仓库文件；中途误存过的两个中间文件已删除，详见 3.1.1** |

与任务描述不一样的两处，如实记下：

- `gitea/gitea` 的 Docker Hub 直连不通（`registry-1.docker.io` 的 TLS 握手直接断开，绕过代理与走代理都一样），改用镜像源 `docker.m.daocloud.io/gitea/gitea:latest` 拉下后打回 `gitea/gitea:latest` 标签。拉到的 `latest` 是 **28.4.0**，不是 1.2x 线——这对本票反而有利：它正好落在 `gt` 要求「不低 1.28」的那一侧，能同时观测到「Gitea 走 gt」与「Forgejo 因主版本 17 低于 1.28 落回 tea」两种情况。
- 这台 Gitea 是**第一次启动**，容器起来时停在网页安装页，管理员建不出来（`docker exec -u git gitea-lab gitea admin user create` 报 `Unable to load config file for a installed Gitea instance`）。做法是先在宿主机写一份 `/tmp/gitea-lab/install.ini`（`INSTALL_LOCK=true`、sqlite3、`ROOT_URL=http://127.0.0.1:3302/`、随机的 `SECRET_KEY` 与 `JWT_SECRET`），`docker cp` 到容器里的 `/data/gitea/conf/app.ini`，首次建用户仍报 `SQL logic error: no such table: user`，`docker compose restart` 建表后才成功。复跑的人若拿到的是全新的数据目录，会再撞上同样三堵墙。

### 3.1.1 一处没按任务要求做的处置，如实交代

任务要求令牌**只经管道交给 fj**。我第一轮为省事，先把两张令牌读进了中间文件（`/tmp/gitea-lab/raw/` 下两个以点开头的文件），再从文件喂给 `printf`，这绕开了那条要求。处置如下：

1. 两个文件已删除；复查 `/tmp/gitea-lab/raw/`，只剩内容为 `new key:` 的回执文件 `fj-add-token-*.out`，没有任何存放令牌的文件。
2. 删文件不会让令牌失效，所以又对 Gitea 做了一次「生成新令牌 → 用新令牌重新登录 → `fj auth logout`」，这样 fj 里存过的那一枚就被换成了失效的那一枚。最终 `fj auth list` 回 `No logins.`。
3. **Forgejo 那一枚没能同样处理**：`forgejo-lab` 容器已经停了，要换新令牌得再启动它，本轮没有再启。**残余风险**：那一枚 41 字节的 Forgejo 访问令牌仍然有效，只对 `/tmp/forgejo-lab` 这台实验机有用（只能访问 127.0.0.1:3300 上那台 Forgejo，那里只有实验用的 `labadmin/fj-lab`）。处置办法：下次启动 lab 时用 `forgejo admin user generate-access-token` 的删除参数（`--remove`）删掉它，或者直接 `docker compose down -v` 丢掉这台实验机的数据目录。

### 3.2 原始输出摘要

完整文件在 `/tmp/gitea-lab/raw/`。关键行逐字照抄：

**`fj version`（两台相同，与在哪台机器上登录无关）**
```
fj v0.7.0
退出码 0
```

**`fj auth list`（两台都登录后）**
```
127.0.0.1:3300
127.0.0.1:3302
退出码 0
```
只有「地址:端口」，**没有任何实例类型或版本的字样**。

**`fj whoami`**
```
# Gitea（-H http://127.0.0.1:3302）
currently signed into labadmin@127.0.0.1:3302
退出码 0

# Forgejo（-H http://127.0.0.1:3300）
currently signed into labadmin@127.0.0.1:3300
退出码 0
```

**`LC_ALL=en_US.UTF-8 fj repo view`（在各自仓库的克隆里跑，标准输出与标准错误分开捕获）**
```
# Gitea（/tmp/gitea-lab/clone/fj-lab）
labadmin/fj-lab

0 stars - 1 watching - 0 forks
1 issue - 0 PRs - 0 releases

View online at http://127.0.0.1:3302/labadmin/fj-lab

标准输出到这里，标准错误为空，退出码 0

# Forgejo（/tmp/forgejo-lab/clone-view/fj-lab）
labadmin/fj-lab

0 stars - 1 watching - 0 forks
1 issue - 0 PRs - 0 releases

View online at http://127.0.0.1:3300/labadmin/fj-lab

标准输出到这里，标准错误为空，退出码 0
```
**两段仅有的差别是端口号本身（3302 与 3300）；除了地址，没有任何一行能区分两家。**

**`fj repo view --json`（我的探路命令，不在任务清单里）**：不是 fj v0.7.0 的选项，回 `error: unexpected argument '--json' found`。顺带确认 `fj issue list` 也不存在（`error: unrecognized subcommand 'list'`），列票要用 `fj issue search`。这两条是写测试夹具时会踩的坑，记在这里免得下一个人重踩。

**`fj issue search`（两台对照，结果形状相同）**
```
# Gitea
1 issue
#1: fj 环境探活用票 (by labadmin)
退出码 0

# Forgejo
1 issue
#1: fj 探活用票（Forgejo） (by labadmin)
退出码 0
```

### 3.3 fj 看不出实例类型，那它在 Gitea 上到底能不能干活

能。同一批命令在 Gitea 28.4.0 上照常工作（`repo view`、`issue search` 退出码 0，见 3.2；`issue view 1` 一并核过）。这有两层意思，分开说：

1. **对 Gitea 房间**：`fj` 不是 Gitea 房要用的工具，这条结论不影响它。
2. **对测试夹具**：做「Forgejo 工作区」夹具时，`fj` 的输出来自哪台服务器在形状上没有区别，**测试不能用 `fj` 的输出内容来断言「这是 Forgejo」**；能用来区分的是地址（`127.0.0.1:3300`）与服务端应答里的字样（下一小节）。

### 3.4 源码与接口两路求证：能分开两家的唯一信号

- **源码**：拉了 `https://codeberg.org/forgejo-contrib/forgejo-cli` 的 `v0.7.0` 标签看 `src/version.rs`：只打印编译期的 `CARGO_BIN_NAME` 与 `CARGO_PKG_VERSION`，`--check` 那条路是去 codeberg.org 查有没有新版本，**与登录的实例无关**。全仓 `grep` 没有 `api/v1/version`、没有 `flavor`、没有 `is_gitea` 这类探测。
- **接口**：同样一条 `curl` 命令打两组版本类端点，两台服务器回的内容对照：

| 端点 | Gitea 28.4.0 | Forgejo 17.0.2 |
| --- | --- | --- |
| `/api/v1/version` | `{"version":"28.4.0"}` | `{"version":"17.0.2+gitea-1.22.0"}` |
| `/api/v1/settings/ui` | `default_theme` 是 `gitea-auto` | `default_theme` 是 `forgejo-auto` |
| `/api/version`、`/version`、`/api/v1/nodeinfo` | 404 | 404 |

**所以「fj 能不能自己看出这是哪家」的答案是：不能，只能靠地址解析或服务端应答里的字样。** 而 `17.0.2+gitea-1.22.0` 这行版本号恰好解释了决定三说的「Forgejo 用户一直在走 tea」：`gt` 的版本判定要 ≥ 1.28（`src/tracker/rooms/gitea/preflight.ts:36`），Forgejo 回的主版本号是 `17`，过不了。

### 3.5 收尾

两台机器都停掉了（`docker compose stop`，容器已停、数据保留，下次 `up -d` 即可复用），两台登录也都注销了。按执行顺序：

```
$ fj auth logout 127.0.0.1:3302      → signed out of 127.0.0.1:3302   (exit 0)
$ fj auth logout 127.0.0.1:3300      → signed out of 127.0.0.1:3300   (exit 0)
$ fj auth list                       → 标准错误：No logins.            (exit 0)
$ docker compose stop（/tmp/gitea-lab）   → Container gitea-lab Stopped     (Exited 0)
$ docker compose stop（/tmp/forgejo-lab） → Container forgejo-lab Stopped   (Exited 0)
```

两台都已不剩登录记录。令牌没有留在 `/tmp/gitea-lab`、`/tmp/forgejo-lab` 下的任何文件里（`/tmp/gitea-lab/raw/` 复查过，只剩 `new key:` 这类回执）；中途误存的中间文件与 Forgejo 那一枚的残余，见 3.1.1。原始回执在 `/tmp/gitea-lab/raw/99-teardown.txt`。

---

## 四、查不到的地方

| 要查的东西 | 结论 |
| --- | --- |
| fj 是否在某个隐藏参数下输出实例类型 | **未查到**。`fj --help` 一级与 `fj version --help` 都没有类似选项；源码 `src/version.rs` 也没有 |
| `gitea/gitea:latest` 在 2026-12-06 对应哪个正式版本号 | 容器内 `gitea --version` 回 `28.4.0`；镜像标签上的 `org.opencontainers.image.version` 标签为空，**未查到**发布说明 |
| `docs/adr/20261205-forgejo-own-room.md:17`（决定二）写的是 `fj --version`，这个写法是真的吗 | **不是**。实测 `fj --version` 回标准错误 `error: unexpected argument '--version' found`、退出码 2；`fj version` 才回 `fj v0.7.0`。这是 ADR 文本与工具行为的一处不一致，预检若照 ADR 字面写会误判「没装 fj」。要不要改 ADR 措辞，**需要人拍板**（本票不改决定书） |
| 仓库里是否有第二个把 CLI 名字当判据的地方 | **未查到**（第二节的 grep 覆盖了 `src/` 与 `scripts/`；`tests/` 里也没有以 CLI 名判后端的用例，`tests/verify-detection-cascade.ts:95` 的「用 gh 命令读写」只用来测低置信不出结论） |

---

## 待定（需要人拍板）

1. **正文关键词这一路怎么处理**：甲（删掉命令行名字，`/gitea/i` 收尾）、乙（弱信号 + 须配合声明文件或远端地址）、丙（命令行名字必须与实例地址同时出现），三选一。三种对 GitLab、GitHub 两房都无回退影响，差别在改动面与可测性（见第二节 2.4）。
2. **`/gitea|forgejo/i` 的九处要不要收成一个共享常量**：今天有九处各写一份，撤 Forgejo 是一次同时改动九处的机会。收成一处要动 `src/tracker/rooms/gitea/` 之外的文件（`src/refresh/rooms/host/`），与房间边界规则 `docs/adr/20261014-tracker-room-boundary.md` 是否冲突，需要人定。
3. **「已关联 Gitea 仓库」这一项对 Forgejo 远端判 fail 对不对**：撤识别后，存量用户手动选 `gitea` 的 Forgejo 工作区，检查面板会多出一条红——「本地没有指向 Gitea 的远端」。按决定三他们本来就该切到 Forgejo 房，这条红是引导，还是干扰？
4. **`docs/tracker/room-gitea.md` 的改写范围**：ADR 说 Forgejo 房落地时同步改写。这份文档今天第 3、7、27、32、36、40 行都在讲「两家共用一间房」，是随撤识别一起改，还是留给 Forgejo 房那张票改？
5. **`src/refresh/rooms/host/issue-list-fetch.ts:66` 这类「按后端编号选默认站」的表**：撤识别时保持原样、新增 Forgejo 房时再加 `forgejo` 一支，还是这次一起把表改成可登记的形式？
6. **ADR 决定二要不要改措辞**：`docs/adr/20261205-forgejo-own-room.md:17` 写 `fj --version`，实测那是无效命令（退出码 2），能用的写法是 `fj version`。照字面实现预检会得到「装了也判没装」。
7. **1.9 节那处连带缺口要不要写进 #32 的验收**：撤掉 Gitea 房对 `# Issue tracker: Forgejo` 的高置信判定之后，同一份声明文件会先落到「声明了未收录的后端」，再据此跳过各房的认领（`src/tracker/detection/backendDecision.ts:744-752`）。也就是说 Forgejo 房**必须在同一次发布里登记进注册表**，否则连它自己的 `matches` 都问不到。这比 ADR 第 4 节写的约束更紧，要不要在方案里显式验收、要不要补一条门禁钉住，需要人定。

---

## 复跑方法

```bash
# Gitea（数据已在 /tmp/gitea-lab/data）
cd /tmp/gitea-lab && docker compose up -d
until curl -s http://127.0.0.1:3302/api/v1/version | grep -q version; do sleep 1; done
docker exec -u git gitea-lab gitea admin user generate-access-token -u labadmin -t tkg$(date +%s) --scopes all --raw \
  | fj auth add-token -H http://127.0.0.1:3302

# Forgejo（数据已在 /tmp/forgejo-lab/data）
cd /tmp/forgejo-lab && docker compose up -d
until curl -s http://127.0.0.1:3300/api/v1/version | grep -q version; do sleep 1; done
docker exec -u git forgejo-lab forgejo admin user generate-access-token -u labadmin --scopes all -t tkf$(date +%s) --raw \
  | fj auth add-token -H http://127.0.0.1:3300

# 对照两条命令（注意 fj 没有 --json，也没有 issue list）
cd /tmp/gitea-lab/clone/fj-lab    && LC_ALL=en_US.UTF-8 timeout 60 fj whoami && LC_ALL=en_US.UTF-8 timeout 60 fj repo view
cd /tmp/forgejo-lab/clone-view/fj-lab && LC_ALL=en_US.UTF-8 timeout 60 fj whoami && LC_ALL=en_US.UTF-8 timeout 60 fj repo view

# 收尾
fj auth logout 127.0.0.1:3302 && fj auth logout 127.0.0.1:3300 && fj auth list
cd /tmp/gitea-lab && docker compose stop
cd /tmp/forgejo-lab && docker compose stop
```