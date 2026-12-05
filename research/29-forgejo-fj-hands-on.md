# 研究：在本机 Docker Forgejo 上实测 fj 的真实输出（#29）

研究日期：2026-12-05。研究票：zhaolj/dsh-mattpocock-skills-deck #29。研究方式：在本机用 Docker 起一个 Forgejo，用 forgejo-cli（命令名 `fj`）逐条执行命令，把每条命令的退出码、标准输出与标准错误原样录下来。这份笔记只记录实测到的事实，每条结论后面都跟着产生它的命令与原始输出；后面四张决策票据此决定 Forgejo 房间怎样调用 fj、怎样解析输出、怎样判断版本与怎样写测试。

## 实际装到的版本

这一节按研究要求单独写在最前面。后面每一条结论都按下面这些版本陈述。

| 组件 | 版本 | 怎么查到的 |
|---|---|---|
| forgejo-cli（命令名 `fj`） | v0.7.0（与兼容基准一致） | `fj version` 输出 `fj v0.7.0`；`brew list --versions forgejo-cli` 输出 `forgejo-cli 0.7.0` |
| Forgejo 服务端 | 17.0.2（镜像标签 `codeberg.org/forgejo/forgejo:17.0.2`） | 容器内 `forgejo --version` 输出 `forgejo version 17.0.2+gitea-1.22.0 (release name 17.0.2) built with GNU Make 4.4.1, go1.26.11 : bindata, timetzdata, sqlite, sqlite_unlock_notify` |
| Docker | 29.8.2（build 7fc2dff）；Docker Compose v5.5.0 | `docker --version`、`docker compose version` |
| 操作系统 | macOS 27.2.1（26B131），arm64 | `sw_vers`、`uname -m` |
| Homebrew | 7.0.19 | `brew --version` |

安装办法：用 Homebrew 安装（`brew search forgejo` 能搜到 `forgejo-cli` 包，`brew install forgejo-cli` 装到的是 0.7.0 的预编译包，位置 `/opt/homebrew/Cellar/forgejo-cli/0.7.0`），没有用项目 README 里的其他安装办法。`which fj` 输出 `/opt/homebrew/bin/fj`。

## 结论先行

**总的来说：fj v0.7.0 在 Forgejo 17.0.2 上能把 Gitea 房间 24 条操作里的大多数跑通，但它的输出是写给人看的文字，没有任何机器可读格式；有几处回包落在标准错误而不是标准输出，有几处失败却回退出码 0，有一处成功却回退出码 1；正文经 `fj issue view` 读回时每行被加了 `> ` 前缀，行尾空格、制表符、HTML 注释与中文都能原样保留，但回车符会被丢掉。** 对后续决策影响最大的发现逐条列在下面，每条都附了产生它的命令与原始输出。

1. **`fj --version` 不是合法参数，版本要用 `fj version` 查。** `fj --version` 回退出码 2 与一段参数错误；`fj version` 回 `fj v0.7.0`、退出码 0，加 `-v` 也只多出 fj 自己的用户代理与构建信息，不输出服务端版本。`docs/adr/20261205-forgejo-own-room.md` 决定二写的预检命令需要据此修正。

   ```
   $ fj --version
   [退出码: 2]
   error: unexpected argument '--version' found

   Usage: fj [OPTIONS] <COMMAND>

   For more information, try '--help'.

   $ fj version
   [退出码: 0]
   fj v0.7.0

   $ fj version -v -H http://127.0.0.1:3300
   [退出码: 0]
   fj v0.7.0
   user agent: forgejo-cli/0.7.0 (https://codeberg.org/forgejo-contrib/forgejo-cli/)
   build type: crates.io
       target: aarch64-apple-darwin
   ```

2. **fj 没有任何机器可读的输出格式，也没有每页条数的参数。** 整棵帮助树（一级到三级子命令，共 1941 行加 542 行）里没有 `--json`、`--output`、`--format`、`--raw`、`--limit` 中的任何一个；唯一和分页有关的是 `-p, --page <PAGE>`（默认 1）与 `--all`。Forgejo 房间只能解析人读文本。

3. **成功消息有时落在标准错误，失败有时回退出码 0，成功有时回退出码 1。** 具体是：
   - `fj issue create` 成功时标准输出为空，消息 `created issue #1: 地图：Forgejo 房间探索地图` 落在**标准错误**，退出码 0；而 `fj pr create` 成功时消息 `created pull request #8: …` 落在标准输出。
   - `fj issue edit <票> labels -a no-such-label` 对不存在的标签只回一行 `'no-such-label' doesn't exist`，**退出码仍是 0**，标签也没有挂上。
   - `fj issue depend remove` 与 `fj issue block remove` 撤边成功后回**退出码 1** 与 `Error: unexpected status code 201 Created`，但边确实已经撤掉（撤后用 `depend list` 与网页接口都查不到）。
   - `fj issue edit` 的 title / body / labels 三个子命令与 `fj issue comment` 成功时标准输出与标准错误都是空的，没有任何回执。

4. **正文经 `fj issue view` 读回时不是原文，而是每行前面加了 `> ` 的引用渲染。** 空行变成 `> ` 加换行；中文、Markdown 符号、HTML 注释（包括研究票里用作父子标记的 `<!-- DSH-PARENT: 1 -->`）、行尾空格与制表符都原样保留；但正文里的回车符（`\r`）会被丢掉（网页接口里存的正文仍含 `\r\n`，fj 显示时去掉了 `\r`）。读原文只能靠逐行去掉 `> ` 前缀再截掉头尾两段固定文字。写入方向是逐字节保真的：经 fj 写进去的正文与评论，网页接口读出来的字节与写入前的文件完全一致（含末尾无换行、含制表符）。

5. **标签颜色即使在非终端、即使指定 `--style minimal` 也会以 ANSI 转义序列的形式混进标准输出。** `fj repo labels <仓库> view` 每个标签名的开头都带 `\e[48;2;R;G;Bm`（终端里还多一个前景色与重置码）。Forgejo 房间必须在管道里运行 fj（不能给它分配终端），并且自己剥掉 `\e[…m` 这类序列。

6. **票与合并请求共用一套编号。** 建到第 7 张票之后创建的合并请求拿到的编号是 #8；`fj issue view labadmin/forgejo-lab-repo#8` 能直接读到这条合并请求，fj 不区分两者。

7. **依赖关系通过 fj 加上以后，在 Forgejo 的网页接口上两个方向都能查到。** `fj issue depend add …#2 …#1` 之后，`GET /api/v1/repos/labadmin/forgejo-lab-repo/issues/2/dependencies` 返回含 #1 的清单，`GET …/issues/1/blocks` 返回含 #2 的清单。这一点与 Gitea 房间（tea 没有阻塞端点、只能写进正文）根本不同。

8. **fj v0.7.0 没有 reopen 命令，也没有查询仓库权限的命令。** 整棵帮助树里没有「reopen」这个词；和权限有关的只有 `fj org team edit`（编辑团队的权限），没有针对仓库的权限查询。Gitea 房间的 reopen 与 getRepoPermissions 两条操作在 fj 里没有直接对应的命令。

