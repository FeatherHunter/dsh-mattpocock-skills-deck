# 研究：在本机 Docker Forgejo 上实测 fj 的真实输出（#29）

研究日期：2026-12-05 起，2026-12-06 扩写。研究票：zhaolj/dsh-mattpocock-skills-deck #29。研究方式：在本机用 Docker 起 Forgejo，用 forgejo-cli（命令名 `fj`）按命令树把能跑的命令逐条跑一遍，把每条命令的退出码、标准输出与标准错误原样录下来，再把读回来的结果与网页接口（`/api/v1`，只用于核对，不是房间将来用的办法）逐字比对。这份笔记只写实测到的事实，每条后面跟着产生它的命令与原始输出；解析方式、版本判定与测试夹具等决定由后面几张决策票拍板。

## 这一版改了什么

第一版（12 月 5 日）只跑了 24 条操作里用得上的命令，约 40 条；这一版把命令树里的命令全部重跑了一遍，第一版里「`fj pr create` 成功消息在标准输出」「`owner/repo#N` 可直接当位置参数」两条已被证伪并替换。这一版按 `fj <命令> --help` 逐层递归得到的**命令树共 204 条命令**，在**两套全新的 Forgejo 17.0.2 环境**里重新跑：

- 主环境：路径 `/tmp/forgejo-lab/`，Forgejo 跑在 `127.0.0.1:3300`。这个环境的网页配置文件后来坏过（第十九章有记录），凡是受它影响的结论都已改用对照环境重做。
- 对照环境：路径 `/tmp/forgejo-lab2/`，同一镜像、`127.0.0.1:3301`，全新建站。凡两套环境结论不同的地方，笔记里分开写。

两份目录里的 `raw/transcript*.md` 是原始记录，`bodies/` 是写进正文的原文，`run.sh` 与 `tr.sh` 是记录脚本，`probe*.sh`、`explore.sh` 是逐条执行的脚本。复跑方法见最后一节。

## 结论先行

**总的来说：fj v0.7.0 没有机器可读输出，也没有每页条数参数，只能解析给人看的英文文字。成功回执有的在标准输出、有的在标准错误、有的干脆没有；失败有的回退出码 1，有的回 0；撤依赖与撤阻塞两条命令成功却回退出码 1。`fj issue view` 读回正文时每行加了 `> `，标题行尾部多一个引号，末尾还有固定两行。写命令的「静默成功」绝大多数是 fj 自己不打字，命令本身已经生效（第十八章有核对）。** 逐条如下，每条附产生它的命令与原始输出。

1. **版本要查 `fj version`，不是 `fj --version`。** `fj --version` 退出码 2，`fj version` 输出 `fj v0.7.0`（第二章第 1 小节）。`fj version --json` 也不存在（退出码 2）。ADR 里写的预检命令需要改。

2. **整棵命令树 204 条，没有 `--json`、`--output`、`--format`、`--raw`、`--limit` 任何一个。** 分页只有 `-p, --page`（默认 1）与 `--all`，每页条数由服务端定（实测 25 条一页）。

3. **票号只在「当前目录的 git 远端指向这台 Forgejo」时才成为位置参数。** `fj issue view 1` 在带 Forgejo 远端的克隆里成功；`fj issue view labadmin/labtest#1` 这类写法和 `-r` 放在票子命令后面都会报 `unexpected argument '-r' found`（第三章）。

4. **依赖与阻塞四条命令：加成功打字，撤边成功回退出码 1。** `depend add`、`block add` 回 `Added 1 dependency to #N` 一类文字；`depend remove`、`block remove` 边确实撤掉，却回退出码 1 与 `Error: unexpected status code 201 Created`（第八章）。

5. **标签与指派都有「退出码 0 但没生效」的分支。** 给票加不存在的标签回 `'名字' doesn't exist` 且退出码 0；`issue create` 没有加标签与指派的参数（`-l`、`-a` 都是退出码 2），建完必须另跑 `issue edit … labels`（第六章与第七章）。

6. **指派到不存在的用户回 500，不是 404。** `issue assign 2 nouser` 回 `Error: unexpected status code 500 Internal Server Error`（src/issues.rs:1150:5）；同理团队命令 `org team create`、`org team member rm` 在两套环境都回 500（第十六章第 1 小节）。

7. **评论序号从 0 起，按时间先后排，不是评论 ID。** `view 1 comment 0` 是第一条评论；越界回 `Error: comment N doesn't exist`（第五章）。

8. **里程碑在 fj 里基本用不起来。** `issue view` 不显示里程碑；`issue edit … milestone <编号>` 回 500；`issue edit … milestone <名字>` 成功但不生效；只有 `--unset` 是幂等的；`milestone create` 必须带 `--state`（第九章）。

9. **合并请求命令必须先知道编号，且有两处 fj 自身的结构缺陷。** `pr view` 要一次读全部改动文件，在「响应不带总条数头」时解析成 null 而失败（主环境所有 `pr view` 都失败，对照环境正常）；`pr status` 在两套环境都因枚举值解析失败；`pr assign/close/merge/...` 传了编号仍会去猜当前分支的合并请求，分支上没有合并请求时直接报 `could not guess pull request number`（第十章）。

10. **写命令基本静默成功。** 仓库标签、组织、团队、用户资料、发布、维基、Actions 变量与秘密等写命令成功时输出为空、退出码 0，回读能看到改动；只有少数几条回执（标签、组织、发布、附件等）在标准输出（第十八章）。

11. **两条用户命令会崩溃。** `user activity` 与 `user following` 在输出时 panic，退出码 101（第十六章第 3 小节）。

12. **票与合并请求共用编号。** 合并请求的命令也能在它自己的编号上读到合并请求；`issue search` 只列票，`pr search` 只列合并请求，两者的 `-s` 默认都只列「打开」的（第十一章）。

13. **语言环境不影响输出。** 同一条命令在中英文环境下逐字节相同（第十二章）。

14. **退出码只有 0、1、2 与崩溃时的 101 四种。** 参数错误是 2（clap），服务端或网络错误是 1（`Error: …` 加 `Location:`），崩溃是 101（第四章）。

## 二、版本与命令树

### 2.1 版本要查 `fj version`

```
$ fj --version
[退出码: 2]
error: unexpected argument '--version' found

Usage: fj [OPTIONS] <COMMAND>

For more information, try '--help'.

$ fj version
[退出码: 0]
fj v0.7.0

$ fj version -v
[退出码: 0]
fj v0.7.0
user agent: forgejo-cli/0.7.0 (https://codeberg.org/forgejo-contrib/forgejo-cli/)
build type: crates.io
    target: aarch64-apple-darwin

$ fj version --json
[退出码: 2]
error: unexpected argument '--json' found
```

`fj version` 的首行永远是 `fj v<版本号>` 这种形式；`-v` 只多出用户代理与构建信息，不输出服务端版本。预编译包首次运行时可能多一行更新提示，首行不受影响（源码 src/version.rs:24-25）。ADR 里写的「预检读 `fj --version`」因此不成立，要改成读 `fj version` 首行。

### 2.2 命令树怎么得到、有多少条

递归执行 `fj <子命令路径> --help`，从输出里的 `Commands:` 段取下一层子命令，直到没有子命令为止：`/tmp/forgejo-lab/dump-help.sh` 产出 `raw/help-tree-full.txt`，命令共 **204 条**，清单在 `raw/commands-full.txt`。顶层命令为：

```
repo  issue  pr  milestone  tag  release  wiki  actions  whoami  auth  user  org  completion  version  help
```

逐层看出来的、与第一版不同的地方：

- `version`、`completion` 是顶层命令，没有 `fj --version`；`auth` 下另有 `login`、`logout`、`add-token`、`use-ssh`、`list`，要 `fj auth --help` 才看得到。
- `issue view` 有 `body`、`comment`、`comments`、`assignees` 四个子视图；`issue edit` 有 `title`、`body`、`comment`、`labels`、`milestone` 五个子命令；`issue depend` 与 `issue block` 各有 `add`、`remove`、`list`。
- `pr` 下有 `search`、`create`、`view`、`status`、`checkout`、`comment`、`assign`、`unassign`、`depend`、`block`、`edit`、`close`、`merge`、`browse`、`review`。
- 仓库层有 `labels view/create/edit/delete`、`units issues/prs/actions/wiki/packages/projects/releases`、`clone/fork/migrate/star/watch/browse/readme/view/edit/delete`。
- 组织层有 `team member/repo add/list/rm`、`label add`、`repo create`、`members`、`activity`、`visibility`。
- 用户层有 `key upload/list`、`gpg upload/list/verify`、`edit name/bio/pronouns/email/location/website/activity`、`block/unblock/follow/unfollow/following/followers/repos/orgs/activity/browse`。

