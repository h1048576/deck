(() => {
  const guardKey = '__codexWideSummaryAutoOpenGuard';
  if (window[guardKey]) {
    window[guardKey].scan();
    return;
  }

  const openStates = new WeakMap();
  const manualIntents = new WeakMap();
  let scanScheduled = false;

  const isSummaryToggle = (element) => {
    if (!(element instanceof HTMLButtonElement)) return false;
    if (!element.hasAttribute('aria-pressed')) return false;
    const label = [
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
    ].filter(Boolean).join(' ');
    return /摘要|summary/i.test(label);
  };

  const scan = () => {
    scanScheduled = false;
    document.querySelectorAll('button[aria-pressed]').forEach((button) => {
      if (!isSummaryToggle(button)) return;

      const isOpen = button.getAttribute('aria-pressed') === 'true';
      const wasOpen = openStates.get(button) === true;
      if (isOpen && !wasOpen) {
        const intentTime = manualIntents.get(button);
        const openedManually = typeof intentTime === 'number' &&
          performance.now() - intentTime < 1500;

        openStates.set(button, true);
        manualIntents.delete(button);
        if (!openedManually) button.click();
        return;
      }

      openStates.set(button, isOpen);
      if (!isOpen) manualIntents.delete(button);
    });
  };

  const scheduleScan = () => {
    if (scanScheduled) return;
    scanScheduled = true;
    window.queueMicrotask(scan);
  };

  document.addEventListener('click', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const button = event.target.closest('button[aria-pressed]');
    if (!isSummaryToggle(button)) return;
    if (button.getAttribute('aria-pressed') !== 'true') {
      manualIntents.set(button, performance.now());
    }
  }, true);

  const selector = 'button[aria-pressed]';
  const hasButton = node => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector));
  const observer = new MutationObserver(records => {
    if (scanScheduled) return;
    if (records.some(record => record.type === 'attributes'
      ? record.target.matches(selector)
      : Array.prototype.some.call(record.addedNodes, hasButton))) scheduleScan();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['aria-label', 'aria-pressed', 'title'],
    childList: true,
    subtree: true,
  });

  window[guardKey] = { observer, scan: scheduleScan };
  scheduleScan();
})();