9. **语言环境不影响输出。** 同一条命令在 `LC_ALL=en_US.UTF-8` 与 `LC_ALL=zh_CN.UTF-8 LANG=zh_CN.UTF-8` 下，标准输出与标准错误逐字节相同，退出码也相同。

10. **错误信息分三类，退出码只有 0、1、2 三种。** 参数写错是退出码 2（clap 的 `error: …` 加 `Usage:` 加 `For more information, try '--help'.`）；服务端拒绝或网络失败是退出码 1（`Error: …` 加 `Location:` 加源码位置）；成功是 0。 fj 不把服务端的说明文字透出来：服务端回 500 时只看到 `Error: unexpected status code 500 Internal Server Error`，服务端回 404 时只看到 `Error: not found: The target couldn't be found.`，对私有仓库「没有权限」与「不存在」在 fj 这边是同一句话。

## 一、实验环境怎么搭的

### 1.1 Docker Compose 编排

编排文件放在 `/tmp/forgejo-lab/docker-compose.yml`，服务名 `forgejo`，容器名 `forgejo-lab`，镜像 `codeberg.org/forgejo/forgejo:17.0.2`（用 Codeberg 的发布接口查到的最新稳定版，2026-11-18 发布，不是预发布版）。端口只绑定在本机回环地址：`127.0.0.1:3300` 映射到容器的 3000 端口。数据目录 `/tmp/forgejo-lab/data` 挂载到容器的 `/data`，SQLite 数据库在 `/data/gitea/gitea.db`。安装页通过 `curl` 向 `http://127.0.0.1:3300/` 提交表单完成（数据库类型 sqlite3，站点名 Forgejo Lab，域名 127.0.0.1，对外地址 `http://127.0.0.1:3300/`），服务端日志出现 `First-time run install finished!`。

### 1.2 管理员、令牌与登录

管理员用容器里的命令建：`docker exec -u git forgejo-lab forgejo admin user create --username labadmin --random-password --random-password-length 24 --must-change-password=false --admin --email labadmin@example.invalid`（标准输出里会打印随机口令，所以整条命令的标准输出直接丢弃、没有记进任何文件）。另外用同样办法建了一个非管理员用户 `labmember`（`labmember@example.invalid`），用来做「没有权限的用户」的实验。

令牌用容器里的命令生成：`docker exec -u git forgejo-lab forgejo admin user generate-access-token --username labadmin --token-name <名字> --raw --scopes write:repository,write:issue,read:user,write:user`。这条命令的标准输出就是令牌的值，所以每次都只把它存进当前这一条 shell 命令里的临时变量，通过管道直接交给 fj，从不写进文件、也不出现在这份笔记里。本次实验建过的令牌（名字）有：`fj-lab-admin-4`、`fj-lab-admin-5`、`fj-lab-admin-6`、`fj-lab-admin-7`、`fj-lab-member-1`、`fj-lab-member-2`（labmember 的，权限范围 read:repository、write:issue、read:user）、`api-probe-1` 到 `api-probe-10`（只用来直接访问网页接口做核对）。它们都只对这台已经停掉的实验服务有效，令牌数据留在 `/tmp/forgejo-lab/data` 里。

用 fj 自己的登录命令登录（令牌从标准输入读入）：

```
$ printf '%s' "$TOKEN" | fj auth add-token -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
new key:
--- stderr ---
```

（`new key:` 后面没有换行。）登录项存在 `~/Library/Application Support/forgejo-cli.forgejo-cli/keys.json`，结构是 `{"hosts":{"127.0.0.1:3300":{"type":"Application","token":"<令牌明文>"}},"aliases":{},"default_ssh":[]}`：主机键不带协议头，令牌以明文落盘，文件权限 `-rw-------`。

### 1.3 测试数据

测试仓库 `labadmin/forgejo-lab-repo`（私有仓库，用 `fj repo create forgejo-lab-repo -H http://127.0.0.1:3300 -P -d "Research lab repo for forgejo-cli hands-on tests (#29)"` 建的）。仓库里的票编号连续：#1 到 #7，其中 #3 的正文含多行文本、中文、Markdown 列表（含嵌套）、两条 HTML 注释、行尾两个空格的列表项、以制表符结尾且没有末尾换行的最后一行；#4 的正文用 CRLF 换行；#2 的正文以 HTML 注释开头；#7 的正文为空。另有一条合并请求 #8，四个带颜色的标签（id 1 到 4），以及一个专门做分页实验的仓库 `labadmin/pagination-repo`（用网页接口直接建了 60 张票）。

#3 的正文由 Python 精确写成字节（472 字节，sha256 前 16 位 `2ae174b778411d08`），通过 `--body-file bodies/issue3.md` 交给 fj。

## 二、定位仓库与票的写法

fj 没有默认主机的概念：即使本机只登录了一个主机，命令也必须带 `-H <主机>`，或者在带 Forgejo 远端仓库的 git 目录里运行。三种写法的实测结果：

| 写法 | 结果 |
|---|---|
| `-H http://127.0.0.1:3300` 加 `owner/repo`（`fj repo labels labadmin/forgejo-lab-repo view`） | 可用 |
| 把主机写进仓库参数：`fj repo labels http://127.0.0.1:3300/labadmin/forgejo-lab-repo view` | 可用，不用再带 `-H` |
| 主机不带协议头：`fj repo labels 127.0.0.1:3300/labadmin/forgejo-lab-repo view` | 不可用，fj 默认按 https 访问（见下面的报错） |
| 票的写法 | `owner/repo#编号`，或 `http://主机/owner/repo#编号`；`fj issue view 3 -H <主机>` 这种只给编号的写法会被拒绝 |

```
$ fj repo view forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 2]
error: invalid value 'forgejo-lab-repo' for '[NAME]': repo name should be in the format [HOST/]OWNER/NAME

$ fj repo labels 127.0.0.1:3300/labadmin/forgejo-lab-repo view
[退出码: 1]
Error: error sending request for url (https://127.0.0.1:3300/api/v1/repos/labadmin/forgejo-lab-repo/labels?)

Caused by:
   0: client error (Connect)
   1: received corrupt message of type InvalidContentType

Location:
    src/repo.rs:2039:30

$ fj issue view 3 -H http://127.0.0.1:3300
[退出码: 1]
Error: can't figure out what repo to access, try specifying with `{owner}/{repo}#3`

Location:
    src/issues.rs:478:43
