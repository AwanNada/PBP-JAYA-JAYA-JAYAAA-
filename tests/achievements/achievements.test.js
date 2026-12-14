require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createAchievementsController
} = require('../../src/modules/achievements/achievements.controller');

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

function createMockReq({ params = {}, body = {}, query = {}, file = null, fileValidationError = null, userId = 2 } = {}) {
  return {
    params,
    body,
    query,
    file,
    fileValidationError,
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
    sentFile: null,
    headers: {},
    renderedView: null,
    renderedData: null
  };
  return {
    locals: { lang },
    setHeader(name, val) {
      state.headers[name.toLowerCase()] = val;
    },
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
    sendFile(filePath) {
      state.sentFile = filePath;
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

describe('Student Achievements HTTP Routes', () => {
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

  it('redirects unauthenticated GET /me/achievements to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/me/achievements`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids admin role on GET /me/achievements with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/achievements`, {
      redirect: 'manual',
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders /me/achievements and /me/achievements/new for authenticated mahasiswa', async () => {
    const listRes = await fetch(`${baseUrl}/me/achievements`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(listRes.status, 200);
    const listHtml = await listRes.text();
    assert.match(listHtml, /Prestasi Saya|My Achievements/);

    const newRes = await fetch(`${baseUrl}/me/achievements/new`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(newRes.status, 200);
    const newHtml = await newRes.text();
    assert.match(newHtml, /competition/);
    assert.match(newHtml, /name="_csrf"/);
  });

  it('rejects POST /me/achievements without CSRF token with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/achievements`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: studentCookie
      },
      body: 'title=Test'
    });
    assert.equal(res.status, 403);
  });
});

