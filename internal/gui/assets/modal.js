import { el, icon, closeDropdowns } from './controls.js'

// 通用模态：焦点圈闭、Escape/Tab 处理、关闭后归还焦点。
export function ModelDialog({ title, subtitle, disabled, returnFocus, onCancel, className = '', closeLabel = '关闭模型弹窗', descriptionId = 'model-modal-source', content }) {
  closeDropdowns()
  const backdrop = el('div', 'model-modal-backdrop')
  const dialog = el('section', `model-modal ${className}`)
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  dialog.setAttribute('aria-labelledby', 'model-modal-title')
  dialog.setAttribute('aria-describedby', descriptionId)
  const header = el('header', 'model-modal-header')
  const headLeft = el('div')
  headLeft.appendChild(el('h2', '', title))
  headLeft.lastChild.id = 'model-modal-title'
  const subtitleNode = el('p', '', subtitle)
  subtitleNode.id = descriptionId
  headLeft.appendChild(subtitleNode)
  header.appendChild(headLeft)
  const close = el('button', 'icon-button')
  close.type = 'button'
  close.setAttribute('aria-label', closeLabel)
  close.disabled = disabled
  close.innerHTML = icon('x', 18)
  close.addEventListener('click', handleCancel)
  header.appendChild(close)
  dialog.appendChild(header)
  if (content) dialog.appendChild(content)
  backdrop.appendChild(dialog)

  const root = document.getElementById('app-shell')
  const previouslyInert = root ? root.inert : false
  if (root) root.inert = true
  document.getElementById('overlays').appendChild(backdrop)

  const firstFocus = dialog.querySelector('[data-dialog-initial-focus="true"]:not(:disabled)') ||
    dialog.querySelector('input:not(:disabled)') || dialog.querySelector('button:not(:disabled)')
  if (firstFocus) firstFocus.focus()

  let closed = false
  const cleanup = () => {
    if (closed) return
    closed = true
    closeDropdowns()
    window.removeEventListener('keydown', onKey, true)
    if (root) root.inert = previouslyInert
    backdrop.remove()
    if (returnFocus && returnFocus.isConnected) returnFocus.focus()
  }
  // 取消路径自动清理 DOM；onSubmit 由调用方显式 cleanup。
  function handleCancel() { cleanup(); onCancel() }
  function onKey(event) {
    if (event.key === 'Escape' && !event.isComposing && !disabled) {
      event.preventDefault()
      if (closeDropdowns()) { event.stopPropagation(); return }
      handleCancel()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = Array.from(dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]'))
      .filter(element => element.getClientRects().length > 0)
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }
  window.addEventListener('keydown', onKey, true)
  backdrop.addEventListener('mousedown', event => {
    if (event.target === event.currentTarget && !disabled) handleCancel()
  })
  return { cleanup, dialog, setDisabled(next) { disabled = next; close.disabled = next } }
}
