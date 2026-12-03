package main

// Pins that the manifest names each regional service by its URL
// (docs/architecture/web.md, "External services"), and lists none that the
// deployment does not name.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"rustwasm/server/manifest"
)

func TestTheManifestNamesTheRegionalServices(t *testing.T) {
	s := &server{wasm: newTestHost(t)}
	read := func() manifest.Manifest {
		t.Helper()
		w := httptest.NewRecorder()
		s.manifest().HandleManifest(w, httptest.NewRequest(http.MethodGet, "/manifest", nil))
		var m manifest.Manifest
		if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	if m := read(); m.Services != nil {
		t.Fatalf("a deployment that names no service lists %+v", m.Services)
	}
	s.basemapURL = "https://tiles.agency.test/basemap-20261202.json"
	s.geocoderURL = "https://geocode.agency.test"
	m := read()
	if len(m.Services) != 2 || m.Services["basemap"] != (manifest.Service{URL: s.basemapURL}) || m.Services["geocoder"] != (manifest.Service{URL: s.geocoderURL}) {
		t.Fatalf("services: %+v", m.Services)
	}
}
