const defaultPool = require('../../config/database');
const { setFlash } = require('../../shared/i18n');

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
 * Factory for student notifications controller handlers with injectable database pool.
 */
function createNotificationsController(pool = defaultPool) {
  async function listNotifications(req, res) {
    const userId = req.session.user.id;
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [countRows] = await pool.query(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN n.read_at IS NULL THEN 1 ELSE 0 END), 0) AS unread_count
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
         WHERE a.student_user_id = ?`,
        [userId]
      );

      const totalItems = Number(countRows[0]?.total) || 0;
      const unreadCount = Number(countRows[0]?.unread_count) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT n.id, n.achievement_id, n.achievement_title_snapshot,
                n.notification_type, n.read_at, n.created_at,
                a.rejection_reason, a.verification_status, a.is_active
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
         WHERE a.student_user_id = ?
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT ? OFFSET ?`,
        [userId, PER_PAGE, offset]
      );

      return res.render('notifications/index', {
        title: msg(res, 'Notifikasi Verifikasi', 'Verification Notifications'),
        items,
        unreadCount,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('List notifications error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat notifikasi.', 'Failed to load notifications.')
      );
    }
  }

  async function markAsRead(req, res) {
    const userId = req.session.user.id;
    const notificationId = parsePositiveInt(req.params.notificationId);
    if (!notificationId) {
      return res.status(400).send(
        msg(res, 'ID notifikasi tidak valid.', 'Invalid notification ID.')
      );
    }

    try {
      const [ownedRows] = await pool.query(
        `SELECT n.id
         FROM notifications n
         JOIN achievements a ON a.id = n.achievement_id
         WHERE n.id = ? AND a.student_user_id = ?
         LIMIT 1`,
        [notificationId, userId]
      );

      if (ownedRows.length === 0) {
        return res.status(404).send(
          msg(res, 'Notifikasi tidak ditemukan.', 'Notification not found.')
        );
      }

      await pool.query(
        'UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND read_at IS NULL',
        [notificationId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Notifikasi ditandai sudah dibaca.', 'Notification marked as read.')
      );
      const returnPage = parsePositiveInt(req.body.page);
      return res.redirect(
        returnPage ? `/me/notifications?page=${returnPage}` : '/me/notifications'
      );
    } catch (err) {
      console.error('Mark notification read error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memperbarui status notifikasi.', 'Failed to update notification.')
      );
    }
  }

  async function markAllAsRead(req, res) {
    const userId = req.session.user.id;

    try {
      await pool.query(
        `UPDATE notifications n
         JOIN achievements a ON a.id = n.achievement_id
         SET n.read_at = UTC_TIMESTAMP()
         WHERE a.student_user_id = ? AND n.read_at IS NULL`,
        [userId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Semua notifikasi ditandai sudah dibaca.', 'All notifications marked as read.')
      );
      return res.redirect('/me/notifications');
    } catch (err) {
      console.error('Mark all notifications read error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menandai semua notifikasi.', 'Failed to mark all notifications as read.')
      );
    }
  }

  return {
    listNotifications,
    markAsRead,
    markAllAsRead
  };
}

const defaultController = createNotificationsController();

module.exports = {
  ...defaultController,
  createNotificationsController,
  PER_PAGE
};
