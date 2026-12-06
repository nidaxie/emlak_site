const api = 'http://localhost:3011/api/v1';
const password = 'password123';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

async function read(response) {
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

function unwrap(payload) {
  if (payload && typeof payload === 'object' && 'data' in payload && payload.data) {
    return payload.data;
  }
  return payload;
}

async function expectOk(response, label) {
  const result = await read(response);
  if (result.status >= 400) {
    const message =
      result.body && typeof result.body === 'object'
        ? JSON.stringify(result.body.message ?? result.body)
        : String(result.body);
    throw new Error(`${label} failed ${result.status}: ${message}`);
  }
  return unwrap(result.body);
}

async function login(email) {
  const result = await expectOk(
    await fetch(`${api}/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3012',
      },
      body: JSON.stringify({ email, password }),
    }),
    `login ${email}`,
  );
  return result.accessToken;
}

async function register(email) {
  await expectOk(
    await fetch(`${api}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
    `register ${email}`,
  );
  return login(email);
}

function auth(token) {
  return { authorization: `Bearer ${token}` };
}

async function becomeAgent(token, adminToken, profile) {
  const created = await expectOk(
    await fetch(`${api}/agent-applications`, {
      method: 'POST',
      headers: { ...auth(token), 'content-type': 'application/json' },
      body: JSON.stringify(profile),
    }),
    `application ${profile.companyName}`,
  );
  for (const documentType of ['TAX_CERTIFICATE', 'AUTHORIZATION_CERTIFICATE']) {
    const form = new FormData();
    form.set('documentType', documentType);
    form.set('file', new Blob([pdf], { type: 'application/pdf' }), `${documentType}.pdf`);
    await expectOk(
      await fetch(`${api}/agent-applications/me/documents`, {
        method: 'POST',
        headers: auth(token),
        body: form,
      }),
      `document ${documentType}`,
    );
  }
  await expectOk(
    await fetch(`${api}/agent-applications/me/submit`, {
      method: 'POST',
      headers: auth(token),
    }),
    'submit application',
  );
  await expectOk(
    await fetch(`${api}/admin/agent-applications/${created.id}/approve`, {
      method: 'POST',
      headers: auth(adminToken),
    }),
    `approve ${profile.companyName}`,
  );
}

async function place() {
  const cities = await expectOk(await fetch(`${api}/locations/cities`), 'cities');
  const city = cities.find((item) => item.name.endsWith('Konya'));
  const districts = await expectOk(
    await fetch(`${api}/locations/cities/${city.id}/districts`),
    'districts',
  );
  const district = districts.find((item) => item.name === 'Selcuklu');
  const neighborhoods = await expectOk(
    await fetch(`${api}/locations/districts/${district.id}/neighborhoods`),
    'neighborhoods',
  );
  const neighborhood = neighborhoods.find((item) => item.name === 'Yazir');
  return { cityId: city.id, districtId: district.id, neighborhoodId: neighborhood.id };
}

async function createProperty(token, location, title, listingType = 'SALE') {
  const created = await expectOk(
    await fetch(`${api}/properties`, {
      method: 'POST',
      headers: { ...auth(token), 'content-type': 'application/json' },
      body: JSON.stringify({
        title,
        description: 'Genis ve aydinlik bir daire. Okula yakin konumda.',
        listingType,
        propertyType: 'APARTMENT',
        price: 2500000.5,
        grossAreaM2: 120,
        netAreaM2: 100,
        rooms: 3,
        livingRooms: 1,
        buildingAge: 4,
        floor: 2,
        totalFloors: 8,
        heatingType: 'COMBI',
        address: 'Yazir Mahallesi Faz425',
        latitude: 37.87,
        longitude: 32.49,
        hasBalcony: true,
        ...location,
      }),
    }),
    `draft ${title}`,
  );
  return created.id;
}

async function addPhoto(token, id) {
  const form = new FormData();
  form.set('file', new Blob([jpeg], { type: 'image/jpeg' }), 'cover.jpg');
  await expectOk(
    await fetch(`${api}/properties/${id}/images`, {
      method: 'POST',
      headers: auth(token),
      body: form,
    }),
    `photo ${id}`,
  );
}

async function publish(token, id) {
  await expectOk(
    await fetch(`${api}/properties/${id}/publish`, {
      method: 'POST',
      headers: auth(token),
    }),
    `publish ${id}`,
  );
}

async function setStatus(token, id, status) {
  await expectOk(
    await fetch(`${api}/properties/${id}/status`, {
      method: 'PATCH',
      headers: { ...auth(token), 'content-type': 'application/json' },
      body: JSON.stringify({ status }),
    }),
    `status ${status}`,
  );
}

const adminToken = await login('faz425-admin@example.com');
const location = await place();
const agentToken = await register('faz425-a@example.com');
const otherToken = await register('faz425-b@example.com');
const suspendedToken = await register('faz425-c@example.com');
const userToken = await register('faz425-user@example.com');

await becomeAgent(agentToken, adminToken, {
  companyName: 'Faz425 Vitrin Emlak',
  authorizedFirstName: 'Ayse',
  authorizedLastName: 'Vitrin',
  phone: '05551110001',
  email: 'ofis-a@faz425.example.com',
  taxNumber: '1234567890',
  city: 'Konya',
  district: 'Selcuklu',
  address: 'Faz425 Ofis Adresi Yazir',
  description: 'Detayli firma aciklamasi yeterince uzun bir metin.',
});
await becomeAgent(otherToken, adminToken, {
  companyName: 'Faz425 Diger Emlak',
  authorizedFirstName: 'Berk',
  authorizedLastName: 'Diger',
  phone: '03321234567',
  email: 'ofis-b@faz425.example.com',
  taxNumber: '2234567890',
  city: 'Konya',
  district: 'Selcuklu',
  address: 'Faz425 Diger Ofis Adresi',
  description: 'Diger firmanin detayli aciklamasi burada.',
});
await becomeAgent(suspendedToken, adminToken, {
  companyName: 'Faz425 Askida Emlak',
  authorizedFirstName: 'Cem',
  authorizedLastName: 'Askida',
  phone: '05552220002',
  email: 'ofis-c@faz425.example.com',
  taxNumber: '3234567890',
  city: 'Konya',
  district: 'Selcuklu',
  address: 'Faz425 Askida Ofis Adresi',
  description: 'Askidaki firmanin aciklamasi.',
});

const mine = await expectOk(
  await fetch(`${api}/agents/me`, { headers: auth(agentToken) }),
  'agent me',
);
await expectOk(
  await fetch(`${api}/agents/me`, {
    method: 'PATCH',
    headers: { ...auth(agentToken), 'content-type': 'application/json' },
    body: JSON.stringify({
      showcaseDescription: 'Kisa vitrin aciklamasi',
      showWhatsapp: true,
    }),
  }),
  'profile text',
);
for (const path of ['logo', 'cover']) {
  const form = new FormData();
  form.set('file', new Blob([jpeg], { type: 'image/jpeg' }), `${path}.jpg`);
  await expectOk(
    await fetch(`${api}/agents/me/${path}`, {
      method: 'POST',
      headers: auth(agentToken),
      body: form,
    }),
    path,
  );
}

const publicIds = [];
for (let index = 1; index <= 9; index += 1) {
  const title = `Faz425 Public ${String(index).padStart(2, '0')} Daire`;
  const id = await createProperty(agentToken, location, title, index % 2 ? 'SALE' : 'RENT');
  await addPhoto(agentToken, id);
  await publish(agentToken, id);
  publicIds.push(id);
}
const hiddenId = await createProperty(agentToken, location, 'Faz425 Gizlenen Daire');
await addPhoto(agentToken, hiddenId);
await publish(agentToken, hiddenId);
const draftId = await createProperty(agentToken, location, 'Faz425 Taslak Daire');
const inactiveId = await createProperty(agentToken, location, 'Faz425 Pasif Daire');
await addPhoto(agentToken, inactiveId);
await publish(agentToken, inactiveId);
await setStatus(agentToken, inactiveId, 'INACTIVE');
const soldId = await createProperty(agentToken, location, 'Faz425 Satilan Daire');
await addPhoto(agentToken, soldId);
await publish(agentToken, soldId);
await setStatus(agentToken, soldId, 'SOLD');
const rentedId = await createProperty(agentToken, location, 'Faz425 Kiralanan Daire');
await addPhoto(agentToken, rentedId);
await publish(agentToken, rentedId);
await setStatus(agentToken, rentedId, 'RENTED');
const blockedId = await createProperty(agentToken, location, 'Faz425 Engelli Daire');
await addPhoto(agentToken, blockedId);
await publish(agentToken, blockedId);
await expectOk(
  await fetch(`${api}/admin/properties/${blockedId}/moderation`, {
    method: 'PATCH',
    headers: { ...auth(adminToken), 'content-type': 'application/json' },
    body: JSON.stringify({
      moderationStatus: 'BLOCKED',
      reason: 'Kabul testi yayin engeli',
    }),
  }),
  'block',
);
await expectOk(
  await fetch(`${api}/agents/me/showcase`, {
    method: 'PUT',
    headers: { ...auth(agentToken), 'content-type': 'application/json' },
    body: JSON.stringify({
      propertyIds: [publicIds[0], hiddenId, publicIds[1]],
    }),
  }),
  'showcase',
);
await setStatus(agentToken, hiddenId, 'INACTIVE');

const otherId = await createProperty(otherToken, location, 'Faz425 Baska Firma Dairesi');
await addPhoto(otherToken, otherId);
await publish(otherToken, otherId);

const suspended = await expectOk(
  await fetch(`${api}/agents/me`, { headers: auth(suspendedToken) }),
  'suspended me',
);
const suspendedLogo = new FormData();
suspendedLogo.set('file', new Blob([jpeg], { type: 'image/jpeg' }), 'logo.jpg');
await expectOk(
  await fetch(`${api}/agents/me/logo`, {
    method: 'POST',
    headers: auth(suspendedToken),
    body: suspendedLogo,
  }),
  'suspended logo',
);
await expectOk(
  await fetch(`${api}/admin/agents/${suspended.id}/status`, {
    method: 'PATCH',
    headers: { ...auth(adminToken), 'content-type': 'application/json' },
    body: JSON.stringify({ isActive: false, reason: 'Kabul testi askisi' }),
  }),
  'suspend',
);

const other = await expectOk(
  await fetch(`${api}/agents/me`, { headers: auth(otherToken) }),
  'other me',
);
console.log(JSON.stringify({
  databaseCheckedByApi: true,
  agent: { email: 'faz425-a@example.com', slug: mine.slug, id: mine.id },
  other: { email: 'faz425-b@example.com', slug: other.slug, id: other.id },
  suspended: { email: 'faz425-c@example.com', slug: suspended.slug, id: suspended.id },
  user: { email: 'faz425-user@example.com' },
  publicCount: publicIds.length,
  hiddenId,
  draftId,
  otherPropertyId: otherId,
}));
