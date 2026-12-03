package main

// Pins that the geocoder proxy forwards the user's input with the
// deployment's query policy, never the page's, and that the manifest
// lists the service exactly when it is configured.

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"rustwasm/server/manifest"
	"rustwasm/server/proxy"
)

func TestGeocodeProxy(t *testing.T) {
	var asked map[string][]string
	pelias := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = map[string][]string(r.URL.Query())
		asked["path"] = []string{r.URL.Path}
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"type":"FeatureCollection","features":[]}`)
	}))
	defer pelias.Close()

	policy := filepath.Join(t.TempDir(), "geocoder.json")
	os.WriteFile(policy, []byte(`{"reverse":{"size":1,"layers":"address,street","boundary.circle.radius":0.25},"autocomplete":{"size":5}}`), 0o644)
	g, err := proxy.LoadGeocoder(pelias.URL, policy)
	if err != nil {
		t.Fatal(err)
	}
	s := &server{wasm: newTestHost(t), geocoder: g}
	mux := http.NewServeMux()
	mux.HandleFunc("/geocode/", s.geocode)
	mux.HandleFunc("/manifest", s.manifest().HandleManifest)
	srv := httptest.NewServer(mux)
	defer srv.Close()

	get := func(path string) (int, string) {
		t.Helper()
		resp, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(body)
	}
	one := func(k string) string {
		if v := asked[k]; len(v) == 1 {
			return v[0]
		}
		return ""
	}

	code, body := get("/geocode/reverse?point.lat=45.6&point.lon=-122.5&layers=venue&size=40&api_key=x")
	if code != 200 || body != `{"type":"FeatureCollection","features":[]}` {
		t.Fatalf("reverse: %d %s", code, body)
	}
	want := map[string]string{
		"path": "/v1/reverse", "point.lat": "45.6", "point.lon": "-122.5",
		"layers": "address,street", "size": "1", "boundary.circle.radius": "0.25", "api_key": "",
	}
	for k, v := range want {
		if one(k) != v {
			t.Fatalf("reverse forwarded %s=%q, want %q (all: %v)", k, one(k), v, asked)
		}
	}

	get("/geocode/autocomplete?text=1400%20NE%20136th&focus.point.lat=45.6&focus.point.lon=-122.5")
	if one("path") != "/v1/autocomplete" || one("text") != "1400 NE 136th" || one("focus.point.lat") != "45.6" || one("size") != "5" {
		t.Fatalf("autocomplete forwarded %v", asked)
	}

	asked = nil
	if code, _ := get("/geocode/place?ids=x"); code != 404 || asked != nil {
		t.Fatalf("unknown op: %d, forwarded %v", code, asked)
	}

	var m manifest.Manifest
	_, body = get("/manifest")
	if err := json.Unmarshal([]byte(body), &m); err != nil {
		t.Fatal(err)
	}
	if m.Services["geocoder"].Path != "/geocode" || m.Services["geocoder"].Query["reverse"]["layers"] != "address,street" {
		t.Fatalf("manifest services: %+v", m.Services)
	}

	s.geocoder = nil
	s.basemapURL = "https://tiles.agency.test/basemap-20261202.json"
	_, body = get("/manifest")
	m = manifest.Manifest{}
	json.Unmarshal([]byte(body), &m)
	if b := m.Services["basemap"]; b.URL != s.basemapURL || b.Path != "" || len(m.Services) != 1 {
		t.Fatalf("the tile service is named by its URL: %+v", m.Services)
	}
	s.basemapURL = ""
	if code, _ := get("/geocode/reverse?point.lat=45.6&point.lon=-122.5"); code != 404 {
		t.Fatalf("unconfigured: %d", code)
	}
	_, body = get("/manifest")
	m = manifest.Manifest{}
	json.Unmarshal([]byte(body), &m)
	if m.Services != nil {
		t.Fatalf("unconfigured manifest lists %+v", m.Services)
	}

	os.WriteFile(policy, []byte(`{"place":{"size":1}}`), 0o644)
	if _, err := proxy.LoadGeocoder(pelias.URL, policy); err == nil {
		t.Fatal("a policy for an unknown op loaded")
	}
}
