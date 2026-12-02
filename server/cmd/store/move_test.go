package main

// Pins the moves of a log's boundary (docs/FORMATS.md, "Moving a log's
// boundary"):
//
//  1. Without -apply a move is its plan, and nothing is written. Applied,
//     the source log seals, the log that continues it starts with the
//     same records, the kinds follow the seal, and a move back is
//     another move.
//  2. A move that the checks refuse, or that starts from a broken log,
//     writes nothing.
//  3. A merge that a crash left between its two seals is finished by
//     another process, and the start entry is the same bytes any process
//     writes.

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"rustwasm/server/kinds"
	"rustwasm/server/move"
	"rustwasm/server/ops"
	"rustwasm/server/store"
	"rustwasm/server/wasmhost"
)

func moveHost(t *testing.T) (*wasmhost.Host, *logModule) {
	t.Helper()
	ctx := context.Background()
	inst, err := wasmhost.New(ctx, logWasm)
	if err != nil {
		t.Fatalf("cap-log (run `just caps`): %v", err)
	}
	return inst.As("log"), &logModule{ctx: ctx, path: logWasm}
}

func realTable(t *testing.T) (*kinds.Table, []byte) {
	t.Helper()
	const path = "../../../web/pkg/kinds.json"
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	table, err := kinds.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	return table, raw
}

func recordsAt(t *testing.T, m *logModule, s *store.Store, log string, seq int64) string {
	t.Helper()
	cp, err := move.FoldAt(s, m, log, seq)
	if err != nil {
		t.Fatal(err)
	}
	var c struct {
		Records json.RawMessage `json:"records"`
	}
	json.Unmarshal([]byte(cp), &c)
	return string(c.Records)
}

func TestAMoveIsAPlanUntilApplied(t *testing.T) {
	ctx := context.Background()
	host, m := moveHost(t)
	table, raw := realTable(t)
	b := store.NewMemory()
	s := store.New(b)
	writeLog(t, host, s, "notes", "note", []string{`{"text":"1"}`, `{"text":"2"}`, `{"text":"3"}`})
	before := recordsAt(t, m, s, "notes", 3)

	got, err := m.move(ctx, b, table, raw, map[string]string{"notes": "notes-2"}, false, "operator")
	r := got.(*moveReport)
	if err != nil || r.Applied || len(r.Plan.Sources) != 1 || r.Plan.Sources[0] != (move.SourceHead{Log: "notes", Seq: 3}) {
		t.Fatalf("the plan: %+v %v", r.Plan, err)
	}
	if h, _ := store.New(b).LogHeadOf("notes"); h.Sealed != nil || h.Seq != 3 {
		t.Fatalf("a plan writes nothing: %+v", h)
	}

	if _, err := m.move(ctx, b, table, raw, map[string]string{"notes": "notes-2"}, true, "operator"); err != nil {
		t.Fatalf("the move: %v", err)
	}
	s = store.New(b)
	if now, waiting, err := move.Follow(s, "notes", "notes"); now != "notes-2" || waiting != nil || err != nil {
		t.Fatalf("notes follow the seal: %s %v %v", now, waiting, err)
	}
	if got := recordsAt(t, m, s, "notes-2", 1); got != before {
		t.Fatalf("the log that continues it holds the same records:\n%s\nwant %s", got, before)
	}
	v, err := store.VerifyFolding(ctx, b, m.fold)
	if err != nil || len(v.Seals) != 1 || len(v.Seals[0].Waiting) != 0 {
		t.Fatalf("verify after the move: %+v %v", v.Seals, err)
	}

	if _, err := m.move(ctx, b, table, raw, map[string]string{"notes": "notes-3"}, true, "operator"); err != nil {
		t.Fatalf("the move back: %v", err)
	}
	s = store.New(b)
	if now, _, _ := move.Follow(s, "notes", "notes"); now != "notes-3" {
		t.Fatalf("notes follow both seals: %s", now)
	}
	if got := recordsAt(t, m, s, "notes-3", 1); got != before {
		t.Fatalf("the move back keeps the records:\n%s\nwant %s", got, before)
	}
}

