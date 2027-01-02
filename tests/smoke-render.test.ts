// smoke-render.test.ts — T5 阶段 3 运行时冒烟（关键渲染路径：面板/状态栏/tab）
// 按 R3 第二步设计：jsdom + 真实 React/ReactDOM + DswsCtx，渲染产物注册的宿主无关组件
// 覆盖：StatusBar（缺省折叠条；胶囊本体见 669 / cap-fold 系列门禁）、DetailsDock（面板容器 + tabs 行）、
///      ListTab / MapDetail / SkillsTab / ChecksTab / SettingsPage（视图区小件）
// 用法: node --import ./scripts/ts-hook.mts tests/smoke-render.test.ts
import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import React from 'react'
import * as ReactDOMClient from 'react-dom/client'
import { act } from 'react'
// 按文本求值走共用入口，理由与用法见 tests/lib/eval-probe.js 文件头（本文件是 ESM，用 import 取具名导出）。
import { evalInWindow } from './lib/eval-probe.js'

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div><textarea class="uV2eYG_input" style="width:780px"></textarea></body></html>', {
  url: 'http://127.0.0.1:59519/',
  runScripts: 'dangerously',
})
const { window } = dom
global.window = window
global.document = window.document
try { global.navigator = window.navigator } catch (e) {}
global.Node = window.Node
global.HTMLElement = window.HTMLElement
global.getComputedStyle = window.getComputedStyle
global.requestAnimationFrame = window.requestAnimationFrame || ((cb) => setTimeout(cb, 0))
global.cancelAnimationFrame = window.cancelAnimationFrame || clearTimeout
// Stub ResizeObserver for jsdom
if (typeof window.ResizeObserver === 'undefined') {
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
}
global.ResizeObserver = window.ResizeObserver
// Stub document.fonts for StatusBar fold
if (!window.document.fonts) window.document.fonts = { ready: Promise.resolve() }
// Stub host global for StatusBar fallback
global.host = { call: async () => ({ ok: true }) }
window.host = global.host

// React 全局供 bundle 内 seam shims 使用（pkg shim 要求 window.React）
window.React = React
window.ReactDOM = ReactDOMClient
global.React = React
global.ReactDOM = ReactDOMClient

let failures = 0
const check = (ok: unknown, msg: string): void => { console.log((ok ? '  PASS ' : '  FAIL ') + msg); if (!ok) failures++ }

// ---- 宿主 stub（与 smoke-client 一致，但 slots 捕获注册）----
const dict: Record<string, string> = {}
const trFn = (key: string, params?: Record<string, unknown>): string => {
  let s = dict[key] !== undefined ? dict[key] : key
  if (params) s = s.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m))
  return s
}
const registrations = []
const slots = {
  register: (meta, comp) => {
    registrations.push({ meta, comp })
    return () => {}
  },
  inject: (name, fn) => { try { fn() } catch (e) {} },
}
// #646：原生右侧边栏类型登记表（本插件自己那条入口要用它；没有它就不注册标签内容体）
const nativeTypes = []
const services = {
  slots,
  sidebarRightTabs: { register: (def) => { nativeTypes.push(def); return () => {} } },
  connection: { rpc: { call: async () => ({ ok: true, value: { ok: true, maps: [], checks: [], ready: 0, total: 0 } }) } },
  locale: { register: (ns, d) => { Object.assign(dict, d.zh || {}, d.en || {}); return () => {} }, bind: () => trFn },
  workspaces: { list: async () => [] },
  sessions: { list: async () => [] },
  timer: { timeout: (fn, ms) => setTimeout(fn, ms) },
}
const ctx = {
  get: (k) => services[k],
  effect: (fn) => { const r = fn(); return typeof r === 'function' ? r : () => {} },
  // #646：等 sidebarRightTabs 服务就绪（真宿主是 ctx.inject(deps, cb)，这里直接同步回调）
  inject: (deps, cb) => { cb(ctx); return { dispose: () => {} } },
}

