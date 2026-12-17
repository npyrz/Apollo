package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

// door stands in for one of the front door's listeners, and keeps what it got.
type door struct {
	hits                  int
	body, sig, auth, host string
	url                   *url.URL
}

func newDoor(t *testing.T) *door {
	d := &door{}
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(r.Body)
		if err != nil {
			return
		}
		d.hits++
		d.body, d.host = string(b), r.Host
		d.sig, d.auth = r.Header.Get("Signature-256"), r.Header.Get("Authorization")
	}))
	t.Cleanup(up.Close)
	d.url, _ = url.Parse(up.URL)
	return d
}

func TestHandler(t *testing.T) {
	const public = "apollo-link.example.ts.net"
	alexa, mcp := newDoor(t), newDoor(t)
	h := newHandler(map[string]route{
		"/alexa": {target: alexa.url},
		"/mcp":   {target: mcp.url, keepHost: true},
	})

	for _, c := range []struct {
		method, path, body string
		want               int
		to                 *door
	}{
		{"POST", "/alexa", `{"a": 1}`, 200, alexa},
		{"POST", "/mcp", `{"b": 2}`, 200, mcp},
		{"GET", "/alexa", "", 405, nil},
		{"GET", "/mcp", "", 405, nil},
		{"DELETE", "/mcp", "", 405, nil},
		{"POST", "/", "{}", 404, nil},
		{"POST", "/mcp/", "{}", 404, nil},
		{"POST", "/MCP", "{}", 404, nil},
		{"POST", "/mcp/../alexa", "{}", 404, nil},
		{"POST", "/alexa/../api", "{}", 404, nil},
		{"POST", "/api/door/todos", "{}", 404, nil},
		{"GET", "/.well-known/oauth-protected-resource", "", 404, nil},
		{"POST", "/alexa", strings.Repeat("x", maxBody+1), 413, nil},
		{"POST", "/mcp", strings.Repeat("x", maxBody+1), 413, nil},
	} {
		alexa.hits, mcp.hits = 0, 0
		r := httptest.NewRequest(c.method, "https://"+public+c.path, strings.NewReader(c.body))
		r.Header.Set("Signature-256", "abc")
		r.Header.Set("Authorization", "Bearer abc")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Errorf("%s %s len %d: code %d want %d", c.method, c.path, len(c.body), w.Code, c.want)
		}
		for _, d := range []*door{alexa, mcp} {
			if (d.hits == 1) != (d == c.to) {
				t.Errorf("%s %s: reached the wrong listener, %d times", c.method, c.path, d.hits)
			}
		}
		if c.to != nil && (c.to.body != c.body || c.to.sig != "abc" || c.to.auth != "Bearer abc") {
			t.Errorf("%s: body or headers changed: %+v", c.path, c.to)
		}
	}

	// The front door uses the name to tell the public address from its own.
	if mcp.host != public {
		t.Errorf("/mcp arrived as %q, not the public name", mcp.host)
	}
	if alexa.host != alexa.url.Host {
		t.Errorf("/alexa arrived as %q, which it never did before", alexa.host)
	}
}

func TestFrontDoorOff(t *testing.T) {
	gone := newDoor(t)
	gone.url.Host = "127.0.0.1:1"
	h := newHandler(map[string]route{"/mcp": {target: gone.url, keepHost: true}})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("POST", "/mcp", strings.NewReader("{}")))
	if w.Code != http.StatusBadGateway || w.Body.Len() != 0 {
		t.Errorf("code %d, body %q", w.Code, w.Body)
	}
}
