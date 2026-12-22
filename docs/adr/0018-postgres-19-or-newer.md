# Oneverse needs PostgreSQL 19 or newer

Decided 2026-12-22 (#772), the day production moved to 19. Supporting 16 to 18 as well would have kept every query and
migration to what the oldest has, on versions CI doesn't run. Now both may use what 19 brings.

The cost is for people hosting their own server on an older Postgres: they move their database before upgrading
(Deploy.md, "Moving to a new Postgres major"). So the API refuses an older server before it runs any migration, and the
previous version of Oneverse still works on the database it leaves. Raising the minimum again is a new decision.
