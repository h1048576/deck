// 只返回应用实际提供的等级 ID，保留各个客户端的拼写。
function deckPreferredEffort(model, levels) {
  if (!levels?.length) return;
  const preferHigh = /(?:^|[^a-z0-9])(?:opus|astra|neon)(?:$|[^a-z0-9])/i.test(model);
  const priority = preferHigh ? ['high', 'xhigh', 'max'] : ['xhigh', 'high', 'max'];
  for (const rank of priority) {
    const id = levels.find(level => typeof level === 'string' &&
      level.toLowerCase().replace(/^(?:extra|x)[ _-]?high$/, 'xhigh') === rank);
    if (id) return id;
  }
}
