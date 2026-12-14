require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createAchievementSearchController
} = require('../../src/modules/achievement-search/achievement-search.controller');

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

async function loginAndGetCsrf(baseUrl, email, password) {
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
  const cookie = extractCookiePair(postRes) || initialCookie;

  // Fetch home page to obtain fresh session CSRF token after session regeneration
  const homeRes = await fetch(`${baseUrl}/`, { headers: { Cookie: cookie } });
  const homeHtml = await homeRes.text();
  const tokenMatch = homeHtml.match(/name="_csrf"\s+value="([a-f0-9]+)"/);
  assert.ok(tokenMatch, 'Expected CSRF token after login');

  return { cookie, csrfToken: tokenMatch[1] };
}

describe('Admin Achievement Search HTTP Route (POST /admin/achievement-search)', () => {
  let server;
  let baseUrl;
  let adminSession;
  let studentSession;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
    adminSession = await loginAndGetCsrf(baseUrl, 'admin@fst.ac.id', 'admin123');
    studentSession = await loginAndGetCsrf(baseUrl, 'user@fst.ac.id', 'user123');
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  it('rejects POST without CSRF token with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/admin/achievement-search`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: adminSession.cookie
      },
      body: 'keyword=test'
    });
    assert.equal(res.status, 403);
  });

  it('forbids mahasiswa role even with valid CSRF token (HTTP 403)', async () => {
    const body = new URLSearchParams({
      _csrf: studentSession.csrfToken,
      keyword: 'test'
    });
    const res = await fetch(`${baseUrl}/admin/achievement-search`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: studentSession.cookie
      },
      body: body.toString()
    });
    assert.equal(res.status, 403);
  });

  it('renders search results directly on POST for admin without redirecting (NIM stays out of URL)', async () => {
    const body = new URLSearchParams({
      _csrf: adminSession.csrfToken,
      keyword: 'Gemastik',
      nim: '11220910000099',
      page: '1'
    });
    const res = await fetch(`${baseUrl}/admin/achievement-search`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: adminSession.cookie
      },
      body: body.toString()
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Pencarian Prestasi \(Admin\)|Admin Achievement Search/);
    assert.match(html, /method="POST"/);
  });
});

describe('Achievement Search Controller Unit Tests (mocked pool)', () => {
  it('never searches student full_name on keyword, uses parameterized LIKE for NIM, and fixes limit to 10', async () => {
    const calls = [];
    const mockPool = {
      async query(sql, params) {
        calls.push({ sql, params });
        if (sql.includes('SELECT COUNT(*)')) {
          return [[{ total: 0 }]];
        }
        return [[]];
      }
    };

    const ctrl = createAchievementSearchController(mockPool);
    const state = { renderedView: null, renderedData: null };
    const req = {
      body: {
        keyword: 'Robotika',
        nim: '112209',
        program: '2',
        category: 'competition',
        year: '2025',
        page: '2',
        limit: '999'
      }
    };
    const res = {
      locals: { lang: 'id' },
      render(view, data) {
        state.renderedView = view;
        state.renderedData = data;
      }
    };

    await ctrl.searchAchievements(req, res);

    assert.equal(state.renderedView, 'achievement-search/index');

    const countCall = calls.find((c) => c.sql.includes('SELECT COUNT(*)'));
    assert.ok(countCall);
    // keyword searches title, description, organizer, rank_or_award — NEVER full_name
    assert.doesNotMatch(countCall.sql, /full_name/i);
    assert.match(countCall.sql, /a\.title LIKE \?/);
    assert.match(countCall.sql, /a\.organizer LIKE \?/);
    assert.match(countCall.sql, /a\.rank_or_award/);
    assert.match(countCall.sql, /sp\.nim LIKE \?/);
    assert.ok(countCall.params.includes('%Robotika%'));
    assert.ok(countCall.params.includes('%112209%'));

    // LIMIT is fixed to 10, offset = (2 - 1) * 10 = 10 (ignores client limit=999)
    const listCall = calls.find((c) => c.sql.includes('LIMIT ? OFFSET ?'));
    assert.ok(listCall);
    assert.deepEqual(listCall.params.slice(-2), [10, 10]);
  });
});
