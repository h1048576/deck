(() => {
  const key = '__deckCodexContentWidthGuard';
  window[key]?.dispose();
  // 焦点区域也出现在标题栏、按钮和 display: contents 包装层上，只测量实际布局面板。
  const selector = '[data-app-shell-main-content-layout], aside[data-app-shell-focus-area="right-panel"]';
  const property = '--deck-codex-pane-width';
  const requestedProperty = '--deck-codex-requested-width-px';
  const panes = new Set();
  const panelSelector = '[data-summary-panel-variant="summary"]';
  const toggleSelector = '[data-thread-summary-panel-toggle]';
  const scrollSelector = '.thread-scroll-container';
  const trackedSelector = [selector, panelSelector, toggleSelector, scrollSelector].join(', ');
  let summaryParts = new Set();
  let shifted = new Set();
  let frame = 0;

  const effectiveZoom = (element) => {
    if (element.currentCSSZoom > 0) return element.currentCSSZoom;
    let zoom = 1;
    for (let current = element; current; current = current.parentElement) {
      zoom *= Number.parseFloat(getComputedStyle(current).zoom) || 1;
    }
    return zoom;
  };

  const update = (pane) => {
    const style = getComputedStyle(pane);
    const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    const width = Math.max(0, pane.clientWidth - padding);
    const value = `${width}px`;
    if (pane.style.getPropertyValue(property) !== value) pane.style.setProperty(property, value);
    const requested = style.getPropertyValue('--deck-codex-requested-width').trim();
    const match = requested.match(/^([0-9]+(?:\.[0-9]+)?)(px|rem|em|vw|vh|%)$/);
    if (match) {
      // Codex 在应用容器上使用 CSS zoom，视口单位需先换算为容器中的像素。
      const zoom = effectiveZoom(pane);
      const scales = {
        px: 1,
        rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        em: Number.parseFloat(style.fontSize),
        vw: window.innerWidth / (100 * zoom),
        vh: window.innerHeight / (100 * zoom),
        '%': width / 100,
      };
      const pixels = `${Number(match[1]) * scales[match[2]]}px`;
      if (pane.style.getPropertyValue(requestedProperty) !== pixels) pane.style.setProperty(requestedProperty, pixels);
    }
  };
  const centerPinnedSummary = () => {
    const parts = new Set();
    const active = new Set();
    for (const panel of document.querySelectorAll(panelSelector)) {
      const page = panel.closest('[data-app-shell-page-surface]') || document;
      if (!page.querySelector(toggleSelector + '[aria-pressed="true"]')) continue;
      const thread = panel.closest('[data-codex-composer-reference-drop-target]');
      const scroll = thread?.querySelector(scrollSelector);
      if (!scroll) continue;
      parts.add(panel);
      parts.add(scroll);
      const box = panel.getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(panel).visibility === 'hidden') continue;
      const area = scroll.getBoundingClientRect();
      // 只扣除覆盖在对话区内的部分，原生布局已留出的空间不重复计入。
      const right = box.left >= area.left + area.width / 2;
      const overlap = right ? area.right - box.left : box.right - area.left;
      if (overlap <= 0 || overlap > area.width / 2) continue;
      // 消息和输入框共用原生偏移量。写在滚动容器上，保留上层由 Codex 管理的值。
      const offset = (right ? -1 : 1) * overlap / (2 * effectiveZoom(scroll)) + 'px';
      if (scroll.style.getPropertyValue('--thread-content-x') !== offset) {
        scroll.style.setProperty('--thread-content-x', offset);
      }
      active.add(scroll);
    }
    for (const scroll of shifted) {
      if (!active.has(scroll)) scroll.style.removeProperty('--thread-content-x');
    }
    shifted = active;
    for (const part of summaryParts) {
      if (!parts.has(part)) resizeObserver.unobserve(part);
    }
    for (const part of parts) {
      if (!summaryParts.has(part)) resizeObserver.observe(part);
    }
    summaryParts = parts;
  };
  const resizeObserver = new ResizeObserver((entries) => {
    for (const { target } of entries) if (panes.has(target)) update(target);
    centerPinnedSummary();
  });
  const scan = () => {
    frame = 0;
    const current = new Set(document.querySelectorAll(selector));
    for (const pane of panes) {
      if (!current.has(pane)) {
        resizeObserver.unobserve(pane);
        pane.style.removeProperty(property);
        pane.style.removeProperty(requestedProperty);
        panes.delete(pane);
      }
    }
    for (const pane of current) {
      if (!panes.has(pane)) {
        panes.add(pane);
        resizeObserver.observe(pane);
      }
      update(pane);
    }
    centerPinnedSummary();
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(scan);
  };
  const relevant = (node) => node instanceof Element && (node.matches(trackedSelector) || !!node.querySelector(trackedSelector));
  const observer = new MutationObserver((records) => {
    if (!frame && records.some((record) => {
      if (record.type === 'childList') return Array.prototype.some.call(record.addedNodes, relevant) || Array.prototype.some.call(record.removedNodes, relevant);
      if (record.attributeName === 'aria-pressed') return record.target.matches(toggleSelector);
      return record.attributeName === 'data-summary-panel-variant' || relevant(record.target);
    })) schedule();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'data-app-shell-focus-area', 'data-app-shell-main-content-layout',
      'data-summary-panel-variant', 'aria-pressed', 'hidden'],
  });
  window.addEventListener('resize', schedule);
  window[key] = {
    dispose: () => {
      observer.disconnect();
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      shifted.forEach(scroll => scroll.style.removeProperty('--thread-content-x'));
      panes.forEach((pane) => {
        pane.style.removeProperty(property);
        pane.style.removeProperty(requestedProperty);
      });
    },
  };
  scan();
  return true;
})();
