# 研究：forgejo-cli v0.7.0 的命令面、配置文件与输出格式（#31）

> 本文件只写从一手来源读到的事实。来源有三类：forgejo-cli v0.7.0 标签的源码（下文写成 `src/…:行号`，路径相对于源码目录；标签对应提交 `d014eb8ed5ff8b5793e135f2b4b99a5fb5793c2b`）、forgejo-cli 项目自己的维基与版本发布说明（写成完整链接）、以及 forgejo-cli 所依赖的三个程序库的源码（`forgejo-api` 0.12.0、`eyre` 0.6.14、`clap` 4.6.7、`directories` 6.0.0，版本号取自 `Cargo.lock`；下文写成 `依赖名 版本 文件:行号`）。每条结论后面紧跟来源；查不到的写「未查到」并说明查过哪里。本研究只读源码与文档，没有安装 forgejo-cli，也没有向任何 Forgejo 实例发过请求，所以凡是「实际运行会打印什么」的结论都是从代码推出来的，不是观察到的。

## 结论先行

**forgejo-cli v0.7.0 没有任何机器可读的输出，插件只能解析固定的英文文本行；它的大部分行为与 Gitea 房间今天依赖 tea 的做法不一样，有几处必须改票面或 ADR 的预设。**

对后续四张决策票影响最大的发现，按重要程度排列：

1. **没有机器可读输出。** 全部源码里没有 `--json`、`--output`、`--format`、`--raw`、`--limit` 这类选项；`json` 一词只出现在保存登录文件的代码里（`src/keys.rs:28-56`、`src/main.rs:1090`、`src/user.rs:708`）。所有命令的输出都是给人看的、经过翻译的文字，没有稳定的字段分隔符。
2. **非交互调用时输出固定为英文。** 语言只在标准输出是终端时才取自环境变量 `LC_MESSAGES`、`LANG`；标准输出被管道接走时一律用英文消息表（`src/localization.rs:60-77`），同时样式固定为不带颜色与特殊字符的 minimal（`src/main.rs:405-413`）。插件从管道里读到的永远是英文，这是能做文本解析的前提。
3. **查看版本只有 `fj version` 子命令。** 根命令没有给 clap 设置版本号，`fj --version` 是用法错误（标准错误、退出码 2）。`fj version` 第一行固定是 `fj v0.7.0`（`src/version.rs:24-25`）。ADR `docs/adr/20261205-forgejo-own-room.md` 决定二写的「预检读取 `fj --version`」需要改成 `fj version`。
4. **成功与失败的信号不在统一位置。** 建票成功的消息写在标准错误（`src/issues.rs:625`）；评论、改标题、改正文成功后什么都不输出（`src/issues.rs:944-974`、`src/issues.rs:976-1063`）；`fj issue edit labels --add` 遇到不存在的标签时把提示写在标准输出并且退出码为 0（`src/main.rs:1057-1123`）。所以不能靠「标准错误为空」或「有输出」判断成败，只能靠退出码加逐条命令的固定文字。
5. **退出码只有三种，错误类别只能从标准错误的文字区分。** 用法错误退出码 2；运行期错误退出码 1，格式是 `Error: <错误>` 后接 `Caused by:`；成功是 0。未登录、无权限、找不到三种情况在票的读写接口上分别写成 `unexpected status code 401 Unauthorized`、`access denied: <服务器消息>`、`not found: <服务器消息>`（见第五节）。
6. **与 Gitea 房间 24 条操作对照，fj 缺六样东西，多一样东西。** 缺：重新打开票的命令、把指派人整集替换的命令、每页条数参数 `--limit`、查询当前用户在仓库里权限的命令、修改票时的并发保护、建票时直接带标签与指派人的参数。多：票与票之间的依赖和阻塞关系有原生命令 `fj issue depend` 与 `fj issue block`，不需要再靠正文里的文字行。完整对照见第九节。
7. **标签颜色读不出来。** fj 从不把标签颜色以文本打印，唯一出现的地方是一段写死的终端背景色转义序列，而且标准输出不是终端时这段序列仍然存在（`src/main.rs:965-992`）。Gitea 房间的 `listLabels`（带颜色）与 `setLabelColors` 在 fj 上无法照搬，需要决策票定替代做法。
8. **评论没有编号。** `fj issue view comments` 每条评论只打印作者与正文，不打印评论编号与时间（`src/issues.rs:849-932`、`localization/en-US/messages.ftl:463-468`）；编辑评论用的是从 0 开始的序号（`src/issues.rs:1065-1111`）。Gitea 房间 `get` 操作回传评论编号的做法在 fj 上做不到。
9. **仓库识别可以在 git 工作目录里自动完成，也可以显式指定。** 显式写法是 `--host <主机>` 加 `--repo [主机/]所有者/仓库`，`fj issue` 还接受 `--remote <远端名>`（`src/main.rs:38-54`、`src/issues.rs:19-26`、`src/repo.rs:24-209`）。
10. **分页固定每页 25 条。** `fj issue search` 用 `--page <页码>` 或 `--all`，二者互斥，没有 `--limit`（`src/issues.rs:104-136`、`src/prs.rs:441`）。

## 一、命令面：与 Gitea 房间 24 条操作对应的 fj 子命令

### 1.1 命令的总体结构

- 根命令 `fj` 的全局参数有三个：`--host/-H <主机>`（可以写在任何位置）、`--cwd/-C <目录>`（先切换工作目录）、`--style fancy|minimal`（只有长写法）（`src/main.rs:38-54`）。`fj issue` 自己另有一个全局参数 `--remote/-R <远端名>`（`src/issues.rs:19-26`）。
- 与票有关的一级子命令是 `fj issue`，与仓库标签有关的是 `fj repo labels`，与登录有关的是 `fj auth`，与当前用户有关的是 `fj whoami`（`src/main.rs:56-75`、`src/repo.rs:514-521`、`src/auth.rs:11-26`）。
- 票的写法有两种：`<编号>`，或 `<所有者>/<仓库>#<编号>`，后者还可以再带主机前缀；解析时按最后一个井号拆开，编号按无符号 64 位整数解析（`src/issues.rs:158-177`）。

### 1.2 `fj issue` 的全部子命令与参数（`src/issues.rs:17-261`）

