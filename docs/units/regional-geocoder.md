# Regional geocoder

The regional geocoder is built (`docs/architecture/web.md`, "The
geocoder is a small index of the region"). Its index was built and
QA'd on BBBike's Portland extract, which ends at 45.68° N, so Clark
County north of Hazel Dell is not in it yet.

## Still open

1. **The full region from the recipe's own source.** Run
   `just geocoder-index "-123.20,45.25,-122.10,45.95"` end to end: its
   download of the Washington and Oregon extracts from Geofabrik, the
   merge, and the cut to the region have not run yet (Geofabrik
   answered at 15 to 70 KB/s from the dev machine on 2026-12-02). Then
   load it (`just geocoder`) and check Battle Ground and Ridgefield
   addresses in ride-now.

## Done when

- `just geocoder-index` has built the full region from Geofabrik, and
  ride-now finds an address in Battle Ground and one in Ridgefield.
