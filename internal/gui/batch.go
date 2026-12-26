package gui

import (
	"fmt"
	"strings"
	"sync"

	"deck/internal/settings"
)

// BatchApplicationResult is one app's outcome in a batch run.
type BatchApplicationResult struct {
	ID         string `json:"id"`
	Status     string `json:"status"` // success | skipped | error
	Message    string `json:"message"`
	SkipReason string `json:"skipReason,omitempty"` // not-installed | already-running
}

// BatchProgress is published while a batch operation runs.
type BatchProgress struct {
	Action         string                   `json:"action"`
	ApplicationIDs []string                 `json:"applicationIds"`
	Stages         map[string]string        `json:"stages"`
	CurrentIDs     []string                 `json:"currentIds"`
	Completed      int                      `json:"completed"`
	Total          int                      `json:"total"`
	Results        []BatchApplicationResult `json:"results"`
}

// BatchResult is the final outcome of runAll.
type BatchResult struct {
	Success bool                     `json:"success"`
	Message string                   `json:"message"`
	Action  string                   `json:"action"`
	Results []BatchApplicationResult `json:"results"`
}

// BatchRunner executes start/restart/exit across applications.
type BatchRunner struct {
	rt        *applicationRuntime
	droid     *droidRuntime
	mu        sync.Mutex
	revision  int
	progress  BatchProgress
	hasActive bool
}

func newBatchRunner(rt *applicationRuntime, droid *droidRuntime) *BatchRunner {
	return &BatchRunner{rt: rt, droid: droid}
}

// Progress snapshots the current batch state for polling clients.
func (b *BatchRunner) Progress() (BatchProgress, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.progress, b.hasActive
}

