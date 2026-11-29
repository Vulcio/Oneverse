-- Issue #605: a team on an event has leaders (line-up key LEAD), people needed
-- at least and at most, and its own positions. The roles events asked for
-- (Host, Speaker, Music leader, Media operator, Audio operator, Lights,
-- Technician), and the positions marked as leading the set, become the
-- leading places of the team they came from; the people on them stay on
-- them. Keyboard goes into Synth; the roles people listed and the roles
-- groups filled go.

ALTER TABLE "TeamEvent"
  ADD COLUMN "leaders" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "leadSupervised" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "peopleMin" INTEGER,
  ADD COLUMN "peopleMax" INTEGER,
  ADD COLUMN "required" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "takesGuests" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "TeamEventDate"
  ADD COLUMN "leaders" INTEGER,
  ADD COLUMN "peopleMin" INTEGER,
  ADD COLUMN "peopleMax" INTEGER;

ALTER TABLE "TeamEventType" ADD COLUMN "teams" JSONB NOT NULL DEFAULT '[]';

-- A part's key, as partKey() in @oneverse/core.
CREATE FUNCTION "_605_key"(p jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p->>'position' IS NOT NULL THEN 'position:' || (p->>'position')
    WHEN p->>'part' IS NOT NULL THEN p->>'part'
    ELSE 'name:' || lower(btrim(COALESCE(p->>'name', '')))
  END
$$;

-- A list of parts, [] when it isn't one.
CREATE FUNCTION "_605_list"(parts jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN parts IS NOT NULL AND jsonb_typeof(parts) = 'array' THEN parts ELSE '[]'::jsonb END
$$;

-- Whether a part leads its team (`team`, or "own" on a team's own type): a
-- role, or a part marked as leading the set, from no team or that team.
CREATE FUNCTION "_605_leads"(p jsonb, team text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(
    ((p->>'part') IN ('HOST', 'SPEAKER', 'MUSIC_LEADER', 'MEDIA_OPERATOR', 'SOUND_ENGINEER', 'LIGHTS', 'TECHNICIAN') OR (p->>'leadsSet') = 'true')
    AND (p->'openTo' IS NULL OR jsonb_typeof(p->'openTo') <> 'array' OR jsonb_array_length(p->'openTo') = 0 OR (p->'openTo') <@ jsonb_build_array(team, 'own')),
    false)
$$;

-- Keyboard into Synth in a list of parts (dropped where Synth is asked already).
CREATE FUNCTION "_605_synth"(parts jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN parts IS NULL OR jsonb_typeof(parts) <> 'array' THEN parts ELSE COALESCE((
    SELECT jsonb_agg(CASE WHEN p->>'part' = 'KEYBOARD' THEN jsonb_set(p, '{part}', '"SYNTH"') ELSE p END ORDER BY i)
    FROM jsonb_array_elements(parts) WITH ORDINALITY AS t(p, i)
    WHERE NOT (p->>'part' = 'KEYBOARD' AND EXISTS (SELECT 1 FROM jsonb_array_elements(parts) q WHERE q->>'part' = 'SYNTH'))
  ), '[]'::jsonb) END
$$;

-- Each event's leading parts' keys, before its parts change.
CREATE TEMP TABLE "_605_lead_keys" AS
SELECT e."id" AS "eventId", "_605_key"(p) AS "key"
FROM "TeamEvent" e, jsonb_array_elements("_605_list"(e."parts")) AS p
WHERE e."rehearsalForId" IS NULL AND "_605_leads"(p, e."teamId");

-- Someone on two of a date's leading parts keeps one place.
DELETE FROM "TeamEventAssignment" a
USING "TeamEventAssignment" b, "_605_lead_keys" ka, "_605_lead_keys" kb
WHERE a."eventId" = b."eventId" AND a."date" = b."date" AND a."userId" = b."userId" AND a."userId" IS NOT NULL
  AND ka."eventId" = a."eventId" AND ka."key" = a."partKey"
  AND kb."eventId" = b."eventId" AND kb."key" = b."partKey"
  AND (b."createdAt", b."id") < (a."createdAt", a."id");

UPDATE "TeamEventAssignment" a SET "partKey" = 'LEAD'
FROM "_605_lead_keys" k WHERE k."eventId" = a."eventId" AND k."key" = a."partKey";

-- Leading isn't a wish: wished leading parts go.
UPDATE "TeamEventAnswer" w SET "wishes" = ARRAY(SELECT x FROM unnest(w."wishes") AS x WHERE x NOT IN (SELECT k."key" FROM "_605_lead_keys" k WHERE k."eventId" = w."eventId"))
WHERE EXISTS (SELECT 1 FROM "_605_lead_keys" k WHERE k."eventId" = w."eventId" AND k."key" = ANY (w."wishes"));

-- The events: their leaders from the leading parts, their positions the rest.
-- An organisation's group with no leading part gets one leader (a team added
-- to an event is a place named after it); a team's own event, none.
UPDATE "TeamEvent" e SET
  "leaders" = LEAST(10, CASE WHEN c."leaders" = 0 AND e."organizationEventId" IS NOT NULL THEN 1 ELSE c."leaders" END),
  "required" = c."required",
  "takesGuests" = c."guests",
  "leadSupervised" = t."confirmOffers",
  "peopleMin" = NULLIF(LEAST(200, GREATEST(c."total", CASE WHEN c."leaders" = 0 AND e."organizationEventId" IS NOT NULL THEN 1 ELSE 0 END)), 0),
  "parts" = c."parts"
FROM "Team" t, (
  SELECT e2."id",
    COALESCE(SUM((p->>'count')::int) FILTER (WHERE "_605_leads"(p, e2."teamId")), 0)::int AS "leaders",
    COALESCE(BOOL_OR((p->>'required') = 'true') FILTER (WHERE "_605_leads"(p, e2."teamId")), false) AS "required",
    COALESCE(BOOL_OR(p->>'part' = 'SPEAKER') FILTER (WHERE "_605_leads"(p, e2."teamId")), false) AS "guests",
    COALESCE(SUM((p->>'count')::int), 0)::int AS "total",
    COALESCE(jsonb_agg(p - 'leadsSet' ORDER BY i) FILTER (WHERE NOT "_605_leads"(p, e2."teamId")), '[]'::jsonb) AS "parts"
  FROM "TeamEvent" e2
  LEFT JOIN LATERAL jsonb_array_elements("_605_list"(e2."parts")) WITH ORDINALITY AS x(p, i) ON true
  WHERE e2."rehearsalForId" IS NULL
  GROUP BY e2."id"
) c
WHERE c."id" = e."id" AND t."id" = e."teamId";

-- The types: a team's own type needs its team ("own"); an organisation's,
-- each group its parts come from. Leading parts become those teams' leaders.
UPDATE "TeamEventType" y SET
  "teams" = COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'teamId', g."teamId",
      'leaders', LEAST(10, CASE WHEN g."leaders" = 0 AND y."organizationId" IS NOT NULL THEN 1 ELSE g."leaders" END),
      'leadSupervised', false,
      'peopleMin', NULLIF(LEAST(200, GREATEST(g."total", CASE WHEN g."leaders" = 0 AND y."organizationId" IS NOT NULL THEN 1 ELSE 0 END)), 0),
      'peopleMax', NULL,
      'required', g."required",
      'takesGuests', g."guests"
    ) ORDER BY g."first")
    FROM (
      SELECT q."teamId",
        MIN(q.i) AS "first",
        COALESCE(SUM(q."count") FILTER (WHERE q."leads"), 0)::int AS "leaders",
        COALESCE(SUM(q."count"), 0)::int AS "total",
        COALESCE(BOOL_OR(q."required") FILTER (WHERE q."leads"), false) AS "required",
        COALESCE(BOOL_OR(q."speaker") FILTER (WHERE q."leads"), false) AS "guests"
      FROM (
        SELECT x.i,
          COALESCE(x.p->'openTo'->>0, 'own') AS "teamId",
          (x.p->>'count')::int AS "count",
          (x.p->>'required') = 'true' AS "required",
          x.p->>'part' = 'SPEAKER' AS "speaker",
          "_605_leads"(x.p, COALESCE(x.p->'openTo'->>0, 'own')) AS "leads"
        FROM jsonb_array_elements("_605_list"(y."parts")) WITH ORDINALITY AS x(p, i)
      ) q
      -- An organisation's type keeps only parts from one of its groups.
      WHERE y."teamId" IS NOT NULL OR q."teamId" <> 'own'
      GROUP BY q."teamId"
    ) g
  ), CASE WHEN y."teamId" IS NOT NULL THEN jsonb_build_array(jsonb_build_object('teamId', 'own', 'leaders', 0, 'leadSupervised', false, 'peopleMin', NULL, 'peopleMax', NULL, 'required', false, 'takesGuests', false)) ELSE '[]'::jsonb END),
  "parts" = COALESCE((
    SELECT jsonb_agg(x.p - 'leadsSet' ORDER BY x.i)
    FROM jsonb_array_elements("_605_list"(y."parts")) WITH ORDINALITY AS x(p, i)
    WHERE NOT "_605_leads"(x.p, COALESCE(x.p->'openTo'->>0, 'own'))
  ), '[]'::jsonb);

