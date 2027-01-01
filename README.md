<h1 align="center">dsh-mattpocock-skills-deck</h1>

<div align="center">

**中文** · [English](docs/README.en.md)

**拨开战争迷雾看见终点，剩下的交给 MattSkillsDeck。**  
让 [mattpocock/skills](https://github.com/mattpocock/skills) 在 DSH 里化作游戏系统的任务面板。

你的 ⭐是我夜空中最亮的星。

*Part the fog of war, see the end — MattSkillsDeck handles the rest.*

[![版本](https://img.shields.io/npm/v/dsh-mattpocock-skills-deck?label=%E7%89%88%E6%9C%AC)](https://www.npmjs.com/package/dsh-mattpocock-skills-deck) [![下载量](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.npmjs.org%2Fdownloads%2Fpoint%2Flast-month%2Fdsh-mattpocock-skills-deck&query=%24.downloads&label=%E4%B8%8B%E8%BD%BD%E9%87%8F&suffix=%2F%E6%9C%88&color=brightgreen)](https://www.npmjs.com/package/dsh-mattpocock-skills-deck) [![下载总量](https://img.shields.io/npm/dt/dsh-mattpocock-skills-deck?label=%E4%B8%8B%E8%BD%BD%E6%80%BB%E9%87%8F&color=red)](https://www.npmjs.com/package/dsh-mattpocock-skills-deck) [![最近更新](https://img.shields.io/github/last-commit/FeatherHunter/dsh-mattpocock-skills-deck?label=%E6%9C%80%E8%BF%91%E6%9B%B4%E6%96%B0&color=FE7D37)](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/commits/main) [![月提交](https://img.shields.io/github/commit-activity/m/FeatherHunter/dsh-mattpocock-skills-deck?label=%E6%8F%90%E4%BA%A4%E6%95%B0&color=DFAB01)](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/graphs/commit-activity) [![技能包](https://img.shields.io/badge/%E6%8A%80%E8%83%BD%E5%8C%85-mattpocock%2Fskills-9D7CD8)](https://github.com/mattpocock/skills) [![欢迎提交PR🌹](https://img.shields.io/badge/%E6%AC%A2%E8%BF%8E%E6%8F%90%E4%BA%A4PR%F0%9F%8C%B9-red.svg)](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues)

<span style="color:red">欢迎提交PR，不要求完美无瑕，有缺陷也会在合入后进行优化而不是拒绝，星星之火🔥可以燎原！</span><br>
唯一要求：使用技能 /pr 填写PR信息。

</div>

<h2 align="center"><sub>INSTALL</sub><br>安装</h2>

```bash
# ① 安装 DSH CLI（已装跳过）
npm install -g @deepseek-ai/dsh

# ② 安装 MattSkillsDeck —— --profile 必填：装进你实际使用的 DSH 入口对应的 profile
#    （装错 profile 等于没装，重启多少次都不会加载）
dsh plugin --profile web add dsh-mattpocock-skills-deck     # 用自启 web 服务（dsh web）
#     或者
dsh plugin --profile desktop add dsh-mattpocock-skills-deck   # 用 DSH Desktop 桌面应用
# 锁定最新版更稳（当前 1.9.0-beta.34）：
dsh plugin --profile web add dsh-mattpocock-skills-deck@1.9.0-beta.34 --registry https://registry.npmjs.org
#     或者
dsh plugin --profile desktop add dsh-mattpocock-skills-deck@1.9.0-beta.34 --registry https://registry.npmjs.org
```

> **用 GitHub 后端前的权限前提**：插件替你改 ISSUE，用的是本机 `gh` 已登录账号的权限——建标签、改票需要仓库的 `push` 权限；改指派、流转标签需要 `triage` 权限。账号在该仓库只有 `只读` 权限时，插件会把仓库如实标成只读：改票、打标签与标签流转不可用，浏览与刷新照常。

<h2 align="center"><sub>BOARD</sub><br>任务板</h2>

<div align="center">

DSH侧边栏-总览任务面板全貌。通过插件内置SKILLS的任务拆分，可以做到session并发处理。效率加倍省心。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 列表中展示：探索地图、实施地图、普通ISSUE。并且提供便捷按钮一键注入prompt。<br><img src="assets/readme/中文-深色-右侧面板-列表-列表.png" width="100%" alt="任务板列表：可接阻塞已关闭归位" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 实战案例：任务经过拆分，可以大量同时执行任务。<br><img src="assets/readme/中文-深色-工作区-多ISSUE并发.png" width="100%" alt="多工作区多会话并发" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 地图详情：像素风卡片呈现所有可以执行的任务。<br><img src="assets/readme/中文-深色-右侧面板-列表-Map详情.png" width="100%" alt="地图详情卡片墙可接与已结案" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 单票详情：描述、验收、进度、评论等信息不再需要打开原始文件。<br><img src="assets/readme/中文-深色-右侧面板-列表-ISSUE详情.png" width="100%" alt="单票详情描述验收进度评论" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>STATUSBAR</sub><br>对话框胶囊栏</h2>

<div align="center">

胶囊状态栏：核心信息直接呈现，快捷入口方便高效。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 可接任务、故障、需要诊断分流、刷新、ISSUE处理路径表。清晰可见。<br><img src="assets/readme/中文-深色-胶囊状态栏-输入框区域.png" width="100%" alt="对话框胶囊栏输入框区域" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 工作路线：清晰展示当前会话处理ISSUE的心路历程。<br><img src="assets/readme/中文-深色-胶囊状态栏-WorkRoute.png" width="100%" alt="工作路线浮层多会话处理中" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>DEMAND</sub><br>新增需求</h2>

<div align="center">

新增需求：在“探索流程”和“实施流程”中二选一，通过插件引导最终将所有IDEA落地。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 右侧面板，按需选择不同流程。<br><img src="assets/readme/中文-深色-右侧面板-新增需求-选择弹窗.png" width="100%" alt="右侧面板新建需求选择弹窗" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 胶囊栏，按需选择不同流程。<br><img src="assets/readme/中文-深色-胶囊状态栏-新增需求-选择弹窗.png" width="100%" alt="胶囊状态栏新建需求选择弹窗" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>SKILLS</sub><br>技能面板</h2>

<div align="center">

内置 27 个技能（v1.3.2）：同时提供技能原文，在使用过程中提供便利的学习原文途径。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 可以注入到对话框。可以查看技能详情<br><img src="assets/readme/中文-深色-右侧面板-技能页面-列表.png" width="100%" alt="技能页面列表一行讲清用途" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 技能详情页面，方便学习原始技能。<br><img src="assets/readme/中文-深色-右侧面板-技能页面-详情.png" width="100%" alt="技能页面详情完整说明" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>BACKENDS · ENV</sub><br>多后端切换与环境检查</h2>

<div align="center">

根据办公环境不同提供多样后端：GitHub、本地 Markdown、GitLab、Gitea / Forgejo（tea CLI）。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 在不同后端中进行切换。<br><img src="assets/readme/中文-深色-右侧面板-切换后端.png" width="100%" alt="设置页后端选择器" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 环境逐项自检。如果不准确点击刷新重新检测。<br><img src="assets/readme/中文-深色-右侧面板-环境检查-列表.png" width="100%" alt="环境检查列表" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>VERSION</sub><br>版本管理</h2>

<div align="center">

提供简化的版本管理页面，方便查看。

<table width="100%">
  <tr>
    <td valign="top" width="33%">👇 改动：fetch、pull、push、add、commit<br><img src="assets/readme/中文-深色-右侧面板-版本管理-改动.png" width="100%" alt="版本管理改动" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="33%">👇 提交历史<br><img src="assets/readme/中文-深色-右侧面板-版本管理-提交历史.png" width="100%" alt="版本管理提交历史" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="33%">👇 工作树<br><img src="assets/readme/中文-深色-右侧面板-版本管理-worktree.png" width="100%" alt="版本管理工作树" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>APPEARANCE</sub><br>设置与外观</h2>

<div align="center">

按钮颜色 = label标签颜色。调色板可以给每类标签配置颜色。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 设置主页<br><img src="assets/readme/中文-深色-设置面板-主页.png" width="100%" alt="设置面板主页" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 调色板：设置标签颜色可以改变按钮颜色。<br><img src="assets/readme/中文-深色-右侧面板-调色板-设置label颜色.png" width="100%" alt="调色板设置标签颜色" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>INIT FLOW</sub><br>初始化流程</h2>

<div align="center">

六步完成工作区的初始化。

<table width="100%">
  <tr>
    <td valign="top" width="50%">👇 第 1 步：选择工作区并新建会话<br><img src="assets/init/中文-深色-1-创建新工作区.png" width="100%" alt="第1步：创建新工作区" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 第 2 步：新会话提示选择后端<br><img src="assets/init/中文-深色-2-新建会话-选择后端.png" width="100%" alt="第2步：新建会话并选择后端" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
  <tr>
    <td valign="top" width="50%">👇 第 3 步：选择后端为 GitHub<br><img src="assets/init/中文-深色-3-选择后端为github.png" width="100%" alt="第3步：选择后端为 GitHub" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 第 4 步：点击确认后注入提示词<br><img src="assets/init/中文-深色-4-点击确认后-注入prompt.png" width="100%" alt="第4步：点击确认后注入提示词" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
  <tr>
    <td valign="top" width="50%">👇 第 5 步：等待 AI 执行初始化<br><img src="assets/init/中文-深色-5-等待AI执行.png" width="100%" alt="第5步：等待 AI 执行初始化" style="border:1px solid #30363d;border-radius:6px"></td>
    <td valign="top" width="50%">👇 第 6 步：环境检测不通过时需要补齐并刷新。<br><img src="assets/init/中文-深色-6-环境检测页面-提示用户2项失败.png" width="100%" alt="第6步：环境检测提示用户两项失败" style="border:1px solid #30363d;border-radius:6px"></td>
  </tr>
</table>

</div>

<h2 align="center"><sub>JOIN</sub><br>欢迎您加入我们</h2>

<div align="center">

非常欢迎提交PR、共同维护项目，现在迭代中很缺对markdown后端的开发和完善，Gitlab目前无人力开发。

</div>

<h2 align="center"><sub>THANKS</sub><br>致谢</h2>

<div align="left">

感谢每一位提交 Issue、PR 与参与讨论的朋友，是你们让这个插件一点点变好。

<!-- THANKS-TABLE-ZH-START -->
| 贡献者 | 致敬 | 贡献 |
| --- | --- | --- |
| [@qawse110](https://github.com/qawse110) | 💐 | [#1960](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1960) [#1961](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1961) [#1962](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1962) [#1963](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1963) [#1964](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1964) [#1965](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1965) [#1966](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1966) [#1967](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1967) [#1968](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1968) [#1969](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1969) |
| [@zhengcookie](https://github.com/zhengcookie) | 🌹🌹🌹🌹🌹🌹 | [#960](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/960) [#1003](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1003) [#1160](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1160) [#1291](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1291) [#1942](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1942) [#1005](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1005) |
| [@pioneerAlone](https://github.com/pioneerAlone) | 🌹🌹🌹🌹🌹🌹 | [#234](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/234) [#274](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/274) [#298](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/298) [#645](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/645) [#273](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/273) [#316](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/316) |
| [@tlaunog001](https://github.com/tlaunog001) | 🌹🌹🌹🌹🌹 | [#1973](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1973) [#1974](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1974) [#1975](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1975) [#1971](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1971) [#1972](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1972) |
| [@15326325141](https://github.com/15326325141) | 🌹🌹🌹🌹🌹 | [#1786](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1786) [#1788](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1788) [#1789](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1789) [#1790](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1790) [#1791](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1791) |
| [@dwyhz](https://github.com/dwyhz) | 🌹🌹🌹🌹 | [#1985](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1985) [#1986](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1986) [#1987](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1987) [#1988](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1988) |
| [@wassup-u](https://github.com/wassup-u) | 🌹🌹🌹🌹 | [#1954](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1954) [#1955](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1955) [#1956](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1956) [#1957](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1957) |
| [@Shimmernight](https://github.com/Shimmernight) | 🌹🌹🌹🌹 | [#277](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/277) [#106](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/106) [#275](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/275) [#287](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/287) |
| [@0FN50](https://github.com/0FN50) | 🌹🌹🌹 | [#1949](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1949) [#1950](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1950) [#1951](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1951) |
| [@Drayee](https://github.com/Drayee) | 🌹🌹🌹 | [#1101](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1101) [#1606](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1606) [#1941](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1941) |
| [@SAXEM1997](https://github.com/SAXEM1997) | 🌹🌹🌹 | [#1566](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1566) [#1612](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1612) [#1879](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1879) |
| [@gzy31007](https://github.com/gzy31007) | 🌹🌹🌹 | [#1272](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1272) [#1273](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1273) [#1838](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1838) |
| [@ACGNnsj](https://github.com/ACGNnsj) | 🌹🌹🌹 | [#1498](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1498) [#1809](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1809) [#1771](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1771) |
| [@anupamme](https://github.com/anupamme) | 🌹🌹🌹 | [#727](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/727) [#728](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/728) [#1156](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1156) |
| [@9agj](https://github.com/9agj) | 🌹🌹🌹 | [#992](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/992) [#993](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/993) [#994](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/994) |
| [@buqiyong](https://github.com/buqiyong) | 🌹🌹 | [#1995](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1995) [#1997](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1997) |
| [@Bianim](https://github.com/Bianim) | 🌹🌹 | [#1994](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1994) [#1996](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1996) |
| [@billcshi](https://github.com/billcshi) | 🌹🌹 | [#1992](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1992) [#1993](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1993) |
| [@Mu-1221](https://github.com/Mu-1221) | 🌹🌹 | [#1983](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1983) [#1984](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1984) |
| [@mk3962](https://github.com/mk3962) | 🌹🌹 | [#1981](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1981) [#1982](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1982) |
| [@f2406293319-star](https://github.com/f2406293319-star) | 🌹🌹 | [#1859](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1859) [#1880](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1880) |
| [@CypressStar](https://github.com/CypressStar) | 🌹🌹 | [#1671](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1671) [#1808](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1808) |
| [@q4452542007](https://github.com/q4452542007) | 🌹🌹 | [#1555](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1555) [#1578](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1578) |
| [@Niefee](https://github.com/Niefee) | 🌹🌹 | [#1516](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1516) [#1569](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1569) |
| [@654970](https://github.com/654970) | 🌹🌹 | [#1375](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1375) [#1481](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1481) |
| [@xingmulee](https://github.com/xingmulee) | 🌹🌹 | [#1421](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1421) [#1422](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1422) |
| [@776317107](https://github.com/776317107) | 🌹🌹 | [#1375](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1375) [#1376](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1376) |
| [@qq1393950873-bit](https://github.com/qq1393950873-bit) | 🌹🌹 | [#970](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/970) [#974](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/974) |
| [@hyperion2144](https://github.com/hyperion2144) | 🌹🌹 | [#110](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/110) [#646](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/646) |
| [@arnold117](https://github.com/arnold117) | 🌹🌹 | [#574](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/574) [#575](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/575) |
| [@tafcear](https://github.com/tafcear) | 🌹🌹 | [#422](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/422) [#432](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/432) |
| [@xiSage](https://github.com/xiSage) | 🌹🌹 | [#435](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/435) [#436](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/436) |
| [@angenet](https://github.com/angenet) | 🌹🌹 | [#262](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/262) [#295](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/295) |
| [@kkkkifgtg](https://github.com/kkkkifgtg) | 🌹 | [#2000](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/2000) |
| [@killper](https://github.com/killper) | 🌹 | [#1998](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1998) |
| [@andimial](https://github.com/andimial) | 🌹 | [#1999](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1999) |
| [@xuduyixia2002-ctrl](https://github.com/xuduyixia2002-ctrl) | 🌹 | [#1998](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1998) |
| [@Lohehong](https://github.com/Lohehong) | 🌹 | [#1991](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1991) |
| [@reflux-mow](https://github.com/reflux-mow) | 🌹 | [#1990](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1990) |
| [@lone-blank](https://github.com/lone-blank) | 🌹 | [#1989](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1989) |
| [@legend0702](https://github.com/legend0702) | 🌹 | [#1980](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1980) |
| [@One-Big-Bug](https://github.com/One-Big-Bug) | 🌹 | [#1979](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1979) |
| [@MattLYT](https://github.com/MattLYT) | 🌹 | [#1978](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1978) |
| [@meimei-123](https://github.com/meimei-123) | 🌹 | [#1977](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1977) |
| [@Stinganran](https://github.com/Stinganran) | 🌹 | [#1976](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1976) |
| [@ajhillman](https://github.com/ajhillman) | 🌹 | [#1970](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1970) |
| [@sukoya](https://github.com/sukoya) | 🌹 | [#1959](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1959) |
| [@zuojinxin](https://github.com/zuojinxin) | 🌹 | [#1958](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1958) |
| [@mxn404](https://github.com/mxn404) | 🌹 | [#1953](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1953) |
| [@zhaolj](https://github.com/zhaolj) | 🌹 | [#1952](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1952) |
| [@Ryanzhaov](https://github.com/Ryanzhaov) | 🌹 | [#1948](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1948) |
| [@metapeka](https://github.com/metapeka) | 🌹 | [#1940](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1940) |
| [@fogandsun-5467](https://github.com/fogandsun-5467) | 🌹 | [#1939](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1939) |
| [@ericheroster](https://github.com/ericheroster) | 🌹 | [#1906](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1906) |
| [@liuke101](https://github.com/liuke101) | 🌹 | [#1875](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1875) |
| [@Creativeguys037](https://github.com/Creativeguys037) | 🌹 | [#1781](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1781) |
| [@jimorsm](https://github.com/jimorsm) | 🌹 | [#1779](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1779) |
| [@clipsheep6](https://github.com/clipsheep6) | 🌹 | [#1767](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1767) |
| [@Ba7nice](https://github.com/Ba7nice) | 🌹 | [#1733](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1733) |
| [@shadapang](https://github.com/shadapang) | 🌹 | [#1672](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1672) |
| [@yzysdq](https://github.com/yzysdq) | 🌹 | [#1621](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1621) |
| [@SupingZhou](https://github.com/SupingZhou) | 🌹 | [#1598](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1598) |
| [@danyanp](https://github.com/danyanp) | 🌹 | [#1595](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1595) |
| [@Iwassoobsessedwith](https://github.com/Iwassoobsessedwith) | 🌹 | [#1568](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1568) |
| [@TangSuann](https://github.com/TangSuann) | 🌹 | [#1505](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1505) |
| [@nolifeking0916](https://github.com/nolifeking0916) | 🌹 | [#1504](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1504) |
| [@GuanpengLu](https://github.com/GuanpengLu) | 🌹 | [#1478](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1478) |
| [@zyf0625-990](https://github.com/zyf0625-990) | 🌹 | [#1476](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1476) |
| [@Lichxier](https://github.com/Lichxier) | 🌹 | [#1435](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1435) |
| [@mdc707](https://github.com/mdc707) | 🌹 | [#1394](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1394) |
| [@firewfly](https://github.com/firewfly) | 🌹 | [#1392](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1392) |
| [@lilincen](https://github.com/lilincen) | 🌹 | [#1301](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/discussions/1301) |
| [@2980691758](https://github.com/2980691758) | 🌹 | [#998](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/998) |
| [@WDXXZH](https://github.com/WDXXZH) | 🌹 | [#1137](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1137) |
| [@30892096](https://github.com/30892096) | 🌹 | [#1100](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/1100) |
| [@fishke22](https://github.com/fishke22) | 🌹 | [#1000](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/1000) |
| [@jack2jiehua](https://github.com/jack2jiehua) | 🌹 | [#930](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/930) |
| [@asesr](https://github.com/asesr) | 🌹 | [#926](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/926) |
| [@SKADI0718](https://github.com/SKADI0718) | 🌹 | [#856](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/856) |
| [@li873582595](https://github.com/li873582595) | 🌹 | [#835](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/835) |
| [@zerocodefast](https://github.com/zerocodefast) | 🌹 | [#823](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/823) |
| [@seameafst](https://github.com/seameafst) | 🌹 | [#793](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/793) |
| [@SbDonger](https://github.com/SbDonger) | 🌹 | [#640](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/640) |
| [@snmtg1008](https://github.com/snmtg1008) | 🌹 | [#476](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/476) |
| [@dis0neplay](https://github.com/dis0neplay) | 🌹 | [#493](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/493) |
| [@21967201](https://github.com/21967201) | 🌹 | [#321](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/pull/321) |
| [@271912980](https://github.com/271912980) | 🌹 | [#257](https://github.com/FeatherHunter/dsh-mattpocock-skills-deck/issues/257) |
<!-- THANKS-TABLE-ZH-END -->

也感谢在评论区与讨论区留下想法的每一位朋友。如果你也遇到了问题或有新想法，欢迎直接提 Issue 或发起讨论。

</div>

<!-- CONTACT-START -->
<h2 align="center"><sub>CONNECT</sub><br>反馈与联系</h2>

<div align="center">

👏欢迎提交PR、ISSUE。星星之火可以燎原🔥有任何建议、意见、想法、吐槽、idea都可以进群交流。

<table align="center"><tr><td align="center"><b>飞书群（主）</b></td><td align="center"><b>QQ群（新）</b></td><td align="center"><b>微信群（新）</b></td></tr><tr><td><img src="https://cdn.jsdelivr.net/npm/dsh-featherhunter-plugin-base@0.1.7/data/img/card-feishu.png" width="260" alt="DSH 插件交流群 飞书群二维码" /></td><td><img src="https://cdn.jsdelivr.net/npm/dsh-featherhunter-plugin-base@0.1.7/data/img/card-qq.png" width="260" alt="DSH 插件交流群 QQ 群二维码" /></td><td><img src="https://cdn.jsdelivr.net/npm/dsh-featherhunter-plugin-base@0.1.7/data/img/card-wechat-2026-10-31.png?v=20261031" width="260" alt="DSH 插件交流群微信群二维码" /></td></tr></table>

</div>
<!-- CONTACT-END -->

<!-- STAR-HISTORY-START -->
<div align="center">

<a href="https://featherhunter.github.io/dsh-mattpocock-skills-deck/star-history.html">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/FeatherHunter/dsh-mattpocock-skills-deck/main/docs/star-history-dark.svg?v=202701010000" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/FeatherHunter/dsh-mattpocock-skills-deck/main/docs/star-history-light.svg?v=202701010000" />
  <img alt="Star History Chart" src="https://raw.githubusercontent.com/FeatherHunter/dsh-mattpocock-skills-deck/main/docs/star-history-light.svg?v=202701010000" />
  </picture>
</a>

</div>
<!-- STAR-HISTORY-END -->


<!-- MORE-START -->
<h2 align="center"><sub>MORE</sub><br>作者的其他作品</h2>

<div align="left">

喜欢这个插件的话，这些可能你也用得上：

**[dsh-prompt](https://github.com/FeatherHunter/dsh-prompt)** —— 经常反复重复的模板化提示词，存成自定义模板，选中后直接注入，不再需要耗费精力。

**[dsh-opencode-palette](https://github.com/FeatherHunter/dsh-opencode-palette)** —— 38 款 opencode 经典配色 + 20+自定义主题 一键换装 DSH。

**[dsh-im-companion](https://github.com/FeatherHunter/dsh-im-companion)** —— 给 dsh-im 加了「助理」和「家」的概念。

**[ilife](https://github.com/FeatherHunter/ilife)** —— ⚠️建设中⚠️爱生活：居家生活套件，记账、运动、饮食、体重、食谱、物品管理、作息规划、备忘录等。

</div>
<!-- MORE-END -->
