(() => {
  const key = '__droidWideContentGuard';
  if (window[key]) {
    window[key].scan();
    return true;
  }
  const roots = new Set();
  const marker = 'data-droid-wide-content';
  let frame = 0;
  const flush = () => {
    frame = 0;
    const matches = [];
    const inspect = element => {
      if (!element.hasAttribute(marker) && getComputedStyle(element).maxWidth === '768px') matches.push(element);
    };
    // 同一帧内父子节点都变动时只遍历外层子树，先读完样式再统一写入。
    for (const root of roots) {
      if (!root.isConnected) continue;
      let parent = root.parentElement;
      while (parent && !roots.has(parent)) parent = parent.parentElement;
      if (parent) continue;
      inspect(root);
      root.querySelectorAll('*').forEach(inspect);
    }
    roots.clear();
    for (const element of matches) element.setAttribute(marker, '');
  };
  const scan = (root = document.documentElement) => {
    if (!(root instanceof Element)) return;
    roots.add(root);
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') scan(record.target);
      else record.addedNodes.forEach(scan);
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true });
  window[key] = { observer, scan };
  scan();
  for (const delay of [250, 1000, 3000]) setTimeout(() => scan(), delay);
  return true;
})()