整棵树里**没有**：`reopen`、`issue state`、`export`、`repo list`、`org delete`、`--json`、`--output`、`--format`、`--raw`、`--limit`；有 `-p, --page <PAGE>`（默认 1）与 `--all`。仓库权限查询与预算查询也没有（Gitea 房间的 getRepoPermissions 与 readBudget 两条在 fj 里没有直接对应）。

## 一、实验环境怎么搭的

### 1.1 两套 Docker 环境

主环境 `/tmp/forgejo-lab/docker-compose.yml`：镜像 `codeberg.org/forgejo/forgejo:17.0.2`，容器名 `forgejo-lab`，端口 `127.0.0.1:3300 → 3000`，数据目录挂到 `./data`（重启不丢数据）。管理员 `labadmin`，第二个用户 `labmember`，测试仓库 `labadmin/labtest`。**隔离**：两套环境都只放在 `/tmp` 下，开工前先 `git -C /tmp status` 确认这两处不在任何版本库里，免得有人清理仓库时把数据目录一并删掉。停容器用 `docker compose stop`，删数据用 `docker compose down -v` 并先确认路径；不要用会删掉整个目录的命令，否则数据目录会跟着一起丢。

对照环境 `/tmp/forgejo-lab2/`：同一镜像，容器名 `forgejo-lab2`，端口 `127.0.0.1:3301`，网页安装时新建管理员 `labadmin`（版本 15 起安装页不再要求先起容器再另跑安装命令，这一步在浏览器里点完即可）。

两套环境的区别在「仓库里的数据状态」，不在版本：对照环境的仓库先有远端与 `main` 分支、再建合并请求，主环境的仓库是靠 fj 与接口陆续建起来的。

### 1.2 登录、令牌与一条必须记住的坑

- 登录：`fj auth add-token -H 主机` 的令牌是**可选位置参数**（不带时从 stdin 读），实例：`printf '%s' "$TOKEN" | fj auth add-token -H http://127.0.0.1:3300`，成功只回一行 `new key:`（标准输出）。令牌按「主机名」存，见本章第 3 小节。
- **容器必须用镜像自带的 `git` 用户跑**：`docker exec` 不加 `-u git` 时，Forgejo 会回 `Forgejo is not supposed to be run as root` 并起不来，`forgejo admin user generate-access-token` 于是退化成进一个登录 shell、把提示当令牌回显。这一次误把那段垃圾文字当令牌存进了 fj 的登录文件，后来在笔记里一次都不引用。只要 `docker start forgejo-lab` 用镜像默认用户重启就好。
- 令牌只在机器上生成后直接送进 fj：`docker exec -u git forgejo-lab forgejo admin user generate-access-token -u labadmin --scopes all -t tk<时间戳> --raw`。**没有** `--token-file` 这个参数（`-t` 是令牌名）。
- 每次补测前重新生成一枚新令牌并重登，旧令牌不影响结论。

### 1.3 登录状态存在哪里

`fj auth list` 输出已登录的主机名一行一个（`127.0.0.1:3300`），没登录时标准错误一行 `No logins.`、退出码 0。本机登录文件在 `~/Library/Application Support/forgejo-cli.forgejo-cli/keys.json`（macOS），里面是明文令牌、文件权限 0600。`fj auth logout http://127.0.0.1:3300` 不会退出，只回 `already not signed in to http://127.0.0.1:3300`；要写不带协议头的主机名 `fj auth logout 127.0.0.1:3300`，回 `signed out of 127.0.0.1:3300`。同一主机重复 `auth add-token` 时标准输出 `new key:`、标准错误 `key for 127.0.0.1:3300 already exists`、退出码 0（旧令牌被替换）。

### 1.4 测试数据

主环境：仓库 `labadmin/labtest`（6–13 号票、8 号合并请求、仓库标签 defect / kind/x / bug、里程碑「带里程碑」、tag v1.0.0 / v1.0.1、发布「发布一」「发布二」、组织 `laborg`）。对照环境：同一仓库名，先有 `main` 分支与 `testbr` 分支、由接口建出合并请求 #1；另有票 #2、#4–#8、组织 `laborg`、仓库标签 `bug`、里程碑「里程碑A」。两套环境的命令都在**本地 git 克隆里**跑（`repo/` 与 `fj-clone-probe/`，远端分别是 `http://127.0.0.1:3300/labadmin/labtest.git` 与 `http://127.0.0.1:3301/labadmin/labtest.git`，地址里不带令牌），这样 `fj` 能从 git 远端推断主机与仓库，不必每次写 `-r` 与 `-H`。

### 2.1 版本要查 `fj version`

```
$ fj --version
[退出码: 2]
error: unexpected argument '--version' found

Usage: fj [OPTIONS] <COMMAND>

For more information, try '--help'.

$ fj version
[退出码: 0]
fj v0.7.0

$ fj version -v
[退出码: 0]
fj v0.7.0
user agent: forgejo-cli/0.7.0 (https://codeberg.org/forgejo-contrib/forgejo-cli/)
build type: crates.io
    target: aarch64-apple-darwin

$ fj version --json
[退出码: 2]
error: unexpected argument '--json' found
```

`fj version` 的首行永远是 `fj v0.7.0` 这种 `fj v<版本>` 形式；`-v` 只多出用户代理与构建信息，不输出服务端版本。预编译包首次运行时可能多一行更新提示，首行不受影响（源码 src/version.rs:24-25）。

### 2.2 命令树怎么得到、有多少条

递归执行 `fj <子命令路径> --help`，从输出里的 `Commands:` 段取下一层子命令，直到没有子命令为止：`/tmp/forgejo-lab/dump-help.sh` 产出 `raw/help-tree-full.txt`，命令共 **204 条**，清单在 `raw/commands-full.txt`。顶层命令为：

```
repo  issue  pr  milestone  tag  release  wiki  actions  whoami  auth  user  org  completion  version  help
```

这一版逐层看出来的、与第一版不同的地方：

- `version`、`completion` 是顶层命令，没有 `fj --version`。
- `auth` 下另有 `login`、`logout`、`add-token`、`use-ssh`、`list`，`fj auth --help` 才看得到。
- `issue view` 有 `body`、`comment`、`comments`、`assignees` 四个子视图，`issue edit` 有 `title`、`body`、`comment`、`labels`、`milestone` 五个子命令，`issue depend` / `issue block` 各有 `add/view/remove/list`。
- `pr` 下有 `search`、`create`、`view`、`status`、`checkout`、`comment`、`assign`、`unassign`、`depend`、`block`、`edit`、`close`、`merge`、`browse`、`review`。
- 仓库层有 `labels view/create/edit/delete`、`units issues/prs/actions/wiki/packages/projects/releases`、`clone/fork/migrate/star/watch/browse/readme/view/edit/delete`。
- 组织层有 `team member/repo add/list/rm`、`label add`、`repo create`、`members`、`activity`、`visibility`。
- 用户层有 `key upload/list`、`gpg upload/list/verify`、`edit name/bio/pronouns/email/location/website/activity`、`block/unblock/follow/unfollow/following/followers/repos/orgs/activity/browse`。

整棵树里**没有**：`reopen`、`issue state`、`export`、`repo list`、`org delete`、`--json`、`--output`、`--format`、`--raw`、`--limit`；有 `-p, --page <PAGE>`（默认 1）与 `--all`。仓库权限查询与预算查询也都没有（Gitea 房间的 getRepoPermissions 与 readBudget 两条在 fj 里没有直接对应）。

## 三、怎么让 fj 知道操作哪个主机、哪个仓库、哪张票

这一节是全篇最需要先弄清的事：票子命令（`issue`、`pr`）与合并请求子命令的几个参数顺序和其它命令不一样，写错就是退出码 2 或「猜不到合并请求」。

