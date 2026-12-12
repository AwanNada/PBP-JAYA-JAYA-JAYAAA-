const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('../../config/database');

const UPLOAD_ROOT = path.resolve(process.cwd(), 'storage', 'uploads');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parsePage(value) {
  const page = /^\d+$/.test(String(value || '')) ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 214748364) : 1;
}

function parsePositiveId(value, label) {
  if (!/^\d+$/.test(String(value || ''))) throw new HttpError(400, `${label} tidak valid.`);
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, `${label} tidak valid.`);
  return id;
}

function validateFilters(query) {
  let program = null;
  let category = null;
  let year = null;
  if (query.program) program = parsePositiveId(query.program, 'Program studi');
  if (query.category) {
    category = String(query.category).trim();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(category)) throw new HttpError(400, 'Kategori tidak valid.');
  }
  if (query.year) {
    const value = String(query.year).trim();
    if (!/^\d{4}$/.test(value) || Number(value) < 1901 || Number(value) > 2155) throw new HttpError(400, 'Tahun tidak valid.');
    year = Number(value);
  }
  return { program, category, year };
}

function buildPortfolioFilters(filters, profileAlias = 'p') {
  const outer = [`${profileAlias}.portfolio_is_public = TRUE`, `u.account_status = 'active'`];
  const outerParams = [];
  if (filters.program) {
    outer.push(`${profileAlias}.study_program_id = ?`);
    outerParams.push(filters.program);
  }
  const achievement = ['a.student_user_id = p.user_id', 'a.is_active = TRUE', 'a.is_public = TRUE', "a.verification_status = 'verified'"];
  const achievementParams = [];
  if (filters.category) {
    achievement.push('c.code = ?');
    achievementParams.push(filters.category);
  }
  if (filters.year) {
    achievement.push('a.achievement_year = ?');
    achievementParams.push(filters.year);
  }
  outer.push(`EXISTS (
    SELECT 1 FROM achievements a
    JOIN achievement_categories c ON c.id = a.category_id
    WHERE ${achievement.join(' AND ')}
  )`);
  return { where: outer.join(' AND '), params: [...outerParams, ...achievementParams] };
}

async function getDirectory(query) {
  const filters = validateFilters(query);
  const requestedPage = parsePage(query.page);
  const limit = 10;
  const built = buildPortfolioFilters(filters);
  const [[countRow]] = await pool.execute(
    `SELECT COUNT(*) AS total
       FROM student_profiles p
       JOIN users u ON u.id = p.user_id
      WHERE ${built.where}`,
    built.params,
  );
  const total = Number(countRow.total);
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * limit;
  const [items] = await pool.execute(
    `SELECT p.public_id, p.full_name, p.bio, sp.name AS program_name,
            (SELECT COUNT(*) FROM achievements a
              WHERE a.student_user_id = p.user_id AND a.is_active = TRUE
                AND a.is_public = TRUE AND a.verification_status = 'verified') AS public_achievement_count
       FROM student_profiles p
       JOIN users u ON u.id = p.user_id
       JOIN study_programs sp ON sp.id = p.study_program_id
      WHERE ${built.where}
      ORDER BY p.full_name, p.public_id
      LIMIT ? OFFSET ?`,
    [...built.params, limit, offset],
  );
  const [programs] = await pool.execute('SELECT id, name FROM study_programs WHERE is_active = TRUE ORDER BY name');
  const [categories] = await pool.execute('SELECT code, name_id FROM achievement_categories WHERE is_active = TRUE ORDER BY name_id');
  return { items, programs, categories, filters, page, pageCount, total };
}

async function getPublicPortfolio(publicIdValue) {
  const publicId = String(publicIdValue || '');
  if (!UUID_V4.test(publicId)) throw new HttpError(404, 'Portofolio tidak ditemukan.');
  const [[profile]] = await pool.execute(
    `SELECT p.user_id, p.public_id, p.full_name, p.profile_photo_path, p.bio,
            sp.name AS program_name
       FROM student_profiles p
       JOIN users u ON u.id = p.user_id
       JOIN study_programs sp ON sp.id = p.study_program_id
      WHERE p.public_id = ? AND p.portfolio_is_public = TRUE AND u.account_status = 'active'
      LIMIT 1`,
    [publicId],
  );
  if (!profile) throw new HttpError(404, 'Portofolio tidak ditemukan.');

  const [achievements] = await pool.execute(
    `SELECT a.title, a.description, a.organizer, a.achievement_year,
            DATE_FORMAT(a.event_date, '%Y-%m-%d') AS event_date,
            a.rank_or_award, c.name_id AS category_name,
            cl.name_id AS competition_level_name
       FROM achievements a
       JOIN achievement_categories c ON c.id = a.category_id
       LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
      WHERE a.student_user_id = ? AND a.is_active = TRUE AND a.is_public = TRUE
        AND a.verification_status = 'verified'
      ORDER BY a.achievement_year DESC, a.id DESC`,
    [profile.user_id],
  );
  const [organizations] = await pool.execute(
    `SELECT organization_name, position, description,
            DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
       FROM organization_experiences
      WHERE student_user_id = ? AND is_active = TRUE AND is_public = TRUE
      ORDER BY start_date DESC, id DESC`,
    [profile.user_id],
  );
  const [trainings] = await pool.execute(
    `SELECT name, organizer, description,
            DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
       FROM trainings
      WHERE student_user_id = ? AND is_active = TRUE AND is_public = TRUE
      ORDER BY start_date DESC, id DESC`,
    [profile.user_id],
  );
  const publicProfile = {
    public_id: profile.public_id,
    full_name: profile.full_name,
    bio: profile.bio,
    program_name: profile.program_name,
  };
  const photoPath = profile.profile_photo_path;
  return { profile: publicProfile, hasPhoto: Boolean(photoPath), achievements, organizations, trainings };
}

function safePhotoPath(storagePath) {
  if (typeof storagePath !== 'string' || !storagePath.trim()) return null;
  const resolved = path.resolve(process.cwd(), storagePath);
  const relative = path.relative(UPLOAD_ROOT, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return resolved;
}

async function getPublicPhoto(publicIdValue) {
  const publicId = String(publicIdValue || '');
  if (!UUID_V4.test(publicId)) throw new HttpError(404, 'Foto tidak ditemukan.');
  const [[profile]] = await pool.execute(
    `SELECT p.profile_photo_path
       FROM student_profiles p
       JOIN users u ON u.id = p.user_id
      WHERE p.public_id = ? AND p.portfolio_is_public = TRUE AND u.account_status = 'active'
      LIMIT 1`,
    [publicId],
  );
  if (!profile || !profile.profile_photo_path) throw new HttpError(404, 'Foto tidak ditemukan.');
  const filePath = safePhotoPath(profile.profile_photo_path);
  if (!filePath) throw new HttpError(404, 'Foto tidak ditemukan.');
  let buffer;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size < 1 || stat.size > 2 * 1024 * 1024) throw new HttpError(404, 'Foto tidak ditemukan.');
    buffer = await fs.readFile(filePath);
  } catch (error) {
    if (error.status) throw error;
    throw new HttpError(404, 'Foto tidak ditemukan.');
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { filePath, mimeType: 'image/jpeg' };
  }
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && buffer.subarray(12, 16).toString('ascii') === 'IHDR') {
    return { filePath, mimeType: 'image/png' };
  }
  throw new HttpError(404, 'Foto tidak ditemukan.');
}

module.exports = { HttpError, getDirectory, getPublicPortfolio, getPublicPhoto };
