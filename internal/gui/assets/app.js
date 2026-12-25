// deck 前端入口：外壳、页面切换、批量操作、设置持久化。
import { el, html, icon, SettingRow, Switch, PixelControl, DimensionControl, SelectControl, FontControl } from './controls.js'
import { api, messageOf } from './api.js'
import { ModelDialog } from './modal.js'

// ---- 常量 ----
const FEATURES = [
  { id: 'codex', name: 'Codex', iconSrc: 'icons/codex.png' },
  { id: 'droid', name: 'Droid', iconSrc: 'icons/droid.svg' },
  { id: 'paseo', name: 'Paseo', iconSrc: 'icons/paseo.png' },
  { id: 'workbuddy', name: 'WorkBuddy', iconSrc: 'icons/workbuddy.png' },
  { id: 'claude', name: 'Claude', iconSrc: 'icons/claude.png' },
  { id: 'dsh', name: 'DSH', iconSrc: 'icons/dsh.svg' },
  { id: 't3code', name: 'T3Code', iconSrc: 'icons/t3code.png' },
  { id: 'zcode', name: 'ZCode', iconSrc: 'icons/zcode.png' },
  { id: 'antigravity', name: 'Antigravity', iconSrc: 'icons/antigravity.png' },
]
const DEFAULT_MENU_ORDER = ['codex', 'antigravity', 'dsh', 'paseo', 't3code', 'droid', 'claude', 'zcode', 'workbuddy']
// fontScript：应用拒绝调试端口，复制脚本给用户在 DevTools 中执行。
const APPLICATIONS = {
  codex: { name: 'Codex', sidebarWidth: true, maxWidth: false, chatHeight: false, fontFamily: true, fontSize: true, merge: false, diff: false, changes: false, summary: true, terminal: true, fontScript: false, credits: false },
  antigravity: { name: 'Antigravity', sidebarWidth: true, sidebarMode: true, fontFamily: true, fontSize: true, terminal: true },
  droid: { name: 'Droid', sidebarWidth: true, sidebarMode: true, maxWidth: true, chatHeight: true, fontFamily: true, fontSize: true, merge: false, diff: false, changes: false, summary: false, terminal: true, fontScript: false, credits: false },
  t3code: { name: 'T3Code', sidebarWidth: true, fontFamily: true, fontSize: true, terminal: true, changes: false },
  zcode: { name: 'ZCode', sidebarWidth: true, maxWidth: false, chatHeight: false, fontFamily: true, fontSize: true, merge: false, diff: false, changes: true, summary: false, terminal: true, fontScript: false, credits: false },
  workbuddy: { name: 'WorkBuddy', sidebarWidth: true, maxWidth: true, chatHeight: false, fontFamily: true, fontSize: true, merge: false, diff: false, changes: false, summary: false, terminal: false, fontScript: false, credits: true },
  claude: { name: 'Claude', sidebarWidth: false, maxWidth: false, chatHeight: false, fontFamily: true, fontSize: false, merge: false, diff: false, changes: false, summary: false, terminal: false, fontScript: true, credits: false },
  dsh: { name: 'DSH', sidebarWidth: true, maxWidth: true, chatHeight: true, fontFamily: true, fontSize: true, merge: false, diff: false, changes: false, summary: false, terminal: true, fontScript: false, credits: true },
  paseo: { name: 'Paseo', sidebarWidth: true, sidebarMode: true, maxWidth: true, chatHeight: false, fontFamily: false, fontSize: false, merge: true, diff: true, changes: false, summary: false, terminal: false, fontScript: false, credits: false },
}
const PORTS = { codex: 9331, droid: 9332, zcode: 9333, workbuddy: 9334, dsh: 9335, paseo: 9337, claude: 9339, t3code: 9340, antigravity: 9341 }
const DEFAULT_DROID = {
  width: '70vw', sidebarWidth: '15vw', sidebarMode: 'normal', maxWidth: '90rem', chatHeight: '80px',
  fontFamily: 'Maple Mono NF CN', fontSize: 17, fontWeight: 300, boldFontWeight: 700, terminalFollow: true,
  backgroundColor: '#111111', foregroundColor: '#F0F0F0',
  hideLocalMerge: false, hideGitDiff: false, hideChanges: false, preventSummary: false, showWorkbuddyCredits: false, port: 9332, executablePath: '',
}
const DEFAULT_APPLICATIONS = {
  codex: { ...DEFAULT_DROID, fontWeight: 100, preventSummary: true, exitOnClose: true, port: PORTS.codex },
  antigravity: { ...DEFAULT_DROID, fontWeight: 100, port: PORTS.antigravity },
  droid: { ...DEFAULT_DROID },
  t3code: { ...DEFAULT_DROID, fontSize: 18, hideChanges: false, port: PORTS.t3code },
  zcode: { ...DEFAULT_DROID, fontSize: 18, hideChanges: true, port: PORTS.zcode },
  workbuddy: { ...DEFAULT_DROID, fontWeight: 200, showWorkbuddyCredits: true, exitOnClose: true, port: PORTS.workbuddy },
  claude: { ...DEFAULT_DROID, port: PORTS.claude },
  dsh: { ...DEFAULT_DROID, defaultReasoningEffort: 'xhigh', showWorkbuddyCredits: true, exitOnClose: true, port: PORTS.dsh },
  paseo: { ...DEFAULT_DROID, hideLocalMerge: true, hideGitDiff: true, port: PORTS.paseo },
}
const DEFAULT_APPEARANCE = { fontFamily: 'Maple Mono NF CN', fontSize: 17, mode: 'compact' }
const DEFAULT_FONT_OPTIONS = ['default', 'Maple Mono NF CN', 'Cascadia Mono, LXGW WenKai Mono', 'Maple Mono Normal NF CN']
const DEFAULT_TERMINAL = { fontFamily: 'Maple Mono NF CN', fontSize: 12, fontWeight: 100, windowSize: '120x30', windowSizeOptions: ['120x30', '168x48'], settingsPaths: [] }
const DEFAULT_HARNESS_SETTINGS = { modelsCollapsed: true, mcpsCollapsed: true }
const SYSTEM_FONT = '"Segoe UI", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif'
const BATCH_ACTION_LABELS = { start: '启动', restart: '重启', exit: '退出' }
const BATCH_STAGE_LABELS = { queued: '等待处理…', detecting: '检测安装…', checking: '检查运行状态…', stopping: '正在退出…', starting: '正在启动…', waiting: '等待窗口就绪…', applying: '正在应用界面设置…', maximizing: '正在最大化窗口…' }
const PLATFORM_NAMES = { windows: 'Windows', darwin: 'macOS', linux: 'Linux' }

// ---- 状态 ----
const state = {
  ready: false,
  desktop: false,
  version: '0.0.1',
  platform: 'windows',
  active: 'start',
  collapsed: false,
  menuOrder: [...DEFAULT_MENU_ORDER],
  applications: JSON.parse(JSON.stringify(DEFAULT_APPLICATIONS)),
  appearance: { ...DEFAULT_APPEARANCE },
  fontOptions: [...DEFAULT_FONT_OPTIONS],
  terminal: { ...DEFAULT_TERMINAL },
  terminalConfigs: null,
  terminalConfigsError: '',
  terminalExpanded: false,
  harnessSettings: { ...DEFAULT_HARNESS_SETTINGS },
  theme: 'system',
  startupMode: 'default',
  openAtLogin: false,
  startupAvailable: false,
  systemDark: matchMedia('(prefers-color-scheme: dark)').matches,
  busy: null, // { id, action, scope? }
  batchProgress: null,
  batchRunning: false,
  batchRequest: 0,
  batchError: '',
  selectedApplications: [],
  advanced: false,
  notice: null,
  bootError: '',
  configWarning: '',
  saveErrors: {},
  detectionCache: new Map(),
  detectionRequests: new Map(),
  restoreConfirmation: null,
  config: {},
}

const featureOf = id => FEATURES.find(item => item.id === id)

// ---- 校验（与 shared/types.ts 一致）----
const sizePattern = '(?:0|[1-9][0-9]{0,3})(?:\\.[0-9]+)?'
const widthPattern = new RegExp(`^(?:auto|fit-content|${sizePattern}(?:px|rem|em|vw|vh|%))$`)
const maxPattern = new RegExp(`^(?:none|${sizePattern}(?:px|rem|em|vw|vh|%))$`)
const sidebarPattern = new RegExp(`^${sizePattern}(?:px|rem|em|vw|vh|%)$`)
const heightPattern = new RegExp(`^(?:auto|${sizePattern}(?:px|rem|em|vh|%))$`)

