const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('../../config/database');

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const UPLOAD_ROOT = path.resolve(process.cwd(), 'storage', 'uploads');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function positiveId(value, label = 'ID') {
  if (!/^\d+$/.test(String(value || ''))) throw new HttpError(400, `${label} tidak valid.`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(400, `${label} tidak valid.`);
  return number;
}

function pagination(value) {
  const page = /^\d+$/.test(String(value || '')) ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 214748364) : 1;
}

function privateUploadPath(storagePath) {
  if (typeof storagePath !== 'string' || !storagePath.trim()) return null;
  const resolved = path.resolve(process.cwd(), storagePath);
  const relative = path.relative(UPLOAD_ROOT, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return resolved;
}

function matchesSignature(buffer, mimeType) {
  if (mimeType === 'application/pdf') return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimeType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') {
    return buffer.length >= 24
      && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && buffer.subarray(12, 16).toString('ascii') === 'IHDR';
  }
  return false;
}

async function isEvidenceValid(document) {
  const filePath = privateUploadPath(document.storage_path);
  if (!filePath || !['application/pdf', 'image/jpeg', 'image/png'].includes(document.mime_type)) return false;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_EVIDENCE_BYTES) return false;
    if (Number(document.file_size_bytes) !== stat.size) return false;
    const buffer = await fs.readFile(filePath);
    return matchesSignature(buffer, document.mime_type);
  } catch {
    return false;
  }
}

async function listAchievements(status, pageValue) {
  const requestedPage = pagination(pageValue);
  const limit = 10;
  const params = [];
  let where = 'a.is_active = TRUE';
  if (status) {
    where += ' AND a.verification_status = ?';
    params.push(status);
  }

  const [[countRow]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM achievements a WHERE ${where}`,
    params,
  );
  const total = Number(countRow.total);
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * limit;
  const [items] = await pool.execute(
    `SELECT a.id, a.title, a.organizer, a.achievement_year, a.verification_status,
            a.created_at, p.full_name, p.nim, c.name_id AS category_name
       FROM achievements a
       JOIN student_profiles p ON p.user_id = a.student_user_id
       JOIN achievement_categories c ON c.id = a.category_id
      WHERE ${where}
      ORDER BY FIELD(a.verification_status, 'pending', 'rejected', 'verified'), a.updated_at DESC, a.id DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return { items, page, pageCount, total, status };
}

async function getAchievementDetails(idValue) {
  const id = positiveId(idValue, 'Prestasi');
  const [[achievement]] = await pool.execute(
    `SELECT a.*, DATE_FORMAT(a.event_date, '%Y-%m-%d') AS event_date_iso,
            p.full_name, p.nim, sp.name AS program_name,
            c.name_id AS category_name, c.code AS category_code,
            cl.name_id AS competition_level_name
       FROM achievements a
       JOIN student_profiles p ON p.user_id = a.student_user_id
       JOIN study_programs sp ON sp.id = p.study_program_id
       JOIN achievement_categories c ON c.id = a.category_id
       LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
      WHERE a.id = ? AND a.is_active = TRUE
      LIMIT 1`,
    [id],
  );
  if (!achievement) throw new HttpError(404, 'Prestasi tidak ditemukan.');

  const [documents] = await pool.execute(
    `SELECT id, achievement_id, original_filename, storage_path, mime_type,
            file_size_bytes, created_at
       FROM achievement_documents
      WHERE achievement_id = ? AND is_active = TRUE
      ORDER BY created_at DESC, id DESC`,
    [id],
  );
  const evidence = await Promise.all(documents.map(async (document) => ({
    ...document,
    valid: await isEvidenceValid(document),
  })));
  return { ...achievement, documents: evidence };
}

async function categoryDetails(categoryId) {
  const [[category]] = await pool.execute(
    'SELECT id, code, is_active FROM achievement_categories WHERE id = ? LIMIT 1',
    [categoryId],
  );
  if (!category) throw new HttpError(400, 'Kategori tidak ditemukan.');
  return category;
}

function validateCorrection(body) {
  const title = String(body.title || '').trim();
  const organizer = String(body.organizer || '').trim();
  const description = String(body.description || '').trim();
  const award = String(body.rank_or_award || '').trim();
  const yearText = String(body.achievement_year || '').trim();
  const categoryId = positiveId(body.category_id, 'Kategori');
  const levelText = String(body.competition_level_id || '').trim();
  const competitionLevelId = levelText ? positiveId(levelText, 'Tingkat kompetisi') : null;
  const eventDate = String(body.event_date || '').trim() || null;
  const isPublic = body.is_public === '1' || body.is_public === 'on';

  if (!title || title.length > 200) throw new HttpError(400, 'Judul wajib diisi dan maksimal 200 karakter.');
  if (!organizer || organizer.length > 150) throw new HttpError(400, 'Penyelenggara wajib diisi dan maksimal 150 karakter.');
  if (Buffer.byteLength(description, 'utf8') > 65535 || award.length > 120) throw new HttpError(400, 'Deskripsi atau penghargaan terlalu panjang.');
  if (!/^\d{4}$/.test(yearText) || Number(yearText) < 1901 || Number(yearText) > 2155) throw new HttpError(400, 'Tahun prestasi tidak valid.');
  if (eventDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) throw new HttpError(400, 'Tanggal kegiatan tidak valid.');
    const [dateYear, dateMonth, dateDay] = eventDate.split('-').map(Number);
    const date = new Date(Date.UTC(dateYear, dateMonth - 1, dateDay));
    if (date.getUTCFullYear() !== dateYear || date.getUTCMonth() !== dateMonth - 1 || date.getUTCDate() !== dateDay) {
      throw new HttpError(400, 'Tanggal kegiatan tidak valid.');
    }
  }
  if (eventDate && Number(eventDate.slice(0, 4)) !== Number(yearText)) throw new HttpError(400, 'Tahun tanggal kegiatan harus sama dengan tahun prestasi.');

  return { title, organizer, description: description || null, award: award || null, year: Number(yearText), categoryId, competitionLevelId, eventDate, isPublic };
}

