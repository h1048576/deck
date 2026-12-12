(() => {
  if (window.__deckT3ThreadDetails) return true;
  const toggleSelector = '[data-panel-layout-controls] button[aria-label="Toggle thread details panel"]';
  const panelSelector = '[data-thread-details-panel="inline"]';
  const handled = new Set();
  let clickedRoute;
  let observedPanel;
  let observedCanvas;

  const updateDetailsInset = () => {
    if (!observedPanel || !observedCanvas) return;
    const panel = observedPanel.getBoundingClientRect();
    const canvas = observedCanvas.getBoundingClientRect();
    const visible = panel.width > 0 && panel.height > 0 && getComputedStyle(observedPanel).visibility !== 'hidden';
    const inset = visible ? Math.max(0, Math.min(canvas.width / 2, canvas.right - panel.left)) : 0;
    const value = `${inset}px`;
    if (observedCanvas.style.getPropertyValue('--deck-t3-details-inset') !== value) {
      observedCanvas.style.setProperty('--deck-t3-details-inset', value);
    }
  };
  const resizeObserver = new ResizeObserver(updateDetailsInset);

  const observeDetails = panel => {
    const canvas = panel?.parentElement?.matches('[data-chat-canvas]') ? panel.parentElement : null;
    if (panel === observedPanel && canvas === observedCanvas) return;
    resizeObserver.disconnect();
    observedCanvas?.style.removeProperty('--deck-t3-details-inset');
    observedPanel = panel;
    observedCanvas = canvas;
    if (!panel || !canvas) return;
    resizeObserver.observe(panel);
    resizeObserver.observe(canvas);
    updateDetailsInset();
  };

  // 用户先打开弹窗或内联面板时，保留这次主动操作。
  document.addEventListener('click', event => {
    if (event.isTrusted && event.target instanceof Element && event.target.closest(toggleSelector)) {
      clickedRoute = location.href;
    }
  }, true);

  const collapseDefault = panel => {
    if (!panel) return;
    const thread = panel.getAttribute('data-workspace-focus-key') || location.href;
    if (handled.has(thread)) return;
    const toggle = document.querySelector(toggleSelector);
    if (!toggle || toggle.disabled || toggle.getAttribute('aria-pressed') !== 'true') return;
    handled.add(thread);
    if (clickedRoute !== location.href) toggle.click();
  };

  const sync = () => {
    const panel = document.querySelector(panelSelector);
    collapseDefault(panel);
    observeDetails(panel);
  };
  const scope = '[data-panel-layout-controls], [data-thread-details-panel]';
  const containsControls = node => node.nodeType === 1 && (node.matches(scope) || node.querySelector(scope));
  const observer = new MutationObserver(records => {
    if (records.some(record => (record.type === 'attributes' &&
        (record.attributeName === 'data-thread-details-panel' || record.target.closest(scope))) ||
        record.target.closest?.('[data-panel-layout-controls]') ||
        Array.prototype.some.call(record.addedNodes, containsControls) ||
        Array.prototype.some.call(record.removedNodes, containsControls))) sync();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-pressed', 'data-workspace-focus-key', 'data-thread-details-panel', 'disabled'],
  });
  window.__deckT3ThreadDetails = observer;
  sync();
  return true;
})()
