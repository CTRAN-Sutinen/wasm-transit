// Command store runs the sync store's offline tools (docs/FORMATS.md),
// with no server. Only verify and revert run cap-log.
//
//	store verify [-wasm M] <url>   read the whole store; exit 1 on the first break.
//	                              Each log's checkpoints are compared with the
//	                              fold of their entries, by cap-log (-wasm)
//	store gc [-grace D] <url>     collect orphan blobs, with the
//	                              collector's own delete-capable credentials
//	store dump <url> <dir>        write every object to a folder, to read the
//	                              store with no object storage tools: each at
//	                              <dir>/<key>, a blob's envelope beside it
//	                              (<key>.meta.json); read only
//	store copy <dir> <url>        carry a directory store an older build
//	                              wrote into a bucket, then verify it
//	store revert [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url> <pointer> <hash>
//	                              the emergency procedure: move a pointer
//	                              back to a head its log holds, as a new
//	                              logged commit, and list the commits the
//	                              move dropped (docs/FORMATS.md, "Rolling
//	                              a version back")
//	store move [-apply] [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url> <store kind>=<log> ...
//	                              move kinds to new logs (docs/FORMATS.md): each source
//	                              log seals whole, so every kind it holds is
//	                              named. Without -apply, the plan only: verify,
//	                              the checks, and what each log takes
//	store move -finish [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url>
//	                              finish every move a crash left half done
//
// <url> is a store URL: s3://bucket/prefix[?endpoint=URL&region=R]
// or gs://bucket/prefix, with the credentials DEPLOYMENTS-SERVER.md
// names ("Prepare the bucket"). Each prints its report
// as JSON on stdout.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"rustwasm/server/kinds"
	"rustwasm/server/move"
	"rustwasm/server/ops"
	"rustwasm/server/store"
	"rustwasm/server/wasmhost"
)

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	ctx := context.Background()
	var report any
	var err error
	switch cmd, args := os.Args[1], os.Args[2:]; cmd {
	case "verify":
		fs := flag.NewFlagSet("verify", flag.ExitOnError)
		logm := fs.String("wasm", "../web/pkg/server.wasm", "the server's module, whose cap-log folds each log's checkpoints")
		kinds := fs.String("kinds", "../web/pkg/kinds.json", "the kind table the existence check judges with (D-233): each broken reference of each log's fold at its head is reported, with the entry that broke it; empty: no check")
		fs.Parse(args)
		need(fs.Args(), 1)
		report, err = withBackend(ctx, fs.Arg(0), func(b store.Backend) (any, error) {
			m := &logModule{ctx: ctx, path: *logm}
			if *kinds == "" {
				return store.VerifyFolding(ctx, b, m.fold)
			}
			table, err := os.ReadFile(*kinds)
			if err != nil {
				return nil, fmt.Errorf("-kinds: %w", err)
			}
			r, err := store.VerifyChecking(ctx, b, m.fold, m.references(table, store.New(b)))
			if err != nil {
				return r, err
			}
			t, err := kindsTable(table)
			if err != nil {
				return r, err
			}
			r.Pins, err = m.verifyPins(ctx, b, t)
			return r, err
		})
	case "gc":
		fs := flag.NewFlagSet("gc", flag.ExitOnError)
		grace := fs.Duration("grace", store.OrphanGrace, "collect only orphans older than this")
		fs.Parse(args)
		need(fs.Args(), 1)
		report, err = withBackend(ctx, fs.Arg(0), func(b store.Backend) (any, error) {
			return store.New(b).GC(int64(*grace / time.Millisecond))
		})
	case "dump":
		need(args, 2)
		report, err = withBackend(ctx, args[0], func(b store.Backend) (any, error) { return store.Dump(ctx, b, args[1]) })
	case "copy":
		need(args, 2)
		report, err = withBackend(ctx, args[1], func(b store.Backend) (any, error) { return store.CopyDir(ctx, args[0], b) })
	case "revert":
		fs := flag.NewFlagSet("revert", flag.ExitOnError)
		writer := fs.String("writer", "revert", "the writer the commit names (the operator)")
		logm := fs.String("wasm", "../web/pkg/server.wasm", "the server's module, whose cap-log finds the records that name a dropped commit")
		kinds := fs.String("kinds", "../web/pkg/kinds.json", "the kind table whose references name the dropped commits (D-233); empty: none are listed")
		fs.Parse(args)
		need(fs.Args(), 3)
		report, err = withBackend(ctx, fs.Arg(0), func(b store.Backend) (any, error) {
			r, err := store.Revert(store.New(b), fs.Arg(1), fs.Arg(2), *writer, time.Now().UnixMilli())
			if err != nil || len(r.Dropped) == 0 || *kinds == "" {
				return r, err
			}
			table, err := os.ReadFile(*kinds)
			if err != nil {
				return r, fmt.Errorf("the revert is done; -kinds: %w", err)
			}
			m := &logModule{ctx: ctx, path: *logm}
			if r.References, err = m.naming(b, table, r.Dropped); err != nil {
				return r, fmt.Errorf("the revert is done; the references into what it dropped: %w", err)
			}
			return r, nil
		})
	case "move":
		fs := flag.NewFlagSet("move", flag.ExitOnError)
		apply := fs.Bool("apply", false, "write the seals and the start entries; without it, the plan only")
		finish := fs.Bool("finish", false, "finish every move a crash left half done, and start none")
		writer := fs.String("writer", "move", "the writer the seals and start entries name (the operator)")
		logm := fs.String("wasm", "../web/pkg/server.wasm", "the server's module, whose cap-log seals, folds, and starts")
		kindsPath := fs.String("kinds", "../web/pkg/kinds.json", "the kind table the move follows")
		fs.Parse(args)
		if fs.NArg() < 1 || (!*finish && fs.NArg() < 2) {
			usage()
		}
		report, err = withBackend(ctx, fs.Arg(0), func(b store.Backend) (any, error) {
			raw, err := os.ReadFile(*kindsPath)
			if err != nil {
				return nil, fmt.Errorf("-kinds: %w", err)
			}
			t, err := kinds.Load(*kindsPath)
			if err != nil {
				return nil, err
			}
			m := &logModule{ctx: ctx, path: *logm}
			if *finish {
				return m.finishAll(store.New(b), t, *writer)
			}
			to := map[string]string{}
			for _, a := range fs.Args()[1:] {
				kind, log, ok := strings.Cut(a, "=")
				if !ok {
					return nil, fmt.Errorf("%q is not <store kind>=<log>", a)
				}
				to[kind] = log
			}
			return m.move(ctx, b, t, raw, to, *apply, *writer)
		})
	default:
		usage()
	}
	if report != nil {
		out, _ := json.MarshalIndent(report, "", "  ")
		fmt.Println(string(out))
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// logModule loads cap-log on first use, so a store with no checkpoint and
// no existence check needs no module.
type logModule struct {
	ctx  context.Context
	path string
	host *wasmhost.Host
}

func (m *logModule) load(why string) (ops.Log, error) {
	if m.host == nil {
		inst, err := wasmhost.New(m.ctx, m.path)
		if err != nil {
			return ops.Log{}, fmt.Errorf("the module that %s (-wasm %s): %w", why, m.path, err)
		}
		m.host = inst.As("log")
	}
	return ops.NewLog(m.host), nil
}

func (m *logModule) fold(log string, checkpoint []byte, entries []store.StoredEntry) ([]byte, error) {
	host, err := m.load("folds the " + log + " log")
	if err != nil {
		return nil, err
	}
	args := ops.LogFoldArgs{Log: log, Entries: ops.JSON(entries)}
	if checkpoint != nil {
		args.Checkpoint = json.RawMessage(checkpoint)
	}
	ans, err := host.Fold(m.ctx, args)
	if err != nil {
		return nil, err
	}
	return []byte(ans.Checkpoint), nil
}

func folder(ctx context.Context, logPath string) store.LogFolder {
	m := &logModule{ctx: ctx, path: logPath}
	return m.fold
}

// references runs cap-log's references op over the kind table's bytes
// (D-233), each kind in the log that holds it now.
func (m *logModule) references(table []byte, s *store.Store) store.ReferenceChecker {
	return func(heads map[string][]byte, entries map[string][]store.StoredEntry) (*store.ReferenceFindings, error) {
		kinds, err := placedKinds(table, s)
		if err != nil {
			return nil, err
		}
		folds, err := recordsOf(heads)
		if err != nil {
			return nil, err
		}
		host, err := m.load("checks the references")
		if err != nil {
			return nil, err
		}
		ans, raw, err := host.ReferencesRaw(m.ctx, ops.LogReferencesArgs{Kinds: kinds, Folds: ops.JSON(folds), Entries: ops.JSON(entries)})
		if err != nil {
			return nil, err
		}
		var unjudged []json.RawMessage
		if ans.Unjudged != nil {
			unjudged = ops.Items(ops.Field(raw, "unjudged"))
		}
		return &store.ReferenceFindings{KindTable: store.HashOf(table), Module: "cap-log@" + m.host.Hash(), Broken: ops.Items(ops.Field(raw, "broken")), Unjudged: unjudged}, nil
	}
}

// placedKinds is the kind table's kinds, each with the log its seals
// continue it in.
func placedKinds(table []byte, s *store.Store) (json.RawMessage, error) {
	raw, err := tableKinds(table)
	if err != nil {
		return nil, err
	}
	var entries []map[string]any
	if err := json.Unmarshal(raw, &entries); err != nil {
		return nil, fmt.Errorf("-kinds: %w", err)
	}
	for _, e := range entries {
		log, _ := e["log"].(string)
		kind, _ := e["store_kind"].(string)
		if log == "" {
			continue
		}
		now, _, err := move.Follow(s, log, kind)
		if err != nil {
			return nil, err
		}
		e["log"] = now
	}
	return json.Marshal(entries)
}

func tableKinds(table []byte) (json.RawMessage, error) {
	var t struct {
		Kinds json.RawMessage `json:"kinds"`
	}
	if err := json.Unmarshal(table, &t); err != nil || t.Kinds == nil {
		return nil, fmt.Errorf("-kinds: not a kind table: %v", err)
	}
	return t.Kinds, nil
}

func recordsOf(heads map[string][]byte) (map[string]json.RawMessage, error) {
	folds := map[string]json.RawMessage{}
	for log, head := range heads {
		var c struct {
			Records json.RawMessage `json:"records"`
		}
		if err := json.Unmarshal(head, &c); err != nil {
			return nil, fmt.Errorf("the %s log's fold: %w", log, err)
		}
		folds[log] = c.Records
	}
	return folds, nil
}

// naming answers the head records that name a dropped commit's document
// by hash (cap-log naming, D-233).
func (m *logModule) naming(b store.Backend, table []byte, dropped []store.LogEntry) ([]json.RawMessage, error) {
	kinds, err := placedKinds(table, store.New(b))
	if err != nil {
		return nil, err
	}
	heads, _, err := store.HeadFolds(m.ctx, b, m.fold)
	if err != nil {
		return nil, err
	}
	folds, err := recordsOf(heads)
	if err != nil {
		return nil, err
	}
	hashes := []string{}
	for _, d := range dropped {
		hashes = append(hashes, d.To)
	}
	host, err := m.load("finds the references")
	if err != nil {
		return nil, err
	}
	_, raw, err := host.NamingRaw(m.ctx, ops.LogNamingArgs{Kinds: kinds, Folds: ops.JSON(folds), Hashes: hashes})
	if err != nil {
		return nil, err
	}
	return ops.Items(ops.Field(raw, "references")), nil
}

func kindsTable(raw []byte) (*kinds.Table, error) {
	var t kinds.Table
	if err := json.Unmarshal(raw, &t); err != nil {
		return nil, fmt.Errorf("-kinds: %w", err)
	}
	return &t, nil
}

// verifyPins checks that each record's pin of a log entry names the entry
// it named when it was written: the entry at its seq, in a log that the
// pinned kind passed through, hashes to the pin's hash (D-232). The kind
// table's pick names the fields. A pin with no hash, written before the
// hash was kept, is counted and not checked.
func (m *logModule) verifyPins(ctx context.Context, b store.Backend, t *kinds.Table) (*store.PinReport, error) {
	e := t.PickKind()
	if e == nil || e.Pick.Entry == "" || e.Log == "" {
		return nil, nil
	}
	s := store.New(b)
	path, _, err := move.Path(s, e.Log, e.StoreKind)
	if err != nil {
		return nil, err
	}
	heads, _, err := store.HeadFolds(ctx, b, m.fold)
	if err != nil {
		return nil, err
	}
	r := &store.PinReport{}
	for log, head := range heads {
		var c struct {
			Records map[string]map[string]struct {
				Value json.RawMessage `json:"value"`
			} `json:"records"`
		}
		if err := json.Unmarshal(head, &c); err != nil {
			return r, fmt.Errorf("the %s log's fold: %w", log, err)
		}
		for kind, byID := range c.Records {
			for id, held := range byID {
				var fields map[string]json.RawMessage
				if json.Unmarshal(held.Value, &fields) != nil {
					continue
				}
				var seq int64
				var hash string
				if json.Unmarshal(fields[e.Pick.Seq], &seq) != nil || seq <= 0 {
					continue
				}
				if json.Unmarshal(fields[e.Pick.Entry], &hash) != nil || hash == "" {
					r.Unhashed++
					continue
				}
				found := false
				for _, at := range path {
					got, err := s.Entries(at, seq-1, seq)
					if err != nil {
						return r, err
					}
					if len(got) == 1 && store.HashOf([]byte(got[0].Text)) == hash {
						found = true
						break
					}
				}
				if !found {
					return r, &store.VerifyError{Key: "logs/" + log, Reason: fmt.Sprintf("%s %s pins entry %d of the %s log by %s, and no log it passed through (%s) holds that entry", kind, id, seq, e.StoreKind, hash, strings.Join(path, ", "))}
				}
				r.Checked++
			}
		}
	}
	return r, nil
}

type moveReport struct {
	Plan    *move.Plan          `json:"plan"`
	Verify  *store.VerifyReport `json:"verify"`
	Applied bool                `json:"applied"`
}

// A logModule is a move.Log that loads its module on the first call.
func (m *logModule) Fold(ctx context.Context, args ops.LogFoldArgs) (ops.LogFoldAnswer, error) {
	l, err := m.load("moves the logs")
	if err != nil {
		return ops.LogFoldAnswer{}, err
	}
	return l.Fold(ctx, args)
}

func (m *logModule) Seal(ctx context.Context, args ops.LogSealArgs) (ops.LogSealAnswer, error) {
	l, err := m.load("moves the logs")
	if err != nil {
		return ops.LogSealAnswer{}, err
	}
	return l.Seal(ctx, args)
}

func (m *logModule) Start(ctx context.Context, args ops.LogStartArgs) (ops.LogStartAnswer, error) {
	l, err := m.load("moves the logs")
	if err != nil {
		return ops.LogStartAnswer{}, err
	}
	return l.Start(ctx, args)
}

// move verifies the store, and halts on a break, before it plans: a move
// that starts from a broken log carries the break into the log that
// continues it. A broken reference is a finding, and the move goes on.
func (m *logModule) move(ctx context.Context, b store.Backend, t *kinds.Table, raw []byte, to map[string]string, apply bool, writer string) (any, error) {
	s := store.New(b)
	r := &moveReport{}
	checked, err := store.VerifyChecking(ctx, b, m.fold, m.references(raw, s))
	r.Verify = &checked
	if err != nil {
		return r, fmt.Errorf("store verify reports a break, and the move does not start: %w", err)
	}
	if r.Plan, err = move.MakePlan(s, t, store.HashOf(raw), to); err != nil {
		return r, err
	}
	if err := move.Quarantined(s, m, r.Plan); err != nil {
		return r, err
	}
	if !apply {
		return r, nil
	}
	if _, err := m.load("moves the logs"); err != nil {
		return r, err
	}
	if err := move.Finish(s, m, r.Plan.Seal(), writer, "cap-log@"+m.host.Hash()); err != nil {
		return r, fmt.Errorf("the move is sealed and not finished (store move -finish, or any server's boot, finishes it): %w", err)
	}
	r.Applied = true
	return r, nil
}

type finishReport struct {
	Finished []string `json:"finished"`
}

func (m *logModule) finishAll(s *store.Store, t *kinds.Table, writer string) (any, error) {
	r := &finishReport{Finished: []string{}}
	seen := map[string]bool{}
	for _, e := range t.Kinds {
		if e.Log == "" || e.Receive == "" {
			continue
		}
		now, waiting, err := move.Follow(s, e.Log, e.StoreKind)
		if err != nil {
			return r, err
		}
		if waiting == nil || seen[now] {
			continue
		}
		seen[now] = true
		if _, err := m.load("finishes the moves"); err != nil {
			return r, err
		}
		if err := move.Finish(s, m, *waiting, writer, "cap-log@"+m.host.Hash()); err != nil {
			return r, fmt.Errorf("the move that sealed %s: %w", now, err)
		}
		r.Finished = append(r.Finished, now)
	}
	return r, nil
}

func withBackend(ctx context.Context, url string, f func(store.Backend) (any, error)) (any, error) {
	b, err := store.OpenBackend(ctx, url)
	if err != nil {
		return nil, err
	}
	return f(b)
}

func need(args []string, n int) {
	if len(args) != n {
		usage()
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: store verify [-wasm server.wasm] [-kinds kinds.json] <url> | store gc [-grace 168h] <url> | store dump <url> <dir> | store copy <dir> <url> | store revert [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url> <pointer> <hash> | store move [-apply] [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url> <store kind>=<log> ... | store move -finish [-writer W] [-wasm server.wasm] [-kinds kinds.json] <url>")
	os.Exit(2)
}