| 子命令 | 参数 | 备注 |
| --- | --- | --- |
| `create` | 位置参数 `<标题>` 或 `--web`，二者必居其一；`--body <正文>`；`--body-file <路径>`；`--template <名称>`；`--no-template`；`--milestone <名称>`；`--repo/-r [主机/]所有者/仓库` | `--body` 与 `--template` 互斥，`--body-file` 与 `--body` 互斥，`--no-template` 与 `--template` 互斥。没有标签与指派人参数（`src/issues.rs:30-63`）。 |
| `view` | `<票>`，可带子命令 `body`、`comment <序号>`、`comments`、`assignees`；不带子命令时等同 `body` | 输出见第三节（`src/issues.rs:137-143`）。 |
| `comment` | `<票> [正文]`，正文是位置参数；`--body-file <路径>` | 正文与文件都不给就打开编辑器（`src/issues.rs:70-81`）。 |
| `edit title` | `<票> [新标题]` | 新标题不给就打开编辑器（`src/issues.rs:225-256`）。 |
| `edit body` | `<票> [新正文]` | 同上。 |
| `edit comment` | `<票> <序号> [新正文]` | 序号从 0 开始（`src/issues.rs:1065-1111`）。 |
| `edit labels` | `<票> [--add/-a <名字>]... [--rm/-r <名字>]...` | 维基把移除写成 `--remove`，以源码的 `--rm` 为准（`src/issues.rs:245-249`）。 |
| `edit milestone` | `<票> <名称>` 或 `<票> --unset/-u` | 只接受名称，不接受编号（`src/issues.rs:250-256`）。 |
| `assign` / `unassign` | `<票> <用户名>...` | 增量，不是整集替换（`src/issues.rs:82-95`）。 |
| `close` | `<票> [--with-msg/-m [消息]]` | `-m` 后面不带值会打开编辑器（`src/issues.rs:96-103`）。 |
| `search` | `[查询词]`；`--repo/-r`；`--labels/-l <逗号分隔>`；`--creator/-c`；`--assignee/-a`；`--state/-s open\|closed\|all`（默认 open）；`--page/-p <页码>`（默认 1）；`--all`；`--milestones/-m` | `--page` 与 `--all` 互斥；只列工单，不列合并请求（`src/issues.rs:104-136`、`src/issues.rs:704-786`）。 |
| `depend add\|remove` | `<票> <目标票>...` | 目标至少一个（`src/issues.rs:270-326`）。 |
| `depend list` | `<票>` | 列出这张票依赖的票，也就是阻塞它的票。 |
| `block add\|remove` | `<票> <目标票>...` | 让 `<票>` 阻塞目标票。 |
| `block list` | `<票>` | 列出被这张票阻塞的票。 |
| `templates`、`browse` | `templates --repo/-r`；`browse <票>` | `browse` 只在浏览器里打开票的网页地址，不打印地址（`src/issues.rs:934-942`）。 |

整个程序没有重新打开票的命令：`reopen` 一词只出现在两条描述动态活动的消息里（`src/user.rs:792`、`src/user.rs:802`）。`fj issue edit` 也没有改状态的子命令。

### 1.3 定位仓库的三条规则（`src/repo.rs:24-209`）

- `--repo` 的写法是 `所有者/仓库` 或 `主机/所有者/仓库`，末尾的 `.git` 会被去掉；带主机前缀时访问地址由它直接决定（`src/repo.rs:59-66`、`src/repo.rs:305-321`）。
- 只有 `所有者/仓库` 时，主机取 `--host`；没给 `--host` 就取 git 远端对应的主机（`src/repo.rs:178-181`）。
- `--host` 的值先按完整地址解析，不成再按 `https://<值>/` 解析，然后做登录文件里 `aliases` 的替换（`src/repo.rs:76-82`、`src/keys.rs:111-124`）。

### 1.4 哪些子命令自带 `--repo`

只有 `create`、`search`、`templates` 自带 `--repo`；其余按票号定位的子命令靠票的写法或当前目录识别仓库（`src/issues.rs:442-464`）。取不到仓库时的报错文字按子命令分三类（`src/issues.rs:466-486`）：`create`、`search`、`templates` 写 ``can't figure what repo to access, try specifying with `--repo` ``；按票号定位的子命令写 ``can't figure out what repo to access, try specifying with `{owner}/{repo}#<number>` ``；`depend`、`block` 用本地化消息 `msg-issue-depend-no_repo_info`（`localization/en-US/messages.ftl:588`）。

## 二、仓库与主机怎么指定

- **在 git 工作目录里自动识别。** fj 用 `git2::Repository::discover(".")` 找仓库，找到后按顺序选远端：显式给的 `--remote`；只有一个远端时用它；当前分支跟踪的远端（给了 `--host` 时还要求这个远端的主机与 `--host` 一致）；主机与 `--host` 一致、路径也一致的远端。选定后把远端地址去掉最后两段得到主机地址，最后两段作为所有者与仓库名（`src/repo.rs:86-170`、`src/repo.rs:236-254`）。
- **远端地址的写法。** ssh 与 scp 写法都能识别，scp 写法由 `ssh_url_parse` 解析，并按 ssh 配置文件里的 `HostName` 改写主机名（`src/main.rs:315-336`）；非 http 与 https 的地址一律改成 https 并去掉用户名（`src/repo.rs:188-196`）。ssh 主机名与网页主机名不同的实例，可以在登录文件的 `aliases` 里记一条对应（`src/keys.rs:111-124`、`src/auth.rs:337-362`）。
- **不在 git 仓库里时。** 必须给 `--host`，并且视命令给 `--repo 所有者/仓库` 或把票写成 `所有者/仓库#编号`。有仓库却没有主机时报 `cannot find repo, no host specified`（`localization/en-US/messages.ftl:877`）；两者都没有时报多行提示，建议给当前分支设上游远端或用 `--host` 指定主机（`localization/en-US/messages.ftl:878-883`）。没进 git 仓库却给了 `--remote` 时报 `remote specified but no git repo found`（`src/repo.rs:167`）。
- **兜底的环境变量。** 解析不出地址时用环境变量 `FJ_FALLBACK_HOST`，它不是合法地址时向标准错误写警告（`src/repo.rs:188-196`、`src/repo.rs:224-234`、`localization/en-US/messages.ftl:885`）。
- **Codeberg 之外的实例要写什么。** 把实例地址交给 `--host`，完整地址与裸主机名都接受，带端口或路径前缀的实例照写，例如 `--host https://example.com:3000/prefix/` 或 `--host example.com:3000/prefix`（`src/repo.rs:76-82`）。登录信息按「主机之前到路径结束」的字符串作键，形如 `codeberg.org` 或 `example.com:3000/prefix`，不含协议（`src/main.rs:338-341`）。维基的示例是 `fj -H codeberg.org auth login`（https://codeberg.org/forgejo-contrib/forgejo-cli/wiki/Authentication 第 45-47 行）。
- **`fj issue search` 必须落到一个仓库。** 它没有「列出整个主机上所有票」的用法，取不到仓库就报错（`src/issues.rs:466-486`）。

