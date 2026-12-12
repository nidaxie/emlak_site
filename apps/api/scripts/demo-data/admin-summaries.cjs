// Runs INSIDE the dev api container (copied to /tmp by verify.mjs). Read-only:
// calls the same service methods the admin dashboard endpoints use
// (GET /admin/*/summary) and prints their JSON, so the dashboard numbers can
// be compared with direct database counts without the admin password.
'use strict';

if (process.env.NODE_ENV !== 'development') {
  console.error('admin-summaries: only for NODE_ENV=development');
  process.exit(2);
}

const DIST = '/app/apps/api/dist/modules';
const services = {
  users: ['users/admin-users.service.js', 'AdminUsersService'],
  applications: ['agent-applications/agent-applications.service.js', 'AgentApplicationsService'],
  agents: ['agents/agents.service.js', 'AgentsService'],
  developers: ['developers/developers.service.js', 'DevelopersService'],
  properties: ['properties/properties.service.js', 'PropertiesService'],
  projects: ['projects/projects.service.js', 'ProjectsService'],
};

(async () => {
  const { NestFactory } = require('/app/node_modules/@nestjs/core');
  const { AppModule } = require('/app/apps/api/dist/app.module.js');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const out = {};
  try {
    for (const [name, [file, cls]] of Object.entries(services)) {
      const Service = require(`${DIST}/${file}`)[cls];
      out[name] = await app.get(Service).summary({});
    }
  } finally {
    await app.close();
  }
  process.stdout.write(`\n@@RESULT@@${JSON.stringify(out)}\n`);
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