- **主机**：`-H, --host <HOST>`，写在子命令之后，例如 `fj user view labadmin -H http://127.0.0.1:3300`（主机要带协议头）。
- **仓库**：`-r, --repo [HOST/]OWNER/NAME` 只在部分命令上有；**`issue` 与 `pr` 的子命令没有 `-r`**。在票子命令后面写 `-r` 回：

  ```
  $ fj issue create "探针" --no-template -r labadmin/labtest
  [退出码: 2]
  error: unexpected argument '-r' found
  ```

  于是票子命令定位仓库的办法只有两条：把 `-H` 与本地 git 远端一起用（`fj` 读当前目录的远端推断出 owner/name），或者切换到带 Forgejo 远端的克隆目录里跑（`-C` 也可以指定目录）。
- **票号**：在克隆里是**位置参数**，`fj issue view 1`、`fj issue comment 1 "正文"`、`fj issue edit 1 title 新标题`。**`owner/repo#N` 这种写法不是合法位置参数**，会被当成仓库名去校验：

  ```
  $ fj issue view labadmin/labtest#1
  [退出码: 2]
  error: invalid value 'labadmin/labtest#1' for '[ID]': invalid digit found in string
  ```

  `issue depend add` 的目标同理只能写数字：`fj issue depend add 1 5 6`。
- **合并请求号**：`pr view 1`、`pr close 1` 这类把编号直接当位置参数的命令可以；`pr depend/block add|remove|list`、`pr assign/unassign`、`pr review request` 用 `-p, --pr <PR>` 指定，例如 `fj pr depend add 4 --pr 1`。`-p` 不存在时回 `tip: a similar argument exists: '--pr'`。而且**传了 `--pr` 也仍会先猜当前分支的合并请求**：当前分支在服务端没有对应合并请求时，带 `--pr` 也会失败（主环境 `pr depend add 4 --pr 1` 之所以成功，是因为当时所在分支恰好有合并请求；不带编号、带编号两种情况下的失败都在两套环境里各复现过）：

  ```
  Error: could not guess pull request number, please specify

  Caused by:
      config value 'branch.main.merge' was not found; class=Config (7); code=NotFound (-3)

  Location:
      src/prs.rs:2258:28
  ```

- **在多台主机的登录里**：`-H` 给出的主机在 `fj auth list` 里没有记录时回 `Error: unauthorized: token is required`；既没有 `-H`、当前目录也没有带 Forgejo 的远端时回：

  ```
  Error: no repo info specified
  If you're trying to operate on a repository in the current directory, try adding a remote
  referencing the forgejo instance. …
  Location:
      src/repo.rs:205:29
  ```

这些实测都来自主环境的 `repo/` 克隆（`raw/transcript-round5.md` 的「克隆内」一组与 `probe4.sh` 留下的记录）。
## 四、退出码与错误形状

| 情形 | 退出码 | 标准错误形状 |
|---|---|---|
| 成功 | 0 | 空，或者一条给人看的回执 |
| 参数写错（clap） | 2 | `error: …`、`Usage: …`、`For more information, try '--help'.` |
| 服务端拒绝、找不到、网络失败 | 1 | `Error: …`、空行、`Location:`、缩进的 `src/xxx.rs:行:列` |
| 参数校验失败 | 2 | `error: invalid value '…' for '…': …` |
| 崩溃 | 101 | `thread 'main' panicked at src/…: failed to format localized text` |

示例（全是实测原样）：

```
$ fj tag create v1.0.0        （重名）
[退出码: 1]
Error: status code 409 Conflict

Location:
    src/tag.rs:96:5

$ fj issue assign 2 nouser
[退出码: 1]
Error: unexpected status code 500 Internal Server Error

Location:
    src/issues.rs:1150:5

$ fj user following labadmin  （已关注一人时）
[退出码: 101]
{$user} is following:

thread 'main' panicked at src/user.rs:459:27: failed to format localized text
```

几条要记住的「退出码与事实相反」：

- `issue edit … labels -a <不存在的标签>`：退出码 0，标准输出 `'<名字>' doesn't exist`，标签没挂上。
- `issue edit … labels --rm <不存在的标签>`：退出码 1，`Error: validation failed: label does not exist [label_id: 0, repo_id: 4]`。
- `issue depend remove`、`issue block remove`：边确实撤掉，退出码 1，`Error: unexpected status code 201 Created`（见第八章）。
- `release asset delete`：成功，但同一行回执打印两遍（见第十三章第 4 小节）。
- `issue close <已关闭的票>`：照样回 `Closed issue #N: "标题"`、退出码 0，所以「关闭」是幂等的。

服务端的说明文字基本透不出来：500 只有 `unexpected status code 500 Internal Server Error`，404 只有 `not found: …`；对私有仓库「没有权限」与「不存在」在 fj 这边都是同一句。

## 五、读票：`fj issue view`

### 5.1 默认视图

```
$ fj issue view 1
[退出码: 0]
第一条工单 #1"
By labadmin — Open

> 正文第一行
> 第二行 中文与 <!-- DSH-PARENT: 7 --> 标记


0 comments
```

固定形状：第一行 `<标题> #<编号>"`（**标题行末尾多一个双引号，来自译文模板本身**，localization/en-US/messages.ftl:413-419）；第二行 `By <作者> — <状态>`；有标签时标签名一行一个；空行；正文每行前面加 `> `；然后两个空行；最后一行 `<N> comments`（单数也写 `comments`，译文两支都写 `1 comments`，messages.ftl:420-425）。有指派时多一行 `<N> assignees`。`view 1 body` 与默认视图完全相同，不能只取正文。

### 5.2 子视图

```
$ fj issue view 1 assignees
No one is assigned.

$ fj issue view 2 assignees
Assigned to (2 users):
• 实验室管理员 (labadmin)
• labmember

$ fj issue view 1 comments
实验室管理员 (labadmin) said:
> 改 0 号


实验室管理员 (labadmin) said:
> 一个带缩进的正文样本
> 
> - 列表项一
> - 列表项二
> 
> <!-- DSH-PARENT: 3 -->
```

评论头是 `<全名> (<登录名>) said:`，没有全名时只写登录名；正文同样每行 `> `；评论之间两个空行；没有评论时输出为空、退出码 0。

**评论序号从 0 开始、按时间从早到晚排**，`fj issue view 1 comment 0` 取第一条，`comment 1` 取第二条；越界回 `Error: comment 1 doesn't exist`（src/issues.rs:859:24）。序号是列表位置，不是评论 ID：删改之后位置会变。

### 5.3 找不到票

```
$ fj issue view 9999
[退出码: 1]
Error: not found: IsErrIssueNotExist

Location:
    src/issues.rs:647:17
```

### 5.4 回显保真

正文经 `fj issue view` 读回时每行多了 `> `，空行变成 `> `；中文、Markdown 符号、HTML 注释（包括本仓库用作父子标记的 `<!-- DSH-PARENT: N -->`）、行尾空格都原样保留；回车符 `\r` 会丢掉。写入方向没有改动：经 fj 写进去的正文与评论，用网页接口读出来与写入前逐字节一致（含末尾没有换行、含制表符的文件，样本在 `bodies/`）。

## 六、建票与改票

### 6.1 建票 `fj issue create`

语法：`fj issue create <TITLE>`，标题是位置参数。参数有 `--body`、`--body-file`、`--template`、`--no-template`、`--milestone`、`--web`；**没有** `-l/--label`、`-a/--assignee`、`--title`（写就是退出码 2）。

```
$ fj issue create 位置标题 --no-template --body 位置正文
[退出码: 0]
标准输出：空
标准错误：created issue #9: 位置标题

$ fj issue create 来自文件2 --no-template --body-file /tmp/forgejo-lab/bodies/sample.md
[退出码: 0]
标准错误：created issue #13: 来自文件2
```

成功消息 `created issue #<编号>: <标题>` **落在标准错误**（messages.ftl:408，src/issues.rs:625）。不带 `--body`/`--body-file` 时会打开编辑器，编辑器的提示 `waiting on editor` 也在标准错误；在非交互环境下会卡住（本次实测卡过一次，脚本后来一律套 `timeout`）。`--milestone <名字>` 会照收，但里程碑不存在时也照样建成、不报错（见第九章）。

**房间的硬约束：永不触发编辑器。** 凡是「不给正文就开编辑器」的地方都要主动避开：`issue create` 必带 `--body` 或 `--body-file`（空正文可以用 `--body ""`），`issue edit … body` 必带新正文或 `--unset`，`issue close -w` 必带留言，`issue comment` 必带正文；`pr` 组同理（`pr review` 的成功路径就是「拿编辑器的内容当评论」，房间不走它）。

