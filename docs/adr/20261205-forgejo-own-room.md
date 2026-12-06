# ADR 20261205 · Forgejo 独立成房间，只通过 forgejo-cli（fj）读写

> 日期：2026-12-05 定版；2026-12-06 补写决定四、决定五、决定六。维护者在探索地图 #28 建图前经过两轮提问、又在决定票 #32 上对三问回「全按推荐」，本文按这两批决定写，后写的为准。
> 地位：本文是「Forgejo 实例上的票由哪间房间负责、用哪个命令行客户端读写」的唯一依据。凡与本文冲突的旧说法（`docs/tracker/room-gitea.md` 里「Gitea 与 Forgejo 共用同一房间」）以本文为准；那份房间文档在 Forgejo 房间落地时同步改写。
> 关联：探索地图 #28（用 forgejo-cli 新建 Forgejo 房间）· ADR 20261014-tracker-room-boundary（房间的边界与依赖规则）· `docs/tracker/capability-gitea.md`（Forgejo 房间能力范围的对齐对象）· `GLOSSARY.md` 的「Forgejo 后端词条」

## 1. 背景：Forgejo 一直借住在 Gitea 房间里

- Forgejo 是从 Gitea 分出去的项目，服务端接口高度相通，所以插件一直让 Gitea 房间顺带支持 Forgejo：仓库里的声明文件写 `# Issue tracker: Forgejo`，或者 Git 远端地址里含 `forgejo`，这个工作区就落到 `src/tracker/rooms/gitea/`，用 `tea` 或 `gt` 读写。
- `tea` 已经归档、不再维护。Gitea 房间为此引入了 `gt`（gitea-cli）作为首选，但 `gt` 只支持 Gitea 1.28 及以上的实例，Forgejo 实例的版本应答过不了这道判定。结果是 Forgejo 用户一直在走没有维护的 `tea`。
- Forgejo 社区现在有了自己的命令行客户端 forgejo-cli（命令名 `fj`）。它的命令面、登录方式、错误输出形状与 `tea`、`gt` 没有一处相同，并且从 0.7.0 起能管理 Forgejo 原生的票依赖边，这是 Gitea 房间做不到的。

## 2. 裁决

**决定一 · Forgejo 独立成房间。** 新建 `src/tracker/rooms/forgejo/`，后端编号 `forgejo`，只通过 `fj` 读写。Gitea 房间从此只管 Gitea 实例，不再接管上面两种识别信号。

**决定二 · 兼容基准只有一个版本：forgejo-cli v0.7.0。** 预检读取 `fj version` 输出的第一行（2026-12-06 实测更正：`fj --version` 不是有效命令，退出码 2；能用的写法是子命令 `fj version`，首行形如 `fj v0.7.0`），低于基准就判「环境不满足」并提示升级，不为旧版本写兼容分支。

**决定三 · 存量的后端选择不自动改绑。** 有些用户已经在界面上把 Forgejo 仓库手动选成了 `gitea`。这些工作区继续按原来的选择运行，由文档和面板提示引导用户自己切到 `forgejo`。自动改绑会让一个还没安装 `fj` 的用户在升级后突然不可用。识别信号、预检与登录方式另见决定六。

**决定四 · Gitea 房间彻底不管 Forgejo（2026-12-06 补写，与决定五冲突时以决定五为准）。** 维护者 2026-12-06 确认：Gitea 房间的识别与预检都不再管 Forgejo 实例；碰到 Forgejo 实例的 `gitea` 工作区，照决定三与决定五继续运行、由提示引导用户切换，但不自动改绑。撤回识别信号的范围与方式见 `research/35-gitea-forgejo-split.md`：识别判据一共九处，写法都是 `/gitea|forgejo/i`，要一起撤；预检本身不判断服务器类型，一行都不用改。另有一条连带约束：撤掉之后，声明文件里写 `# Issue tracker: Forgejo` 的工作区会被当成「声明了未收录的后端」而跳过各房间的认领，所以 Forgejo 房间必须在同一次发布里登记进注册表——这比本文第 4 节原先的写法更紧。

**决定五 · 把 Forgejo 仓库在界面上选成 `gitea` 的旧工作区，Gitea 房间照常能读能写（2026-12-06 补写）。** 决定四撤掉的是「Gitea 房间自己认出 Forgejo」的能力，不是「用户在界面上显式选了 `gitea`」这件事。所以：识别阶段的九处判据一律撤掉 Forgejo 字样；但预检与各条操作在**已经被显式选成 `gitea`** 的工作区里，碰到一切正常的 `tea` 登录就照常工作，不按服务器类型拒绝（撤回识别后预检本来就不判断服务器类型，见 `research/35-gitea-forgejo-split.md` 第一节）。代价与理由：若在预检里加一道「这是 Forgejo，请去用 Forgejo 房间」，存量工作区升级后会立刻变红，而决定三承诺的恰恰是「升级后继续能用」。引导切换只通过文档与面板提示，不拦路。