function settingsErrors(value) {
  const errors = {}
  if (!widthPattern.test(value.width)) errors.width = '请输入有效宽度，例如 70vw、80% 或 1200px'
  if (!sidebarPattern.test(value.sidebarWidth)) errors.sidebarWidth = '请输入有效侧栏宽度，例如 15vw、15% 或 280px'
  if (value.sidebarMode !== undefined && value.sidebarMode !== 'normal' && value.sidebarMode !== 'compact') errors.sidebarMode = '左侧栏模式无效'
  if (!maxPattern.test(value.maxWidth)) errors.maxWidth = '请输入有效最大宽度，例如 90rem 或 1200px'
  if (!heightPattern.test(value.chatHeight)) errors.chatHeight = '请输入有效高度，例如 80px'
  if (!Number.isInteger(value.fontSize) || value.fontSize < 8 || value.fontSize > 72) errors.fontSize = '字号须为 8–72 的整数'
  if (!Number.isInteger(value.boldFontWeight) || value.boldFontWeight < 100 || value.boldFontWeight > 1000) errors.boldFontWeight = '粗体字重须为 100–1000 的整数'
  if (!Number.isInteger(value.fontWeight) || value.fontWeight < 100 || value.fontWeight > 1000) errors.fontWeight = '字重须为 100–1000 的整数'
  if (!/^#[0-9a-f]{6}$/i.test(value.backgroundColor ?? '#111111')) errors.backgroundColor = '背景须为六位十六进制颜色，例如 #111111'
  if (!/^#[0-9a-f]{6}$/i.test(value.foregroundColor ?? '#F0F0F0')) errors.foregroundColor = '前景须为六位十六进制颜色，例如 #F0F0F0'
  if (!value.fontFamily.trim() || value.fontFamily.length > 300 || /[;{}<>\r\n]/.test(value.fontFamily)) errors.fontFamily = '请填写字体名称，不能包含 CSS 控制字符'
  if (!Number.isInteger(value.port) || value.port < 1024 || value.port > 65535) errors.port = '端口须为 1024–65535 的整数'
  if (typeof value.executablePath !== 'string' || /[\r\n\0]/.test(value.executablePath)) errors.executablePath = '应用路径无效'
  return errors
}

function terminalFontError(value) {
  return typeof value !== 'string' || !value.trim() || value.length > 300 || /[;{}<>\r\n]/.test(value) ? '请填写字体名称，不能包含 CSS 控制字符' : ''
}

function terminalFontSizeError(value) {
  return Number.isInteger(value) && value >= 6 && value <= 72 ? '' : '字号须为 6–72 的整数'
}

function terminalFontWeightError(value) {
  return Number.isInteger(value) && value >= 100 && value <= 950 ? '' : '字重须为 100–950 的整数'
}

// 与后端 settings.ParseWindowSize 一致：列数x行数，均为 1–999。
function terminalWindowSizeError(value) {
  const match = /^\s*([0-9]{1,3})\s*[xX×*]\s*([0-9]{1,3})\s*$/.exec(typeof value === 'string' ? value : '')
  return match && Number(match[1]) >= 1 && Number(match[2]) >= 1 ? '' : '请按“列数x行数”填写窗口大小，例如 120x30，列数和行数须为 1–999 的整数'
}

function appearanceErrors(value) {
  const errors = {}
  if (typeof value.fontFamily !== 'string' || !value.fontFamily.trim() || value.fontFamily.length > 300 || /[;{}<>\r\n]/.test(value.fontFamily)) errors.fontFamily = '请输入有效的字体名称'
  if (!Number.isInteger(value.fontSize) || value.fontSize < 10 || value.fontSize > 24) errors.fontSize = '字号须为 10–24 的整数'
  if (value.mode !== 'normal' && value.mode !== 'compact') errors.mode = '界面模式无效'
  return errors
}

function normalizeMenuOrder(input) {
  const saved = Array.isArray(input) ? input.filter(id => DEFAULT_MENU_ORDER.includes(id)) : []
  const merged = [...new Set([...saved, ...DEFAULT_MENU_ORDER])]
  const insertMissingAfter = (id, anchor) => {
    if (saved.includes(id)) return
    merged.splice(merged.indexOf(id), 1)
    merged.splice(merged.indexOf(anchor) + 1, 0, id)
  }
  insertMissingAfter('antigravity', 'codex')
  insertMissingAfter('dsh', 'antigravity')
  insertMissingAfter('t3code', 'paseo')
  insertMissingAfter('droid', 't3code')
  insertMissingAfter('claude', 'droid')
  return merged
}

// ---- 应用图标 ----
function appIconNode(id, size = 20) {
  const feature = featureOf(id)
  const img = el('img', `app-icon app-icon-${id}`)
  img.src = feature.iconSrc
  img.width = size
  img.height = size
  img.alt = ''
  img.setAttribute('aria-hidden', 'true')
  img.draggable = false
  return img
}

// ---- 外壳渲染 ----
const shell = {
  appShell: document.getElementById('app-shell'),
  brandBar: document.getElementById('brand-bar'),
  menuGlobal: document.getElementById('menu-global'),
  menuApps: document.getElementById('menu-apps'),
  announcement: document.getElementById('menu-announcement'),
  sidebarBottom: document.getElementById('sidebar-bottom'),
  titlebar: document.getElementById('titlebar'),
  pageContainer: document.getElementById('page-container'),
  overlays: document.getElementById('overlays'),
}

let harnessPage = null
let usagePage = null

function renderBrandBar() {
  const bar = shell.brandBar
  bar.textContent = ''
  const caption = el('div', 'brand-caption')
  caption.appendChild(html('span', '', icon('maximize2', 22)))
  if (!state.collapsed) caption.appendChild(el('span', '', 'deck'))
  bar.appendChild(caption)
  const toggle = el('button', 'icon-button collapse-toggle')
  toggle.title = state.collapsed ? '展开菜单' : '收起菜单'
  toggle.setAttribute('aria-label', state.collapsed ? '展开菜单' : '收起菜单')
  toggle.setAttribute('aria-expanded', state.collapsed ? 'false' : 'true')
  toggle.innerHTML = icon('panelLeft', 18, 1.6)
  toggle.addEventListener('click', () => { state.collapsed = !state.collapsed; renderNavigation() })
  bar.appendChild(toggle)
}

function globalMenuItem(id, label, iconName) {
  const selected = state.active === id
  const item = el('button', `feature-item ${selected ? 'selected' : ''}`)
  item.dataset.page = id
  item.setAttribute('aria-label', label)
  if (selected) item.setAttribute('aria-current', 'page')
  item.title = label
  item.innerHTML = icon(iconName, 20, 1.6)
  if (!state.collapsed) item.appendChild(el('span', '', label))
  item.addEventListener('click', () => setActive(id))
  return item
}

function renderMenus() {
  shell.menuGlobal.textContent = ''
  shell.menuGlobal.appendChild(globalMenuItem('start', '开始', 'play'))
  shell.menuGlobal.appendChild(globalMenuItem('harness', 'Harness', 'slidersHorizontal'))
  shell.menuGlobal.appendChild(globalMenuItem('usage', '用量', 'chartColumn'))

  shell.menuApps.textContent = ''
  shell.menuApps.classList.toggle('menu-dragging', !!menuDrag.dragging)
  state.menuOrder.forEach(id => {
    const feature = featureOf(id)
    const selected = state.active === id
    const item = el('button', `feature-item draggable-menu-item ${selected ? 'selected' : ''} ${menuDrag.dragging === id ? 'drag-source' : ''} ${menuDrag.dropTarget?.id === id ? (menuDrag.dropTarget.after ? 'drop-after' : 'drop-before') : ''}`)
    item.setAttribute('aria-label', feature.name)
    if (selected) item.setAttribute('aria-current', 'page')
    item.dataset.featureId = id
    item.title = `${feature.name} · Ctrl+${state.menuOrder.indexOf(id) + 1} · 拖动调整顺序`
    const iconWrap = el('div', 'menu-icon')
    iconWrap.appendChild(appIconNode(id, 20))
    iconWrap.appendChild(html('span', '', icon('gripVertical', 18, 2, 'menu-grip')))
    item.appendChild(iconWrap)
    if (!state.collapsed) item.appendChild(el('span', '', feature.name))
    item.addEventListener('pointerdown', event => startMenuDrag(event, id))
    item.addEventListener('pointermove', moveMenuDrag)
    item.addEventListener('pointerup', dropMenuDrag)
    item.addEventListener('pointercancel', endMenuDrag)
    item.addEventListener('lostpointercapture', endMenuDrag)
    item.addEventListener('click', () => { if (!menuDrag.blockClick) setActive(id) })
    item.addEventListener('keydown', event => {
      menuDrag.blockClick = false
      if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || !state.ready || state.bootError) return
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const index = state.menuOrder.indexOf(id)
      const target = featureOf(state.menuOrder[index + direction])
      if (target) reorderMenu(id, target.id, direction === 1)
    })
    shell.menuApps.appendChild(item)
  })

  shell.sidebarBottom.textContent = ''
  const settingsItem = el('button', `feature-item own-settings ${state.active === 'settings' ? 'selected' : ''}`)
  if (state.active === 'settings') settingsItem.setAttribute('aria-current', 'page')
  settingsItem.dataset.page = 'settings'
  settingsItem.title = '设置 · Ctrl+,'
  settingsItem.innerHTML = icon('settings2', 18, 1.6)
  if (!state.collapsed) settingsItem.appendChild(el('span', '', '设置'))
  settingsItem.addEventListener('click', () => setActive('settings'))
  shell.sidebarBottom.appendChild(settingsItem)
  if (!state.collapsed) {
    const badge = el('div', 'local-badge')
    badge.appendChild(html('span', '', icon('monitor', 14)))
    badge.appendChild(el('span', '', PLATFORM_NAMES[state.platform] || state.platform))
    badge.appendChild(el('small', '', `v${state.version}`))
    shell.sidebarBottom.appendChild(badge)
  }
}

function renderTitlebar() {
  const bar = shell.titlebar
  bar.textContent = ''
  const breadcrumb = el('div', 'breadcrumb')
  breadcrumb.appendChild(el('span', '', 'deck'))
  breadcrumb.appendChild(html('span', '', icon('chevronRight', 13)))
  breadcrumb.appendChild(el('span', '', pageTitle()))
  bar.appendChild(breadcrumb)
}

function pageTitle() {
  if (state.active === 'settings') return '设置'
  if (state.active === 'start') return '开始'
  if (state.active === 'harness') return 'Harness'
  if (state.active === 'usage') return '用量'
  return featureOf(state.active)?.name ?? ''
}

function pageIconName() {
  if (state.active === 'settings') return 'settings2'
  if (state.active === 'start') return 'play'
  if (state.active === 'harness') return 'slidersHorizontal'
  if (state.active === 'usage') return 'chartColumn'
  return null
}

let menuOrderRendered
function renderNavigation() {
  shell.appShell.classList.toggle('sidebar-collapsed', state.collapsed)
  renderBrandBar()
  renderMenus()
  menuOrderRendered = state.menuOrder
}

function renderShell() {
  // 顺序调整时总是创建新数组，普通页面切换只需移动选中标记。
  if (menuOrderRendered !== state.menuOrder) renderNavigation()
  else {
    const previous = shell.appShell.querySelector('.feature-item[aria-current="page"]')
    const next = shell.appShell.querySelector(`[data-page="${state.active}"], [data-feature-id="${state.active}"]`)
    if (previous !== next) {
      previous?.classList.remove('selected')
      previous?.removeAttribute('aria-current')
      next?.classList.add('selected')
      next?.setAttribute('aria-current', 'page')
    }
  }
  if (!shell.titlebar.childElementCount) renderTitlebar()
  else shell.titlebar.querySelector('.breadcrumb').lastElementChild.textContent = pageTitle()
  renderPage()
}

// ---- 页面渲染 ----
const pages = { settings: el('div', 'settings-page app-settings-page') }

// 异步回调（保存、批量进度）合并到下一帧重绘，避免同一帧内多次整页重建。
let pageFrame = 0
function schedulePage() {
  if (!pageFrame) pageFrame = requestAnimationFrame(() => { pageFrame = 0; renderPage() })
}

// 整页重绘会替换所有节点；按 id 恢复焦点、光标和滚动位置，避免输入过程中焦点丢失。
function capturePageFocus() {
  const scroller = document.getElementById('main-content')
  const scrollTop = scroller.scrollTop
  const active = document.activeElement
  const id = active instanceof HTMLElement && active.id && shell.pageContainer.contains(active) ? active.id : ''
  const selection = id && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null
  return () => {
    if (scrollTop) scroller.scrollTop = scrollTop
    if (!id) return
    const next = document.getElementById(id)
    if (!(next instanceof HTMLElement) || next === active || next.disabled || !shell.pageContainer.contains(next)) return
    next.focus({ preventScroll: true })
    if (selection) { try { next.setSelectionRange(...selection) } catch { /* 部分输入类型不支持选区 */ } }
  }
}

function renderPage() {
  if (pageFrame) { cancelAnimationFrame(pageFrame); pageFrame = 0 }
  const container = shell.pageContainer
  if (!state.ready) {
    container.textContent = ''
    return
  }
  const restoreFocus = capturePageFocus()
  container.textContent = ''

  if (state.bootError) {
    const banner = el('div', 'error-banner', `初始化失败：${state.bootError}`)
    container.appendChild(banner)
  }
  if (state.configWarning) container.appendChild(el('div', 'info-banner', state.configWarning))
  const saveErrorList = Object.values(state.saveErrors)
  if (saveErrorList.length) {
    const banner = el('div', 'error-banner', `自动保存失败：${saveErrorList.join('；')}`)
    banner.setAttribute('role', 'alert')
    container.appendChild(banner)
  }

  const header = el('div', 'page-header')
  const titleGroup = el('div', 'page-title-group')
  const iconName = pageIconName()
  if (iconName) titleGroup.appendChild(html('span', '', icon(iconName, 26, 1.6)))
  else titleGroup.appendChild(appIconNode(state.active, 26))
  titleGroup.appendChild(el('h1', '', pageTitle()))
  header.appendChild(titleGroup)
  if (state.active === 'usage') {
    header.appendChild(usagePage.actions)
  } else if (!['settings', 'start', 'harness'].includes(state.active)) {
    const actions = el('div', 'page-header-actions')
    const id = state.active
    const errors = settingsErrors(state.applications[id])
    const detection = state.detectionCache.get(detectionKey(id))
    const missing = detection?.checked && !detection.installation
    const invalid = Object.keys(errors).length > 0
    const disabled = !state.desktop || !!state.busy || !state.ready || !!state.bootError
    const running = state.busy?.id === id
    const start = el('button', 'button primary start-button')
    start.innerHTML = `${running && running.action === 'apply' ? icon('refreshCw', 15, 2, 'spin') : icon('play', 15, 2, 'fill-current')}<span>${running && running.action === 'apply' ? '启动中…' : '启动'}</span>`
    start.disabled = disabled || invalid || missing
    start.addEventListener('click', () => { void run(id, 'apply') })
    const quit = el('button', 'button secondary start-button')
    quit.innerHTML = `${running && running.action === 'exit' ? icon('refreshCw', 15, 2, 'spin') : icon('logOut', 15)}<span>${running && running.action === 'exit' ? '退出中…' : '退出'}</span>`
    quit.title = `完整退出 ${pageTitle()}`
    quit.disabled = disabled || !!errors.executablePath || missing
    quit.addEventListener('click', () => { void run(id, 'exit') })
    actions.appendChild(start)
    actions.appendChild(quit)
    header.appendChild(actions)
  }
  container.appendChild(header)

  if (state.active === 'start') container.appendChild(renderStartPage())
  else if (state.active === 'harness') {
    container.appendChild(harnessPage.node)
    // 离开页面时资源仍可更新，重新挂载时只补绘有变化的区块。
    harnessPage.render()
  } else if (state.active === 'usage') {
    container.appendChild(usagePage.node)
    usagePage.refreshStale()
  } else if (state.active === 'settings') container.appendChild(renderSettingsPage())
  else container.appendChild(renderApplicationPage(state.active))

  restoreFocus()
  if (state.restoreConfirmation) renderRestoreConfirmation()
}

// ---- 开始页 ----
function renderStartPage() {
  const page = el('div', 'settings-page global-page')
  const section = el('section', 'settings-group')
  section.setAttribute('aria-label', '全局应用操作')
  section.appendChild(el('h2', '', '应用'))
  const list = el('div', 'settings-list')
  const disabled = !state.desktop || !!state.busy || !state.ready || !!state.bootError

  const selectedButtons = []
  ;(['start', 'restart', 'exit']).forEach(action => {
    const label = BATCH_ACTION_LABELS[action]
    const actionIcon = action === 'start' ? 'play' : action === 'restart' ? 'refreshCw' : 'logOut'
    const running = state.busy?.id === 'all' && state.busy.action === action
    const runningAll = running && state.busy.scope === 'all'
    const runningSelected = running && state.busy.scope === 'selected'
    const row = el('div', 'setting-row')
    row.appendChild(el('label', 'setting-label', label))
    const buttons = el('div', 'global-action-buttons')
    const selectedButton = el('button', 'button primary global-action-button')
    selectedButton.innerHTML = `${runningSelected ? icon('refreshCw', 15, 2, 'spin') : icon(actionIcon, 15)}<span>${runningSelected ? `${label}中…` : '选中'}</span>`
    selectedButton.setAttribute('aria-label', `${label}选中的 harness`)
    selectedButtons.push(selectedButton)
    selectedButton.disabled = disabled || !state.selectedApplications.length
    selectedButton.addEventListener('click', () => { void runAll(action, [...state.selectedApplications]) })
    const allButton = el('button', 'button primary global-action-button')
    allButton.innerHTML = `${runningAll ? icon('refreshCw', 15, 2, 'spin') : icon(actionIcon, 15)}<span>${runningAll ? `${label}中…` : '所有'}</span>`
    allButton.setAttribute('aria-label', `${label}所有 harness`)
    allButton.disabled = disabled
    allButton.addEventListener('click', () => { void runAll(action) })
    buttons.appendChild(selectedButton)
    buttons.appendChild(allButton)
    row.appendChild(buttons)
    list.appendChild(row)
  })

  const selectionRow = el('div', 'setting-row global-selection-row')
  selectionRow.setAttribute('role', 'group')
  selectionRow.setAttribute('aria-label', '选择要启动、重启或退出的 harness')
  const options = el('div', 'global-application-options')
  state.menuOrder.forEach(id => {
    const feature = featureOf(id)
    const label = el('label', 'global-application-option')
    const checkbox = el('input')
    checkbox.type = 'checkbox'
    checkbox.checked = state.selectedApplications.includes(id)
    checkbox.disabled = disabled
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selectedApplications = [...state.selectedApplications, id]
      else state.selectedApplications = state.selectedApplications.filter(item => item !== id)
      for (const button of selectedButtons) button.disabled = disabled || !state.selectedApplications.length
    })
    label.appendChild(checkbox)
    label.appendChild(appIconNode(id, 16))
    label.appendChild(el('span', '', feature.name))
    options.appendChild(label)
  })
  selectionRow.appendChild(options)
  list.appendChild(selectionRow)
  section.appendChild(list)
  page.appendChild(section)

  if (state.batchError) {
    const banner = el('div', 'error-banner', state.batchError)
    banner.setAttribute('role', 'alert')
    page.appendChild(banner)
  }

  if (state.batchProgress) {
    const resultSection = el('section', 'settings-group')
    resultSection.setAttribute('aria-label', '全局操作结果')
    resultSection.appendChild(el('h2', '', state.busy?.id === 'all' ? '进行中' : '处理结果'))
    const progress = state.batchProgress
    if (state.busy?.id === 'all') {
      const progressWrap = el('div', 'batch-progress')
      progressWrap.setAttribute('role', 'status')
      progressWrap.setAttribute('aria-live', 'polite')
      const line = el('div')
      line.appendChild(html('span', '', icon('refreshCw', 15, 2, 'spin')))
      const text = el('span', '', progress.currentIds.length
        ? `正在${BATCH_ACTION_LABELS[progress.action]} ${progress.currentIds.map(id => APPLICATIONS[id].name).join('、')}…`
        : progress.completed === progress.total ? '正在完成…' : '准备中…')
      line.appendChild(text)
      line.appendChild(el('span', 'batch-count', `${progress.completed} / ${progress.total}`))
      progressWrap.appendChild(line)
      const bar = el('progress')
      bar.value = progress.completed
      bar.max = progress.total
      bar.setAttribute('aria-label', '全局操作进度')
      progressWrap.appendChild(bar)
      resultSection.appendChild(progressWrap)
    }
    const results = el('div', 'settings-list batch-results')
    progress.applicationIds.forEach(id => {
      const result = progress.results.find(item => item.id === id)
      const running = progress.currentIds.includes(id)
      const status = result?.status ?? (running ? 'running' : 'queued')
      const row = el('div', `batch-result setting-row ${status}`)
      const name = el('div', 'batch-app-name')
      name.appendChild(appIconNode(id, 20))
      name.appendChild(el('span', '', APPLICATIONS[id].name))
      row.appendChild(name)
      const message = el('span', 'batch-result-message')
      if (running) message.appendChild(html('span', '', icon('refreshCw', 13, 2, 'spin')))
      message.appendChild(document.createTextNode(result?.message ?? BATCH_STAGE_LABELS[progress.stages[id] ?? 'queued']))
      row.appendChild(message)
      results.appendChild(row)
    })
    resultSection.appendChild(results)
    page.appendChild(resultSection)
  }
  return page
}

