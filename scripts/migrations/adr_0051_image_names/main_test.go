package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func write(t *testing.T, path string, age time.Duration) {
	t.Helper()
	require.Nil(t, os.MkdirAll(filepath.Dir(path), 0o755))
	require.Nil(t, os.WriteFile(path, []byte("x"), 0o644))
	when := time.Now().Add(-age)
	require.Nil(t, os.Chtimes(path, when, when))
}

func names(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	require.Nil(t, err)
	var out []string
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return out
}

func TestMigrate(t *testing.T) {
	root, photos := t.TempDir(), t.TempDir()
	item := filepath.Join(root, "MOV-0117")
	write(t, filepath.Join(item, "cover.jpg"), time.Hour)
	write(t, filepath.Join(item, "MV5BNTI1ZmUz_V1.JPEG"), 3*time.Hour)
	write(t, filepath.Join(item, "former-cover.jpg"), 2*time.Hour)
	write(t, filepath.Join(item, "MOV-0117-002.png"), 4*time.Hour)
	write(t, filepath.Join(root, ".deleted", "MOV-0117", "MOV-0117-005.jpg"), time.Hour)
	write(t, filepath.Join(root, ".deleted", "MOV-0117", "former-cover-2.jpg"), time.Hour)
	// a photo linked from the photo folder keeps its name
	write(t, filepath.Join(photos, "1000237119.jpg"), time.Hour)
	require.Nil(t, os.Link(filepath.Join(photos, "1000237119.jpg"), filepath.Join(item, "1000237119.jpg")))
	// unless it was a cover replaced: its name no longer tells which photo it is
	write(t, filepath.Join(photos, "PXL_9.jpg"), time.Hour)
	require.Nil(t, os.MkdirAll(filepath.Join(root, "SER-0002"), 0o755))
	require.Nil(t, os.Link(filepath.Join(photos, "PXL_9.jpg"), filepath.Join(root, "SER-0002", "former-cover-2.jpg")))
	write(t, filepath.Join(root, "GAM-0001", "Front Box.png"), time.Hour)
	write(t, filepath.Join(root, ".thumbs", "MOV-0117", "former-cover.jpg-1.jpg"), time.Hour)

	renames, err := plan(root)
	require.Nil(t, err)
	assert.DeepEqual(t, []rename{
		{dir: filepath.Join(root, "GAM-0001"), from: "Front Box.png", to: "GAM-0001-001.png"},
		{dir: item, from: "MV5BNTI1ZmUz_V1.JPEG", to: "MOV-0117-006.jpg"},
		{dir: item, from: "former-cover.jpg", to: "MOV-0117-007.jpg"},
		{dir: filepath.Join(root, "SER-0002"), from: "former-cover-2.jpg", to: "SER-0002-001.jpg"},
	}, renames, "after the highest number, the trash's too, the oldest first")
	assert.DeepEqual(t, []string{"1000237119.jpg", "MOV-0117-002.png", "MV5BNTI1ZmUz_V1.JPEG", "cover.jpg", "former-cover.jpg"}, names(t, item), "planning renames nothing")

	require.Nil(t, apply(renames))
	assert.DeepEqual(t, []string{"1000237119.jpg", "MOV-0117-002.png", "MOV-0117-006.jpg", "MOV-0117-007.jpg", "cover.jpg"}, names(t, item))
	assert.DeepEqual(t, []string{"MOV-0117-005.jpg", "former-cover-2.jpg"}, names(t, filepath.Join(root, ".deleted", "MOV-0117")), "the trash is left alone")

	again, err := plan(root)
	require.Nil(t, err)
	assert.Equal(t, 0, len(again), "run twice, nothing more to do")
}

func TestMigrateRenamesNothingWhenANameIsTaken(t *testing.T) {
	root := t.TempDir()
	item := filepath.Join(root, "MOV-0001")
	write(t, filepath.Join(item, "a.jpg"), 2*time.Hour)
	write(t, filepath.Join(item, "b.jpg"), time.Hour)
	renames, err := plan(root)
	require.Nil(t, err)
	assert.DeepEqual(t, []rename{
		{dir: item, from: "a.jpg", to: "MOV-0001-001.jpg"},
		{dir: item, from: "b.jpg", to: "MOV-0001-002.jpg"},
	}, renames)

	write(t, filepath.Join(item, "MOV-0001-002.JPG"), time.Hour) // appears meanwhile, in another case
	assert.NotNil(t, apply(renames))
	assert.DeepEqual(t, []string{"MOV-0001-002.JPG", "a.jpg", "b.jpg"}, names(t, item), "nothing renamed, nothing replaced")
}