async function saveCorrection(idValue, adminIdValue, body) {
  const id = positiveId(idValue, 'Prestasi');
  const adminId = positiveId(adminIdValue, 'Admin');
  const values = validateCorrection(body);
  const [[current]] = await pool.execute(
    'SELECT category_id, competition_level_id FROM achievements WHERE id = ? AND is_active = TRUE LIMIT 1',
    [id],
  );
  if (!current) throw new HttpError(404, 'Prestasi tidak ditemukan.');
  const category = await categoryDetails(values.categoryId);
  if (!category.is_active && Number(current.category_id) !== values.categoryId) {
    throw new HttpError(400, 'Kategori nonaktif tidak dapat dipilih untuk perubahan baru.');
  }
  if ((category.code === 'competition') !== Boolean(values.competitionLevelId)) {
    throw new HttpError(400, 'Kategori kompetisi wajib memiliki tingkat kompetisi; kategori lain tidak boleh mengisinya.');
  }
  if (values.competitionLevelId) {
    const [[level]] = await pool.execute(
      'SELECT id, is_active FROM competition_levels WHERE id = ? LIMIT 1',
      [values.competitionLevelId],
    );
    if (!level || (!level.is_active && Number(current.competition_level_id) !== values.competitionLevelId)) {
      throw new HttpError(400, 'Tingkat kompetisi nonaktif atau tidak ditemukan.');
    }
  }

  const [result] = await pool.execute(
    `UPDATE achievements
        SET title = ?, description = ?, category_id = ?, competition_level_id = ?,
            organizer = ?, achievement_year = ?, event_date = ?, rank_or_award = ?,
            is_public = ?,
            reviewed_by = CASE WHEN verification_status = 'pending' THEN NULL ELSE ? END,
            reviewed_at = CASE WHEN verification_status = 'pending' THEN NULL ELSE UTC_TIMESTAMP() END
      WHERE id = ? AND is_active = TRUE`,
    [values.title, values.description, values.categoryId, values.competitionLevelId,
      values.organizer, values.year, values.eventDate, values.award, values.isPublic ? 1 : 0,
      adminId, id],
  );
  if (!result.affectedRows) throw new HttpError(404, 'Prestasi tidak ditemukan.');
}