## 三、输出格式

- **没有机器可读输出。** 查过源码目录 `src/` 下全部 `.rs` 文件里 `json`、`raw`、`output`、`format`、`table` 四个词的全部出现位置，没有任何输出格式选项。`format` 只是 Rust 的格式化宏，以及仅在不稳定特性 `unstable-sha256` 下存在的仓库对象格式参数（`src/repo.rs:379-382`）；`output` 只是发布资产的下载路径（`src/release.rs:120`、`src/release.rs:521`、`src/release.rs:560`）。官方维基的页面清单（Actions、Authentication、Building、Home、Installation、Issues、Milestone、Organizations、PRs、Repositories、Users）里也没有讲输出格式的页面。
- **默认输出是纯文本，不是表格。** 每条记录占一行或几行，没有对齐的列。终端里默认样式为 fancy（`src/main.rs:356-363`）；只要标准输出不是终端，样式一律改成 minimal，不管 `--style` 传了什么（`src/main.rs:405-413`）。minimal 模式下不使用颜色与特殊字符，横线与项目符号都是 `-`，正文每行前面加 `> `（`src/main.rs:457-497`、`src/main.rs:507-536`）。
- **方向隔离字符。** 只有标准输出是终端时才输出 Unicode 方向隔离字符（`src/localization.rs:22`），管道输出里没有。
- **一处例外：标签的背景色转义序列不会消失。** 渲染标签时背景色写成固定字符串 `\x1b[48;2;<红>;<绿>;<蓝>m`，不随样式变化；minimal 模式下文字颜色与复位符为空，所以管道输出里每个标签名前后仍残留这个转义序列（`src/main.rs:965-992`）。解析含标签的行时必须先去掉这一段。
- **各命令成功时的输出位置**（这是解析的关键，逐条列出）：

| 命令 | 标准输出 | 标准错误 | 来源 |
| --- | --- | --- | --- |
| `issue create` | 无 | `created issue #<编号>: <标题>` | `src/issues.rs:625`、`localization/en-US/messages.ftl:408` |
| `issue comment` | 无 | 无 | `src/issues.rs:944-974` |
| `issue edit title` / `edit body` / `edit comment` / `edit milestone` | 无 | 无 | `src/issues.rs:976-1111`、`src/issues.rs:1447-1504` |
| `issue edit labels` | 不存在的标签名提示（见下） | 无 | `src/main.rs:1057-1123` |
| `issue close` | `Closed issue #<编号>: "<标题>"` | 无 | `src/issues.rs:1212-1265`、`localization/en-US/messages.ftl:538` |
| `issue assign` / `unassign` | `assigned <数量> users to <所有者>/<仓库>#<编号>` 一类 | 无 | `src/issues.rs:1113-1210`、`localization/en-US/messages.ftl:500-533` |
| `issue depend add` / `remove`、`block add` / `remove` | `Added <数量> dependencies to #<编号>` 一类 | 无 | `src/issues.rs:1327-1429`、`localization/en-US/messages.ftl:567-586` |
| `repo labels create` / `edit` / `delete` | `Successfully created label <标签>`、`Edited label: <标签>`、`Successfully deleted label <标签>` | 无 | `src/repo.rs:2038-2173`、`localization/en-US/messages.ftl:1035`、`localization/en-US/messages.ftl:1048`、`localization/en-US/messages.ftl:1039` |
| `auth list` | 每行一个主机名 | 没有登录时写 `No logins.` | `src/auth.rs:102-109`、`localization/en-US/messages.ftl:54` |
| `whoami` | `currently signed into <登录名>@<主机>` | 无 | `src/whoami.rs:20-24`、`localization/en-US/messages.ftl:17` |
| `version` | `fj v0.7.0`（第一行） | 无 | `src/version.rs:24-25` |

- **`fj issue edit labels` 遇到不存在的标签不报错。** 要加的名字先在仓库标签与组织标签里按名字精确匹配，匹配不到的记为未知；加标签时只发一次请求，删标签按名字逐个发请求；最后如果有未知标签，一个时向标准输出写 `'名字' doesn't exist`，多个时写 `The following labels don't exist:` 加逐行清单，函数仍然返回成功，退出码为 0（`src/main.rs:1057-1123`）。fj 不会自动创建不存在的标签。
- **错误信息写在哪里。** 运行期错误由 eyre 写到标准错误，格式见第五节；用法错误由 clap 写到标准错误；只有 `--help` 写到标准输出（`clap_builder 4.6.7 src/error/mod.rs:218-227`）。少数「不算失败的提醒」也写标准错误，例如建票成功的消息、没有登录时的 `No logins.`、仓库里有工单模板时的提示（`src/issues.rs:625`、`src/auth.rs:102-109`、`src/issues.rs:788-847`）。
- **输出被提前关闭。** 类 Unix 系统上 fj 把 SIGPIPE 恢复为默认行为，标准输出被关闭（例如接了 `head`）时进程直接结束，不打印多余内容（`src/main.rs:106-132`）。

### 3.1 `fj issue view <票>` 的输出（`src/issues.rs:646-701`）

依次是：

1. 第一行 `<标题> #<编号>`，第二行 `By <作者> - Open` 或 `By <作者> - Closed`（`localization/en-US/messages.ftl:413-419`）。标题里的井号在 minimal 模式下是普通字符，前面没有样式符。
2. 标签清单：每个标签一行，只有名字，没有颜色（`src/main.rs:1028-1054`）。带作用域的标签（名字里含 `/` 且标了独占）显示成 `作用域 名字`，斜杠不出现（`src/main.rs:979-987`）。没有标签时什么都不输出。
3. 正文非空时空一行后输出正文，minimal 模式下每行前面加 `> `（`src/main.rs:517-536`）。空行是否也带 `> ` 前缀，源码里读不出来，**未查到**，需要实测。
4. 空行；仓库已归档时的警告；最后一行是评论数，`1 comments` 或 `<数量> comments`（`localization/en-US/messages.ftl:420-423`）。

