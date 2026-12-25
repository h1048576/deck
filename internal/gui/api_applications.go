package gui

import (
	"fmt"
	"net/http"
	"strings"
	"sync"

	"deck/internal/settings"
)

func (h *Host) registerApplications(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/detect", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID any    `json:"featureId"`
			Path      string `json:"path"`
			Force     any    `json:"force"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		id, err := settings.ParseFeatureId(body.FeatureID)
		if err != nil {
			writeError(rw, err)
			return
		}
		if len(body.Path) > 4096 || strings.ContainsAny(body.Path, "\x00\r\n") {
			writeError(rw, fmt.Errorf("应用路径无效"))
			return
		}
		force, ok := body.Force.(bool)
		if !ok {
			writeError(rw, fmt.Errorf("检测参数无效"))
			return
		}
		installation, err := h.apps.rt.DetectApplication(id, body.Path, force)
		writeResult(rw, installation, err)
	})
	mux.HandleFunc("POST /api/choose", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID any `json:"featureId"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		id, err := settings.ParseFeatureId(body.FeatureID)
		if err != nil {
			writeError(rw, err)
			return
		}
		title := fmt.Sprintf("选择 %s 桌面应用", settings.Applications[id].Name)
		if id == settings.Droid {
			title = "选择 Droid / Factory 桌面应用"
		}
		path, err := h.window.ChooseExecutable(title)
		writeResult(rw, path, err)
	})
	mux.HandleFunc("POST /api/run", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID any            `json:"featureId"`
			Action    string         `json:"action"`
			Settings  map[string]any `json:"settings"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		id, err := settings.ParseFeatureId(body.FeatureID)
		if err != nil {
			writeError(rw, err)
			return
		}
		name := settings.Applications[id].Name
		if body.Action != "apply" && body.Action != "normal" {
			writeError(rw, fmt.Errorf("操作无效"))
			return
		}
		parsed, err := settings.ParseSettings(body.Settings, id)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := h.beginOperation("应用操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		var (
			reportMu         sync.Mutex
			failureDetail    string
			operationRunning = true
		)
		report := func(message string, level string) {
			if level != "error" {
				return
			}
			reportMu.Lock()
			defer reportMu.Unlock()
			if operationRunning {
				failureDetail = strings.TrimPrefix(message, "失败：")
			} else {
				h.pushNotice(JobResult{Success: false, Message: message})
			}
		}
		if err := h.store.UpdateNow(func(current settings.Preferences) settings.Preferences {
			current.Applications[id] = parsed
			return current
		}); err != nil {
			h.endOperation()
			writeError(rw, err)
			return
		}
		prefs := h.store.Prefs()
		// 应用进程拉起、拿到调试端口后界面设置的注入仍可能持续数十秒。
		// 此时先返回，让启动按钮立即恢复可用，注入结果通过通知推送。
		launched := make(chan struct{})
		var launchedOnce sync.Once
		onStage := func(stage string) {
			if stage == "applying" {
				launchedOnce.Do(func() { close(launched) })
			}
		}
		finished := make(chan error, 1)
		go func() {
			runErr := h.apps.rt.RunApplication(id, body.Action, prefs.Applications[id], report, prefs.StartupMode, onStage)
			reportMu.Lock()
			operationRunning = false
			detail := failureDetail
			reportMu.Unlock()
			h.endOperation()
			if runErr != nil && detail == "" {
				detail = runErr.Error()
			}
			if runErr != nil {
				finished <- fmt.Errorf("%s", detail)
				return
			}
			finished <- nil
		}()
		var runErr error
		select {
		case <-launched:
			if body.Action == "apply" && !settings.Applications[id].FontScript {
				go func() {
					if err := <-finished; err != nil {
						h.pushNotice(JobResult{Success: false, Message: err.Error()})
						return
					}
					h.pushNotice(JobResult{Success: true, Message: fmt.Sprintf("%s 界面设置已生效。", name)})
				}()
				writeJSON(rw, http.StatusOK, JobResult{Success: true, Message: fmt.Sprintf("%s 已启动，正在应用界面设置…", name)})
				return
			}
			runErr = <-finished
		case runErr = <-finished:
		}
		if runErr != nil {
			writeJSON(rw, http.StatusOK, JobResult{Success: false, Message: runErr.Error()})
			return
		}
		if settings.Applications[id].FontScript {
			writeJSON(rw, http.StatusOK, JobResult{Success: true, Message: fmt.Sprintf("%s 已启动，字体需在开发者工具中执行复制的脚本。", name)})
			return
		}
		if body.Action == "normal" {
			writeJSON(rw, http.StatusOK, JobResult{Success: true, Message: fmt.Sprintf("%s 已以默认界面重新启动。", name)})
			return
		}
		writeJSON(rw, http.StatusOK, JobResult{Success: true, Message: fmt.Sprintf("%s 界面设置已生效。", name)})
	})
	mux.HandleFunc("POST /api/claude-effort-script", func(rw http.ResponseWriter, r *http.Request) {
		writeResult(rw, map[string]string{"script": claudeEffortScript()}, nil)
	})
	mux.HandleFunc("POST /api/font-script", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID  any    `json:"featureId"`
			FontFamily string `json:"fontFamily"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		id, err := settings.ParseFeatureId(body.FeatureID)
		if err != nil {
			writeError(rw, err)
			return
		}
		if !settings.Applications[id].FontScript {
			writeError(rw, fmt.Errorf("%s 不需要字体脚本", settings.Applications[id].Name))
			return
		}
		script, err := claudeFontScript(settings.ResolveFontFamily(body.FontFamily))
		writeResult(rw, map[string]string{"script": script}, err)
	})
	mux.HandleFunc("POST /api/quit", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID any    `json:"featureId"`
			Path      string `json:"path"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		id, err := settings.ParseFeatureId(body.FeatureID)
		if err != nil {
			writeError(rw, err)
			return
		}
		if len(body.Path) > 4096 || strings.ContainsAny(body.Path, "\x00\r\n") {
			writeError(rw, fmt.Errorf("应用路径无效"))
			return
		}
		if err := h.beginOperation("应用操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		quitErr := h.apps.rt.QuitApplication(id, body.Path, nil)
		h.endOperation()
		if quitErr != nil {
			writeJSON(rw, http.StatusOK, JobResult{Success: false, Message: quitErr.Error()})
			return
		}
		writeJSON(rw, http.StatusOK, JobResult{Success: true, Message: fmt.Sprintf("%s 已完全退出。", settings.Applications[id].Name)})
	})
	mux.HandleFunc("POST /api/run-all", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Action    string   `json:"action"`
			IDs       []string `json:"ids"`
			RequestID int      `json:"requestId"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		if body.Action != "start" && body.Action != "restart" && body.Action != "exit" {
			writeError(rw, fmt.Errorf("全局操作无效"))
			return
		}
		var ids []string
		if body.IDs != nil {
			if len(body.IDs) == 0 {
				writeError(rw, fmt.Errorf("请选择要操作的应用"))
				return
			}
			for _, id := range body.IDs {
				parsed, err := settings.ParseFeatureId(id)
				if err != nil {
					writeError(rw, err)
					return
				}
				ids = append(ids, parsed)
			}
		}
		if err := h.beginOperation("应用操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		// 退出仍使用最后成功保存的设置，避免字体等设置保存失败时无法退出应用。
		if err := h.store.Flush(); err != nil && body.Action != "exit" {
			h.endOperation()
			writeError(rw, err)
			return
		}
		var report func(BatchProgress)
		if !h.isWeb && body.RequestID > 0 {
			report = func(progress BatchProgress) { h.window.NotifyBatch(body.RequestID, progress) }
		}
		result := h.apps.Run(body.Action, h.store.Prefs(), ids, report)
		h.endOperation()
		writeJSON(rw, http.StatusOK, result)
	})
	mux.HandleFunc("GET /api/batch/progress", func(rw http.ResponseWriter, r *http.Request) {
		progress, active := h.apps.batch.Progress()
		writeJSON(rw, http.StatusOK, map[string]any{"progress": progress, "active": active})
	})
}