// ---- 应用设置页 ----
const detectionKey = id => JSON.stringify([id, state.applications[id].executablePath])

function detectionFresh(result) {
  if (!result?.checked) return false
  const age = Date.now() - result.checkedAt
  if (result.error) return age < 5000
  return age < (result.installation ? 60000 : 15000)
}

function requestDetection(id, force = true) {
  if (!state.desktop) return Promise.resolve()
  const settings = state.applications[id]
  const key = detectionKey(id)
  const existing = state.detectionRequests.get(key)
  if (existing) return existing
  if (!force && detectionFresh(state.detectionCache.get(key))) return Promise.resolve()
  state.detectionCache.set(key, { installation: state.detectionCache.get(key)?.installation ?? null, error: '', checking: true, checked: false, checkedAt: 0 })
  refreshDetection(id, key)
  const request = api('detect', { featureId: id, path: settings.executablePath, force }).then(installation => {
    state.detectionCache.set(key, { installation, error: '', checking: false, checked: true, checkedAt: Date.now() })
  }).catch(error => {
    state.detectionCache.set(key, { installation: null, error: messageOf(error), checking: false, checked: true, checkedAt: Date.now() })
  }).finally(() => { state.detectionRequests.delete(key); refreshDetection(id, key) })
  state.detectionRequests.set(key, request)
  return request
}