如果这张票其实是合并请求，fj 改按合并请求的样式显示，不报错（`src/issues.rs:652-656`）。fj 不打印票的网页地址、里程碑、创建时间与指派人；指派人要用 `fj issue view <票> assignees` 单独取（`src/issues.rs:879-898`、`localization/en-US/messages.ftl:430-438`）。

### 3.2 `fj issue search` 的输出（`src/issues.rs:704-786`）

- 第一行：总页数为 1 时写 `<数量> issues`（1 条时 `1 issue`）；否则写 `Page <页码> out of <总页数> pages in total (<数量> issues)`（`localization/en-US/messages.ftl:444-453`）。用 `--all` 时按第 1 页共 1 页输出，所以第一行直接就是总数。
- 之后每张票一行 `#<编号>: <标题> (by <作者>)`（`localization/en-US/messages.ftl:455`）。
- 每页大小是常量 `SEARCH_PAGE_SIZE = 25`（`src/prs.rs:441`，`src/issues.rs:715` 引用）；总页数用应答头里的总数除以 25 向上取整。

### 3.3 `fj issue depend list` 与 `block list` 的输出（`src/issues.rs:1267-1325`、`src/issues.rs:1371-1445`）

先写一行表头 `Dependencies of <所有者>/<仓库> - #<编号>` 或 `Issues blocked by <所有者>/<仓库> - #<编号>`，列表为空时写 `No dependencies.` 或 `No blockers.`，否则每张票一行 `  #<编号> <标题> (<状态>)`，状态是 `open`、`closed`、`merged`、`draft` 四种之一（`localization/en-US/messages.ftl:590-599`）。出现 `merged` 与 `draft` 说明列表里可能有合并请求。

## 四、多语言

- **语言由什么决定。** 只由环境变量决定，没有配置文件，也没有命令行参数：标准输出是终端时取 `LC_MESSAGES`，没有再取 `LANG`，解析不了按英文；标准输出不是终端时固定用英文（`src/localization.rs:60-77`）。
- **哪些语言编进了程序。** 英文总是编入；德语与简体中文是默认特性；芬兰语、法语、意大利语、波兰语、俄语、托克语要开启对应特性才编入（`Cargo.toml:24-35`、`src/localization.rs:1-104`）。
- **哪些文字会被翻译。** 程序自己的消息（成功提示、表头、表里的行、大部分运行期错误）都经过消息表；参数帮助文字也经过消息表（`src/localization.rs:334-477`）。不经过消息表、永远是英文的有：`fj version` 的输出（`src/version.rs:24`）、`issue create`、`search`、`templates` 取不到仓库的提示（`src/issues.rs:466-486`）、标签不存在的提示（`src/main.rs:1057-1123`）、`comment <序号> doesn't exist`（`src/issues.rs:849-932`）、`comment not found`（`src/issues.rs:1065-1111`）、`No label found with the given name.`（`src/repo.rs:2160-2173`）、forgejo-api 生成的错误（第五节）。
- **有没有固定用英文的办法。** 有，而且不需要插件做任何事：只要插件的进程从管道读取 fj 的输出，语言就是英文。反过来，如果将来有决策要在终端里给人看，语言会随环境变化。

## 五、登录信息

### 5.1 存放位置

- 文件名固定是 `keys.json`，目录由 `directories` 程序库按 `ProjectDirs::from("", "forgejo-cli", "forgejo-cli").data_dir()` 算出（`src/keys.rs:49-63`）。按该库各平台的规则推算出来的实际位置（`directories 6.0.0 src/lin.rs:69`、`src/lin.rs:92-94`、`src/mac.rs:68`、`src/mac.rs:91-97`、`src/win.rs:98-100`、`src/lib.rs:472`）：
  - Linux：`$XDG_DATA_HOME/forgejo-cli/keys.json`，没设变量时是 `~/.local/share/forgejo-cli/keys.json`；
  - macOS：`~/Library/Application Support/forgejo-cli.forgejo-cli/keys.json`；
  - Windows：`%APPDATA%\forgejo-cli\forgejo-cli\data\keys.json`。
  这三个位置是从程序库源码推算的，本机没有安装 fj，**没有实测**。
- 兼容旧版本：新位置找不到文件时，再找旧位置 `ProjectDirs::from("", "Cyborus", "forgejo-cli").data_dir()` 下的 `keys.json`；读到旧文件时向标准错误写提示并尝试存到新位置（`src/keys.rs:22-47`、`localization/en-US/messages.ftl:1550-1555`）。旧位置在 Linux 与新位置相同，在 macOS 是 `~/Library/Application Support/Cyborus.forgejo-cli/keys.json`。
- 保存时先建目录，以创建、写入、截断方式打开，类 Unix 系统上权限设为 `0600`（`src/keys.rs:65-88`）。

### 5.2 字段格式（`src/keys.rs:12-19`、`src/keys.rs:127-138`）

顶层是一个对象，有三个字段：

- `hosts`：主机名到登录信息的映射。主机名就是第二节说的「主机之前到路径结束」的字符串。登录信息用 `type` 字段区分两种：令牌登录是 `{"type": "Application", "token": "<令牌>"}`；浏览器授权登录是 `{"type": "OAuth", "token": "<访问令牌>", "refresh_token": "<刷新令牌>", "expires_at": "<时间>"}`。
- `aliases`：ssh 主机名到网页主机名的对应，可省略。
- `default_ssh`：默认用 ssh 的一组主机，可省略。

文件里是明文令牌。ADR 已决定插件不接触、不保存、不传递令牌（`docs/adr/20261205-forgejo-own-room.md` 第 4 节），所以插件不应该读这个文件。

### 5.3 能否列出本机登录过哪些主机

能，不必读文件：`fj auth list` 把每个主机的名字写到标准输出，一行一个；一个都没有时向标准错误写 `No logins.`（`src/auth.rs:102-109`、`localization/en-US/messages.ftl:54`）。它只输出主机名，不输出登录方式与用户名。要知道某个主机上登录的是谁，用 `fj whoami --host <主机>`，输出 `currently signed into <登录名>@<主机>`（`src/whoami.rs:20-24`、`localization/en-US/messages.ftl:17`）；没有登录时报 `unauthorized: <服务器消息>`（`forgejo-api 0.12.0 src/generated/endpoints.rs:15766-15775` 对 401 的处理）。

