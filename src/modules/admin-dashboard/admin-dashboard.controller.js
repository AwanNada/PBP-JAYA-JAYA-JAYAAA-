const pool = require('../../config/database');

async function index(req, res, next) {
  try {
    const [[studentCount]] = await pool.execute(
      `SELECT COUNT(*) AS total
         FROM users
        WHERE role = 'mahasiswa' AND account_status = 'active'`,
    );
    const [[achievementCount]] = await pool.execute(
      'SELECT COUNT(*) AS total FROM achievements WHERE is_active = TRUE',
    );
    const [categoryCounts] = await pool.execute(
      `SELECT c.id, c.name_id, c.name_en, c.code, COUNT(a.id) AS total
         FROM achievement_categories c
         LEFT JOIN achievements a ON a.category_id = c.id AND a.is_active = TRUE
        GROUP BY c.id, c.name_id, c.name_en, c.code
        ORDER BY c.name_id`,
    );
    return res.render('admin/dashboard', {
      studentCount: Number(studentCount.total),
      achievementCount: Number(achievementCount.total),
      categoryCounts: categoryCounts.map((row) => ({ ...row, total: Number(row.total) })),
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { index };
