package web

import (
	"testing"
	"testing/fstest"

	"github.com/Rafael24595/go-assert/assert"
)

func TestAnInterfaceWithoutItsScriptsIsNotBuilt(t *testing.T) {
	t.Parallel()
	assert.ErrorIs(t, ErrNotBuilt, built(fstest.MapFS{"index.html": {}, "css/base.css": {}}))
	assert.Nil(t, built(fstest.MapFS{"index.html": {}, "js/main.js": {}}))
}
