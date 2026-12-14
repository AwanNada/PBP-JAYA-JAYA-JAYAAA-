require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  createAdminMasterDataController
} = require('../../src/modules/admin-master-data/admin-master-data.controller');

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

function createMockReq({ params = {}, body = {}, query = {} } = {}) {
  return {
    params,
    body,
    query,
    session: {}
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

describe('Admin Master Data HTTP Routes', () => {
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

  const masterPaths = [
    '/admin/master/study-programs',
    '/admin/master/achievement-categories',
    '/admin/master/competition-levels'
  ];

  for (const routePath of masterPaths) {
    it(`redirects unauthenticated GET ${routePath} to /auth/login`, async () => {
      const res = await fetch(`${baseUrl}${routePath}`, { redirect: 'manual' });
      assert.equal(res.status, 302);
      assert.equal(res.headers.get('location'), '/auth/login');
    });

    it(`forbids mahasiswa on GET ${routePath} with 403`, async () => {
      const res = await fetch(`${baseUrl}${routePath}`, {
        redirect: 'manual',
        headers: { Cookie: studentCookie }
      });
      assert.equal(res.status, 403);
    });
  }

  it('renders all 3 master data lists for admin with seeded records', async () => {
    const progRes = await fetch(`${baseUrl}/admin/master/study-programs`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(progRes.status, 200);
    const progHtml = await progRes.text();
    assert.match(progHtml, /Teknik Informatika/);
    assert.match(progHtml, /Sistem Informasi/);

    const catRes = await fetch(`${baseUrl}/admin/master/achievement-categories`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(catRes.status, 200);
    const catHtml = await catRes.text();
    assert.match(catHtml, /competition/);
    assert.match(catHtml, /academic/);

    const lvlRes = await fetch(`${baseUrl}/admin/master/competition-levels`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(lvlRes.status, 200);
    const lvlHtml = await lvlRes.text();
    assert.match(lvlHtml, /international/);
    assert.match(lvlHtml, /national/);
  });

  it('rejects POST without CSRF token with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/admin/master/study-programs`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: adminCookie
      },
      body: 'name=TestProdi'
    });
    assert.equal(res.status, 403);
  });
});

describe('Admin Master Data Controller Unit Tests (mocked pool)', () => {
  it('createStudyProgram validates empty and >120 char names', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        return [[]];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const reqEmpty = createMockReq({ body: { name: '   ' } });
    const resEmpty = createMockRes();
    await ctrl.createStudyProgram(reqEmpty, resEmpty);
    assert.equal(resEmpty._state.redirectPath, '/admin/master/study-programs');
    assert.equal(reqEmpty.session.flash.type, 'danger');
    assert.equal(queries.length, 0);

    const reqTooLong = createMockReq({ body: { name: 'A'.repeat(121) } });
    const resTooLong = createMockRes();
    await ctrl.createStudyProgram(reqTooLong, resTooLong);
    assert.equal(reqTooLong.session.flash.type, 'danger');
    assert.equal(queries.length, 0);
  });

  it('createStudyProgram handles ER_DUP_ENTRY and inserts valid program', async () => {
    let mode = 'dup';
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (mode === 'dup') {
          const err = new Error('Duplicate entry');
          err.code = 'ER_DUP_ENTRY';
          throw err;
        }
        return [{ insertId: 99 }];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const reqDup = createMockReq({ body: { name: 'Fisika' } });
    const resDup = createMockRes();
    await ctrl.createStudyProgram(reqDup, resDup);
    assert.equal(reqDup.session.flash.type, 'danger');
    assert.equal(resDup._state.redirectPath, '/admin/master/study-programs');

    mode = 'ok';
    const reqOk = createMockReq({ body: { name: 'Bioteknologi' } });
    const resOk = createMockRes();
    await ctrl.createStudyProgram(reqOk, resOk);
    assert.equal(reqOk.session.flash.type, 'success');
    assert.match(queries[1].sql, /INSERT INTO study_programs/);
    assert.deepEqual(queries[1].params, ['Bioteknologi']);
  });

  it('updateStudyProgram enforces valid ID (400/404) and preserves is_active when omitted', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.startsWith('SELECT')) {
          return [params[0] === 2 ? [{ id: 2, is_active: 0 }] : []];
        }
        return [{ affectedRows: 1 }];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const resBad = createMockRes();
    await ctrl.updateStudyProgram(createMockReq({ params: { programId: 'abc' } }), resBad);
    assert.equal(resBad._state.statusCode, 400);

    const resZero = createMockRes();
    await ctrl.updateStudyProgram(createMockReq({ params: { programId: '0' } }), resZero);
    assert.equal(resZero._state.statusCode, 400);

    const resMissing = createMockRes();
    await ctrl.updateStudyProgram(
      createMockReq({ params: { programId: '999' }, body: { name: 'X' } }),
      resMissing
    );
    assert.equal(resMissing._state.statusCode, 404);

    const reqOk = createMockReq({
      params: { programId: '2' },
      body: { name: 'Teknik Informatika Baru' }
    });
    const resOk = createMockRes();
    await ctrl.updateStudyProgram(reqOk, resOk);
    assert.equal(resOk._state.redirectPath, '/admin/master/study-programs');
    assert.equal(reqOk.session.flash.type, 'success');
    const updateCall = queries.find((q) => q.sql.startsWith('UPDATE study_programs'));
    assert.ok(updateCall);
    assert.deepEqual(updateCall.params, ['Teknik Informatika Baru', false, 2]);
  });

  it('deactivateStudyProgram soft-deactivates via UPDATE and never executes DELETE', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.startsWith('SELECT')) {
          return [[{ id: 3 }]];
        }
        return [{ affectedRows: 1 }];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const req = createMockReq({ params: { programId: '3' } });
    const res = createMockRes();
    await ctrl.deactivateStudyProgram(req, res);

    assert.equal(res._state.redirectPath, '/admin/master/study-programs');
    assert.equal(req.session.flash.type, 'success');
    assert.ok(queries.some((q) => /UPDATE study_programs SET is_active = FALSE WHERE id = \?/.test(q.sql)));
    assert.ok(queries.every((q) => !/\bDELETE\b/i.test(q.sql)));
  });

  it('category & level create validate code regex, names, and duplicate code', async () => {
    let throwDup = false;
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (throwDup) {
          const err = new Error('Duplicate');
          err.code = 'ER_DUP_ENTRY';
          throw err;
        }
        return [{ insertId: 10 }];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const reqBadCode = createMockReq({
      body: { code: 'Invalid Code!', name_id: 'Inovasi', name_en: 'Innovation' }
    });
    await ctrl.createAchievementCategory(reqBadCode, createMockRes());
    assert.equal(reqBadCode.session.flash.type, 'danger');
    assert.equal(queries.length, 0);

    const reqMissingName = createMockReq({
      body: { code: 'innovation', name_id: 'Inovasi', name_en: '' }
    });
    await ctrl.createCompetitionLevel(reqMissingName, createMockRes());
    assert.equal(reqMissingName.session.flash.type, 'danger');
    assert.equal(queries.length, 0);

    throwDup = true;
    const reqDup = createMockReq({
      body: { code: 'academic', name_id: 'Akademik', name_en: 'Academic' }
    });
    await ctrl.createAchievementCategory(reqDup, createMockRes());
    assert.equal(reqDup.session.flash.type, 'danger');

    throwDup = false;
    const reqOk = createMockReq({
      body: { code: 'provincial', name_id: 'Provinsi', name_en: 'Provincial' }
    });
    await ctrl.createCompetitionLevel(reqOk, createMockRes());
    assert.equal(reqOk.session.flash.type, 'success');
    assert.match(queries[1].sql, /INSERT INTO competition_levels/);
    assert.deepEqual(queries[1].params, ['provincial', 'Provinsi', 'Provincial']);
  });

  it('category & level update keep code immutable and deactivate never deletes', async () => {
    const queries = [];
    const mockPool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.startsWith('SELECT')) {
          return [[{ id: 4, is_active: 1 }]];
        }
        return [{ affectedRows: 1 }];
      }
    };
    const ctrl = createAdminMasterDataController(mockPool);

    const reqCatUpd = createMockReq({
      params: { categoryId: '4' },
      body: { code: 'hacked_code', name_id: 'Kompetisi', name_en: 'Competition', is_active: '1' }
    });
    await ctrl.updateAchievementCategory(reqCatUpd, createMockRes());
    assert.equal(reqCatUpd.session.flash.type, 'success');

    const catUpdateSql = queries.find((q) => q.sql.startsWith('UPDATE achievement_categories'));
    assert.ok(catUpdateSql);
    assert.doesNotMatch(catUpdateSql.sql, /\bcode\s*=/);
    assert.deepEqual(catUpdateSql.params, ['Kompetisi', 'Competition', true, 4]);

    const reqLvlDeact = createMockReq({ params: { levelId: '4' } });
    await ctrl.deactivateCompetitionLevel(reqLvlDeact, createMockRes());
    assert.equal(reqLvlDeact.session.flash.type, 'success');
    assert.ok(
      queries.some((q) => /UPDATE competition_levels SET is_active = FALSE WHERE id = \?/.test(q.sql))
    );
    assert.ok(queries.every((q) => !/\bDELETE\b/i.test(q.sql)));
  });
});
