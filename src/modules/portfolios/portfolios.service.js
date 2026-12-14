const PER_PAGE = 10;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/**
 * Shared public directory query used by both GET / (Option 2) and GET /portfolios.
 * Option B: `program`-only filter lists all active public portfolios in that program;
 * `category` and/or `year` requires at least one matching public verified achievement
 * evaluated inside a single EXISTS subquery.
 */
async function getPublicDirectory(
  pool,
  {
    q = '',
    program = '',
    category = '',
    year = '',
    sort = 'az',
    page = 1,
    allowKeywordSearch = false
  } = {}
) {
  const [programs] = await pool.query(
    'SELECT id, name FROM study_programs WHERE is_active = TRUE ORDER BY name ASC'
  );
  const [categories] = await pool.query(
    'SELECT code, name_id, name_en FROM achievement_categories WHERE is_active = TRUE ORDER BY id ASC'
  );
  const [years] = await pool.query(
    `SELECT DISTINCT achievement_year AS year
     FROM achievements
     WHERE is_active = TRUE AND is_public = TRUE AND verification_status = 'verified'
     ORDER BY achievement_year DESC`
  );

  const cleanQ = allowKeywordSearch ? String(q || '').trim() : '';
  const cleanProgram = parsePositiveInt(program) || '';
  const cleanCategory = String(category || '').trim();
  const cleanYear = /^\d{4}$/.test(String(year || '').trim())
    ? Number(String(year).trim())
    : '';
  const cleanSort = sort === 'za' ? 'za' : 'az';
  const orderDirection = cleanSort === 'za' ? 'DESC' : 'ASC';
  const cleanPage = parsePage(page);
  const offset = (cleanPage - 1) * PER_PAGE;

  const conditions = [
    'sp.portfolio_is_public = TRUE',
    "u.account_status = 'active'"
  ];
  const params = [];

  if (cleanQ) {
    conditions.push(
      `(sp.full_name LIKE ? OR EXISTS (
        SELECT 1 FROM achievements aq
        WHERE aq.student_user_id = sp.user_id
          AND aq.is_active = TRUE
          AND aq.is_public = TRUE
          AND aq.verification_status = 'verified'
          AND aq.title LIKE ?
      ))`
    );
    params.push(`%${cleanQ}%`, `%${cleanQ}%`);
  }

  if (cleanProgram) {
    conditions.push('sp.study_program_id = ?');
    params.push(cleanProgram);
  }

  if (cleanCategory || cleanYear) {
    const achievementConditions = [
      'ax.student_user_id = sp.user_id',
      'ax.is_active = TRUE',
      'ax.is_public = TRUE',
      "ax.verification_status = 'verified'"
    ];
    if (cleanCategory) {
      achievementConditions.push('cat.code = ?');
      params.push(cleanCategory);
    }
    if (cleanYear) {
      achievementConditions.push('ax.achievement_year = ?');
      params.push(cleanYear);
    }
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM achievements ax
        JOIN achievement_categories cat ON cat.id = ax.category_id
        WHERE ${achievementConditions.join(' AND ')}
      )`
    );
  }

  const whereClause = conditions.join(' AND ');

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE ${whereClause}`,
    params
  );
  const totalItems = Number(countRows[0]?.total) || 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

  const [portfolios] = await pool.query(
    `SELECT sp.public_id,
            sp.full_name,
            (sp.profile_photo_path IS NOT NULL) AS has_photo,
            prog.name AS program_name,
            COUNT(a.id) AS verified_count,
            MAX(a.title) AS highlight_title
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN study_programs prog ON prog.id = sp.study_program_id
     LEFT JOIN achievements a
       ON a.student_user_id = sp.user_id
       AND a.is_active = TRUE
       AND a.is_public = TRUE
       AND a.verification_status = 'verified'
     WHERE ${whereClause}
     GROUP BY sp.user_id, sp.public_id, sp.full_name, has_photo, prog.name
     ORDER BY sp.full_name ${orderDirection}
     LIMIT ? OFFSET ?`,
    [...params, PER_PAGE, offset]
  );

  return {
    programs,
    categories,
    years,
    portfolios,
    filters: {
      q: cleanQ,
      program: cleanProgram,
      category: cleanCategory,
      year: cleanYear,
      sort: cleanSort
    },
    pagination: {
      page: cleanPage,
      totalPages,
      totalItems
    }
  };
}

/**
 * Load hero banner summary statistics for GET / (home.ejs).
 */
