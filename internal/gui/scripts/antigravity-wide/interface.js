(() => {
  const id = 'antigravity-wide-ui-override';
  const font = __DECK_ANTIGRAVITY_FONT__;
  const size = __DECK_ANTIGRAVITY_FONT_SIZE__;
  const width = '__DECK_ANTIGRAVITY_WIDTH__';
  const sidebar = '__DECK_ANTIGRAVITY_SIDEBAR__';
  const openSplit = '[data-testid="sidebar-split"]:has(> [data-split-sash] [data-testid="sidebar-sash"])';
  const css = `
    :root {
      --vscode-font-family: ${font} !important;
      --editor-font-family: ${font} !important;
      --font-sans: ${font} !important;
      --font-mono: ${font} !important;
      --default-font-family: ${font} !important;
      --default-mono-font-family: ${font} !important;
      --app-font-scale: ${size / 14} !important;
      --font-size: ${size}px !important;
      --vscode-font-size: ${size}px !important;
      --vscode-editor-font-size: ${size}px !important;
      --editor-font-size: ${size}px !important;
      --max-conversation-width: ${width} !important;
    }
    :is(#antigravity-wide-ui-override#antigravity-wide-ui-override, :root, :root *:not(.xterm, .xterm *, .katex *)),
    :is(#antigravity-wide-ui-override#antigravity-wide-ui-override, :root *:not(.xterm, .xterm *, .katex *))::placeholder {
      font-size: ${size}px !important;
    }
    :is(#antigravity-wide-ui-override#antigravity-wide-ui-override, :root, :root *:not(.xterm, .xterm *, .codicon, [class*="codicon-"], .katex, .katex *)),
    :is(#antigravity-wide-ui-override#antigravity-wide-ui-override, :root *:not(.xterm, .xterm *, .codicon, [class*="codicon-"], .katex, .katex *))::placeholder {
      font-family: ${font} !important;
    }
    /* 去掉原生 max(30vw, ...) 的下限，仍受各会话列可用空间限制。 */
    #root [style*="max-width:"][style*="--max-conversation-width"] {
      max-width: min(100%, ${width}) !important;
    }
    ${openSplit} > :first-child {
      width: min(${sidebar}, 60%) !important;
    }
    ${openSplit} > :first-child > [data-split-sized] {
      width: 100% !important;
    }
    :root:has(${openSplit}) :is(.agy-layout-vars, .agy-portaled-layout-vars) {
      --sidebar-width: min(${sidebar}, 60vw) !important;
    }
    [data-testid="terminal-active"] > [data-deck-terminal-remeasure] {
      width: calc(100% - 1px) !important;
    }
    [data-deck-antigravity-hidden-model] { display: none !important; }
    [data-deck-ag-right-inset] {
      box-sizing: border-box !important;
      padding-right: calc(var(--deck-ag-native-pr, 0px) + var(--deck-ag-right-inset, 0px)) !important;
    }
    /* 右侧内边距已缩小表格的可用宽度，避免原生表格再次扣除概览面板宽度。 */
    .md-table-bleed[data-deck-ag-right-inset] {
      --md-table-bleed-end-reserve: 0px !important;
    }
  `;
  let style = document.getElementById(id);
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    (document.head || document.documentElement).append(style);
  }
  if (style.textContent !== css) style.textContent = css;

  // 右侧概览面板浮在主会话列上方时，为内容区与输入区的居中容器补齐右侧预留宽度，使其在左右面板之间居中。
  const centerKey = '__deckAntigravityOverviewCenter';
  window[centerKey]?.dispose();
  (() => {
    const root = document.getElementById('root');
    if (!root) return;
    const insetAttr = 'data-deck-ag-right-inset';
    const boxSelector = '[style*="max-width:"][style*="--max-conversation-width"]';
    const popupSelector = '[role="menu"], [role="listbox"], [role="tooltip"], [role="alert"], [role="status"], [data-radix-popper-content-wrapper], [data-floating-ui-portal], .deck-composer-usage-panel';
    const applied = new Map();
    let frame = 0;

    const clearContainer = container => {
      container.removeAttribute(insetAttr);
      container.style.removeProperty('--deck-ag-right-inset');
      container.style.removeProperty('--deck-ag-native-pr');
      applied.delete(container);
    };

    const hasSurface = computed => {
      const bg = computed.backgroundColor;
      if (bg && bg !== 'transparent' && !/^rgba?\([^,]+,[^,]+,[^,]+,\s*0(?:\.0+)?\s*\)$/.test(bg)) return true;
      if (Number.parseFloat(computed.borderLeftWidth) > 0 || Number.parseFloat(computed.borderTopWidth) > 0) return true;
      if (computed.boxShadow && computed.boxShadow !== 'none') return true;
      if (computed.backdropFilter && computed.backdropFilter !== 'none') return true;
      return false;
    };

    const paneOf = container => {
      for (let node = container; node && node !== root; node = node.parentElement) {
        if (node.hasAttribute('data-split-sized') || node.parentElement?.matches('[data-testid="sidebar-split"]')) {
          return node;
        }
      }
      return root;
    };

    const findRightOverlayLeft = (pane, paneRect, boxSet, ancestors) => {
      let bestLeft = Infinity;
      const walk = (node, inOverlay) => {
        if (!(node instanceof Element) || boxSet.has(node)) return;
        if (node.id === 'deck-native-style-sampler' || node.hasAttribute('data-deck-probe')) return;
        if (/^(SCRIPT|STYLE|LINK|SVG|CANVAS|IFRAME)$/.test(node.tagName)) return;
        if (node.hasAttribute('data-split-sash') || node.matches('[data-testid="sidebar-split"] > :first-child')) return;

        if (ancestors.has(node)) {
          for (const child of node.children) walk(child, false);
          return;
        }

        const computed = getComputedStyle(node);
        if (computed.display === 'none' || computed.visibility === 'hidden' || Number.parseFloat(computed.opacity) === 0) return;
        if (node.matches(popupSelector) || node.matches(':popover-open')) return;

        const nextOverlay = inOverlay || computed.position === 'absolute' || computed.position === 'fixed' || computed.position === 'sticky';
        if (nextOverlay && computed.pointerEvents !== 'none') {
          const rect = node.getBoundingClientRect();
          if (rect.width >= 140 && rect.width <= paneRect.width * 0.45 &&
              rect.height >= 120 &&
              rect.top >= paneRect.top - 16 && rect.top <= paneRect.top + 180 &&
              rect.right >= paneRect.right - 36 && rect.right <= paneRect.right + 4 &&
              rect.left > paneRect.left + paneRect.width * 0.45 &&
              hasSurface(computed)) {
            if (rect.left < bestLeft) bestLeft = rect.left;
            return;
          }
        }
        for (const child of node.children) walk(child, nextOverlay);
      };

      walk(pane, false);
      if (bestLeft === Infinity) {
        for (const host of [root, document.body]) {
          if (!host) continue;
          for (const child of host.children) {
            if (child === pane || child === root || child.contains(pane)) continue;
            walk(child, false);
          }
        }
      }
      return bestLeft;
    };

    const scan = () => {
      frame = 0;
      const boxes = [...root.querySelectorAll(boxSelector)].filter(box => !box.parentElement?.closest(boxSelector));
      const boxSet = new Set(boxes);
      const paneBoxes = new Map();
      const activeContainers = new Set();

      for (const box of boxes) {
        const container = box.parentElement;
        if (!container || container === root || container.matches('[data-testid="sidebar-split"]')) continue;
        const pane = paneOf(container);
        if (!paneBoxes.has(pane)) paneBoxes.set(pane, []);
        paneBoxes.get(pane).push({ box, container });
      }

      for (const [pane, entries] of paneBoxes) {
        const paneRect = pane.getBoundingClientRect();
        if (paneRect.width <= 0) continue;
        const ancestors = new Set();
        for (const { box } of entries) {
          for (let cur = box.parentElement; cur && cur !== pane.parentElement; cur = cur.parentElement) ancestors.add(cur);
        }
        const overlayLeft = findRightOverlayLeft(pane, paneRect, boxSet, ancestors);
        for (const { container } of entries) {
          activeContainers.add(container);
          const cRect = container.getBoundingClientRect();
          let inset = Number.isFinite(overlayLeft) && cRect.right > overlayLeft + 20
            ? Math.round(cRect.right - overlayLeft)
            : 0;
          if (inset > cRect.width * 0.5) inset = 0;
          if (inset > 0) {
            if (!container.hasAttribute(insetAttr)) {
              const nativePR = Number.parseFloat(getComputedStyle(container).paddingRight) || 0;
              container.style.setProperty('--deck-ag-native-pr', `${nativePR}px`);
            }
            if (applied.get(container) !== inset) {
              container.style.setProperty('--deck-ag-right-inset', `${inset}px`);
              container.setAttribute(insetAttr, '');
              applied.set(container, inset);
            }
          } else if (applied.has(container)) {
            clearContainer(container);
          }
        }
      }

      for (const container of [...applied.keys()]) {
        if (!container.isConnected || !activeContainers.has(container)) clearContainer(container);
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(scan);
    };

    const observer = new MutationObserver(records => {
      // 查找浮层时本就跳过会话内容，框内的流式输出无需重算整列。框本身的样式仍需检查。
      if (!frame && records.some(record => {
        const target = record.type === 'attributes' ? record.target.parentElement : record.target;
        return !target?.closest?.(boxSelector);
      })) schedule();
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-state'] });
    const bodyObserver = new MutationObserver(schedule);
    if (document.body) bodyObserver.observe(document.body, { childList: true });
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(root);
    window.addEventListener('resize', schedule);
    window[centerKey] = {
      dispose() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        bodyObserver.disconnect();
        resizeObserver.disconnect();
        window.removeEventListener('resize', schedule);
        for (const container of [...applied.keys()]) clearContainer(container);
        for (const el of document.querySelectorAll(`[${insetAttr}]`)) clearContainer(el);
        delete window[centerKey];
      },
    };
    scan();
  })();

  const effortKey = '__deckAntigravityDefaultEffort';
  window[effortKey]?.abort();
  const effortEvents = new AbortController();
  window[effortKey] = effortEvents;
  const withEffortDefaults = config => {
    if (!config?.groupedModels || !config.clientModelConfigs?.length) return;
    const enabled = new Set(config.clientModelConfigs.filter(model => !model.disabled).map(model => model.modelId));
    let groups;
    for (const [id, group] of Object.entries(config.groupedModels)) {
      const levels = group.supportedThinkingLevels?.map(level => level.thinkingSuffix)
        .filter(suffix => enabled.has(id + '-' + suffix));
      const target = deckPreferredEffort(`${id} ${group.displayName || group.label || ''}`, levels);
      if (!target || group.defaultThinkingSuffix === target) continue;
      groups ??= { ...config.groupedModels };
      groups[id] = { ...group, defaultThinkingSuffix: target };
    }
    if (groups) return { ...config, groupedModels: groups };
  };
  const applyDefaultEffort = event => {
    if (event.type === 'keydown' && !['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const trigger = event.target.closest?.('[data-testid="model-selector-trigger"]');
    if (!trigger) return;
    const fiberKey = Object.keys(trigger).find(key => key.startsWith('__reactFiber$'));
    for (let fiber = trigger[fiberKey]; fiber; fiber = fiber.return) {
      const store = fiber.memoizedProps?.value?.store;
      const state = store?.getState?.();
      if (!state?.userStatus) continue;
      const data = withEffortDefaults(state.userStatus.cascadeModelConfigData);
      if (data) store.dispatch({ type: 'userStatus/setUserStatus',
        payload: { ...state.userStatus, cascadeModelConfigData: data } });
      for (const [locationId, config] of Object.entries(state.locationModelConfigs?.byLocation || {})) {
        const data = withEffortDefaults(config);
        if (data) store.dispatch({ type: 'locationModelConfigs/setLocationModelConfigs', payload: { locationId, data } });
      }
      break;
    }
  };
  for (const type of ['pointerdown', 'keydown', 'click']) {
    document.addEventListener(type, applyDefaultEffort, { capture: true, signal: effortEvents.signal });
  }

  const key = '__deckAntigravityModelFilter';
  window[key]?.disconnect();
  const marker = 'data-deck-antigravity-hidden-model';
  for (const row of document.querySelectorAll(`[${marker}]`)) row.removeAttribute(marker);
  const patterns = [];
  for (const pattern of __DECK_HIDDEN_MODEL_PATTERNS__ || []) {
    try { patterns.push(new RegExp(pattern, 'i')); }
    catch { /* 配置中的无效正则不影响其他规则。 */ }
  }
  if (!patterns.length) {
    delete window[key];
    return true;
  }

  const selector = '[data-testid="model-selector-panel"] :is([data-model-label], [data-model-base])';
  const modelIdentity = label => {
    const name = label.dataset.modelLabel || label.dataset.modelBase;
    const fiberKey = Object.keys(label).find(item => item.startsWith('__reactFiber$'));
    for (let fiber = label[fiberKey]; fiber; fiber = fiber.return) {
      const model = fiber.memoizedProps?.model;
      if (model?.label === name && ['string', 'number'].includes(typeof model.value)) {
        return [name, String(model.value)];
      }
    }
    return [name];
  };
  const scan = () => {
    const hidden = new Set();
    for (const label of document.querySelectorAll(selector)) {
      const row = label.closest('button, [role^="menuitem"], [role="option"]') || label;
      const values = modelIdentity(label);
      if (patterns.some(pattern => values.some(value => pattern.test(value)))) hidden.add(row);
    }
    for (const row of document.querySelectorAll(`[${marker}]`)) {
      if (!hidden.has(row)) row.removeAttribute(marker);
    }
    for (const row of hidden) row.setAttribute(marker, '');
  };
  const observer = new MutationObserver(records => {
    const includesMenu = node => node instanceof Element &&
      (node.matches('[data-testid="model-selector-panel"]') || node.querySelector('[data-testid="model-selector-panel"]'));
    if (records.some(record => record.target.closest?.('[data-testid="model-selector-panel"]') ||
        [...record.addedNodes].some(includesMenu))) scan();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['data-model-label', 'data-model-base'],
  });
  window[key] = observer;
  scan();
  return true;
})()
