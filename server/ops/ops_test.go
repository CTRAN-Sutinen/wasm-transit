package ops

import (
	"errors"
	"strings"
	"testing"
)

// An answer is read strictly: a field the schema does not name, or a
// required field that is missing, fails with the op and the field.
func TestAnAnswerThatDiffersFromItsSchemaNamesTheOpAndTheField(t *testing.T) {
	plan := `{"id":"p","name":"P","effective_from":"2026-01-01","status":"published","network_hash":"sha256:n"}`
	cases := []struct {
		name, answer, field, problem string
	}{
		{"an extra field", `{"op":"in_use","plans":[],"surplus":1}`, "surplus", "unknown"},
		{"a missing field", `{"op":"in_use"}`, "plans", "missing"},
		{"a missing field inside", `{"op":"in_use","plans":[` + strings.Replace(plan, `,"network_hash":"sha256:n"`, "", 1) + `]}`, "plans.network_hash", "missing"},
		{"another op's answer", `{"op":"in_force","plans":[]}`, "op", `not "in_use"`},
	}
	for _, c := range cases {
		var out PlansInUseAnswer
		err := checked("plans", "in_use", []byte(c.answer), &out)
		var ae *AnswerError
		var fe *FieldError
		if !errors.As(err, &ae) || ae.Capability != "plans" || ae.Op != "in_use" {
			t.Errorf("%s: %v names no op", c.name, err)
			continue
		}
		if !errors.As(err, &fe) || fe.Path != c.field || !strings.Contains(fe.Problem, c.problem) {
			t.Errorf("%s: %v, want the field %q %s", c.name, err, c.field, c.problem)
		}
	}
	var out PlansInUseAnswer
	if err := checked("plans", "in_use", []byte(`{"op":"in_use","plans":[`+plan+`]}`), &out); err != nil || out.Plans[0].NetworkHash != "sha256:n" {
		t.Fatalf("the answer as the schema says: %v %+v", err, out)
	}
}

// A field the schema leaves open is kept, and written back (in key order).
func TestAnOpenFieldIsKept(t *testing.T) {
	var p PublishedPlan
	in := `{"effective_from":"2026-01-01","id":"p","later":true,"name":"P","network_hash":"sha256:n","status":"published"}`
	if err := p.UnmarshalJSON([]byte(in)); err != nil {
		t.Fatal(err)
	}
	if string(p.Extra["later"]) != "true" || string(JSON(p)) != in {
		t.Fatalf("kept %v, wrote %s", p.Extra, JSON(p))
	}
}
