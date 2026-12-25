//go:build windows

package gui

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"

	"deck/internal/settings"
)

// 与 application-processes.ps1 的 Get-WideApplicationScope 保持一致：启动入口与升级后的实际程序
// 可能位于不同目录，只识别该安装下的已知版本布局。
var (
	droidExecutableName = regexp.MustCompile(`(?i)^(?:factory-desktop|droid-desktop|Factory|Droid)\.exe$`)
	droidVersionDir     = regexp.MustCompile(`(?i)^app-[0-9][0-9A-Za-z.+_-]*$`)
)

type applicationScope struct {
	executable     string
	rootExecutable string
	imageName      string
	versionImage   string
	versionPattern *regexp.Regexp
}

func newApplicationScope(executablePath string, id string) (applicationScope, error) {
	full, err := filepath.Abs(executablePath)
	if err != nil {
		return applicationScope{}, err
	}
	info, err := os.Stat(full)
	if err != nil {
		return applicationScope{}, err
	}
	if info.IsDir() {
		return applicationScope{}, fmt.Errorf("应用路径不是可执行文件。")
	}
	name := filepath.Base(full)
	directory := filepath.Dir(full)
	root := directory
	versionPattern := ""
	versionImage := name
	if id == settings.Droid && droidExecutableName.MatchString(name) {
		if droidVersionDir.MatchString(filepath.Base(directory)) {
			root = filepath.Dir(directory)
		}
		versionPattern = `app-[0-9][0-9A-Za-z.+_-]*`
	} else if id == settings.Workbuddy && strings.EqualFold(name, "WorkBuddy.exe") {
		versionPattern = `versions\\[0-9][0-9A-Za-z.+_-]*`
		versionImage = "WorkBuddy-app.exe"
	}
	scope := applicationScope{
		executable:     full,
		rootExecutable: filepath.Join(root, name),
		imageName:      strings.TrimSuffix(name, filepath.Ext(name)) + ".exe",
		versionImage:   versionImage,
	}
	if versionPattern != "" {
		prefix := strings.TrimRight(root, `\`) + `\`
		scope.versionPattern, err = regexp.Compile(`(?i)^` + regexp.QuoteMeta(prefix) + versionPattern + `\\` + regexp.QuoteMeta(versionImage) + `$`)
		if err != nil {
			return applicationScope{}, err
		}
	}
	return scope, nil
}

func (s applicationScope) matches(path string) bool {
	if path == "" {
		return false
	}
	if strings.EqualFold(path, s.executable) {
		return true
	}
	if s.versionPattern == nil {
		return false
	}
	return strings.EqualFold(path, s.rootExecutable) || s.versionPattern.MatchString(path)
}

type processList map[string][]uint32

func snapshotProcesses() (processList, error) {
	processes := make(processList)
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(snapshot)
	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {

		image := strings.ToLower(windows.UTF16ToString(entry.ExeFile[:]))
		processes[image] = append(processes[image], entry.ProcessID)
	}
	if err != windows.ERROR_NO_MORE_FILES {
		return nil, err
	}
	return processes, nil
}

func uniqueProcessImage(pids []uint32) (string, bool) {
	var path string
	for _, pid := range pids {
		image, ok := processImagePath(pid)
		if !ok || path != "" && !strings.EqualFold(path, image) {
			return "", false
		}
		path = image
	}
	return path, path != ""
}

func applicationRunning(executablePath string, id string) (bool, error) {
	return newInstallationScan().running(executablePath, id)
}

func (s *installationScan) running(executablePath string, id string) (bool, error) {
	scope, err := newApplicationScope(executablePath, id)
	if err != nil {
		return false, err
	}
	processes, err := s.processes()
	if err != nil {
		return false, err
	}
	for _, name := range []string{scope.imageName, scope.versionImage} {
		for _, pid := range processes[strings.ToLower(name)] {
			if path, ok := processImagePath(pid); ok && scope.matches(path) {
				return true, nil
			}
		}
		if scope.imageName == scope.versionImage {
			break
		}
	}
	return false, nil
}

func processImagePath(pid uint32) (string, bool) {
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return "", false
	}
	defer windows.CloseHandle(handle)
	buffer := make([]uint16, windows.MAX_PATH)
	size := uint32(len(buffer))
	err = windows.QueryFullProcessImageName(handle, 0, &buffer[0], &size)
	if err == windows.ERROR_INSUFFICIENT_BUFFER {
		buffer = make([]uint16, windows.MAX_LONG_PATH)
		size = uint32(len(buffer))
		err = windows.QueryFullProcessImageName(handle, 0, &buffer[0], &size)
	}
	if err != nil {
		return "", false
	}
	return windows.UTF16ToString(buffer[:size]), true
}