**决定六 · 识别信号、预检、登录与登记清单（2026-12-06 补写，决定票 #32 结案）。**

- **识别信号只留三条**：声明文件写 `# Issue tracker: Forgejo`；Git 远端地址含 `forgejo`；托管站是 `codeberg.org`。原第 5 条里的「用户用 `fj` 登录过的主机」删去——读那件事只能去开 fj 的登录文件（`keys.json`，里面是明文令牌），或者调 `fj auth list`（要先装 fj、先登录），两条路都违背「插件不接触、不保存、不传递令牌」。插件自己也没有「用过的后端」记录可读：工作区文件只记当前选中的后端，内存里的选择缓存 30 秒过期、不落盘。
- **`codeberg.org` 是弱信号，不单独认领**：它只作「建议用 Forgejo」的证据，与命令行名字线索同一口径（判定出口把低置信线索当放弃）。若把它写进 Forgejo 房间的认领判据，Codeberg 上放 GitHub／GitLab 仓库镜像的工作区会被误认。后果：远端地址不含 `forgejo` 的自建实例，要在声明文件里写 `# Issue tracker: Forgejo`，或在工作区里手动选择 `forgejo`。
- **同时命中的后端怎么裁**：`MULTI_CLAIM_ORDER` 改为 `github > markdown > gitlab > forgejo > gitea`，Forgejo 排在 Gitea 之前。
- **预检两步，不新增错误种类**：第 1 步找得到 `fj` 且 `fj version` 第一行 ≥ v0.7.0，不过归 `env`；第 2 步执行 `fj issue search` 看能否列票，按回包归 `auth`（含 401、`unauthorized`，以及 `no repo info specified`）/ `not-found` / `network` / `parse`。不探服务器类型——fj 的命令分不出 Gitea 与 Forgejo。
- **登录方式**：主推 `fj auth add-token --host <实例地址>`（令牌从标准输入读）；`fj auth login` 对 Codeberg 之外的实例要用户自备客户端标识，降为备选。换令牌前先 `fj auth logout <主机>`，因为同一主机已有登录项时 fj 只提示 `key for <主机> already exists`、不改。
- **登记处与面板名字**：内置房间名单、裁剪顺序、声明文件解析、环境检查目录、引导步骤、分页表、网页链接拼装逐处的改法写在 #32 的 Answer 里；面板与文档一律写「Forgejo」。

## 3. 考虑过的其他做法：把 fj 当作 Gitea 房间的第三个执行器

这种做法是预检时按服务器类型分派：Forgejo 实例用 `fj`，Gitea 实例用 `gt`，不行再退回 `tea`。它能省掉新增房间的登记工作，但没有采纳，原因有三条：

1. Gitea 房间里 `gt` 与 `tea` 并存的理由是「`gt` 是同一类服务器上 `tea` 的继任者」。这条理由对 `fj` 不成立，它服务的是另一种服务器。
2. 每条操作的命令词汇表都要再多一个分支，而三个客户端的回包形状互不相同，分支只会越积越多。
3. Forgejo 有原生的票依赖边，两间房间的能力上限本来就不同。放在同一间房里，能力登记表会长期对不齐。

## 4. 影响

- 后端的各个登记处要补登记 `forgejo`：内置房间名单、多个后端同时命中时的裁剪顺序、环境检查目录、引导步骤、分页表、声明文件解析、网页链接拼装（逐处改法见 #32 的 Answer）。房间之间的依赖规则本身不用改，因为它的判据不写房名。
- Gitea 房间撤掉的不是两条而是九处识别判据（清单见决定四与 `research/35-gitea-forgejo-split.md`），这项改动必须与 Forgejo 房间同一次发布，否则会出现两边都不认 Forgejo 的空窗；Forgejo 房间也必须同一次登记进注册表，否则 `# Issue tracker: Forgejo` 的声明会被当成未收录后端而跳过认领。
- 用户要先安装 `fj` 并完成登录，插件才能工作。插件不接触、不保存、不传递令牌，登录完全由用户通过 `fj` 自己的命令完成：主推 `fj auth add-token --host <实例地址>`（令牌从标准输入送进去），`fj auth login` 降为备选（理由见决定六）。
