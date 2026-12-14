const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./admin-verification.controller');

const router = express.Router();

router.get('/admin/achievements', requireRole('admin'), controller.listQueue);
router.get('/admin/achievements/:achievementId', requireRole('admin'), controller.showDetail);
router.get(
  '/admin/achievements/:achievementId/documents/:documentId',
  requireRole('admin'),
  controller.serveDocument
);
router.post('/admin/achievements/:achievementId/verify', requireRole('admin'), controller.verifyAchievement);
router.post('/admin/achievements/:achievementId/reject', requireRole('admin'), controller.rejectAchievement);
router.get('/admin/achievements/:achievementId/edit', requireRole('admin'), controller.showEditForm);
router.post('/admin/achievements/:achievementId/update', requireRole('admin'), controller.updateAchievement);

module.exports = router;