```

`fj issue view`、`fj issue comment`、`fj issue close`、`fj issue assign`、`fj issue edit`、`fj issue depend`、`fj issue block` 都没有 `-r/--repo` 参数（带了会报 `error: unexpected argument '-r' found`，退出码 2）；只有 `fj issue create`、`fj issue search`、`fj pr create`、`fj pr search` 用 `-r, --repo <REPO>`。

`fj --style` 是全局选项，必须写在子命令之前（`fj --style minimal repo labels …`）；写在子命令之后会报 `error: unexpected argument '--style' found`，退出码 2。

## 三、Gitea 房间 24 条操作在 fj 里的对应命令与原始输出

下表对照 `docs/tracker/capability-gitea.md` 的 24 条操作。「对应命令」一栏都是本次实际跑过的命令；「原始输出」在表后逐条给出。通用约定：主机都是 `http://127.0.0.1:3300`，仓库都是 `labadmin/forgejo-lab-repo`，下文用 `…#编号` 代表 `labadmin/forgejo-lab-repo#编号`，除特别说明外都在 `LC_ALL=en_US.UTF-8` 下运行、标准输出接到管道。代码块里的 `\e[` 代表真实的转义字节（ESC 字符加左方括号），因为网页无法原样显示；其他文字都是原文。

| 能力 | fj v0.7.0 里的对应命令 | 结果 |
|---|---|---|
| preflight | `fj version`、`fj whoami -H <主机>`、`fj issue search -r <仓库> -H <主机>` | 可用；`fj --version` 不可用 |
| list | `fj issue search -r <仓库> -s open\|closed\|all -H <主机>` | 可用，每页固定 25 条，只回编号、标题、作者 |
| get | `fj issue view …#编号 -H <主机>`、`fj issue view …#编号 comments -H <主机>`、`fj issue view …#编号 assignees -H <主机>` | 可用；正文带 `> ` 前缀，不显示标签的编号、不显示依赖关系与里程碑 |
| getDependencies | `fj issue depend list …#编号 -H <主机>`、`fj issue block list …#编号 -H <主机>` | 可用，是 Forgejo 自己的依赖关系，不写在正文里 |
| create | `fj issue create "<标题>" --body <正文>或--body-file <文件> -r <仓库> -H <主机>` | 可用；成功消息在标准错误；不带正文参数会打开编辑器并一直等待 |
| close | `fj issue close …#编号 -H <主机>`、`fj issue close …#编号 -w "<评论>" -H <主机>` | 可用；对已关闭的票再执行也回成功 |
| reopen | 没有对应命令 | 帮助树里没有 reopen；关掉的票无法经 fj 重新打开 |
| comment | `fj issue comment …#编号 "<正文>" -H <主机>`（或 `--body-file`） | 可用；成功时没有任何输出；没有 `--body` 参数 |
| update | `fj issue edit …#编号 title "<新标题>" -H <主机>`、`fj issue edit …#编号 body "<新正文>" -H <主机>`、`fj issue edit …#编号 comment <序号> "<新正文>" -H <主机>`、`fj issue edit …#编号 milestone …` | 可用；成功时没有任何输出；里程碑子命令本次没有跑 |
| setLabels | `fj issue edit …#编号 labels -a <标签名> -a <标签名> -H <主机>`、`fj issue edit …#编号 labels -r <标签名> -H <主机>` | 可用，只有加与减，没有整集替换；只认标签名不认编号 |
| setAssignees | `fj issue assign …#编号 <用户名> -H <主机>`、`fj issue unassign …#编号 <用户名> -H <主机>` | 可用，只有加与减；被指派人没有仓库权限时服务端回 500 |
| setParent | 没有对应命令 | 父子关系只能像 Gitea 房间那样写进正文：`fj issue edit …#编号 body "<整篇新正文>"` |
| setBlockedBy | `fj issue depend add …#编号 …#被依赖的票 -H <主机>`、`fj issue depend remove …`、反向用 `fj issue block add / remove` | 可用；撤边回退出码 1 但实际成功 |
| counts | 没有统计命令；`fj issue search -r <仓库> -s open --all -H <主机>` 与 `-s closed --all` 的第一行分别是打开与关闭的张数 | 可用，要扫两遍 |
| listPage | `fj issue search -r <仓库> -p <页码> -H <主机>` | 可用，每页固定 25 条，超过范围时输出 `Page 3 out of 2 pages in total (0 issues)` |
| listLabels | `fj repo labels <仓库> view -H <主机>` | 可用；输出里带 ANSI 颜色码，编号跟在名字后面 |
| setLabelColors | `fj repo labels <仓库> edit <编号或名字> -c <颜色> -H <主机>` | 可用；颜色带不带井号都接受 |
| getCurrentUser | `fj whoami -H <主机>` | 可用 |
| getRepoPermissions | 没有对应命令 | 帮助树里没有针对仓库的权限查询 |
| listSubIssues | 没有对应命令 | 只能读正文里的 `<!-- DSH-PARENT: n -->` 标记 |
| initProject | `fj repo create <名字> -H <主机>`（只建仓库，不含 git init 与首次推送） | 建仓库可用；建仓到推送的整条链路本次没有跑 |
| ensureLabelColorsFile | 没有对应命令 | Gitea 房间本来也登记为明确不支持 |
| readBudget | 没有对应命令 | fj 不透出速率响应头 |
| listMaps | `fj issue search -r <仓库> -l wayfinder:map -s all --all -H <主机>` | 可用；标签名写错时服务端会忽略这个筛选条件、返回全部票 |

下面逐条给出原始输出。

### 3.1 preflight：版本与当前用户

版本命令见「结论先行」第 1 条。

```
$ fj whoami -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
currently signed into labadmin@127.0.0.1:3300
```

未登录时：

```
$ fj whoami -H http://127.0.0.1:3300
[退出码: 1]
Error: unauthorized: token is required

Location:
    src/whoami.rs:20:28
```

不带 `-H`、又不在 git 仓库里时：

```
$ fj whoami
[退出码: 1]
Error: could not find host, try specifying with --host

Caused by:
    no repo info specified

    If you're trying to operate on a repository in the current directory, try adding a remote
    referencing the forgejo instance. If you have multiple remotes, try setting one as upstream to the
    current branch. You may also specify a host explicitly using the `--host` argument.

Location:
    src/repo.rs:205:29
```

`fj auth list` 登录后输出 `127.0.0.1:3300`，退出码 0；没有登录项时标准输出为空、标准错误 `No logins.`，退出码 0。

### 3.2 create：建票

```
$ fj issue create 研究票 B：多行中文 Markdown 与行尾空格 --body-file bodies/issue3.md -r labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---
created issue #3: 研究票 B：多行中文 Markdown 与行尾空格
```

六条 `fj issue create` 依次建出 #1 到 #6（#6 与 #5 标题相同，服务端允许重复标题），#7 用 `--body ""` 建成空正文。**不带 `--body` 或 `--body-file` 时 fj 会打开编辑器并一直等待**（本次实验中即使标准输入接 /dev/null 也阻塞了 60 秒，只能杀掉进程）。建票命令不带标签与指派人的参数，标签与指派要在建票之后用 `fj issue edit … labels` 与 `fj issue assign` 补。

建仓库：

```
$ fj repo create labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 1]
Error: validation failed: [Name]: AlphaDashDot

Location:
    src/repo.rs:1436:9

$ fj repo create forgejo-lab-repo -H http://127.0.0.1:3300 -P -d "Research lab repo for forgejo-cli hands-on tests (#29)"
[退出码: 0]
created new repo at http://127.0.0.1:3300/labadmin/forgejo-lab-repo
```