// 检测结果只影响连接区和三个操作按钮，输入框和展开状态无需重建。
function refreshDetection(id, key) {
  if (state.active !== id || detectionKey(id) !== key) return
  const page = shell.pageContainer
  const value = page.querySelector('.installation-value')
  if (!value) return
  const detection = state.detectionCache.get(key)
  const { installation, checking, error } = detection
  const disabled = !state.desktop || !!state.busy || !state.ready || !!state.bootError
  const errors = settingsErrors(state.applications[id])
  const missing = detection.checked && !installation
  const invalid = Object.keys(errors).length > 0
  value.classList.toggle('connected', !!installation)
  value.firstElementChild.textContent = installationText(id, detection)
  const refresh = value.querySelector('button')
  refresh.disabled = disabled || checking
  refresh.querySelector('svg').classList.toggle('spin', checking)
  const path = page.querySelector('#executablePath')
  if (path) path.title = installation?.path ?? ''
  const section = value.closest('section')
  section.querySelector('.detection-error')?.remove()
  if (error) {
    const message = el('p', 'field-error detection-error', error)
    message.setAttribute('role', 'alert')
    section.appendChild(message)
  }
  const [start, quit] = page.querySelectorAll('.page-header-actions .start-button')
  start.disabled = disabled || invalid || missing
  quit.disabled = disabled || !!errors.executablePath || missing
  const reset = page.querySelector('.reset-normal')
  if (reset) reset.disabled = disabled || invalid || missing
}

function installationText(id, detection) {
  const installation = detection?.installation
  return installation
    ? `${installation.name} ${installation.version}`
    : detection?.checking ? '检测中…' : state.desktop ? `未找到 ${id === 'droid' ? 'Droid / Factory' : pageTitle()}` : '桌面连接未启用'
}

