const password = 'password123';
const origin = 'http://localhost:3012';

async function login(email) {
  const response = await fetch('http://localhost:3011/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, token: body.accessToken ?? null, role: body.user?.role ?? null };
}

async function authed(token, path) {
  const response = await fetch(`http://localhost:3011/api/v1${path}`, {
    headers: { authorization: `Bearer ${token}`, origin },
  });
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 80) };
  }
  return { status: response.status, body };
}

for (const email of ['faz425-a@example.com', 'faz425-b@example.com']) {
  const session = await login(email);
  if (!session.token) {
    console.log(JSON.stringify({ email, login: session.status }));
    continue;
  }
  const me = await authed(session.token, '/agents/me');
  const showcase = await authed(session.token, '/agents/me/showcase');
  const profile = me.body ?? {};
  const items = Array.isArray(showcase.body) ? showcase.body : showcase.body?.items ?? [];
  console.log(
    JSON.stringify({
      email,
      login: session.status,
      role: session.role,
      profileStatus: me.status,
      company: profile.companyName ?? null,
      slug: profile.slug ?? null,
      phone: profile.phone ?? null,
      whatsapp: profile.showWhatsapp ?? null,
      active: profile.isActive ?? null,
      cover: Boolean(profile.coverUrl || profile.coverImageUrl),
      logo: Boolean(profile.logoUrl),
      coverKey: profile.coverUrl ? 'coverUrl' : profile.coverImageUrl ? 'coverImageUrl' : null,
      cityLocked: profile.city ?? null,
      showcaseStatus: showcase.status,
      showcase: items.map((item) => item.title ?? item.id),
    }),
  );
}
