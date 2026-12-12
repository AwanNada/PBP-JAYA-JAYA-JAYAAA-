const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedRouter } = require('../helpers/load-with-mocked-database');

const pool = { execute: async () => [[], []] };
const cases = [
  {
    name: 'admin verification routes',
    file: '../../src/modules/admin-verification/admin-verification.routes.js',
    role: 'admin',
    routes: [
      ['GET', '/admin/achievements'],
      ['GET', '/admin/achievements/:achievementId'],
      ['GET', '/admin/achievements/:achievementId/documents/:documentId'],
      ['POST', '/admin/achievements/:achievementId/verify'],
      ['POST', '/admin/achievements/:achievementId/reject'],
      ['GET', '/admin/achievements/:achievementId/edit'],
      ['POST', '/admin/achievements/:achievementId/update'],
    ],
  },
  {
    name: 'admin master-data routes',
    file: '../../src/modules/admin-master-data/admin-master-data.routes.js',
    role: 'admin',
    routes: [
      ['GET', '/admin/master/study-programs'],
      ['POST', '/admin/master/study-programs'],
      ['POST', '/admin/master/study-programs/:programId/update'],
      ['POST', '/admin/master/study-programs/:programId/deactivate'],
      ['GET', '/admin/master/achievement-categories'],
      ['POST', '/admin/master/achievement-categories'],
      ['POST', '/admin/master/achievement-categories/:categoryId/update'],
      ['POST', '/admin/master/achievement-categories/:categoryId/deactivate'],
      ['GET', '/admin/master/competition-levels'],
      ['POST', '/admin/master/competition-levels'],
      ['POST', '/admin/master/competition-levels/:levelId/update'],
      ['POST', '/admin/master/competition-levels/:levelId/deactivate'],
    ],
  },
  {
    name: 'admin dashboard route',
    file: '../../src/modules/admin-dashboard/admin-dashboard.routes.js',
    role: 'admin',
    routes: [['GET', '/admin/dashboard']],
  },
  {
    name: 'student notification routes',
    file: '../../src/modules/notifications/notifications.routes.js',
    role: 'mahasiswa',
    routes: [
      ['GET', '/me/notifications'],
      ['POST', '/me/notifications/:notificationId/read'],
      ['POST', '/me/notifications/read-all'],
    ],
  },
  {
    name: 'public portfolio routes',
    file: '../../src/modules/portfolios/portfolios.routes.js',
    role: null,
    routes: [
      ['GET', '/portfolios'],
      ['GET', '/portfolio/:publicId/photo'],
      ['GET', '/portfolio/:publicId/pdf'],
      ['GET', '/portfolio/:publicId'],
    ],
  },
];

for (const entry of cases) {
  test(`${entry.name} match PLAN.md`, () => {
    const router = loadWithMockedRouter(path.join(__dirname, entry.file), pool);
    const registered = router.stack.filter((layer) => layer.method !== 'USE').map(({ method, path: routePath }) => [method, routePath]);
    assert.deepEqual(registered, entry.routes);

    const guards = router.stack.filter((layer) => layer.method === 'USE');
    if (entry.role) {
      assert.equal(guards.length, 1);
      assert.equal(guards[0].handlers.length, 2);
      assert.equal(guards[0].handlers[1].requiredRole, entry.role);
    } else {
      assert.equal(guards.length, 0);
    }
  });
}