### 6.2 改标题、改正文

```
$ fj issue edit 1 title 新标题
[退出码: 0]   （标准输出、标准错误都为空）

$ fj issue edit 1 body <全文>
[退出码: 0]   （静默）

$ fj issue edit 1 body --body-file x.md
[退出码: 2]
error: unexpected argument '--body-file' found
Usage: fj issue edit <ISSUE> body [OPTIONS] [NEW_BODY]
```

正文只收位置参数，空正文或含换行的标题会被本地拦住（`msg-issue-edit-title-empty`、`msg-issue-edit-title-no_newlines`，src/issues.rs:997/1000）。不带正文时会把原正文放进编辑器（标准错误 `waiting on editor`），非交互环境下卡住。

### 6.3 关票 `fj issue close`

```
$ fj issue close 3
[退出码: 0]
Closed issue #3: "不用模板"

$ fj issue close 3            （已关闭再关一次）
[退出码: 0]
Closed issue #3: "不用模板"

$ fj issue close 3 -w 关闭留言
[退出码: 0]
Closed issue #3: "不用模板"
```

`-w` 会先写一条评论再关票；`view 3 comments` 能看到这条 `关闭留言`。`-w` 不带留言会打开编辑器。**已关闭的票再关一次不会重复写 `-w` 的评论**（对照环境实测：第二次 `-w` 只看到回执，评论清单里没有第二条）。没有 reopen 命令。

## 七、评论与标签、指派

### 7.1 写评论

`fj issue comment <ISSUE> [BODY]`，成功静默；`--body-file` 可用，`--body` 没有。

```
$ fj issue comment 1 评论一
[退出码: 0]   （静默）

$ fj issue edit 1 comment 0 改 0 号
[退出码: 0]   （静默；`view 1 comment 0` 读回 `改 0 号`）

$ fj issue edit 1 comment 99 x
[退出码: 1]
Error: comment not found
Location:
    src/issues.rs:1085:24
```

### 7.2 加标签、减标签

```
$ fj issue edit 1 labels -a defect -a kind/x
[退出码: 0]   （静默；`view 1` 的标签行出现 defect）

$ fj issue edit 1 labels -a 不存在的标签
[退出码: 0]
'不存在的标签' doesn't exist           ← 在标准输出，标签没挂上

$ fj issue edit 1 labels --rm 不存在的标签
[退出码: 1]
Error: validation failed: label does not exist [label_id: 0, repo_id: 4]
Location:
    src/main.rs:1106:9
```

多个标签要重复 `-a`，不能用逗号连写（逗号会被当成一个名字）。`-a` 与 `--rm` 可以同一条命令里混用。标签名里的 `/`（例如 `kind/x`）照常用。

### 7.3 指派

```
$ fj issue assign 2 labadmin labmember
[退出码: 0]
assigned 2 users to labadmin/labtest#2

$ fj issue unassign 2 labadmin
[退出码: 0]
unassigned 1 user from labadmin/labtest#2

$ fj issue unassign 2 labadmin          （同一人再卸）
[退出码: 0]
unassigned 0 users from labadmin/labtest#2 (user was already not assigned)

$ fj issue assign 2 nouser
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1150:5
```

`issue assign` 是**并集**：先读现有指派人，合并传入的用户，去重后整集写回（src/issues.rs:1113-1150），所以它不能用来删人，删人只能 `unassign`。回执里的 `assigned N users` 是这次新增的人数，`unassigned 0 users … (user was already not assigned)` 是「本来就没指派」。指派到不存在的用户回 500（不是 404），所以「用户不存在」与「服务端故障」在 fj 这边分不出来。

## 八、依赖与阻塞

### 8.1 方向

- `fj issue depend add <票> <目标>…` 的意思是「**<票> 依赖 <目标>**」，也就是目标先做完、票才能做。回 `Added 1 dependency to #1`（多条回 `Added 2 dependencies to #2`）。
- `fj issue block add <票> <目标>` 的意思是「**<票> 阻塞 <目标>**」，是反方向。回 `Added 1 blocking relationship from #6`。
- 两个方向写在服务端是同一张依赖表的两面：给 #6 加「阻塞 #1」之后，`fj issue depend list 1` 会同时列出原来的 #5 与新加的 #6。

```
$ fj issue depend add 1 5
[退出码: 0]
Added 1 dependency to #1

$ fj issue depend list 1
[退出码: 0]
Dependencies of labadmin/labtest — #1
  #5 带里程碑 (open)
  #6 全名形式 (open)          ← block add 6 1 之后多出来的

$ fj issue depend list 5
[退出码: 0]
Dependencies of labadmin/labtest — #5
No dependencies.

$ fj issue block add 6 1
[退出码: 0]
Added 1 blocking relationship from #6

$ fj issue block list 6
[退出码: 0]
Issues blocked by labadmin/labtest — #6
  #1 裸数字改名 (open)

$ fj issue block list 6             （没有阻塞关系时）
[退出码: 0]
Issues blocked by labadmin/labtest — #6
No blockers.
```

列表每行 `  #<编号> <标题> (<状态>)`，状态是 `open` 或 `closed`。

### 8.2 重复、成环与撤边

```
$ fj issue depend add 1 5           （重复加）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1340:9

$ fj issue depend add 5 1           （成环）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1340:9

$ fj issue depend add 1 9999        （目标不存在）
[退出码: 1]
Error: not found
Location:
    src/issues.rs:1340:9

$ fj issue depend remove 1 5        （撤边：边撤掉了，退出码却是 1）
[退出码: 1]
Error: unexpected status code 201 Created
Location:
    src/issues.rs:1360:9

$ fj issue block remove 6 1
[退出码: 1]
Error: unexpected status code 201 Created
Location:
    src/issues.rs:1420:9

$ fj issue depend remove 1 5        （再撤一次，边已经不在了）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1360:9

$ fj issue depend add 5 5           （自依赖：服务端照收）
[退出码: 0]
Added 1 dependency to #5

$ fj issue depend list 5            （自依赖加完之后）
[退出码: 0]
Dependencies of labadmin/labtest — #5
  #5 带里程碑 (open)

$ fj issue block add 5 5            （反方向再试一次：500）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1400:9
```

撤边之后 `depend list` 里确实没有那条了。源码里撤边的成功消息 `Removed 1 dependency from #N` 是写好的（messages.ftl 的 `msg-issue-depend-remove-success`），但服务端对删除回了 `201 Created`，fj 把非 200 当成错误先退出了。**所以「撤边」只能按「撤完再读一遍列表」判断成败，不能看退出码。**

**自依赖与成环不一样**：`depend add 5 5` 被服务端照收（回 `Added 1 dependency to #5`，列表里出现 `#5` 自己）；加完之后同一对再 `block add 5 5` 才回 500，`depend remove 5 5` 仍是「撤掉了却回退出码 1」。`block list 5` 会把自依赖也列出来。房间必须在本地拦住「票依赖自己」与「两个方向同时写同一对票」，否则服务端不会替它拦。合并请求上的 `pr depend/block add|remove` 走的是同一套实现（src/issues.rs:1340/1360/1400/1420），结论相同。

### 8.3 对房间的意义

这是 Gitea 房间没有的能力：Gitea 房间只能把阻塞写进正文标记，Forgejo 上可以直接写进服务端依赖表，两个方向都能读回来。限制是：重复加、成环、撤边都没有可用的退出码信号，需要读列表判断；普通成环由服务端拒绝（500），**自依赖却会被照收**，fj 都不提前检查。所以房间在写依赖前要自己比对：目标票不能是自己，两个方向不能同时写同一对票。

## 九、里程碑

```
$ fj milestone create --state open 里程碑A
[退出码: 0]   （静默）

$ fj milestone search
[退出码: 0]
1 milestone
里程碑A (open) 0 open, 0 closed

$ fj milestone view 里程碑A
[退出码: 0]
里程碑A (open)
0 open, 0 closed
created 12/6/26, updated 12/6/26
no due date

$ fj issue edit 2 milestone 里程碑A
[退出码: 0]   （静默，但 issue view 2 看不到里程碑）

$ fj issue edit 2 milestone 不存在
[退出码: 1]
Error: Could not find the specified milestone
Location:
    src/milestones.rs:350:24

$ fj issue edit 1 milestone 1          （按编号）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1461:13

$ fj issue edit 2 milestone --unset
[退出码: 0]   （幂等）
```

