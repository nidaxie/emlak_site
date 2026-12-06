SELECT ap.slug, p.title, p.status::text, p."moderationStatus"::text AS moderation,
       left(p.id::text, 8) AS id8
FROM properties p
JOIN agent_profiles ap ON ap.id = p."agentProfileId"
WHERE ap.slug IN ('faz425-vitrin-emlak', 'faz425-diger-emlak')
  AND p."deletedAt" IS NULL
ORDER BY ap.slug, p.title;
