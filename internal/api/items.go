// Handlers for the schema, the data files and validation.

package api

import (
	"encoding/json"
	"net/http"

	"github.com/Rafael24595/go-web/router"
	"github.com/Rafael24595/go-web/router/result"
)

func (s *server) schema(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	sch, err := s.st.Schema()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(json.RawMessage(sch.Raw))
}

func (s *server) list(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	c, err := s.st.List(r.PathValue("media"))
	if err != nil {
		return failure(err)
	}
	withVersion(w, c.Version)
	return result.JsonOk(c)
}

func (s *server) create(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.Create(r.PathValue("media"), ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOks(http.StatusCreated, itemResponse{Item: item, Version: v})
}

func (s *server) update(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body fieldsBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	item, v, err := s.st.Update(r.PathValue("media"), r.PathValue("id"), ifMatch(r), body.Fields)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOk(itemResponse{Item: item, Version: v})
}

func (s *server) reviewed(w http.ResponseWriter, r *http.Request, _ *router.Context) result.Result {
	var body reviewedBody
	if err := decode(r, &body); err != nil {
		return failure(err)
	}
	n, v, err := s.st.SetReviewed(r.PathValue("media"), ifMatch(r), body.IDs, body.Value)
	if err != nil {
		return failure(err)
	}
	withVersion(w, v)
	return result.JsonOk(reviewedResponse{Changed: n, Version: v})
}

func (s *server) manifest(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	m, err := s.st.Manifest()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(m)
}

func (s *server) validate(_ http.ResponseWriter, _ *http.Request, _ *router.Context) result.Result {
	rep, err := s.st.Validate()
	if err != nil {
		return failure(err)
	}
	return result.JsonOk(rep)
}