仓库名只能是纯名字，不能带 `所有者/` 前缀。

### 3.3 get：读票

```
$ fj issue view labadmin/forgejo-lab-repo#3 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
研究票 B：多行中文 Markdown 与行尾空格 #3"
By labadmin — Open

> 第一行：中文与 English 混排，带「直角引号」与 emoji 🔎。
>
> - 列表项一
> - 列表项二（这一行末尾有两个空格）  
>   - 嵌套项
>
> <!-- DSH-PARENT: 1 -->
> <!-- 一条隐藏的 HTML 注释：中文 -->
>
> **加粗**、`行内代码`、[链接](http://127.0.0.1:3300/labadmin/forgejo-lab-repo) 与 <details><summary>HTML 标签</summary>内容</details>。
>
> 末尾这一行后面有且仅有一个制表符，随后文件结束，没有换行。	


0 comments
```

关于这段输出，用 `od -c` 逐字节核对过的事实：

- 第一行是「标题、空格、`#3`、双引号」，也就是标题后面多了一个双引号、前面没有对应的引号。这是 fj v0.7.0 的固定格式，不是本实验的标题里有引号。
- 第二行是 `By <作者> — <Open 或 Closed>`，中间是长破折号。
- 票带标签时，标签名在第二行之后、空行之前，一行一个（见 3.9 节）。票带指派人时，默认视图不显示指派人。
- 正文从第四行开始，每一行前面是 `> `（大于号、空格）；正文里的空行输出成 `> ` 加换行。正文最后一行之后 fj 自己补一个换行，再输出两个空行，最后一行是 `<评论数> comments`。
- 正文中行尾的两个空格、最后的制表符都原样在；HTML 注释没有被剥掉。
- 正文为空（#7）时输出是标题行、`By labadmin — Open`、一个空行、`0 comments`，没有任何 `> ` 行。
- 正文里的回车符被丢掉：#4 的正文在网页接口里是 `这一票的正文使用 CRLF 换行。\r\n第二行。\r\n最后一行以换行结束。\r\n`（接口返回的字符串里含 `\r`），而 `fj issue view …#4` 的输出里没有任何 `\r` 字节。

`fj issue view …#3 body` 的输出与默认视图完全相同。`fj issue view …#3 comments` 与 `comment <序号>` 见 3.6 节，`assignees` 见 3.10 节。

### 3.4 close：关票

```
$ fj issue close labadmin/forgejo-lab-repo#6 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Closed issue #6: "实施票 D：普通正文"
```

对已经关闭的 #6 再执行一次，输出相同、退出码 0。关闭后 `fj issue view …#6` 的第二行变成 `By labadmin — Closed`。带评论关闭：`fj issue close …#7 -w "关闭前留一条评论"`，输出 `Closed issue #7: "空正文的票"`，评论先写入再关票（服务端日志里先出现 `POST …/issues/7/comments?`，再出现 `PATCH …/issues/7?`）。

### 3.5 reopen：没有对应命令

整棵帮助树（`fj --help` 递归展开到三级子命令）里搜不到「reopen」。fj 的 issue 子命令只有 create、edit、comment、assign、unassign、close、search、view、templates、browse、depend、block。

### 3.6 comment：写评论与读评论

```
$ fj issue comment labadmin/forgejo-lab-repo#3 --body-file bodies/comment1.md -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---

$ fj issue view labadmin/forgejo-lab-repo#3 comments -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
labadmin said:
> 第一行评论，含中文与 `code`。
> <!-- 一条评论里的隐藏注释 -->
> - 项一
> - 项二（行尾三个空格）   
> 
> 最后一行没有换行。


$ fj issue view labadmin/forgejo-lab-repo#3 comment 0 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
labadmin said:
> 第一行评论，含中文与 `code`。
> <!-- 一条评论里的隐藏注释 -->
> - 项一
> - 项二（行尾三个空格）   
> 
> 最后一行没有换行。

$ fj issue view labadmin/forgejo-lab-repo#3 comment 1 -H http://127.0.0.1:3300
[退出码: 1]
Error: comment 1 doesn't exist

Location:
    src/issues.rs:859:24
```

评论的正文写在位置参数里（`fj issue comment …#编号 "<正文>"`）或用 `--body-file`；没有 `--body` 参数，写了会报 `error: unexpected argument '--body' found` 加 `tip: a similar argument exists: '--body-file'`，退出码 2。`comment <序号>` 的序号从 0 开始，是评论在该票评论列表里的位置，不是评论在服务端的编号（这条评论在网页接口里的编号是 1，`html_url` 以 `#issuecomment-1` 结尾）。评论列表里不显示评论编号与时间。改评论：`fj issue edit …#3 comment 0 "改过的评论正文（第二行）"`，退出码 0、没有任何输出，之后 `comment 0` 读到的是 `> 改过的评论正文（第二行）`。

### 3.7 update：改标题、改正文

```
$ fj issue edit labadmin/forgejo-lab-repo#5 title 实施票 D：改过的标题 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---

$ fj issue edit labadmin/forgejo-lab-repo#5 body "<bodies/issue3.md 的全文>" -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---
```

新正文只能是位置参数（没有 `--body-file`），含中文、空行、行尾空格与制表符的多行正文作为位置参数传入后，`fj issue view …#5` 读回来的内容与 #3 完全一致（带 `> ` 前缀）。两处都没有任何回执。

### 3.8 setLabels：加标签与减标签

```
$ fj issue edit labadmin/forgejo-lab-repo#5 labels -a bug -a enhancement -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---

$ fj issue view labadmin/forgejo-lab-repo#5 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
实施票 D：改过的标题 #5"
By labadmin — Open
bug
enhancement

> 第一行：中文与 English 混排，带「直角引号」与 emoji 🔎。
（以下正文略）

$ fj issue edit labadmin/forgejo-lab-repo#5 labels -a wayfinder:map,中文标签 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
'wayfinder:map,中文标签' doesn't exist
--- stderr ---

$ fj issue edit labadmin/forgejo-lab-repo#5 labels -a 1 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
'1' doesn't exist
--- stderr ---

$ fj issue edit labadmin/forgejo-lab-repo#5 labels -a no-such-label -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
'no-such-label' doesn't exist
--- stderr ---

$ fj issue edit labadmin/forgejo-lab-repo#5 labels -r bug -r enhancement -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
--- stderr ---

$ fj issue edit labadmin/forgejo-lab-repo#5 labels -r no-such-label -H http://127.0.0.1:3300
[退出码: 1]
Error: validation failed: label does not exist [label_id: 0, repo_id: 1]

Location:
    src/main.rs:1106:9
```

要点：一个 `-a` 只认一个标签名，多个标签要重复写 `-a`；用逗号连起来会被当成一个不存在的标签名。标签只按名字找，写编号 `1` 也会被当成名字而找不到。加一个不存在的标签时退出码是 0、只在标准输出提示一行；减一个不存在的标签时退出码是 1。服务端日志显示 fj 解析标签名时先查了 `GET /api/v1/orgs/labadmin/labels?`（把仓库所有者当作组织名查组织标签），再查仓库标签；减标签用的是 `DELETE …/issues/5/labels/bug?`，路径里带的是标签名。

