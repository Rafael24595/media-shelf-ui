package stats

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func put(t *testing.T, path string, size int) {
	t.Helper()
	require.Nil(t, os.MkdirAll(filepath.Dir(path), 0o755))
	require.Nil(t, os.WriteFile(path, make([]byte, size), 0o644))
}

func TestDataFilesCountTheRowsOfCSVFiles(t *testing.T) {
	dir := t.TempDir()
	require.Nil(t, os.WriteFile(filepath.Join(dir, "movies.csv"), []byte("id,synopsis\nMOV-0001,\"two\nlines\"\nMOV-0002,x\n"), 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "empty.csv"), nil, 0o644))
	require.Nil(t, os.WriteFile(filepath.Join(dir, "shelf.json"), []byte("{}"), 0o644))
	put(t, filepath.Join(dir, ".hidden"), 3)
	put(t, filepath.Join(dir, "sub", "x.csv"), 3)

	files, err := DataFiles(dir)
	require.Nil(t, err)
	require.Size(t, 3, files, "hidden files and folders are left out")
	assert.Equal(t, "empty.csv", files[0].Name)
	assert.Equal(t, 0, files[0].Rows)
	assert.Equal(t, "movies.csv", files[1].Name)
	assert.Equal(t, 2, files[1].Rows, "a quoted line break is one record; the header is not counted")
	assert.Equal(t, int64(44), files[1].Bytes)
	assert.Equal(t, 0, files[2].Rows, "only CSV files have rows")
}

func TestTreeAndFolders(t *testing.T) {
	root := t.TempDir()
	put(t, filepath.Join(root, "a.jpg"), 1)
	put(t, filepath.Join(root, "pending", "b.jpg"), 10)
	put(t, filepath.Join(root, "pending", "c.jpg"), 20)
	put(t, filepath.Join(root, "review", "processed", "d.jpg"), 5)
	put(t, filepath.Join(root, ".thumbs", "e.jpg"), 100)
	put(t, filepath.Join(root, ".trash", "pending", "f.jpg"), 1000)

	folders, err := Folders(root)
	require.Nil(t, err)
	assert.DeepEqual(t, []Folder{
		{Name: "", Usage: Usage{1, 1}},
		{Name: "pending", Usage: Usage{2, 30}},
		{Name: "review/processed", Usage: Usage{1, 5}},
	}, folders, "hidden folders are left out")

	trash, err := Tree(filepath.Join(root, ".trash"))
	require.Nil(t, err)
	assert.Equal(t, Usage{1, 1000}, trash)
	all, err := Tree(root)
	require.Nil(t, err)
	assert.Equal(t, Usage{6, 1136}, all, "a tree counts hidden folders too")

	none, err := Tree(filepath.Join(root, "missing"))
	require.Nil(t, err)
	assert.Equal(t, Usage{}, none, "a missing folder is empty")
	nothing, err := Folders("")
	require.Nil(t, err)
	assert.Size(t, 0, nothing)
}

func TestImages(t *testing.T) {
	root, photos := t.TempDir(), t.TempDir()
	put(t, filepath.Join(root, "MOV-0001", "cover.jpg"), 300)
	put(t, filepath.Join(root, "MOV-0001", "back.jpg"), 100)
	put(t, filepath.Join(root, "MOV-0002", "cover.jpg"), 50)
	put(t, filepath.Join(root, "GAM-0001", "cover.png"), 70)
	require.Nil(t, os.MkdirAll(filepath.Join(root, "GAM-0002"), 0o755))
	put(t, filepath.Join(root, ".deleted", "MOV-0003", "x.jpg"), 999)
	put(t, filepath.Join(root, ".thumbs", "y.jpg"), 999)
	// a photo linked as an image takes no space of its own; a copy with the same name does
	put(t, filepath.Join(photos, "review", "processed", "PXL_1.jpg"), 40)
	require.Nil(t, os.Link(filepath.Join(photos, "review", "processed", "PXL_1.jpg"), filepath.Join(root, "GAM-0001", "PXL_1.jpg")))
	put(t, filepath.Join(photos, "pending", "PXL_2.jpg"), 40)
	put(t, filepath.Join(root, "GAM-0001", "PXL_2.jpg"), 40)

	g, err := Images(root, photos, 2)
	require.Nil(t, err)
	assert.Equal(t, Usage{3, 450}, g.ByPrefix["MOV"])
	assert.Equal(t, Usage{3, 150}, g.ByPrefix["GAM"])
	assert.Equal(t, 2, g.Items["MOV"])
	assert.Equal(t, 1, g.Items["GAM"], "a folder without images is not counted")
	assert.Equal(t, Usage{1, 40}, g.Shared)
	assert.DeepEqual(t, map[string]Usage{"GAM": {1, 40}}, g.SharedByPrefix, "the shared image is one of GAM's")
	assert.DeepEqual(t, []Image{{"MOV-0001", "cover.jpg", 300}, {"MOV-0001", "back.jpg", 100}}, g.Largest)

	empty, err := Images(filepath.Join(root, "missing"), "", 5)
	require.Nil(t, err)
	assert.Size(t, 0, empty.Largest)
}
