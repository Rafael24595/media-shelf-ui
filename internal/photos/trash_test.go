package photos

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
	"github.com/Rafael24595/go-assert/require"
)

func TestTrashAndRestore(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "review", "processed", "box.jpg"))
	write(t, filepath.Join(root, "pending", "IMG_1.jpg"))
	l := New(root)

	got, err := l.Trash("box.jpg", "")
	require.Nil(t, err)
	assert.Equal(t, "review/processed/box.jpg", got.Path)
	assert.Equal(t, "review/processed", got.Folder)
	_, err = l.Find("box.jpg")
	assert.ErrorIs(t, ErrNotFound, err, "a photo in the trash is not found by name")
	list, err := l.List()
	require.Nil(t, err)
	assert.Size(t, 1, list, "nor listed with the others")
	_, err = l.Trash("box.jpg", "")
	assert.ErrorIs(t, ErrNotFound, err, "it is not in the folders any more")

	// a second box.jpg from the same folder keeps the first one in the trash
	write(t, filepath.Join(root, "review", "processed", "box.jpg"))
	again, err := l.Trash("box.jpg", "")
	require.Nil(t, err)
	assert.Equal(t, "review/processed/box~2.jpg", again.Path)
	assert.Equal(t, "box.jpg", again.Name, "it goes back with its own name")

	trash, err := l.TrashList()
	require.Nil(t, err)
	require.Size(t, 2, trash)
	assert.Equal(t, "box.jpg", trash[1].Name)

	p, err := l.Restore("review/processed/box.jpg")
	require.Nil(t, err)
	assert.Equal(t, "review/processed", p.Folder)
	_, err = os.Stat(filepath.Join(root, "review", "processed", "box.jpg"))
	assert.Nil(t, err, "restored where it was")
	_, err = l.Restore("review/processed/box~2.jpg")
	assert.ErrorIs(t, ErrTaken, err, "its name is taken again")

	require.Nil(t, l.Purge("review/processed/box~2.jpg"))
	trash, err = l.TrashList()
	require.Nil(t, err)
	assert.Size(t, 0, trash)
}

func TestTrashPathsStayInTheTrash(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "pending", "IMG_1.jpg"))
	write(t, filepath.Join(root, "secret.jpg"))
	l := New(root)
	_, err := l.Trash("IMG_1.jpg", "")
	require.Nil(t, err)
	for _, bad := range []string{"", "../secret.jpg", "pending/../../secret.jpg", "/pending/IMG_1.jpg", `pending\IMG_1.jpg`, "elsewhere/IMG_1.jpg", "pending/notes.txt", "pending/./IMG_1.jpg"} {
		_, err := l.TrashFile(bad)
		assert.ErrorIs(t, ErrNotFound, err, "TrashFile(%q)", bad)
		assert.ErrorIs(t, ErrNotFound, l.Purge(bad), "Purge(%q)", bad)
		_, err = l.Restore(bad)
		assert.ErrorIs(t, ErrNotFound, err, "Restore(%q)", bad)
	}
	_, err = os.Stat(filepath.Join(root, "secret.jpg"))
	assert.Nil(t, err)
}

func TestEmptyTrash(t *testing.T) {
	root := t.TempDir()
	l := New(root)
	n, err := l.EmptyTrash()
	require.Nil(t, err)
	assert.Equal(t, 0, n, "no trash yet")
	for _, name := range []string{"a.jpg", "b.jpg"} {
		write(t, filepath.Join(root, "pending", name))
		_, err := l.Trash(name, "")
		require.Nil(t, err)
	}
	n, err = l.EmptyTrash()
	require.Nil(t, err)
	assert.Equal(t, 2, n)
	list, err := l.TrashList()
	require.Nil(t, err)
	assert.Size(t, 0, list)
}

// TestTrashInAFolder: with a folder, the photo of that name there goes, not its namesake
// elsewhere (ADR-0080).
func TestTrashInAFolder(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "review", "A.jpg"))
	write(t, filepath.Join(root, "review", "processed", "A.jpg"))
	l := New(root)

	n, err := l.Namesakes("A.jpg")
	require.Nil(t, err)
	assert.Equal(t, 2, n)

	got, err := l.Trash("A.jpg", "review/processed")
	require.Nil(t, err)
	assert.Equal(t, "review/processed", got.Folder)
	_, err = os.Stat(filepath.Join(root, "review", "A.jpg"))
	assert.Nil(t, err, "the one in review/ must stay: %v", err)
	_, err = os.Stat(filepath.Join(root, "review", "processed", "A.jpg"))
	assert.True(t, os.IsNotExist(err), "the one in review/processed/ must go")

	_, err = l.Trash("A.jpg", "pending")
	assert.ErrorIs(t, ErrNotFound, err, "no photo of that name in that folder")
	n, _ = l.Namesakes("A.jpg")
	assert.Equal(t, 1, n)
}