### 3.9 listLabels 与 setLabelColors：仓库标签

```
$ fj repo labels labadmin/forgejo-lab-repo create bug "#d73a4a" -d "Something is broken" -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Successfully created label \e[48;2;215;58;74m bug 
--- stderr ---

$ fj repo labels labadmin/forgejo-lab-repo view -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
\e[48;2;215;58;74m bug  1
  Something is broken

\e[48;2;0;255;0m enhancement  2
  (no description)

\e[48;2;83;25;231m wayfinder:map  3
  (no description)

\e[48;2;0;117;202m 中文标签  4
  名称与说明都是中文的标签

$ fj repo labels labadmin/forgejo-lab-repo edit enhancement -c #00ff00 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Edited label: \e[48;2;0;255;0m enhancement 
--- stderr ---

$ fj repo labels labadmin/forgejo-lab-repo edit 3 -c 5319e7 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Edited label: \e[48;2;83;25;231m wayfinder:map 
--- stderr ---

$ fj repo labels labadmin/forgejo-lab-repo delete 5 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Successfully deleted label 5
```

要点：

- `view` 的格式是「颜色码、空格、标签名、两个空格、编号」，下一行是两个空格缩进的描述（没有描述时是 `(no description)`），标签之间一个空行，最后一个标签之后还有一个空行。
- **`--style minimal` 不会去掉这些颜色码。** `fj --style minimal repo labels labadmin/forgejo-lab-repo view` 的输出与上面逐字节相同（`od -c` 核对：开头是 `033 [ 4 8 ; 2 ; 2 1 5 ; 5 8 ; 7 4 m`，后面没有重置码）。用 `script` 模拟终端运行时输出是 `\e[48;2;215;58;74m\e[97m bug \e[0m 1`，比管道里多一个前景色与一个重置码。
- 同一个仓库里**可以重复建同名标签**：第二次 `fj repo labels labadmin/forgejo-lab-repo create bug "#ff0000"` 也成功了，得到编号 5 的第二个 `bug`（之后已用 `delete 5` 删掉）。所以标签名不是唯一键。
- 改色按名字或按编号都行，颜色带不带井号都接受。
- 颜色不合法：`fj repo labels labadmin/forgejo-lab-repo create badcolor not-a-color` 回退出码 1 与 `Error: validation failed: bad color code: not-a-color`（`src/repo.rs:2078:17`）。

### 3.10 setAssignees 与读指派人

```
$ fj issue assign labadmin/forgejo-lab-repo#5 labadmin -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
assigned 1 user to labadmin/forgejo-lab-repo#5 
$ fj issue view labadmin/forgejo-lab-repo#5 assignees -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Assigned to (1 user):
• labadmin
$ fj issue unassign labadmin/forgejo-lab-repo#5 labadmin -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
unassigned 1 user from labadmin/forgejo-lab-repo#5 
$ fj issue view labadmin/forgejo-lab-repo#5 assignees -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
No one is assigned.
$ fj issue unassign labadmin/forgejo-lab-repo#5 labmember -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
unassigned 0 users from labadmin/forgejo-lab-repo#5 (user was already not assigned)
```

（前两条成功消息的末尾各有一个空格。）指派一个对这个私有仓库没有权限的用户，或者指派一个不存在的用户名，服务端都回 500，fj 只显示：

```
$ fj issue assign labadmin/forgejo-lab-repo#5 labmember -H http://127.0.0.1:3300
[退出码: 1]
Error: unexpected status code 500 Internal Server Error

Location:
    src/issues.rs:1150:5
```

用网页接口直接发同样的请求，服务端的说明分别是 `user doesn't have access to repo [user_id: 2, repo_name: forgejo-lab-repo]` 与 `user does not exist [uid: 0, name: no-such-user-xyz]`，这两句话 fj 都没有透出来。

### 3.11 setBlockedBy 与 getDependencies：依赖关系

fj 有两组命令，方向相反：`fj issue depend` 管「这张票依赖哪些票」（也就是被哪些票阻塞），`fj issue block` 管「这张票阻塞哪些票」。

```
$ fj issue depend add labadmin/forgejo-lab-repo#2 labadmin/forgejo-lab-repo#1 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Added 1 dependency to #2
$ fj issue depend list labadmin/forgejo-lab-repo#2 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Dependencies of labadmin/forgejo-lab-repo — #2
  #1 地图：Forgejo 房间探索地图 (open)
$ fj issue block list labadmin/forgejo-lab-repo#1 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Issues blocked by labadmin/forgejo-lab-repo — #1
  #2 研究票 A：隐藏注释在正文开头 (open)
$ fj issue depend list labadmin/forgejo-lab-repo#1 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Dependencies of labadmin/forgejo-lab-repo — #1
No dependencies.
$ fj issue block list labadmin/forgejo-lab-repo#2 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Issues blocked by labadmin/forgejo-lab-repo — #2
No blockers.
```

加边之后在网页接口上的核对结果：`GET /api/v1/repos/labadmin/forgejo-lab-repo/issues/2/dependencies` 返回的清单含 #1，`GET …/issues/2/blocks` 返回空清单，`GET …/issues/1/blocks` 返回的清单含 #2。也就是两个方向都能在 `/api/v1` 上查到，fj 的 `depend list` 与 `block list` 分别对应这两个接口。

一次加多条边（`fj issue block add …#3 …#4 …#5`）输出 `Added 2 blocking relationships from #3`；之后 `depend list …#4` 显示 `  #3 研究票 B：多行中文 Markdown 与行尾空格 (open)`，即「#3 阻塞 #4」与「#4 依赖 #3」是同一条边的两种说法。目标票只写编号也可以（`fj issue depend add …#5 6` 输出 `Added 1 dependency to #5`）。加边时每张票的状态写在标题后的括号里。

撤边：

```
$ fj issue depend remove labadmin/forgejo-lab-repo#2 labadmin/forgejo-lab-repo#1 -H http://127.0.0.1:3300
[退出码: 1]
Error: unexpected status code 201 Created

Location:
    src/issues.rs:1360:9
$ fj issue depend list labadmin/forgejo-lab-repo#2 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Dependencies of labadmin/forgejo-lab-repo — #2
No dependencies.

$ fj issue block remove labadmin/forgejo-lab-repo#3 labadmin/forgejo-lab-repo#4 -H http://127.0.0.1:3300
[退出码: 1]
Error: unexpected status code 201 Created

Location:
    src/issues.rs:1420:9
```

两次撤边都回退出码 1 与 `unexpected status code 201 Created`，但撤边已经生效（随后 `depend list …#2` 显示 `No dependencies.`，`block list …#3` 里不再有 #4）。

错误样本：加到不存在的票上，`fj issue depend add …#5 …#999` 回退出码 1 与 `Error: not found`（`src/issues.rs:1340:9`）。把一张票加成依赖它自己（`fj issue depend add …#5 …#5`）服务端竟然接受了，输出 `Added 1 dependency to #5`、退出码 0，网页接口 `issues/5/dependencies` 里确实出现了 #5 自己；之后用 `depend remove` 撤掉了。默认的 `fj issue view` 不显示依赖关系。