`milestone create` 的 `--state` 是必填（`-s`），取值 `open`/`closed`；`milestone view/edit/delete` 用**标题**定位。`issue view` 不显示里程碑，`issue create --milestone <名字>` 也一样：不存在也不报错，照样建票。结论：里程碑在 fj 的读路径上拿不到，写路径只有 `--unset` 可靠。

## 十、合并请求

合并请求这一组在两套环境里结论不同，分开写。

### 10.1 主环境：`pr view` 解析失败，但编号能读到东西

```
$ fj pr view 8
[退出码: 1]
Error: the response from forgejo was not properly structured

Caused by:
    invalid type: null, expected a sequence at line 1 column 4

Location:
    src/prs.rs:771:17

$ fj pr status 8
[退出码: 1]
Error: the response from forgejo was not properly structured

Caused by:
    unknown variant ``, expected one of `pending`, `success`, `error`, `failure`, `warning`, `skipped` at line 1 column 11

Location:
    src/prs.rs:947:35

$ fj pr view 5                         （票号）
[退出码: 1]
Error: not found: The target couldn't be found.
Location:
    src/prs.rs:2238:13
```

源码里 `view_pr` 先要用 `repo_get_pull_request_files(…).all()` 取「全部改动文件」（src/prs.rs:768-773）；forgejo-api 0.12.0 的 `RepoGetPullRequestFiles` 接口（`/tmp/forgejo-api-0.12.0/src/generated/endpoints.rs:12050-12073`）**不带 `page`/`limit` 参数**，页大小取默认值（`/tmp/forgejo-api-0.12.0/src/lib.rs:1149/1154`）。服务端不带「总条数」响应头（`x-total-count`）时，分页流（`src/lib.rs` 的 `PageStream`，约 1196-1253 行）会继续取下一页，拿到 `null`，于是解析失败。对照环境里同一个二进制对同一个 `pr view 1` 正常，说明这条失败与仓库里的数据状态（服务端是否返回总数头）有关，不是本机专属。

### 10.2 对照环境：合并请求的读、写

```
$ fj pr view 1
[退出码: 0]
测试合并请求 #1
By labadmin — Open — +1 -0
From `testbr` into `main`

> 合并请求正文


0 comments

$ fj pr view 1（合并后）
[退出码: 0]
测试合并请求 #1
By labadmin — Merged — +1 -0
From `testbr` into `main`
bug                                    ← 后加的标签
> 合并请求正文
```

`pr view` 的形状是：`<标题> #<编号>`（没有票的结尾引号）、`By <作者> — <状态> — +<增> -<删>`、\`From `<源分支>` into `<目标分支>`\`、标签行、正文 `> ` 渲染、`N comments`。`pr view 1 comments` 与票的 `issue view … comments` 形状相同。

```
$ fj pr close 1
[退出码: 0]
Closed issue #1: "测试合并请求"          ← 票的复用了「issue」字样，合并请求也一样

$ fj pr close 1                        （合并后再关）
[退出码: 1]
Error: api error: cannot change state of this pull request, it was already merged
Location:
    src/issues.rs:1249:22

$ fj pr merge 1
[退出码: 0]
Merged PR #1 \"测试合并请求\" into `main`    ← 静态文字里真的有反斜杠

$ fj pr merge 1                        （再合一次）
[退出码: 1]
Error: status code 405 Method Not Allowed
Location:
    src/prs.rs:1753:5

$ fj pr edit 1 labels -a bug           （bug 标签还不存在时）
[退出码: 0]
'bug' doesn't exist

$ fj pr unassign labmember --pr 1
[退出码: 0]
unassigned 0 users from labadmin/labtest#1 (all users were already not assigned)

$ fj pr review 1 list
[退出码: 0]
No reviews.

$ fj pr depend add 4 --pr 1
[退出码: 0]
Added 1 dependency to #1

$ fj pr depend list --pr 1
[退出码: 0]
Dependencies of labadmin/labtest — #1
  #4 fj建票-新建 (closed)

$ fj pr block add 4 --pr 1
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/issues.rs:1400:9
```

合并请求的指派读不回来（`pr view` 不显示指派人），`pr assign` 本身回 500（同票的指派到不存在用户）。

### 10.3 `pr status` 在两套环境都失败

```
Error: the response from forgejo was not properly structured
Caused by:
    unknown variant ``, expected one of `pending`, `success`, `error`, `failure`, `warning`, `skipped` at line 1 column 11
Location:
    src/prs.rs:947:35
```

同样的形状在对照环境也出现，所以不是环境问题：fj 把服务端回的提交状态走查结果当成「一个枚举值的列表」来解析，服务端回的形状不是这个。

## 十一、搜索与列表

```
$ fj issue search
[退出码: 0]
6 issues
#6: 全名形式 (by labadmin)
#5: 带里程碑 (by labadmin)
…
#1: 第一条工单 (by labadmin)

$ fj issue search -s closed
[退出码: 0]
1 issue
#3: 不用模板 (by labadmin)

$ fj issue search                       （没有匹配时）
[退出码: 0]
Page 1 out of 0 pages in total (0 issues)

$ fj pr search
[退出码: 0]
1 pull request
#8: 测试合并请求 (by labadmin)

$ fj pr search                          （只有已合并、已关闭的合并请求时）
[退出码: 0]
Page 1 out of 0 pages in total (0 pull requests)
```

- `issue search` 的 `-s` 默认只列「打开」的票，`-s all` 列全部；有内容时首行 `<N> issues`（只有一个写 `1 issue`），每行 `#<编号>: <标题> (by <作者>)`，编号从大到小；没有内容时一行 `Page 1 out of <总页数> pages in total (<N> issues)`。**合并请求不出现在 `issue search` 里**，它们由 `pr search` 列；`pr search` 的 `-s` 默认同样只列打开的，已合并与已关闭的只在 `-s closed`/`-s all` 里出现。
- 每页 25 条，`-p` 翻页、`--all` 全取；没有每页条数参数。
- **按标签筛选只在标签确实挂在票上时才有意义。** 实测：给 5 号票挂上「再来一个」后 `fj issue search -l 再来一个` 回 `1 issue` 并列出 `#5`；筛选依据是标签在仓库里存在、并与票上的标签对上。**标签名写错（仓库里根本没有这个标签）时服务端忽略这一条筛选，回全部票、退出码 0**，例如 `fj issue search -l nosuchlabel` 回 `5 issues` 与全部打开的票；写对一个「暂时没人挂」的标签（如当时仓库里的 `bug`）则回 `Page 1 out of 0 pages in total (0 issues)`。所以房间不能拿「筛选结果为空」或「筛选结果非空」去判断标签是否存在，要先用 `fj repo labels view` 读标签清单。
- **`QUERY` 位置参数按词过滤，中文可用，但不是「标题或正文里含这几个字就命中」的字面匹配。** 复测结果：`fj issue search 完全不存在的中文词` 回 0 条；一个确实出现在 6 张票标题或正文里的中文词（「里程碑」）在对照环境回 7 条，而按网页接口 `q=里程碑` 只该命中 5 条（含合并请求共 9 张里 5 张）——也就是说它既不是子串匹配，也不是等价于接口的 `q`，更像按词切开后做了模糊或分词的检索（Forgejo 的检索索引对中文分词的细节没有在一手文档里查到，本次不下断言）。跨环境比对时，主环境另一套数据上曾把 `q=里程碑` 与 `q=研究票` 都查回全部票，结果与数据有关。第一版子代理笔记把它写成「中文检索词不生效」并不准确：中文词能筛，只是命中集合与字面直觉不一致；房间不要用 `QUERY` 做「有没有这张票」的精确判断，要看结果里的编号。
- 票与合并请求共用编号，所以同一个编号只属于其中一种。合并请求的命令只在合并请求编号上成功（`pr view 5` 回 `not found: The target couldn't be found.`）；反过来在合并请求编号上 `issue view 1` 也能读到这条合并请求（对照环境实测）。
## 十二、语言环境与颜色