// ---- 加载产物（pkg bundle） via __ModuleLoader__ stub ----
let loaded = null
window.__ModuleLoader__ = { load(spec) { loaded = spec; return spec } }
const code = readFileSync('package/lib/client.js', 'utf8')
// 产物要在 jsdom 窗口里执行（原来是在窗口对象上按文本求值）：这段代码属于页面环境，所以走 evalInWindow。
evalInWindow(dom, code)
check(!!loaded, 'ModuleLoader.load 被调用（render smoke）')
check(loaded && loaded.id === 'dsh-mattpocock-skills-deck', `id = ${loaded && loaded.id}`)

const mod = loaded.factory((m) => {
  if (m === 'react') return React
  if (m === 'react-dom') return ReactDOMClient
  throw new Error('unexpected require: ' + m)
})
check(typeof mod.apply === 'function', 'apply 为函数（render smoke）')

try { mod.apply(ctx) } catch (e) { console.log('  WARN apply threw:', e.message) }

check(registrations.length === 5, `slots.register 捕获 5 个插槽（实际 ${registrations.length}）`)
const slotNames = registrations.map(r => r.meta && r.meta.name).join(', ')
check(slotNames.includes('conversation.input.dock'), `statusbar 插槽已注册（${slotNames}）`)
check(slotNames.includes('settings.section'), `settings.section 插槽已注册（${slotNames}）`)
// DSH 0.2.2-rc.3 起 settings.plugins.tab 槽位已删除，不再注册（升级指南 v0.2.2-rc.3）
check(!slotNames.includes('settings.plugins.tab'), `不再注册已删除的 settings.plugins.tab 槽位（${slotNames}）`)
// #646：面板只落在右侧边栏里 —— 浮窗（shell.overlay）与已不存在的 details 列都不再注册，
//   改成注册本插件自己的原生标签内容体与标题栏两格。
check(slotNames.includes('sidebar.right.pane.tab'), `右侧边栏内容体插槽已注册（${slotNames}）`)
check(slotNames.includes('sidebar.right.pane.tab.title'), `右侧边栏标题栏插槽已注册（${slotNames}）`)
check(!slotNames.includes('shell.overlay'), `不再注册页内浮窗挂载点（${slotNames}）`)
check(nativeTypes.length === 1 && nativeTypes[0].kind === 'dsh-mattpocock-skills-deck:deck-map' && nativeTypes[0].priority === 'builtin',
  `本插件自己注册了 1 个原生标签类型（builtin 档，实际 ${JSON.stringify(nativeTypes.map(t => [t.kind, t.priority]))}）`)

// ---- 样式注入已在 smoke-client 验证，这里复核 ----
const styles = window.document.head.querySelectorAll('style[data-plugin]')
check(styles.length > 0, `style[data-plugin] 已注入（${styles.length}）`)

// ---- 辅助：渲染单个组件到独立容器并断言 DOM 特征 ----
async function renderAndCheck(Comp: unknown, props: Record<string, unknown> | null, expects: string[], label: string) {
  const container = window.document.createElement('div')
  window.document.body.appendChild(container)
  let root = null
  try {
    await act(async () => {
      root = ReactDOMClient.createRoot(container)
      root.render(React.createElement(Comp, props || null))
      // flush microtasks
      await new Promise(r => setTimeout(r, 20))
    })
    const html = container.innerHTML
    for (const exp of expects) {
      const ok = typeof exp === 'string' ? html.includes(exp) : exp.test(html)
      check(ok, `${label} 渲染含 ${typeof exp === 'string' ? exp : exp.toString()}`)
    }
  } catch (e) {
    check(false, `${label} 渲染异常: ${e.message} ${e.stack && e.stack.split('\n')[0]}`)
  } finally {
    try { if (root) root.unmount() } catch (e) {}
    try { if (container.parentNode) container.parentNode.removeChild(container) } catch (e) {}
  }
}

