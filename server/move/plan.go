package move

import (
	"fmt"
	"sort"
	"strings"

	"rustwasm/server/kinds"
	"rustwasm/server/store"
)

// Plan is a move as the store tool reports it before it writes anything.
type Plan struct {
	// Sources are the logs the move seals, each at its head.
	Sources []SourceHead `json:"sources"`
	// Targets name the store kinds each log that continues them takes.
	Targets map[string][]string `json:"targets"`
	// Continues is the seal's map: each record kind of the move's kinds,
	// and the log that continues it.
	Continues map[string]string `json:"continues"`
	KindTable string            `json:"kind_table"`
}

type SourceHead struct {
	Log string `json:"log"`
	Seq int64  `json:"seq"`
}

// Seal is the seal every source of the plan gets.
func (p *Plan) Seal() store.Seal {
	var sources []string
	for _, s := range p.Sources {
		sources = append(sources, s.Log)
	}
	return store.Seal{Continues: p.Continues, Sources: sources, KindTable: p.KindTable}
}

// Refused is a move that the store tool does not start. Nothing was
// written.
type Refused struct{ Reasons []string }

func (r *Refused) Error() string { return "the move is refused: " + strings.Join(r.Reasons, "; ") }

// MakePlan checks a move of store kinds to logs against the store and the
// kind table. A source log seals whole, so every kind it holds is named. A
// split never separates kinds that one receiving capability writes in one
// entry, nor kinds that a reference cycle joins. A log that
// continues kinds takes them from one receiving capability, because one
// log has one receive op.
func MakePlan(s *store.Store, t *kinds.Table, tableHash string, to map[string]string) (*Plan, error) {
	var why []string
	at := map[string]string{} // store kind to its log now
	logged := map[string]*kinds.Entry{}
	for i := range t.Kinds {
		e := &t.Kinds[i]
		if e.Log == "" || e.Receive == "" {
			continue
		}
		logged[e.StoreKind] = e
		now, waiting, err := Follow(s, e.Log, e.StoreKind)
		if err != nil {
			return nil, err
		}
		if waiting != nil {
			why = append(why, fmt.Sprintf("the move that sealed the %s log at %d is not finished (store move -finish)", now, waiting.Seq))
		}
		at[e.StoreKind] = now
	}
	sources := map[string]bool{}
	for kind, log := range to {
		if logged[kind] == nil {
			why = append(why, fmt.Sprintf("%s is not a kind that a log keeps", kind))
			continue
		}
		if !store.ValidPointerName(log) {
			why = append(why, fmt.Sprintf("%q cannot name a log", log))
		}
		sources[at[kind]] = true
	}
	for kind, now := range at {
		if sources[now] && to[kind] == "" {
			why = append(why, fmt.Sprintf("the %s log seals whole, and the move names no log for %s", now, kind))
		}
	}
	targets := map[string][]string{}
	for kind, log := range to {
		if sources[log] {
			why = append(why, fmt.Sprintf("%s cannot continue in the %s log, which the move seals", kind, log))
		}
		targets[log] = append(targets[log], kind)
	}
	for log, ks := range targets {
		sort.Strings(ks)
		h, err := s.LogHeadOf(log)
		if err != nil {
			return nil, err
		}
		if h.Seq > 0 {
			why = append(why, fmt.Sprintf("the %s log has entries: a move continues kinds only in a new log", log))
		}
		for _, k := range ks[1:] {
			if logged[k] != nil && logged[ks[0]] != nil && logged[k].Receive != logged[ks[0]].Receive {
				why = append(why, fmt.Sprintf("the %s log would take %s (%s) and %s (%s): one log has one receiving capability", log, ks[0], logged[ks[0]].Receive, k, logged[k].Receive))
			}
		}
	}
	why = append(why, crossings(t, logged, to)...)
	if len(why) > 0 {
		sort.Strings(why)
		return nil, &Refused{why}
	}
	p := &Plan{Targets: targets, Continues: map[string]string{}, KindTable: tableHash}
	for kind, log := range to {
		p.Continues[kind] = log
		for _, r := range logged[kind].Records {
			p.Continues[r.Kind] = log
		}
	}
	var names []string
	for log := range sources {
		names = append(names, log)
	}
	sort.Strings(names)
	for _, log := range names {
		h, err := s.LogHeadOf(log)
		if err != nil {
			return nil, err
		}
		p.Sources = append(p.Sources, SourceHead{log, h.Seq})
	}
	return p, nil
}

// crossings answers the split's refusals: kinds that one receiving
// capability writes in one entry, and kinds that a reference cycle joins,
// sent to two logs.
func crossings(t *kinds.Table, logged map[string]*kinds.Entry, to map[string]string) []string {
	var why []string
	group := map[string]string{} // the kind table's log and receive, to a moved kind
	for kind := range to {
		e := logged[kind]
		if e == nil {
			continue
		}
		g := e.Log + "/" + e.Receive
		if other, ok := group[g]; ok && to[other] != to[kind] {
			a, b := other, kind
			if a > b {
				a, b = b, a
			}
			why = append(why, fmt.Sprintf("%s ops write %s and %s in one entry, and the move puts them in %s and %s", e.Receive, a, b, to[a], to[b]))
		}
		group[g] = kind
	}
	owner := map[string]string{} // record kind to store kind
	for kind, e := range logged {
		owner[kind] = kind
		for _, r := range e.Records {
			owner[r.Kind] = kind
		}
	}
	names := map[string]bool{}
	for kind := range logged {
		names[kind] = true
	}
	edges := t.References(owner)
	reach := func(from string) map[string]bool {
		seen := map[string]bool{}
		next := []string{from}
		for len(next) > 0 {
			k := next[0]
			next = next[1:]
			for _, n := range edges[k] {
				if !seen[n] {
					seen[n] = true
					next = append(next, n)
				}
			}
		}
		return seen
	}
	var moved []string
	for kind := range to {
		moved = append(moved, kind)
	}
	sort.Strings(moved)
	for i, a := range moved {
		for _, b := range moved[i+1:] {
			if to[a] != to[b] && reach(a)[b] && reach(b)[a] {
				why = append(why, fmt.Sprintf("a reference cycle joins %s and %s, and the move puts them in %s and %s", a, b, to[a], to[b]))
			}
		}
	}
	return why
}

// Quarantined refuses a plan whose source log quarantines an entry: the
// fold that the start entry copies would leave it out.
func Quarantined(s *store.Store, op Op, p *Plan) error {
	var why []string
	for _, src := range p.Sources {
		if src.Seq == 0 {
			continue
		}
		entries, err := s.Entries(src.Log, 0, src.Seq)
		if err != nil {
			return err
		}
		var ans struct {
			Quarantined []struct {
				Seq    int64  `json:"seq"`
				Reason string `json:"reason"`
			} `json:"quarantined"`
		}
		if err := op(map[string]any{"op": "fold", "log": src.Log, "entries": entries}, &ans); err != nil {
			return err
		}
		for _, q := range ans.Quarantined {
			why = append(why, fmt.Sprintf("the %s log quarantines entry %d (%s)", src.Log, q.Seq, q.Reason))
		}
	}
	if len(why) > 0 {
		return &Refused{why}
	}
	return nil
}
