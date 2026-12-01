package logs

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"rustwasm/server/store"
)

// Seal ends a log: cap-log composes the seal over the fold, and the store
// creates it as any entry, so it races a write and lands at the next seq
// (docs/units/log-boundaries.md). continues names the log that continues
// each of the log's kinds.
func (ls *Logs) Seal(name string, continues map[string]string, kindTable, writer string) (int64, error) {
	l := ls.Get(name)
	if l == nil {
		return 0, fmt.Errorf("no %s log", name)
	}
	f := l.fold
	f.mu.Lock()
	defer f.mu.Unlock()
	for attempt := 0; attempt < 5; attempt++ {
		if err := ls.refreshLogLocked(f); err != nil {
			return 0, err
		}
		if f.stale {
			return 0, errStaleHead(f)
		}
		if len(f.gaps) > 0 {
			return 0, &store.GapError{Log: f.name, Gaps: f.gaps}
		}
		if f.sealed != nil {
			return 0, &store.SealedError{Log: f.name, Seal: *f.sealed}
		}
		req := map[string]any{"op": "seal", "continues": continues, "kind_table": kindTable,
			"header": map[string]any{"log": f.name, "seq": f.seq + 1, "writer": writer, "at_ms": time.Now().UnixMilli(),
				"module": "cap-log@" + ls.long().As("log").Hash(), "intent": map[string]any{"op": "seal"}}}
		if len(f.base) > 0 {
			req["checkpoint"] = json.RawMessage(f.base)
		}
		var ans struct {
			Entry string `json:"entry"`
		}
		if err := ls.logOp(req, &ans); err != nil {
			return 0, err
		}
		err := ls.store.AppendEntry(f.name, f.seq+1, []byte(ans.Entry))
		var ce *store.EntryConflictError
		if errors.As(err, &ce) {
			continue
		}
		if err != nil {
			return 0, err
		}
		if err := ls.refreshLogLocked(f); err != nil {
			return 0, err
		}
		return f.seq, nil
	}
	return 0, fmt.Errorf("the %s log %w", f.name, ErrMoved)
}
