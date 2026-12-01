package main

// A sealed log across two server copies that share a bucket
// (docs/FORMATS.md, "Moving a log's boundary"): the copy that did not seal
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
		if code, _, body := httpPost(t, base+"/logs/notes/close-gap", `{"seq":1,"cause":"none"}`); code != http.StatusServiceUnavailable {
			t.Errorf("a sealed log closes no gap: %d %s", code, body)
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

// A move across two copies: one seals the notes log, and the other
// finishes the move itself, takes the kind's writes in the log that
// continues it, names that log in the manifest, and reverts an entry
// from before the seal into it.
func TestAMovedKindTakesItsWritesInTheLogThatContinuesIt(t *testing.T) {
	shared := store.NewMemory()
	a, _, baseA := copyOver(t, shared, "")
	_, _, baseB := copyOver(t, shared, "")
	if code, out := intentPost(t, baseA, "notes", map[string]any{"key": "desk/1", "ops": []any{writeNote("n1", "Before the move.")}}); code != 200 {
		t.Fatalf("a note before the move: %d %v", code, out)
	}
	if _, err := a.kept().Seal("notes", map[string]string{"note": "notes-2", "notes": "notes-2"}, "sha256:table", "move"); err != nil {
		t.Fatalf("the seal: %v", err)
	}
	time.Sleep(store.FreshnessWindow + 100*time.Millisecond)

	note := map[string]any{"key": "desk/2", "ops": []any{writeNote("n2", "After the move.")}}
	if code, _ := intentPost(t, baseB, "notes", note); code != http.StatusServiceUnavailable {
		t.Fatalf("a write to the sealed log waits: %d", code)
	}
	// The page's outbox sends the waiting write again to the log that holds
	// notes now, with the seq it read of the sealed log in read_seqs.
	note["read_seqs"] = map[string]int64{"notes": 1}
	if code, out := intentPost(t, baseB, "notes-2", note); code != 200 {
		t.Fatalf("the write lands in the log that continues it: %d %v", code, out)
	}
	stale := map[string]any{"key": "desk/3", "read_seqs": map[string]int64{"notes": 0}, "ops": []any{writeNote("n3", "Read before n1.")}}
	if code, out := intentPost(t, baseB, "notes-2", stale); code != http.StatusConflict {
		t.Fatalf("a write that had not read up to the seal is held for a person: %d %v", code, out)
	}
	for _, base := range []string{baseA, baseB} {
		code, _, body := httpGet(t, base+"/logs/notes-2")
		if code != 200 || !strings.Contains(body, "n1") || !strings.Contains(body, "n2") {
			t.Errorf("both copies serve the moved notes: %d %s", code, body)
		}
		_, _, manifest := httpGet(t, base+"/manifest")
		if !strings.Contains(manifest, `"notes-2"`) {
			t.Errorf("the manifest names the log that holds notes now: %s", manifest)
		}
	}

	code, _, body := httpPost(t, baseB+"/logs/notes/revert", `{"seq":1}`)
	if code != 200 || !strings.Contains(body, `"log":"notes-2"`) || !strings.Contains(body, `"reverts_log":"notes"`) {
		t.Fatalf("a revert of an entry before the seal: %d %s", code, body)
	}
	entries, err := store.New(shared).Entries("notes-2", 0, 0)
	if err != nil || len(entries) != 3 || !strings.Contains(entries[2].Text, `"reverts_sealed":{"hash":"sha256:`) {
		t.Fatalf("the revert is notes-2's entry 3, naming entry 1 of notes by its hash: %v %v", entries, err)
	}
}
