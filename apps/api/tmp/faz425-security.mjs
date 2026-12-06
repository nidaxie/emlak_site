const password = 'password123';
const origin = 'http://localhost:3012';
const api = 'http://localhost:3011/api/v1';

async function login(email) {
  const response = await fetch(`${api}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, token: body.accessToken ?? null, role: body.user?.role ?? null };
}

async function call(token, path, init = {}) {
  const headers = { origin, ...(init.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${api}${path}`, { ...init, headers });
  const type = response.headers.get('content-type') || '';
  let message = null;
  if (type.includes('json')) {
    const body = await response.json().catch(() => ({}));
    message = body.message ?? body.companyName ?? null;
    return { status: response.status, message, company: body.companyName ?? null, items: body.items?.length ?? null };
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, type, bytes: bytes.length, leaked: response.status === 200 && bytes.length > 0 };
}

const a = await login('faz425-a@example.com');
const b = await login('faz425-b@example.com');
const user = await login('faz425-user@example.com');
const aDoc = '295d78f4-937d-4a2c-a176-529a2123cc0f';
const aFile = '18b5c43e-2698-4a66-abb6-fe37a1e81b33';
const aProperty = '79734165-a0fa-452d-8e5f-bfdcf12ab57b';
const bProperty = '41fd66db-041c-4274-b760-1fe4d330035e';

const results = {
  logins: { a: a.status, aRole: a.role, b: b.status, bRole: b.role, user: user.status, userRole: user.role },
  publicSuspended: await call(null, '/agents/faz425-askida-emlak'),
  publicActive: await call(null, '/agents/faz425-vitrin-emlak'),
  privatePublicUrl: await call(null, `/files/${aFile}`),
  ownerDocument: await call(a.token, `/agent-applications/me/documents/${aDoc}`),
  otherAgentDocument: await call(b.token, `/agent-applications/me/documents/${aDoc}`),
  userDocument: await call(user.token, `/agent-applications/me/documents/${aDoc}`),
  userAgentProfile: await call(user.token, '/agents/me'),
  userShowcase: await call(user.token, '/agents/me/showcase'),
  foreignShowcase: await call(b.token, '/agents/me/showcase', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ propertyIds: [aProperty] }),
  }),
  bShowcaseAfter: await call(b.token, '/agents/me/showcase'),
  aForeignShowcase: await call(a.token, '/agents/me/showcase', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ propertyIds: [bProperty] }),
  }),
  aShowcaseAfter: await call(a.token, '/agents/me/showcase'),
  duplicateShowcase: await call(a.token, '/agents/me/showcase', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ propertyIds: [aProperty, aProperty] }),
  }),
};

console.log(JSON.stringify(results, null, 2));