- 同一条命令在 `LC_ALL=en_US.UTF-8`、`LC_ALL=zh_CN.UTF-8 LANG=zh_CN.UTF-8`、`LC_ALL=C LANG=C` 三种环境下，标准输出与标准错误逐字节相同、退出码相同（`issue view`、`issue search -s all`、`repo labels view`、`user view` 各跑三遍比对）。源码里标准输出不是终端时固定英文（src/localization.rs:60-77），所以房间不需要设置 `LANG`/`LC_ALL`。第一版的「中英文对比」结论仍然成立。
- 颜色：管道里大多数命令不带 ANSI 转义序列，**但标签名前面的底色会保留**：`fj repo labels view` 输出里每个标签名前带 `\e[48;2;R;G;Bm`（例如 `\x1b[48;2;215;58;74m bug  1`），源码里唯一没关掉颜色的地方在 src/main.rs:965-992。解析标签列表与 M 的标签行时都要自己剥掉 `\e[…m`。`--style minimal` 也剥不掉这一段。
- **在真终端里跑（用 `/usr/bin/script` 造出伪终端实测了 `issue view`、`issue search`、`issue depend list`、`repo view`、`user view`、`milestone search` 六条）**：输出仍是英文，但多了两类东西：颜色转义序列（`issue view`、`user view`、`depend list`、`milestone search` 里出现，`issue search`、`repo view` 没有），以及码位 U+2068/U+2069 这两个「方向隔离」控制字符，它们把每段关键内容包起来，肉眼看不见。房间不要从终端里截 fj 的输出，一律用管道或重定向拿标准输出，这样拿到的是没有这两种东西的纯文字。

## 十三、仓库层与发布

### 13.1 仓库视图、克隆、README

```
$ fj repo view
[退出码: 0]
labadmin/labtest
> 改过的描述

0 stars - 0 watching - 0 forks
6 issues - 0 PRs - 0 releases

View online at http://127.0.0.1:3300/labadmin/labtest

$ fj repo readme
[退出码: 1]
Error: Repo does not have a README
Location:
    src/repo.rs:1864:24

$ fj repo create labadmin/forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 1]
Error: validation failed: [Name]: AlphaDashDot

$ fj repo create forgejo-lab-repo -H http://127.0.0.1:3300
[退出码: 0]
created new repo at http://127.0.0.1:3300/labadmin/forgejo-lab-repo

$ fj repo clone labadmin/labtest /tmp/fj-clone-probe -H http://127.0.0.1:3301
[退出码: 0]
Cloned labadmin/labtest into /tmp/fj-clone-probe
```

`repo create` 的仓库名只收纯名字（`owner/name` 会报 `[Name]: AlphaDashDot`），owner 取当前登录用户。`repo clone` 的路径是第二个位置参数（`-d` 不存在）。

### 13.2 仓库标签

```
$ fj repo labels create bug "#d73a4a"
[退出码: 0]
Successfully created label \e[48;2;215;58;74m bug

$ fj repo labels create bug "#d73a4a"     （重名也照样成功，建出第二个同名标签）
[退出码: 0]
Successfully created label \e[48;2;215;58;74m bug

$ fj repo labels view
[退出码: 0]
\e[48;2;215;58;74m bug  1
  (no description)

\e[48;2;215;58;74m bug  3
  (no description)

\e[48;2;14;138;22m 再来一个  2
  (no description)

$ fj repo labels edit 1 -n bug改
[退出码: 0]
Edited label: \e[48;2;215;58;74m bug改

$ fj repo labels delete 1
[退出码: 0]
Successfully deleted label 1
```

`labels view` 每块「带颜色的名字 + 两个空格 + 标签编号 + 换行 + 两个空格缩进的描述」，块与块之间一个空行；**重名标签服务端照样接受**，名字不能当唯一键，编号才能。`labels create <名字> <颜色>`，颜色是十六进制 `#RRGGBB`；`edit <编号>` 用 `-n` 改名、`-c` 改色、`-d` 改描述（空字符串清空描述）、`-e` 改专属表情、`-a` 改存档状态；`delete <编号>`。

### 13.3 单元开关

`fj repo units issues|prs|actions|wiki|packages|projects|releases -e true|false`，全部静默成功。关掉「工单」单元后 `fj issue` 的建票、搜索照常工作（网页接口的 `has_issues` 开关对 Forgejo 17.0.2 的票接口不生效）；关掉「合并请求」单元后 `pr search` 回 `Error: not found: The target couldn't be found.`（src/prs.rs:1888:29）。所以**不能靠单元开关判断票功能是否可用**。

### 13.4 标签（git tag）与发布

```
$ fj tag create v1.0.0
[退出码: 0]
created tag v1.0.0

$ fj tag create v1.0.0                 （重名）
[退出码: 1]
Error: status code 409 Conflict
Location:
    src/tag.rs:96:5

$ fj tag list
[退出码: 0]
v1.0.1
v1.0.0

$ fj tag view v1.0.0
[退出码: 0]
v1.0.0
d7eaba5134d98cfe7cd168bcf049e4049547e5c1

> init

$ fj tag view v9.9.9
[退出码: 1]
Error: not found: v9.9.9
Location:
    src/tag.rs:123:15

$ fj tag delete v1.0.1
[退出码: 0]
deleted tag v1.0.1

$ fj tag delete v9.9.9
[退出码: 1]
Error: not found: The target couldn't be found.
Location:
    src/tag.rs:102:5
```

```
$ fj release create 发布一 -t v1.0.0 --body 说明
[退出码: 0]
Created release 发布一

$ fj release create 发布二 --create-tag --body 说明二
[退出码: 0]
Created release 发布二

$ fj release create 发布三 -t v1.0.0 --create-tag
[退出码: 1]
Error: `--tag` and `--create-tag` are mutually exclusive; please pick just one
Location:
    src/release.rs:218:13

$ fj release list
[退出码: 0]
发布二 
发布一                                 ← 第一行末尾有一个空格

$ fj release view 发布一
[退出码: 0]
发布一
By labadmin on December 6, 2026

> 改过


4 assets
- renamed.txt
- sample.txt
- source.zip
- source.tar.gz

$ fj release edit 发布一 --body 改过
[退出码: 0]                             （静默）

$ fj release asset create 发布一 /tmp/forgejo-lab/sample.txt renamed.txt
[退出码: 0]
Added attachment `renamed.txt` to 发布一

$ fj release asset download 发布一 sample.txt
[退出码: 0]
Downloaded sample.txt

$ fj release asset delete 发布一 renamed.txt
[退出码: 0]
Removed attachment `renamed.txt` from 发布一
Removed attachment `renamed.txt` from 发布一     ← 同一行打印两遍（src/release.rs:507 与 :508）

$ fj release asset delete 发布一 nope.txt
[退出码: 1]
Error: asset not found
Location:
    src/release.rs:498:24

$ fj release delete 发布二
[退出码: 0]                             （静默）
```

发布用**名字**定位（不是编号），同名发布会成功建第二条（服务端不拦）；`release view` 的附件列表自动带 `source.zip` 与 `source.tar.gz` 两个源码包，它们不是用户上传的。

## 十四、维基

```
$ fj wiki contents
[退出码: 1]
Error: not found: The target couldn't be found.
Location:
    src/wiki.rs:84:17

$ fj wiki view Home
[退出码: 1]
Error: not found: The target couldn't be found.
Location:
    src/wiki.rs:102:16

$ fj wiki clone
[退出码: 1]
Error: could not read refs from remote repository; class=Net (12); code=Eof (-20)
Location:
    src/repo.rs:1994:22
```

即使先用 `fj repo units wiki -e true` 打开维基单元、并且在网页里设了默认分支，四个维基命令仍然报找不到。Forgejo 的维基仓库要等网页上建出第一个页面才有内容，本次没有做这一步，所以**维基命令在空仓库上的行为已知、有页面时的行为未测**。`fj wiki` 只有 `contents`、`view`、`browse`、`clone` 四个子命令，没有写维基的命令。

## 十五、Actions

```
$ fj actions variables list
[退出码: 0]                             （没有变量时静默）

$ fj actions variables create V2 a
[退出码: 0]                             （静默）

$ fj actions variables list             （建完）
[退出码: 0]
V3 = 值3

$ fj actions variables create V2 b      （重名）
[退出码: 1]
Error: unexpected status code 409 Conflict
Location:
    src/actions.rs:302:32

$ fj actions variables create V2 b -f   （-f 也不能强制覆盖）
[退出码: 1]
Error: unexpected status code 409 Conflict
Location:
    src/actions.rs:302:32

$ fj actions tasks
[退出码: 0]
0 tasks

$ fj actions secrets create S3 值
[退出码: 0]                             （静默；秘密值不回显）

$ fj actions dispatch 不存在.yml main
[退出码: 1]
Error: not found: workflow not found
Location:
    src/actions.rs:366:5
```