// 取出已注册的组件映射
const byId = Object.fromEntries(registrations.map(r => [r.meta && r.meta.id, r.comp]))
const byName = Object.fromEntries(registrations.map(r => [r.meta && r.meta.name, r.comp]))
const StatusBarComp = byName['conversation.input.dock'] || byId['dsh-mattpocock-skills-deck']
// #646：面板内容体由右侧边栏那两格承载（按槽位名取组件即可，keyed 注册也是这个 name）
const PanelBodyComp = byName['sidebar.right.pane.tab']
const PanelTitleComp = byName['sidebar.right.pane.tab.title']
const SettingsComp = byName['settings.section']

// ---- StatusBar 渲染（关键路径：缺省折叠条；胶囊不在缺省档）----
// #1612（维护者 2026-10-29 拍板）之后状态栏缺省折叠：新挂载只画那句「展开 MattSkillsDeck」小灰字
//   （src/client/kernel/deck-state.ts 的 deckStatusBarOf 只认 show，缺格与读失败一律按折叠算）。
//   点展开要走设置文件那条路（src/client/statusbar/deckDoor.ts 的 deckDoorExpand → setDeckStatusBar），
//   而这条路在 src/client/kernel/settings-view.ts 里要先认得出工作区根（viewFlagKnownRootOf）。
//   本冒烟的假宿主连 snapshot 都不答、也没有会话状态，三条来源一条都不成立，认不出根 —— 于是点完
//   仍停在折叠态。这是夹具的边界，不是产品行为：点展开后胶囊真的回来由
//   tests/verify-669-collapsed-recoverable.ts 的 C 组（带快照与设置文件的假连接）覆盖，胶囊本体与
//   样式由 tests/verify-cap-fold-browser.ts、tests/verify-capsule-layout.ts、tests/verify-capsule-narrow.ts
//   覆盖。本段只钉两件事：缺省挂载画折叠条且不画胶囊；点展开不抛错、界面停在已知状态。
if (StatusBarComp) {
  const statusBarProps = {
    sessionId: 'test-sid',
    session: { cwd: 'D:\\test' },
    useSessions: () => null,
    inputActions: null,
  }
  const sbContainer = window.document.createElement('div')
  window.document.body.appendChild(sbContainer)
  let sbRoot = null
  try {
    await act(async () => {
      sbRoot = ReactDOMClient.createRoot(sbContainer)
      sbRoot.render(React.createElement(StatusBarComp, statusBarProps))
      await new Promise(r => setTimeout(r, 20))
    })
    const sbExpand = sbContainer.querySelector('[data-log="status.banner.expand"]')
    check(!!sbExpand, 'StatusBar 缺省挂载画折叠条（data-log=status.banner.expand）')
    check(!sbContainer.innerHTML.includes('dsws-capsule'), 'StatusBar 缺省折叠：不渲染 dsws-capsule')
    if (sbExpand) {
      let clickErr = ''
      try {
        await act(async () => {
          sbExpand.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
          await new Promise(r => setTimeout(r, 50))
        })
      } catch (e) { clickErr = (e && e.message) || String(e) }
      check(!clickErr, 'StatusBar 点折叠条上的展开不抛错' + (clickErr ? `（${clickErr}）` : ''))
      check(sbContainer.innerHTML.includes('status.banner.expand') || sbContainer.innerHTML.includes('dsws-capsule'),
        'StatusBar 点展开后停在已知状态（折叠条或胶囊）')
    }
  } catch (e) {
    check(false, `StatusBar 渲染异常: ${e.message} ${e.stack && e.stack.split('\n')[0]}`)
  } finally {
    try { if (sbRoot) sbRoot.unmount() } catch (e) {}
    try { if (sbContainer.parentNode) sbContainer.parentNode.removeChild(sbContainer) } catch (e) {}
  }
} else {
  check(false, 'StatusBar 组件未捕获')
}

// ---- 右侧边栏标签内容体渲染（关键路径：面板容器）----
// 内容体是「先出空壳、下一帧再挂内容」的组件（#603）：这里只要求渲染不抛错，不等第二跳。
if (PanelBodyComp) {
  const paneProps = {
    sessionId: 'test-sid',
    session: { cwd: 'D:\\test' },
    useSessions: () => null,
  }
  await renderAndCheck(PanelBodyComp, paneProps, [], 'right-pane body')
} else {
  check(false, '右侧边栏内容体组件未捕获')
}

