require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  resolveSafeUploadPath,
  isEvidenceFileValid,
  hasValidActiveEvidence
} = require('../../src/modules/admin-verification/admin-verification.service');
const {
  createAdminVerificationController
} = require('../../src/modules/admin-verification/admin-verification.controller');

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

function createMockReq({ params = {}, body = {}, query = {}, userId = 1 } = {}) {
  return {
    params,
    body,
    query,
    session: {
      user: { id: userId, role: 'admin' }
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

describe('Admin Verification HTTP Routes', () => {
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

  it('redirects unauthenticated GET /admin/achievements to /auth/login', async () => {
    const res = await fetch(`${baseUrl}/admin/achievements`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/auth/login');
  });

  it('forbids mahasiswa role on GET /admin/achievements with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/admin/achievements`, {
      redirect: 'manual',
      headers: { Cookie: studentCookie }
    });
    assert.equal(res.status, 403);
  });

  it('renders verification queue for admin with status tabs', async () => {
    const res = await fetch(`${baseUrl}/admin/achievements?status=pending`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Antrean Verifikasi Prestasi|Achievement Verification Queue/);
    assert.match(html, /status=verified/);
    assert.match(html, /status=rejected/);
  });

  it('rejects POST verify without CSRF token with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/admin/achievements/1/verify`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: adminCookie
      },
      body: ''
    });
    assert.equal(res.status, 403);
  });
});