### 5.4 两种登录方式

- **浏览器授权登录** `fj auth login`：主机由当前目录的 git 远端或 `--host` 决定（`src/auth.rs:31-49`）。它需要一个「客户端标识」：先查本机文件，再查内置表（`src/auth.rs:115-166`）。本机文件的查找顺序是 macOS 的 `~/.config/forgejo-cli/client_ids`、旧式配置目录下的 `client_ids`（macOS 推算为 `~/Library/Application Support/Cyborus.forgejo-cli/client_ids`）、类 Unix 的 `/etc/fj/client_ids`；文件每行两列，第一列主机、第二列客户端标识，`#` 之后是注释，缺第二列时报 `missing client id on line <行号>`（`src/auth.rs:120-132`、`src/auth.rs:168-182`）。内置表列了 codeberg.org、code.forgejo.org、v11 到 v17.next.forgejo.org、git.disroot.org、git.pub.solar、git.kaki87.net、git.gay、git.auxolotl.org、git.lix.systems、code.ffmpeg.org、forge.fedoraproject.org、codefloe.com、openlat.dev（`src/auth.rs:143-163`）。查不到客户端标识时，fj 只向标准错误写一段提示（让用户到 `https://<主机>/user/settings/applications` 建令牌后用 `fj auth add-key` 登录），不报错，退出码为 0，没有登录（`src/auth.rs:31-49`、`localization/en-US/messages.ftl:24-28`）。维基也写明可以在本机文件里追加实例（https://codeberg.org/forgejo-contrib/forgejo-cli/wiki/Authentication 第 30-32 行）。
- **浏览器授权的细节。** 授权地址是 `<主机>/login/oauth/authorize`，回跳地址固定是 `http://127.0.0.1:26218/`，fj 在本机这个端口起一个临时服务等待跳转，并核对随机的 `state`；换令牌时不带客户端密钥（`src/auth.rs:190-272`、`src/auth.rs:283-335`）。所以 Codeberg 之外的实例要支持浏览器登录，需要实例方登记一个回跳地址为上述地址的公开客户端，并把客户端标识写进本机文件——这是实例管理员与用户的事，插件不参与。
- **浏览器授权的令牌会过期。** 过期后 fj 用刷新令牌换新令牌，这时同样需要客户端标识，没有就报 `Can't refresh token: no client info for <地址>.`（`src/keys.rs:141-171`）。
- **令牌登录** `fj auth add-token [令牌]`（别名 `add-key`）：令牌可以作参数，也可以省略后从标准输入读入；该主机已经有登录项时只向标准错误写 `key for <主机> already exists`，什么都不改，退出码为 0（`src/auth.rs:59-78`、`localization/en-US/messages.ftl:51`）。v0.6.0 起这个命令不再接收用户名参数（https://codeberg.org/forgejo-contrib/forgejo-cli/releases/tag/v0.6.0）。
- **没有登录项时 fj 不报错。** 它直接建一个不带认证的客户端把请求发出去，由服务器的应答决定成败（`src/keys.rs:96-109`）。所以「没登录」在 fj 上表现为接口返回 401，错误形状见第六节。

## 六、退出码与错误形状

### 6.1 退出码

| 情形 | 退出码 | 输出位置与格式 | 来源 |
| --- | --- | --- | --- |
| 成功 | 0 | 见第三节的表 | — |
| 用法错误（未知参数、缺参数、互斥参数同时出现） | 2 | 标准错误：`error: unexpected argument '<参数>' found` 一类，后接用法提示，最后一行 `For more information, try '--help'.` | `clap_builder 4.6.7 src/error/mod.rs:229-239`、`src/error/format.rs:135`、`src/error/format.rs:358`、`src/error/format.rs:463`；fj 用的是 `App::parse()`（`src/main.rs:134`） |
| `--help` | 0 | 标准输出 | `clap_builder 4.6.7 src/error/mod.rs:218-227` |
| 运行期错误（接口报错、找不到文件、编辑器不可用等） | 1 | 标准错误：第一行 `Error: <错误文字>`，空一行后 `Caused by:` 与缩进的原因链；只有设置了 `RUST_BACKTRACE=1` 或 `RUST_LIB_BACKTRACE=1` 才会再输出栈回溯 | `eyre 0.6.14 src/lib.rs:420-444`、`src/lib.rs:174-184`；退出码 1 来自 Rust 标准库对 `main` 返回错误的约定（https://doc.rust-lang.org/std/process/trait.Termination.html） |

退出码 2 与 1 的区分是可靠的；退出码 1 里面各种原因只能看文字。

### 6.2 接口错误的三种文字

fj 把接口应答交给 forgejo-api 处理。forgejo-api 对每个接口只认几个「预期」的状态码，其余的一律变成 `unexpected status code <状态码> <标准原因短语>`（`forgejo-api 0.12.0 src/lib.rs:171-189`）。预期的状态码里，403 变成 `access denied: <服务器消息>`，404 变成 `not found: <服务器消息>`，422 变成 `validation failed: <服务器消息>`，401 变成 `unauthorized: <服务器消息>`；服务器消息取自应答里 JSON 的 `message` 字段，没有时只写类别（`forgejo-api 0.12.0 src/lib.rs:216-272`、`src/lib.rs:319-329`、`src/generated/endpoints.rs:10-20`）。

关键在于：票的读写接口都没有把 401 列为预期状态码，所以**未登录**时这些命令的文字是 `unexpected status code 401 Unauthorized`，而不是 `unauthorized: …`。各接口预期的状态码（`forgejo-api 0.12.0 src/generated/endpoints.rs`，行号是处理函数的位置）：

| 接口 | 行号 | 预期状态码 |
| --- | --- | --- |
| 取单张票 | 9237-9245 | 200、404 |
| 列票 | 8632-8641 | 200、404、422 |
| 建票 | 8672-8684 | 201、403、404、412、422、423 |
| 加评论 | 9726-9736 | 201、403、404、423 |
| 改票 | 9316-9326 | 201、403、404、412 |
| 取仓库 | 4786-4794 | 200、404 |
| 加依赖 / 列依赖 | 9932-9941 / 9891-9899 | 201、404、423 / 200、404 |
| 加阻塞 / 列阻塞 | 9564-9572 等 | 200、404；加阻塞另认 201、423 |
| 加标签 / 删标签 | 10095-10104 / 10181-10191 | 200、403、404 / 204、403、404、422 |
| 列标签 | 11164-11172 | 200、404 |
| 建标签 / 改标签 | 11203-11212 / 11319-11328 | 200 或 201、404、422 |

