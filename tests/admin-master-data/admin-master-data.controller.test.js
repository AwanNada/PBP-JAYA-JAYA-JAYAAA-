const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedDatabase } = require('../helpers/load-with-mocked-database');

const pool = { execute: async () => [[], []] };
const controllers = loadWithMockedDatabase(
  path.join(__dirname, '../../src/modules/admin-master-data/admin-master-data.controller.js'),
  pool,
);

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    render(view, locals) { this.view = view; this.locals = locals; return this; },
    redirect(location) { this.location = location; return this; },
  };
}

test('creates a bilingual category with parameterized values', async () => {
  let observed;
  pool.execute = async (sql, params) => {
    observed = { sql, params };
    return [{ affectedRows: 1 }, []];
  };
  const res = response();
  await controllers.achievementCategories.create({
    body: { code: 'student_choice', name_id: 'Pilihan Mahasiswa', name_en: 'Student Choice' },
  }, res, (error) => { throw error; });

  assert.equal(res.location, '/admin/master/achievement-categories?created=1');
  assert.match(observed.sql, /INSERT INTO achievement_categories/);
  assert.deepEqual(observed.params, ['student_choice', 'Pilihan Mahasiswa', 'Student Choice']);
});

test('rejects malformed stable codes before querying the database', async () => {
  let queried = false;
  pool.execute = async () => { queried = true; return [{ affectedRows: 1 }, []]; };
  const res = response();
  await controllers.competitionLevels.create({
    body: { code: 'Not Allowed!', name_id: 'Regional', name_en: 'Regional' },
  }, res, (error) => { throw error; });

  assert.equal(queried, false);
  assert.equal(res.statusCode, 400);
  assert.equal(res.view, 'admin/error');
});

test('updates category names without changing its stable code', async () => {
  let observed;
  pool.execute = async (sql, params) => {
    observed = { sql, params };
    return [{ affectedRows: 1 }, []];
  };
  const res = response();
  await controllers.achievementCategories.update({
    params: { categoryId: '7' },
    body: { name_id: 'Akademik', name_en: 'Academic' },
  }, res, (error) => { throw error; });

  assert.equal(res.location, '/admin/master/achievement-categories?updated=1');
  assert.match(observed.sql, /^UPDATE achievement_categories SET `name_id` = \?, `name_en` = \? WHERE id = \?$/);
  assert.deepEqual(observed.params, ['Akademik', 'Academic', 7]);
});

test('deactivates a study program rather than deleting it', async () => {
  let observed;
  pool.execute = async (sql, params) => {
    observed = { sql, params };
    return [{ affectedRows: 1 }, []];
  };
  const res = response();
  await controllers.studyPrograms.deactivate({ params: { programId: '3' } }, res, (error) => { throw error; });

  assert.equal(res.location, '/admin/master/study-programs?deactivated=1');
  assert.match(observed.sql, /^UPDATE study_programs SET is_active = FALSE WHERE id = \?$/);
  assert.deepEqual(observed.params, [3]);
});

test('returns a conflict when a unique master-data value already exists', async () => {
  pool.execute = async () => { throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' }); };
  const res = response();
  await controllers.studyPrograms.create({ body: { name: 'Biologi' } }, res, (error) => { throw error; });

  assert.equal(res.statusCode, 409);
  assert.equal(res.view, 'admin/error');
});
