package gui

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"deck/internal/appdir"
	"deck/internal/harnesscfg"
	"deck/internal/settings"
)

// Window 隔离原生窗口能力，浏览器预览和 CLI 无需加载桌面框架。
type Window interface {
	Minimize()
	ToggleMaximize()
	Close()
	IsMaximized() bool
	ChooseExecutable(title string) (string, error)
	ApplyTheme(theme string)
	Notify()
	NotifyBatch(requestID int, progress BatchProgress)
}

// Host 为桌面窗口和浏览器预览提供同一套应用服务。
type Host struct {
	mu       sync.Mutex
	busy     bool
	isWeb    bool
	version  string
	store    *settings.Store
	apps     *ApplicationManager
	harness  *harnesscfg.HarnessManager
	models   *harnesscfg.ModelsManager
	mcps     *harnesscfg.McpsManager
	startup  *StartupManager
	window   Window
	notices  []JobResult
	noticeMu sync.Mutex
	// terminalMu 让终端字体按顺序写入，不占用应用操作的忙碌状态。
	terminalMu sync.Mutex
}

// 应用操作与配置写入互斥，窗口关闭时也会检查该状态。
func (h *Host) beginOperation(message string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.busy {
		return fmt.Errorf("%s", message)
	}
	h.busy = true
	return nil
}

func (h *Host) endOperation() {
	h.mu.Lock()
	h.busy = false
	h.mu.Unlock()
}

func (h *Host) IsBusy() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.busy
}

func (h *Host) pushNotice(result JobResult) {
	h.noticeMu.Lock()
	h.notices = append(h.notices, result)
	h.noticeMu.Unlock()
	h.window.Notify()
}

// NewHost 只在桌面模式下同步系统启动项。
func NewHost(version string, window Window) (*Host, error) {
	if err := appdir.MigrateLegacyConfig(); err != nil {
		return nil, err
	}
	scripts := appdir.ScriptsDir()
	home, err := os.UserHomeDir()
	if err != nil {
		home = "."
	}
	h := &Host{
		version: version,
		isWeb:   window == nil,
		window:  window,
		store:   settings.NewStore(appdir.Config()),
		apps:    NewApplicationManager(scripts),
		harness: harnesscfg.NewHarnessManager(home, moveToTrash),
		models:  harnesscfg.NewModelsManager(home, appdir.ModelBackups()),
		mcps:    harnesscfg.NewMcpsManager(home, appdir.McpBackups(), map[string]string{}),
		startup: NewStartupManager(),
	}
	h.store.Load()
	if h.isWeb {
		h.window = browserWindow{}
	} else if enabled := h.store.Prefs().OpenAtLogin; enabled != nil && h.startup.Enabled() != *enabled {
		if _, err := h.startup.Set(*enabled); err != nil {
			h.pushNotice(JobResult{Success: false, Message: err.Error()})
		}
	}
	return h, nil
}

func (h *Host) Theme() string { return h.store.Prefs().Theme }

// PrepareClose 在前端保存后再次抢占操作锁，避免销毁窗口时启动新任务。
func (h *Host) PrepareClose() error {
	if err := h.beginOperation("请等待当前操作完成后再关闭窗口。"); err != nil {
		return err
	}
	if h.store.IsSaving() {
		if err := h.store.Flush(); err != nil {
			h.endOperation()
			return err
		}
	}
	return nil
}

func (h *Host) Close() {
	if err := h.store.Flush(); err != nil {
		log.Printf("%s: %+v", appdir.Name, err)
	}
	h.apps.Close()
}

func Serve(version, addr string) error {
	h, err := NewHost(version, nil)
	if err != nil {
		return err
	}
	defer h.Close()
	server := &http.Server{
		Addr:              addr,
		Handler:           h.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("%s: serving UI at http://%s", appdir.Name, addr)
	return server.ListenAndServe()
}

type browserWindow struct{}

func (browserWindow) Minimize()         {}
func (browserWindow) ToggleMaximize()   {}
func (browserWindow) Close()            {}
func (browserWindow) IsMaximized() bool { return false }
func (browserWindow) ChooseExecutable(string) (string, error) {
	return "", fmt.Errorf("桌面连接未启用")
}
func (browserWindow) ApplyTheme(string)              {}
func (browserWindow) Notify()                        {}
func (browserWindow) NotifyBatch(int, BatchProgress) {}
