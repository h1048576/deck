(() => {
  if (window.frameElement?.id === 'deck-native-style-sampler') return;
  const key = '__deckNativeStyles';
  if (window[key]?.version === 5) return;
  window.__deckFontWeights?.dispose();
  window.__deckFontWeights = null;
  window.__deckApplicationColors?.dispose();
  window.__deckApplicationColors = null;
  window.__deckSidebarMode?.dispose();
  window[key]?.dispose();
  let frame = null;
  let nativeDocument = null;
  let copies = new WeakMap();
  let cssDirty = true;
  // 字重、颜色和侧栏的刷新时机不同，同一批变化只需同步一次镜像。
  let prepared = null;
  let clients = 0;
  const ownNode = node => node instanceof Element &&
    (node.id.startsWith('deck-') || node.hasAttribute('data-deck-probe'));
  const parentOf = element => element.parentElement || element.getRootNode().host;
  const excluded = name => name.startsWith('data-deck-') || /^on/i.test(name);
  const attributes = (source, target) => {
    for (let i = target.attributes.length - 1; i >= 0; i--) {
      const name = target.attributes[i].name;
      if (!source.hasAttribute(name) || excluded(name)) target.removeAttribute(name);
    }
    for (const { name, value } of source.attributes) {
      if (!excluded(name) && target.getAttribute(name) !== value) target.setAttribute(name, value);
    }
  };
  const cssText = sheets => [...sheets].filter(sheet => !sheet.disabled && !ownNode(sheet.ownerNode)).map(sheet => {
    try {
      const css = [...sheet.cssRules].map(rule => rule.styleSheet ? cssText([rule.styleSheet]) : rule.cssText).join('\n');
      return sheet.media?.mediaText ? `@media ${sheet.media.mediaText} { ${css} }` : css;
    } catch { return ''; }
  }).join('\n');
  const clone = (node, inShadow = false) => {
    if (!(node instanceof Element)) {
      const copy = nativeDocument.importNode(node, false);
      copies.set(node, copy);
      return copy;
    }
    if (ownNode(node) || /^(SCRIPT|LINK|META|BASE)$/.test(node.tagName) || (!inShadow && node.tagName === 'STYLE')) return null;
    const copy = nativeDocument.importNode(node, false);
    copies.set(node, copy);
    // importNode 已复制属性，只剔除事件及 Deck 标记。
    for (let i = copy.attributes.length - 1; i >= 0; i--) {
      const name = copy.attributes[i].name;
      if (excluded(name)) copy.removeAttribute(name);
    }
    // 镜像只参与样式计算，不加载页面、媒体或执行应用代码。
    if (/^(IFRAME|OBJECT|EMBED|IMG|VIDEO|AUDIO|SOURCE)$/.test(node.tagName)) {
      for (const name of ['src', 'srcdoc', 'srcset', 'data', 'poster', 'autoplay']) copy.removeAttribute(name);
      return copy;
    }
    for (const child of node.childNodes) {
      const childCopy = clone(child, inShadow);
      if (childCopy) copy.append(childCopy);
    }
    if (node.shadowRoot) {
      const root = copy.shadowRoot || copy.attachShadow({ mode: 'open' });
      copies.set(node.shadowRoot, root);
      for (const child of node.shadowRoot.childNodes) {
        const childCopy = clone(child, true);
        if (childCopy) root.append(childCopy);
      }
      const style = nativeDocument.createElement('style');
      style.textContent = cssText(node.shadowRoot.adoptedStyleSheets || []);
      root.append(style);
    }
    return copy;
  };
  const prepare = (scopes, full) => {
    if (prepared && !cssDirty && frame?.isConnected && scopes.every(scope => prepared.has(scope))) return;
    prepared = null;
    if (!frame?.isConnected) {
      frame = document.createElement('iframe');
      frame.id = 'deck-native-style-sampler';
      frame.setAttribute('data-deck-probe', '');
      frame.setAttribute('aria-hidden', 'true');
      frame.tabIndex = -1;
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.style.cssText = 'position:fixed!important;left:-100000px!important;top:0!important;visibility:hidden!important;pointer-events:none!important;border:0!important;contain:strict!important;';
      document.documentElement.append(frame);
      nativeDocument = frame.contentDocument;
      nativeDocument.open();
      nativeDocument.write('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src data:; img-src data:"></head><body></body></html>');
      nativeDocument.close();
      copies = new WeakMap();
      cssDirty = true;
      full = true;
    }
    frame.style.width = `${window.innerWidth}px`;
    frame.style.height = `${window.innerHeight}px`;
    attributes(document.documentElement, nativeDocument.documentElement);
    copies.set(document.documentElement, nativeDocument.documentElement);
    // 复用原页面已加载的字体，镜像无需重新请求应用资源。
    for (const font of document.fonts || []) if (font.status === 'loaded') nativeDocument.fonts.add(font);
    if (cssDirty) {
      nativeDocument.head.querySelectorAll('style').forEach(style => style.remove());
      const style = nativeDocument.createElement('style');
      style.textContent = cssText([...document.styleSheets, ...(document.adoptedStyleSheets || [])]) +
        '\n*, *::before, *::after { animation:none!important; transition:none!important; }\n* { content-visibility:visible!important; }';
      nativeDocument.head.append(style);
      cssDirty = false;
    }
    if (full || !copies.has(document.body)) {
      const body = clone(document.body);
      nativeDocument.body.replaceWith(body);
      prepared = new WeakSet(scopes);
      return;
    }
    const synced = new Set([document.documentElement]);
    for (const scope of scopes) {
      if (!scope.isConnected || scope === document.documentElement) continue;
      let branch = scope;
      while (parentOf(branch) && !copies.has(parentOf(branch))) branch = parentOf(branch);
      const parent = copies.get(branch.parentNode);
      if (!parent) continue;
      // 同步继承链上的类名和变量。
      for (let ancestor = parentOf(branch); ancestor && copies.has(ancestor); ancestor = parentOf(ancestor)) {
        if (synced.has(ancestor)) break;
        synced.add(ancestor);
        attributes(ancestor, copies.get(ancestor));
      }
      const previous = copies.get(branch);
      const next = clone(branch, branch.getRootNode() instanceof ShadowRoot);
      if (!next) continue;
      if (previous?.parentNode === parent) previous.replaceWith(next);
      else {
        let sibling = branch.nextSibling;
        while (sibling && copies.get(sibling)?.parentNode !== parent) sibling = sibling.nextSibling;
        parent.insertBefore(next, sibling ? copies.get(sibling) : null);
      }
    }
    prepared = new WeakSet(scopes);
  };
  const editing = () => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return !!element?.closest('textarea, input, [contenteditable="true"], [contenteditable="plaintext-only"]');
  };
  const elementsIn = (scope, result = []) => {
    if (scope instanceof HTMLElement && !ownNode(scope)) result.push(scope);
    for (const element of scope.querySelectorAll('*')) {
      if (ownNode(element)) continue;
      if (element instanceof HTMLElement && !/^(STYLE|SCRIPT|LINK|META|HEAD|TITLE|BASE)$/.test(element.tagName)) result.push(element);
      if (element.shadowRoot) elementsIn(element.shadowRoot, result);
    }
    return result;
  };
  // 同一次同步注入只建一次镜像。离开调用栈后释放列表，后续重采样仍按各自的时机执行。
  let batch = null;
  const install = callback => {
    batch = {};
    try { callback(); } finally { batch = null; }
  };
  const watch = ({ measure, relevantProperty, cleanup, deferWhileEditing = true, delay = 300 }) => {
    clients++;
    let stopped = false, timer = null, full = true, initialized = false;
    let firstQueued = 0;
    const dirty = new Set();
    const observedRoots = new Set([document.documentElement]);
    const stats = { passes: 0, fullPasses: 0, elements: 0, writes: 0, lastDurationMs: 0 };
    const style = document.createElement('span').style;
    const signature = value => {
      style.cssText = value || '';
      return [...style].filter(relevantProperty).sort()
        .map(name => `${name}:${style.getPropertyValue(name)}!${style.getPropertyPriority(name)}`).join(';');
    };
    const schedule = () => {
      if (stopped) return;
      if (!firstQueued) firstQueued = performance.now();
      if (deferWhileEditing && editing() && initialized) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, Math.min(delay, Math.max(0, 1500 - (performance.now() - firstQueued))));
    };
    const observer = new MutationObserver(records => {
      prepared = null;
      const removed = [];
      let changed = false;
      const queue = (scope, invalidate = false) => {
        changed = true;
        if (invalidate) cssDirty = true;
        if (scope === document.documentElement || scope === document.body) full = true;
        else if (!full && scope.isConnected) dirty.add(scope);
      };
      for (const record of records) {
        if (ownNode(record.target)) continue;
        if (record.target instanceof Element && record.target.matches('style, link[rel="stylesheet"]')) {
          queue(document.documentElement, true);
          continue;
        }
        if (record.type === 'attributes') {
          if (!(record.target instanceof HTMLElement)) continue;
          if (['disabled', 'media', 'href'].includes(record.attributeName)) continue;
          if (record.oldValue === record.target.getAttribute(record.attributeName)) continue;
          if (record.attributeName === 'style' && signature(record.oldValue) === signature(record.target.getAttribute('style'))) continue;
          queue(record.target);
        } else {
          for (const node of record.removedNodes) {
            if (!(node instanceof Element) || ownNode(node)) continue;
            copies.get(node)?.remove();
            if (!node.isConnected) {
              elementsIn(node, removed);
            }
            if (node.matches('style, link[rel="stylesheet"]')) queue(document.documentElement, true);
          }
          for (const node of record.addedNodes) {
            if (!(node instanceof Element) || ownNode(node)) continue;
            if (node.matches('style, link[rel="stylesheet"]')) queue(document.documentElement, true);
            else if (node instanceof HTMLElement) queue(node);
          }
        }
      }
      // 一次渲染可能同时删除成百上千条消息，只清理一次。
      if (removed.length) {
        for (const node of removed) {
          dirty.delete(node);
          if (node.shadowRoot) observedRoots.delete(node.shadowRoot);
        }
        cleanup?.(removed);
      }
      if (changed) schedule();
    });
    const observe = root => observer.observe(root, { childList: true, subtree: true, attributes: true, attributeOldValue: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-ds-dark-theme', 'disabled', 'media', 'href'] });
    function refresh() {
      timer = null;
      if (stopped || !document.body || (!full && !dirty.size)) return;
      if (deferWhileEditing && editing() && initialized) return;
      const start = performance.now();
      const scopes = full ? [document.documentElement] : [...dirty].filter(element => {
        if (!element.isConnected) return false;
        for (let parent = parentOf(element); parent; parent = parentOf(parent)) if (dirty.has(parent)) return false;
        return true;
      });
      const wasFull = full;
      full = false;
      dirty.clear();
      firstQueued = 0;
      if (!scopes.length) return;
      observer.disconnect();
      try {
        let elements = wasFull && batch?.elements;
        if (!elements) {
          prepare(scopes, wasFull);
          elements = [];
          for (const scope of scopes) elementsIn(scope, elements);
          if (wasFull && batch) batch.elements = elements;
        }
        for (const element of elements) if (element.shadowRoot) observedRoots.add(element.shadowRoot);
        measure(elements, element => {
          const copy = copies.get(element);
          return copy ? nativeDocument.defaultView.getComputedStyle(copy) : null;
        }, stats, wasFull);
        stats.passes++;
        if (wasFull) stats.fullPasses++;
        stats.elements += elements.length;
        initialized = true;
      } finally {
        for (const root of observedRoots) {
          if (root instanceof ShadowRoot && !root.host.isConnected) observedRoots.delete(root);
          else observe(root);
        }
        stats.lastDurationMs = Math.round((performance.now() - start) * 100) / 100;
      }
    }
    const onFocusOut = () => { if (full || dirty.size) { clearTimeout(timer); timer = setTimeout(refresh, 0); } };
    const invalidate = () => { prepared = null; full = cssDirty = true; schedule(); };
    let viewport = `${window.innerWidth}:${window.innerHeight}:${window.devicePixelRatio}`;
    const onResize = () => {
      const current = `${window.innerWidth}:${window.innerHeight}:${window.devicePixelRatio}`;
      if (viewport === current) return;
      viewport = current;
      invalidate();
    };
    let loadedFonts = new Set([...(document.fonts || [])].filter(font => font.status === 'loaded'));
    const onFontsLoaded = () => {
      const current = new Set([...(document.fonts || [])].filter(font => font.status === 'loaded'));
      if (current.size === loadedFonts.size && [...current].every(font => loadedFonts.has(font))) return;
      loadedFonts = current;
      invalidate();
    };
    const onLoad = event => { if (event.target instanceof Element && event.target.matches('link[rel="stylesheet"], style')) invalidate(); };
    window.addEventListener('resize', onResize);
    document.fonts?.addEventListener('loadingdone', onFontsLoaded);
    document.addEventListener('load', onLoad, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('DOMContentLoaded', invalidate);
    if (document.documentElement) observe(document.documentElement);
    refresh();
    return { stats, dispose() {
      stopped = true;
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      document.fonts?.removeEventListener('loadingdone', onFontsLoaded);
      document.removeEventListener('load', onLoad, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('DOMContentLoaded', invalidate);
      if (--clients === 0) { prepared = null; frame?.remove(); frame = null; nativeDocument = null; copies = new WeakMap(); }
    } };
  };
  window[key] = { version: 5, install, watch, dispose() { frame?.remove(); } };
})();
