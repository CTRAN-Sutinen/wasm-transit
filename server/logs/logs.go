// Package logs keeps the logs of records (D-190; docs/FORMATS.md, "The
// logs"; docs/architecture/server.md, "One path for a log"). The host
// orders and stores entries and checkpoints, and treats every entry,
// checkpoint, record, and document as opaque bytes. cap-log folds them,
// and a log's receiving capability writes each entry through its
// `receive` op: the op answers the entry and the documents it wrote, and
// the host decides nothing.
//
// One entry point each: Receive writes one entry, a log's fold answers
// its documents (Head, Current, Pins), and HandleLogs serves /logs/. A
// key that landed answers the entry that holds it, so a resend lands
// once. A write is a 409 only when an entry after the page's `read_seq`
// changed a record that the write changes.
//
// `node tools/caps-run.mjs kind <tag>` prints a kind's log, its routes,
// and the ops that write and fold it.
package logs

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sort"
	"sync"
	"sync/atomic"

	"rustwasm/server/kinds"
	"rustwasm/server/move"
	"rustwasm/server/ops"
	"rustwasm/server/store"
	"rustwasm/server/wasmhost"
)

// Deps is what the host gives the logs. Each is read when a log is first
// used, so a test sets the server's fields before.
type Deps struct {
	Store *store.Store
	Table func() (*kinds.Table, error)
	Long  func() *wasmhost.Held
	// MayWrite is the policy's write rule for a person's write.
	MayWrite func(r *http.Request, rule string) (bool, string)
	// WriteDate is today in the agency's zone, the date a reference rule
	// reads a dated state on.
	WriteDate func() string
	// Forward brings an older document to the current version (cap-migrate).
	Forward func(kind string, doc json.RawMessage) (json.RawMessage, bool, error)
}

// Logs are the logs that the kind table names with a receiving
// capability. With no store or no table, there are none.
type Logs struct {
	store     *store.Store
	table     func() (*kinds.Table, error)
	long      func() *wasmhost.Held
	mayWrite  func(r *http.Request, rule string) (bool, string)
	writeDate func() string
	forward   func(kind string, doc json.RawMessage) (json.RawMessage, bool, error)

	mu   sync.Mutex
	kept map[string]*Log
	// current names the log that holds each store kind now. The other kept
	// logs are sealed: their reads are served and their writes refused.
	current map[string]string
	// replan is set when a fold meets a seal it had not seen, so the next
	// read of the logs follows it.
	replan atomic.Bool
	// alarmed holds the placement alarms raised, so each is raised once.
	alarmMu sync.Mutex
	alarmed map[string]bool
}

func New(d Deps) *Logs {
	return &Logs{store: d.Store, table: d.Table, long: d.Long, mayWrite: d.MayWrite, writeDate: d.WriteDate, forward: d.Forward}
}

func (l *Log) Name() string { return l.name }

// Rule is the write rule of the log's first kind, or "" for none.
func (l *Log) Rule() string {
	if len(l.kinds) == 0 {
		return ""
	}
	return l.kinds[0].Rule()
}

// docs is guarded by fold.mu.
type Log struct {
	name    string
	receive string
	kinds   []kinds.Entry
	fold    *fold
	docs    map[string]logDoc
	intent  bool
}

// withModule runs `use` as the capability on the long-lived instance. Only
// the logs' heads outlive the call (wasmhost.Held.Sequence).
func (ls *Logs) withModule(ctx context.Context, capability string, use func(*wasmhost.Host) error) error {
	return ls.long().Sequence(ctx, func(inst *wasmhost.Instance) error { return use(inst.As(capability)) })
}

// all answers the logs by the store's placement: each kind of
// the kind table is in the log its seals continue it in. A move found half
// done is finished first. The logs are planned again after a fold meets a
// seal it had not seen.
func (ls *Logs) all() map[string]*Log {
	ls.mu.Lock()
	kept := ls.kept
	ls.mu.Unlock()
	if kept != nil && !ls.replan.Load() {
		return kept
	}
	ls.replan.Store(false)
	t, err := ls.table()
	if err != nil || ls.store == nil {
		ls.mu.Lock()
		defer ls.mu.Unlock()
		if ls.kept == nil {
			ls.kept = map[string]*Log{}
		}
		return ls.kept
	}
	paths := ls.place(t)
	ls.mu.Lock()
	defer ls.mu.Unlock()
	ls.kept, ls.current = ls.build(t, paths, ls.kept)
	return ls.kept
}

// currentLog answers the log that holds the store kind now.
func (ls *Logs) currentLog(storeKind string) *Log {
	kept := ls.all()
	ls.mu.Lock()
	name := ls.current[storeKind]
	ls.mu.Unlock()
	return kept[name]
}

// place answers each logged kind's path: the logs it passed through, the
// one that holds it now last. A kind whose log cannot be read stays in the
// log the kind table names, and is planned again later.
func (ls *Logs) place(t *kinds.Table) map[string][]string {
	placed := map[string][]string{}
	module := ""
	for _, e := range t.Kinds {
		if e.Log == "" || e.Receive == "" {
			continue
		}
		path, waiting, err := move.Path(ls.store, e.Log, e.StoreKind)
		if err == nil && waiting != nil {
			if module == "" {
				module = "cap-log@" + ls.long().As("log").Hash()
			}
			at := path[len(path)-1]
			if ferr := move.Finish(ls.store, ls.logModule(), *waiting, "move", module); ferr != nil {
				ls.alarm("finish:"+at, "ALARM %s log: the move sealed at %d does not finish: %v", at, waiting.Seq, ferr)
			}
			path, _, err = move.Path(ls.store, e.Log, e.StoreKind)
		}
		if err != nil {
			ls.replan.Store(true)
			path = []string{e.Log}
		}
		placed[e.StoreKind] = path
	}
	return placed
}

