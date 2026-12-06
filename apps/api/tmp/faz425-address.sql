SELECT current_database(), slug, "companyName", phone, "showWhatsapp", address, "showcaseDescription", left(description, 80) AS description, "updatedAt"
FROM agent_profiles
WHERE slug IN ('faz425-vitrin-emlak', 'faz425-diger-emlak', 'faz425-askida-emlak')
ORDER BY slug;
