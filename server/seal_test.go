package main

// A sealed log across two server copies that share a bucket
// (docs/units/log-boundaries.md, item 1): the copy that did not seal
// refuses a write to the sealed log and names the log that continues it,
// still serves the log's reads, and refuses a write elsewhere that read
// the sealed log.

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"rustwasm/server/store"
)

func TestASealedLogRefusesWritesOnEveryCopy(t *testing.T) {
	shared := store.NewMemory()
	a, _, baseA := copyOver(t, shared, "")
	_, _, baseB := copyOver(t, shared, "")
	if code, out := intentPost(t, baseA, "notes", map[string]any{"key": "desk/1", "ops": []any{writeNote("n1", "Before the move.")}}); code != 200 {
		t.Fatalf("a note before the seal: %d %v", code, out)
	}
	continues := map[string]string{"note": "notes-2", "notes": "notes-2"}
	at, err := a.kept().Seal("notes", continues, "sha256:table", "move")
	if err != nil || at != 2 {
		t.Fatalf("the seal: %d %v", at, err)
	}
	if _, err := a.kept().Seal("notes", continues, "sha256:table", "move"); err == nil {
		t.Fatal("a second seal landed")
	}
	time.Sleep(store.FreshnessWindow + 100*time.Millisecond)

	for _, base := range []string{baseA, baseB} {
		code, out := intentPost(t, base, "notes", map[string]any{"key": "desk/2", "ops": []any{writeNote("n2", "After the move.")}})
		raw, _ := out["raw"].(string)
		if code != http.StatusServiceUnavailable || !strings.Contains(raw, "notes-2") {
			t.Errorf("a write to the sealed log: %d %v", code, out)
		}
		code, _, body := httpGet(t, base+"/logs/notes")
		if code != 200 || !strings.Contains(body, `"sealed":{"seq":2`) || !strings.Contains(body, "n1") {
			t.Errorf("the sealed log's read: %d %s", code, body)
		}
		read := map[string]any{"key": "desk/3", "read_seqs": map[string]int64{"notes": 1}, "ops": []any{putAlert("a1", "Detour")}}
		code, out = intentPost(t, base, "alerts", read)
		sealed, _ := out["sealed"].(map[string]any)
		if code != http.StatusConflict || sealed["log"] != "notes" {
			t.Errorf("a write that read the sealed log: %d %v", code, out)
		}
	}
	entries, err := store.New(shared).Entries("notes", 0, 0)
	if err != nil || len(entries) != 2 {
		t.Fatalf("the notes log after the seal: %d entries, %v", len(entries), err)
	}
}