async function getHomeHeaderStats(pool, sessionUser) {
  const [totalVerifiedRows] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM achievements a
     JOIN student_profiles sp ON sp.user_id = a.student_user_id
     JOIN users u ON u.id = sp.user_id
     WHERE a.is_active = TRUE
       AND a.verification_status = 'verified'
       AND u.account_status = 'active'`
  );
  const totalVerifiedSystem = Number(totalVerifiedRows[0]?.total) || 0;

  let studentSummary = null;
  if (sessionUser && sessionUser.role === 'mahasiswa') {
    const [myStats] = await pool.query(
      `SELECT
         SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_count,
         SUM(CASE WHEN verification_status = 'pending' THEN 1 ELSE 0 END) AS pending_count
       FROM achievements
       WHERE student_user_id = ? AND is_active = TRUE`,
      [sessionUser.id]
    );
    const [myProfile] = await pool.query(
      'SELECT portfolio_is_public FROM student_profiles WHERE user_id = ? LIMIT 1',
      [sessionUser.id]
    );
    studentSummary = {
      verifiedCount: Number(myStats[0]?.verified_count) || 0,
      pendingCount: Number(myStats[0]?.pending_count) || 0,
      isPublic: Boolean(myProfile[0] && myProfile[0].portfolio_is_public)
    };
  }

  return { totalVerifiedSystem, studentSummary };
}

/**
 * Fetch a single public portfolio by its UUID `public_id`.
 * Never selects or returns NIM, email, or private evidence records.
 */
async function getPublicPortfolioByPublicId(pool, publicId) {
  if (!publicId || typeof publicId !== 'string' || !UUID_REGEX.test(publicId.trim())) {
    return null;
  }

  const cleanPublicId = publicId.trim();
  const [profileRows] = await pool.query(
    `SELECT sp.user_id, sp.public_id, sp.full_name,
            (sp.profile_photo_path IS NOT NULL) AS has_photo,
            sp.bio, prog.name AS program_name
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN study_programs prog ON prog.id = sp.study_program_id
     WHERE sp.public_id = ?
       AND sp.portfolio_is_public = TRUE
       AND u.account_status = 'active'
     LIMIT 1`,
    [cleanPublicId]
  );

  if (profileRows.length === 0) {
    return null;
  }

  const profileRow = profileRows[0];
  const studentUserId = profileRow.user_id;

  const [achievements] = await pool.query(
    `SELECT a.title, a.description, a.organizer, a.achievement_year,
            a.event_date, a.rank_or_award,
            cat.code AS category_code,
            cat.name_id AS category_name_id,
            cat.name_en AS category_name_en,
            cl.name_id AS level_name_id,
            cl.name_en AS level_name_en
     FROM achievements a
     JOIN achievement_categories cat ON cat.id = a.category_id
     LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
     WHERE a.student_user_id = ?
       AND a.is_active = TRUE
       AND a.is_public = TRUE
       AND a.verification_status = 'verified'
     ORDER BY a.achievement_year DESC, a.id DESC`,
    [studentUserId]
  );

  const [organizations] = await pool.query(
    `SELECT organization_name, position, description, start_date, end_date
     FROM organization_experiences
     WHERE student_user_id = ?
       AND is_active = TRUE
       AND is_public = TRUE
     ORDER BY start_date DESC, id DESC`,
    [studentUserId]
  );

  const [trainings] = await pool.query(
    `SELECT name, organizer, start_date, end_date, description
     FROM trainings
     WHERE student_user_id = ?
       AND is_active = TRUE
       AND is_public = TRUE
     ORDER BY start_date DESC, id DESC`,
    [studentUserId]
  );

  return {
    public_id: profileRow.public_id,
    full_name: profileRow.full_name,
    program_name: profileRow.program_name,
    has_photo: Boolean(profileRow.has_photo),
    bio: profileRow.bio || null,
    faculty_name_id: 'Fakultas Sains dan Teknologi',
    faculty_name_en: 'Faculty of Science and Technology',
    achievements,
    organizations,
    trainings
  };
}

/**
 * Resolve stored photo filename ONLY if portfolio is public and account is active.
 */
async function getPublicPhotoFilename(pool, publicId) {
  if (!publicId || typeof publicId !== 'string' || !UUID_REGEX.test(publicId.trim())) {
    return null;
  }

  const [rows] = await pool.query(
    `SELECT sp.profile_photo_path
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.public_id = ?
       AND sp.portfolio_is_public = TRUE
       AND u.account_status = 'active'
     LIMIT 1`,
    [publicId.trim()]
  );

  if (rows.length === 0 || !rows[0].profile_photo_path) {
    return null;
  }
  return rows[0].profile_photo_path;
}

module.exports = {
  PER_PAGE,
  UUID_REGEX,
  parsePositiveInt,
  parsePage,
  getPublicDirectory,
  getHomeHeaderStats,
  getPublicPortfolioByPublicId,
  getPublicPhotoFilename
};
