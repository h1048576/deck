package gui

import (
	_ "embed"
	"encoding/json"
	"strings"

	"deck/internal/settings"
)

//go:embed scripts/droid-wide/content-width.js
var droidContentWidthSource string

//go:embed scripts/droid-wide/composer.js
var droidComposerSource string

//go:embed scripts/droid-wide/model-filter.js
var droidModelFilterSource string

// droidInjectionSource builds Droid's combined style/terminal/sidebar script.
func droidInjectionSource(s settings.DroidSettings) string {
	width := s.Width
	if !isAutoSize(s.Width) {
		width = "min(100%, " + s.Width + ")"
	}
	maxWidth := "100%"
	if s.MaxWidth != "none" {
		maxWidth = "min(100%, " + s.MaxWidth + ")"
	}
	hideLocalMerge := ""
	if s.HideLocalMerge {
		hideLocalMerge = `[data-testid="changes-primary-cta"],[data-testid="changes-primary-cta-caret"] {display:none !important;}`
	}
	hideGitDiff := ""
	if s.HideGitDiff {
		hideGitDiff = `[data-testid="composer-diff-stat-pill"] {display:none !important;}`
	}
	css := `:root,body,body *:not(.xterm, .xterm *) { font-family:` + s.FontFamily + ` !important;font-size:` + itoa(s.FontSize) + `px !important; }
    [data-droid-wide-content],[data-new-session-composer-v2="true"] { box-sizing:border-box !important;min-width:0 !important;width:` + width + ` !important;max-width:` + maxWidth + ` !important; }
    [data-new-session-centered-stage] > :has(> [data-new-session-composer-v2="true"]) { box-sizing:border-box !important;min-width:0 !important;width:100% !important;max-width:100% !important; }
    [data-testid="chat-composer-wrapper"] > [data-direction="row"][data-flex-row="true"]:first-child,
    [data-testid="chat-composer-wrapper"] [contenteditable="true"][role="textbox"] { box-sizing:border-box !important;height:` + s.ChatHeight + ` !important;min-height:` + s.ChatHeight + ` !important;max-height:` + s.ChatHeight + ` !important; }
    ` + hideLocalMerge + `
    ` + hideGitDiff
	var sb strings.Builder
	sb.WriteString(`(() => {
    const apply = () => {
      let style = document.getElementById('droid-wide-ui-override');
      if (!style) { style = document.createElement('style'); style.id = 'droid-wide-ui-override'; (document.head || document.documentElement).appendChild(style); }
      style.textContent = `)
	sb.WriteString(jsString(css))
	sb.WriteString(`;
      `)
	sb.WriteString(terminalInjection("droid", s))
	sb.WriteString(`;
      `)
	sb.WriteString(droidSidebarInjection(s.SidebarWidth))
	sb.WriteString(`;
      `)
	sb.WriteString(strings.TrimSpace(droidComposerSource))
	sb.WriteString(";\n")
	sb.WriteString(composerUsageInjection(settings.Droid))
	sb.WriteString(";\n")
	patterns, _ := json.Marshal(s.HiddenModelPatterns)
	sb.WriteString(strings.ReplaceAll(droidModelFilterSource, "__DECK_HIDDEN_MODEL_PATTERNS__", string(patterns)))
	sb.WriteString(`;
      return `)
	sb.WriteString(strings.TrimSpace(droidContentWidthSource))
	sb.WriteString(`;
    };
    if (document.documentElement) return apply();
    document.addEventListener('DOMContentLoaded', apply, {once:true}); return true;
  })()`)
	return withApplicationStyle(settings.Droid, s, sb.String())
}
