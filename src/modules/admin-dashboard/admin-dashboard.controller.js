const defaultPool = require('../../config/database');

/**
 * Factory for admin dashboard controller handlers with injectable database pool.
 */
function createAdminDashboardController(pool = defaultPool) {
  /**
   * Render the administrator statistics dashboard (students & achievements by category).
   */
  async function showDashboard(req, res) {
    try {
      const [studentRows] = await pool.query(
        `SELECT
           COUNT(*) AS total_students,
           COALESCE(SUM(CASE WHEN u.account_status = 'active' THEN 1 ELSE 0 END), 0) AS active_students,
           COALESCE(SUM(CASE WHEN u.account_status = 'active' AND sp.portfolio_is_public = TRUE THEN 1 ELSE 0 END), 0) AS public_portfolios
         FROM users u
         JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.role = 'mahasiswa'`
      );

      const [achievementRows] = await pool.query(
        `SELECT
           COUNT(*) AS total_active,
           COALESCE(SUM(CASE WHEN verification_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
           COALESCE(SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END), 0) AS verified_count,
           COALESCE(SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_count
         FROM achievements
         WHERE is_active = TRUE`
      );

      const [categoryStats] = await pool.query(
        `SELECT
           c.id,
           c.code,
           c.name_id,
           c.name_en,
           c.is_active,
           COUNT(a.id) AS total_count,
           COALESCE(SUM(CASE WHEN a.verification_status = 'verified' THEN 1 ELSE 0 END), 0) AS verified_count,
           COALESCE(SUM(CASE WHEN a.verification_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
           COALESCE(SUM(CASE WHEN a.verification_status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_count
         FROM achievement_categories c
         LEFT JOIN achievements a
           ON a.category_id = c.id
           AND a.is_active = TRUE
         GROUP BY c.id, c.code, c.name_id, c.name_en, c.is_active
         ORDER BY c.id ASC`
      );

      const [programStats] = await pool.query(
        `SELECT
           spg.id,
           spg.name,
           spg.is_active,
           COUNT(u.id) AS student_count
         FROM study_programs spg
         LEFT JOIN student_profiles sp ON sp.study_program_id = spg.id
         LEFT JOIN users u
           ON u.id = sp.user_id
           AND u.role = 'mahasiswa'
           AND u.account_status = 'active'
         GROUP BY spg.id, spg.name, spg.is_active
         ORDER BY spg.name ASC`
      );

      const sRow = studentRows[0] || {};
      const aRow = achievementRows[0] || {};

      const studentStats = {
        totalStudents: Number(sRow.total_students) || 0,
        activeStudents: Number(sRow.active_students) || 0,
        publicPortfolios: Number(sRow.public_portfolios) || 0
      };

      const achievementStats = {
        totalActive: Number(aRow.total_active) || 0,
        pendingCount: Number(aRow.pending_count) || 0,
        verifiedCount: Number(aRow.verified_count) || 0,
        rejectedCount: Number(aRow.rejected_count) || 0
      };

      const isEn = res.locals.lang === 'en';
      return res.render('admin/dashboard', {
        title: isEn ? 'Admin Dashboard' : 'Dashboard Admin',
        studentStats,
        achievementStats,
        categoryStats,
        programStats
      });
    } catch (err) {
      console.error('Admin dashboard error:', err.message);
      return res.status(500).send(
        res.locals.lang === 'en'
          ? 'An error occurred while loading the admin dashboard.'
          : 'Terjadi kesalahan saat memuat dashboard admin.'
      );
    }
  }

  return { showDashboard };
}

const defaultController = createAdminDashboardController();

module.exports = {
  ...defaultController,
  createAdminDashboardController
};
