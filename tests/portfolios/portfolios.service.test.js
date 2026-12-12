const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedDatabase } = require('../helpers/load-with-mocked-database');
const { withEvidenceFile } = require('../helpers/evidence-fixture');

const pool = { execute: async () => [[], []] };
const service = loadWithMockedDatabase(
  path.join(__dirname, '../../src/modules/portfolios/portfolios.service.js'),
  pool,
);

test('directory applies all filters to public verified achievements and uses fixed pagination', async () => {
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('COUNT(*) AS total')) return [[{ total: 1 }], []];
    if (sql.includes('SELECT p.public_id')) return [[{ public_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', full_name: 'Nama', program_name: 'Biologi', public_achievement_count: 1 }], []];
    if (sql.includes('FROM study_programs WHERE')) return [[{ id: 1, name: 'Biologi' }], []];
    if (sql.includes('FROM achievement_categories WHERE')) return [[{ code: 'research', name_id: 'Penelitian' }], []];
    throw new Error(`Unexpected SQL in test: ${sql}`);
  };

  const result = await service.getDirectory({ program: '1', category: 'research', year: '2024', page: '99' });
  assert.equal(result.total, 1);
  assert.equal(result.page, 1);
  assert.equal(result.pageCount, 1);
  assert.equal(calls[0].sql.includes("a.verification_status = 'verified'"), true);
  assert.equal(calls[0].sql.includes('a.is_active = TRUE'), true);
  assert.deepEqual(calls[0].params, [1, 'research', 2024]);
  assert.deepEqual(calls[1].params, [1, 'research', 2024, 10, 0]);
  assert.doesNotMatch(calls[1].sql, /nim|email|storage_path/i);
});

test('rejects malformed filters before querying the database', async () => {
  let queried = false;
  pool.execute = async () => { queried = true; return [[], []]; };
  await assert.rejects(service.getDirectory({ category: '../private' }), { status: 400 });
  await assert.rejects(service.getDirectory({ year: '24' }), { status: 400 });
  assert.equal(queried, false);
});

test('hides private profile columns and loads only public active records', async () => {
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('SELECT p.user_id')) return [[{
      user_id: 12,
      public_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      full_name: 'Nama Mahasiswa',
      profile_photo_path: 'storage/uploads/photo.png',
      bio: 'Bio publik',
      program_name: 'Biologi',
      nim: 'PRIVATE-NIM',
    }], []];
    if (sql.includes('SELECT a.title')) return [[{ title: 'Prestasi publik', achievement_year: 2024 }], []];
    if (sql.includes('SELECT organization_name')) return [[{ organization_name: 'Organisasi publik' }], []];
    if (sql.includes('SELECT name, organizer')) return [[{ name: 'Pelatihan publik' }], []];
    throw new Error(`Unexpected SQL in test: ${sql}`);
  };

  const result = await service.getPublicPortfolio('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(result.profile.full_name, 'Nama Mahasiswa');
  assert.equal(result.hasPhoto, true);
  assert.equal(Object.hasOwn(result.profile, 'user_id'), false);
  assert.equal(Object.hasOwn(result.profile, 'profile_photo_path'), false);
  assert.equal(Object.hasOwn(result.profile, 'nim'), false);
  assert.match(calls[1].sql, /a\.is_public = TRUE/);
  assert.match(calls[1].sql, /a\.verification_status = 'verified'/);
  assert.match(calls[2].sql, /is_public = TRUE/);
  assert.match(calls[3].sql, /is_public = TRUE/);
});

test('returns 404 for non-UUID public portfolio identifiers without a query', async () => {
  let queried = false;
  pool.execute = async () => { queried = true; return [[], []]; };
  await assert.rejects(service.getPublicPortfolio('12345'), { status: 404 });
  assert.equal(queried, false);
});

test('serves a photo only when it is inside private uploads and has a valid image signature', async () => {
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    Buffer.alloc(4),
    Buffer.from('IHDR'),
    Buffer.alloc(8),
  ]);
  await withEvidenceFile(png, async ({ document }) => {
    pool.execute = async () => [[{ profile_photo_path: document.storage_path }], []];
    const result = await service.getPublicPhoto('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.equal(result.mimeType, 'image/png');
  });

  pool.execute = async () => [[{ profile_photo_path: '../../outside.png' }], []];
  await assert.rejects(service.getPublicPhoto('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), { status: 404 });
});
