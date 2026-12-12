const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedDatabase } = require('../helpers/load-with-mocked-database');

const pool = { execute: async () => [[], []] };
const controller = loadWithMockedDatabase(
  path.join(__dirname, '../../src/modules/admin-dashboard/admin-dashboard.controller.js'),
  pool,
);

test('renders active student and per-category achievement counts', async () => {
  const calls = [];
  pool.execute = async (sql) => {
    calls.push(sql);
    if (sql.includes('FROM users')) return [[{ total: 25 }], []];
    if (sql.includes('FROM achievements WHERE')) return [[{ total: 41 }], []];
    return [[
      { id: 1, name_id: 'Akademik', name_en: 'Academic', code: 'academic', total: 12 },
      { id: 2, name_id: 'Penelitian', name_en: 'Research', code: 'research', total: 4 },
    ], []];
  };
  const res = { render(view, locals) { this.view = view; this.locals = locals; return this; } };
  await controller.index({}, res, (error) => { throw error; });

  assert.equal(res.view, 'admin/dashboard');
  assert.equal(res.locals.studentCount, 25);
  assert.equal(res.locals.achievementCount, 41);
  assert.deepEqual(res.locals.categoryCounts.map((row) => row.total), [12, 4]);
  assert.equal(calls.length, 3);
});
