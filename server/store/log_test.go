package store

// The properties of the append-only logs (D-190; log.go), over every
// backend (contract_test.go):
//
//  1. entries chain from 1 with no gap under racing writers;
//  2. a second process over the same bucket sees the entries;
//  3. a checkpoint is create only, and a fresh process starts its
//     listing there;
//  4. a gap stops writes, and an entry at the missing seq closes it;
//  5. the read-back after a create catches a store that overwrote it.
//  6. a seal races a write as any entry does, and lands at the next seq;
//     after it every process refuses every write, names the log that
//     continues it, and still serves the reads.

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
)

func entry(seq int64, who string) []byte {
	return []byte(fmt.Sprintf(`{"kind":"log_entry","log":"disruptions","seq":%d,"writer":%q}`, seq, who))
}

// appendRetrying reads the head, creates the next entry, and retries a lost race
// (rule 2).
func appendRetrying(t *testing.T, s *Store, who string) int64 {
	for attempt := 0; attempt < 200; attempt++ {
		head, err := s.LogHeadOf("disruptions")
		if err != nil {
			t.Error(err)
			return 0
		}
		seq := head.Seq + 1
		err = s.AppendEntry("disruptions", seq, entry(seq, who))
		var ce *EntryConflictError
		if errors.As(err, &ce) {
			continue
		}
		if err != nil {
			t.Error(err)
			return 0
		}
		return seq
	}
	t.Errorf("%s: no seq after 200 attempts", who)
	return 0
}

func TestLogEntriesChainUnderRacingWriters(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		const writers, each = 6, 5
		other := New(b) // a second process over the same bucket
		var wg sync.WaitGroup
		got := make(chan int64, writers*each)
		for w := 0; w < writers; w++ {
			st := s
			if w%2 == 1 {
				st = other
			}
			wg.Add(1)
			go func(w int, st *Store) {
				defer wg.Done()
				for i := 0; i < each; i++ {
					got <- appendRetrying(t, st, fmt.Sprintf("w%d", w))
				}
			}(w, st)
		}
		wg.Wait()
		close(got)
		seen := map[int64]bool{}
		for seq := range got {
			if seen[seq] {
				t.Fatalf("seq %d landed twice", seq)
			}
			seen[seq] = true
		}
		head, err := New(b).LogHeadOf("disruptions")
		if err != nil || head.Seq != writers*each || len(head.Gaps) != 0 {
			t.Fatalf("head after the race: %+v %v", head, err)
		}
		entries, err := other.Entries("disruptions", 0, 0)
		if err != nil || len(entries) != writers*each {
			t.Fatalf("entries: %d %v", len(entries), err)
		}
		for i, e := range entries {
			if e.Seq != int64(i+1) || string(entry(e.Seq, ""))[:40] != e.Text[:40] {
				t.Fatalf("entry %d: %+v", i+1, e)
			}
		}
		if tail, _ := s.Entries("disruptions", 28, 0); len(tail) != 2 || tail[0].Seq != 29 {
			t.Fatalf("entries after 28: %+v", tail)
		}
		if mid, _ := s.Entries("disruptions", 3, 5); len(mid) != 2 || mid[1].Seq != 5 {
			t.Fatalf("entries 4..5: %+v", mid)
		}
	})
}

func TestALostRaceIsAConflictAndLeavesTheWinner(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		other := New(b)
		if _, err := s.LogHeadOf("disruptions"); err != nil { // s caches an empty head
			t.Fatal(err)
		}
		if err := other.AppendEntry("disruptions", 1, entry(1, "bob")); err != nil {
			t.Fatal(err)
		}
		var ce *EntryConflictError
		if err := s.AppendEntry("disruptions", 1, entry(1, "alice")); !errors.As(err, &ce) || ce.Seq != 1 {
			t.Fatalf("a create over a taken seq: %v", err)
		}
		if got, _ := s.Entries("disruptions", 0, 0); len(got) != 1 || got[0].Text != string(entry(1, "bob")) {
			t.Fatalf("the winner stands: %+v", got)
		}
		if seq := appendRetrying(t, s, "alice"); seq != 2 {
			t.Fatalf("the retry lands at 2, got %d", seq)
		}
		if err := s.AppendEntry("disruptions", 9, entry(9, "x")); !errors.As(err, &ce) {
			t.Fatalf("a seq past the head: %v", err)
		}
	})
}

func TestACheckpointIsCreateOnlyAndStartsTheListing(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		for i := 0; i < 4; i++ {
			appendRetrying(t, s, "w")
		}
		fold := []byte(`{"kind":"log_checkpoint","seq":3}`)
		if err := s.PutCheckpoint("disruptions", 3, fold); err != nil {
			t.Fatal(err)
		}
		if err := New(b).PutCheckpoint("disruptions", 3, fold); err != nil {
			t.Fatalf("the same fold again: %v", err)
		}
		if err := s.PutCheckpoint("disruptions", 3, []byte(`{"other":true}`)); err == nil {
			t.Fatal("a different fold at the same seq must be refused")
		}
		fresh := New(b)
		head, err := fresh.LogHeadOf("disruptions")
		if err != nil || head.Seq != 4 || head.Checkpoint != 3 {
			t.Fatalf("a fresh process: %+v %v", head, err)
		}
		if cps, _ := fresh.Checkpoints("disruptions"); len(cps) != 1 || cps[0] != 3 {
			t.Fatalf("checkpoints: %v", cps)
		}
		if got, err := fresh.Checkpoint("disruptions", 3); err != nil || string(got) != string(fold) {
			t.Fatalf("checkpoint 3: %q %v", got, err)
		}
	})
}

