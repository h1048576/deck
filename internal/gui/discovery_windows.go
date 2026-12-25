package gui

import (
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"

	"deck/internal/settings"
)

// 每次检测独立取快照。同一批应用共用系统枚举结果，不跨批次缓存未安装状态。
type installationScan struct {
	processes func() (processList, error)
	entries   func() []uninstallEntry
	packages  func() []string
}

func newInstallationScan() *installationScan {
	return &installationScan{
		processes: sync.OnceValues(snapshotProcesses),
		entries:   sync.OnceValue(uninstallEntries),
		packages: sync.OnceValue(func() []string {
			key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages`, registry.ENUMERATE_SUB_KEYS)
			if err != nil {
				return nil
			}
			defer key.Close()
			names, err := key.ReadSubKeyNames(-1)
			if err != nil {
				return nil
			}
			return names
		}),
	}
}

// 商店包只处理当前用户唯一的标准安装。并存版本、其他卷或清单异常交给 Appx 模块。
func (s *installationScan) storeApp(id string) (detectedApplication, bool) {
	name := "OpenAI.Codex"
	if id == settings.Claude {
		name = "Claude"
	}
	full := ""
	for _, pkg := range s.packages() {
		if !strings.HasPrefix(pkg, name+"_") {
			continue
		}
		if full != "" || filepath.Base(pkg) != pkg {
			return detectedApplication{}, false
		}
		full = pkg
	}
	if full == "" {
		return detectedApplication{}, false
	}
	dir := filepath.Join(os.Getenv("ProgramFiles"), "WindowsApps", full)
	if id == settings.Claude {
		return inspectExecutable(id, filepath.Join(dir, "app", "Claude.exe"), false)
	}
	data, err := os.ReadFile(filepath.Join(dir, "AppxManifest.xml"))
	var manifest struct {
		Identity struct {
			Name    string `xml:"Name,attr"`
			Version string `xml:"Version,attr"`
		} `xml:"Identity"`
		Apps []struct {
			ID         string `xml:"Id,attr"`
			Executable string `xml:"Executable,attr"`
		} `xml:"Applications>Application"`
	}
	if err != nil || xml.Unmarshal(data, &manifest) != nil || manifest.Identity.Name != name || manifest.Identity.Version == "" {
		return detectedApplication{}, false
	}
	for _, app := range manifest.Apps {
		if !strings.EqualFold(filepath.Base(app.Executable), "ChatGPT.exe") {
			continue
		}
		path := filepath.Join(dir, app.Executable)
		if app.ID != "" && filepath.IsLocal(app.Executable) && regularFile(path) {
			return detectedApplication{ApplicationName: "Codex", Executable: path, Version: manifest.Identity.Version}, true
		}
		break
	}
	return detectedApplication{}, false
}

func regularFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

// 读取与 PowerShell FileInfo.VersionInfo 一致的字符串资源，不用固定数字版本替代产品版本。
func versionStrings(path string) func(string) string {
	var handle windows.Handle
	size, err := windows.GetFileVersionInfoSize(path, &handle)
	if err != nil || size == 0 || size > 16<<20 {
		return nil
	}
	buf := make([]byte, size)
	block := unsafe.Pointer(&buf[0])
	if windows.GetFileVersionInfo(path, 0, size, block) != nil {
		return nil
	}
	var ptr unsafe.Pointer
	var n uint32
	if windows.VerQueryValue(block, `\VarFileInfo\Translation`, unsafe.Pointer(&ptr), &n) != nil || n < 4 {
		return nil
	}
	t := (*[2]uint16)(ptr)
	prefix := fmt.Sprintf(`\StringFileInfo\%04x%04x\`, t[0], t[1])
	return func(key string) string {
		var value unsafe.Pointer
		var length uint32
		if windows.VerQueryValue(block, prefix+key, unsafe.Pointer(&value), &length) != nil || length == 0 {
			return ""
		}
		return windows.UTF16ToString(unsafe.Slice((*uint16)(value), length))
	}
}

func inspectExecutable(id, path string, explicit bool) (detectedApplication, bool) {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\`) || !regularFile(path) {
		return detectedApplication{}, false
	}
	base := filepath.Base(path)
	name := settings.Applications[id].Name
	switch id {
	case settings.Dsh:
		name = "DeepSeek Harness"
		if !strings.EqualFold(base, name+".exe") {
			return detectedApplication{}, false
		}
	case settings.Droid:
		if !droidExecutableName.MatchString(base) {
			return detectedApplication{}, false
		}
	case settings.T3code:
		switch strings.ToLower(base) {
		case "t3 code (beta).exe", "t3 code.exe", "t3code.exe", "t3 code (nightly).exe":
		default:
			return detectedApplication{}, false
		}
	case settings.Codex:
		if !strings.EqualFold(base, "ChatGPT.exe") && !strings.EqualFold(base, "Codex.exe") {
			return detectedApplication{}, false
		}
	default:
		if !strings.EqualFold(base, name+".exe") {
			return detectedApplication{}, false
		}
	}
	value := versionStrings(path)
	if value == nil {
		return detectedApplication{}, false
	}
	version := strings.TrimSpace(value("ProductVersion"))
	switch id {
	case settings.Antigravity:
		resources := filepath.Join(filepath.Dir(path), "resources")
		if !strings.EqualFold(value("ProductName"), "Antigravity") || !strings.EqualFold(value("CompanyName"), "Google") ||
			!regularFile(filepath.Join(resources, "app.asar")) || !regularFile(filepath.Join(resources, "bin", "language_server.exe")) {
			return detectedApplication{}, false
		}
		version = value("FileVersion")
	case settings.Claude:
		if explicit && !strings.EqualFold(strings.TrimSpace(value("ProductName")), "Claude") {
			return detectedApplication{}, false
		}
	case settings.Droid:
		name = strings.TrimSpace(value("ProductName"))
		if name == "" {
			return detectedApplication{}, false
		}
	}
	if version == "" {
		return detectedApplication{}, false
	}
	// Get-Item 返回大写盘符；ZCode 自动发现使用原候选路径。
	if (id != settings.Zcode || explicit) && len(path) > 1 && path[1] == ':' {
		path = strings.ToUpper(path[:1]) + path[1:]
	}
	return detectedApplication{ApplicationName: name, Executable: filepath.Clean(path), Version: version}, true
}

type uninstallEntry struct{ app, icon, location string }

var installName = regexp.MustCompile(`(?i)^(Droid|Factory|Paseo|DeepSeek Harness|WorkBuddy|ZCode|Antigravity)(?:\s|$)`)
var iconPath = regexp.MustCompile(`(?i)^(?:"([^"]+\.exe)"|(.+?\.exe)(?:,\d+)?$)`)

func uninstallEntries() []uninstallEntry {
	const uninstall = `Software\Microsoft\Windows\CurrentVersion\Uninstall`
	var result []uninstallEntry
	for _, root := range []struct {
		key  registry.Key
		path string
	}{
		{registry.CURRENT_USER, uninstall}, {registry.LOCAL_MACHINE, uninstall},
		{registry.LOCAL_MACHINE, `Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`},
	} {
		parent, err := registry.OpenKey(root.key, root.path, registry.ENUMERATE_SUB_KEYS)
		if err == registry.ErrNotExist {
			continue
		}
		if err != nil {
			return nil
		}
		names, err := parent.ReadSubKeyNames(-1)
		if err != nil {
			parent.Close()
			return nil
		}
		for _, name := range names {
			k, err := registry.OpenKey(parent, name, registry.QUERY_VALUE)
			if err != nil {
				continue
			}
			display, _, _ := k.GetStringValue("DisplayName")
			if m := installName.FindStringSubmatch(display); m != nil && (!strings.EqualFold(m[1], "Antigravity") || strings.EqualFold(display, "Antigravity")) {
				icon, _, _ := k.GetStringValue("DisplayIcon")
				loc, _, _ := k.GetStringValue("InstallLocation")
				result = append(result, uninstallEntry{strings.ToLower(m[1]), strings.TrimSpace(icon), strings.Trim(strings.TrimSpace(loc), `"`)})
			}
			k.Close()
		}
		parent.Close()
	}
	return result
}

func (s *installationScan) registered(id, exe string) (detectedApplication, bool) {
	entries := s.entries()
	if entries == nil {
		return detectedApplication{}, false
	}
	for _, entry := range entries {
		if !strings.EqualFold(entry.app, strings.TrimSuffix(exe, ".exe")) && !(id == settings.Droid && entry.app == "factory") {
			continue
		}
		// 遇到非标准图标、环境变量或多种可能的安装路径时由原脚本继续解析。
		if strings.Contains(entry.location+entry.icon, "%") {
			return detectedApplication{}, false
		}
		if id != settings.Zcode && id != settings.Antigravity && entry.icon != "" {
			if m := iconPath.FindStringSubmatch(entry.icon); m != nil {
				return inspectExecutable(id, m[1]+m[2], false)
			}
		}
		if entry.location != "" {
			if id == settings.Droid {
				exe = "factory-desktop.exe"
			}
			return inspectExecutable(id, filepath.Join(entry.location, exe), false)
		}
		if id != settings.Antigravity {
			break
		}
	}
	return detectedApplication{}, id == settings.Antigravity
}

// 仅在能确定脚本的首选匹配时返回 true。其余安装布局仍由各应用的 -DetectOnly 脚本处理。
func (s *installationScan) detect(id, path string) (detectedApplication, bool) {
	if path != "" {
		return inspectExecutable(id, path, true)
	}
	local := filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs")
	programs := os.Getenv("ProgramFiles")
	if !filepath.IsAbs(local) || !filepath.IsAbs(programs) {
		return detectedApplication{}, false
	}
	switch id {
	case settings.Codex, settings.Claude:
		return s.storeApp(id)
	case settings.Droid:
		return s.registered(id, "Droid.exe")
	case settings.Paseo:
		return s.registered(id, "Paseo.exe")
	case settings.Antigravity:
		for _, root := range []string{local, programs, os.Getenv("ProgramFiles(x86)")} {
			if root == "" {
				continue
			}
			file := filepath.Join(root, "antigravity", "Antigravity.exe")
			if _, err := os.Stat(file); !os.IsNotExist(err) {
				return inspectExecutable(id, file, false)
			}
		}
	case settings.T3code:
		return s.t3code(local, programs)
	}
	exe := settings.Applications[id].Name + ".exe"
	if id == settings.Dsh {
		exe = "DeepSeek Harness.exe"
	}
	processes, err := s.processes()
	if err != nil {
		return detectedApplication{}, false
	}
	if pids := processes[strings.ToLower(exe)]; len(pids) > 0 {
		file, ok := uniqueProcessImage(pids)
		if !ok {
			return detectedApplication{}, false
		}
		if id == settings.Zcode {
			for _, entry := range s.entries() {
				if entry.app == "zcode" && strings.EqualFold(file, filepath.Join(entry.location, exe)) {
					file = filepath.Join(entry.location, exe)
					break
				}
			}
		}
		return inspectExecutable(id, file, false)
	}
	if id == settings.Zcode {
		for _, root := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
			k, err := registry.OpenKey(root, `Software\Microsoft\Windows\CurrentVersion\App Paths\ZCode.exe`, registry.QUERY_VALUE)
			if err == registry.ErrNotExist {
				continue
			}
			if err != nil {
				return detectedApplication{}, false
			}
			file, _, _ := k.GetStringValue("")
			k.Close()
			return inspectExecutable(id, strings.Trim(file, `"`), false)
		}
	}
	return s.registered(id, exe)
}

func (s *installationScan) t3code(local, programs string) (detectedApplication, bool) {
	// 稳定版和 Beta 的运行中实例优先于 Nightly 的默认安装目录。
	for _, names := range [][]string{{"T3 Code (Beta).exe", "T3 Code.exe", "T3Code.exe"}, {"T3 Code (Nightly).exe"}} {
		for _, root := range []string{local, programs} {
			for _, name := range names {
				file := filepath.Join(root, "t3code", name)
				if _, err := os.Stat(file); !os.IsNotExist(err) {
					return inspectExecutable(settings.T3code, file, false)
				}
			}
		}
		processes, err := s.processes()
		if err != nil {
			return detectedApplication{}, false
		}
		for _, name := range names {
			if pids := processes[strings.ToLower(name)]; len(pids) > 0 {
				file, ok := uniqueProcessImage(pids)
				if !ok {
					return detectedApplication{}, false
				}
				return inspectExecutable(settings.T3code, file, false)
			}
		}
	}
	return detectedApplication{}, true
}
