-- Issue #605's migration gave events that asked for nothing (no parts) the
-- list [null] instead of []: the empty list's row came through as one null
-- part. Only parts stay in a list of parts.
UPDATE "TeamEvent" SET "parts" = COALESCE((
  SELECT jsonb_agg(p ORDER BY i) FROM jsonb_array_elements("parts") WITH ORDINALITY AS x(p, i) WHERE jsonb_typeof(p) = 'object'
), '[]'::jsonb)
WHERE jsonb_typeof("parts") = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements("parts") AS p WHERE jsonb_typeof(p) <> 'object');