func TestAGapStopsWritesUntilAnEntryClosesIt(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		for i := 0; i < 3; i++ {
			appendRetrying(t, s, "w")
		}
		if err := b.Delete(context.Background(), entryKey("disruptions", 2)); err != nil {
			t.Fatal(err)
		}
		fresh := New(b)
		head, err := fresh.LogHeadOf("disruptions")
		if err != nil || head.Seq != 3 || len(head.Gaps) != 1 || head.Gaps[0] != 2 {
			t.Fatalf("the gap: %+v %v", head, err)
		}
		var ge *GapError
		if err := fresh.AppendEntry("disruptions", 4, entry(4, "w")); !errors.As(err, &ge) {
			t.Fatalf("a write over a gap: %v", err)
		}
		if err := fresh.CloseGap("disruptions", 3, entry(3, "w")); err == nil {
			t.Fatal("CloseGap at a seq that is no gap must be refused")
		}
		if err := fresh.CloseGap("disruptions", 2, []byte(`{"intent":{"op":"close_gap","note":"deleted by hand"}}`)); err != nil {
			t.Fatal(err)
		}
		if seq := appendRetrying(t, fresh, "w"); seq != 4 {
			t.Fatalf("writes go on at 4, got %d", seq)
		}
	})
}

// overwriting ignores the create condition, so every read of an entry answers
// other bytes.
type overwriting struct{ Backend }

func (o overwriting) Get(ctx context.Context, key string) ([]byte, map[string]string, error) {
	data, meta, err := o.Backend.Get(ctx, key)
	if err == nil && len(data) > 0 && key == entryKey("disruptions", 1) {
		data = append([]byte(nil), data...)
		data[len(data)-2] ^= 1
	}
	return data, meta, err
}

func TestTheReadBackCatchesAnOverwrittenEntry(t *testing.T) {
	s := New(overwriting{NewMemory()})
	if err := s.AppendEntry("disruptions", 1, entry(1, "w")); !errors.Is(err, ErrOverwritten) {
		t.Fatalf("the read-back: %v", err)
	}
}

func sealEntry(seq int64) []byte {
	return []byte(fmt.Sprintf(`{"kind":"log_entry","log":"disruptions","seq":%d,"writer":"move","seal":{"continues":{"edit_record":"disruptions-2","edit_records":"disruptions-2"},"checkpoint":"sha256:x","kind_table":"sha256:t"}}`, seq))
}

func TestASealRacesAWriteAndEndsTheLog(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		other := New(b)
		appendRetrying(t, s, "w0")
		var wg sync.WaitGroup
		sealedAt := make(chan int64, 1)
		wg.Add(2)
		go func() {
			defer wg.Done()
			for {
				head, err := other.LogHeadOf("disruptions")
				if err != nil {
					t.Error(err)
					return
				}
				err = other.AppendEntry("disruptions", head.Seq+1, sealEntry(head.Seq+1))
				var ce *EntryConflictError
				if errors.As(err, &ce) {
					continue
				}
				if err != nil {
					t.Error(err)
				}
				sealedAt <- head.Seq + 1
				return
			}
		}()
		writes := make(chan int64, 8)
		go func() {
			defer wg.Done()
			for i := 0; i < 8; i++ {
				head, err := s.LogHeadOf("disruptions")
				if err != nil {
					t.Error(err)
					return
				}
				err = s.AppendEntry("disruptions", head.Seq+1, entry(head.Seq+1, "w1"))
				var se *SealedError
				if errors.As(err, &se) {
					return
				}
				var ce *EntryConflictError
				if errors.As(err, &ce) {
					continue
				}
				if err != nil {
					t.Error(err)
					return
				}
				writes <- head.Seq + 1
			}
		}()
		wg.Wait()
		close(writes)
		at := <-sealedAt
		for seq := range writes {
			if seq > at {
				t.Fatalf("entry %d landed after the seal at %d", seq, at)
			}
		}
		for _, st := range []*Store{s, other, New(b)} {
			err := st.AppendEntry("disruptions", at+1, entry(at+1, "late"))
			var se *SealedError
			if !errors.As(err, &se) || se.Seal.Logs()[0] != "disruptions-2" {
				t.Fatalf("a write after the seal: %v", err)
			}
			head, err := st.LogHeadOf("disruptions")
			if err != nil || head.Seq != at || head.Sealed == nil || head.Sealed.Seq != at {
				t.Fatalf("head after the seal: %+v %v", head, err)
			}
			if got, err := st.Entries("disruptions", 0, 0); err != nil || int64(len(got)) != at {
				t.Fatalf("the reads after the seal: %d entries, %v", len(got), err)
			}
		}
	})
}

func TestASealedLogClosesNoGap(t *testing.T) {
	each(t, func(t *testing.T, b Backend, s *Store) {
		ctx := context.Background()
		if err := b.Create(ctx, entryKey("disruptions", 1), entry(1, "w"), nil); err != nil {
			t.Fatal(err)
		}
		if err := b.Create(ctx, entryKey("disruptions", 3), sealEntry(3), nil); err != nil {
			t.Fatal(err)
		}
		var se *SealedError
		if err := s.CloseGap("disruptions", 2, entry(2, "w")); !errors.As(err, &se) {
			t.Fatalf("a gap closed in a sealed log: %v", err)
		}
	})
}
