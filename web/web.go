// Package web embeds the static user interface: HTML, CSS and the JavaScript that
// `npm run build` compiles from web/src into static/js (ADR-0018). static/js is not in the
// repository, and Go compiles without it (its tests and the shared CI need no Node); FS
// refuses to serve an interface that was never built.
package web

import (
	"embed"
	"errors"
	"io/fs"
)

//go:embed static
var files embed.FS

// ErrNotBuilt is FS's answer when the embedded interface has no scripts.
var ErrNotBuilt = errors.New("the interface was not built: run `npm ci && npm run build` in web/ and compile again")

// entry is the script index.html loads: without it nothing works.
const entry = "js/main.js"

// FS returns the static files rooted at static/, or ErrNotBuilt when static/js was not built
// before compiling.
func FS() (fs.FS, error) {
	sub, err := fs.Sub(files, "static")
	if err != nil {
		return nil, err
	}
	return sub, built(sub)
}

// built tells whether an interface has its scripts.
func built(ui fs.FS) error {
	if _, err := fs.Stat(ui, entry); err != nil {
		return ErrNotBuilt
	}
	return nil
}