// RunAll performs a batch operation following the saved menu order.
func (b *BatchRunner) RunAll(action string, prefs settings.Preferences, onProgress func(BatchProgress), ids []string) BatchResult {
	order := settings.NormalizeMenuOrder(prefs.MenuOrder)
	if ids != nil {
		filtered := make([]string, 0, len(order))
		for _, id := range order {
			for _, wanted := range ids {
				if id == wanted {
					filtered = append(filtered, id)
					break
				}
			}
		}
		order = filtered
	}
	stages := map[string]string{}
	for _, id := range order {
		stages[id] = "queued"
	}
	var (
		stateMu     sync.Mutex
		publishMu   sync.Mutex
		revision    int
		resultsByID = map[string]BatchApplicationResult{}
	)
	// 调用方持有 stateMu，使完成数、阶段和结果来自同一次快照。
	orderedResults := func() []BatchApplicationResult {
		out := make([]BatchApplicationResult, 0, len(order))
		for _, id := range order {
			if result, ok := resultsByID[id]; ok {
				out = append(out, result)
			}
		}
		return out
	}
	publish := func() {
		publishMu.Lock()
		defer publishMu.Unlock()
		stateMu.Lock()
		current := make([]string, 0, len(stages))
		for _, id := range order {
			if stage := stages[id]; stage != "" && stage != "queued" {
				current = append(current, id)
			}
		}
		stagesCopy := map[string]string{}
		for key, value := range stages {
			stagesCopy[key] = value
		}
		results := orderedResults()
		stateMu.Unlock()
		progress := BatchProgress{
			Action:         action,
			ApplicationIDs: append([]string(nil), order...),
			Stages:         stagesCopy,
			CurrentIDs:     current,
			Completed:      len(results),
			Total:          len(order),
			Results:        results,
		}
		b.mu.Lock()
		// 首份快照和活动标记一起发布，避免轮询读到上一批的结果。
		if revision == 0 {
			b.revision++
			revision = b.revision
			b.hasActive = true
		} else if b.revision != revision || !b.hasActive {
			b.mu.Unlock()
			return
		}
		b.progress = progress
		b.mu.Unlock()
		if onProgress != nil {
			onProgress(progress)
		}
	}
	publish()
	completedText := map[string]string{"start": "已启动", "restart": "已重启", "exit": "已退出"}[action]

	// 按菜单顺序分配任务；不同应用并发，同一应用的退出、启动仍顺序执行。
	scan := newInstallationScan()
	processApplication := func(id string) {
		stage := func(value string) {
			stateMu.Lock()
			if previous, active := stages[id]; active && previous != value {
				stages[id] = value
				stateMu.Unlock()
				publish()
				return
			}
			stateMu.Unlock()
		}
		stage("detecting")
		appSettings := prefs.Applications[id]
		var failureDetail string
		report := func(message, level string) {
			if level != "error" || revision != b.currentRevision() {
				return
			}
			stateMu.Lock()
			result, completed := resultsByID[id]
			if completed {
				result.Status, result.Message = "error", message
				resultsByID[id] = result
			} else {
				failureDetail = strings.TrimPrefix(message, "失败：")
			}
			stateMu.Unlock()
			if completed {
				publish()
			}
		}
		// 阶段和结果一次切换，其他并发任务不能把同一应用同时算作执行中和已完成。
		result := BatchApplicationResult{ID: id, Status: "error"}
		defer func() {
			stateMu.Lock()
			delete(stages, id)
			resultsByID[id] = result
			stateMu.Unlock()
			publish()
		}()
		app, err := b.rt.detectApplication(id, appSettings.ExecutablePath, action != "start", scan)
		if err != nil {
			result.Message = err.Error()
			return
		}
		if app == nil {
			result.Status, result.SkipReason, result.Message = "skipped", "not-installed", "未安装，已跳过"
			return
		}
		if action == "start" {
			stage("checking")
			running, err := b.rt.IsApplicationRunning(id, app)
			if err != nil {
				result.Message = err.Error()
				return
			}
			if running {
				result.Status, result.SkipReason, result.Message = "skipped", "already-running", "已运行，已跳过"
				return
			}
		}
		if action == "restart" || action == "exit" {
			stage("stopping")
			if err := b.rt.QuitApplication(id, appSettings.ExecutablePath, app); err != nil {
				result.Message = err.Error()
				return
			}
		}
		if action != "exit" {
			stage("starting")
			if err := b.rt.RunApplication(id, "apply", appSettings, report, prefs.StartupMode, stage); err != nil {
				stateMu.Lock()
				result.Message = failureDetail
				stateMu.Unlock()
				if result.Message == "" {
					result.Message = err.Error()
				}
				return
			}
		}
		result.Status, result.Message = "success", completedText
	}
	queue := make(chan string, len(order))
	for _, id := range order {
		queue <- id
	}
	close(queue)
	workers := 5
	if len(order) < workers {
		workers = len(order)
	}
	var workerWG sync.WaitGroup
	workerWG.Add(workers)
	for i := 0; i < workers; i++ {
		go func() {
			defer workerWG.Done()
			for id := range queue {
				processApplication(id)
			}
		}()
	}
	workerWG.Wait()
	publishMu.Lock()
	b.mu.Lock()
	if b.revision == revision {
		b.hasActive = false
	}
	b.mu.Unlock()
	publishMu.Unlock()

	stateMu.Lock()
	results := orderedResults()
	stateMu.Unlock()
	succeeded, alreadyRunning, notInstalled, failed := 0, 0, 0, 0
	for _, result := range results {
		switch {
		case result.Status == "success":
			succeeded++
		case result.SkipReason == "already-running":
			alreadyRunning++
		case result.SkipReason == "not-installed":
			notInstalled++
		case result.Status == "error":
			failed++
		}
	}
	details := []string{}
	if succeeded > 0 {
		details = append(details, fmt.Sprintf("%s %d 个应用", completedText, succeeded))
	}
	if alreadyRunning > 0 {
		details = append(details, fmt.Sprintf("%d 个已运行，已跳过", alreadyRunning))
	}
	if notInstalled > 0 {
		details = append(details, fmt.Sprintf("%d 个未安装，已跳过", notInstalled))
	}
	if failed > 0 {
		details = append(details, fmt.Sprintf("%d 个失败", failed))
	}
	return BatchResult{
		Success: failed == 0 && (action == "exit" || succeeded > 0 || alreadyRunning > 0),
		Message: strings.Join(details, "；") + "。",
		Action:  action,
		Results: results,
	}
}

func (b *BatchRunner) currentRevision() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.revision
}
