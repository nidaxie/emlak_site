UPDATE properties
SET "moderationStatus" = 'ALLOWED'
WHERE title = 'Faz425 Public 02 Daire'
  AND "agentProfileId" = (SELECT id FROM agent_profiles WHERE slug = 'faz425-vitrin-emlak');
UPDATE properties
SET status = 'ACTIVE'
WHERE title = 'Faz425 Public 04 Daire'
  AND "agentProfileId" = (SELECT id FROM agent_profiles WHERE slug = 'faz425-vitrin-emlak');
SELECT title, status::text, "moderationStatus"::text
FROM properties
WHERE title IN ('Faz425 Public 02 Daire', 'Faz425 Public 04 Daire')
ORDER BY title;