function renderApplicationPage(id) {
  const page = el('div', `settings-page application-settings-${id}`)
  const capability = APPLICATIONS[id]
  const settings = state.applications[id]
  const defaults = DEFAULT_APPLICATIONS[id]
  const errors = settingsErrors(settings)
  const disabled = !!state.busy || !state.ready || !!state.bootError
  const detection = state.detectionCache.get(detectionKey(id))
  const installation = detection?.installation ?? null
  const detecting = detection?.checking ?? false
  const detectionError = detection?.error ?? ''
  const missing = detection?.checked && !installation

  const inputProps = key => ({ disabled, invalid: !!errors[key], describedBy: errors[key] ? `${key}-error` : undefined })

  const update = (key, value) => {
    const candidate = { ...state.applications[id], [key]: value }
    state.applications[id] = candidate
    if (Object.keys(settingsErrors(candidate)).length === 0) {
      // 这些输入框已经显示最新值。仅在需要更新校验或保存错误时替换页面。
      const inline = ['fontFamily', 'fontSize', 'fontWeight', 'boldFontWeight', 'backgroundColor',
        'foregroundColor', 'chatHeight', 'port'].includes(key)
      persist(id, () => api('save', { featureId: id, settings: candidate }), !inline || Object.keys(errors).length > 0)
    }
  }

  // ---- 布局 ----
  if (!capability.fontScript) {
    const layoutSection = el('section', 'settings-group')
    layoutSection.setAttribute('aria-label', '内容布局')
    layoutSection.appendChild(el('h2', '', '布局'))
    const layoutList = el('div', 'settings-list')
    if (capability.sidebarWidth) {
      layoutList.appendChild(DimensionControl({ id: 'sidebarWidth', label: '左侧栏宽度', value: settings.sidebarWidth, fallback: defaults.sidebarWidth, disabled, error: errors.sidebarWidth, onChange: value => update('sidebarWidth', value) }))
    }
    layoutList.appendChild(DimensionControl({ id: 'width', label: '内容区宽度', value: settings.width, fallback: defaults.width, disabled, error: errors.width, onChange: value => update('width', value) }))
    if (capability.maxWidth) {
      const maxWidth = DimensionControl({ id: 'maxWidth', label: '最大宽度', value: settings.maxWidth, fallback: defaults.maxWidth, disabled, error: errors.maxWidth, allowNone: id === 'workbuddy', onChange: value => update('maxWidth', value) })
      if (id === 'workbuddy') {
        maxWidth.querySelector('.setting-label').appendChild(el('span', 'setting-description', '内容区宽度受此上限和可用空间限制；选择“不限”可取消上限。rem 会随字号变化。'))
      }
      layoutList.appendChild(maxWidth)
    }
    if (capability.chatHeight) {
      const chat = PixelControl({ id: 'chatHeight', min: 0, max: 9999, step: 5, value: settings.chatHeight.endsWith('px') ? settings.chatHeight.slice(0, -2) : '', placeholder: !settings.chatHeight.endsWith('px') ? settings.chatHeight : undefined, ...inputProps('chatHeight'), onInput: value => update('chatHeight', `${value}px`) })
      layoutList.appendChild(SettingRow('输入框高度', 'chatHeight', errors.chatHeight, chat.node))
    }
    if (id === 'dsh') {
      const effort = SelectControl({
        id: 'defaultReasoningEffort', label: '默认推理等级', value: settings.defaultReasoningEffort ?? 'xhigh', disabled,
        options: [{ value: 'xhigh', label: '按模型自动选择' }, ...['low', 'medium', 'high'].map(value => ({ value, label: value }))],
        onChange: value => update('defaultReasoningEffort', value),
      })
      layoutList.appendChild(SettingRow('默认推理等级', 'defaultReasoningEffort', null, effort.node))
    }
    if (capability.credits) {
      layoutList.appendChild(SettingRow('WorkBuddy积分', null, null, Switch('WorkBuddy积分', settings.showWorkbuddyCredits, disabled, value => update('showWorkbuddyCredits', value))))
    }
    if (capability.sidebarMode) {
      const sidebarMode = SelectControl({
        id: 'sidebarMode', label: '左侧栏模式', value: settings.sidebarMode ?? defaults.sidebarMode, disabled,
        options: [{ value: 'normal', label: '正常' }, { value: 'compact', label: '紧凑' }],
        onChange: value => update('sidebarMode', value),
      })
      layoutList.appendChild(SettingRow('左侧栏模式', 'sidebarMode', errors.sidebarMode, sidebarMode.node))
    }
    layoutSection.appendChild(layoutList)
    page.appendChild(layoutSection)
  }

  // ---- 样式 ----
  const fontSection = el('section', 'settings-group')
  fontSection.setAttribute('aria-label', `${pageTitle()} 样式`)
  fontSection.appendChild(el('h2', '', '样式'))
  const fontList = el('div', 'settings-list')
  if (capability.fontFamily) {
    const font = FontControl({ id: 'fontFamily', label: `${pageTitle()} 字体`, value: settings.fontFamily, fonts: state.fontOptions, disabled, error: errors.fontFamily, onChange: value => update('fontFamily', value) })
    fontList.appendChild(SettingRow('字体', 'fontFamily', errors.fontFamily, font.node))
  }
  if (capability.fontSize) {
    const fontSize = PixelControl({ id: 'fontSize', min: 8, max: 72, value: settings.fontSize, ...inputProps('fontSize'), onInput: value => update('fontSize', Number(value)) })
    fontList.appendChild(SettingRow('字号', 'fontSize', errors.fontSize, fontSize.node))
  }
  if (!capability.fontScript) {
    const weightFields = []
    for (const [key, label] of [['fontWeight', '普通'], ['boldFontWeight', '粗体']]) {
      const field = el('div', 'style-color-field')
      const fieldControl = el('div', 'style-color-field-control')
      const fieldLabel = el('label', 'style-color-label', label)
      fieldLabel.htmlFor = key
      const control = el('div', 'style-color-control')
      const spacer = el('span', 'font-weight-spacer')
      const weight = el('input', 'field-input')
      weight.id = key
      weight.type = 'number'
      weight.min = '100'
      weight.max = '1000'
      weight.step = '100'
      weight.value = settings[key]
      weight.disabled = disabled
      if (errors[key]) weight.setAttribute('aria-invalid', 'true')
      if (errors[key]) weight.setAttribute('aria-describedby', `${key}-error`)
      weight.addEventListener('input', () => update(key, Number(weight.value)))
      control.append(spacer, weight)
      fieldControl.append(fieldLabel, control)
      field.appendChild(fieldControl)
      if (errors[key]) {
        const error = el('p', 'field-error', errors[key])
        error.id = `${key}-error`
        field.appendChild(error)
      }
      weightFields.push(field)
    }
    fontList.appendChild(SettingRow('字重', null, null, ...weightFields))
    const colorFields = []
    for (const [key, label, fallback] of [['backgroundColor', '背景', '#111111'], ['foregroundColor', '前景', '#F0F0F0']]) {
      const field = el('div', 'style-color-field')
      const fieldControl = el('div', 'style-color-field-control')
      const fieldLabel = el('label', 'style-color-label', label)
      fieldLabel.htmlFor = key
      const control = el('div', 'style-color-control')
      const picker = el('input', 'style-color-picker')
      picker.type = 'color'
      picker.value = /^#[0-9a-f]{6}$/i.test(settings[key]) ? settings[key] : fallback
      picker.disabled = disabled
      picker.setAttribute('aria-label', `${label}颜色选择器`)
      const input = el('input', 'field-input')
      input.id = key
      input.value = settings[key] ?? fallback
      input.maxLength = 7
      input.spellcheck = false
      input.disabled = disabled
      if (errors[key]) {
        input.setAttribute('aria-invalid', 'true')
        input.setAttribute('aria-describedby', `${key}-error`)
      }
      const change = value => {
        const valid = /^#[0-9a-f]{6}$/i.test(value)
        input.setAttribute('aria-invalid', String(!valid))
        if (valid) picker.value = value
        update(key, value)
      }
      input.addEventListener('input', () => change(input.value))
      picker.addEventListener('input', () => { input.value = picker.value.toUpperCase(); change(input.value) })
      control.append(picker, input)
      fieldControl.append(fieldLabel, control)
      field.appendChild(fieldControl)
      if (errors[key]) {
        const error = el('p', 'field-error', errors[key])
        error.id = `${key}-error`
        field.appendChild(error)
      }
      colorFields.push(field)
    }
    fontList.appendChild(SettingRow('颜色', null, null, ...colorFields))
  }
  if (capability.fontScript) {
    for (const [title, endpoint] of [['字体脚本', 'font-script'], ['推理等级脚本', 'claude-effort-script']]) {
      const copyButton = el('button', 'button secondary')
      copyButton.type = 'button'
      copyButton.title = 'Ctrl+Alt+I'
      copyButton.innerHTML = `${icon('copy', 15)}<span>复制脚本</span>`
      copyButton.disabled = disabled || (endpoint === 'font-script' && !!errors.fontFamily)
      copyButton.addEventListener('click', () => { void copyClaudeScript(id, title, endpoint) })
      fontList.appendChild(SettingRow(title, null, null, copyButton))
    }
  }
  if (capability.terminal) {
    fontList.appendChild(SettingRow('终端跟随', null, null, Switch('终端跟随', settings.terminalFollow, disabled, value => update('terminalFollow', value))))
  }
  fontSection.appendChild(fontList)
  page.appendChild(fontSection)

  // ---- 界面 ----
  if (capability.merge || capability.diff || capability.changes || capability.summary) {
    const uiSection = el('section', 'settings-group')
    uiSection.setAttribute('aria-label', `${pageTitle()} 界面`)
    uiSection.appendChild(el('h2', '', '界面'))
    const uiList = el('div', 'settings-list')
    if (capability.merge) uiList.appendChild(SettingRow('隐藏本地 Merge', null, null, Switch('隐藏本地 Merge', settings.hideLocalMerge, disabled, value => update('hideLocalMerge', value))))
    if (capability.diff) uiList.appendChild(SettingRow('隐藏 Git Diff 统计', null, null, Switch('隐藏 Git Diff 统计', settings.hideGitDiff, disabled, value => update('hideGitDiff', value))))
    if (capability.changes) uiList.appendChild(SettingRow('隐藏右上角更改控件', null, null, Switch('隐藏右上角更改控件', settings.hideChanges, disabled, value => update('hideChanges', value))))
    if (capability.summary) uiList.appendChild(SettingRow('阻止摘要面板自动弹出', null, null, Switch('阻止摘要面板自动弹出', settings.preventSummary, disabled, value => update('preventSummary', value))))
    uiSection.appendChild(uiList)
    page.appendChild(uiSection)
  }

  // ---- 应用 ----
  const appSection = el('section', 'settings-group')
  appSection.setAttribute('aria-label', `${pageTitle()} 应用连接`)
  appSection.appendChild(el('h2', '', '应用'))
  const appList = el('div', 'settings-list')
  const installValue = el('div', `installation-value ${installation ? 'connected' : ''}`)
  installValue.appendChild(el('span', '', installationText(id, detection)))
  const redetect = el('button', 'icon-button')
  redetect.title = '重新检测'
  redetect.setAttribute('aria-label', '重新检测')
  redetect.disabled = !state.desktop || detecting || !!state.busy
  redetect.innerHTML = icon('refreshCw', 16, 2, detecting ? 'spin' : '')
  redetect.addEventListener('click', () => { void requestDetection(id, true) })
  installValue.appendChild(redetect)
  const choose = el('button', 'icon-button')
  choose.title = '选择应用'
  choose.setAttribute('aria-label', '选择应用')
  choose.disabled = !state.desktop || !!state.busy
  choose.innerHTML = icon('folderOpen', 17)
  choose.addEventListener('click', () => { void chooseExecutable(id) })
  installValue.appendChild(choose)
  appList.appendChild(SettingRow('安装状态', null, null, installValue))
  if (defaults.exitOnClose !== undefined) {
    appList.appendChild(SettingRow('关闭时退出', null, null, Switch('关闭时退出', settings.exitOnClose ?? defaults.exitOnClose, disabled, value => update('exitOnClose', value))))
  }

  const disclosureRow = el('div', 'setting-row')
  disclosureRow.appendChild(el('label', 'setting-label', '高级设置'))
  const disclosureButton = el('button', `disclosure-button ${state.advanced ? 'open' : ''}`)
  disclosureButton.setAttribute('aria-label', '高级设置')
  disclosureButton.setAttribute('aria-expanded', state.advanced ? 'true' : 'false')
  disclosureButton.setAttribute('aria-controls', 'advanced-content')
  disclosureButton.innerHTML = icon('chevronDown', 17)
  disclosureButton.addEventListener('click', () => { state.advanced = !state.advanced; renderPage() })
  disclosureRow.appendChild(disclosureButton)
  appList.appendChild(disclosureRow)

  if (state.advanced) {
    const advancedWrap = el('div')
    advancedWrap.id = 'advanced-content'
    const pathInput = el('input', 'field-input path-input')
    pathInput.id = 'executablePath'
    pathInput.placeholder = '自动检测'
    pathInput.value = settings.executablePath
    pathInput.disabled = disabled
    pathInput.title = installation?.path ?? ''
    if (errors.executablePath) pathInput.setAttribute('aria-invalid', 'true')
    if (errors.executablePath) pathInput.setAttribute('aria-describedby', 'executablePath-error')
    let debounce = null
    pathInput.addEventListener('input', () => {
      const value = pathInput.value
      update('executablePath', value)
      clearTimeout(debounce)
      debounce = setTimeout(() => {
        if (state.active === id && state.applications[id].executablePath === value &&
            !settingsErrors(state.applications[id]).executablePath) void requestDetection(id, false)
      }, 400)
    })
    advancedWrap.appendChild(SettingRow('安装路径', 'executablePath', errors.executablePath, pathInput))
    if (!capability.fontScript) {
      const portInput = el('input', 'field-input number-input')
      portInput.id = 'port'
      portInput.type = 'number'
      portInput.min = '1024'
      portInput.max = '65535'
      portInput.value = settings.port
      portInput.disabled = disabled
      if (errors.port) portInput.setAttribute('aria-invalid', 'true')
      if (errors.port) portInput.setAttribute('aria-describedby', 'port-error')
      portInput.addEventListener('input', () => update('port', Number(portInput.value)))
      advancedWrap.appendChild(SettingRow('调试端口', 'port', errors.port, portInput))
    }
    appList.appendChild(advancedWrap)
  }
  appSection.appendChild(appList)
  if (detectionError) {
    const error = el('p', 'field-error detection-error', detectionError)
    error.setAttribute('role', 'alert')
    appSection.appendChild(error)
  }
  page.appendChild(appSection)

  // ---- 操作 ----
  const actions = el('div', 'settings-actions')
  const resetPresets = el('button', 'text-button')
  resetPresets.innerHTML = `${icon('rotateCcw', 15)}<span>恢复预设值</span>`
  resetPresets.disabled = disabled
  resetPresets.addEventListener('click', () => askRestore('presets'))
  actions.appendChild(resetPresets)
  // 字体脚本只在当前页面生效，重启即恢复默认界面，不需要单独入口。
  if (!capability.fontScript) {
    const resetNormal = el('button', 'text-button reset-normal')
    const resetting = state.busy?.id === id && state.busy.action === 'normal'
    resetNormal.innerHTML = resetting ? `${icon('refreshCw', 15, 2, 'spin')}<span>恢复中…</span>` : `${icon('rotateCcw', 15)}<span>恢复默认界面</span>`
    resetNormal.disabled = !state.desktop || disabled || Object.keys(errors).length > 0 || missing
    resetNormal.addEventListener('click', () => askRestore('normal'))
    actions.appendChild(resetNormal)
  }
  page.appendChild(actions)

  // 页面展示缓存，过期数据在进入页面时后台校验。
  if (state.desktop && !detection?.checking && !detectionFresh(detection) && !errors.executablePath) {
    const key = detectionKey(id)
    setTimeout(() => {
      if (state.active === id && detectionKey(id) === key) void requestDetection(id, false)
    }, settings.executablePath ? 400 : 0)
  }
  return page
}

