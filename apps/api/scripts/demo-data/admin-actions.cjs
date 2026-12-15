// Runs INSIDE the dev api container (copied to /tmp by seed.mjs).
// Approves / rejects demo applications through the real
// AgentApplicationsService, as the existing admin user, without using the
// admin password. Input (stdin JSON): { adminId, actions: [{ op, id, reason? }] }
'use strict';

if (process.env.NODE_ENV !== 'development') {
  console.error('admin-actions: only for NODE_ENV=development');
  process.exit(2);
}

const DIST = '/app/apps/api/dist';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

(async () => {
  const input = await readStdin();
  const { NestFactory } = require('/app/node_modules/@nestjs/core');
  const { AppModule } = require(`${DIST}/app.module.js`);
  const { AgentApplicationsService } = require(`${DIST}/modules/agent-applications/agent-applications.service.js`);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const results = [];
  try {
    const service = app.get(AgentApplicationsService);
    for (const action of input.actions) {
      if (action.op === 'approve') {
        await service.approve(action.id, input.adminId);
      } else if (action.op === 'reject') {
        await service.reject(action.id, input.adminId, action.reason);
      } else {
        throw new Error(`unknown op ${action.op}`);
      }
      results.push({ id: action.id, op: action.op, ok: true });
    }
  } finally {
    await app.close();
  }
  process.stdout.write(`\n@@RESULT@@${JSON.stringify(results)}\n`);
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
