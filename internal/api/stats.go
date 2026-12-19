package api

import (
	"net/http"
	"path/filepath"
	"time"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/images"
	"media-shelf-ui/internal/photos"
	"media-shelf-ui/internal/stats"
	"media-shelf-ui/internal/thumbs"
)

// largestImages is how many of the largest item images the figures name.
const largestImages = 5

// stats works out what the data takes on disk (ADR-0045). It walks the folders every time:
// asked only by the Storage page when it is opened, it is never stale.
func (s *server) stats(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	start := time.Now()
	data, err := stats.DataFiles(s.st.DataDir)
	if err != nil {
		return failure(err)
	}
	out := statsResponse{Data: data}
	if s.ph.Configured() {
		root := s.ph.Root()
		p := &photoStats{}
		if p.Folders, err = stats.Folders(root); err != nil {
			return failure(err)
		}
		if p.Thumbs, err = stats.Tree(filepath.Join(root, thumbs.Folder)); err != nil {
			return failure(err)
		}
		if p.Trash, err = stats.Tree(filepath.Join(root, photos.TrashFolder)); err != nil {
			return failure(err)
		}
		out.Photos = p
	}
	if s.img.Configured() {
		root := s.img.Root()
		i := &imageStats{}
		if i.Gallery, err = stats.Images(root, s.ph.Root(), largestImages); err != nil {
			return failure(err)
		}
		if i.Thumbs, err = stats.Tree(filepath.Join(root, thumbs.Folder)); err != nil {
			return failure(err)
		}
		if i.Trash, err = stats.Tree(filepath.Join(root, images.DeletedFolder)); err != nil {
			return failure(err)
		}
		out.Images = i
	}
	out.Computed = time.Now()
	out.ElapsedMS = time.Since(start).Milliseconds()
	return result.JsonOk(out)
}
