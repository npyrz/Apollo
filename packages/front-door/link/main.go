// The link gives the front door a fixed public HTTPS address.
//
// It joins your Tailscale network as its own device, separate from the Tailscale
// installed on the machine, so the hub's address stays private. It publishes two
// routes through Tailscale Funnel: POST /alexa and POST /mcp. The front door
// behind it checks Amazon's signatures on the first, and Claude's key on the
// second.
package main

import (
	"errors"
	"flag"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"tailscale.com/tsnet"
)

const (
	maxBody      = 64 << 10 // matches the front door's own limit
	startTimeout = 90 * time.Second
)

// route is one public path, and the front door's address for it.
type route struct {
	target *url.URL
	// keepHost passes on the public name the caller used. The front door checks
	// it, so a listener that only this computer may use stays shut even if a
	// route is pointed at it by mistake.
	keepHost bool
}

func (t route) proxy() http.Handler {
	return &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(t.target)
			if t.keepHost {
				r.Out.Host = r.In.Host
			}
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				w.WriteHeader(http.StatusRequestEntityTooLarge)
				return
			}
			log.Printf("front door unavailable: %v", err)
			w.WriteHeader(http.StatusBadGateway)
		},
	}
}

// newHandler answers the paths in routes exactly as written, and nothing else.
func newHandler(routes map[string]route) http.Handler {
	proxies := make(map[string]http.Handler, len(routes))
	for path, t := range routes {
		proxies[path] = t.proxy()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxy, ok := proxies[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		proxy.ServeHTTP(w, r)
	})
}

func main() {
	hostname := flag.String("hostname", "apollo-link", "name of this device on your tailnet")
	dir := flag.String("dir", "", "folder for the node's identity and log (required)")
	to := flag.String("to", "http://127.0.0.1:7410", "address of the front door for Alexa")
	mcp := flag.String("mcp", "http://127.0.0.1:7411", "address of the front door for Claude")
	flag.Parse()
	if *dir == "" {
		log.Fatal("-dir is required")
	}
	alexaTarget, err := url.Parse(*to)
	if err != nil {
		log.Fatal(err)
	}
	mcpTarget, err := url.Parse(*mcp)
	if err != nil {
		log.Fatal(err)
	}
	state := filepath.Join(*dir, "state")
	if err := os.MkdirAll(state, 0o700); err != nil {
		log.Fatal(err)
	}
	f, err := os.OpenFile(filepath.Join(*dir, "funnel.log"), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		log.Fatal(err)
	}
	log.SetOutput(f)

	s := &tsnet.Server{Dir: state, Hostname: *hostname, UserLogf: log.Printf}
	// Create a file called "verbose" in -dir to log everything Tailscale does.
	if _, err := os.Stat(filepath.Join(*dir, "verbose")); err == nil {
		s.Logf = log.Printf
	}
	defer s.Close()
	// Connecting can stall. Quit so the scheduled task starts a fresh attempt.
	stalled := time.AfterFunc(startTimeout, func() {
		log.Fatalf("not connected after %v, quitting to try again", startTimeout)
	})
	ln, err := s.ListenFunnel("tcp", ":443", tsnet.FunnelOnly())
	if err != nil {
		log.Fatalf("funnel: %v", err)
	}
	stalled.Stop()
	for _, d := range s.CertDomains() {
		log.Printf("serving https://%s/alexa and https://%s/mcp", d, d)
	}
	srv := &http.Server{
		Handler: newHandler(map[string]route{
			"/alexa": {target: alexaTarget},
			"/mcp":   {target: mcpTarget, keepHost: true},
		}),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	log.Fatal(srv.Serve(ln))
}
