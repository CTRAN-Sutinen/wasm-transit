package logs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"rustwasm/server/ops"
	"rustwasm/server/store"
)

// Seal ends a log: cap-log composes the seal over the fold, and the store
// creates it as any entry, so it races a write and lands at the next seq.
// continues names the log that continues each of the log's kinds.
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
		m := ls.logModule()
		args := ops.LogSealArgs{Continues: continues, KindTable: kindTable,
			Header: ops.JSON(ops.Header{Log: f.name, Seq: uint64(f.seq + 1), Writer: writer, AtMs: uint64(time.Now().UnixMilli()),
				Module: "cap-log@" + m.Host().Hash(), Intent: ops.Intent{Op: "seal"}})}
		if len(f.base) > 0 {
			args.Checkpoint = json.RawMessage(f.base)
		}
		ans, err := m.Seal(context.Background(), args)
		if err != nil {
			return 0, err
		}
		err = ls.store.AppendEntry(f.name, f.seq+1, []byte(ans.Entry))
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
