package images

import (
	"bytes"
	"image/color"
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

// The removed images are listed, restored to their item or deleted for good (ADR-0041).
func TestDeletedImages(t *testing.T) {
	root := t.TempDir()
	g := New(root)
	png := poster(t, 30, 40, color.RGBA{A: 255})
	_, err := g.Save("MOV-0001", bytes.NewReader(png), true)
	require.Nil(t, err)
	_, err = g.Save("MOV-0001", bytes.NewReader(png), false)
	require.Nil(t, err)
	require.Nil(t, g.Remove("MOV-0001", "cover.png", 0))
	require.Nil(t, g.Remove("MOV-0001", "MOV-0001-001.png", 0))

	list, err := g.DeletedList()
	require.Nil(t, err)
	assert.Equal(t, 2, len(list))
	assert.Equal(t, "MOV-0001/MOV-0001-001.png", list[0].Path)
	assert.Equal(t, "MOV-0001", list[1].ID)
	assert.Equal(t, "cover.png", list[1].Name)

	img, err := g.RestoreDeleted("MOV-0001/cover.png")
	require.Nil(t, err)
	assert.True(t, img.Cover, "a cover comes back as the cover")
	covers, _ := g.Covers()
	assert.Equal(t, "cover.png", covers["MOV-0001"])

	// another cover meanwhile: the removed one cannot come back as a second
	require.Nil(t, g.Remove("MOV-0001", "cover.png", 0))
	_, err = g.Save("MOV-0001", bytes.NewReader(png), true)
	require.Nil(t, err)
	_, err = g.RestoreDeleted("MOV-0001/cover.png")
	assert.Equal(t, ErrTaken, err)

	require.Nil(t, g.PurgeDeleted("MOV-0001/MOV-0001-001.png"))
	n, err := g.EmptyDeleted()
	require.Nil(t, err)
	assert.Equal(t, 1, n)
	list, _ = g.DeletedList()
	assert.Equal(t, 0, len(list))
	_, err = os.Stat(filepath.Join(root, DeletedFolder, "MOV-0001"))
	assert.True(t, os.IsNotExist(err), "the item's folder of removed images goes once empty")

	for _, bad := range []string{"../MOV-0001/cover.png", "MOV-0001/../x.png", "x/cover.png", "MOV-0001", "MOV-0001/a/b.png"} {
		_, err := g.DeletedFile(bad)
		assert.Equal(t, ErrNotFound, err, bad)
	}
}

// An undo (ADR-0066): the removal says where in the trash the image went, a free name there
// when one of its own name is in already; it comes back under the name it had.
func TestARemovalIsUndone(t *testing.T) {
	g := New(t.TempDir())
	png := poster(t, 30, 40, color.RGBA{A: 255})
	_, err := g.Save("MOV-0001", bytes.NewReader(png), true)
	require.Nil(t, err)
	_, err = g.Save("MOV-0001", bytes.NewReader(png), false)
	require.Nil(t, err)

	at, err := g.RemoveToTrash("MOV-0001", "MOV-0001-001.png", 0)
	require.Nil(t, err)
	assert.Equal(t, "MOV-0001/MOV-0001-001.png", at)
	_, err = g.RestoreDeleted(at)
	require.Nil(t, err)

	// one of that name already in the trash: the removed one gets another there, and comes back as its own
	bin := filepath.Join(g.root, DeletedFolder, "MOV-0001")
	require.Nil(t, os.MkdirAll(bin, 0o755))
	require.Nil(t, os.WriteFile(filepath.Join(bin, "MOV-0001-001.png"), png, 0o644))
	again, err := g.RemoveToTrash("MOV-0001", "MOV-0001-001.png", 0)
	require.Nil(t, err)
	assert.Equal(t, "MOV-0001/MOV-0001-001-2.png", again)
	img, err := g.RestoreDeletedAs(again, "MOV-0001-001.png")
	require.Nil(t, err)
	assert.Equal(t, "MOV-0001-001.png", img.Name, "its own name, not the trash's")

	_, err = g.RestoreDeletedAs("MOV-0001/MOV-0001-001.png", "../x.png")
	assert.ErrorIs(t, ErrNotFound, err, "not a name of an image")
	_, err = g.RestoreDeletedAs("MOV-0001/MOV-0001-001.png", "MOV-0001-009.jpg")
	assert.ErrorIs(t, ErrNotFound, err, "not of its kind")
}
