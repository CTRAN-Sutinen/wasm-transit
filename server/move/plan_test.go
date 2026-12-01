package move

// The split's checks: a split never separates kinds that one
// receiving capability writes in one entry, nor kinds a reference cycle
// joins. A rename of a whole log passes both.

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"rustwasm/server/kinds"
	"rustwasm/server/store"
)

func table(t *testing.T, raw string) *kinds.Table {
	t.Helper()
	var tb kinds.Table
	if err := json.Unmarshal([]byte(raw), &tb); err != nil {
		t.Fatal(err)
	}
	return &tb
}

func TestASplitAcrossACycleOrAnAtomicWriteIsRefused(t *testing.T) {
	s := store.New(store.NewMemory())
	cycle := table(t, `{"kinds":[
		{"store_kind":"a","log":"x","receive":"ra","records":[{"kind":"a_rec","collection":"c"}],"references":[{"path":"/c/*/b","target":"b_rec"}]},
		{"store_kind":"b","log":"x","receive":"rb","records":[{"kind":"b_rec","collection":"c"}],"references":[{"path":"/c/*/a","target":"a_rec"}]}]}`)
	_, err := MakePlan(s, cycle, "sha256:t", map[string]string{"a": "x1", "b": "x2"})
	var refused *Refused
	if !errors.As(err, &refused) || !strings.Contains(err.Error(), "reference cycle joins a and b") {
		t.Fatalf("a split across a reference cycle: %v", err)
	}
	atomic := table(t, `{"kinds":[
		{"store_kind":"a","log":"x","receive":"r","records":[{"kind":"a_rec","collection":"c"}]},
		{"store_kind":"b","log":"x","receive":"r","records":[{"kind":"b_rec","collection":"c"}]}]}`)
	if _, err := MakePlan(s, atomic, "sha256:t", map[string]string{"a": "x1", "b": "x2"}); !errors.As(err, &refused) || !strings.Contains(err.Error(), "in one entry") {
		t.Fatalf("a split of kinds one op writes together: %v", err)
	}
	p, err := MakePlan(s, atomic, "sha256:t", map[string]string{"a": "x1", "b": "x1"})
	if err != nil || len(p.Sources) != 1 || p.Continues["a_rec"] != "x1" || p.Continues["b"] != "x1" {
		t.Fatalf("a rename of the whole log: %+v %v", p, err)
	}
}
