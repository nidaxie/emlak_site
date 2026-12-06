const password = 'password123';
const emails = [
  'faz425-a@example.com',
  'faz425-b@example.com',
  'faz425-c@example.com',
  'faz425-user@example.com',
];

for (const email of emails) {
  const response = await fetch('http://localhost:3011/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json().catch(() => ({}));
  const user = body.user ?? {};
  console.log(
    JSON.stringify({
      email,
      status: response.status,
      message: body.message ?? null,
      role: user.role ?? null,
      active: user.isActive ?? null,
    }),
  );
}
