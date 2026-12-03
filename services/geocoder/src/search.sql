-- ?1 the FTS5 query, ?2 and ?3 the focus point (lat, lon; NULL for none),
-- ?4 metres per degree of longitude at the focus, ?5 how many.
SELECT p.id, p.layer, p.name, p.locality, p.lon, p.lat
FROM place_text JOIN place p ON p.id = place_text.rowid
WHERE place_text MATCH ?1
ORDER BY CASE WHEN ?2 IS NULL THEN place_text.rank
  ELSE ((p.lon - ?3) * ?4) * ((p.lon - ?3) * ?4)
     + ((p.lat - ?2) * 111195) * ((p.lat - ?2) * 111195) END
LIMIT ?5;
