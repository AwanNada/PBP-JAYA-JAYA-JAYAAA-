require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');

function extractCookiePair(response) {
  const setCookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);

  for (const raw of setCookies) {
    const match = raw.match(/^(connect\.sid=[^;]+)/);
    if (match) {
      return match[1];
    }
  }
  return null;
}

async function loginAs(baseUrl, email, password) {
  const loginPageRes = await fetch(`${baseUrl}/auth/login`, { redirect: 'manual' });
  assert.equal(loginPageRes.status, 200);
  const initialCookie = extractCookiePair(loginPageRes);
  assert.ok(initialCookie, 'Expected initial session cookie from GET /auth/login');

  const html = await loginPageRes.text();
  const csrfMatch = html.match(/name="_csrf"\s+value="([a-f0-9]+)"/);
  assert.ok(csrfMatch, 'Expected CSRF token in login form');

  const body = new URLSearchParams({
    _csrf: csrfMatch[1],
    email,
    password
  });

  const postRes = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: initialCookie
    },
    body: body.toString()
  });

  assert.equal(postRes.status, 302, 'Expected redirect after successful login');
  const authedCookie = extractCookiePair(postRes) || initialCookie;
  return authedCookie;
}

describe('Admin Dashboard Module (/admin/dashboard)', () => {
  let server;
  let baseUrl;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  it('redirects unauthenticated requests to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/admin/dashboard`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids mahasiswa role with HTTP 403', async () => {
    const studentCookie = await loginAs(baseUrl, 'user@fst.ac.id', 'user123');
    const res = await fetch(`${baseUrl}/admin/dashboard`, {
      redirect: 'manual',
      headers: { Cookie: studentCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders dashboard statistics for admin without leaking student NIM or email', async () => {
    const adminCookie = await loginAs(baseUrl, 'admin@fst.ac.id', 'admin123');
    const res = await fetch(`${baseUrl}/admin/dashboard`, {
      redirect: 'manual',
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 200);

    const html = await res.text();
    assert.match(html, /Dashboard &amp; Statistik Admin|Admin Dashboard &amp; Statistics/);
    assert.match(html, /academic/);
    assert.match(html, /competition/);
    assert.match(html, /Teknik Informatika/);
    assert.doesNotMatch(html, /11220910000099/);
    assert.doesNotMatch(html, /user@fst\.ac\.id/);
  });
});