### 3.12 list、listPage、counts 与 listMaps：列表与分页

```
$ fj issue search -r labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
5 issues
#5: 实施票 D：改过的标题 (by labadmin)
#4: 研究票 C：CRLF 换行 (by labadmin)
#3: 研究票 B：多行中文 Markdown 与行尾空格 (by labadmin)
#2: 研究票 A：隐藏注释在正文开头 (by labadmin)
#1: 地图：Forgejo 房间探索地图 (by labadmin)

$ fj issue search -r labadmin/forgejo-lab-repo -s closed -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
2 issues
#7: 空正文的票 (by labadmin)
#6: 实施票 D：普通正文 (by labadmin)
```

列表的每一行只有「编号、标题、作者」，没有状态、标签、指派人与时间；默认只列打开的票，按编号从大到小。合并请求不在列表里（服务端日志显示请求带 `type=issues`）。页数超出范围时：

```
$ fj issue search -r labadmin/pagination-repo -p 3 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Page 3 out of 2 pages in total (0 issues)
```

分页行为（在 60 张票的 `labadmin/pagination-repo` 上测的）：

- `-p <页码>`：服务端日志显示请求是 `GET /api/v1/repos/labadmin/pagination-repo/issues?state=open&type=issues&page=1&limit=25`，**每页固定 25 条**，没有改每页条数的参数。第 1 页是 #40 到 #16，第 2 页是 #15 到 #1（第 3 页就是上面那句「超出范围」）。
- `--all`：先发一个不带页码与条数的请求（服务端默认回 30 条），再按服务端默认条数逐页往后取（日志里出现 `…?labels=&type=issues&page=2`），60 张票全部列出，第一行是 `60 issues`。
- `-p 0`：`error: invalid value '0' for '--page <PAGE>': expected a positive integer`，退出码 2。
- 筛选条件：`-l <标签名>`、`-a <指派人>`、`-c <创建人>`、`-s open|closed|all`、`-m <里程碑>`。`-l wayfinder:map -s all` 正确地只列出 #1。**`-l no-such-label` 却列出了全部 5 张打开的票**，服务端对这个接口上不存在的标签名不作筛除。
- 文本检索不可靠：`fj issue search 研究票 -r labadmin/forgejo-lab-repo -s all` 列出了全部 7 张票，包括标题里没有「研究票」三个字的票；用网页接口直接查，`q=CRLF` 能正确地只返回 #4，`q=研究票` 却返回全部 7 张。这是 Forgejo 17.0.2 这个接口对中文检索词的表现，不是 fj 的问题。
- `-s nope`：`error: invalid value 'nope' for '--state <STATE>'` 加 `[possible values: open, closed, all]`，退出码 2。
- 没有匹配结果时，不带筛选条件的第一页输出 `0 issues`，带筛选条件时输出 `Page 1 out of 0 pages in total (0 issues)`。

统计张数没有专门的命令，只能分别用 `-s open --all` 与 `-s closed --all` 各扫一遍，取第一行的数字。

### 3.13 票与合并请求共用编号

```
$ fj pr create 合并请求：把 feature/1 合入 main --base main --head feature/1 --body 这是一条合并请求的正文，含中文。 -r labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
created pull request #8: 合并请求：把 feature/1 合入 main

$ fj pr view labadmin/forgejo-lab-repo#8 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
合并请求：把 feature/1 合入 main #8
By labadmin — Open — +1 -1
From `feature/1` into `main`
> 这是一条合并请求的正文，含中文。
0 comments

$ fj issue view labadmin/forgejo-lab-repo#8 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
合并请求：把 feature/1 合入 main #8
By labadmin — Open — +1 -1
From `feature/1` into `main`
> 这是一条合并请求的正文，含中文。
0 comments

$ fj pr search -r labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
1 pull request
#8: 合并请求：把 feature/1 合入 main (by labadmin)

$ fj pr close labadmin/forgejo-lab-repo#8 -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
Closed issue #8: "合并请求：把 feature/1 合入 main"
```

票与合并请求共用一套编号：#1 到 #7 是票，紧接着建的合并请求拿到 #8。`fj issue view …#8` 不加区分地读出了这条合并请求，`fj pr close` 的成功消息里写的也是 `Closed issue`。合并请求的创建消息落在标准输出（票的创建消息落在标准错误）。

### 3.14 其他跑过的命令

```
$ fj repo view labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
labadmin/forgejo-lab-repo
> Research lab repo for forgejo-cli hands-on tests (#29)

0 stars - 1 watching - 0 forks
5 issues - 1 PR - 0 releases

View online at http://127.0.0.1:3300/labadmin/forgejo-lab-repo

$ fj user view labadmin -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
labadmin 
0 followers — 0 following
labadmin@example.invalid
Joined on Dec 5, 2026

$ fj user search lab -H http://127.0.0.1:3300
[退出码: 0]
--- stdout ---
- labadmin
- labmember
Showing 1—2 of 2 results (1/1)
```

## 四、正文与评论的回显保真

这一节单独回答研究票里最要紧的问题：经 fj 写进去的正文与评论，读回来是否原样。做法是用 Python 把测试正文精确写成字节文件，记下字节数与 sha256，用 `--body-file` 写入，再分别用网页接口和 `fj issue view` 读回比对。

| 对象 | 写入的字节数 | 网页接口读回 | `fj issue view` 读回 |
|---|---|---|---|
| #3 的正文（多行、中文、Markdown 列表、两条 HTML 注释、行尾两个空格、末尾制表符、无末尾换行） | 472 | 472 字节，sha256 与写入前一致，末尾仍是制表符、没有换行 | 内容一致，但每行多了 `> ` 前缀，正文之后多了 fj 自己加的换行与两个空行 |
| #4 的正文（CRLF 换行） | 87 | 字符串里仍含 `\r\n` | **`\r` 全部丢失**，只剩 `\n` |
| #1 的正文（以单个换行结束） | 102 | 与写入前一致 | 末尾换行不可辨（fj 自己也会在正文后补换行） |
| #7 的正文（空） | 0 | 空字符串 | 没有任何正文行 |
| #3 的第 1 条评论（中文、HTML 注释、列表、行尾三个空格、无末尾换行） | 154 | 154 字节，sha256 与写入前一致 | 每行多了 `> ` 前缀，行尾空格仍在 |
| 用 `fj issue edit …#5 body "<多行正文>"` 以位置参数写入的正文 | 472 | 没有单独核对接口，但 `fj issue view …#5` 读回与 #3 逐行一致 | 同 #3 |