整个文件只有 10 处显式处理 401（第 447、2797、5057、5098、5216、5632、15769、15800、15834、15864 行），其中与本研究有关的只有取当前用户的接口（15766-15775），也就是 `fj whoami`。

由此得到区分办法：

- **认证缺失**：取票、列票、改票时报 `unexpected status code 401 Unauthorized`；`fj whoami` 报 `unauthorized: <服务器消息>`。
- **无权限**：写操作（建票、加评论、改票、加标签、删标签）报 `access denied: <服务器消息>`；取单张票与列标签没有把 403 列为预期，报 `unexpected status code 403 Forbidden`。
- **找不到**：所有接口都报 `not found: <服务器消息>`。
- **用法错误**：退出码 2，第一行以 `error:` 开头。
- **命令内部的用法错误**（例如取不到仓库、`depend add` 不带目标票、评论序号越界）：也是退出码 1、`Error: …` 格式，文字是英文句子，例如 `at least one target issue is required`（`localization/en-US/messages.ftl:587`）。
- **网络错误**：reqwest 的错误文字原样透传，同样包在 `Error: …` 里（`forgejo-api 0.12.0 src/lib.rs:171-189`）。

### 6.3 退出码为 0 但没有做成事的情况

以下四种情况退出码为 0，判断成败时必须另外检查输出：

1. `fj issue edit labels --add <不存在的标签>`：标准输出写 `'名字' doesn't exist`，其余标签照常处理（`src/main.rs:1057-1123`）。
2. `fj auth login` 而实例没有客户端标识：标准错误写提示，没有登录（`src/auth.rs:31-49`）。
3. `fj auth add-token` 而该主机已有登录项：标准错误写提示，没有改（`src/auth.rs:59-78`）。
4. 用 `--template` 建票时模板里出现仓库没有的标签：这些标签被悄悄丢弃（`src/issues.rs:489-506`）。

## 七、依赖与结构

### 7.1 票依赖命令怎么加边、撤边、列出

- **加边** `fj issue depend add <票> <目标票>...`：让 `<目标票>` 成为 `<票>` 的依赖，也就是 `<票>` 被每个目标票阻塞；对每个目标票各发一次请求 `issue_create_issue_dependencies`；成功后标准输出写 `Added <数量> dependencies to #<编号>`（`src/issues.rs:1327-1345`、`localization/en-US/messages.ftl:567-577`）。
- **撤边** `fj issue depend remove <票> <目标票>...`：同理发 `issue_remove_issue_dependencies`（`src/issues.rs:1347-1369`）。
- **列出正向依赖** `fj issue depend list <票>`：调 `issue_list_issue_dependencies`，输出见 3.3 节（`src/issues.rs:1371-1385`）。
- **反向** `fj issue block list <票>`：调 `issue_list_blocks`，列出被这张票阻塞的票（`src/issues.rs:1431-1445`）。`block add <票> <目标票>...` 是反向的直接写法：让 `<票>` 阻塞目标票，调 `issue_create_issue_blocking`（`src/issues.rs:1387-1429`）。
- **目标票不带仓库时沿用 `<票>` 所在的仓库**（`src/issues.rs:1267-1325`）。
- **合并请求也可以成为依赖或被阻塞**，维基有示例（https://codeberg.org/forgejo-contrib/forgejo-cli/wiki/Issues 第 88-103 行）。
- 这组命令是 v0.7.0 新增的（https://codeberg.org/forgejo-contrib/forgejo-cli/releases/tag/v0.7.0，条目「Commands to manage issue dependencies」）。Forgejo 接口的路径是 `/repos/{owner}/{repo}/issues/{index}/dependencies` 与 `/repos/{owner}/{repo}/issues/{index}/blocks`（Forgejo 服务器 `templates/swagger/v1_json.tmpl`，分支 forgejo，提交 `f99121cae9e827767f60a685c4a907bc395bced8`）。

对照插件今天的叫法：`getDependencies` 读的「阻塞」就是 `depend list` 的结果，`blocking` 就是 `block list` 的结果；`setBlockedBy` 的整集替换要用 `depend add` 与 `depend remove` 拼出来，fj 没有「把依赖整集替换」的命令。写前环检在 fj 里没有对应物，仍由插件自己做。

### 7.2 Forgejo 有没有原生的子票

没有。Forgejo 服务器的接口清单里没有任何子票路径（`templates/swagger/v1_json.tmpl` 里 `sub_issue`、`SubIssue` 出现 0 次；票下面的子路径只有 assets、blocks、comments、deadline、dependencies、labels、lock、pin、reactions、stopwatch、subscriptions、timeline、times）；fj 源码里也没有父子票的接口调用。所以父票归属只能像 Gitea 房间那样写在正文里。

### 7.3 票与合并请求是否共用编号

共用。三条证据：`fj issue view` 发现编号对应的其实是合并请求时改按合并请求显示（`src/issues.rs:652-656`）；依赖列表的状态有 `merged` 与 `draft` 两种只有合并请求才有的值（`localization/en-US/messages.ftl:594-599`）；`fj issue search` 要靠固定「只列工单」的过滤条件才能把合并请求排除（`src/issues.rs:704-786`）。

## 八、杂项

### 8.1 `fj version` 的输出

- 第一行固定是 `fj v0.7.0`，故意不翻译（`src/version.rs:24-25`）。
- 带 `-v` 或 `--verbose` 时再输出三行：`user agent: forgejo-cli/0.7.0 (<仓库地址>)`、`build type: from source`（构建时没有设置环境变量 `BUILD_TYPE` 就是这个值）、`    target: <构建目标>`（`src/version.rs:17-30`、`src/main.rs:29-36`）。
- 官方发布的三个预编译包（x86_64 Linux、aarch64 Linux、x86_64 Windows）都是带 `update-check` 特性构建的（`.woodpecker/publish.yml:10`、`.woodpecker/publish.yml:21`、`.woodpecker/publish.yml:31`），这个特性下 `fj version` 会在第一行之后**再向标准输出写一行本地化提示** `Check for a new version with \`fj version --check\``（`src/version.rs:79-80`、`localization/en-US/messages.ftl:1521`）。用 `cargo install --locked` 安装的没有这一行（`Cargo.toml:24-35` 默认特性不含它）。预检解析版本时只能取第一行，不能假设只有一行。
- `fj version --check` 会联网向 codeberg.org 查最新发布并打印比较结果，联网失败时按运行期错误退出（`src/version.rs:37-78`）。预检不要带 `--check`。
- `fj --version` 不是版本查询：根命令没有版本号属性，clap 把它当作未知参数（`src/main.rs:38-54`，全源码检索 `version` 只有 `src/main.rs:23`、`src/main.rs:73`、`src/main.rs:134` 三处）。

