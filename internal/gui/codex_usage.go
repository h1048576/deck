package gui

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io/fs"
	"iter"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const codexUsageURL = "https://chatgpt.com/backend-api/wham/usage"

var codexHTTPClient = &http.Client{Timeout: 10 * time.Second}

type modelUsageItem struct {
	Label string   `json:"label"`
	Used  *float64 `json:"used"`
	Reset string   `json:"reset"`
}

type modelUsage struct {
	Items []modelUsageItem `json:"items"`
	Error string           `json:"error"`
}

type codexAuth struct {
	AccessToken string
	AccountID   string
}

func codexHome() (string, error) {
	if dir := strings.TrimSpace(os.Getenv("CODEX_HOME")); dir != "" {
		return dir, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".codex"), nil
}

// readCodexAuth 只读取 Codex 的 ChatGPT 登录凭据，不刷新也不写回，避免与 Codex 自身的令牌轮换冲突。
func readCodexAuth(home string) (codexAuth, string) {
	data, err := os.ReadFile(filepath.Join(home, "auth.json"))
	if err != nil {
		return codexAuth{}, "未找到 Codex 登录信息，请先登录 Codex"
	}
	var file struct {
		Tokens struct {
			AccessToken string `json:"access_token"`
			AccountID   string `json:"account_id"`
		} `json:"tokens"`
	}
	if json.Unmarshal(data, &file) != nil || strings.TrimSpace(file.Tokens.AccessToken) == "" {
		return codexAuth{}, "Codex 未使用 ChatGPT 账号登录，无法查询用量"
	}
	auth := codexAuth{AccessToken: file.Tokens.AccessToken, AccountID: file.Tokens.AccountID}
	if jwtExpired(auth.AccessToken) {
		return codexAuth{}, "Codex 登录已过期，请打开一次 Codex 后刷新"
	}
	return auth, ""
}

func jwtExpired(token string) bool {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return false
	}
	payload, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(parts[1], "="))
	if err != nil {
		return false
	}
	var claims struct {
		Exp int64 `json:"exp"`
	}
	if json.Unmarshal(payload, &claims) != nil || claims.Exp == 0 {
		return false
	}
	return time.Now().Unix() >= claims.Exp
}

type codexWindow struct {
	UsedPercent   *float64 `json:"used_percent"`
	WindowSeconds int64    `json:"limit_window_seconds"`
	ResetAt       int64    `json:"reset_at"`
}

func codexWindowLabel(seconds int64, index int) string {
	switch {
	case seconds <= 0 && index == 0:
		return "主要周期"
	case seconds <= 0:
		return "次要周期"
	case seconds%604800 == 0:
		return fmt.Sprintf("%d 周", seconds/604800)
	case seconds%86400 == 0:
		return fmt.Sprintf("%d 天", seconds/86400)
	case seconds%3600 == 0:
		return fmt.Sprintf("%d 小时", seconds/3600)
	}
	return fmt.Sprintf("%d 分钟", int64(math.Round(float64(seconds)/60)))
}

func codexUsageItems(windows []*codexWindow, suffix string) []modelUsageItem {
	items := []modelUsageItem{}
	for index, window := range windows {
		if window == nil {
			continue
		}
		item := modelUsageItem{Label: codexWindowLabel(window.WindowSeconds, index) + suffix, Reset: "—"}
		if window.UsedPercent != nil {
			used := math.Round(*window.UsedPercent)
			item.Used = &used
		}
		if window.ResetAt > 0 {
			item.Reset = time.Unix(window.ResetAt, 0).Format("2006/01/02 15:04:05")
		}
		items = append(items, item)
	}
	return items
}

func fetchCodexUsage(auth codexAuth) ([]modelUsageItem, string) {
	request, err := http.NewRequest(http.MethodGet, codexUsageURL, nil)
	if err != nil {
		return nil, "Codex 用量查询失败"
	}
	request.Header.Set("Authorization", "Bearer "+auth.AccessToken)
	request.Header.Set("User-Agent", "codex-cli")
	if auth.AccountID != "" {
		request.Header.Set("chatgpt-account-id", auth.AccountID)
	}
	response, err := codexHTTPClient.Do(request)
	if err != nil {
		return nil, "Codex 用量查询失败，请检查网络"
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return nil, "Codex 登录已失效，请打开一次 Codex 后刷新"
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Sprintf("Codex 用量查询失败（HTTP %d）", response.StatusCode)
	}
	var data struct {
		RateLimit *struct {
			Primary   *codexWindow `json:"primary_window"`
			Secondary *codexWindow `json:"secondary_window"`
		} `json:"rate_limit"`
	}
	if err := json.NewDecoder(response.Body).Decode(&data); err != nil || data.RateLimit == nil {
		return nil, "当前 Codex 账号暂无用量数据，请检查登录状态或账号类型"
	}
	items := codexUsageItems([]*codexWindow{data.RateLimit.Primary, data.RateLimit.Secondary}, "")
	if len(items) == 0 {
		return nil, "当前 Codex 账号暂无用量数据"
	}
	return items, ""
}

