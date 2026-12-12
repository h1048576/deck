function installComposerUsage(app) {
  const key = '__deckComposerUsage';
  if (window[key]) {
    window[key].schedule();
    return true;
  }
  if (app !== 'droid') return true;

  const selector = '[data-testid="chat-composer-wrapper"] [data-lesson-anchor="model-selector"]';
  const icon = '<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><path d="M3 13a6.6 6.6 0 1 1 10 0M8 9l3.5-4"/><circle cx="8" cy="9" r="1.1"/></svg>';
  const style = document.createElement('style');
  style.textContent = `
    .deck-composer-usage {
      display:inline-flex; align-items:center; flex:0 0 auto; gap:4px; min-height:24px;
      padding:0 6px; border:0; border-radius:6px; background:transparent; cursor:pointer;
      font:inherit; white-space:nowrap; font-variant-numeric:tabular-nums;
      color:var(--secondary-foreground, var(--core-v2-text-secondary, #999));
    }
    .deck-composer-usage:hover, .deck-composer-usage[aria-expanded="true"] {
      background:var(--secondary, color-mix(in srgb, currentColor 10%, transparent));
    }
    .deck-composer-usage:focus-visible { outline:1px solid currentColor; outline-offset:-1px; }
    .deck-composer-usage svg, .deck-composer-usage-heading svg { width:16px; height:16px; flex:none; }
    .deck-composer-usage-panel {
      position:fixed; inset:auto; margin:0; box-sizing:border-box; width:max-content;
      min-width:min(248px, calc(100vw - 16px)); max-width:calc(100vw - 16px);
      max-height:min(60vh, calc(100vh - 16px)); overflow:auto; padding:12px;
      border:1px solid var(--border, color-mix(in srgb, currentColor 22%, transparent));
      border-radius:12px; background:var(--popover, var(--background, var(--core-v2-bg-surface, Canvas)));
      color:var(--popover-foreground, var(--foreground, var(--core-v2-text-primary, CanvasText)));
      box-shadow:0 8px 28px #0004;
    }
    .deck-composer-usage-heading { display:flex; align-items:center; gap:7px; margin-bottom:8px; }
    .deck-composer-usage-details { display:grid; grid-template-columns:minmax(0, 1fr) auto auto; column-gap:8px; row-gap:8px; padding:4px 0 4px 23px; align-items:baseline; }
    .deck-composer-usage-details.is-grouped { grid-template-columns:auto auto minmax(0, 1fr) auto; }
    .deck-composer-usage-row { display:contents; }
    .deck-composer-usage-group, .deck-composer-usage-period { white-space:nowrap; }
    .deck-composer-usage-single { grid-column:1 / 3; }
    .deck-composer-usage-percent, .deck-composer-usage-reset { opacity:.7; white-space:nowrap; font-variant-numeric:tabular-nums; justify-self:end; }
    .deck-composer-usage-percent { margin-left:4px; }
    .deck-composer-usage-details.is-grouped .deck-composer-usage-percent { margin-left:12px; }
  `;
  (document.head || document.documentElement).append(style);
  const panel = document.createElement('div');
  panel.id = 'deck-composer-usage-panel';
  panel.className = 'deck-composer-usage-panel no-focus-agent-input';
  panel.setAttribute('popover', 'auto');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '剩余用量');
  panel.innerHTML = `<div class="deck-composer-usage-heading">${icon}<span>剩余用量</span></div>`;
  const details = document.createElement('div');
  panel.append(details);
  document.documentElement.append(panel);

  const controls = new Map();
  let active = null;
  let report = null;
  let frame = 0;
  const remaining = item => Number.isFinite(item?.used) ? Math.round(Math.max(0, Math.min(100, 100 - item.used))) : null;
  const percent = value => value === null ? '--%' : `${value}%`;
  const labels = { '5h': '5 小时', '7d': '1 周', '1m': '月度' };
  const resetLabel = value => {
    if (!value || value === '-' || value === '—') return '—';
    const date = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{2}:\d{2})/.exec(value);
    if (!date) return value;
    const [, , month, day, time] = date;
    return `${+month}月${+day}日 ${time}`;
  };

  const renderButton = ({ button, value }) => {
    const items = report?.items || [];
    const amounts = items.map(item => percent(remaining(item)));
    const summary = amounts.join('|') || '--%';
    if (value.textContent !== summary) value.textContent = summary;
    const description = items.map((item, i) => `${labels[item.label] || item.label} ${amounts[i]}`).join('，');
    const label = description ? `剩余用量：${description}` : '剩余用量';
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  };

  const position = () => {
    if (!active || !panel.matches(':popover-open')) return;
    const rect = active.button.getBoundingClientRect();
    if (!active.button.isConnected || rect.width === 0) {
      panel.hidePopover();
      return;
    }
    panel.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8))}px`;
    const above = rect.top - panel.offsetHeight - 8;
    panel.style.top = `${above >= 8 ? above : Math.max(8, Math.min(rect.bottom + 8, innerHeight - panel.offsetHeight - 8))}px`;
  };

  const renderPanel = () => {
    const items = report?.items || [];
    details.replaceChildren();
    if (!items.length) {
      details.className = '';
      details.textContent = !report ? '正在查询用量…' : report.error || '暂无用量数据';
      position();
      return;
    }
    const resolvedItems = items.map(item => ({ item, text: labels[item.label] || item.label || '' }));
    const hasGroup = resolvedItems.some(({ text }) => text.includes(' · '));
    details.className = hasGroup ? 'deck-composer-usage-details is-grouped' : 'deck-composer-usage-details';
    for (const { item, text } of resolvedItems) {
      const row = document.createElement('div');
      row.className = 'deck-composer-usage-row';
      const sepIndex = hasGroup ? text.indexOf(' · ') : -1;
      if (sepIndex >= 0) {
        const group = document.createElement('span');
        group.className = 'deck-composer-usage-group';
        group.textContent = text.slice(0, sepIndex);
        const period = document.createElement('span');
        period.className = 'deck-composer-usage-period';
        period.textContent = text.slice(sepIndex + 1);
        row.append(group, period);
      } else {
        const name = document.createElement('span');
        if (hasGroup) name.className = 'deck-composer-usage-single';
        name.textContent = text;
        row.append(name);
      }
      const pct = document.createElement('span');
      pct.className = 'deck-composer-usage-percent';
      pct.textContent = percent(remaining(item));
      const reset = document.createElement('span');
      reset.className = 'deck-composer-usage-reset';
      reset.textContent = resetLabel(item.reset);
      const resetTitle = item.reset && item.reset !== '-' ? `重置时间：${item.reset}` : '重置时间未知';
      pct.title = resetTitle;
      reset.title = resetTitle;
      row.append(pct, reset);
      details.append(row);
    }
    position();
  };
  const update = data => {
    report = data;
    controls.forEach(renderButton);
    if (active) renderPanel();
  };

  panel.addEventListener('toggle', () => {
    if (active && !panel.matches(':popover-open')) {
      active.button.setAttribute('aria-expanded', 'false');
      active = null;
    }
  });
  const scan = () => {
    const anchors = new Set(document.querySelectorAll(selector));
    for (const [anchor, control] of controls) {
      if (anchors.has(anchor)) continue;
      control.button.remove();
      controls.delete(anchor);
      if (active === control && panel.matches(':popover-open')) panel.hidePopover();
    }
    for (const anchor of anchors) {
      let control = controls.get(anchor);
      if (!control) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'deck-composer-usage no-focus-agent-input';
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-controls', panel.id);
        button.innerHTML = icon;
        const value = document.createElement('span');
        button.append(value);
        control = { button, value };
        controls.set(anchor, control);
        renderButton(control);
        button.addEventListener('click', () => {
          if (active === control && panel.matches(':popover-open')) {
            panel.hidePopover();
            return;
          }
          active?.button.setAttribute('aria-expanded', 'false');
          active = control;
          renderPanel();
          if (!panel.matches(':popover-open')) panel.showPopover();
          button.setAttribute('aria-expanded', 'true');
          position();
        });
      }
      if (anchor.previousElementSibling !== control.button) anchor.before(control.button);
    }
  };
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      scan();
    });
  };
  const wrapper = '[data-testid="chat-composer-wrapper"]';
  const touchesComposer = node => node.nodeType === 1 &&
    (node.matches(wrapper) || node.querySelector(wrapper));
  const observer = new MutationObserver(records => {
    if (!frame && records.some(record => record.target.closest?.(wrapper) ||
        Array.prototype.some.call(record.addedNodes, touchesComposer) ||
        Array.prototype.some.call(record.removedNodes, touchesComposer))) schedule();
  });
  observer.observe(document.documentElement, { childList:true, subtree:true });
  window.addEventListener('resize', position);
  document.addEventListener('scroll', position, true);
  window.__deckDroidUsage = {
    key: '',
    update(data, version) {
      this.key = version;
      update(data);
      return true;
    },
  };
  window[key] = { schedule };
  scan();
  return true;
}
