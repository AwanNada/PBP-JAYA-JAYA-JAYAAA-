const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadWithMockedDatabase } = require('../helpers/load-with-mocked-database');
const { withEvidenceFile } = require('../helpers/evidence-fixture');

const pool = {};
const service = loadWithMockedDatabase(
  path.join(__dirname, '../../src/modules/admin-verification/admin-verification.service.js'),
  pool,
);

function validCorrection(overrides = {}) {
  return {
    title: 'Juara kompetisi',
    description: 'Deskripsi singkat',
    category_id: '1',
    competition_level_id: '',
    organizer: 'Penyelenggara',
    achievement_year: '2024',
    event_date: '2024-02-29',
    rank_or_award: 'Juara 1',
    is_public: '1',
    ...overrides,
  };
}

test('validates a correction and keeps the checkbox value as a boolean', () => {
  const result = service.validateCorrection(validCorrection());
  assert.equal(result.year, 2024);
  assert.equal(result.eventDate, '2024-02-29');
  assert.equal(result.isPublic, true);
  assert.equal(result.competitionLevelId, null);
});

test('rejects an impossible calendar date and a date from another year', () => {
  assert.throws(() => service.validateCorrection(validCorrection({ event_date: '2023-02-29', achievement_year: '2023' })), { status: 400 });
  assert.throws(() => service.validateCorrection(validCorrection({ event_date: '2023-12-31' })), { status: 400 });
});

test('requires positive numeric IDs', () => {
  assert.throws(() => service.positiveId('0', 'Prestasi'), { status: 400 });
  assert.throws(() => service.positiveId('4abc', 'Prestasi'), { status: 400 });
  assert.equal(service.positiveId('42', 'Prestasi'), 42);
});

test('accepts a real PDF signature and rejects a size mismatch', async () => {
  await withEvidenceFile('%PDF-1.7\ncontent', async ({ document }) => {
    assert.equal(await service.isEvidenceValid(document), true);
    assert.equal(await service.isEvidenceValid({ ...document, file_size_bytes: document.file_size_bytes + 1 }), false);
    assert.equal(await service.isEvidenceValid({ ...document, mime_type: 'image/png' }), false);
  });
});

test('does not accept evidence paths outside private uploads', async () => {
  assert.equal(await service.isEvidenceValid({
    storage_path: path.join('..', '..', 'outside.pdf'),
    mime_type: 'application/pdf',
    file_size_bytes: 10,
  }), false);
});

function reviewPool({ achievementStatus = 'pending', documents = [], failDecision = false } = {}) {
  const events = [];
  pool.getConnection = async () => ({
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    release: () => events.push('release'),
    execute: async (sql, params) => {
      if (sql.includes('SELECT id, title, verification_status')) {
        return [[{ id: 9, title: 'Prestasi contoh', verification_status: achievementStatus }], []];
      }
      if (sql.includes('FROM achievement_documents')) return [documents, []];
      if (sql.includes('INSERT INTO notifications')) {
        events.push(sql.includes("'achievement_verified'") ? 'notification:achievement_verified' : 'notification:achievement_rejected');
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes("SET verification_status = 'verified'")) {
        events.push('verified-update');
        return [{ affectedRows: failDecision ? 0 : 1 }, []];
      }
      if (sql.includes("SET verification_status = 'rejected'")) {
        events.push('rejected-update');
        return [{ affectedRows: failDecision ? 0 : 1 }, []];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  });
  return events;
}

test('verification fails and rolls back when no active valid evidence exists', async () => {
  const events = reviewPool({ documents: [] });
  await assert.rejects(service.reviewPendingAchievement(9, 2, 'verified'), { status: 422 });
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
});

test('verification commits the status change and notification together', async () => {
  await withEvidenceFile('%PDF-1.7\ncontent', async ({ document }) => {
    const events = reviewPool({ documents: [document] });
    await service.reviewPendingAchievement(9, 2, 'verified');
    assert.deepEqual(events, ['begin', 'verified-update', 'notification:achievement_verified', 'commit', 'release']);
  });
});

test('rejection requires a reason and creates a rejection notification', async () => {
  const blankReasonEvents = reviewPool();
  await assert.rejects(service.reviewPendingAchievement(9, 2, 'rejected', '   '), { status: 400 });
  assert.deepEqual(blankReasonEvents, ['begin', 'rollback', 'release']);

  const events = reviewPool();
  await service.reviewPendingAchievement(9, 2, 'rejected', 'Bukti belum sesuai');
  assert.deepEqual(events, ['begin', 'rejected-update', 'notification:achievement_rejected', 'commit', 'release']);
});

test('only pending achievements can be reviewed', async () => {
  const events = reviewPool({ achievementStatus: 'verified' });
  await assert.rejects(service.reviewPendingAchievement(9, 2, 'rejected', 'Alasan'), { status: 409 });
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
});
