package gui

import (
	"net/http"

	"deck/internal/harnesscfg"
)

func (h *Host) registerHarness(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/harness/inventory", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, h.harness.Inventory())
	})
	mux.HandleFunc("GET /api/harness/agents-preview", func(rw http.ResponseWriter, r *http.Request) {
		value, err := h.harness.PreviewAgents()
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/harness/sync-agents", func(rw http.ResponseWriter, r *http.Request) {
		if err := h.beginOperation("操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		defer h.endOperation()
		result, err := h.harness.SyncAgents()
		writeResult(rw, result, err)
	})
	mux.HandleFunc("GET /api/models/inventory", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, h.models.Inventory())
	})
	mux.HandleFunc("POST /api/models/detail", func(rw http.ResponseWriter, r *http.Request) {
		var target harnesscfg.ModelTarget
		if err := decodeBody(r, &target); err != nil {
			writeError(rw, err)
			return
		}
		value, err := h.models.Detail(target)
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/models/preview", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			SourceID any `json:"sourceId"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		value, err := h.models.Preview(body.SourceID)
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/models/save", configChange(h, h.models.Save))
	mux.HandleFunc("POST /api/models/delete", configChange(h, h.models.Delete))
	mux.HandleFunc("POST /api/models/reorder", configChange(h, h.models.Reorder))
	mux.HandleFunc("POST /api/models/batch", func(rw http.ResponseWriter, r *http.Request) {
		var change harnesscfg.ModelBatchChange
		if err := decodeBody(r, &change); err != nil {
			writeError(rw, err)
			return
		}
		if err := h.beginOperation("操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		defer h.endOperation()
		result, err := h.models.Batch(change)
		writeResult(rw, result, err)
	})

	mux.HandleFunc("GET /api/mcps/inventory", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, http.StatusOK, h.mcps.Inventory())
	})
	mux.HandleFunc("POST /api/mcps/refresh", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Harness any `json:"harness"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		value, err := h.mcps.Source(body.Harness)
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/mcps/detail", func(rw http.ResponseWriter, r *http.Request) {
		var target harnesscfg.McpTarget
		if err := decodeBody(r, &target); err != nil {
			writeError(rw, err)
			return
		}
		value, err := h.mcps.Detail(target)
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/mcps/preview", func(rw http.ResponseWriter, r *http.Request) {
		var body struct {
			Harness any `json:"harness"`
		}
		if err := decodeBody(r, &body); err != nil {
			writeError(rw, err)
			return
		}
		value, err := h.mcps.Preview(body.Harness)
		writeResult(rw, value, err)
	})
	mux.HandleFunc("POST /api/mcps/save", configChange(h, h.mcps.Save))
	mux.HandleFunc("POST /api/mcps/delete", configChange(h, h.mcps.Delete))
}

// 模型和 MCP 的单项写操作共用参数解析、互斥和响应格式。
func configChange[T any](h *Host, apply func(T) error) http.HandlerFunc {
	return func(rw http.ResponseWriter, r *http.Request) {
		var change T
		if err := decodeBody(r, &change); err != nil {
			writeError(rw, err)
			return
		}
		if err := h.beginOperation("操作正在执行，请稍后再试。"); err != nil {
			writeError(rw, err)
			return
		}
		defer h.endOperation()
		err := apply(change)
		writeResult(rw, map[string]bool{"ok": err == nil}, err)
	}
}
