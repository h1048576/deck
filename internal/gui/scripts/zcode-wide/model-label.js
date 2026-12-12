(() => {
  const key = '__deckZcodeModelLabel';
  if (window[key]) {
    window[key].scan();
    return true;
  }

  let scheduled = false;
  const scan = () => {
    scheduled = false;
    document.querySelectorAll('[data-testid="chat-model-select-trigger"] span[title], [data-chat-provider-model-picker-label]').forEach(label => {
      // 仅缩短原生模型标签的文本节点，保留完整 ID、提示和 React 状态。
      const fullName = label.textContent.trim();
      const shortName = fullName.slice(fullName.lastIndexOf('/') + 1).replace(/\s*\[1m\]$/i, '');
      if (!shortName || shortName === fullName) return;
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeValue === fullName) node.nodeValue = shortName;
      }
    });
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(scan);
  };
  const scope = '[data-testid="chat-model-select-trigger"], [data-chat-provider-model-picker-label]';
  const containsLabel = node => node.nodeType === 1 && (node.matches(scope) || node.querySelector(scope));
  const observer = new MutationObserver(records => {
    if (!scheduled && records.some(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return target?.closest(scope) || Array.prototype.some.call(record.addedNodes, containsLabel);
    })) schedule();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['title', 'data-model-current-value'],
  });
  window[key] = { scan: schedule, observer };
  scan();
  return true;
})()