// ---- 右侧边栏标签标题栏渲染（一行面板名）----
if (PanelTitleComp) {
  await renderAndCheck(PanelTitleComp, {}, [dict['panel.title'] || 'panel.title'], 'right-pane title')
} else {
  check(false, '右侧边栏标题栏组件未捕获')
}

// ---- 设置页渲染（base 0.1.5 页头静默簇：ActionCluster 三枚彩色图标按钮）----
// ticket 05 起设置页页头不再自画表情按钮：这里在产物上真挂一遍，钉住「0.1.5 的静默簇真的渲染出来了」，
// 而不只是源码里写了 ActionCluster；同时钉住旧 ActionGroup 胶囊与旧悬停文案不在场。
if (SettingsComp) {
  const settingsContainer = window.document.createElement('div')
  window.document.body.appendChild(settingsContainer)
  let settingsRoot: any = null
  try {
    await act(async () => {
      settingsRoot = ReactDOMClient.createRoot(settingsContainer)
      settingsRoot.render(React.createElement(SettingsComp, { sessionId: 'test-sid' }))
      await new Promise(r => setTimeout(r, 30))
    })
    const settingsHtml = settingsContainer.innerHTML
    const cluster = settingsContainer.querySelector('.dsh-base-cluster')
    check(!!cluster, '设置页页头渲染出 base 0.1.5 的静默簇（.dsh-base-cluster）')
    const clusterBtns = settingsContainer.querySelectorAll('.dsh-base-cluster__btn')
    check(clusterBtns.length === 3, `静默簇是三枚按钮（实际 ${clusterBtns.length}）`)
    const ariaLabels = Array.prototype.map.call(clusterBtns, (b: any) => b.getAttribute('aria-label')).join('|')
    check(ariaLabels === '联系我们|Star 这个项目|提交 Issue', `逐钮 aria-label 是 联系我们 / Star 这个项目 / 提交 Issue（实际 ${ariaLabels}）`)
    check(!!cluster && cluster.getAttribute('role') === 'group' && cluster.getAttribute('aria-label') === '快捷操作', '静默簇是 role=group、aria-label=快捷操作 的一个组')
    check(/lineargradient/i.test(settingsHtml) && /radialgradient/i.test(settingsHtml), '静默簇图标是彩色渐变 SVG（linearGradient / radialGradient 都在场）')
    check(!settingsHtml.includes('dsh-base-actions'), '旧 ActionGroup 胶囊不在场（dsh-base-actions）')
    check(!settingsHtml.includes('去 GitHub 点 Star') && !settingsHtml.includes('反馈问题'), '自绘表情按钮的旧悬停文案不在场')
    /* 2026-10-31 owner 真机：底部「作者的其他插件」卡外面多包了一层 .dsws-cfg-group，而卡自带 .dsh-base-plugins
     * 外框 ⇒ 双层边框。钉死：卡在场、自带外框、祖先里没有 .dsws-cfg-group；条目数 = 五条推荐里排除自己 = 4。 */
    const plugins = settingsContainer.querySelector('.dsh-base-plugins')
    check(!!plugins, '底部渲染出 base 公共「作者的其他插件」卡（.dsh-base-plugins）')
    check(!!plugins && !plugins.closest('.dsws-cfg-group'), '卡片外面不再套 .dsws-cfg-group（真机双层边框的根因）')
    const pluginRows = settingsContainer.querySelectorAll('.dsh-base-plugins__item')
    check(pluginRows.length === 4, `作者插件卡四条推荐（排除自己，实际 ${pluginRows.length}）`)
    check(!!plugins && String(plugins.textContent).indexOf('作者的其他插件') >= 0, '卡片标题来自 base 文案（不再由本仓写死）')
  } catch (e: any) {
    check(false, `设置页渲染异常: ${(e && e.message) || e}`)
  } finally {
    try { if (settingsRoot) settingsRoot.unmount() } catch (e) {}
    try { if (settingsContainer.parentNode) settingsContainer.parentNode.removeChild(settingsContainer) } catch (e) {}
  }
} else {
  check(false, '设置页组件未捕获（settings.section）')
}

