const express = require('express');
const requireAuth = require('../../middleware/require-auth');
const requireRole = require('../../middleware/require-role');
const controller = require('./notifications.controller');

const router = express.Router();
router.use(requireAuth, requireRole('mahasiswa'));
router.get('/me/notifications', controller.list);
router.post('/me/notifications/:notificationId/read', controller.markRead);
router.post('/me/notifications/read-all', controller.markAllRead);

module.exports = router;
