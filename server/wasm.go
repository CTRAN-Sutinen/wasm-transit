package main

// Only package wasmhost touches the module ABI. Everything above it
// speaks typed Go values. The server runs one module (`-wasm`) as
// the instances docs/architecture/server.md names: the long-lived one,
// authz's own, and a fresh one for each import or publish.

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"

	"rustwasm/server/ops"
	"rustwasm/server/wasmhost"
)

type WasmHost = wasmhost.Host
type Instance = wasmhost.Instance

const defaultWasm = "../web/pkg/server.wasm"

// NewWasmHost compiles the module once for each process, and makes a new
// instance of it each call.
func NewWasmHost(ctx context.Context, path string) (*Instance, error) {
	return wasmhost.New(ctx, path)
}

// The server's one module. Tests make a server around one instance
// (`wasm`), and every other instance comes from it.
func (s *server) longLived() *wasmhost.Held {
	s.longOnce.Do(func() {
		if s.long == nil {
			s.long = wasmhost.NewHeld("long-lived", s.wasm.Instance())
		}
	})
	return s.long
}

func (s *server) as(capability string) *WasmHost { return s.longLived().As(capability) }

// withModule runs `use` as the capability on the long-lived instance.
func (s *server) withModule(ctx context.Context, capability string, use func(*WasmHost) error) error {
	return s.longLived().Sequence(ctx, func(inst *Instance) error { return use(inst.As(capability)) })
}

// fresh is an instance of its own, for an import or a publish, so the
// memory it used goes with it. The caller closes it.
func (s *server) fresh(ctx context.Context) (*Instance, error) {
	return s.longLived().Current().Fresh(ctx)
}

// The capabilities the server calls by name. gen-assemblies links them
// into the server's module, with each one the kind list names.
//
//go:embed capabilities.json
var ownCapabilities []byte

func unlinked(inst *Instance) []string {
	var own []string
	json.Unmarshal(ownCapabilities, &own)
	var missing []string
	for _, id := range own {
		if !inst.Links(id) {
			missing = append(missing, id)
		}
	}
	return missing
}

// differs names how the module differs from the one server/ops was
// written against: a capability it does not link, an op it does not
// answer, or op schemas with another digest. The `-wasm` flag can name any
// module, so this check is what makes the binary and its module agree.
func differs(inst *Instance, want map[string]ops.Capability) []string {
	ids := make([]string, 0, len(want))
	for id := range want {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	var out []string
	for _, id := range ids {
		c := want[id]
		if !inst.Links(id) {
			out = append(out, fmt.Sprintf("it links no %s", id))
			continue
		}
		answers := map[string]bool{}
		for _, op := range inst.Ops(id) {
			answers[op] = true
		}
		for _, op := range c.Ops {
			if !answers[op] {
				out = append(out, fmt.Sprintf("%s answers no %s", id, op))
			}
		}
		if got := inst.Schemas(id); got != c.Schemas {
			if got == "" {
				got = "none"
			}
			out = append(out, fmt.Sprintf("%s's op schemas are %s, and server/ops was written from %s", id, got, c.Schemas))
		}
	}
	return out
}

// unanswered are the ops the kind table names that the module's
// capabilities do not answer. The server calls them by the table's names
// (`ops.Named`), so the Go build cannot hold them.
func (s *server) unanswered() []string {
	t, err := s.kindTable()
	if err != nil {
		return nil
	}
	inst := s.longLived().Current()
	var out []string
	need := func(capability, op string) {
		if capability == "" || op == "" || !inst.Links(capability) {
			return
		}
		for _, have := range inst.Ops(capability) {
			if have == op {
				return
			}
		}
		out = append(out, capability+" "+op)
	}
	for _, e := range t.Kinds {
		need(e.Module, e.Validate)
		if e.WorkOrder != nil {
			need(e.Module, e.WorkOrder.Call)
		}
		if e.Pick != nil {
			need(e.Module, e.Pick.Export)
		}
		need(e.Receive, "receive")
		if e.Log != "" {
			need(e.Module, "log_document")
		}
		if e.Merge == "lww" {
			need(e.Module, "log_revert")
		}
	}
	return out
}

// unhosted are the capabilities the kind table names that the module
// does not link.
func (s *server) unhosted() []string {
	t, err := s.kindTable()
	if err != nil {
		return nil
	}
	inst := s.longLived().Current()
	seen := map[string]bool{}
	var missing []string
	for _, e := range t.Kinds {
		for _, id := range []string{e.Module, e.Receive} {
			if id != "" && !seen[id] && !inst.Links(id) {
				missing = append(missing, id)
			}
			seen[id] = true
		}
	}
	return missing
}

func (s *server) migrator() (*WasmHost, error) {
	return s.as("migrate"), nil
}

// forward returns a current or newer document unchanged. The module that
// reads a newer one refuses it, so the host never rewrites it.
func (s *server) forward(kind string, raw json.RawMessage) (doc json.RawMessage, migrated bool, err error) {
	m := ops.MigrateOn(s.longLived())
	ctx := context.Background()
	v, err := m.Version(ctx, ops.MigrateVersionArgs{Kind: kind, Document: raw})
	if err != nil {
		return nil, false, err
	}
	if v.Version >= v.Reads {
		return raw, false, nil
	}
	out, err := m.Migrate(ctx, ops.MigrateMigrateArgs{Kind: kind, Document: raw})
	if err != nil {
		return nil, false, err
	}
	return json.RawMessage(out.Canonical), true, nil
}
