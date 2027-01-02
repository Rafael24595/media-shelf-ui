package api

import (
	"net/http"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"

	"media-shelf-ui/internal/profile"
)

// profileGet works the owner's taste profile out of the collection, when asked (ADR-0078).
func (s *server) profileGet(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	sch, err := s.st.Schema()
	if err != nil {
		return failure(err)
	}
	var inputs []profile.Input
	for _, media := range sch.MediaTypeKeys() {
		c, err := s.st.List(media)
		if err != nil {
			return failure(err)
		}
		inputs = append(inputs, profile.Input{Media: media, Columns: sch.Header(media), Rows: c.Items})
	}
	return result.JsonOk(profile.Compute(inputs))
}
