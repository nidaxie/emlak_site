UPDATE properties
SET "moderationStatus" = 'BLOCKED'
WHERE title = 'Faz425 Public 02 Daire'
  AND "agentProfileId" = (SELECT id FROM agent_profiles WHERE slug = 'faz425-vitrin-emlak');
SELECT title, status::text, "moderationStatus"::text FROM properties WHERE title = 'Faz425 Public 02 Daire';