结论：写入方向逐字节保真；读出方向除了 `> ` 前缀以外，只有回车符这一种字符会丢。对插件来说，正文里用于记录父子关系的 `<!-- DSH-PARENT: n -->` 标记经 `fj issue view` 读回时是完好的（#2 的正文第一行就是这条标记，读回时显示为 `> <!-- DSH-PARENT: 1 -->`）。要把 `fj issue view` 的输出还原成原文，需要：跳过前两行（标题行与 `By …` 行）、跳过可能出现的标签行、对每一行去掉开头的 `> `、去掉末尾的两个空行与 `<评论数> comments` 行。这样还原出来的正文没有末尾换行，与写入前一致；但正文里原有的回车符已经丢了，末尾是否带换行也无法分辨（空正文与正文完全为空是同一种显示）。

## 五、错误样本

所有错误样本的退出码只有两种：参数写错是 2，服务端拒绝或网络失败是 1。

| 情形 | 命令 | 退出码 | 标准错误原文 |
|---|---|---|---|
| 访问不存在的票 | `fj issue view …#999 -H <主机>` | 1 | `Error: not found: IsErrIssueNotExist` 加 `Location:` 加 `    src/issues.rs:647:17` |
| 编号为 0 的票 | `fj issue view …#0 -H <主机>` | 1 | 同上 |
| 评论序号不存在 | `fj issue view …#3 comment 1 -H <主机>` | 1 | `Error: comment 1 doesn't exist` 加 `    src/issues.rs:859:24` |
| 依赖加到不存在的票 | `fj issue depend add …#5 …#999 -H <主机>` | 1 | `Error: not found` 加 `    src/issues.rs:1340:9` |
| 没有登录，访问私有仓库里的票 | `fj issue view …#1 -H <主机>` | 1 | `Error: not found: The target couldn't be found.` 加 `    src/issues.rs:647:17` |
| 没有登录，列票 / 写评论 / 关票 | `fj issue search -r <仓库>` / `fj issue comment …#3 "<正文>"` / （关票由有权限用户测得） | 1 | 都是 `Error: not found: The target couldn't be found.`，位置分别是 `src/issues.rs:734:32`、`src/issues.rs:963:5` |
| 没有登录，查当前用户 | `fj whoami -H <主机>` | 1 | `Error: unauthorized: token is required` 加 `    src/whoami.rs:20:28` |
| 登录的用户对私有仓库没有权限（labmember） | `fj issue view …#1`、`fj issue search -r <仓库>`、`fj repo view <仓库>`、`fj repo labels <仓库> view`、`fj issue comment …#3 "<正文>"`、`fj issue create … -r <仓库>`、`fj issue depend list …#1`、`fj issue close …#6` | 1 | 都是 `Error: not found: The target couldn't be found.`，位置分别是 `src/issues.rs:647:17`、`734:32`、`src/repo.rs:1719:16`、`src/repo.rs:2039:30`、`src/issues.rs:963:5`、`543:40`、`1373:16`、`1249:22` |
| 被指派的人对仓库没有权限或不存在 | `fj issue assign …#5 labmember` | 1 | `Error: unexpected status code 500 Internal Server Error` 加 `    src/issues.rs:1150:5` |
| 撤依赖边成功 | `fj issue depend remove …` | 1 | `Error: unexpected status code 201 Created` 加 `    src/issues.rs:1360:9`（实际已成功） |
| 令牌权限范围不够 | `fj repo create <名字> -H <主机>`（令牌只有 write:repository、write:issue、read:user） | 1 | `Error: access denied: token does not have at least one of required scope(s): [write:user]` 加 `    src/repo.rs:1436:9` |
| 仓库已存在 | `fj repo create forgejo-lab-repo -H <主机>` | 1 | `Error: status code 409 Conflict` 加 `    src/repo.rs:1436:9` |
| 标签颜色不合法 | `fj repo labels <仓库> create badcolor not-a-color -H <主机>` | 1 | `Error: validation failed: bad color code: not-a-color` 加 `    src/repo.rs:2078:17` |
| 减一个票上没有的标签 | `fj issue edit …#5 labels -r no-such-label -H <主机>` | 1 | `Error: validation failed: label does not exist [label_id: 0, repo_id: 1]` 加 `    src/main.rs:1106:9` |
| 主机不可达或协议不对 | `fj repo labels 127.0.0.1:3300/labadmin/forgejo-lab-repo view` | 1 | `Error: error sending request for url (https://127.0.0.1:3300/api/v1/repos/labadmin/forgejo-lab-repo/labels?)` 加 `Caused by:` 两行与 `    src/repo.rs:2039:30` |
| 不带主机、不在 git 仓库里 | `fj whoami` | 1 | `Error: could not find host, try specifying with --host` 加 `Caused by:` 与 `    src/repo.rs:205:29` |
| 只给票的编号、不给仓库 | `fj issue view 3 -H <主机>` | 1 | ``Error: can't figure out what repo to access, try specifying with `{owner}/{repo}#3` `` 加 `    src/issues.rs:478:43` |
| `fj --version` | — | 2 | `error: unexpected argument '--version' found` 加 `Usage: fj [OPTIONS] <COMMAND>` |
| 给 `issue view` 加 `-r` | `fj issue view 1 -r <仓库> -H <主机>` | 2 | `error: unexpected argument '-r' found` 加 `  tip: to pass '-r' as a value, use '-- -r'` |
| 给 `issue comment` 加 `--body` | — | 2 | `error: unexpected argument '--body' found` 加 `  tip: a similar argument exists: '--body-file'` |
| `--style` 写在子命令后面 | `fj repo labels <仓库> view --style minimal` | 2 | `error: unexpected argument '--style' found` |
| 仓库名写成 `owner/repo` 传给 `repo create` | — | 1 | `Error: validation failed: [Name]: AlphaDashDot` |
| 仓库名不带所有者传给 `repo view` | — | 2 | `error: invalid value 'forgejo-lab-repo' for '[NAME]': repo name should be in the format [HOST/]OWNER/NAME` |
| 票的地址写成网页路径 | `fj issue view http://127.0.0.1:3300/labadmin/forgejo-lab-repo/issues/3` | 2 | `error: invalid value '…' for '<ID>': invalid digit found in string` |
| 页码为 0 | `fj issue search -r <仓库> -p 0` | 2 | `error: invalid value '0' for '--page <PAGE>': expected a positive integer` |
| 状态值不合法 | `fj issue search -r <仓库> -s nope` | 2 | `error: invalid value 'nope' for '--state <STATE>'` 加 `  [possible values: open, closed, all]` |

关于「没有权限」这一行：labmember 对这个私有仓库的任何操作得到的都是「找不到」，与「仓库不存在」是同一句话。原因是 Forgejo 对无权访问的私有仓库统一回 404。fj 不透出服务端返回的说明文字（500 与 409 时也一样），要分辨原因只能看退出码之外的线索或再去查网页接口。

## 六、中英文语言环境对比

同一组命令分别在 `LC_ALL=en_US.UTF-8` 与 `LC_ALL=zh_CN.UTF-8 LANG=zh_CN.UTF-8` 下各跑一次，用 `diff` 逐字节比对标准输出，再单独比对标准错误与退出码：

