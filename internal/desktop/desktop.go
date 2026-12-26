//go:build !nogui

package desktop

import (
	_ "embed"
	"log"
	"os"
	"runtime"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"golang.org/x/net/context"

	"deck/internal/appdir"
	"deck/internal/gui"
)

//go:embed icon.png
var icon []byte

var notice = mygo.NewEvent[bool]("deck:notice")

type batchUpdate struct {
	RequestID int               `json:"requestId"`
	Progress  gui.BatchProgress `json:"progress"`
}

var batchEvent = mygo.NewEvent[batchUpdate]("deck:batch")

func (w *window) NotifyBatch(requestID int, progress gui.BatchProgress) {
	if err := batchEvent.Emit(w.Window, batchUpdate{RequestID: requestID, Progress: progress}); err != nil {
		log.Printf("推送批量进度失败: %+v", err)
	}
}

type window struct {
	*mygo.Window
	checkingClose atomic.Bool
}

func Run(version string) error {
	app := mygo.App
	app.SetName(appdir.Name)
	app.SetVersion(version)
	if !app.RequestSingleInstanceLock() {
		return nil
	}

	w := &window{}
	host, err := gui.NewHost(version, w)
	if err != nil {
		return err
	}
	closeHost := sync.OnceFunc(host.Close)
	defer closeHost()
	// 复用预览模式的路由，桌面模式只在 WebView 内处理请求。
	if err := mygo.Protocol.Handle("mygo", host.Handler()); err != nil {
		return err
	}

	app.WhenReady(func() {
		theme := host.Theme()
		w.Window = mygo.NewWindow(mygo.WindowOptions{
			Title:           appdir.Name,
			URL:             "/",
			Width:           1260,
			Height:          880,
			MinWidth:        960,
			MinHeight:       680,
			Hidden:          true,
			TitleBarStyle:   mygo.TitleBarHidden,
			TitleBarHeight:  48,
			BackgroundColor: background(theme),
		})
		if err := w.SetIcon(icon); err != nil {
			log.Printf("设置窗口图标失败: %+v", err)
		}
		w.SetWindowButtonsTheme(mygo.ThemeSource(theme))
		w.OnReadyToShow(w.activate)
		w.OnClose(func(e *mygo.CloseEvent) {
			e.PreventDefault()
			if w.checkingClose.CompareAndSwap(false, true) {
				go w.checkClose(host)
			}
		})
		app.OnSecondInstance(func([]string, string) { w.activate() })
	})
	// Windows 上 MyGo 可能在 OnQuit 之后销毁隐藏窗口时阻塞。
	// 先保存设置并释放连接，再限制原生窗口清理的等待时间。
	var exitTimer *time.Timer
	if runtime.GOOS == "windows" {
		app.OnQuit(func() {
			closeHost()
			exitTimer = time.AfterFunc(2*time.Second, func() { os.Exit(0) })
		})
	}
	err = app.Run()
	if exitTimer != nil {
		exitTimer.Stop()
	}
	return err
}

func (w *window) activate() {
	if w.IsMinimized() {
		w.Restore()
	}
	w.Show()
	w.Focus()
}

// 系统关闭按钮、Alt+F4 和窗口 API 统一等待前端合并的输入及后端保存。
// 在主线程之外等待，保证保存请求仍能调用窗口方法。
func (w *window) checkClose(h *gui.Host) {
	// Destroy 可能立即结束消息循环，清理标记不能再向窗口投递任务。
	defer w.checkingClose.Store(false)
	if h.IsBusy() {
		w.message(mygo.MessageInfo, "应用正在执行操作", "请等待当前操作完成后再关闭窗口。")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	status, err := w.Page().EvalContext(ctx, "window.deckBeforeClose?.() ?? true")
	if err != nil {
		status = "无法确认保存状态。" + err.Error()
	}
	if detail, failed := status.(string); failed {
		result, err := mygo.Dialog.Message(mygo.MessageOptions{
			Parent:             w.Window,
			Type:               mygo.MessageError,
			Title:              "保存未完成",
			Message:            "部分修改可能未保存或未生效，仍要退出吗？",
			Detail:             detail,
			Buttons:            []string{"返回检查", "仍然退出"},
			DestructiveButtons: []int{1},
		})
		if err != nil {
			log.Printf("显示保存提示失败: %+v", err)
			return
		}
		if result.Button != 1 {
			return
		}
	} else if status != true {
		return
	}
	if err := h.PrepareClose(); err != nil {
		w.message(mygo.MessageError, "暂时无法关闭窗口", err.Error())
		return
	}
	w.Destroy()
}

func (w *window) message(kind mygo.MessageType, title, message string) {
	if _, err := mygo.Dialog.Message(mygo.MessageOptions{
		Parent:  w.Window,
		Type:    kind,
		Title:   title,
		Message: message,
		Buttons: []string{"知道了"},
	}); err != nil {
		log.Printf("显示窗口提示失败: %+v", err)
	}
}

func (w *window) ChooseExecutable(title string) (string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent:  w.Window,
		Title:   title,
		Filters: []mygo.FileFilter{{Name: "桌面应用", Extensions: []string{"exe"}}},
	})
	if err != nil || len(paths) == 0 {
		return "", err
	}
	return paths[0], nil
}

func (w *window) Notify() {
	// 创建窗口前的消息由前端启动时按游标补读。
	if w.Window != nil {
		if err := notice.Emit(w.Window, true); err != nil {
			log.Printf("通知窗口失败: %+v", err)
		}
	}
}

func background(theme string) string {
	switch theme {
	case "light":
		return "#ffffff"
	case "dark":
		return "#101010"
	default:
		return "light-dark(#ffffff, #101010)"
	}
}

func (w *window) ApplyTheme(theme string) {
	w.SetWindowButtonsTheme(mygo.ThemeSource(theme))
	if err := w.SetBackgroundColor(background(theme)); err != nil {
		log.Printf("设置窗口背景失败: %+v", err)
	}
}
