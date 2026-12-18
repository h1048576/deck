package harnesscfg

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// HarnessManager keeps AGENTS.md in sync across CLI harnesses.
type HarnessManager struct {
	home     string
	trash    func(path string) error
	mutating bool
}

var harnesses = []struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Directory string `json:"directory"`
}{
	{ID: "claude", Name: "Claude", Directory: ".claude"},
	{ID: "agents", Name: "Agents", Directory: ".agents"},
	{ID: "droid", Name: "Droid", Directory: ".factory"},
	{ID: "codex", Name: "Codex", Directory: ".codex"},
}

// HarnessesCopy exposes the harness table to the API layer.
func HarnessesCopy() []struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Directory string `json:"directory"`
} {
	return append([]struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		Directory string `json:"directory"`
	}{}, harnesses...)
}

func NewHarnessManager(home string, trash func(string) error) *HarnessManager {
	return &HarnessManager{home: home, trash: trash}
}

type harnessFolderRef struct {
	ID        string
	Name      string
	Directory string
	Path      string
}

func (h *HarnessManager) folder(id string) (harnessFolderRef, error) {
	for _, item := range harnesses {
		if item.ID == id {
			path := filepath.Join(h.home, item.Directory)
			return harnessFolderRef{ID: item.ID, Name: item.Name, Directory: item.Directory, Path: path}, nil
		}
	}
	return harnessFolderRef{}, fmt.Errorf("Harness 无效")
}

type harnessInventoryResult struct {
	AgentsSource struct {
		Path   string `json:"path"`
		Exists bool   `json:"exists"`
	} `json:"agentsSource"`
}

type harnessDocument struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

type harnessOperationResult struct {
	Success   bool   `json:"success"`
	Message   string `json:"message"`
	Completed int    `json:"completed"`
	Failed    int    `json:"failed"`
}

func (h *HarnessManager) sourcePath() string {
	return filepath.Join(h.home, ".claude", "CLAUDE.md")
}

// Inventory returns AGENTS.md source info and folder metadata.
func (h *HarnessManager) Inventory() harnessInventoryResult {
	sourcePath := h.sourcePath()
	result := harnessInventoryResult{}
	result.AgentsSource.Path = sourcePath
	if info, err := os.Stat(sourcePath); err == nil && !info.IsDir() {
		result.AgentsSource.Exists = true
	}
	return result
}

func (h *HarnessManager) readAgents() ([]byte, error) {
	path := h.sourcePath()
	info, err := os.Stat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("未找到 %s", path)
		}
		return nil, err
	}
	if info.IsDir() {
		return nil, fmt.Errorf("CLAUDE.md 不是文件")
	}
	if info.Size() > 4*1024*1024 {
		return nil, fmt.Errorf("CLAUDE.md 超过 4 MB，无法读取")
	}
	return os.ReadFile(path)
}

// PreviewAgents reads CLAUDE.md for display.
func (h *HarnessManager) PreviewAgents() (harnessDocument, error) {
	content, err := h.readAgents()
	if err != nil {
		return harnessDocument{}, err
	}
	text := strings.TrimPrefix(string(content), "\uFEFF")
	return harnessDocument{Path: h.sourcePath(), Content: text}, nil
}

func (h *HarnessManager) exclusive(task func() (harnessOperationResult, error)) (harnessOperationResult, error) {
	if h.mutating {
		return harnessOperationResult{}, fmt.Errorf("Harness 操作正在执行，请稍后再试")
	}
	h.mutating = true
	defer func() { h.mutating = false }()
	return task()
}

func (h *HarnessManager) outcome(completed int, failures []string, message string) harnessOperationResult {
	result := harnessOperationResult{Success: len(failures) == 0, Completed: completed, Failed: len(failures)}
	if len(failures) > 0 {
		result.Message = fmt.Sprintf("%s；%d 项失败：%s", message, len(failures), strings.Join(failures, "；"))
	} else {
		result.Message = message + "。"
	}
	return result
}

func (h *HarnessManager) realDirectory(path string) error {
	info, err := os.Lstat(path)
	if err == nil {
		if info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("%s 是链接目录，请先改为普通目录再同步", path)
		}
		if !info.IsDir() {
			return fmt.Errorf("%s 不是目录", path)
		}
		return nil
	}
	if !os.IsNotExist(err) {
		return err
	}
	return os.MkdirAll(path, 0o755)
}

// SyncAgents copies CLAUDE.md into every AGENTS.md location.
func (h *HarnessManager) SyncAgents() (result harnessOperationResult, err error) {
	return h.exclusive(func() (harnessOperationResult, error) {
		// 读取一次原始字节，保留源文件的编码和换行。
		content, err := h.readAgents()
		if err != nil {
			return harnessOperationResult{}, err
		}
		completed := 0
		var failures []string
		type targetRef struct{ name, path string }
		targets := []targetRef{}
		for _, id := range []string{"droid", "codex", "agents"} {
			folder, folderErr := h.folder(id)
			if folderErr != nil {
				return harnessOperationResult{}, folderErr
			}
			targets = append(targets, targetRef{folder.Name, folder.Path})
		}
		targets = append(targets, targetRef{"DSH", filepath.Join(h.home, ".dsh")})
		for _, folder := range targets {
			target := filepath.Join(folder.path, "AGENTS.md")
			stage := filepath.Join(folder.path, ".wide-"+randomHex()+".tmp")
			func() {
				defer func() {
					_ = os.Remove(stage)
				}()
				if err := h.realDirectory(folder.path); err != nil {
					failures = append(failures, fmt.Sprintf("%s：%s", folder.name, err.Error()))
					return
				}
				info, infoErr := os.Lstat(target)
				if infoErr == nil && info.Mode()&os.ModeSymlink == 0 && info.IsDir() {
					failures = append(failures, fmt.Sprintf("%s：AGENTS.md 不是文件", folder.name))
					return
				}
				if infoErr == nil && info.Mode()&os.ModeSymlink == 0 {
					if existing, readErr := os.ReadFile(target); readErr == nil && string(existing) == string(content) {
						completed++
						return
					}
				}
				if err := os.WriteFile(stage, content, 0o644); err != nil {
					failures = append(failures, fmt.Sprintf("%s：%s", folder.name, err.Error()))
					return
				}
				// 先准备新文件；已有文件进入回收站后，再放入新版本。
				if infoErr == nil {
					if err := h.trash(target); err != nil {
						failures = append(failures, fmt.Sprintf("%s：%s", folder.name, err.Error()))
						return
					}
				}
				if err := os.Rename(stage, target); err != nil {
					failures = append(failures, fmt.Sprintf("%s：%s", folder.name, err.Error()))
					return
				}
				completed++
			}()
		}
		return h.outcome(completed, failures, fmt.Sprintf("已同步 AGENTS.md 到 %d 个目录", completed)), nil
	})
}

func randomHex() string {
	buffer := make([]byte, 16)
	_, _ = rand.Read(buffer)
	return hex.EncodeToString(buffer)
}