| 命令 | 标准输出 | 标准错误 | 退出码 |
|---|---|---|---|
| `fj issue view …#3 -H <主机>` | 相同 | — | 相同 |
| `fj issue search -r <仓库> -H <主机>` | 相同 | — | 相同 |
| `fj repo labels <仓库> view -H <主机>` | 相同 | — | 相同 |
| `fj issue depend list …#1 -H <主机>` | 相同 | — | 相同 |
| `fj issue view …#5 assignees -H <主机>` | 相同 | — | 相同 |
| `fj issue close …#6 -H <主机>` | 相同 | — | 相同 |
| `fj whoami -H <主机>` | 相同 | — | 相同 |
| `fj issue view …#999 -H <主机>`（错误样本） | — | 相同 | 相同（都是 1） |
| `fj repo labels <仓库> create badcolor not-a-color -H <主机>`（错误样本） | — | 相同 | 相同（都是 1） |
| `fj issue view 3 -H <主机>`（错误样本） | — | 相同 | 相同（都是 1） |

结论：fj v0.7.0 的输出文字不随语言环境变化，全是英文，中文环境下的原始输出与英文环境逐字节相同。fj 也没有机器可读的输出格式，所以「机器可读格式在中英文环境下的差异」这一项无从测起。

## 七、没做成的项目

- **reopen**：fj v0.7.0 没有重新打开票的命令，帮助树里搜不到「reopen」，所以这一条没有实测输出。
- **getRepoPermissions**：fj v0.7.0 没有查询仓库权限的命令，没有实测输出。
- **initProject 的整条链路**：只跑了 `fj repo create`（建仓库成功），「建仓库、git init、首次推送」整条链路没有跑。
- **`fj issue edit … milestone`**：改里程碑的子命令没有跑。
- **`fj issue create` 不带正文参数**：按帮助说明会打开编辑器，本次实验中它一直等待，60 秒后只能杀掉进程，没有得到它的回包。
- **依赖关系是否在网页上可见**：只核对了网页接口 `/api/v1` 的返回，没有打开浏览器看 Forgejo 的网页界面。
- **真终端里的输出**：本研究的环境没有交互终端，只用 `script` 模拟终端跑了一条命令看颜色码；没有逐条记录终端里的完整输出。

## 八、清理情况

- 实验结束后在 `/tmp/forgejo-lab/` 里执行了 `docker compose down`（没有加 `--volumes`）：容器 `forgejo-lab` 与网络 `forgejo-lab_default` 已删除，退出码 0。编排文件 `docker-compose.yml`、数据目录 `data/`（8.3MB，含 SQLite 数据库、账号与上面列出的那些令牌）、正文样本 `bodies/`、原始记录 `raw/`（`transcript.md` 2415 行、`help-tree.txt`、`help-tree-level3.txt`）与辅助脚本 `run.sh` 都保留在 `/tmp/forgejo-lab/`。中途为了补测分页与筛选条件，用 `docker compose up -d` 把实验服务重新起过一次，测完再次执行了 `docker compose down`。
- 本机其他 Docker 容器（pgvector、minio、openviking、mcp-mysql-mcp、mcp-mysql、mysql8、neo4j）前后状态一致，没有动过。
- fj 的登录项：`fj auth logout 127.0.0.1:3300` 输出 `signed out of 127.0.0.1:3300`，退出码 0；之后 `fj auth list` 输出 `No logins.`，`keys.json` 里的 `hosts` 为空。注意带协议头的写法 `fj auth logout http://127.0.0.1:3300` 会输出 `already not signed in to http://127.0.0.1:3300`、退出码 0，但不会删掉登录项，必须用不带协议头的主机名。fj 自动在 `keys.json` 里记了一条别名 `127.0.0.1` 指向 `127.0.0.1:3300`（不含令牌），fj 没有删除别名的命令，本研究用脚本把这条别名清掉了，现在 `keys.json` 的 `hosts` 与 `aliases` 都是空的。
- forgejo-cli 没有卸载，仍然装着（`brew list --versions forgejo-cli` 输出 `forgejo-cli 0.7.0`）。

## 九、对后续决策的影响

下面是从上面的实测事实直接推出来的影响，按研究票提到的四个决策方向归类。这里只列事实意味着什么，不替决策票拿主意。

- **怎样调用 fj**：每条命令都要带 `-H <主机>`，仓库与票用 `owner/repo#编号` 的写法；fj 要在管道里运行（不分配终端），`--style` 若要用必须写在子命令之前；建票必须带 `--body` 或 `--body-file`，否则会卡在编辑器里；建票之后要另发 `labels` 与 `assign` 两条命令补标签与指派。
- **怎样解析输出**：只能解析人读文本。要合并标准输出与标准错误（建票的消息在标准错误）；要剥掉 `\e[…m` 颜色码；读正文要逐行去掉 `> ` 前缀并截掉头尾固定文字，并且知道回车符已经丢了、末尾换行无法分辨；列表每页固定 25 条，翻页靠 `-p`，取全量靠 `--all`。
- **怎样判断成功与失败**：不能只看退出码。退出码 1 配 `unexpected status code 201 Created` 在撤依赖边时是成功；退出码 0 配 `'…' doesn't exist` 在加标签时是失败；编辑标题、正文、评论成功时没有任何输出，只能回读核对。
- **怎样判断版本**：预检用 `fj version`，输出第一行是 `fj v<版本号>`；`fj --version` 会回退出码 2。
- **24 条操作的缺口**：reopen、getRepoPermissions、listSubIssues、readBudget 在 fj 里没有对应命令；setParent 只能像 Gitea 房间那样把标记写进正文；setBlockedBy 可以改用 Forgejo 自己的依赖关系（网页接口两个方向都能查到），这与 Gitea 房间的做法不同，需要决策票定口径。

## 复跑方法

1. 进入 `/tmp/forgejo-lab/`，执行 `docker compose up -d`，等 `curl http://127.0.0.1:3300/api/v1/version` 有回应。
2. 用容器里的命令生成一枚新令牌并经管道登录：`docker exec -u git forgejo-lab forgejo admin user generate-access-token --username labadmin --token-name <名字> --raw --scopes write:repository,write:issue,read:user,write:user` 的输出直接交给 `fj auth add-token -H http://127.0.0.1:3300`，不要让令牌出现在屏幕或文件里。
3. 用 `/tmp/forgejo-lab/run.sh <标签> <环境说明> <命令…>` 逐条运行本文的命令，它会为每条命令记录命令行、退出码、标准输出与标准错误到 `raw/transcript.md`，按「### <标签>」分节。
4. 测完执行 `fj auth logout 127.0.0.1:3300`（不带协议头）与 `docker compose down`（不加 `--volumes`）。

## 一句话结论

fj v0.7.0 在 Forgejo 17.0.2 上能覆盖 Gitea 房间 24 条操作中的大部分，但它的输出是只给人看的文字：没有机器可读格式，成功与失败不能只看退出码，正文读回带 `> ` 前缀并丢掉回车符，标签颜色以 ANSI 码混进输出，reopen 与仓库权限查询没有对应命令；后面四张决策票需要围绕这些事实定下调用、解析、判错与测试的口径。