// ---- 设置页 ----
function renderSettingsPage() {
  const page = pages.settings
  page.textContent = ''
  const disabled = !!state.busy || !state.ready || !!state.bootError
  const appearance = state.appearance
  const appErrors = appearanceErrors(appearance)

  function updateAppearance(key, value) {
    const candidate = { ...state.appearance, [key]: value }
    state.appearance = candidate
    applyAppearance()
    if (Object.keys(appearanceErrors(candidate)).length === 0) {
      persist('appearance', () => api('appearance', candidate), Object.keys(appErrors).length > 0)
    }
  }

  const appearanceSection = el('section', 'settings-group')
  appearanceSection.setAttribute('aria-label', '应用外观')
  appearanceSection.appendChild(el('h2', '', '外观'))
  const appearanceList = el('div', 'settings-list')

  const themeSelect = SelectControl({
    id: 'app-theme', label: '应用主题', value: state.theme, disabled: !state.ready || !!state.bootError,
    options: [{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }],
    onChange: value => changeTheme(value),
  })
  appearanceList.appendChild(SettingRow('主题', 'app-theme', null, themeSelect.node))

  const font = FontControl({ id: 'app-fontFamily', label: '应用字体', value: appearance.fontFamily, fonts: state.fontOptions, disabled: !state.ready || !!state.bootError, error: appErrors.fontFamily, onChange: value => updateAppearance('fontFamily', value) })
  appearanceList.appendChild(SettingRow('字体', 'app-fontFamily', appErrors.fontFamily, font.node))

  const fontSize = PixelControl({ id: 'app-fontSize', min: 10, max: 24, value: appearance.fontSize, disabled: !state.ready || !!state.bootError, invalid: !!appErrors.fontSize, describedBy: appErrors.fontSize ? 'app-fontSize-error' : undefined, onInput: value => updateAppearance('fontSize', Number(value)) })
  appearanceList.appendChild(SettingRow('字号', 'app-fontSize', appErrors.fontSize, fontSize.node))

  const modeSelect = SelectControl({
    id: 'app-mode', label: '应用模式', value: appearance.mode, disabled: !state.ready || !!state.bootError,
    options: [{ value: 'normal', label: '正常' }, { value: 'compact', label: '紧凑' }],
    onChange: value => updateAppearance('mode', value),
  })
  appearanceList.appendChild(SettingRow('模式', 'app-mode', appErrors.mode, modeSelect.node))
  appearanceSection.appendChild(appearanceList)
  page.appendChild(appearanceSection)

  const harnessSection = el('section', 'settings-group')
  harnessSection.setAttribute('aria-label', 'Harness 设置')
  harnessSection.appendChild(el('h2', '', 'Harness'))
  const harnessList = el('div', 'settings-list')
  harnessList.appendChild(SettingRow('Models 折叠', null, null, Switch('Models 折叠', state.harnessSettings.modelsCollapsed, disabled, value => changeHarnessSetting('modelsCollapsed', value))))
  harnessList.appendChild(SettingRow('MCPs 折叠', null, null, Switch('MCPs 折叠', state.harnessSettings.mcpsCollapsed, disabled, value => changeHarnessSetting('mcpsCollapsed', value))))
  harnessSection.appendChild(harnessList)
  page.appendChild(harnessSection)

  page.appendChild(renderTerminalSection())

  const startupSection = el('section', 'settings-group')
  startupSection.setAttribute('aria-label', '应用启动')
  startupSection.appendChild(el('h2', '', '启动'))
  const startupList = el('div', 'settings-list')
  startupList.appendChild(SettingRow('开机启动', null, null, Switch('开机启动', state.openAtLogin, disabled || !state.desktop || !state.startupAvailable, value => changeOpenAtLogin(value))))
  const startupMode = SelectControl({
    id: 'app-startupMode', label: '应用启动方式', value: state.startupMode, disabled: !state.ready || !!state.bootError,
    options: [{ value: 'default', label: '默认' }, { value: 'maximized', label: '最大化' }],
    onChange: value => { state.startupMode = value; persist('startupMode', () => api('startup-mode', { mode: value })) },
  })
  startupList.appendChild(SettingRow('启动方式', 'app-startupMode', null, startupMode.node))
  startupSection.appendChild(startupList)
  page.appendChild(startupSection)

  const actions = el('div', 'settings-actions')
  const reset = el('button', 'text-button')
  reset.innerHTML = `${icon('rotateCcw', 15)}<span>恢复预设值</span>`
  reset.disabled = disabled
  reset.addEventListener('click', () => askRestore('presets'))
  actions.appendChild(reset)
  page.appendChild(actions)
  return page
}

// ---- 终端 ----
function renderTerminalSection() {
  const section = el('section', 'settings-group')
  section.setAttribute('aria-label', 'Windows Terminal 设置')
  section.appendChild(el('h2', '', '终端'))
  const list = el('div', 'settings-list')
  const error = terminalFontError(state.terminal.fontFamily)
  const expanded = state.terminalExpanded
  const font = FontControl({ id: 'terminal-fontFamily', label: 'Windows Terminal 字体', value: state.terminal.fontFamily, fonts: state.fontOptions, disabled: !state.ready || !!state.bootError, error, onChange: value => updateTerminal('fontFamily', value) })
  const fontRow = SettingRow('字体', 'terminal-fontFamily', error, font.node)
  // 与 Harness 页的配置列表一致：箭头放在名称左侧，展开后在下方列出写入的配置文件。
  const label = el('div', 'setting-label')
  const disclosure = el('button', 'harness-disclosure')
  disclosure.type = 'button'
  disclosure.title = expanded ? '折叠配置文件' : '展开配置文件'
  disclosure.setAttribute('aria-label', `${expanded ? '折叠' : '展开'} Windows Terminal 配置文件`)
  disclosure.setAttribute('aria-expanded', expanded ? 'true' : 'false')
  disclosure.setAttribute('aria-controls', 'terminal-configs')
  disclosure.appendChild(html('span', '', icon('chevronDown', 16, 2, expanded ? 'open' : '')))
  disclosure.appendChild(el('span', '', '字体'))
  disclosure.addEventListener('click', () => {
    state.terminalExpanded = !state.terminalExpanded
    renderPage()
    if (state.terminalExpanded) void refreshTerminalConfigs()
  })
  label.appendChild(disclosure)
  fontRow.firstChild.replaceWith(label)
  list.appendChild(fontRow)
  if (expanded) {
    const configList = el('div', 'harness-skill-list')
    configList.id = 'terminal-configs'
    if (state.terminalConfigsError) {
      const row = el('div', 'setting-row harness-skill-row')
      row.appendChild(el('span', 'terminal-config-status error', state.terminalConfigsError))
      configList.appendChild(row)
    }
    ;(state.terminalConfigs ?? []).forEach(config => {
      const row = el('div', 'setting-row harness-skill-row')
      const name = el('div', 'harness-skill-name terminal-config-name')
      name.title = config.resolved
      name.appendChild(html('span', '', icon('fileText', 15)))
      const text = el('div')
      text.appendChild(el('span', '', config.name))
      text.appendChild(el('small', 'terminal-config-path', config.path))
      name.appendChild(text)
      row.appendChild(name)
      const status = config.error || (!config.exists ? '未安装' : [config.face || '未设置字体', config.fontSize ? `${config.fontSize}pt` : '', config.fontWeight ? `字重 ${config.fontWeight}` : '', config.size].filter(Boolean).join(' · '))
      row.appendChild(el('span', `terminal-config-status ${config.error ? 'error' : config.exists ? 'connected' : ''}`, status))
      configList.appendChild(row)
    })
    list.appendChild(configList)
  }
  const fontSizeError = terminalFontSizeError(state.terminal.fontSize)
  const fontSize = PixelControl({ id: 'terminal-fontSize', min: 6, max: 72, unit: 'pt', value: state.terminal.fontSize, disabled: !state.ready || !!state.bootError, invalid: !!fontSizeError, describedBy: fontSizeError ? 'terminal-fontSize-error' : undefined, onInput: value => updateTerminal('fontSize', Number(value)) })
  list.appendChild(SettingRow('字号', 'terminal-fontSize', fontSizeError, fontSize.node))
  const fontWeightError = terminalFontWeightError(state.terminal.fontWeight)
  const weight = el('input', 'field-input number-input')
  weight.id = 'terminal-fontWeight'
  weight.type = 'number'
  weight.min = '100'
  weight.max = '950'
  weight.step = '100'
  weight.value = state.terminal.fontWeight
  weight.disabled = !state.ready || !!state.bootError
  if (fontWeightError) weight.setAttribute('aria-invalid', 'true')
  if (fontWeightError) weight.setAttribute('aria-describedby', 'terminal-fontWeight-error')
  weight.addEventListener('input', () => updateTerminal('fontWeight', Number(weight.value)))
  list.appendChild(SettingRow('字重', 'terminal-fontWeight', fontWeightError, weight))
  const sizeError = terminalWindowSizeError(state.terminal.windowSize)
  const size = FontControl({ id: 'terminal-windowSize', label: 'Windows Terminal 窗口大小', value: state.terminal.windowSize, fonts: state.terminal.windowSizeOptions, disabled: !state.ready || !!state.bootError, error: sizeError, onChange: value => updateTerminal('windowSize', value) })
  size.node.classList.add('numeric-width')
  list.appendChild(SettingRow('窗口大小', 'terminal-windowSize', sizeError, size.node))
  section.appendChild(list)
  return section
}

function refreshTerminalConfigs() {
  if (!state.terminalExpanded) return
  return api('terminal').then(data => {
    state.terminalConfigs = data.configs
    state.terminalConfigsError = ''
  }).catch(error => {
    state.terminalConfigsError = messageOf(error)
  }).finally(() => { if (state.active === 'settings' && state.terminalExpanded) schedulePage() })
}

const terminalFields = {
  fontFamily: { domain: 'terminal', path: 'terminal', validate: terminalFontError },
  fontSize: { domain: 'terminalFontSize', path: 'terminal-font-size', validate: terminalFontSizeError },
  fontWeight: { domain: 'terminalFontWeight', path: 'terminal-font-weight', validate: terminalFontWeightError },
  windowSize: { domain: 'terminalWindowSize', path: 'terminal-window-size', validate: terminalWindowSizeError },
}
const terminalEdits = new Map()

function updateTerminal(key, value) {
  const { domain, path, validate } = terminalFields[key]
  state.terminal = { ...state.terminal, [key]: value }
  clearTimeout(terminalEdits.get(key)?.timer)
  terminalEdits.delete(key)
  if (validate(value)) return
  const save = () => {
    clearTimeout(timer)
    terminalEdits.delete(key)
    persist(domain, async () => {
      const revision = saveRevisions[domain]
      const result = await api(path, { [key]: value })
      if (revision !== saveRevisions[domain]) return
      state.terminalConfigs = result.configs
      state.terminalConfigsError = ''
      state.notice = { text: result.message, error: !result.success }
      renderToast()
    })
  }
  const timer = setTimeout(save, 600)
  terminalEdits.set(key, { timer, save })
}

// ---- 持久化 ----
const pending = new Set()
const inputSaves = new Map()

