SELECT current_database() AS db,
       (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM agent_profiles) AS agents,
       (SELECT count(*) FROM properties) AS properties,
       (SELECT count(*) FROM stored_files) AS files;
