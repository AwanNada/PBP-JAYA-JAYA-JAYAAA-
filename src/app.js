const path = require('path');
const express = require('express');
const session = require('express-session');
const pool = require('./config/database');
const csrfProtection = require('./middleware/csrf');
const { getDictionary } = require('./shared/i18n');

const authRoutes = require('./modules/auth/auth.routes');
const profileRoutes = require('./modules/profile/profile.routes');
const languageRoutes = require('./modules/language/language.routes');
// Mount router Anggota 2 (koordinasikan dengan Anggota 1 saat integrasi)
const achievementsRoutes = require('./modules/achievements/achievements.routes');
const organizationsRoutes = require('./modules/organizations/organizations.routes');
const trainingsRoutes = require('./modules/trainings/trainings.routes');
const achievementSearchRoutes = require('./modules/achievement-search/achievement-search.routes');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, '../public')));
app.use(express.urlencoded({ extended: false }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev_fallback_secret_change_me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 4 // 4 jam
    }
  })
);

// Terapkan CSRF pada request non-multipart (multipart ditangani setelah multer di route upload)
app.use((req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.startsWith('multipart/form-data')) {
    return next();
  }
  return csrfProtection(req, res, next);
});

// Variabel global untuk seluruh template EJS (user, bahasa, flash, & titik merah notifikasi)
app.use(async (req, res, next) => {
  const lang = req.session.lang || 'id';
  res.locals.lang = lang;
  res.locals.t = getDictionary(lang);
  res.locals.currentUser = req.session.user || null;
  res.locals.currentPath = req.path;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;

  res.locals.unreadNotificationCount = 0;
  if (req.session.user && req.session.user.role === 'mahasiswa') {
    try {
      const [rows] = await pool.query(
        `SELECT COUNT(*) AS total
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
         WHERE a.student_user_id = ? AND n.read_at IS NULL`,
        [req.session.user.id]
      );
      res.locals.unreadNotificationCount = Number(rows[0].total) || 0;
    } catch (_err) {
      res.locals.unreadNotificationCount = 0;
    }
  }

  return next();
});

// Rute Beranda Publik (sesuai wireframe final & kontrak PLAN.md)
app.get('/', async (req, res) => {
  try {
    const [programs] = await pool.query(
      'SELECT id, name FROM study_programs WHERE is_active = TRUE ORDER BY name ASC'
    );
    const [categories] = await pool.query(
      'SELECT code, name_id, name_en FROM achievement_categories WHERE is_active = TRUE ORDER BY id ASC'
    );

    const [totalVerifiedRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM achievements a
       JOIN student_profiles sp ON sp.user_id = a.student_user_id
       JOIN users u ON u.id = sp.user_id
       WHERE a.is_active = TRUE AND a.verification_status = 'verified' AND u.account_status = 'active'`
    );
    const totalVerifiedSystem = Number(totalVerifiedRows[0].total) || 0;

    let studentSummary = null;
    if (req.session.user && req.session.user.role === 'mahasiswa') {
      const [myStats] = await pool.query(
        `SELECT
           SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_count,
           SUM(CASE WHEN verification_status = 'pending' THEN 1 ELSE 0 END) AS pending_count
         FROM achievements
         WHERE student_user_id = ? AND is_active = TRUE`,
        [req.session.user.id]
      );
      const [myProfile] = await pool.query(
        'SELECT portfolio_is_public FROM student_profiles WHERE user_id = ? LIMIT 1',
        [req.session.user.id]
      );
      studentSummary = {
        verifiedCount: Number(myStats[0].verified_count) || 0,
        pendingCount: Number(myStats[0].pending_count) || 0,
        isPublic: Boolean(myProfile[0] && myProfile[0].portfolio_is_public)
      };
    }

    const q = (req.query.q || '').trim();
    const program = Number(req.query.program) || '';
    const category = (req.query.category || '').trim();
    const year = /^\d{4}$/.test(req.query.year || '') ? Number(req.query.year) : '';
    const sort = req.query.sort === 'za' ? 'DESC' : 'ASC';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const perPage = 10;
    const offset = (page - 1) * perPage;

    const conditions = ["sp.portfolio_is_public = TRUE", "u.account_status = 'active'"];
    const params = [];

    if (q) {
      conditions.push(
        "(sp.full_name LIKE ? OR EXISTS (SELECT 1 FROM achievements ax WHERE ax.student_user_id = sp.user_id AND ax.is_active = TRUE AND ax.is_public = TRUE AND ax.verification_status = 'verified' AND ax.title LIKE ?))"
      );
      params.push(`%${q}\%`, `\%${q}%`);
    }
    if (program) {
      conditions.push('sp.study_program_id = ?');
      params.push(program);
    }
    if (category) {
      conditions.push(`EXISTS (
        SELECT 1 FROM achievements ac
        JOIN achievement_categories cat ON cat.id = ac.category_id
        WHERE ac.student_user_id = sp.user_id AND ac.is_active = TRUE AND ac.is_public = TRUE
          AND ac.verification_status = 'verified' AND cat.code = ?
      )`);
      params.push(category);
    }
    if (year) {
      conditions.push(`EXISTS (
        SELECT 1 FROM achievements ay
        WHERE ay.student_user_id = sp.user_id AND ay.is_active = TRUE AND ay.is_public = TRUE
          AND ay.verification_status = 'verified' AND ay.achievement_year = ?
      )`);
      params.push(year);
    }

    const whereClause = conditions.join(' AND ');

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE ${whereClause}`,
      params
    );
    const totalItems = Number(countRows[0].total) || 0;
    const totalPages = Math.max(1, Math.ceil(totalItems / perPage));

    const [portfolios] = await pool.query(
      `SELECT sp.public_id, sp.full_name, prog.name AS program_name,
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
       GROUP BY sp.user_id, sp.public_id, sp.full_name, prog.name
       ORDER BY sp.full_name ${sort}
       LIMIT ? OFFSET ?`,
      [...params, perPage, offset]
    );

    const [years] = await pool.query(
      `SELECT DISTINCT achievement_year AS year
       FROM achievements
       WHERE is_active = TRUE AND is_public = TRUE AND verification_status = 'verified'
       ORDER BY achievement_year DESC`
    );

    return res.render('home', {
      title: 'Beranda Publik',
      programs,
      categories,
      years,
      portfolios,
      totalVerifiedSystem,
      studentSummary,
      filters: { q, program, category, year, sort: req.query.sort || 'az' },
      pagination: { page, totalPages, totalItems }
    });
  } catch (err) {
    console.error('Home page error:', err.message);
    return res.status(500).send('Terjadi kesalahan saat memuat beranda.');
  }
});

// Mount router Anggota 1
app.use(authRoutes);
app.use(profileRoutes);
app.use(languageRoutes);

// Mount router Anggota 2 (koordinasikan dengan Anggota 1 saat integrasi)
app.use(achievementsRoutes);
app.use(organizationsRoutes);
app.use(trainingsRoutes);
app.use(achievementSearchRoutes);

module.exports = app;