//go:build !windows

package gui

import "fmt"

func applicationRunning(executablePath string, id string) (bool, error) {
	return false, fmt.Errorf("当前操作系统暂不支持检测应用运行状态。")
}

type installationScan struct{}

func newInstallationScan() *installationScan { return &installationScan{} }
func (*installationScan) detect(id, path string) (detectedApplication, bool) {
	return detectedApplication{}, false
}
func (*installationScan) running(path, id string) (bool, error) { return applicationRunning(path, id) }
