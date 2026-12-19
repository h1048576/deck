(() => {
  if (location.protocol !== 'app:' || location.hostname !== 'localhost' || !document.body) {
    throw new Error('请在 Claude Desktop 内容页面的开发者工具中执行推理等级脚本。');
  }
  const key = '__deckClaudeEffort';
  window[key]?.dispose();
  const selector = '[data-testid="effort-menu-trigger"],[data-testid^="effort-option-"]';
  const lastModels = new Map();
  // Claude 打开模型菜单时才构建等级选项。子菜单尚未展开时，选项仍在 React 的 children 中。
  const optionsOf = (children, result = []) => {
    for (const child of Array.isArray(children) ? children : [children]) {
      const props = child?.props;
      if (!props) continue;
      if (props.option?.id && typeof props.onSelect === 'function' && 'isSelected' in props) result.push(props);
      else if (props.children) optionsOf(props.children, result);
    }
    return result;
  };
  const scan = async () => {
    for (const el of document.querySelectorAll(selector)) {
      if (!el.getClientRects().length) continue;
      let fiber = el[Object.keys(el).find(k => k.startsWith('__reactFiber'))];
      let root = fiber;
      while (root?.return) root = root.return;
      if (root?.stateNode?.current && root.stateNode.current !== root) fiber = fiber?.alternate;
      let options;
      for (; fiber; fiber = fiber.return) {
        const p = fiber.memoizedProps;
        if (!p) continue;
        if (!options?.length && p.children) options = optionsOf(p.children);
        if (!p.currentModel || !('effortOverride' in p)) continue;
        const scope = p.conversationUuid || location.pathname;
        if (!options?.length || lastModels.get(scope) === p.currentModel) break;
        const target = deckPreferredEffort(p.currentModel, options.filter(o => !o.option.disabled).map(o => o.option.id));
        const choice = options.find(o => o.option.id === target);
        if (!choice) break;
        lastModels.set(scope, p.currentModel);
        if (!choice.isSelected) await choice.onSelect(target);
        break;
      }
    }
  };
  let frame;
  const schedule = () => {
    frame ??= requestAnimationFrame(() => {
      frame = null;
      scan().catch(error => console.warn('[Deck] 设置推理等级失败', error));
    });
  };
  const observer = new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && (n.matches(selector) || n.querySelector(selector))))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window[key] = { dispose() { observer.disconnect(); cancelAnimationFrame(frame); } };
  schedule();
  return true;
})()
