-- Two more themes (issue #1023), from TAG_VOCABULARY in @oneverse/core: Fruit of the Spirit and Spiritual warfare.
-- Upserted by slug like the seed; only built-in (global) tags are touched.
INSERT INTO "Tag" ("id", "categoryId", "slug", "label", "translations", "group", "aliases", "retired", "sortOrder", "scope", "isApproved", "updatedAt")
SELECT v."id", c."id", v."slug", v."label", v."translations", v."group", v."aliases", false, v."sortOrder", 'GLOBAL', true, CURRENT_TIMESTAMP
FROM (VALUES
  ('tag_fruit-of-the-spirit', 'fruit-of-the-spirit', 'Fruit of the Spirit', '{"fr":"Fruit de l''Esprit"}'::jsonb, 'holy-spirit', '{"en":["fruits of the spirit","self-control"],"fr":["fruits de l''esprit","maîtrise de soi"]}'::jsonb, 79),
  ('tag_spiritual-warfare', 'spiritual-warfare', 'Spiritual warfare', '{"fr":"Combat spirituel"}'::jsonb, 'faith-life', '{"en":["spiritual battle","armour of god","armor of god"],"fr":["guerre spirituelle","armure de dieu"]}'::jsonb, 107)
) AS v("id", "slug", "label", "translations", "group", "aliases", "sortOrder")
JOIN "TagCategory" c ON c."slug" = 'theme'
ON CONFLICT ("slug") DO UPDATE SET "categoryId" = EXCLUDED."categoryId", "label" = EXCLUDED."label", "translations" = EXCLUDED."translations", "group" = EXCLUDED."group", "aliases" = EXCLUDED."aliases", "retired" = EXCLUDED."retired", "sortOrder" = EXCLUDED."sortOrder", "updatedAt" = CURRENT_TIMESTAMP
WHERE "Tag"."scope" = 'GLOBAL';

-- The themes listed after them move down.
UPDATE "Tag" SET "sortOrder" = v."sortOrder", "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
  ('trinity', 80),
  ('praise', 81),
  ('adoration', 82),
  ('proclamation', 83),
  ('surrender', 84),
  ('consecration', 85),
  ('prayer', 86),
  ('intercession', 87),
  ('longing-for-god', 88),
  ('listening', 89),
  ('salvation', 90),
  ('grace', 91),
  ('mercy', 92),
  ('forgiveness', 93),
  ('repentance', 94),
  ('redemption', 95),
  ('restoration', 96),
  ('new-life', 97),
  ('identity-in-christ', 98),
  ('faith', 99),
  ('trust', 100),
  ('obedience', 101),
  ('following-jesus', 102),
  ('rest', 103),
  ('refuge-and-protection', 104),
  ('provision', 105),
  ('guidance', 106),
  ('word-of-god', 108),
  ('promises', 109),
  ('truth', 110),
  ('church', 111),
  ('loving-others', 112),
  ('mission', 113),
  ('calling', 114),
  ('heaven', 115),
  ('eternal-life', 116)
) AS v("slug", "sortOrder")
WHERE "Tag"."slug" = v."slug" AND "Tag"."scope" = 'GLOBAL';