// 同一输入域最多有一个写请求在途。连续输入只保留下一份完整快照，防止旧请求后到。
function saveInput(domain, task) {
  const current = inputSaves.get(domain)
  if (current) {
    current.next = task
    return current.promise
  }
  const queue = { next: task }
  inputSaves.set(domain, queue)
  queue.promise = (async () => {
    try {
      while (queue.next) {
        const save = queue.next
        queue.next = null
        try { await save() } catch (error) { if (!queue.next) throw error }
      }
    } finally {
      inputSaves.delete(domain)
    }
  })()
  return queue.promise
}

const saveRevisions = {}
const pendingRedraw = new Set()
const saveErrorsRef = { current: {} }

function persist(domain, task, redraw = true) {
  saveRevisions[domain] = (saveRevisions[domain] ?? 0) + 1
  const revision = saveRevisions[domain]
  // 同一应用较晚的输入保存不能吞掉之前开关、单位等控件要求的重绘。
  if (redraw) pendingRedraw.add(domain)
  const saving = domain === 'appearance' || Object.hasOwn(APPLICATIONS, domain) ? saveInput(domain, task) : task()
  const promise = saving.then(() => {
    if (revision !== saveRevisions[domain]) return
    if (!pendingRedraw.delete(domain) && !state.configWarning && !saveErrorsRef.current[domain]) return
    const next = { ...saveErrorsRef.current }
    delete next[domain]
    saveErrorsRef.current = next
    state.saveErrors = next
    state.configWarning = ''
    schedulePage()
  }).catch(error => {
    if (revision !== saveRevisions[domain]) return
    pendingRedraw.delete(domain)
    saveErrorsRef.current = { ...saveErrorsRef.current, [domain]: messageOf(error) }
    state.saveErrors = saveErrorsRef.current
    schedulePage()
  }).finally(() => { pending.delete(promise) })
  pending.add(promise)
}

function applyAppearance() {
  const value = state.appearance
  document.documentElement.style.fontFamily = isDefaultFont(value.fontFamily) ? SYSTEM_FONT : `${value.fontFamily}, ${SYSTEM_FONT}`
  document.documentElement.style.fontSize = `${value.fontSize}px`
  document.documentElement.dataset.mode = value.mode
}

// 与后端 settings.IsDefaultFont 一致，兼容旧版的“系统默认”。
function isDefaultFont(value) {
  const font = String(value ?? '').trim()
  return font.toLowerCase() === 'default' || font === '系统默认'
}

function changeTheme(next) {
  state.theme = next
  applyTheme()
  persist('theme', () => api('theme', { theme: next }))
}

function applyTheme() {
  const dark = state.theme === 'dark' || (state.theme === 'system' && state.systemDark)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

function changeHarnessSetting(key, value) {
  const next = { ...state.harnessSettings, [key]: value }
  state.harnessSettings = next
  harnessPage?.setCollapsed(next)
  persist('harness', () => api('harness-settings', next))
}

function changeOpenAtLogin(next) {
  persist('openAtLogin', async () => {
    const enabled = await api('open-at-login', { enabled: next })
    state.openAtLogin = enabled
    renderPage()
  })
}

function reorderMenu(source, target, after) {
  const current = state.menuOrder
  if (source === target) return
  const next = current.filter(id => id !== source)
  const targetIndex = next.indexOf(target)
  if (targetIndex === -1) return
  next.splice(targetIndex + (after ? 1 : 0), 0, source)
  if (next.every((id, index) => id === current[index])) return
  state.menuOrder = next
  shell.announcement.textContent = `${featureOf(source).name} 已移至第 ${next.indexOf(source) + 1} 位`
  persist('menuOrder', () => api('menu-order', { order: next }))
  renderShell()
}

// ---- 菜单拖拽 ----
const menuDrag = { dragging: null, dropTarget: null, drag: null, blockClick: false, preview: null }

function menuTargetAt(x, y) {
  const menu = shell.menuApps
  const bounds = menu.getBoundingClientRect()
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null
  const items = Array.from(menu.querySelectorAll('[data-feature-id]'))
  const before = items.find(item => { const rect = item.getBoundingClientRect(); return y < rect.top + rect.height / 2 })
  const target = before ?? items[items.length - 1]
  return target ? { id: target.dataset.featureId, after: !before } : null
}

function startMenuDrag(event, id) {
  menuDrag.blockClick = false
  if (event.button !== 0 || !state.ready || state.bootError) return
  const rect = event.currentTarget.getBoundingClientRect()
  menuDrag.drag = { id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, width: rect.width, active: false }
  event.currentTarget.setPointerCapture(event.pointerId)
}

function moveMenuDrag(event) {
  const drag = menuDrag.drag
  if (!drag || drag.pointerId !== event.pointerId) return
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return
    drag.active = true
    menuDrag.blockClick = true
    menuDrag.dragging = drag.id
  }
  const target = menuTargetAt(event.clientX, event.clientY)
  if (!menuDrag.preview) {
    const node = el('div', 'feature-item menu-drag-preview')
    node.setAttribute('aria-hidden', 'true')
    node.style.left = drag.left + 'px'
    node.style.top = drag.top + 'px'
    node.style.width = drag.width + 'px'
    node.appendChild(appIconNode(drag.id, 20))
    if (!state.collapsed) node.appendChild(el('span', '', featureOf(drag.id).name))
    shell.overlays.appendChild(node)
    menuDrag.preview = node
    renderMenuDragState()
  }
  menuDrag.preview.style.transform = `translate(${event.clientX - drag.startX}px, ${event.clientY - drag.startY}px)`
  const next = target?.id === drag.id ? null : target
  if (next?.id !== menuDrag.dropTarget?.id || next?.after !== menuDrag.dropTarget?.after) {
    menuDrag.dropTarget = next
    renderMenuDragState()
  }
}

function dropMenuDrag(event) {
  const drag = menuDrag.drag
  if (!drag || drag.pointerId !== event.pointerId) return
  const target = drag.active ? menuTargetAt(event.clientX, event.clientY) : null
  endMenuDrag()
  if (target) reorderMenu(drag.id, target.id, target.after)
}

function renderMenuDragState() {
  // 保留按钮节点，避免丢失指针捕获和松开鼠标后的 click 事件。
  shell.menuApps.classList.toggle('menu-dragging', !!menuDrag.dragging)
  shell.menuApps.querySelectorAll('[data-feature-id]').forEach(item => {
    const id = item.dataset.featureId
    const target = menuDrag.dropTarget?.id === id
    item.classList.toggle('drag-source', menuDrag.dragging === id)
    item.classList.toggle('drop-before', target && !menuDrag.dropTarget.after)
    item.classList.toggle('drop-after', target && menuDrag.dropTarget.after)
  })
}

function endMenuDrag() {
  const drag = menuDrag.drag
  if (!drag) return
  menuDrag.drag = null
  menuDrag.dragging = null
  menuDrag.dropTarget = null
  const source = shell.menuApps.querySelector(`[data-feature-id="${drag.id}"]`)
  if (source?.hasPointerCapture(drag.pointerId)) source.releasePointerCapture(drag.pointerId)
  menuDrag.preview?.remove()
  menuDrag.preview = null
  renderMenuDragState()
}

// ---- 窗口与操作 ----
async function beforeClose() {
  // 原生关闭按钮和 Alt+F4 都会进入这里，包括输入框仍在等待合并写入时。
  while (terminalEdits.size || pending.size) {
    for (const edit of terminalEdits.values()) edit.save()
    await Promise.all([...pending])
  }
  if (!Object.keys(saveErrorsRef.current).length) return true
  state.notice = { text: '自动保存失败，请修正设置后再关闭窗口。', error: true }
  renderToast()
  return false
}

async function chooseExecutable(id) {
  try {
    const path = await api('choose', { featureId: id })
    if (path) {
      const settings = { ...state.applications[id], executablePath: path }
      state.applications[id] = settings
      persist(id, () => api('save', { featureId: id, settings }))
      renderPage()
    }
  } catch (error) {
    state.notice = { text: messageOf(error), error: true }
    renderToast()
  }
}

async function copyClaudeScript(id, title, endpoint) {
  try {
    const { script } = await api(endpoint, { featureId: id, fontFamily: state.applications[id].fontFamily })
    await copyText(script)
    state.notice = { text: `已复制${title}，请在 ${APPLICATIONS[id].name} 的开发者工具 Console 中粘贴执行。`, error: false }
  } catch (error) {
    state.notice = { text: messageOf(error), error: true }
  }
  renderToast()
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch { /* 剪贴板接口不可用时改用选区复制 */ }
  const area = el('textarea')
  area.value = text
  area.readOnly = true
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  if (!copied) throw new Error('无法写入剪贴板，请重试。')
}

async function run(id, action) {
  const errors = settingsErrors(state.applications[id])
  const detection = state.detectionCache.get(detectionKey(id))
  const missing = detection?.checked && !detection.installation
  if (!state.desktop || !!state.busy || !state.ready || !!state.bootError) return
  if (action === 'exit' ? !!errors.executablePath : Object.keys(errors).length) return
  state.busy = { id, action }
  state.notice = null
  renderShell(); renderToast()
  try {
    await Promise.all([...pending])
    const value = state.applications[id]
    const result = action === 'exit'
      ? await api('quit', { featureId: id, path: value.executablePath })
      : await api('run', { featureId: id, action, settings: value })
    state.notice = { text: result.message, error: !result.success }
    if (result.success && action !== 'exit') {
      const next = { ...saveErrorsRef.current }
      delete next[id]
      saveErrorsRef.current = next
      state.saveErrors = next
    }
    if (action !== 'exit') void requestDetection(id, !result.success)
  } catch (error) {
    state.notice = { text: messageOf(error), error: true }
  } finally {
    state.busy = null
    renderShell(); renderToast()
  }
}

async function runAll(action, ids) {
  if (!state.desktop || !!state.busy || !state.ready || !!state.bootError || state.batchRunning) return
  const order = state.menuOrder.filter(id => !ids || ids.includes(id))
  if (!order.length) return
  state.batchRunning = true
  const requestId = ++state.batchRequest
  state.busy = { id: 'all', action, scope: ids ? 'selected' : 'all' }
  state.notice = null
  state.batchError = ''
  state.batchProgress = { action, applicationIds: order, stages: Object.fromEntries(order.map(id => [id, 'queued'])), currentIds: [], completed: 0, total: order.length, results: [] }
  renderShell(); renderToast()
  try {
    await Promise.all([...pending])
    if (action !== 'exit' && Object.keys(saveErrorsRef.current).length) throw new Error('自动保存失败，请修正设置后再执行全局操作。')
    const result = await api('run-all', { requestId, action, ids: ids ? order : undefined })
    state.batchProgress = { action, applicationIds: order, stages: {}, currentIds: [], completed: result.results.length, total: order.length, results: result.results }
  } catch (error) {
    state.batchProgress = null
    state.batchError = messageOf(error)
  } finally {
    state.batchRunning = false
    state.busy = null
    renderShell(); renderToast()
  }
}