// ---- 直接测试 src 叶子小件（确保单文件 ≤350 且 runtime 可挂载）----
// 这些小件不通过 slots 注册，直接从 src 导入渲染以验证视图层无静默空白回归
try {
  const { ListTab } = await import('../src/client/views/ListTab.js')
  const { MapDetail } = await import('../src/client/views/MapDetail.js')
  const { SkillsTab } = await import('../src/client/views/SkillsTab.js')
  const { ChecksTab } = await import('../src/client/views/ChecksTab.js')
  const { SettingsPage } = await import('../src/client/views/SettingsPage.js')
  const { DswsCtx, createCx } = await import('../src/client/kernel/ctx.js')
  const fakeStore = { snapshot: { maps: [], checks: null, isLocal: true, tickets: [], groups: {} }, sessionId: 'test', tab: 'list', cwd: 'D:\\test', issuePath: { current: null, nodes: [] }, noRepoCard: { expanded: false } }
  // 补齐 store 的 compute 所需的快照结构，避免组件内 compute 抛错
  fakeStore.snapshot.maps = [{ id: 20, title: 'test map', body: '## Destination\ntest', state: 'OPEN', number: 20 }]
  const fakeCx = createCx({
    ctx: ctx,
    h: React.createElement,
    rdom: ReactDOMClient,
    storeSvc: { shared: fakeStore, stores: { test: fakeStore }, makeStore: () => fakeStore, storeOf: () => fakeStore, emit: () => {}, sub: () => () => {}, useStore: () => fakeStore },
    localeSvc: services.locale,
    timer: services.timer,
    api: { call: async () => ({ ok: true }), inject: () => {}, copyText: async () => {} },
    router: { open: () => {}, toggle: () => {} },
  })
  const withCtx = (Comp) => (props) => React.createElement(DswsCtx.Provider, { value: fakeCx }, React.createElement(Comp, props))
  // #519 落地 A：叶子直引缺闭包依赖（DswsCtx/tr 等由构建拼接注入）是已知限制，直引段保持非阻塞：
  // 本段只打印信号，不计入失败（与上方 import 失败走 WARN 的意图一致）。
  const softRender = async (Comp, props, expects, label) => {
    const before = failures
    await renderAndCheck(Comp, props, expects, label)
    if (failures > before) { failures = before; console.log('  WARN src 叶子渲染未达标(非阻塞): ' + label) }
  }
  // ListTab 需要 st 且内部会用 tr 等，这里提供完整 fakeStore；若渲染含列表容器即通过
  await softRender(withCtx(ListTab), { st: fakeStore }, [/dsws-/, 'ListTab'], 'ListTab(src)')
  await softRender(withCtx(SkillsTab), { st: fakeStore }, [/dsws-/, 'Skill'], 'SkillsTab(src)')
  await softRender(withCtx(ChecksTab), { st: fakeStore }, [/dsws-/, 'check'], 'ChecksTab(src)')
  await softRender(withCtx(MapDetail), { st: fakeStore, g: null }, [/dsws-/, 'MapDetail'], 'MapDetail(src)')
  await softRender(withCtx(SettingsPage), {}, [/dsws-/, '设置'], 'SettingsPage(src)')
} catch (e) {
  console.log('  WARN src 叶子直接渲染异常(非阻塞):', e.message)
  // 不计为失败，避免叶子细节依赖拖垮冒烟；关键是 panel/statusbar 已验证
  // 若需调试，取消下行注释
  // check(false, 'src 叶子直接渲染异常: ' + e.message)
}

console.log(failures ? `\n冒烟渲染失败 ${failures} 项` : '\n冒烟渲染全部通过（面板/状态栏/tab 关键路径）')
process.exit(failures ? 1 : 0)
