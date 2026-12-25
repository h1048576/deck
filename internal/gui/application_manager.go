package gui

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"sync"
	"time"

	"deck/internal/settings"
)

// ApplicationManager 向命令行提供与应用菜单相同的操作，不创建桌面窗口。
type ApplicationManager struct {
	rt    *applicationRuntime
	batch *BatchRunner
}

// ApplicationStatus 是应用安装和运行状态的快照。
type ApplicationStatus struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Installed bool   `json:"installed"`
	Running   bool   `json:"running"`
	Path      string `json:"path,omitempty"`
	Version   string `json:"version,omitempty"`
	Error     string `json:"error,omitempty"`
}

// NewApplicationManager 在需要执行 PowerShell 时准备辅助脚本。
func NewApplicationManager(scriptsDir string) *ApplicationManager {
	rt := newApplicationRuntime(scriptsDir)
	return &ApplicationManager{rt: rt, batch: newBatchRunner(rt, rt.droid)}
}

// Close 释放调试连接，不退出受管应用。
func (m *ApplicationManager) Close() {
	m.rt.disposeConnections()
}

// Run 执行应用菜单操作。ids 为 nil 时处理全部应用。
func (m *ApplicationManager) Run(action string, prefs settings.Preferences, ids []string, progress func(BatchProgress)) BatchResult {
	if action != "start" && action != "restart" && action != "exit" {
		return BatchResult{Action: action, Message: "不支持的应用操作：" + action}
	}
	if ids != nil && len(ids) == 0 {
		return BatchResult{Action: action, Message: "请指定至少一个应用"}
	}
	for _, id := range ids {
		if _, err := settings.ParseFeatureId(id); err != nil {
			return BatchResult{Action: action, Message: "未知应用：" + id}
		}
	}
	return m.batch.RunAll(action, prefs, progress, ids)
}

func (m *ApplicationManager) PrepareScripts() error { return m.rt.prepareScripts() }

// Statuses 共享本次快照，仅将无法确认的应用交给批量脚本，失败后逐项兜底。
func (m *ApplicationManager) Statuses(ids []string, prefs settings.Preferences) []ApplicationStatus {
	type request struct {
		ID   string `json:"id"`
		Path string `json:"path"`
	}
	scan := newInstallationScan()
	detected := make(map[string]detectedApplication, len(ids))
	requests := make([]request, 0, len(ids))
	for _, id := range ids {
		if _, ok := settings.Applications[id]; ok {
			path := prefs.Applications[id].ExecutablePath
			if app, ok := scan.detect(id, path); ok {
				detected[id] = app
			} else {
				requests = append(requests, request{id, path})
			}
		}
	}
	if len(requests) > 1 && isWindowsRuntime() && m.rt.prepareScripts() == nil {
		input, _ := json.Marshal(requests)
		command := "& " + psQuote(filepath.Join(m.rt.scriptsDir, "detect-applications.ps1"))
		detectSlots <- struct{}{}
		output, _, failure := psExecInput(command, 20*time.Second, input)
		<-detectSlots
		var fallback map[string]detectedApplication
		if failure == nil && json.Unmarshal([]byte(output), &fallback) == nil {
			for _, r := range requests {
				if data, ok := fallback[r.ID]; ok {
					detected[r.ID] = data
				}
			}
		}
		scan = newInstallationScan()
	}
	results := make([]ApplicationStatus, len(ids))
	updates := make(map[string]*installation, len(detected))
	var wg sync.WaitGroup
	for i, id := range ids {
		path := prefs.Applications[id].ExecutablePath
		if data, ok := detected[id]; ok {
			app, err := data.installation(id, path)
			if err == nil {
				updates[id+"\x00"+path] = app
			}
			results[i] = scan.status(id, app, err)
			continue
		}
		wg.Go(func() { results[i] = m.Status(id, prefs.Applications[id]) })
	}
	m.rt.installs.saveAll(updates)
	wg.Wait()
	return results
}

// Status 实时检测安装路径和进程状态，不启动或退出应用。
func (m *ApplicationManager) Status(id string, appSettings settings.DroidSettings) ApplicationStatus {
	result := ApplicationStatus{ID: id, Name: settings.Applications[id].Name}
	if _, err := settings.ParseFeatureId(id); err != nil {
		result.Error = "未知应用：" + id
		return result
	}
	app, err := m.rt.DetectApplication(id, appSettings.ExecutablePath, true)
	return newInstallationScan().status(id, app, err)
}

func (scan *installationScan) status(id string, app *installation, err error) ApplicationStatus {
	result := ApplicationStatus{ID: id, Name: settings.Applications[id].Name}
	if err != nil {
		result.Error = err.Error()
		return result
	}
	if app == nil {
		return result
	}
	result.Installed = true
	result.Path = app.Path
	result.Version = app.Version
	result.Running, err = scan.running(app.Path, id)
	if err != nil {
		result.Error = fmt.Sprintf("无法确认 %s 的运行状态。", settings.Applications[id].Name)
	}
	return result
}