`actions variables create <名字> [值]`、`actions secrets create <名字> <值>`、`actions dispatch <工作流文件> <分支>`。变量重名不能覆盖，只能先 `delete`。

## 十六、组织与用户

### 16.1 组织

```
$ fj org view laborg
[退出码: 0]
组织新全名 (laborg) - Public
 1  member -  1  team

> 改过2

$ fj org list
[退出码: 0]
- laborg
- laborg2
- laborg4
标准错误：Page 1 of 1

$ fj org create lab4 --full-name 组织说明
[退出码: 0]
created new public org 组织说明 (lab4)
（账户在网页上把创建组织设成「仅管理员」时）
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/org.rs:329:19

$ fj org edit laborg --full-name 新全名
[退出码: 0]                             （静默；org view 回读生效）

$ fj org visibility laborg --set private
[退出码: 0]
You are now a private member of laborg

$ fj org members laborg
[退出码: 0]
- labadmin
标准错误：Page 1 of 1

$ fj org label add laborg 组织标签 "#fbca04"
[退出码: 0]
Created new label \e[48;2;251;202;4m 组织标签

$ fj org repo create laborg lorepo2
[退出码: 0]
created new repo at http://127.0.0.1:3301/laborg/lorepo2

$ fj org repo list laborg
[退出码: 0]
- laborg/lorepo2
标准错误：Page 1 of 1

$ fj org team list laborg
[退出码: 0]
- Owners

$ fj org team create laborg team3
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/org/team.rs:337:20

$ fj org team member add laborg Owners labmember
[退出码: 1]
Error: not found: GetUserByName
Location:
    src/org/team.rs:629:5

$ fj org team member list laborg Owners
[退出码: 0]
- labadmin
标准错误：Page 1 of 1

$ fj org team member rm laborg Owners labadmin
[退出码: 1]
Error: unexpected status code 500 Internal Server Error
Location:
    src/org/team.rs:644:5

$ fj org team repo add laborg Owners lorepo2
[退出码: 0]
Added laborg/lorepo2 to team Owners

$ fj org team repo list laborg Owners
[退出码: 0]
- laborg/lorepo2
标准错误：Page 1 of 1
```

分页信息（`Page 1 of 1`）**写在标准错误**上，标准输出只有列表本身。`org edit` 可以改全名、可见性、网址、地点、描述；`org visibility <组织>` 是查「当前登录用户在这个组织里的成员可见性」，加 `--set private|public` 改。团队命令里除了创建与删成员，其余可用；`org team member add` 报 `GetUserByName` 是服务端对「把用户加进团队」的接口返回的问题，两套环境一致。

### 16.2 用户

```
$ fj user view labadmin
[退出码: 0]
新名字  — 他
0 followers — 0 following
https://example.org — labadmin@example.invalid

> 改过的简介


Joined on Dec 6, 2026

$ fj user search labadm
[退出码: 0]
- labadmin
Showing 1—1 of 1 results (1/1)

$ fj user repos labadmin
[退出码: 0]
- labadmin/labtest
Showing 1—4 of 4 results (1/1)

$ fj user orgs labadmin
[退出码: 0]
- lab4 - "组织说明"
4 organizations

$ fj user followers labadmin
[退出码: 0]
labadmin has no followers

$ fj user follow labmember
[退出码: 0]
Followed labmember

$ fj user unfollow labmember
[退出码: 0]
Unfollowed labmember

$ fj user block labmember
[退出码: 0]
Blocked labmember

$ fj user unblock labmember
[退出码: 0]
Unblocked labmember

$ fj user key list
[退出码: 0]
total keys: 0

$ fj user key upload /tmp/forgejo-lab/not-a-key.pub -t mykey
[退出码: 1]
Error: validation failed: Invalid key content: extractTypeFromBase64Key: invalid key format: not enough length 211
Location:
    src/user.rs:1207:15

$ fj user gpg upload /tmp/forgejo-lab/not-a-key.pub
[退出码: 1]
标准输出：Exporting key...
标准错误：Error: No such key found!
Location:
    src/user.rs:1351:5

$ fj user edit email -a labadmin2@example.invalid
[退出码: 1]
Error: validation failed: Email address has been used: …
Location:
    src/user.rs:982:9
```

`user edit` 的 `name`、`bio`、`pronouns`、`location`、`website`、`activity --visibility hidden|public` 全部静默成功（`private` 不是合法值，退出码 2）。`user key upload` 的文件是 SSH 公钥，`-t` 是标题；`user gpg upload` 收 GPG 公钥块。

**坏 GPG 文件会在服务端留下一条空键**：上一条 `gpg upload` 退出码 1，但服务端确实多了一条没有内容的 GPG 键（事后用接口查出来并逐条删除）。房间若要用这条命令，必须先确认上传内容。

### 16.3 两条会崩溃的命令

```
$ fj user activity labadmin
[退出码: 101]
标准输出：labadmin deleted tag {$tag_name} from labadmin/labtest
标准错误：Resolver error: Unknown variable: $tag_name

thread 'main' panicked at src/user.rs:837:13: failed to format localized text

$ fj user following labadmin
[退出码: 101]
标准输出：{$user} is following:
标准错误：thread 'main' panicked at src/user.rs:459:27: failed to format localized text
```

译文模板里的变量名漏了 `$`，格式化时找不到变量直接 panic。`user activity` 在有任何活动记录时就会崩，`user following` 在关注了至少一人时崩。

## 十七、对照：Gitea 房间 24 条操作在 fj 里的落点

| 操作 | fj 命令 | 结论 |
|---|---|---|
| preflight | `whoami`、`version` | `whoami` 回 `currently signed into <登录名>@<主机>`；版本用 `fj version` 首行 |
| list | `issue search` | 默认只列打开的，`-s all` 全列，每页 25 条 |
| get | `issue view` | 正文带 `> ` 渲染，标题行尾部多引号，评论要另取 |
| getDependencies | `issue depend list`、`issue block list` | 两条方向都能读，不需要正文标记 |
| create | `issue create` | 成功消息在标准错误；无标签、无指派参数 |
| close | `issue close` | 幂等 |
| reopen | —— | 没有命令 |
| comment | `issue comment` | 静默成功；`--body-file` 可用 |
| update | `issue edit title/body` | 静默；正文只收位置参数 |
| setLabels | `issue edit … labels -a/--rm` | 加不存在的标签退出码 0；减不存在的标签退出码 1 |
| setAssignees | `issue assign/unassign` | assign 是并集；指派人不存在回 500 |
| setParent | —— | Forgejo 没有原生父子票；只能继续用正文标记（`<!-- DSH-PARENT: N -->` 读回完好） |
| setBlockedBy | `issue depend/block add/remove` | 服务端原生依赖表；撤边成功却退出码 1 |
| counts | `issue search` 首行或分页尾行 | 打开/关闭要分两次查 |
| listPage | `-p`/`--all` | 无条数参数 |
| listLabels | `repo labels view` | 标签名带 ANSI 底色；重名标签存在，需用编号 |
| setLabelColors | `repo labels create/edit/delete` | 编号定位 |
| getCurrentUser | `whoami` | 一行文字 |
| getRepoPermissions | —— | 没有命令 |
| listSubIssues | —— | 没有子票概念 |
| initProject | —— | 没有命令 |
| ensureLabelColorsFile | —— | 没有命令 |
| readBudget | —— | 没有命令 |
| listMaps | `issue search` | 地图就是带标签的票，接回房间自己的筛选 |

## 十八、写命令大多很安静，静默成功要回读确认

这一版把「写命令成功但没有任何输出」的都跑了一遍并立刻回读。回读全部看到改动，所以**静默不等于没执行**：

