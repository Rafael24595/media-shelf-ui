// Themes (ADR-0024): the themes are the files in css/themes/ besides light (the base) and
// system (light or dark as the operating system says). The page gets a stylesheet link per
// theme, their list and the configured default when it is served.

package api

import (
	"html"
	"io/fs"
	"path"
	"slices"
	"strings"

	"github.com/Rafael24595/go-log/log"
)

// themesDir holds one stylesheet per theme, named after it.
const themesDir = "css/themes"

// Themes lists the themes the page offers: system, light, then the theme files by name.
func Themes(static fs.FS) []string {
	out := []string{"system", "light"}
	files, _ := fs.Glob(static, themesDir+"/*.css")
	for _, f := range files {
		out = append(out, strings.TrimSuffix(path.Base(f), ".css"))
	}
	slices.Sort(out[2:])
	return out
}

// defaultTheme is the configured theme when the page offers it, and system otherwise (an
// unknown name is reported).
func defaultTheme(configured string, themes []string) string {
	if configured == "" {
		return "system"
	}
	if !slices.Contains(themes, configured) {
		log.Warningf("theme %q is unknown (%s): using system", configured, strings.Join(themes, ", "))
		return "system"
	}
	return configured
}

// themedPage adds to index.html the list of themes and the default (attributes of <html>)
// and a stylesheet link per theme file (in place of the <!-- themes --> comment).
func themedPage(index []byte, themes []string, def string) []byte {
	page := string(index)
	attrs := ` data-themes="` + html.EscapeString(strings.Join(themes, " ")) + `" data-theme-default="` + html.EscapeString(def) + `"`
	page = strings.Replace(page, "<html", "<html"+attrs, 1)
	var links strings.Builder
	for _, t := range themes[2:] {
		links.WriteString(`<link rel="stylesheet" href="/` + themesDir + `/` + html.EscapeString(t) + `.css">` + "\n  ")
	}
	page = strings.Replace(page, "<!-- themes -->", strings.TrimSpace(links.String()), 1)
	return []byte(page)
}