### 8.2 `--limit`、`--page`、`--all` 分别被哪些列表命令支持

- `--limit`：没有任何命令支持（全源码检索）。
- `--all`：只有 `fj issue search`（`src/issues.rs:130-131`）与 `fj pr search`（`src/prs.rs:65`）。
- `--page`：`fj issue search`（每页 25，默认 1）、`fj pr search`（每页 25）、`fj tag list`（`src/tag.rs:44`、`src/tag.rs:108-111`）、`fj user search`（默认 1，传 0 报错，`src/user.rs:28`、`src/user.rs:325-327`）、`fj user repos`（每页 50，`src/user.rs:83-85`）、`fj org list`（每页 20，`src/org.rs:28-30`、`src/org.rs:207`）、`fj org members`（`src/org.rs:67-69`）、`fj org repos`（`src/org.rs:650-652`）、团队的仓库与成员列表（每页 20，`src/org/team.rs:417-419`、`src/org/team.rs:530-532`）、`fj actions tasks`（`src/actions.rs:37-39`）。
- `fj issue search` 的 `--page` 与 `--all` 互斥（`src/issues.rs:104-136`）。

### 8.3 标签颜色在输入与输出里的格式

- **接口返回的颜色不带井号。** Forgejo 服务器把标签颜色存成带井号的小写六位十六进制（`models/issues/label.go:92`，列长 7），输出到接口时去掉井号（`services/convert/issue.go:209-217` 的 `strings.TrimLeft(label.Color, "#")`）。fj 读到的是不带井号的六位（`src/main.rs:994-1013` 的 `parse_color` 要求长度恰为 6 且全是十六进制数字）。
- **接口接受的颜色可带可不带井号。** 服务器的 `NormalizeColor` 先去空白、转小写，长度是 6 或 3 时补上井号，三位简写展开成六位，不合法时报 `bad color code`（`modules/label/label.go:24-46`）；接口文档的示例是 `#00aabb`，不合法时返回 422（`routers/api/v1/repo/label.go:159-164`、`routers/api/v1/repo/label.go:236-242`）。
- **fj 怎么处理颜色。** `fj repo labels create <名字> <颜色>` 的颜色是必填的位置参数，`fj repo labels edit <编号> --color <颜色>` 的颜色是可选参数；两处都把值原样交给接口，不做校验，所以插件传不带井号的六位小写十六进制或带井号的都可以（`src/repo.rs:2038-2173`）。`<编号>` 参数可以是数字 id，也可以是标签名，按名字找不到时报 `No label found with the given name.`（`src/repo.rs:2160-2173`）。
- **fj 不输出颜色。** `fj repo labels view` 每个标签输出渲染后的名字、id、是否归档、描述，没有颜色（`src/repo.rs:2038-2173`、`localization/en-US/messages.ftl:1026-1027`）；其它出现标签的地方（票面、列票）同样只有名字。要读颜色只能绕开 fj，或者由决策票另定做法（见第九节的 `listLabels`）。

## 九、与 Gitea 房间 24 条操作的对照

Gitea 房间今天支持的 24 条操作见 `docs/tracker/capability-gitea.md`。逐条对照 fj v0.7.0：

| 操作 | fj 上对应的做法 | 差异 |
| --- | --- | --- |
| `preflight` | `fj version` 取第一行判版本；`fj auth list` 看有没有登录项；`fj issue search --repo 所有者/仓库 --page 1` 看能否列票 | 版本查询是子命令；`auth list` 为空时退出码仍是 0，要看标准错误有没有 `No logins.` |
| `list` | `fj issue search --state <状态> --labels <逗号分隔> --all` | 状态与标签由远端筛；每页 25；`--all` 的第一行是总数；没有 `--limit`，取不满一页要靠 `--page` 加第一行的总数 |
| `get` | `fj issue view <编号>` 加 `fj issue view <编号> comments` 加 `fj issue view <编号> assignees` | 没有编号、时间、网页地址、里程碑；评论没有编号；正文行带 `> ` 前缀，标题行末尾是 `#<编号>` |
| `getDependencies` | `fj issue depend list <编号>`（阻塞）与 `fj issue block list <编号>`（被阻塞） | 原生命令，不必再解析正文 |
| `create` | `fj issue create --repo 所有者/仓库 --title` 不存在；写法是 `fj issue create --repo 所有者/仓库 --body <正文> <标题>`，必要时加 `--no-template` | 不能带标签与指派人，要再发 `edit labels` 与 `assign`；仓库里有工单模板时必须带 `--no-template` 或 `--template`，否则报错（`src/issues.rs:581-592`）；新编号只在标准错误的 `created issue #<编号>: <标题>` 里 |
| `close` | `fj issue close <编号>` | 成功消息在标准输出 |
| `reopen` | 没有 | fj 没有重新打开的命令，`edit` 也没有改状态的子命令 |
| `comment` | `fj issue comment <编号> <正文>` 或 `--body-file` | 成功后无输出 |
| `update` | `fj issue edit <编号> title`、`body`、`milestone` | 没有并发保护（所有编辑都不传 `updated_at`，`src/issues.rs:976-1063`）；`customFields` 同样不支持 |
| `setLabels` | `fj issue edit <编号> labels --add <名字> --rm <名字>` | 不存在的标签不报错（退出码 0，提示在标准输出）；不会自动建标签 |
| `setAssignees` | 先 `fj issue view <编号> assignees` 读现状，再 `assign` 与 `unassign` 拼出整集 | fj 没有整集替换的命令；指派人按用户名传，不区分大小写（`src/issues.rs:1113-1210`） |
| `setParent` | 没有对应命令 | Forgejo 没有子票，只能写正文标记（与 Gitea 房间相同） |
| `setBlockedBy` | `fj issue depend add` / `remove` | 没有整集替换；环检由插件做 |
| `counts` | `fj issue search --state open --all` 与 `--state closed --all`，各取第一行的数量 | 每次都翻完所有页 |
| `listPage` | `fj issue search --page <页码>` | 页大小固定 25（Gitea 房间缺省 50、上限 200）；是否还有下一页看第一行的 `out of <总页数>` |
| `listLabels` | `fj repo labels view` | 只有名字、id、描述、是否归档；**没有颜色**，也不翻页（`src/repo.rs:2038-2173` 只取一页） |
| `setLabelColors` | `fj repo labels edit <编号> --color <颜色>` | 能写，但读不出当前颜色，无法像 Gitea 房间那样先对照再改 |
| `getCurrentUser` | `fj whoami --host <主机>` | 输出 `currently signed into <登录名>@<主机>` |
| `getRepoPermissions` | 没有 | fj 没有任何查询仓库权限的命令（`permissions` 只出现在团队权限里，`src/org/team.rs:31`、`src/org/team.rs:84-90`）；`fj repo view` 也不输出权限（`src/repo.rs:1718-1822`）。Forgejo 接口的仓库对象里有 `permissions`（`admin`、`push`、`pull` 三个布尔值，`templates/swagger/v1_json.tmpl`），但 fj 不把它打印出来 |
| `listSubIssues` | 没有对应命令 | 与 Gitea 房间一样按正文标记认子票，但每次都要把仓库存量票翻一遍（每页 25） |
| `initProject`、`ensureLabelColorsFile` | 不支持 | 与 Gitea 房间一致 |
| `readBudget` | 不支持 | 与 Gitea 房间一致 |
| `listMaps` | `fj issue search --labels wayfinder:map --state all --all` | 可以一条命令完成（Gitea 房间要开与关各扫一次） |
| 定位口 `getRepoKey` | 插件自己从 git 远端解析，或者显式传 `--host` 与 `--repo` | fj 的自动识别规则见第二节；显式传更稳 |
| 定位口 `describe` | 同上 | — |
| 定位口 `issueAddress` | 插件自己拼 `<主机地址>/<所有者>/<仓库>/issues/<编号>` | fj 从不打印票的网页地址，`browse` 只在浏览器里打开它（`src/issues.rs:934-942`） |

