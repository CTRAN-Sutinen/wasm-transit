// Package move follows and finishes a move of a log's boundary
// (docs/FORMATS.md, "Moving a log's boundary"). The store owns placement: the kind
// table names the log a new store starts each kind in, and a kind is now
// in the log that the seals continue it in. The store tool runs a move
// (`just store move`), and any process that finds one half done finishes
// it, so a crash leaves a pause in writes, never a store half moved.
package move

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"rustwasm/server/ops"
	"rustwasm/server/store"
)

// Log is the log module (cap-log), as a move asks it. ops.Log is one.
type Log interface {
	Fold(context.Context, ops.LogFoldArgs) (ops.LogFoldAnswer, error)
	Seal(context.Context, ops.LogSealArgs) (ops.LogSealAnswer, error)
	Start(context.Context, ops.LogStartArgs) (ops.LogStartAnswer, error)
}

// maxHops bounds a chain of moves, so a seal that names a log continuing
// itself through others ends.
const maxHops = 64

// Follow answers the log that holds kind now: from log, through each seal
// whose log that continues the kind has started. When a seal's move is not
// finished, the kind stays in the sealed log, whose writes wait, and
// Follow answers that seal too.
func Follow(s *store.Store, log, kind string) (string, *store.Seal, error) {
	path, waiting, err := Path(s, log, kind)
	if err != nil {
		return "", nil, err
	}
	return path[len(path)-1], waiting, nil
}

// Path answers every log the kind passed through, from log to the one that
// holds it now, last.
func Path(s *store.Store, log, kind string) ([]string, *store.Seal, error) {
	path := []string{log}
	for hop := 0; hop < maxHops; hop++ {
		h, err := s.LogHeadOf(log)
		if err != nil {
			return nil, nil, err
		}
		if h.Sealed == nil {
			return path, nil, nil
		}
		to, ok := h.Sealed.Continues[kind]
		if !ok {
			return path, nil, nil
		}
		th, err := s.LogHeadOf(to)
		if err != nil {
			return nil, nil, err
		}
		if th.Seq == 0 {
			return path, h.Sealed, nil
		}
		log = to
		path = append(path, log)
	}
	return nil, nil, fmt.Errorf("store: %s's seals continue it through more than %d logs", kind, maxHops)
}

// Finish seals each source of the move that is not sealed yet, with the
// move's seal, and writes the first entry of each log the move continues
// that has none. Each create is conditional, so two processes that finish
// one move race safely, and the start entries they write are the same
// bytes. module names the cap-log build that op runs.
func Finish(s *store.Store, op Log, seal store.Seal, writer, module string) error {
	sealed := map[string]bool{}
	for _, src := range seal.Sources {
		if err := sealSource(s, op, src, seal, writer, module); err != nil {
			return fmt.Errorf("seal %s: %w", src, err)
		}
		sealed[src] = true
	}
	if len(sealed) == 0 {
		return fmt.Errorf("the seal names no source")
	}
	var sources []ops.StartSource
	for _, src := range seal.Sources {
		h, err := s.LogHeadOf(src)
		if err != nil {
			return err
		}
		if h.Sealed == nil {
			return fmt.Errorf("the %s log is not sealed", src)
		}
		checkpoint, err := FoldAt(s, op, src, h.Sealed.Seq)
		if err != nil {
			return err
		}
		entries, err := s.Entries(src, h.Sealed.Seq-1, h.Sealed.Seq)
		if err != nil {
			return err
		}
		if len(entries) != 1 {
			return fmt.Errorf("the %s log's seal at %d does not read", src, h.Sealed.Seq)
		}
		sources = append(sources, ops.StartSource{Checkpoint: json.RawMessage(checkpoint), Seal: ops.Stored{Seq: uint64(entries[0].Seq), Text: entries[0].Text}})
	}
	for _, to := range seal.Logs() {
		h, err := s.LogHeadOf(to)
		if err != nil {
			return err
		}
		if h.Seq > 0 {
			continue
		}
		ans, err := op.Start(context.Background(), ops.LogStartArgs{Log: to, Sources: sources})
		if err != nil {
			return fmt.Errorf("start %s: %w", to, err)
		}
		err = s.AppendEntry(to, 1, []byte(ans.Entry))
		var ce *store.EntryConflictError
		if err != nil && !errors.As(err, &ce) {
			return fmt.Errorf("start %s: %w", to, err)
		}
	}
	return nil
}

func sealSource(s *store.Store, op Log, src string, seal store.Seal, writer, module string) error {
	for attempt := 0; attempt < 5; attempt++ {
		h, err := s.LogHeadOf(src)
		if err != nil {
			return err
		}
		if h.Sealed != nil {
			return nil
		}
		if len(h.Gaps) > 0 {
			return &store.GapError{Log: src, Gaps: h.Gaps}
		}
		checkpoint, err := FoldAt(s, op, src, h.Seq)
		if err != nil {
			return err
		}
		args := ops.LogSealArgs{Continues: seal.Continues, Sources: seal.Sources, KindTable: seal.KindTable,
			Header: ops.JSON(ops.Header{Log: src, Seq: uint64(h.Seq + 1), Writer: writer, AtMs: uint64(time.Now().UnixMilli()),
				Module: module, Intent: ops.Intent{Op: "seal"}})}
		if checkpoint != "" {
			args.Checkpoint = json.RawMessage(checkpoint)
		}
		ans, err := op.Seal(context.Background(), args)
		if err != nil {
			return err
		}
		err = s.AppendEntry(src, h.Seq+1, []byte(ans.Entry))
		var ce *store.EntryConflictError
		var se *store.SealedError
		switch {
		case errors.As(err, &se):
			return nil
		case errors.As(err, &ce):
			continue
		case err != nil:
			return err
		}
		return nil
	}
	return fmt.Errorf("the %s log moved on every attempt", src)
}

// FoldAt answers the log's fold at seq as cap-log's checkpoint bytes, from
// the newest checkpoint at or before it ("" for an empty log).
func FoldAt(s *store.Store, op Log, name string, seq int64) (string, error) {
	if seq <= 0 {
		return "", nil
	}
	cps, err := s.Checkpoints(name)
	if err != nil {
		return "", err
	}
	var from int64
	for _, c := range cps {
		if c <= seq && c > from {
			from = c
		}
	}
	args := ops.LogFoldArgs{Log: name}
	if from > 0 {
		cp, err := s.Checkpoint(name, from)
		if err != nil {
			return "", err
		}
		args.Checkpoint = json.RawMessage(cp)
	}
	entries, err := s.Entries(name, from, seq)
	if err != nil {
		return "", err
	}
	if entries == nil {
		entries = []store.StoredEntry{}
	}
	args.Entries = ops.JSON(entries)
	got, err := op.Fold(context.Background(), args)
	if err != nil {
		return "", err
	}
	return got.Checkpoint, nil
}
