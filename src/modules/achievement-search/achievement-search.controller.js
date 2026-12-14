const defaultPool = require('../../config/database');

const PER_PAGE = 10;

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

function parsePage(raw) {
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
}

/**
 * Factory for admin achievement search controller with injectable pool.
 * Accepts POST only so NIM never appears in URLs, and never logs NIM or req.body.
 */
function createAchievementSearchController(pool = defaultPool) {
  async function searchAchievements(req, res) {
    const body = req.body || {};
    const keyword = String(body.keyword || '').trim();
    const nim = String(body.nim || '').trim();
    const program = parsePositiveInt(body.program) || '';
    const category = String(body.category || '').trim();
    const yearStr = String(body.year || '').trim();
    const year = /^\d{4}$/.test(yearStr) ? Number(yearStr) : '';
    const page = parsePage(body.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [programs] = await pool.query(
        'SELECT id, name FROM study_programs ORDER BY is_active DESC, name ASC'
      );
      const [categories] = await pool.query(
        'SELECT code, name_id, name_en FROM achievement_categories ORDER BY is_active DESC, id ASC'
      );
      const [years] = await pool.query(
        'SELECT DISTINCT achievement_year AS year FROM achievements WHERE is_active = TRUE ORDER BY achievement_year DESC'
      );

      const conditions = ['a.is_active = TRUE'];
      const params = [];

      if (keyword) {
        // PLAN.md: keyword searches title, description, organizer, and rank_or_award — NEVER student name
        conditions.push(
          "(a.title LIKE ? OR COALESCE(a.description, '') LIKE ? OR a.organizer LIKE ? OR COALESCE(a.rank_or_award, '') LIKE ?)"
        );
        const likeKeyword = `%${keyword}%`;
        params.push(likeKeyword, likeKeyword, likeKeyword, likeKeyword);
      }

      if (nim) {
        conditions.push('sp.nim LIKE ?');
        params.push(`%${nim}%`);
      }

      if (program) {
        conditions.push('sp.study_program_id = ?');
        params.push(program);
      }

      if (category) {
        conditions.push('cat.code = ?');
        params.push(category);
      }

      if (year) {
        conditions.push('a.achievement_year = ?');
        params.push(year);
      }

      const whereClause = conditions.join(' AND ');

      const [countRows] = await pool.query(
        `SELECT COUNT(*) AS total
         FROM achievements a
         JOIN student_profiles sp ON sp.user_id = a.student_user_id
         JOIN achievement_categories cat ON cat.id = a.category_id
         WHERE ${whereClause}`,
        params
      );
      const totalItems = Number(countRows[0]?.total) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT a.id, a.title, a.organizer, a.achievement_year, a.rank_or_award,
                a.verification_status, a.is_public, a.updated_at,
                sp.full_name AS student_name,
                sp.nim AS student_nim,
                prog.name AS program_name,
                cat.code AS category_code,
                cat.name_id AS category_name_id,
                cat.name_en AS category_name_en,
                cl.name_id AS level_name_id,
                cl.name_en AS level_name_en,
                COUNT(ad.id) AS active_doc_count
         FROM achievements a
         JOIN student_profiles sp ON sp.user_id = a.student_user_id
         JOIN study_programs prog ON prog.id = sp.study_program_id
         JOIN achievement_categories cat ON cat.id = a.category_id
         LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
         LEFT JOIN achievement_documents ad
           ON ad.achievement_id = a.id
           AND ad.is_active = TRUE
         WHERE ${whereClause}
         GROUP BY a.id, a.title, a.organizer, a.achievement_year, a.rank_or_award,
                  a.verification_status, a.is_public, a.updated_at,
                  sp.full_name, sp.nim, prog.name, cat.code, cat.name_id, cat.name_en,
                  cl.name_id, cl.name_en
         ORDER BY a.updated_at DESC, a.id DESC
         LIMIT ? OFFSET ?`,
        [...params, PER_PAGE, offset]
      );

      return res.render('achievement-search/index', {
        title: msg(res, 'Pencarian Prestasi (Admin)', 'Admin Achievement Search'),
        programs,
        categories,
        years,
        items,
        filters: { keyword, nim, program, category, year },
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      // Never log req.body or NIM
      console.error('Admin achievement search error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menjalankan pencarian prestasi.', 'Failed to search achievements.')
      );
    }
  }

  return { searchAchievements };
}

const defaultController = createAchievementSearchController();

module.exports = {
  ...defaultController,
  createAchievementSearchController,
  PER_PAGE
};
