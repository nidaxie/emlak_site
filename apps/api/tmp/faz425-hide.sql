UPDATE properties
SET status = 'INACTIVE'
WHERE title = 'Faz425 Public 04 Daire'
  AND "agentProfileId" = (SELECT id FROM agent_profiles WHERE slug = 'faz425-vitrin-emlak')
  AND status = 'ACTIVE';
SELECT title, status::text FROM properties WHERE title = 'Faz425 Public 04 Daire';
