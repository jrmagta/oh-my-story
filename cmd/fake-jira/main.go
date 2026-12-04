// Command fake-jira serves internal/jira/jiratest's fake Jira for the browser
// tests (web/playwright.config.ts). It accepts the token jiratest.Token.
package main

import (
	"log"
	"net/http"
	"os"
	"time"

	"github.com/jrmagta/oh-my-story/internal/jira/jiratest"
)

func main() {
	addr := "127.0.0.1:18090"
	if len(os.Args) > 1 {
		addr = os.Args[1]
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.Handle("/", jiratest.New())
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Printf("fake Jira on http://%s", addr)
	log.Fatal(srv.ListenAndServe())
}
