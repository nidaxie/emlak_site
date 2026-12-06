SELECT u.email, u.role::text, sf.visibility::text, sf.category::text, d.id::text AS document_id, sf.id::text AS file_id
FROM users u
LEFT JOIN agent_applications a ON a."userId" = u.id
LEFT JOIN agent_application_documents d ON d."applicationId" = a.id
LEFT JOIN stored_files sf ON sf.id = d."fileId"
WHERE u.email LIKE 'faz425-%@example.com'
ORDER BY u.email, sf.category;

SELECT p.id::text, p.title, ap.slug
FROM properties p
JOIN agent_profiles ap ON ap.id = p."agentProfileId"
WHERE p.title IN ('Faz425 Public 01 Daire', 'Faz425 Baska Firma Dairesi');
