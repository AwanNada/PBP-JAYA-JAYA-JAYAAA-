require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createOrganizationsController
} = require('../../src/modules/organizations/organizations.controller');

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
  const initialCookie = extractCookiePair(loginPageRes);
  const html = await loginPageRes.text();
  const csrfMatch = html.match(/name="_csrf"\s+value="([a-f0-9]+)"/);
  const body = new URLSearchParams({ _csrf: csrfMatch[1], email, password });

  const postRes = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: initialCookie
    },
    body: body.toString()
  });
  assert.equal(postRes.status, 302);
  return extractCookiePair(postRes) || initialCookie;
}

function createMockReq({ params = {}, body = {}, query = {}, userId = 2 } = {}) {
  return {
    params,
    body,
    query,
    session: { user: { id: userId, role: 'mahasiswa' } }
  };
}

function createMockRes(lang = 'id') {
  const state = { statusCode: 200, redirectPath: null, sentBody: null };
  return {
    locals: { lang },
    status(code) {
      state.statusCode = code;
      return this;
    },
    redirect(target) {
      state.redirectPath = target;
      return this;
    },
    send(body) {
      state.sentBody = body;
      return this;
    },
    _state: state
  };
}

describe('Student Organizations HTTP Routes', () => {
  let server;
  let baseUrl;
  let adminCookie;
  let studentCookie;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
    adminCookie = await loginAs(baseUrl, 'admin@fst.ac.id', 'admin123');
    studentCookie = await loginAs(baseUrl, 'user@fst.ac.id', 'user123');
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  it('redirects unauthenticated GET /me/organizations to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/me/organizations`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids admin role with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/organizations`, {
      redirect: 'manual',
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders /me/organizations and /me/organizations/new for mahasiswa', async () => {
    const listRes = await fetch(`${baseUrl}/me/organizations`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(listRes.status, 200);
    assert.match(await listRes.text(), /Pengalaman Organisasi|Organization Experiences/);

    const newRes = await fetch(`${baseUrl}/me/organizations/new`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(newRes.status, 200);
    assert.match(await newRes.text(), /name="_csrf"/);
  });

  it('rejects POST /me/organizations without CSRF token with 403', async () => {
    const res = await fetch(`${baseUrl}/me/organizations`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: studentCookie
      },
      body: 'organization_name=HIMTI'
    });
    assert.equal(res.status, 403);
  });
});

describe('Organizations Controller Unit Tests (mocked pool)', () => {
  it('validates end_date >= start_date on create', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        return [{ insertId: 1 }];
      }
    };
    const ctrl = createOrganizationsController(mockPool);

    const reqBad = createMockReq({
      body: {
        organization_name: 'HIMTI',
        position: 'Ketua',
        start_date: '2025-06-01',
        end_date: '2025-05-01'
      }
    });
    await ctrl.createOrganization(reqBad, createMockRes());
    assert.equal(reqBad.session.flash.type, 'danger');
    assert.equal(queries.length, 0);

    const reqOk = createMockReq({
      body: {
        organization_name: 'HIMTI',
        position: 'Ketua',
        start_date: '2025-01-01',
        end_date: '2025-12-31',
        is_public: '1'
      }
    });
    const resOk = createMockRes();
    await ctrl.createOrganization(reqOk, resOk);
    assert.equal(reqOk.session.flash.type, 'success');
    assert.equal(resOk._state.redirectPath, '/me/organizations');
    assert.equal(queries.length, 1);
  });

  it('enforces ownership (404) and soft-deactivates without DELETE', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.startsWith('SELECT')) {
          return params[1] === 2 ? [[{ id: 7 }]] : [[]];
        }
        return [{ affectedRows: 1 }];
      }
    };
    const ctrl = createOrganizationsController(mockPool);

    const resOther = createMockRes();
    await ctrl.deactivateOrganization(
      createMockReq({ params: { experienceId: '7' }, userId: 99 }),
      resOther
    );
    assert.equal(resOther._state.statusCode, 404);

    const reqOwned = createMockReq({ params: { experienceId: '7' }, userId: 2 });
    const resOwned = createMockRes();
    await ctrl.deactivateOrganization(reqOwned, resOwned);
    assert.equal(reqOwned.session.flash.type, 'success');
    assert.ok(queries.some((q) => /UPDATE organization_experiences SET is_active = FALSE/.test(q.sql)));
    assert.ok(queries.every((q) => !/\bDELETE\b/i.test(q.sql)));
  });
});
