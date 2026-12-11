require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createNotificationsController
} = require('../../src/modules/notifications/notifications.controller');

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
  assert.ok(initialCookie, 'Expected initial session cookie');

  const html = await loginPageRes.text();
  const csrfMatch = html.match(/name="_csrf"\s+value="([a-f0-9]+)"/);
  assert.ok(csrfMatch, 'Expected CSRF token');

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
  assert.equal(postRes.status, 302);
  return extractCookiePair(postRes) || initialCookie;
}

function createMockReq({ params = {}, body = {}, query = {}, userId = 2 } = {}) {
  return {
    params,
    body,
    query,
    session: {
      user: { id: userId, role: 'mahasiswa' }
    }
  };
}

function createMockRes(lang = 'id') {
  const state = {
    statusCode: 200,
    redirectPath: null,
    sentBody: null,
    renderedView: null,
    renderedData: null
  };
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
    render(view, data) {
      state.renderedView = view;
      state.renderedData = data;
      return this;
    },
    _state: state
  };
}

describe('Student Notifications HTTP Routes', () => {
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

  it('redirects unauthenticated GET /me/notifications to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/me/notifications`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids admin role on GET /me/notifications with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/notifications`, {
      redirect: 'manual',
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders notifications page for authenticated mahasiswa', async () => {
    const res = await fetch(`${baseUrl}/me/notifications`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Notifikasi Verifikasi|Verification Notifications/);
  });

  it('rejects POST /me/notifications/read-all without CSRF token with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/notifications/read-all`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: studentCookie
      },
      body: ''
    });
    assert.equal(res.status, 403);
  });
});

describe('Notifications Controller Unit Tests (mocked pool)', () => {
  it('markAsRead enforces valid ID (400), ownership (404), and updates owned notification', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('JOIN achievements a')) {
          const [notifId, userId] = params;
          if (notifId === 5 && userId === 2) {
            return [[{ id: 5 }]];
          }
          return [[]];
        }
        return [{ affectedRows: 1 }];
      }
    };

    const ctrl = createNotificationsController(mockPool);

    const resBad = createMockRes();
    await ctrl.markAsRead(createMockReq({ params: { notificationId: 'abc' }, userId: 2 }), resBad);
    assert.equal(resBad._state.statusCode, 400);

    const resOtherOwner = createMockRes();
    await ctrl.markAsRead(createMockReq({ params: { notificationId: '5' }, userId: 99 }), resOtherOwner);
    assert.equal(resOtherOwner._state.statusCode, 404);

    const reqOwned = createMockReq({
      params: { notificationId: '5' },
      body: { page: '2' },
      userId: 2
    });
    const resOwned = createMockRes();
    await ctrl.markAsRead(reqOwned, resOwned);
    assert.equal(reqOwned.session.flash.type, 'success');
    assert.equal(resOwned._state.redirectPath, '/me/notifications?page=2');

    const updateOp = queries.find((q) => q.sql.startsWith('UPDATE notifications SET read_at'));
    assert.ok(updateOp);
    assert.match(updateOp.sql, /UTC_TIMESTAMP\(\)/);
    assert.deepEqual(updateOp.params, [5]);
  });

  it('markAllAsRead scopes update strictly to authenticated student', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        return [{ affectedRows: 3 }];
      }
    };

    const ctrl = createNotificationsController(mockPool);
    const req = createMockReq({ userId: 2 });
    const res = createMockRes();
    await ctrl.markAllAsRead(req, res);

    assert.equal(req.session.flash.type, 'success');
    assert.equal(res._state.redirectPath, '/me/notifications');
    assert.equal(queries.length, 1);
    assert.match(queries[0].sql, /WHERE a\.student_user_id = \? AND n\.read_at IS NULL/);
    assert.deepEqual(queries[0].params, [2]);
  });
});
