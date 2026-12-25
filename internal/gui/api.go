package gui

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"path"
	"runtime"
	"strconv"
	"sync"

	"deck/internal/settings"
)

//go:embed all:assets
var assets embed.FS

func staticFS() fs.FS {
	sub, err := fs.Sub(assets, "assets")
	if err != nil {
		panic(err)
	}
	return sub
}

// JobResult mirrors the original JobResult shape.
type JobResult struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

// BootstrapResponse is the initial state payload.
type BootstrapResponse struct {
	Preferences      settings.Preferences `json:"preferences"`
	Platform         string               `json:"platform"`
	Version          string               `json:"version"`
	WindowMaximized  bool                 `json:"windowMaximized"`
	OpenAtLogin      bool                 `json:"openAtLogin"`
	StartupAvailable bool                 `json:"startupAvailable"`
	ConfigWarning    string               `json:"configWarning,omitempty"`
	Desktop          bool                 `json:"desktop"`
}

func writeJSON(rw http.ResponseWriter, status int, value any) {
	rw.Header().Set("Content-Type", "application/json; charset=utf-8")
	rw.WriteHeader(status)
	encoder := json.NewEncoder(rw)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
}

func writeError(rw http.ResponseWriter, err error) {
	writeJSON(rw, http.StatusBadRequest, map[string]string{"error": err.Error()})
}

func writeResult(rw http.ResponseWriter, value any, err error) {
	if err != nil {
		writeError(rw, err)
		return
	}
	writeJSON(rw, http.StatusOK, value)
}

func decodeBody(r *http.Request, target any) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, 8*1024*1024))
	if err != nil {
		return fmt.Errorf("读取参数无效")
	}
	if len(body) == 0 {
		return fmt.Errorf("读取参数无效")
	}
	if err := json.Unmarshal(body, target); err != nil {
		return fmt.Errorf("读取参数无效")
	}
	return nil
}

// Handler 同时提供内嵌资源与 JSON API。
func (h *Host) Handler() http.Handler {
	mux := http.NewServeMux()
	// Windows 首次调用 mime.TypeByExtension 会遍历注册表。内嵌资源类型已知，
	// 直接指定响应头，仍由标准文件服务处理路径、Range 和错误响应。
	files := http.FileServerFS(staticFS())
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		switch path.Ext(r.URL.Path) {
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".css":
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		case ".png":
			w.Header().Set("Content-Type", "image/png")
		case ".svg":
			w.Header().Set("Content-Type", "image/svg+xml")
		case ".html", "":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
		}
		files.ServeHTTP(w, r)
	})

	h.registerWindow(mux)
	h.registerSettings(mux)
	h.registerApplications(mux)
	h.registerHarness(mux)
	h.registerUsage(mux)
	return mux
}

func (h *Host) registerWindow(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/bootstrap", func(rw http.ResponseWriter, r *http.Request) {
		prefs := h.store.Prefs()
		writeJSON(rw, http.StatusOK, BootstrapResponse{
			Preferences:      prefs,
			Platform:         runtime.GOOS,
			Version:          h.version,
			WindowMaximized:  h.window.IsMaximized(),
			OpenAtLogin:      h.startup.Enabled(),
			StartupAvailable: h.startup.Available(),
			ConfigWarning:    h.store.Warning(),
			Desktop:          !h.isWeb,
		})
	})
	mux.HandleFunc("POST /api/window", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Action string `json:"action"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		switch body.Action {
		case "minimize":
			h.window.Minimize()
		case "maximize":
			h.window.ToggleMaximize()
		case "close":
			h.window.Close()
		default:
			writeError(rw, fmt.Errorf("操作无效"))
			return
		}
		writeJSON(rw, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /api/window/state", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, map[string]bool{"maximized": h.window.IsMaximized()})
	})
	mux.HandleFunc("GET /api/notices", func(rw http.ResponseWriter, r *http.Request) {
		since, _ := strconv.Atoi(r.URL.Query().Get("since"))
		h.noticeMu.Lock()
		cursor := len(h.notices)
		since = max(0, min(since, cursor))
		notices := h.notices[since:cursor:cursor]
		h.noticeMu.Unlock()
		writeJSON(rw, http.StatusOK, map[string]any{"notices": notices, "cursor": cursor})
	})
}

// 同一时间窗口内，多个页面和注入守护可共用正在执行的查询。
// 查询结束立即释放结果，手动刷新仍会读到新的登录信息和用量。
func sharedUsage[T any](load func() T) func() T {
	var mu sync.Mutex
	var current func() T
	return func() T {
		mu.Lock()
		if current == nil {
			current = sync.OnceValue(func() T {
				defer func() {
					mu.Lock()
					current = nil
					mu.Unlock()
				}()
				return load()
			})
		}
		read := current
		mu.Unlock()
		return read()
	}
}

var (
	codexUsage       = sharedUsage(loadCodexUsage)
	workbuddyUsage   = sharedUsage(loadWorkbuddyCredits)
	droidLimits      = sharedUsage(loadDroidUsage)
	antigravityUsage = sharedUsage(loadAntigravityUsage)
)

func (h *Host) registerUsage(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/usage/codex", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, codexUsage())
	})
	mux.HandleFunc("GET /api/usage/workbuddy", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, workbuddyUsage())
	})
	mux.HandleFunc("GET /api/usage/droid", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, droidLimits())
	})
	mux.HandleFunc("GET /api/usage/antigravity", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, antigravityUsage())
	})
}