## 十、与票面预设不一致的地方

1. 票面问「有没有 `--json` 或类似选项」，预设是可能有；答案是完全没有，连每页条数都不能调。
2. 票面问「非交互命令的输出是否随语言变化」，预设是要想办法固定英文；答案是不必想办法，标准输出不是终端时就是英文。
3. 票面问「浏览器授权登录对 Codeberg 之外的实例是否要自备客户端标识」，答案是要，而且「自备」的写法是往本机文件里加一行，不是命令行参数；没有标识时 `fj auth login` 不报错。
4. ADR 决定二写的 `fj --version` 不是有效命令，预检要用 `fj version`，并且只认第一行。
5. ADR 第 1 节写「fj 从 0.7.0 起能管理 Forgejo 原生的票依赖边」，与源码一致；但 fj 没有「整集替换依赖」与「环检」，这两件事仍要插件做。
6. `getDependencies` 在 Gitea 房间靠解析正文，在 fj 上有原生命令；反过来 `listLabels` 的颜色、`getRepoPermissions`、`reopen`、评论编号这四样 Gitea 房间有的，fj 上没有。

## 十一、未查到的问题

- `fj issue view` 输出正文时，空行是否也带 `> ` 前缀：源码里看不出渲染函数对空行的处理（`src/main.rs:507-536`），需要实测。
- 三个平台登录文件的实际位置：是从 `directories` 程序库源码推算的，没有在装有 fj 的机器上核对。
- Homebrew、Nix、Debian 等渠道安装的 fj 是否带 `update-check` 特性（影响 `fj version` 有没有第二行）：只查到官方预编译包与 `cargo install --locked` 两种情形（`.woodpecker/publish.yml`、`Cargo.toml:24-35`），其它渠道的构建配置未查到。
- 服务器对未登录、无权限返回的 `message` 原文：只读了 forgejo-api 怎么显示它，没有读 Forgejo 服务器对各接口的文字。
- `fj issue search` 第一行之外，标题里含换行或 `: ` 时行解析是否受影响：Forgejo 是否禁止标题含换行没有查服务器源码；fj 自己改标题时拒绝换行（`src/issues.rs:976-1022`）。

## 十二、复跑方法

- 取源码：`git clone --branch v0.7.0 --depth 1 https://codeberg.org/forgejo-contrib/forgejo-cli.git /tmp/forgejo-cli-src`，`git describe --tags` 应为 `v0.7.0`。
- 取依赖源码：从 https://static.crates.io 下载 `forgejo-api-0.12.0`、`eyre-0.6.14`、`clap_builder-4.6.7`、`directories-6.0.0` 四个 `.crate` 包解压，版本号以 `Cargo.lock` 为准。
- 取维基：`git clone --depth 1 https://codeberg.org/forgejo-contrib/forgejo-cli.wiki.git`。维基不随标签固定，本次读到的最新提交是 `b2f17a9852119a8639cff3598f501c0c8f0f3152`（2026-11-08），晚于 v0.7.0 的发布日期，所以维基只当佐证，冲突时以标签源码为准。
- 发布说明：https://codeberg.org/forgejo-contrib/forgejo-cli/releases/tag/v0.7.0 与 https://codeberg.org/forgejo-contrib/forgejo-cli/releases/tag/v0.6.0。截至 2026-12-05，v0.7.0 是最新发布，之后没有新版本。
- Forgejo 服务器源码：分支 forgejo，提交 `f99121cae9e827767f60a685c4a907bc395bced8`（2026-12-05），文件 `models/issues/label.go`、`modules/label/label.go`、`routers/api/v1/repo/label.go`、`services/convert/issue.go`、`templates/swagger/v1_json.tmpl`。
- 全文检索用过的关键词：`json`、`raw`、`output`、`format`、`table`、`limit`、`page`、`all`、`version`、`reopen`、`permissions`、`sub_issue`、`parent`（范围 `src/` 下全部 `.rs`）。

**一句话结论：forgejo-cli v0.7.0 只能靠「退出码加固定英文文本行」驱动，票依赖有原生命令可用，但重新打开、指派人整集替换、标签颜色读取、仓库权限查询、评论编号这五样在它上面没有，后续四张决策票要围绕这些缺口定做法。**
