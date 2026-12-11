const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./notifications.controller');

const router = express.Router();

router.get('/me/notifications', requireRole('mahasiswa'), controller.listNotifications);
router.post('/me/notifications/read-all', requireRole('mahasiswa'), controller.markAllAsRead);
router.post('/me/notifications/:notificationId/read', requireRole('mahasiswa'), controller.markAsRead);

module.exports = router;