// readCodexSessionUsage 读取 Codex 写入会话日志的最近一次额度，不需要联网，但只反映最后一次对话时的状态。
func readCodexSessionUsage(home string) []modelUsageItem {
	type logFile struct {
		path string
		time time.Time
	}
	// 仅保留最近五条，旧会话即使跨目录继续写入也参与比较。
	var files [5]logFile
	count := 0
	_ = filepath.WalkDir(filepath.Join(home, "sessions"), func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasPrefix(entry.Name(), "rollout-") || !strings.HasSuffix(entry.Name(), ".jsonl") {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return nil
		}
		modified := info.ModTime()
		pos := count
		for pos > 0 && modified.After(files[pos-1].time) {
			pos--
		}
		if pos < len(files) {
			count = min(count+1, len(files))
			copy(files[pos+1:count], files[pos:count-1])
			files[pos] = logFile{path, modified}
		}
		return nil
	})
	type limitWindow struct {
		UsedPercent   *float64 `json:"used_percent"`
		WindowMinutes int64    `json:"window_minutes"`
		ResetsAt      int64    `json:"resets_at"`
	}
	for _, file := range files[:count] {
		for line := range tailLines(file.path, 2<<20) {
			if !bytes.Contains(line, []byte(`"rate_limits"`)) {
				continue
			}
			var entry struct {
				Payload struct {
					RateLimits *struct {
						Primary   *limitWindow `json:"primary"`
						Secondary *limitWindow `json:"secondary"`
					} `json:"rate_limits"`
				} `json:"payload"`
			}
			if json.Unmarshal(line, &entry) != nil || entry.Payload.RateLimits == nil {
				continue
			}
			now := time.Now().Unix()
			windows := make([]*codexWindow, 0, 2)
			for _, source := range []*limitWindow{entry.Payload.RateLimits.Primary, entry.Payload.RateLimits.Secondary} {
				if source == nil {
					windows = append(windows, nil)
					continue
				}
				window := &codexWindow{UsedPercent: source.UsedPercent, WindowSeconds: source.WindowMinutes * 60, ResetAt: source.ResetsAt}
				// 记录中的周期已过期，说明之后没有新用量，当前周期从 0 开始。
				if source.ResetsAt > 0 && source.ResetsAt <= now {
					zero := 0.0
					window.UsedPercent, window.ResetAt = &zero, 0
				}
				windows = append(windows, window)
			}
			if items := codexUsageItems(windows, "（会话记录）"); len(items) > 0 {
				return items
			}
		}
	}
	return nil
}

// tailLines 逆向按块读取，命中后立即停止。跨块的行保留到下一轮，行切片只在本次迭代有效。
func tailLines(path string, limit int64) iter.Seq[[]byte] {
	return func(yield func([]byte) bool) {
		file, err := os.Open(path)
		if err != nil {
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil {
			return
		}
		end := info.Size()
		start := max(0, end-limit)
		const block = 32 << 10
		buf := make([]byte, min(block, end-start))
		// 未读完的行放在缓冲区末尾，前面预留空间读取上一块。
		left := len(buf)
		for end > start {
			size := int(min(block, end-start))
			if left < size {
				grown := make([]byte, min(int64(len(buf)*2), limit))
				copy(grown[len(grown)-len(buf):], buf)
				left += len(grown) - len(buf)
				buf = grown
			}
			end -= int64(size)
			if _, err := file.ReadAt(buf[left-size:left], end); err != nil {
				return
			}
			begin := left - size
			lineEnd := len(buf)
			for {
				i := bytes.LastIndexByte(buf[begin:left], '\n')
				if i < 0 {
					break
				}
				left = begin + i
				if !yield(buf[left+1 : lineEnd]) {
					return
				}
				lineEnd = left
			}
			left = len(buf) - (lineEnd - begin)
			copy(buf[left:], buf[begin:lineEnd])
		}
		if start == 0 {
			yield(buf[left:])
		}
	}
}

func loadCodexUsage() modelUsage {
	home, err := codexHome()
	if err != nil {
		return modelUsage{Items: []modelUsageItem{}, Error: "无法定位 Codex 配置目录"}
	}
	auth, message := readCodexAuth(home)
	if message == "" {
		var items []modelUsageItem
		if items, message = fetchCodexUsage(auth); message == "" {
			return modelUsage{Items: items}
		}
	}
	if items := readCodexSessionUsage(home); len(items) > 0 {
		return modelUsage{Items: items}
	}
	return modelUsage{Items: []modelUsageItem{}, Error: message}
}
