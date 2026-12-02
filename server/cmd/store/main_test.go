package main

// Pins that store verify folds each log's checkpoints through cap-log, and
// a checkpoint that is not the fold is a break.

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"rustwasm/server/ops"
	"rustwasm/server/store"
	"rustwasm/server/wasmhost"
)

const logWasm = "../../../web/pkg/server.wasm"

type rawJSON string

func (r rawJSON) MarshalJSON() ([]byte, error) { return []byte(r), nil }

// writeLog stores the checkpoint at entry 2.
func writeLog(t *testing.T, host *wasmhost.Host, s *store.Store, log, kind string, values []string) {
	t.Helper()
	ctx := context.Background()
	l := ops.NewLog(host)
	var checkpoint json.RawMessage
	for seq, value := range values {
		header := ops.Header{Log: log, Seq: uint64(seq + 1), Writer: "w", AtMs: 1, Module: "cap-log@" + host.Hash(), Intent: ops.Intent{Op: "test"}}
		next := []any{map[string]any{"kind": kind, "version": 1, "records": map[string]any{"A": rawJSON(value)}}}
		composed, err := l.Compose(ctx, ops.LogComposeArgs{Header: ops.JSON(header), Next: ops.JSON(next), Checkpoint: checkpoint})
		if err != nil || composed.Entry == nil {
			t.Fatal(err)
		}
		if err := s.AppendEntry(log, int64(seq+1), []byte(*composed.Entry)); err != nil {
			t.Fatal(err)
		}
		entries, _ := s.Entries(log, 0, int64(seq+1))
		folded, err := l.Fold(ctx, ops.LogFoldArgs{Log: log, Entries: ops.JSON(entries)})
		if err != nil {
			t.Fatal(err)
		}
		checkpoint = json.RawMessage(folded.Checkpoint)
		if seq == 1 {
			if err := s.PutCheckpoint(log, 2, []byte(folded.Checkpoint)); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func TestVerifyFoldsEachLogThroughCapLog(t *testing.T) {
	ctx := context.Background()
	inst, err := wasmhost.New(ctx, logWasm)
	if err != nil {
		t.Fatalf("cap-log (run `just caps`): %v", err)
	}
	host := inst.As("log")
	b := store.NewMemory()
	s := store.New(b)
	writeLog(t, host, s, "stops", "stop", []string{`[1]`, `[1,2]`, `[1,2,3]`})
	writeLog(t, host, s, "disruptions", "edit_record", []string{`{"id":"A","rev":1}`, `{"id":"A","rev":2}`, `{"id":"A","rev":3}`})
	fold := folder(ctx, logWasm)
	r, err := store.VerifyFolding(ctx, b, fold)
	if err != nil || r.Logs != 2 || r.Entries != 6 || r.Folded != 2 {
		t.Fatalf("the logs cap-log wrote verify: %+v %v", r, err)
	}

	// A checkpoint that says seq 3 but holds the fold at 2.
	cp, err := s.Checkpoint("disruptions", 2)
	if err != nil {
		t.Fatal(err)
	}
	bad := strings.Replace(string(cp), `"seq":2`, `"seq":3`, 1)
	if err := b.Create(ctx, "logs/disruptions/checkpoints/00000000000000000003.json", []byte(bad), nil); err != nil {
		t.Fatal(err)
	}
	var ve *store.VerifyError
	if _, err := store.VerifyFolding(ctx, b, fold); !errors.As(err, &ve) || !strings.Contains(ve.Reason, "differs from the fold of entries 3..3") {
		t.Fatalf("a checkpoint that is not the fold: %v", err)
	}
}

func appendEntry(t *testing.T, host *wasmhost.Host, s *store.Store, seq int, next []any) {
	t.Helper()
	ctx := context.Background()
	l := ops.NewLog(host)
	header := ops.Header{Log: "stops", Seq: uint64(seq), Writer: "w", AtMs: uint64(seq), Module: "cap-log@" + host.Hash(), Intent: ops.Intent{Op: "test"}}
	args := ops.LogComposeArgs{Header: ops.JSON(header), Next: ops.JSON(next)}
	if seq > 1 {
		entries, _ := s.Entries("stops", 0, int64(seq-1))
		folded, err := l.Fold(ctx, ops.LogFoldArgs{Log: "stops", Entries: ops.JSON(entries)})
		if err != nil {
			t.Fatal(err)
		}
		args.Checkpoint = json.RawMessage(folded.Checkpoint)
	}
	composed, err := l.Compose(ctx, args)
	if err != nil || composed.Entry == nil {
		t.Fatalf("entry %d: %v", seq, err)
	}
	if err := s.AppendEntry("stops", int64(seq), []byte(*composed.Entry)); err != nil {
		t.Fatal(err)
	}
}

// Pins that verify reports a stop request whose stop left the stops log,
// and the store still verifies (D-233).
func TestVerifyReportsABrokenReferenceWithTheEntryThatBrokeIt(t *testing.T) {
	ctx := context.Background()
	inst, err := wasmhost.New(ctx, logWasm)
	if err != nil {
		t.Fatalf("cap-log (run `just caps`): %v", err)
	}
	host := inst.As("log")
	b := store.NewMemory()
	s := store.New(b)
	stop := func(ids ...string) map[string]any {
		records := map[string]any{}
		for _, id := range ids {
			records[id] = rawJSON(`[{"on":"2020-01-01","event":"in_service","lat":45.5,"lon":-122.6}]`)
		}
		return map[string]any{"kind": "stop", "version": 1, "records": records}
	}
	request := map[string]any{"kind": "stop_request", "version": 1, "records": map[string]any{"R-1": rawJSON(`{"stop":"B","job":"repair_improve","status":"submitted"}`)}}
	appendEntry(t, host, s, 1, []any{stop("A", "B")})
	appendEntry(t, host, s, 2, []any{request})
	appendEntry(t, host, s, 3, []any{stop("A")})

	m := &logModule{ctx: ctx, path: logWasm}
	table, err := os.ReadFile("../../../web/pkg/kinds.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := store.VerifyChecking(ctx, b, m.fold, m.references(table, store.New(b)))
	if err != nil || r.References == nil {
		t.Fatalf("a store with a broken reference still verifies: %+v %v", r, err)
	}
	f := r.References
	if f.KindTable != store.HashOf(table) || !strings.HasPrefix(f.Module, "cap-log@sha256:") || f.Seqs["stops"] != 3 {
		t.Fatalf("the finding names the table, the module, and the seq: %+v", f)
	}
	if len(f.Broken) != 1 || string(f.Broken[0]) != `{"log":"stops","kind":"stop_request","id":"R-1","field":"/stop","target":"stop","names":"B","entry":{"log":"stops","seq":3}}` {
		t.Fatalf("R-1 names B, which entry 3 took out: %s", f.Broken)
	}
}

// Pins that store revert lists a frozen version that names a dropped
// network commit (D-233).
func TestRevertListsTheReferencesIntoTheCommitsItDrops(t *testing.T) {
	ctx := context.Background()
	inst, err := wasmhost.New(ctx, logWasm)
	if err != nil {
		t.Fatalf("cap-log (run `just caps`): %v", err)
	}
	host := inst.As("log")
	b := store.NewMemory()
	s := store.New(b)
	env := store.Envelope{Kind: "network_document", SchemaVersion: 2, ProducedBy: "test"}
	first, second := []byte(`{"v":1}`), []byte(`{"v":2}`)
	if _, _, err := s.CAS("plan.fall", "", first, env, store.HashOf(first), "w", 1); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.CAS("plan.fall", store.HashOf(first), second, env, store.HashOf(second), "w", 2); err != nil {
		t.Fatal(err)
	}
	header := ops.Header{Log: "plans", Seq: 1, Writer: "w", AtMs: 3, Module: "cap-log@" + host.Hash(), Intent: ops.Intent{Op: "test"}}
	frozen := map[string]any{"kind": "frozen_version", "version": 1, "records": map[string]any{"fall@2": map[string]any{"network_hash": store.HashOf(second), "purpose": "p"}}}
	composed, err := ops.NewLog(host).Compose(ctx, ops.LogComposeArgs{Header: ops.JSON(header), Next: ops.JSON([]any{frozen})})
	if err != nil || composed.Entry == nil {
		t.Fatalf("the plans log's entry: %v", err)
	}
	if err := s.AppendEntry("plans", 1, []byte(*composed.Entry)); err != nil {
		t.Fatal(err)
	}

	r, err := store.Revert(s, "plan.fall", store.HashOf(first), "operator", 4)
	if err != nil || len(r.Dropped) != 1 {
		t.Fatalf("the revert drops the second commit: %+v %v", r, err)
	}
	table, err := os.ReadFile("../../../web/pkg/kinds.json")
	if err != nil {
		t.Fatal(err)
	}
	m := &logModule{ctx: ctx, path: logWasm}
	refs, err := m.naming(b, table, r.Dropped)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"log":"plans","kind":"frozen_version","id":"fall@2","field":"/network_hash","target":"network","names":"` + store.HashOf(second) + `"}`
	if len(refs) != 1 || string(refs[0]) != want {
		t.Fatalf("the frozen version that names the dropped network: %s", refs)
	}
}
