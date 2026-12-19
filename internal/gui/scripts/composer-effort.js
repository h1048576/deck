(() => {
  const app = __DECK_EFFORT_APP__;
  const key = '__deckComposerEffort';
  if (window[key]?.version === 2) {
    window[key].scan();
    return true;
  }
  window[key]?.dispose();
  const selectors = {
    paseo: '[data-testid="agent-thinking-selector"],[data-testid="agent-controls-thinking"]',
    zcode: '[data-testid="chat-thought-level-select-trigger"]',
    droid: '[data-lesson-anchor="model-selector"],[data-testid="model-reasoning-toggle"]',
    workbuddy: '.cr-model-selector__trigger,button[class*="_trigger_"]:has([class*="_triggerLabel_"])',
  };
  const selector = selectors[app];
  const observed = selector + (app === 'paseo' ? ',[data-testid="combined-model-selector"]'
    : app === 'zcode' ? ',[data-testid="v4-model-config"]' : '');
  const propsOf = element => {
    let fiber = element[Object.keys(element).find(k => k.startsWith('__reactFiber'))];
    let root = fiber;
    while (root?.return) root = root.return;
    if (root?.stateNode?.current && root.stateNode.current !== root) fiber = fiber?.alternate;
    const chain = [];
    for (; fiber; fiber = fiber.return) {
      if (fiber.memoizedProps) chain.push(fiber.memoizedProps);
    }
    return chain;
  };
  const readers = {
    paseo(element, chain) {
      const p = chain.find(p => Array.isArray(p.thinkingOptions) && p.selectedModelId &&
        typeof p.onSelectThinkingOption === 'function');
      if (!p || p.disabled || p.isModelLoading) return;
      const model = p.modelOptions?.find(m => m.id === p.selectedModelId);
      const draft = chain.find(p => p.draftId)?.draftId || chain.find(p => p.agentId)?.agentId;
      return {
        scope: draft, provider: p.provider, model: p.selectedModelId, name: model?.label,
        levels: p.thinkingOptions.filter(o => !o.disabled).map(o => o.id),
        current: p.selectedThinkingOptionId, select: p.onSelectThinkingOption,
      };
    },
    zcode(element, chain) {
      const p = chain.find(p => p.option?.type === 'select' && typeof p.onValueChange === 'function');
      const session = element.closest('[data-session-id]');
      const data = session?.querySelector('[data-testid="v4-model-config"][data-source="composer"]')?.dataset;
      if (!p || p.disabled || !data?.model) return;
      return {
        scope: session.dataset.sessionId, provider: data.provider, model: data.model,
        levels: p.option.options?.filter(o => !o.disabled).map(o => o.value),
        current: p.option.currentValue, select: p.onValueChange,
      };
    },
    droid(element, chain) {
      const p = chain.find(p => Array.isArray(p.availableModels) && typeof p.onUpdateSettings === 'function');
      if (!p || p.disabled || p.disabledReason != null || p.isLoading || p.isStale) return;
      const spec = p.currentInteractionMode === 'spec';
      const id = (spec && p.currentSpecModeModelId) || p.currentModelId;
      const model = p.availableModels.find(m => m.id === id);
      if (!model || model.disabled) return;
      const effort = chain.find(item => item.currentModelId === id && item.effort?.onValueChange)?.effort;
      if (effort?.disabled) return;
      return {
        scope: chain.find(p => p.sessionId)?.sessionId, provider: spec ? 'spec' : 'normal',
        model: id, name: model.displayName, levels: effort?.efforts || model.supportedReasoningEfforts,
        current: effort?.value ?? (spec ? p.currentSpecModeReasoningEffort : null) ?? p.currentReasoningEffort,
        select: effort?.onValueChange || (value => p.onUpdateSettings(
          spec ? { specModeReasoningEffort: value } : { reasoningEffort: value },
          { method: 'pointer', triggerSource: 'toolbar' })),
      };
    },
    workbuddy(element, chain) {
      // 两版输入框分别通过 modelSelector 和 PopoverContent 的回调提交推理等级。
      const legacy = chain.find(p => p.modelSelector?.selectedId && p.modelSelector.onChange)?.modelSelector;
      const menu = chain.find(p => p.children?.props?.onEffortChange)?.children.props;
      const p = legacy || menu?.provider;
      if (!p || p.loading || p.disabledTooltip || p.pendingDisplayModelId || p.isAutoMode) return;
      const models = [...(p.options || []), ...(p.groupMenuItems || []).flatMap(group => group.models)];
      const label = element.querySelector('.cr-model-selector__trigger-label')?.textContent.trim();
      const model = legacy ? models.find(m => m.id === legacy.selectedId) : models.find(m => m.name === label);
      if (!model?.supportsReasoning || model.disabled || model.busyLevel === 'unavailable') return;
      return {
        scope: chain.find(p => p.conversationId)?.conversationId, model: model.id, name: model.name,
        levels: model.supportedEfforts, current: p.selectedReasoningEffort ?? model.reasoningEffort,
        select: value => legacy ? legacy.onChange(model.id, true, value) : menu.onEffortChange(model.id, value),
      };
    },
  };
  // 记录每个输入框的会话和模型，同一模型上手动调整等级后不再写入。
  const applied = new WeakMap();
  let frame;
  const apply = async (state, level) => {
    try {
      await state.select(level);
    } catch (error) {
      console.warn('[Deck] 设置推理等级失败', error);
    }
  };
  const scan = () => {
    frame = null;
    for (const element of document.querySelectorAll(selector)) {
      if (!element.getClientRects().length || element.matches(':disabled,[aria-disabled="true"]')) continue;
      if (app === 'droid' && element.parentElement?.closest('[data-lesson-anchor="model-selector"]')) continue;
      const state = readers[app](element, propsOf(element));
      if (!state?.model) continue;
      const id = JSON.stringify([state.scope, state.provider, state.model]);
      if (applied.get(element) === id) continue;
      const level = deckPreferredEffort(`${state.model} ${state.name || ''}`, state.levels);
      if (!level) {
        applied.delete(element);
        continue;
      }
      applied.set(element, id);
      if (state.current !== level) void apply(state, level);
    }
  };
  const schedule = () => { frame ??= requestAnimationFrame(scan); };
  const observer = new MutationObserver(records => {
    if (frame != null) return;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target?.closest(observed) || [...record.addedNodes].some(node =>
        node.nodeType === 1 && (node.matches(observed) || node.querySelector(observed)))) {
        schedule();
        return;
      }
    }
  });
  observer.observe(document.documentElement, { subtree: true, characterData: true, childList: true,
    attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'aria-label', 'data-model', 'data-provider', 'data-thought-levels'] });
  window[key] = { version: 2, scan: schedule, dispose() { observer.disconnect(); cancelAnimationFrame(frame); } };
  schedule();
  return true;
})()
