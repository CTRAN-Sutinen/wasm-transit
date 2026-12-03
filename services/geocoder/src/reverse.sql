-- ?1 and ?2 the point (lat, lon), ?3 metres per degree of longitude
-- there, ?4 the cells around it as a JSON array, ?5 the radius in
-- metres, ?6 how many.
SELECT id, layer, name, locality, lon, lat,
  ((lon - ?2) * ?3) * ((lon - ?2) * ?3)
  + ((lat - ?1) * 111195) * ((lat - ?1) * 111195) AS d2
FROM place
WHERE cell IN (SELECT value FROM json_each(?4))
  AND layer IN ('address', 'venue', 'street')
  AND d2 <= ?5 * ?5
ORDER BY d2, id
LIMIT ?6;
