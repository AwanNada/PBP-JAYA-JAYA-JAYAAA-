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

// Mount router Anggota 3 (koordinasikan dengan Anggota 1 saat integrasi)
const adminDashboardRoutes = require('./modules/admin-dashboard/admin-dashboard.routes');
const adminMasterDataRoutes = require('./modules/admin-master-data/admin-master-data.routes');
const adminVerificationRoutes = require('./modules/admin-verification/admin-verification.routes');
const notificationsRoutes = require('./modules/notifications/notifications.routes');
const portfoliosRoutes = require('./modules/portfolios/portfolios.routes');
const portfoliosController = require('./modules/portfolios/portfolios.controller');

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

// Rute Beranda Publik — Opsi 2: didelegasikan ke modul portfolios Anggota 3
// (koordinasikan dengan Anggota 1 saat integrasi; tampilan tetap memakai views/home.ejs)
app.get('/', portfoliosController.showHome);

// Mount router Anggota 1
app.use(authRoutes);
app.use(profileRoutes);
app.use(languageRoutes);

// Mount router Anggota 2
app.use(achievementsRoutes);
app.use(organizationsRoutes);
app.use(trainingsRoutes);
app.use(achievementSearchRoutes);

// Mount router Anggota 3
app.use(adminDashboardRoutes);
app.use(adminMasterDataRoutes);
app.use(adminVerificationRoutes);
app.use(notificationsRoutes);
app.use(portfoliosRoutes);

module.exports = app;