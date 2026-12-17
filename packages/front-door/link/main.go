// The link gives the front door a fixed public HTTPS address.
//
// It joins your Tailscale network as its own device, separate from the Tailscale
// installed on the machine, so the hub's address stays private. It publishes one
// route through Tailscale Funnel: POST /alexa. The front door behind it checks
// Amazon's signatures.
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

func newHandler(target *url.URL) http.Handler {
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) { r.SetURL(target) },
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
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/alexa" {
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
	hostname := flag.String("hostname", "apollo-desk", "name of this device on your tailnet")
	dir := flag.String("dir", "", "folder for the node's identity and log (required)")
	to := flag.String("to", "http://127.0.0.1:7410", "address of the front door")
	flag.Parse()
	if *dir == "" {
		log.Fatal("-dir is required")
	}
	target, err := url.Parse(*to)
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
		log.Printf("serving https://%s/alexa", d)
	}
	srv := &http.Server{
		Handler:           newHandler(target),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	log.Fatal(srv.Serve(ln))
}