describe('Achievements Controller Unit Tests (mocked pool)', () => {
  let tempDir;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbp-ach-test-'));
  });

  after(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('validates event_date year match and competition_level cross-table rule on create', async () => {
    const inserts = [];
    const mockPool = {
      async query(sql, params) {
        if (sql.includes('FROM achievement_categories')) {
          return [[{ id: params[0], code: params[0] === 4 ? 'competition' : 'academic' }]];
        }
        if (sql.includes('FROM competition_levels')) {
          return [[{ id: params[0] }]];
        }
        if (sql.startsWith('INSERT INTO achievements')) {
          inserts.push({ sql, params });
          return [{ insertId: 55 }];
        }
        return [[]];
      }
    };

    const ctrl = createAchievementsController(mockPool, tempDir);

    // Mismatched event_date year
    const reqBadDate = createMockReq({
      body: {
        title: 'Lomba Nasional',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        event_date: '2024-05-01',
        category_id: '4',
        competition_level_id: '3'
      }
    });
    await ctrl.createAchievement(reqBadDate, createMockRes());
    assert.equal(reqBadDate.session.flash.type, 'danger');
    assert.equal(inserts.length, 0);

    // Competition without level
    const reqNoLevel = createMockReq({
      body: {
        title: 'Lomba Nasional',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        category_id: '4',
        competition_level_id: ''
      }
    });
    await ctrl.createAchievement(reqNoLevel, createMockRes());
    assert.equal(reqNoLevel.session.flash.type, 'danger');
    assert.equal(inserts.length, 0);

    // Non-competition WITH level
    const reqExtraLevel = createMockReq({
      body: {
        title: 'Beasiswa FST',
        organizer: 'UIN',
        achievement_year: '2025',
        category_id: '1',
        competition_level_id: '3'
      }
    });
    await ctrl.createAchievement(reqExtraLevel, createMockRes());
    assert.equal(reqExtraLevel.session.flash.type, 'danger');
    assert.equal(inserts.length, 0);

    // Valid competition achievement
    const reqOk = createMockReq({
      body: {
        title: 'Juara 1 Gemastik',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        event_date: '2025-10-12',
        category_id: '4',
        competition_level_id: '3',
        is_public: '1'
      }
    });
    const resOk = createMockRes();
    await ctrl.createAchievement(reqOk, resOk);
    assert.equal(reqOk.session.flash.type, 'success');
    assert.equal(resOk._state.redirectPath, '/me/achievements/55/edit');
    assert.equal(inserts.length, 1);
  });

  it('blocks editing/updating verified achievements (403) and resets rejected to pending on update', async () => {
    const updates = [];
    let mockStatus = 'verified';
    const mockPool = {
      async query(sql, params) {
        if (sql.includes('FROM achievements')) {
          return [
            [
              {
                id: 15,
                category_id: 1,
                competition_level_id: null,
                verification_status: mockStatus
              }
            ]
          ];
        }
        if (sql.includes('FROM achievement_categories')) {
          return [[{ id: 1, code: 'academic' }]];
        }
        if (sql.startsWith('UPDATE achievements')) {
          updates.push({ sql, params });
          return [{ affectedRows: 1 }];
        }
        return [[]];
      }
    };

    const ctrl = createAchievementsController(mockPool, tempDir);

    // Verified -> 403 on edit and update
    const resVerifiedEdit = createMockRes();
    await ctrl.showEditForm(createMockReq({ params: { achievementId: '15' } }), resVerifiedEdit);
    assert.equal(resVerifiedEdit._state.statusCode, 403);

    const resVerifiedUpdate = createMockRes();
    await ctrl.updateAchievement(
      createMockReq({
        params: { achievementId: '15' },
        body: { title: 'Ubah', organizer: 'FST', achievement_year: '2025', category_id: '1' }
      }),
      resVerifiedUpdate
    );
    assert.equal(resVerifiedUpdate._state.statusCode, 403);
    assert.equal(updates.length, 0);

    // Rejected -> update succeeds and resets to pending + clears reviewer metadata
    mockStatus = 'rejected';
    const reqResubmit = createMockReq({
      params: { achievementId: '15' },
      body: { title: 'Perbaikan Judul', organizer: 'FST', achievement_year: '2025', category_id: '1' }
    });
    const resResubmit = createMockRes();
    await ctrl.updateAchievement(reqResubmit, resResubmit);
    assert.equal(reqResubmit.session.flash.type, 'success');
    assert.equal(resResubmit._state.redirectPath, '/me/achievements');
    assert.equal(updates.length, 1);
    assert.match(
      updates[0].sql,
      /verification_status = 'pending',\s*reviewed_by = NULL,\s*reviewed_at = NULL,\s*rejection_reason = NULL/
    );
  });

  it('soft-deactivates achievements and cleans up uploaded file if target achievement is verified', async () => {
    const queries = [];
    const uploadedPath = path.join(tempDir, 'temp-cert.pdf');
    fs.writeFileSync(uploadedPath, Buffer.from('%PDF-1.4 sample'));

    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('SELECT id, verification_status')) {
          return [[{ id: 20, verification_status: 'verified' }]];
        }
        if (sql.includes('SELECT id FROM achievements')) {
          return [[{ id: 20 }]];
        }
        return [{ affectedRows: 1 }];
      }
    };

    const ctrl = createAchievementsController(mockPool, tempDir);

    // Upload to verified achievement -> 403 and temp file is deleted
    const resUpload = createMockRes();
    await ctrl.uploadDocument(
      createMockReq({
        params: { achievementId: '20' },
        file: {
          path: uploadedPath,
          originalname: 'cert.pdf',
          detectedMime: 'application/pdf',
          size: 15
        }
      }),
      resUpload
    );
    assert.equal(resUpload._state.statusCode, 403);
    assert.equal(fs.existsSync(uploadedPath), false);

    // Soft-deactivate achievement -> UPDATE is_active = FALSE, never DELETE
    const reqDeact = createMockReq({ params: { achievementId: '20' } });
    const resDeact = createMockRes();
    await ctrl.deactivateAchievement(reqDeact, resDeact);
    assert.equal(reqDeact.session.flash.type, 'success');
    assert.ok(queries.some((q) => /UPDATE achievements SET is_active = FALSE/.test(q.sql)));
    assert.ok(queries.every((q) => !/\bDELETE\b/i.test(q.sql)));
  });
});