async function reviewPendingAchievement(idValue, adminIdValue, decision, reason = null) {
  const id = positiveId(idValue, 'Prestasi');
  const adminId = positiveId(adminIdValue, 'Admin');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[achievement]] = await connection.execute(
      `SELECT id, title, verification_status
         FROM achievements
        WHERE id = ? AND is_active = TRUE
        FOR UPDATE`,
      [id],
    );
    if (!achievement) throw new HttpError(404, 'Prestasi tidak ditemukan.');
    if (achievement.verification_status !== 'pending') throw new HttpError(409, 'Hanya prestasi berstatus pending yang dapat ditinjau.');

    if (decision === 'verified') {
      const [documents] = await connection.execute(
        `SELECT storage_path, mime_type, file_size_bytes
           FROM achievement_documents
          WHERE achievement_id = ? AND is_active = TRUE`,
        [id],
      );
      let hasValidEvidence = false;
      for (const document of documents) {
        if (await isEvidenceValid(document)) {
          hasValidEvidence = true;
          break;
        }
      }
      if (!hasValidEvidence) throw new HttpError(422, 'Verifikasi memerlukan setidaknya satu bukti aktif yang filenya tersedia dan valid.');

      const [updated] = await connection.execute(
        `UPDATE achievements
            SET verification_status = 'verified', reviewed_by = ?,
                reviewed_at = UTC_TIMESTAMP(), rejection_reason = NULL
          WHERE id = ? AND verification_status = 'pending' AND is_active = TRUE`,
        [adminId, id],
      );
      if (!updated.affectedRows) throw new HttpError(409, 'Status prestasi berubah. Muat ulang halaman.');
      await connection.execute(
        `INSERT INTO notifications (achievement_id, achievement_title_snapshot, notification_type)
         VALUES (?, ?, 'achievement_verified')`,
        [id, achievement.title],
      );
    } else {
      const cleanReason = String(reason || '').trim();
      if (!cleanReason || cleanReason.length > 500) throw new HttpError(400, 'Alasan penolakan wajib diisi, maksimal 500 karakter.');
      const [updated] = await connection.execute(
        `UPDATE achievements
            SET verification_status = 'rejected', reviewed_by = ?,
                reviewed_at = UTC_TIMESTAMP(), rejection_reason = ?
          WHERE id = ? AND verification_status = 'pending' AND is_active = TRUE`,
        [adminId, cleanReason, id],
      );
      if (!updated.affectedRows) throw new HttpError(409, 'Status prestasi berubah. Muat ulang halaman.');
      await connection.execute(
        `INSERT INTO notifications (achievement_id, achievement_title_snapshot, notification_type)
         VALUES (?, ?, 'achievement_rejected')`,
        [id, achievement.title],
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getCorrectionOptions() {
  const [categories] = await pool.execute(
    'SELECT id, code, name_id FROM achievement_categories WHERE is_active = TRUE ORDER BY name_id',
  );
  const [levels] = await pool.execute(
    'SELECT id, code, name_id FROM competition_levels WHERE is_active = TRUE ORDER BY id',
  );
  return { categories, levels };
}

module.exports = {
  HttpError,
  positiveId,
  isEvidenceValid,
  validateCorrection,
  listAchievements,
  getAchievementDetails,
  getCorrectionOptions,
  saveCorrection,
  reviewPendingAchievement,
};
