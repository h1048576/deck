(() => {
  // 清理旧版在当前页面安装的样式和输入监听器。
  window.__deckCodexLineHeight?.dispose();
  if (window.__deckEditorCaret) return;
  let caretFrame = null;
  const activeEditor = () => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element?.closest('textarea, input, [contenteditable="true"], [contenteditable="plaintext-only"]');
  };
  // 聚焦时移除输入区的渐隐，保留其他滚动区域的效果。
  const style = document.createElement('style');
  style.id = 'deck-editor-caret';
  style.textContent = '.vertical-scroll-fade-mask:focus-within { mask-image:none !important; -webkit-mask-image:none !important; }';
  (document.head || document.documentElement).append(style);
  const keepCaretVisible = () => {
    if (caretFrame !== null) return;
    caretFrame = requestAnimationFrame(() => {
      caretFrame = null;
      const editor = activeEditor();
      if (!editor?.isContentEditable) return;
      const selection = editor.getRootNode().getSelection?.() || window.getSelection();
      if (!selection?.isCollapsed || !selection.rangeCount || !editor.contains(selection.focusNode)) return;
      const range = selection.getRangeAt(0).cloneRange();
      let rect = range.getClientRects()[0];
      // 空段落或元素边界上的折叠选区可能没有矩形，使用光标相邻节点。
      if (!rect?.height && selection.focusNode instanceof Element) {
        const container = selection.focusNode;
        const offset = selection.focusOffset;
        const adjacent = container.childNodes[offset ? offset - 1 : 0];
        if (adjacent?.nodeType === Node.TEXT_NODE && adjacent.length) {
          range.setStart(adjacent, offset ? adjacent.length - 1 : 0);
          range.setEnd(adjacent, offset ? adjacent.length : 1);
          rect = [...range.getClientRects()].at(offset ? -1 : 0);
        } else {
          rect = (adjacent instanceof Element ? adjacent : container).getBoundingClientRect();
        }
      }
      if (!rect || !rect.height) return;
      let top = rect.top, bottom = rect.bottom;
      for (let parent = editor; parent && parent !== document.body; parent = parent.parentElement) {
        if (!/(auto|scroll)/.test(getComputedStyle(parent).overflowY) || parent.scrollHeight <= parent.clientHeight) continue;
        const box = parent.getBoundingClientRect();
        const scale = parent.offsetHeight ? box.height / parent.offsetHeight : 1;
        const start = box.top + parent.clientTop * scale;
        const end = start + parent.clientHeight * scale;
        const delta = bottom > end - 2 ? bottom - end + 2 : top < start + 2 ? top - start - 2 : 0;
        const previous = parent.scrollTop;
        parent.scrollTop += delta / scale;
        const moved = (parent.scrollTop - previous) * scale;
        top -= moved;
        bottom -= moved;
      }
    });
  };
  document.addEventListener('input', keepCaretVisible, true);
  document.addEventListener('selectionchange', keepCaretVisible);
  window.__deckEditorCaret = true;
})();