func TestARefusedMoveWritesNothing(t *testing.T) {
	ctx := context.Background()
	host, m := moveHost(t)
	table, raw := realTable(t)
	b := store.NewMemory()
	s := store.New(b)
	writeLog(t, host, s, "notes", "note", []string{`{"text":"1"}`, `{"text":"2"}`})
	writeLog(t, host, s, "stops", "stop", []string{`[1]`, `[1,2]`})
	for _, c := range []struct {
		name string
		to   map[string]string
		want string
	}{
		{"a split of kinds one op writes together", map[string]string{"stops": "stops-2", "stop_requests": "requests"}, "in one entry"},
		{"a log of two receiving capabilities", map[string]string{"notes": "desk", "service_alerts": "desk", "alert_templates": "desk"}, "one receiving capability"},
		{"a source's kind left out", map[string]string{"service_alerts": "alerts-2"}, "names no log for alert_templates"},
		{"a target with entries", map[string]string{"notes": "stops"}, "has entries"},
	} {
		_, err := m.move(ctx, b, table, raw, c.to, true, "operator")
		var refused *move.Refused
		if !errors.As(err, &refused) || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v", c.name, err)
		}
	}
	// An entry whose before does not match the fold is quarantined, and
	// verify, which reads only its header, passes it.
	stale := `{"at_ms":1,"changes":[{"after":{"text":"x"},"before":"sha256:00","id":"A","kind":"note","version":1}],"intent":{"op":"test"},"kind":"log_entry","log":"notes","module":"m","schema_version":1,"seq":3,"writer":"w"}`
	b.Create(ctx, "logs/notes/entries/00000000000000000003.json", []byte(stale), nil)
	if _, err := m.move(ctx, b, table, raw, map[string]string{"notes": "notes-2"}, true, "operator"); err == nil || !strings.Contains(err.Error(), "quarantines entry 3") {
		t.Errorf("a move over a log with a quarantined entry: %v", err)
	}
	b.Create(ctx, "logs/notes/entries/00000000000000000005.json", []byte(`{"kind":"log_entry","log":"notes","seq":5}`), nil)
	if _, err := m.move(ctx, b, table, raw, map[string]string{"notes": "notes-2"}, true, "operator"); err == nil || !strings.Contains(err.Error(), "does not start") {
		t.Errorf("a move over a log with a gap: %v", err)
	}
	for _, log := range []string{"notes", "stops"} {
		if h, _ := store.New(b).LogHeadOf(log); h.Sealed != nil {
			t.Errorf("the %s log was sealed by a refused move", log)
		}
	}
}

func TestAMergeLeftHalfDoneIsFinishedWithTheSameBytes(t *testing.T) {
	host, m := moveHost(t)
	var table kinds.Table
	json.Unmarshal([]byte(`{"kinds":[
		{"store_kind":"a","log":"a","receive":"notes","records":[{"kind":"a_rec","collection":"x"}]},
		{"store_kind":"b","log":"b","receive":"notes","records":[{"kind":"b_rec","collection":"x"}]}]}`), &table)
	b := store.NewMemory()
	s := store.New(b)
	writeLog(t, host, s, "a", "a_rec", []string{`1`, `2`})
	writeLog(t, host, s, "b", "b_rec", []string{`3`, `4`})
	plan, err := move.MakePlan(s, &table, "sha256:t", map[string]string{"a": "ab", "b": "ab"})
	if err != nil {
		t.Fatal(err)
	}
	seals := 0
	crashing := crashingLog{m, func() error {
		if seals++; seals == 2 {
			return errors.New("the process stopped")
		}
		return nil
	}}
	module := "cap-log@" + host.Hash()
	if err := move.Finish(s, crashing, plan.Seal(), "operator", module); err == nil {
		t.Fatal("the crash between the two seals")
	}
	other := store.New(b)
	if h, _ := other.LogHeadOf("b"); h.Sealed != nil {
		t.Fatal("b is not sealed before the second process")
	}
	if now, waiting, _ := move.Follow(other, "a", "a"); now != "a" || waiting == nil {
		t.Fatalf("a's writes wait on the move: %s %v", now, waiting)
	}
	if err := move.Finish(other, m, *mustSealed(t, other, "a"), "a second process", module); err != nil {
		t.Fatalf("the second process finishes it: %v", err)
	}
	written, err := other.Entries("ab", 0, 1)
	if err != nil || len(written) != 1 {
		t.Fatalf("the log that continues both: %v %v", written, err)
	}
	var sources []ops.StartSource
	for _, log := range []string{"a", "b"} {
		sealed := mustSealed(t, other, log)
		cp, _ := move.FoldAt(other, m, log, sealed.Seq)
		entry, _ := other.Entries(log, sealed.Seq-1, sealed.Seq)
		sources = append(sources, ops.StartSource{Checkpoint: json.RawMessage(cp), Seal: ops.Stored{Seq: uint64(entry[0].Seq), Text: entry[0].Text}})
	}
	again, err := m.Start(context.Background(), ops.LogStartArgs{Log: "ab", Sources: sources})
	if err != nil || again.Entry != written[0].Text {
		t.Fatalf("any process writes the same start:\n%s\n%s %v", again.Entry, written[0].Text, err)
	}
	for _, kind := range []string{"a", "b"} {
		if now, _, _ := move.Follow(other, kind, kind); now != "ab" {
			t.Errorf("%s follows the merge: %s", kind, now)
		}
	}
	got := recordsAt(t, m, other, "ab", 1)
	if !strings.Contains(got, `"a_rec"`) || !strings.Contains(got, `"b_rec"`) {
		t.Fatalf("the merge holds both logs' records: %s", got)
	}
}

