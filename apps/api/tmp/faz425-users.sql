SELECT current_database();
SELECT email, role, "isActive" FROM users WHERE email ILIKE 'faz425%' ORDER BY email;
SELECT count(*) AS users FROM users;
SELECT count(*) AS agents FROM agent_profiles;
