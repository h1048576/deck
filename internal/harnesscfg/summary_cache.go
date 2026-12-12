package harnesscfg

import (
	"crypto/sha256"
	"sync"
)

// 每个配置源只保留最近一次列表摘要，不缓存原文或可变语法树。
// 调用方每次重新读取并校验内容，返回给界面前复制摘要中的切片。
type summaryCache[T any] struct {
	mu      sync.Mutex
	entries map[string]summaryEntry[T]
}

type summaryEntry[T any] struct {
	key   summaryKey
	value T
}

type summaryKey struct {
	path    string
	content [sha256.Size]byte
	web     [sha256.Size]byte // DSH 还需要验证 web 配置
}

func newSummaryKey(path string, text []byte) summaryKey {
	return summaryKey{path: path, content: sha256.Sum256(text)}
}

func (c *summaryCache[T]) get(id string, key summaryKey) (T, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[id]
	return entry.value, ok && entry.key == key
}

func (c *summaryCache[T]) put(id string, key summaryKey, value T) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = make(map[string]summaryEntry[T])
	}
	c.entries[id] = summaryEntry[T]{key: key, value: value}
}