describe('Evidence Validation Service (real temp files)', () => {
  let tempDir;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbp-verify-test-'));
    fs.writeFileSync(path.join(tempDir, 'valid.pdf'), Buffer.from('%PDF-1.4 test content'));
    fs.writeFileSync(path.join(tempDir, 'valid.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]));
    fs.writeFileSync(
      path.join(tempDir, 'valid.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    );
    fs.writeFileSync(path.join(tempDir, 'fake.pdf'), Buffer.from('not really a pdf'));
    fs.writeFileSync(path.join(tempDir, 'empty.pdf'), Buffer.alloc(0));
  });

  after(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects path traversal and accepts files inside uploadDir', () => {
    assert.equal(resolveSafeUploadPath('../secret.pdf', tempDir), null);
    assert.equal(resolveSafeUploadPath('/etc/passwd', tempDir), null);
    assert.equal(resolveSafeUploadPath('C:\\Windows\\win.ini', tempDir), null);
    assert.ok(resolveSafeUploadPath('valid.pdf', tempDir));
  });

  it('validates active PDF, JPEG, and PNG files via magic bytes and size', () => {
    assert.equal(
      isEvidenceFileValid({ storage_path: 'valid.pdf', mime_type: 'application/pdf', is_active: 1 }, tempDir),
      true
    );
    assert.equal(
      isEvidenceFileValid({ storage_path: 'valid.jpg', mime_type: 'image/jpeg', is_active: 1 }, tempDir),
      true
    );
    assert.equal(
      isEvidenceFileValid({ storage_path: 'valid.png', mime_type: 'image/png', is_active: 1 }, tempDir),
      true
    );
  });

  it('rejects missing, empty, spoofed, and inactive evidence files', () => {
    assert.equal(
      isEvidenceFileValid({ storage_path: 'missing.pdf', mime_type: 'application/pdf', is_active: 1 }, tempDir),
      false
    );
    assert.equal(
      isEvidenceFileValid({ storage_path: 'empty.pdf', mime_type: 'application/pdf', is_active: 1 }, tempDir),
      false
    );
    assert.equal(
      isEvidenceFileValid({ storage_path: 'fake.pdf', mime_type: 'application/pdf', is_active: 1 }, tempDir),
      false
    );
    assert.equal(
      isEvidenceFileValid({ storage_path: 'valid.pdf', mime_type: 'application/pdf', is_active: 0 }, tempDir),
      false
    );
    assert.equal(
      hasValidActiveEvidence(
        [
          { storage_path: 'fake.pdf', mime_type: 'application/pdf', is_active: 1 },
          { storage_path: 'valid.png', mime_type: 'image/png', is_active: 1 }
        ],
        tempDir
      ),
      true
    );
  });
});

describe('Admin Verification Controller Unit Tests (mocked pool)', () => {
  let tempDir;

  before(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbp-verify-ctrl-'));
    fs.writeFileSync(path.join(tempDir, 'cert.pdf'), Buffer.from('%PDF-1.4 certificate'));
  });

  after(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('blocks verification when no valid active evidence exists on disk', async () => {
    let txStarted = false;
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM achievements')) {
          return [[{ id: 10, title: 'Lomba Nasional', is_active: 1 }]];
        }
        return [[]];
      },
      async getConnection() {
        txStarted = true;
        return {};
      }
    };

    const ctrl = createAdminVerificationController(mockPool, tempDir);
    const req = createMockReq({ params: { achievementId: '10' } });
    const res = createMockRes();
    await ctrl.verifyAchievement(req, res);

    assert.equal(txStarted, false);
    assert.equal(req.session.flash.type, 'danger');
    assert.equal(res._state.redirectPath, '/admin/achievements/10');
  });

  it('verifies achievement and inserts notification atomically when valid evidence exists', async () => {
    const txOps = [];
    const mockConn = {
      async beginTransaction() {
        txOps.push({ type: 'begin' });
      },
      async query(sql, params) {
        txOps.push({ type: 'query', sql, params });
        return [{ affectedRows: 1 }];
      },
      async commit() {
        txOps.push({ type: 'commit' });
      },
      async rollback() {
        txOps.push({ type: 'rollback' });
      },
      release() {
        txOps.push({ type: 'release' });
      }
    };
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM achievements')) {
          return [[{ id: 10, title: 'Juara 1 Gemastik', is_active: 1 }]];
        }
        return [[{ id: 5, storage_path: 'cert.pdf', mime_type: 'application/pdf', is_active: 1 }]];
      },
      async getConnection() {
        return mockConn;
      }
    };

    const ctrl = createAdminVerificationController(mockPool, tempDir);
    const req = createMockReq({ params: { achievementId: '10' }, userId: 1 });
    const res = createMockRes();
    await ctrl.verifyAchievement(req, res);

    assert.equal(req.session.flash.type, 'success');
    assert.equal(res._state.redirectPath, '/admin/achievements/10');
    assert.ok(txOps.some((op) => op.type === 'commit'));
    assert.ok(txOps.some((op) => op.type === 'release'));

    const updateOp = txOps.find((op) => op.sql && op.sql.includes('UPDATE achievements'));
    assert.ok(updateOp);
    assert.match(updateOp.sql, /verification_status = 'verified'/);
    assert.match(updateOp.sql, /UTC_TIMESTAMP\(\)/);
    assert.match(updateOp.sql, /rejection_reason = NULL/);

    const notifOp = txOps.find((op) => op.sql && op.sql.includes('INSERT INTO notifications'));
    assert.ok(notifOp);
    assert.match(notifOp.sql, /'achievement_verified'/);
    assert.deepEqual(notifOp.params, [10, 'Juara 1 Gemastik']);
  });

  it('rejects achievement only with non-empty reason and creates rejected notification', async () => {
    const txOps = [];
    const mockConn = {
      async beginTransaction() {
        txOps.push({ type: 'begin' });
      },
      async query(sql, params) {
        txOps.push({ type: 'query', sql, params });
        return [{ affectedRows: 1 }];
      },
      async commit() {
        txOps.push({ type: 'commit' });
      },
      async rollback() {
        txOps.push({ type: 'rollback' });
      },
      release() {
        txOps.push({ type: 'release' });
      }
    };
    const mockPool = {
      async query() {
        return [[{ id: 12, title: 'Paper Seminar', is_active: 1 }]];
      },
      async getConnection() {
        return mockConn;
      }
    };

    const ctrl = createAdminVerificationController(mockPool, tempDir);

    const reqEmpty = createMockReq({
      params: { achievementId: '12' },
      body: { rejection_reason: '   ' }
    });
    const resEmpty = createMockRes();
    await ctrl.rejectAchievement(reqEmpty, resEmpty);
    assert.equal(reqEmpty.session.flash.type, 'danger');
    assert.equal(txOps.length, 0);

    const reqValid = createMockReq({
      params: { achievementId: '12' },
      body: { rejection_reason: 'Sertifikat kurang jelas.' },
      userId: 1
    });
    const resValid = createMockRes();
    await ctrl.rejectAchievement(reqValid, resValid);
    assert.equal(reqValid.session.flash.type, 'success');
    assert.ok(txOps.some((op) => op.type === 'commit'));

    const updateOp = txOps.find((op) => op.sql && op.sql.includes('UPDATE achievements'));
    assert.match(updateOp.sql, /verification_status = 'rejected'/);
    assert.deepEqual(updateOp.params, [1, 'Sertifikat kurang jelas.', 12]);

    const notifOp = txOps.find((op) => op.sql && op.sql.includes('INSERT INTO notifications'));
    assert.match(notifOp.sql, /'achievement_rejected'/);
    assert.deepEqual(notifOp.params, [12, 'Paper Seminar']);
  });

  it('updateAchievement validates event_date year, competition_level rule, and preserves status', async () => {
    const updates = [];
    let currentStatus = 'verified';

    const mockPool = {
      async query(sql, params) {
        if (sql.includes('FROM achievements')) {
          return [
            [
              {
                id: 20,
                category_id: 4,
                competition_level_id: 3,
                verification_status: currentStatus,
                rejection_reason: null,
                is_active: 1
              }
            ]
          ];
        }
        if (sql.includes('FROM achievement_categories')) {
          return [[{ id: params[0], code: params[0] === 4 ? 'competition' : 'academic' }]];
        }
        if (sql.includes('FROM competition_levels')) {
          return [[{ id: params[0] }]];
        }
        if (sql.startsWith('UPDATE achievements')) {
          updates.push({ sql, params });
          return [{ affectedRows: 1 }];
        }
        return [[]];
      }
    };

    const ctrl = createAdminVerificationController(mockPool, tempDir);

    // Mismatched event_date year vs achievement_year
    const reqBadYear = createMockReq({
      params: { achievementId: '20' },
      body: {
        title: 'Lomba Coding',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        event_date: '2024-11-10',
        category_id: '4',
        competition_level_id: '3'
      }
    });
    await ctrl.updateAchievement(reqBadYear, createMockRes());
    assert.equal(reqBadYear.session.flash.type, 'danger');
    assert.equal(updates.length, 0);

    // Competition category without competition_level_id
    const reqMissingLevel = createMockReq({
      params: { achievementId: '20' },
      body: {
        title: 'Lomba Coding',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        category_id: '4',
        competition_level_id: ''
      }
    });
    await ctrl.updateAchievement(reqMissingLevel, createMockRes());
    assert.equal(reqMissingLevel.session.flash.type, 'danger');
    assert.equal(updates.length, 0);

    // Non-competition category WITH competition_level_id
    const reqExtraLevel = createMockReq({
      params: { achievementId: '20' },
      body: {
        title: 'Beasiswa Unggulan',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        category_id: '1',
        competition_level_id: '3'
      }
    });
    await ctrl.updateAchievement(reqExtraLevel, createMockRes());
    assert.equal(reqExtraLevel.session.flash.type, 'danger');
    assert.equal(updates.length, 0);

    // Valid correction on VERIFIED achievement -> updates reviewed_by & reviewed_at, keeps status
    currentStatus = 'verified';
    const reqVerifiedOk = createMockReq({
      params: { achievementId: '20' },
      body: {
        title: 'Juara 1 Lomba Coding',
        organizer: 'Kemdikbud',
        achievement_year: '2025',
        event_date: '2025-11-10',
        category_id: '4',
        competition_level_id: '3'
      },
      userId: 1
    });
    await ctrl.updateAchievement(reqVerifiedOk, createMockRes());
    assert.equal(reqVerifiedOk.session.flash.type, 'success');
    assert.match(updates[0].sql, /reviewed_by = \?, reviewed_at = UTC_TIMESTAMP\(\)/);
    assert.doesNotMatch(updates[0].sql, /verification_status =/);

    // Valid correction on PENDING achievement -> keeps reviewed_by = NULL
    currentStatus = 'pending';
    const reqPendingOk = createMockReq({
      params: { achievementId: '20' },
      body: {
        title: 'Penghargaan Akademik',
        organizer: 'FST UIN',
        achievement_year: '2025',
        category_id: '1',
        competition_level_id: ''
      },
      userId: 1
    });
    await ctrl.updateAchievement(reqPendingOk, createMockRes());
    assert.equal(reqPendingOk.session.flash.type, 'success');
    assert.match(updates[1].sql, /reviewed_by = NULL, reviewed_at = NULL, rejection_reason = NULL/);
  });
});
