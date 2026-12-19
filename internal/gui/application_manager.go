package gui

import (
	"encoding/json"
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

// NewApplicationManager 使用已经释放到磁盘的辅助脚本。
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

// Statuses 共用一次检测进程，仍按请求顺序返回结果。批量脚本异常时保留逐项检测兜底。
func (m *ApplicationManager) Statuses(ids []string, prefs settings.Preferences) []ApplicationStatus {
	type request struct {
		ID   string `json:"id"`
		Path string `json:"path"`
	}
	requests := make([]request, 0, len(ids))
	for _, id := range ids {
		if _, ok := settings.Applications[id]; ok {
			requests = append(requests, request{id, prefs.Applications[id].ExecutablePath})
		}
	}
	var detected map[string]detectedApplication
	if len(requests) > 1 && isWindowsRuntime() {
		input, _ := json.Marshal(requests)
		command := "& " + psQuote(filepath.Join(m.rt.scriptsDir, "detect-applications.ps1"))
		detectSlots <- struct{}{}
		output, _, failure := psExecInput(command, 20*time.Second, input)
		<-detectSlots
		if failure != nil || json.Unmarshal([]byte(output), &detected) != nil {
			detected = nil
		}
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
			results[i] = m.status(id, app, err)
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
	return m.status(id, app, err)
}

func (m *ApplicationManager) status(id string, app *installation, err error) ApplicationStatus {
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
	result.Running, err = m.rt.IsApplicationRunning(id, app)
	if err != nil {
		result.Error = err.Error()
	}
	return result
}
