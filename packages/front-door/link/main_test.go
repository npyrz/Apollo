package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestHandler(t *testing.T) {
	var hits int
	var body, sig string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(r.Body)
		if err != nil {
			return
		}
		hits++
		body, sig = string(b), r.Header.Get("Signature-256")
	}))
	defer up.Close()
	u, _ := url.Parse(up.URL)
	h := newHandler(u)

	for _, c := range []struct {
		method, path, body string
		want               int
		forwarded          bool
	}{
		{"POST", "/alexa", `{"a": 1}`, 200, true},
		{"GET", "/alexa", "", 405, false},
		{"POST", "/", "{}", 404, false},
		{"POST", "/alexa/../api", "{}", 404, false},
		{"POST", "/alexa", strings.Repeat("x", maxBody+1), 413, false},
	} {
		hits = 0
		r := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body))
		r.Header.Set("Signature-256", "abc")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want || (hits == 1) != c.forwarded {
			t.Errorf("%s %s len %d: code %d want %d, hits %d", c.method, c.path, len(c.body), w.Code, c.want, hits)
		}
		if c.forwarded && (body != c.body || sig != "abc") {
			t.Errorf("body or signature changed: %q %q", body, sig)
		}
	}
}