func (ls *Logs) alarm(key, format string, args ...any) {
	ls.alarmMu.Lock()
	defer ls.alarmMu.Unlock()
	if ls.alarmed == nil {
		ls.alarmed = map[string]bool{}
	}
	if !ls.alarmed[key] {
		ls.alarmed[key] = true
		log.Printf(format, args...)
	}
}

// build keeps the Log of each log whose kinds did not move, so its fold
// stays. A sealed log a kind passed through is kept for its reads. The
// caller holds ls.mu.
func (ls *Logs) build(t *kinds.Table, paths map[string][]string, old map[string]*Log) (map[string]*Log, map[string]string) {
	byLog := map[string][]kinds.Entry{}
	placed := map[string]string{}
	var names []string
	for _, e := range t.Kinds {
		path, ok := paths[e.StoreKind]
		if !ok {
			continue
		}
		placed[e.StoreKind] = path[len(path)-1]
		for _, at := range path {
			if byLog[at] == nil {
				names = append(names, at)
			}
			byLog[at] = append(byLog[at], e)
		}
	}
	// The kinds that one receiving capability writes in one entry share a
	// log. A store that split them refuses those writes in the module.
	together := map[string]string{}
	for _, e := range t.Kinds {
		if at, ok := placed[e.StoreKind]; ok {
			group := e.Log + "/" + e.Receive
			if other, seen := together[group]; seen && other != at {
				ls.alarm("split:"+group, "ALARM the store holds %s's kinds in the %s and %s logs, and this build's %s ops write them in one entry: those ops are refused", e.Log, other, at, e.Receive)
			}
			together[group] = at
		}
	}
	kept := map[string]*Log{}
	for _, name := range names {
		es := byLog[name]
		if l := old[name]; l != nil && sameKinds(l.kinds, es) {
			kept[name] = l
			continue
		}
		for _, e := range es[1:] {
			if e.Receive != es[0].Receive {
				ls.alarm("receive:"+name, "ALARM the %s log holds kinds of the %s and %s capabilities, and one log has one receiving capability", name, es[0].Receive, e.Receive)
			}
		}
		kept[name] = ls.newLog(name, es)
	}
	return kept, placed
}

func sameKinds(a, b []kinds.Entry) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].StoreKind != b[i].StoreKind {
			return false
		}
	}
	return true
}

func (ls *Logs) newLog(name string, es []kinds.Entry) *Log {
	l := &Log{name: name, receive: es[0].Receive, docs: map[string]logDoc{}}
	l.intent = es[0].Intent == nil || *es[0].Intent
	l.fold = &fold{name: name, assemble: func(records map[string]json.RawMessage) error { return ls.assembleKept(l, records) }, documents: func() map[string]string {
		hashes := map[string]string{}
		for _, k := range l.kinds {
			hashes[k.StoreKind+"_hash"] = l.docs[k.StoreKind].hash
		}
		if len(l.kinds) == 1 {
			hashes["document"] = l.docs[l.kinds[0].StoreKind].hash
		}
		return hashes
	}, onSeal: func() { ls.replan.Store(true) }}
	for _, e := range es {
		l.kinds = append(l.kinds, e)
		// A revert of an LWW kind writes its records back, stamped to win the
		// merge (D-193).
		if e.Merge == "lww" && e.Module != "" {
			module := e.Module
			l.fold.revise = func(states json.RawMessage, nowMs int64) (json.RawMessage, error) {
				var out struct {
					Written json.RawMessage `json:"written"`
				}
				ctx := context.Background()
				err := ls.withModule(ctx, module, func(host *wasmhost.Host) error {
					return host.Invoke(ctx, ops.Named("log_revert", map[string]any{"states": states, "now_ms": nowMs}), &out)
				})
				return out.Written, err
			}
		}
	}
	return l
}

// placedKinds is the kind table's kinds as cap-log reads them, each with
// the log that holds it now.
func (ls *Logs) placedKinds(t *kinds.Table) json.RawMessage {
	var entries []map[string]any
	if json.Unmarshal(t.Raw, &entries) != nil {
		return t.Raw
	}
	ls.all()
	ls.mu.Lock()
	at := ls.current
	ls.mu.Unlock()
	for _, e := range entries {
		if kind, _ := e["store_kind"].(string); at[kind] != "" {
			e["log"] = at[kind]
		}
	}
	raw, err := json.Marshal(entries)
	if err != nil {
		return t.Raw
	}
	return raw
}

func ErrNoLog(name string) error {
	return fmt.Errorf("the kind table names no %s log (run `just caps`)", name)
}

func (ls *Logs) Get(name string) *Log {
	return ls.all()[name]
}

func (ls *Logs) Names() []string {
	var names []string
	for name := range ls.all() {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// holdsNow says whether the log holds any kind now, not only sealed copies.
func (ls *Logs) holdsNow(l *Log) bool {
	ls.mu.Lock()
	defer ls.mu.Unlock()
	for _, k := range l.kinds {
		if ls.current[k.StoreKind] == l.name {
			return true
		}
	}
	return false
}

// KindLogs answers the log that holds each logged store kind now.
func (ls *Logs) KindLogs() map[string]string {
	ls.all()
	ls.mu.Lock()
	defer ls.mu.Unlock()
	out := make(map[string]string, len(ls.current))
	for k, v := range ls.current {
		out[k] = v
	}
	return out
}
