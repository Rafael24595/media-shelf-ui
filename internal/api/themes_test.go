package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
)

func themedStatic() fstest.MapFS {
	return fstest.MapFS{
		"index.html":           {Data: []byte("<!doctype html>\n<html lang=\"en\">\n<head>\n  <!-- themes -->\n</head>shell")},
		"css/themes/dark.css":  {Data: []byte(":root[data-theme=\"dark\"] {}")},
		"css/themes/win95.css": {Data: []byte(":root[data-theme=\"win95\"] {}")},
		"css/base.css":         {Data: []byte(":root {}")},
	}
}

func TestThemesAreTheFilesBesidesSystemAndLight(t *testing.T) {
	assert.DeepEqual(t, []string{"system", "light", "dark", "win95"}, Themes(themedStatic()))
	assert.DeepEqual(t, []string{"system", "light"}, Themes(fstest.MapFS{}))
}

func TestTheDefaultThemeMustBeOffered(t *testing.T) {
	themes := []string{"system", "light", "dark"}
	assert.Equal(t, "system", defaultTheme("", themes))
	assert.Equal(t, "dark", defaultTheme("dark", themes))
	assert.Equal(t, "system", defaultTheme("vaporwave", themes), "an unknown theme falls back to system")
}

func TestThePageCarriesTheThemes(t *testing.T) {
	for _, path := range []string{"/", "/movies", "/wishlist/WSH-0001"} {
		rec := httptest.NewRecorder()
		appShell(themedStatic(), "win95").ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		page := rec.Body.String()
		assert.Equal(t, http.StatusOK, rec.Code, path)
		assert.Inside(t, `<html data-themes="system light dark win95" data-theme-default="win95" lang="en">`, page, path)
		assert.Inside(t, `<link rel="stylesheet" href="/css/themes/dark.css">`, page, path)
		assert.Inside(t, `<link rel="stylesheet" href="/css/themes/win95.css">`, page, path)
		assert.False(t, strings.Contains(page, "<!-- themes -->"), path)
	}
	rec := httptest.NewRecorder()
	appShell(themedStatic(), "nope").ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	assert.Inside(t, `data-theme-default="system"`, rec.Body.String())
}

func TestTheRealPageHasAPlaceForTheThemes(t *testing.T) {
	index, err := os.ReadFile("../../web/static/index.html")
	if err != nil {
		t.Skip("no web/static/index.html")
	}
	assert.Inside(t, "<!-- themes -->", string(index))
	assert.Inside(t, "<html lang=", string(index))
}
