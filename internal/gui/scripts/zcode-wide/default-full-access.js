(() => {
  const key = '__deckZcodeDefaultFullAccess';
  if (window[key]?.version === 2) {
    window[key].scan();
    return true;
  }

  window[key]?.observer.disconnect();

  const MODE = 'yolo';
  const MAX_ATTEMPTS = 3;
  const hideId = 'deck-zcode-full-access-hide';
  const q = selector => document.querySelector(selector);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const waitFor = async (find, timeout = 2000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const found = find();
      if (found) return found;
      if (Date.now() > end) return null;
      await sleep(30);
    }
  };

  // 打开 Radix 下拉菜单需要完整的指针事件序列，单独的 click 不会触发。
  const press = el => {
    const base = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true, view: window };
    el.dispatchEvent(new PointerEvent('pointerdown', base));
    el.dispatchEvent(new MouseEvent('mousedown', base));
    el.dispatchEvent(new PointerEvent('pointerup', base));
    el.dispatchEvent(new MouseEvent('mouseup', base));
    el.dispatchEvent(new MouseEvent('click', base));
  };

  const draftSelector = '[data-session-id^="draft"]';
  const triggerSelector = '[data-testid="chat-mode-select-trigger"]';
  const active = trigger => trigger.isConnected && !!trigger.closest(draftSelector) &&
    window[key].observer === observer;
  const currentMode = trigger => trigger.closest(draftSelector)?.querySelector('[data-testid="v4-model-config"][data-source="composer"]')?.dataset.mode || '';

  // 切换过程中菜单和风险确认框只会闪现几百毫秒，暂时隐藏以免打断输入。
  const setQuiet = on => {
    let style = document.getElementById(hideId);
    if (!on) {
      style?.remove();
      return;
    }
    if (style) return;
    style = document.createElement('style');
    style.id = hideId;
    style.textContent = '[role="menu"],[role="dialog"],[role="alertdialog"],[data-slot$="overlay"]{opacity:0 !important;transition:none !important;animation:none !important;}';
    (document.head || document.documentElement).appendChild(style);
  };

  const switchToFullAccess = async trigger => {
    press(trigger);
    const item = await waitFor(() => q(`[data-testid="chat-mode-select-item-${MODE}"]`));
    if (!item || !active(trigger)) return false;
    item.click();
    // 已授权过的项目不会弹确认框，模式会直接生效。
    const risk = await waitFor(() => q('[data-testid="yolo-confirmation-risk"]') || (currentMode(trigger) === MODE ? true : null), 1500);
    if (risk && risk !== true) {
      if (!active(trigger)) return false;
      risk.click();
      const confirm = await waitFor(() => {
        const button = q('[data-testid="yolo-confirmation-confirm"]');
        return button && !button.disabled ? button : null;
      });
      if (!confirm || !active(trigger)) return false;
      confirm.click();
    }
    return !!(await waitFor(() => (currentMode(trigger) === MODE ? true : null), 3000));
  };

  // ZCode 4.2 连续新建时复用草稿容器，但会重建模式按钮。手动切模式时按钮保持不变。
  const attempts = new WeakMap();
  let busy = false;
  let scheduled = false;

  const run = async trigger => {
    busy = true;
    setQuiet(true);
    try {
      if (await switchToFullAccess(trigger)) attempts.set(trigger, MAX_ATTEMPTS);
    } catch (error) {
      console.warn('[Deck] ZCode 切换完全访问失败', error);
    } finally {
      setQuiet(false);
      busy = false;
      schedule();
    }
  };

  const scan = () => {
    scheduled = false;
    if (busy || window[key]?.observer !== observer) return;
    const trigger = [...document.querySelectorAll(
      `${draftSelector} [data-testid="v4-composer"] ${triggerSelector}`
    )].find(el => el.checkVisibility() && !el.disabled);
    if (!trigger) return;
    const count = attempts.get(trigger) || 0;
    if (count >= MAX_ATTEMPTS) return;
    const mode = currentMode(trigger);
    if (!mode) return;
    // 已经是完全访问的草稿也只处理一次，保留后续手动选择。
    if (mode === MODE) {
      attempts.set(trigger, MAX_ATTEMPTS);
      return;
    }
    attempts.set(trigger, count + 1);
    run(trigger);
  };

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(scan, 150);
  }

  const controls = triggerSelector + ', [data-testid="v4-model-config"]';
  const hasControl = node => node.nodeType === 1 && (node.matches(controls) || node.querySelector(controls));
  const observer = new MutationObserver(records => {
    if (busy || scheduled) return;
    if (records.some(record => record.attributeName === 'data-session-id' ||
        record.target.matches?.(controls) || Array.prototype.some.call(record.addedNodes, hasControl) ||
        Array.prototype.some.call(record.removedNodes, hasControl))) schedule();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true,
    attributeFilter: ['data-session-id', 'data-mode', 'disabled']
  });
  window[key] = { version: 2, scan: schedule, observer };
  scan();
  return true;
})()
