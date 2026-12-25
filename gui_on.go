//go:build !nogui

package main

import "deck/internal/desktop"

func runGUI(version string) error {
	return desktop.Run(version)
}
