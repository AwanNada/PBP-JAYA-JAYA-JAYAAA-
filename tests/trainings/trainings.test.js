require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createTrainingsController
} = require('../../src/modules/trainings/trainings.controller');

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

function createMockReq({ params = {}, body = {}, query = {}, file = null, userId = 2 } = {}) {
  return {
    params,
    body,
    query,
    file,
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

describe('Student Trainings HTTP Routes', () => {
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

  it('redirects unauthenticated GET /me/trainings to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/me/trainings`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids admin role with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/me/trainings`, {
      redirect: 'manual',
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders /me/trainings and /me/trainings/new for mahasiswa', async () => {
    const listRes = await fetch(`${baseUrl}/me/trainings`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(listRes.status, 200);
    assert.match(await listRes.text(), /Pelatihan &amp; Seminar|Trainings &amp; Seminars/);

    const newRes = await fetch(`${baseUrl}/me/trainings/new`, {
      headers: { Cookie: studentCookie }
    });
    assert.equal(newRes.status, 200);
    assert.match(await newRes.text(), /name="_csrf"/);
  });

  it('rejects POST /me/trainings without CSRF token with 403', async () => {
    const res = await fetch(`${baseUrl}/me/trainings`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: studentCookie
      },
      body: 'name=Workshop'
    });
    assert.equal(res.status, 403);
  });
});

describe('Trainings Controller Unit Tests (mocked pool)', () => {
  let tempDir;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbp-train-test-'));
  });

  after(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('validates end_date >= start_date and creates training redirecting to edit', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        return [{ insertId: 14 }];
      }
    };
    const ctrl = createTrainingsController(mockPool, tempDir);

    const reqBad = createMockReq({
      body: {
        name: 'Workshop Cloud',
        organizer: 'FST',
        start_date: '2025-08-10',
        end_date: '2025-08-09'
      }
    });
    await ctrl.createTraining(reqBad, createMockRes());
    assert.equal(reqBad.session.flash.type, 'danger');
    assert.equal(queries.length, 0);

    const reqOk = createMockReq({
      body: {
        name: 'Workshop Cloud',
        organizer: 'FST',
        start_date: '2025-08-10',
        end_date: '2025-08-12'
      }
    });
    const resOk = createMockRes();
    await ctrl.createTraining(reqOk, resOk);
    assert.equal(reqOk.session.flash.type, 'success');
    assert.equal(resOk._state.redirectPath, '/me/trainings/14/edit');
  });

  it('cleans up uploaded document if training is not owned and soft-deactivates without DELETE', async () => {
    const queries = [];
    const tempFile = path.join(tempDir, 'training-cert.pdf');
    fs.writeFileSync(tempFile, Buffer.from('%PDF-1.4 training'));

    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('SELECT id FROM trainings')) {
          return params[1] === 2 ? [[{ id: 14 }]] : [[]];
        }
        if (sql.includes('FROM training_documents td')) {
          return [[{ id: 3 }]];
        }
        return [{ affectedRows: 1 }];
      }
    };

    const ctrl = createTrainingsController(mockPool, tempDir);

    // Other user upload -> 404 and file deleted
    const resOtherUpload = createMockRes();
    await ctrl.uploadDocument(
      createMockReq({
        params: { trainingId: '14' },
        userId: 99,
        file: {
          path: tempFile,
          originalname: 'cert.pdf',
          detectedMime: 'application/pdf',
          size: 18
        }
      }),
      resOtherUpload
    );
    assert.equal(resOtherUpload._state.statusCode, 404);
    assert.equal(fs.existsSync(tempFile), false);

    // Soft-deactivate training & document -> UPDATE is_active = FALSE, never DELETE
    const reqDeactDoc = createMockReq({
      params: { trainingId: '14', documentId: '3' },
      userId: 2
    });
    await ctrl.deactivateDocument(reqDeactDoc, createMockRes());
    assert.equal(reqDeactDoc.session.flash.type, 'success');

    const reqDeactTrain = createMockReq({ params: { trainingId: '14' }, userId: 2 });
    await ctrl.deactivateTraining(reqDeactTrain, createMockRes());
    assert.equal(reqDeactTrain.session.flash.type, 'success');

    assert.ok(queries.some((q) => /UPDATE training_documents SET is_active = FALSE/.test(q.sql)));
    assert.ok(queries.some((q) => /UPDATE trainings SET is_active = FALSE/.test(q.sql)));
    assert.ok(queries.every((q) => !/\bDELETE\b/i.test(q.sql)));
  });
});