| 命令 | 回读看到的变化 |
|---|---|
| `issue edit 1 title` / `issue edit 1 body` | `issue view 1` 的标题行与正文变了 |
| `issue comment` / `issue edit … comment 0` | `issue view … comments` 出现了新评论/改后的评论 |
| `issue assign` / `unassign` | `issue view … assignees` 的人数变了 |
| `issue close` | `issue view` 的状态变 `Closed` |
| `repo units … -e true/false` | 关合并请求单元后 `pr search` 失效（见第十三章第 3 小节） |
| `org edit …`、`org edit --full-name` | `org view` 的全名、描述、网址变了 |
| `org visibility --set` | 下次 `org visibility` 回 `You are a private member of …` |
| `user edit name/bio/pronouns/location/website` | `user view` 五项都变了 |
| `user edit activity --visibility hidden/public` | 静默；网页上「活动可见性」变化 |
| `milestone create` | `milestone search` 多一条 |
| `release edit`、`release delete` | `release view` 的正文变了、`release list` 少一条 |
| `actions variables create`、`actions secrets create` | `actions variables list` 出现新变量 |

**有回执、且在标准输出里的**：各类读命令、`issue assign/unassign`、`issue close`、`issue depend/block add/list`、`repo labels create/edit/delete/view`、`release create/list/view/asset`、`tag create/list/view/delete`、`org view/list/create/edit/visibility/members/label/repo/team`、`user view/search/repos/orgs/follow/followers/follow/unfollow/block/unblock`、`pr view/search/close/merge/depend list`、`wiki`（有页面时未测）。**有回执、但在标准错误里的**：`issue create` 的 `created issue #…`、`org list` / `org members` 等列表命令的 `Page N of M`、`auth add-token` 的「已有登录」提示。**完全没有回执的**：`issue edit` 全部子命令、`issue comment`、`issue browse`、`repo units`、`release edit/delete`、`actions variables/secrets create`、`user edit` 全部子命令（`email` 除外）、`milestone create`、`pr status`（失败）。

## 十九、环境故障与清理

- 主环境在 12 月 6 日一度以 root 身份跑 Forgejo（`docker exec` 没带 `-u git`），之后的 `generate-access-token` 退化成登录 shell、输出垃圾。这段时间的令牌都作废重发，登录文件也被重新覆盖。受影响的合并请求类命令已全部在对照环境重做。
- 主环境的 `pr view` 全部失败（见第十章），同一二进制在对照环境正常；差异在仓库数据与服务端返回的总数头，而不是 fj 版本或本机。
- 测试过程中两次卡住：`issue create` 不带正文打开了编辑器；`--milestone` 那条补测脚本连续跑时卡过。之后所有脚本都给 fj 套了 `timeout 60`。
- 收尾后又补跑了一轮（2026-12-06 12:25 前后）：对照环境补测按标签筛选与中文查询，主环境补测自依赖；两处容器先 `docker compose up -d` 再补跑，跑完重新停掉。这一轮的记录分别追加在 `forgejo-lab2/raw/transcript.md` 与 `forgejo-lab/raw/transcript.md` 末尾。
- `user gpg upload` 用坏文件失败（退出码 1）之后，服务端可能已经多出一条内容为空的 GPG 键；写测试或复跑时别把失败当成「什么都没发生」，必要时到网页上核对并清理。
- **有回执、只在标准错误里、标准输出为空的**：`fj issue templates`。两座测试仓库都没有模板与联系信息时回 `No issue templates or contact info.` 以及 `'--no-template' is allowed`，退出码 0。
- 有一小块只在网页上成立或只在服务端出现的行为，是用接口核对过的，没有逐一打开网页界面确认：例如网页上「活动可见性」的切换（第十六章第 2 小节）。
- 收尾：两套环境的容器都停掉，数据目录 `data/` 保留在 `/tmp/forgejo-lab/` 与 `/tmp/forgejo-lab2/`；fj 的登录文件里已把两台实验主机的条目注销。仓库与笔记里没有任何令牌原文。
- 收尾之后又补跑了一轮（2026-12-06 12:25）：重新起了两套环境，测自依赖（第八章第 2 小节）、标签筛选与中文检索（第十一章）、伪终端下的输出（第十二章）、`issue templates`（本章与第十八章）。补跑完再次停掉容器、注销登录。子代理提出「中文检索」两套数据结论不一致后，又第三次起对照环境核对并改写该条（只动笔记，不改结论方向）。

## 二十、没测到的部分

- Forgejo 网页上建出第一个维基页面之后的 `wiki` 命令（本次只测到空仓库上的报错）。
- 需要 Actions runner 才能跑起来的 `actions dispatch` 成功路径。
- `pr status` 在「提交状态确实存在」的合并请求上的形状（本次只有失败形状）。
- `user gpg upload` 成功收下真实 GPG 公钥之后的回执与 `gpg verify`（本次只用坏文件测了失败分支）。
- 账户层把「创建组织」设成「仅管理员」时的 `org create`（见第十六章第 1 小节），这条只在主环境出现，对照环境账户是新建的。

## 二十一、对后续决策的影响

1. 房间只能解析 fj 给人看的英文文字；解析规则要按本文每一节的固定形状写，并配实测回包做夹具。
2. 判断成败不能只看退出码：要额外识别 `'X' doesn't exist`（标准输出、退出码 0）与 `unexpected status code 201 Created`（撤边、退出码 1）两类「与退出码相反」的情况；撤边、关票、改标签之后都应以一次回读为准。
3. `created issue #N` 在标准错误里；`issue create` 建完还要 `issue edit … labels`、`issue assign` 才能挂标签与指派。
4. 票子命令不能写 `-r` 与 `owner/repo#N`，房间必须在带 Forgejo 远端的克隆目录里工作（或者用 `-C` 指向一个），靠 git 远端推断仓库。
5. 合并请求命令会去猜当前分支的合并请求，对合并请求编号操作时要避开这一点；`pr view` 在部分数据状态下会失败。房间不依赖合并请求命令的话影响有限，但要写进文档。
6. 里程碑读不回来、`user activity`/`user following` 会崩、`org team create` 与 `org team member add/rm` 在 17.0.2 上不可用，房间不应依赖它们。
7. reopen、getRepoPermissions、initProject、ensureLabelColorsFile、readBudget、原生父子票在 fj 里没有对应命令，房间要么明确不支持，要么另找办法（Gitea 房间的正文标记仍可沿用）。
8. 自依赖会被服务端照收，房间在写依赖前要自己拦住「票依赖自己」；按标签筛选不能用来判断标签是否存在，要先读标签清单。

## 二十二、复跑方法

补跑几条容易落空的命令：

```
cd /tmp/fj-clone-probe && LC_ALL=en_US.UTF-8 fj issue search -l nosuchlabel     # 标签名写错：服务端忽略筛选，回全部票
cd /tmp/fj-clone-probe && LC_ALL=en_US.UTF-8 fj issue search 完全不存在的中文词   # 空结果
cd /tmp/fj-clone-probe && LC_ALL=en_US.UTF-8 fj issue search 里程碑        # 命中数不等于字面含该词的票数
cd /tmp/forgejo-lab/repo && fj issue depend add 5 5 && fj issue depend list 5 && fj issue depend remove 5 5   # 自依赖
```

1. `cd /tmp/forgejo-lab && docker compose up -d`（或者 `cd /tmp/forgejo-lab2 && docker compose up -d`），等 `curl -s http://127.0.0.1:3300/api/v1/version` 能回版本号。
2. 用 `docker exec -u git forgejo-lab forgejo admin user generate-access-token -u labadmin --scopes all -t tk$(date +%s) --raw` 生成令牌，再 `printf '%s' "$TOKEN" | fj auth add-token -H http://127.0.0.1:3300`。
3. 在带 Forgejo 远端的克隆目录里，用 `/tmp/forgejo-lab/tr.sh <标签> fj <命令…>` 逐条运行本文的命令，它会为每条记录命令行、退出码、标准输出与标准错误到 `raw/transcript.md`，按「### <标签>」分节。所有 fj 调用都套 `timeout 60`，建票都要带 `--body` 或 `--body-file`，否则会打开编辑器卡住。
4. 完整命令清单与逐条帮助在 `raw/help-tree-full.txt`、`raw/commands-full.txt`。

## 一句话结论

fj v0.7.0 能覆盖 Gitea 房间大部分读写操作，依赖关系还能直接写进服务端；但它的输出全是给人看的文字，回执位置、退出码与事实之间有多处不一致，票命令又只能靠克隆目录推断仓库——房间必须按本文的固定形状做解析，并配「写后回读」的校验，才不至于把没生效的操作当成成功。