// 首次进入时再加载管理页和用量页；快速切换时丢弃过期的导航。
let navigation = 0
async function setActive(id) {
  const current = ++navigation
  try {
    if (id === 'harness' && !harnessPage) {
      const { createHarnessPage } = await import('./harnesspage.js')
      if (current !== navigation) return
      harnessPage = createHarnessPage({
        onBusyChange: value => { state.busy = value ? { id: 'harness', action: 'manage' } : null; renderShell() },
        onNotice: (text, error) => { state.notice = text ? { text, error } : null; renderToast() },
        isDisabled: () => !!state.busy || !state.ready || !!state.bootError,
      })
      harnessPage.setInitialCollapse(state.harnessSettings)
    } else if (id === 'usage' && !usagePage) {
      const { createUsagePage } = await import('./usagepage.js')
      if (current !== navigation) return
      usagePage = createUsagePage()
    }
  } catch (error) {
    if (current === navigation) {
      state.notice = { text: messageOf(error), error: true }
      renderToast()
    }
    return
  }
  if (id !== 'usage') usagePage?.pause()
  state.active = id
  state.advanced = false
  renderShell()
  // 配置文件可能被 Windows Terminal 或手动修改，进入设置页时重新读取。
  if (id === 'settings') void refreshTerminalConfigs()
  if (id === 'harness') harnessPage?.refreshStale()
}

// ---- 恢复确认 ----
function askRestore(action) {
  const disabled = !!state.busy || !state.ready || !!state.bootError
  const isApp = !['settings', 'start', 'harness', 'usage'].includes(state.active)
  if (disabled || state.restoreConfirmation || (!isApp && state.active !== 'settings')) return
  if (action === 'normal') {
    const id = state.active
    const errors = settingsErrors(state.applications[id])
    const detection = state.detectionCache.get(detectionKey(id))
    if (!isApp || !state.desktop || Object.keys(errors).length || (detection?.checked && !detection.installation)) return
  }
  state.restoreConfirmation = { action, target: state.active === 'settings' ? 'settings' : state.active }
  renderRestoreConfirmation()
}

function renderRestoreConfirmation() {
  if (!state.restoreConfirmation) return
  if (shell.overlays.querySelector('.restore-confirmation-dialog')) return
  const request = state.restoreConfirmation
  const disabled = !!state.busy || !state.ready || !!state.bootError
  const targetName = request.target === 'settings' ? 'deck' : APPLICATIONS[request.target].name
  const message = request.action === 'normal'
    ? `将恢复 ${targetName} 的默认界面并重新启动应用，请先保存当前工作。是否继续？`
    : request.target === 'settings'
      ? '将把 deck 的主题、字体、字号、模式、Harness 折叠、开机启动和启动方式恢复为预设值。是否继续？'
      : `将把 ${targetName} 的设置恢复为预设值。是否继续？`
  const content = el('div')
  const text = el('p', 'restore-confirmation-message', message)
  text.id = 'restore-confirmation-message'
  content.appendChild(text)
  const actions = el('div', 'harness-actions model-editor-actions')
  const cancel = el('button', 'button secondary')
  cancel.type = 'button'
  cancel.textContent = '取消'
  cancel.dataset.dialogInitialFocus = 'true'
  cancel.disabled = disabled
  const ok = el('button', 'button primary')
  ok.type = 'button'
  ok.textContent = '确定'
  ok.disabled = disabled
  actions.appendChild(cancel)
  actions.appendChild(ok)
  content.appendChild(actions)
  const dialog = ModelDialog({
    title: request.action === 'normal' ? '恢复默认界面' : '恢复预设值',
    subtitle: request.target === 'settings' ? 'deck 设置' : APPLICATIONS[request.target].name,
    disabled,
    returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    onCancel: () => { state.restoreConfirmation = null },
    closeLabel: '关闭确认弹窗',
    descriptionId: 'restore-confirmation-message',
    className: 'restore-confirmation-dialog',
    content,
  })
  ok.addEventListener('click', () => {
    if (state.busy) return
    dialog.cleanup()
    confirmRestore()
  })
}

function confirmRestore() {
  const request = state.restoreConfirmation
  if (!request || !!state.busy) return
  state.restoreConfirmation = null
  if (request.target !== state.active) return
  if (request.action === 'normal') { void run(request.target, 'normal'); return }
  if (request.target === 'settings') {
    state.appearance = { ...DEFAULT_APPEARANCE }
    applyAppearance()
    persist('appearance', () => api('appearance', state.appearance))
    changeTheme('system')
    state.startupMode = 'default'
    persist('startupMode', () => api('startup-mode', { mode: 'default' }))
    state.harnessSettings = { ...DEFAULT_HARNESS_SETTINGS }
    harnessPage?.setCollapsed(state.harnessSettings)
    persist('harness', () => api('harness-settings', state.harnessSettings))
    if (state.startupAvailable && state.openAtLogin) changeOpenAtLogin(false)
    renderPage()
  } else {
    const id = request.target
    const settings = { ...DEFAULT_APPLICATIONS[id] }
    state.applications[id] = settings
    persist(id, () => api('save', { featureId: id, settings }))
    renderPage()
  }
}

// ---- 提示 ----
function renderToast() {
  const existing = shell.overlays.querySelector('.toast')
  if (existing) existing.remove()
  if (!state.notice) return
  const toast = html('div', `toast ${state.notice.error ? 'error' : ''}`,
    `${icon(state.notice.error ? 'circleAlert' : 'check', 18)}<span></span><button class="icon-button" aria-label="关闭提示">${icon('x', 15)}</button>`)
  toast.setAttribute('role', state.notice.error ? 'alert' : 'status')
  toast.querySelector('span').textContent = state.notice.text
  toast.querySelector('button').addEventListener('click', () => { state.notice = null; renderToast() })
  shell.overlays.appendChild(toast)
  if (!state.notice.error) {
    setTimeout(() => { if (toast.isConnected) { state.notice = null; renderToast() } }, 3500)
  }
}

// ---- 启动 ----
async function bootstrap() {
  try {
    const data = await api('bootstrap')
    state.desktop = data.desktop
    if (state.desktop) {
      window.mygo.on('deck:notice', refreshNotices)
      window.mygo.on('deck:batch', ({ requestId, progress }) => {
        if (!state.batchRunning || state.batchRequest !== requestId) return
        state.batchProgress = progress
        if (state.active === 'start') schedulePage()
      })
      window.deckBeforeClose = beforeClose
    }
    state.platform = data.platform
    state.version = data.version
    state.applications = { ...DEFAULT_APPLICATIONS, ...data.preferences.applications }
    state.appearance = data.preferences.appearance
    if (Array.isArray(data.preferences.fontOptions) && data.preferences.fontOptions.length) state.fontOptions = data.preferences.fontOptions
    if (data.preferences.terminal) state.terminal = { ...DEFAULT_TERMINAL, ...data.preferences.terminal }
    state.harnessSettings = data.preferences.harness
    state.theme = data.preferences.theme
    state.startupMode = data.preferences.startupMode
    state.menuOrder = normalizeMenuOrder(data.preferences.menuOrder)
    state.openAtLogin = data.openAtLogin
    state.startupAvailable = data.startupAvailable
    state.configWarning = data.configWarning || ''
    state.ready = true
  } catch (error) {
    state.bootError = messageOf(error)
    state.ready = true
  }
  applyTheme()
  applyAppearance()
  if (harnessPage && state.harnessSettings) harnessPage.setInitialCollapse(state.harnessSettings)
  renderShell()
  if (state.desktop) void refreshNotices()
}

// 键盘快捷键。
window.addEventListener('keydown', event => {
  if (shell.appShell.inert) return
  if (event.key === 'Escape' && menuDrag.drag) { event.preventDefault(); endMenuDrag(); return }
  if (!(event.ctrlKey || event.metaKey)) return
  if (/^[1-7]$/.test(event.key)) {
    event.preventDefault()
    setActive(state.menuOrder[Number(event.key) - 1])
  }
  if (event.key === ',') {
    event.preventDefault()
    setActive('settings')
  }
})

// 系统主题变化。
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
  state.systemDark = event.matches
  applyTheme()
})

// 回到窗口时刷新缓存与检测。
// Harness 数据只在 Harness 页可见时刷新；其他页面回到窗口不扫描配置，进入 Harness 页时再刷新过期数据。
window.addEventListener('focus', () => {
  if (state.active === 'harness') harnessPage?.refreshStale()
  if (state.active === 'usage') usagePage?.refreshStale()
  if (!state.busy && !document.hidden && ['settings', 'start', 'harness', 'usage'].indexOf(state.active) === -1) {
    void requestDetection(state.active, false)
  }
  if (state.active === 'settings' && !document.hidden) void refreshTerminalConfigs()
})

// 先订阅再按游标补读启动期间的通知。请求期间到达的多个事件合并为一次补读。
let noticeCursor = 0
let readingNotices = false
let noticePending = false
let noticeRetry
async function refreshNotices() {
  if (!state.desktop || document.hidden) return
  noticePending = true
  if (readingNotices) return
  readingNotices = true
  clearTimeout(noticeRetry)
  try {
    while (noticePending && !document.hidden) {
      noticePending = false
      const data = await api(`notices?since=${noticeCursor}`)
      noticeCursor = data.cursor
      for (const notice of data.notices || []) {
        state.notice = { text: notice.message, error: !notice.success }
        renderToast()
      }
    }
  } catch {
    noticeRetry = setTimeout(refreshNotices, 3000)
  } finally {
    readingNotices = false
  }
}
document.addEventListener('visibilitychange', refreshNotices)

void bootstrap()
