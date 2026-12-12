const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedDatabase } = require('../helpers/load-with-mocked-database');

const pool = { execute: async () => [[], []] };
const controller = loadWithMockedDatabase(
  path.join(__dirname, '../../src/modules/notifications/notifications.controller.js'),
  pool,
);

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    sendStatus(code) { this.statusCode = code; return this; },
    render(view, locals) { this.view = view; this.locals = locals; return this; },
    redirect(location) { this.location = location; return this; },
  };
}

test('lists only notifications owned by the signed-in student with fixed page size', async () => {
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('COUNT(*)')) return [[{ total: 12 }], []];
    return [[{ id: 8, achievement_title_snapshot: 'Prestasi A', notification_type: 'achievement_verified', read_at: null }], []];
  };
  const res = response();
  await controller.list({ user: { id: 17 }, query: { page: '2' } }, res, (error) => { throw error; });

  assert.equal(res.view, 'notifications/index');
  assert.equal(res.locals.page, 2);
  assert.equal(res.locals.pageCount, 2);
  assert.deepEqual(calls[1].params, [17, 10, 10]);
  assert.match(calls[1].sql, /a\.student_user_id = \?/);
  assert.doesNotMatch(calls[1].sql, /nim|email/i);
});

test('marks a notification read only when it belongs to the student', async () => {
  let observed;
  pool.execute = async (sql, params) => {
    observed = { sql, params };
    return [{ affectedRows: 1 }, []];
  };
  const res = response();
  await controller.markRead({ user: { id: 17 }, params: { notificationId: '8' } }, res, (error) => { throw error; });

  assert.equal(res.location, '/me/notifications?updated=1');
  assert.match(observed.sql, /JOIN achievements a ON a\.id = n\.achievement_id/);
  assert.match(observed.sql, /a\.student_user_id = \?/);
  assert.deepEqual(observed.params, [8, 17]);
});

test('marks all unread notifications for the owner only', async () => {
  let observed;
  pool.execute = async (sql, params) => {
    observed = { sql, params };
    return [{ affectedRows: 3 }, []];
  };
  const res = response();
  await controller.markAllRead({ user: { id: 17 } }, res, (error) => { throw error; });

  assert.equal(res.location, '/me/notifications?updated=1');
  assert.match(observed.sql, /a\.student_user_id = \?/);
  assert.match(observed.sql, /n\.read_at IS NULL/);
  assert.deepEqual(observed.params, [17]);
});

test('rejects notification access when authenticated user ID is missing', async () => {
  let queried = false;
  pool.execute = async () => { queried = true; return [[], []]; };
  const res = response();
  await controller.list({ user: {}, query: {} }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 401);
  assert.equal(queried, false);
});