-- Keyboard into Synth, wherever it's kept.
UPDATE "TeamEvent" SET "parts" = "_605_synth"("parts") WHERE "parts"::text LIKE '%"KEYBOARD"%';
UPDATE "TeamEventType" SET "parts" = "_605_synth"("parts") WHERE "parts"::text LIKE '%"KEYBOARD"%';
UPDATE "TeamEventDate" SET "asks" = "_605_synth"("asks") WHERE "asks"::text LIKE '%"KEYBOARD"%';
DELETE FROM "TeamEventAssignment" a USING "TeamEventAssignment" b
WHERE a."partKey" = 'KEYBOARD' AND b."partKey" = 'SYNTH' AND a."eventId" = b."eventId" AND a."date" = b."date" AND a."userId" = b."userId";
UPDATE "TeamEventAssignment" SET "partKey" = 'SYNTH' WHERE "partKey" = 'KEYBOARD';
UPDATE "TeamEventAnswer" SET "wishes" = ARRAY(SELECT DISTINCT CASE WHEN x = 'KEYBOARD' THEN 'SYNTH' ELSE x END FROM unnest("wishes") AS x) WHERE 'KEYBOARD' = ANY ("wishes");
UPDATE "User" SET "instruments" = ARRAY(SELECT DISTINCT CASE WHEN x = 'KEYBOARD' THEN 'SYNTH' ELSE x END FROM unnest("instruments") AS x) WHERE 'KEYBOARD' = ANY ("instruments");

-- The roles people listed: teams lead now.
UPDATE "User" SET "techRoles" = '{}' WHERE cardinality("techRoles") > 0;

ALTER TABLE "Team" DROP COLUMN "fills";

DROP TABLE "_605_lead_keys";
DROP FUNCTION "_605_synth"(jsonb);
DROP FUNCTION "_605_leads"(jsonb, text);
DROP FUNCTION "_605_list"(jsonb);
DROP FUNCTION "_605_key"(jsonb);
