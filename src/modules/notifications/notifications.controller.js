const pool = require('../../config/database');

function userId(req) {
  return Number(req.user && req.user.id);
}

function pageNumber(value) {
  const page = /^\d+$/.test(String(value || '')) ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 214748364) : 1;
}

async function list(req, res, next) {
  const ownerId = userId(req);
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) return res.sendStatus(401);
  const requestedPage = pageNumber(req.query.page);
  const limit = 10;
  try {
    const [[count]] = await pool.execute(
      `SELECT COUNT(*) AS total
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
        WHERE a.student_user_id = ?`,
      [ownerId],
    );
    const total = Number(count.total);
    const pageCount = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, pageCount);
    const offset = (page - 1) * limit;
    const [items] = await pool.execute(
      `SELECT n.id, n.achievement_title_snapshot, n.notification_type,
              n.read_at, DATE_FORMAT(n.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at_iso,
              n.created_at, a.id AS achievement_id
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
        WHERE a.student_user_id = ?
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ? OFFSET ?`,
      [ownerId, limit, offset],
    );
    return res.render('notifications/index', {
      items,
      page,
      pageCount,
      total,
      updated: req.query.updated === '1',
    });
  } catch (error) {
    return next(error);
  }
}

async function markRead(req, res, next) {
  const ownerId = userId(req);
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) return res.sendStatus(401);
  if (!/^\d+$/.test(String(req.params.notificationId || '')) || !Number.isSafeInteger(Number(req.params.notificationId)) || Number(req.params.notificationId) < 1) return res.sendStatus(404);
  try {
    const [result] = await pool.execute(
      `UPDATE notifications n
         JOIN achievements a ON a.id = n.achievement_id
          SET n.read_at = COALESCE(n.read_at, UTC_TIMESTAMP())
        WHERE n.id = ? AND a.student_user_id = ?`,
      [Number(req.params.notificationId), ownerId],
    );
    if (!result.affectedRows) {
      const [[owned]] = await pool.execute(
        `SELECT n.id FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
         WHERE n.id = ? AND a.student_user_id = ? LIMIT 1`,
        [Number(req.params.notificationId), ownerId],
      );
      if (!owned) return res.sendStatus(404);
    }
    return res.redirect('/me/notifications?updated=1');
  } catch (error) {
    return next(error);
  }
}

async function markAllRead(req, res, next) {
  const ownerId = userId(req);
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) return res.sendStatus(401);
  try {
    await pool.execute(
      `UPDATE notifications n
         JOIN achievements a ON a.id = n.achievement_id
          SET n.read_at = UTC_TIMESTAMP()
        WHERE a.student_user_id = ? AND n.read_at IS NULL`,
      [ownerId],
    );
    return res.redirect('/me/notifications?updated=1');
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, markRead, markAllRead };
