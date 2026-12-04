package gui

import _ "embed"

//go:embed scripts/composer-usage.js
var composerUsageSource string

func composerUsageInjection(id string) string {
	return "(" + composerUsageSource + ")(" + jsString(id) + ")"
}
