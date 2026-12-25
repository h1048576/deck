package gui

import (
	"fmt"
	"net/http"
	"strings"

	"deck/internal/settings"
)

func (h *Host) registerSettings(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/open-at-login", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Enabled any `json:"enabled"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		previous := h.startup.Enabled()
		enabled, err := h.startup.Set(body.Enabled)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.OpenAtLogin = &enabled
			return current
		}); err != nil {
			if _, rollbackErr := h.startup.Set(previous); rollbackErr != nil {
				h.pushNotice(JobResult{Success: false, Message: rollbackErr.Error()})
			}
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, enabled)
	})
	mux.HandleFunc("POST /api/save", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FeatureID any            `json:"featureId"`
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
		parsed, err := settings.ParseSettings(body.Settings, id)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.Applications[id] = parsed
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, h.store.Prefs().Applications[id])
	})
	mux.HandleFunc("POST /api/theme", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Theme string `json:"theme"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		if body.Theme != "system" && body.Theme != "light" && body.Theme != "dark" {
			writeError(rw, fmt.Errorf("主题无效"))
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.Theme = body.Theme
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		h.window.ApplyTheme(body.Theme)
		writeJSON(rw, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("POST /api/appearance", func(rw http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		appearance, err := settings.ParseAppearance(body)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.Appearance = appearance
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, appearance)
	})
	mux.HandleFunc("POST /api/harness-settings", func(rw http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		harness, err := settings.ParseHarnessSettings(body)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.Harness = harness
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, harness)
	})
	mux.HandleFunc("POST /api/startup-mode", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Mode string `json:"mode"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		if body.Mode != "default" && body.Mode != "maximized" {
			writeError(rw, fmt.Errorf("启动方式无效"))
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.StartupMode = body.Mode
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /api/terminal", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, map[string]any{"configs": terminalConfigs(h.store.Prefs().Terminal.SettingsPaths)})
	})
	mux.HandleFunc("POST /api/terminal", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FontFamily string `json:"fontFamily"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		fontFamily := strings.TrimSpace(body.FontFamily)
		if !settings.ValidFontFamily(fontFamily) {
			writeError(rw, fmt.Errorf("%s", settings.FontFamilyError))
			return
		}
		h.terminalMu.Lock()
		defer h.terminalMu.Unlock()
		if err := h.store.UpdateNow(func(current settings.Preferences) settings.Preferences {
			current.Terminal.FontFamily = fontFamily
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, applyTerminalFont(h.store.Prefs().Terminal.SettingsPaths, fontFamily))
	})
	mux.HandleFunc("POST /api/terminal-font-size", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FontSize float64 `json:"fontSize"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		fontSize := int(body.FontSize)
		if body.FontSize != float64(fontSize) || !settings.ValidTerminalFontSize(fontSize) {
			writeError(rw, fmt.Errorf("%s", settings.TerminalFontSizeError))
			return
		}
		h.terminalMu.Lock()
		defer h.terminalMu.Unlock()
		if err := h.store.UpdateNow(func(current settings.Preferences) settings.Preferences {
			current.Terminal.FontSize = fontSize
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, applyTerminalFontSize(h.store.Prefs().Terminal.SettingsPaths, fontSize))
	})
	mux.HandleFunc("POST /api/terminal-font-weight", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			FontWeight float64 `json:"fontWeight"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		fontWeight := int(body.FontWeight)
		if body.FontWeight != float64(fontWeight) || !settings.ValidTerminalFontWeight(fontWeight) {
			writeError(rw, fmt.Errorf("%s", settings.TerminalFontWeightError))
			return
		}
		h.terminalMu.Lock()
		defer h.terminalMu.Unlock()
		if err := h.store.UpdateNow(func(current settings.Preferences) settings.Preferences {
			current.Terminal.FontWeight = fontWeight
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, applyTerminalFontWeight(h.store.Prefs().Terminal.SettingsPaths, fontWeight))
	})
	mux.HandleFunc("POST /api/terminal-window-size", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			WindowSize string `json:"windowSize"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		cols, rows, windowSize, ok := settings.ParseWindowSize(body.WindowSize)
		if !ok {
			writeError(rw, fmt.Errorf("%s", settings.WindowSizeError))
			return
		}
		h.terminalMu.Lock()
		defer h.terminalMu.Unlock()
		if err := h.store.UpdateNow(func(current settings.Preferences) settings.Preferences {
			current.Terminal.WindowSize = windowSize
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, applyTerminalWindowSize(h.store.Prefs().Terminal.SettingsPaths, cols, rows))
	})
	mux.HandleFunc("POST /api/menu-order", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Order any `json:"order"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		order, err := settings.ParseMenuOrder(body.Order)
		if err != nil {
			writeError(rw, err)
			return
		}
		if err := <-h.store.Update(func(current settings.Preferences) settings.Preferences {
			current.MenuOrder = order
			return current
		}); err != nil {
			writeError(rw, err)
			return
		}
		writeJSON(rw, http.StatusOK, order)
	})
}