func mustSealed(t *testing.T, s *store.Store, log string) *store.Seal {
	t.Helper()
	h, err := s.LogHeadOf(log)
	if err != nil || h.Sealed == nil {
		t.Fatalf("the %s log is not sealed: %v", log, err)
	}
	return h.Sealed
}

// A pick's pin of a stops log entry verifies by its hash, across a move of
// the stops log, and a pin whose entry differs is a break (D-232).
func TestAPinIsCheckedByItsHashAcrossAMove(t *testing.T) {
	ctx := context.Background()
	host, m := moveHost(t)
	table, raw := realTable(t)
	b := store.NewMemory()
	s := store.New(b)
	writeLog(t, host, s, "stops", "stop", []string{`[1]`, `[1,2]`})
	entry, _ := s.Entries("stops", 1, 2)
	pin := func(hash, name string) string {
		return `{"name":"` + name + `","stops_seq":2,"stops_entry":"` + hash + `"}`
	}
	good := store.HashOf([]byte(entry[0].Text))
	writeLog(t, host, s, "plans", "pick", []string{pin(good, "draft"), pin(good, "fall")})
	r, err := m.verifyPins(ctx, b, table)
	if err != nil || r.Checked != 1 {
		t.Fatalf("the pin verifies: %+v %v", r, err)
	}
	if _, err := m.move(ctx, b, table, raw, map[string]string{"stops": "stops-2", "stop_requests": "stops-2"}, true, "operator"); err != nil {
		t.Fatalf("the move: %v", err)
	}
	if r, err := m.verifyPins(ctx, b, table); err != nil || r.Checked != 1 {
		t.Fatalf("the pin verifies across the seal: %+v %v", r, err)
	}

	other := store.NewMemory()
	o := store.New(other)
	writeLog(t, host, o, "stops", "stop", []string{`[1]`, `[1,2]`})
	writeLog(t, host, o, "plans", "pick", []string{pin("sha256:00", "draft"), pin("sha256:00", "fall")})
	var ve *store.VerifyError
	if _, err := m.verifyPins(ctx, other, table); !errors.As(err, &ve) || !strings.Contains(ve.Reason, "pins entry 2") {
		t.Fatalf("a pin whose entry differs: %v", err)
	}
}

// A broken reference is a finding, not a break: the move runs, and its
// report lists the reference.
func TestAMoveOverABrokenReferenceRunsAndListsIt(t *testing.T) {
	ctx := context.Background()
	host, m := moveHost(t)
	table, raw := realTable(t)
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
	got, err := m.move(ctx, b, table, raw, map[string]string{"stops": "stops-2", "stop_requests": "stops-2"}, true, "operator")
	r := got.(*moveReport)
	if err != nil || !r.Applied || r.Verify.References == nil || len(r.Verify.References.Broken) != 1 {
		t.Fatalf("the move runs and lists R-1's stop: %+v %v", r.Verify.References, err)
	}
}

// crashingLog stops the process before a seal when stop says so.
type crashingLog struct {
	move.Log
	stop func() error
}

func (c crashingLog) Seal(ctx context.Context, args ops.LogSealArgs) (ops.LogSealAnswer, error) {
	if err := c.stop(); err != nil {
		return ops.LogSealAnswer{}, err
	}
	return c.Log.Seal(ctx, args)
}
