package store

import (
	"context"
	"testing"
)

// A sealed log's fold is left out once every log that continues it has
// started, so its records are named once, where they live now.
func TestHeadFoldsFollowAFinishedSeal(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		ctx := context.Background()
		stub := func(log string, _ []byte, _ []StoredEntry) ([]byte, error) { return []byte(log), nil }
		b.Create(ctx, entryKey("disruptions", 1), entry(1, "w"), nil)
		b.Create(ctx, entryKey("disruptions", 2), sealEntry(2), nil)
		heads, _, err := HeadFolds(ctx, b, stub)
		if _, ok := heads["disruptions"]; err != nil || !ok {
			t.Fatalf("a sealed log whose move waits keeps its fold: %v %v", heads, err)
		}
		b.Create(ctx, entryKey("disruptions-2", 1), []byte(`{"kind":"log_entry","log":"disruptions-2","seq":1}`), nil)
		heads, _, err = HeadFolds(ctx, b, stub)
		if _, ok := heads["disruptions"]; err != nil || ok || heads["disruptions-2"] == nil {
			t.Fatalf("after the start, only the log that continues it: %v %v", heads, err)
		}
	})
}
