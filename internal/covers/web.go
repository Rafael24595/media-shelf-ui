package covers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
)

// web makes the requests of every source, with the same client and User-Agent.
type web struct {
	client    *http.Client
	userAgent string
}

// getJSON decodes the answer of an API; headers are extra request headers (nil: none).
func (w *web) getJSON(ctx context.Context, address string, headers map[string]string, v any) error {
	res, err := w.get(ctx, address, headers)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }() // a response body: nothing to lose
	return json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(v)
}

// get answers the response of a successful GET; any status but 200 is an error.
func (w *web) get(ctx context.Context, address string, headers map[string]string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", w.userAgent)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := w.client.Do(req)
	if err != nil {
		// the address is left out: it may carry a key (TMDB)
		var uerr *url.Error
		if errors.As(err, &uerr) {
			return nil, fmt.Errorf("%s: %w", req.URL.Host, uerr.Err)
		}
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		_ = res.Body.Close() // not read: only the status is reported
		return nil, fmt.Errorf("%s answered %s", req.URL.Host, res.Status)
	}
	return res, nil
}
