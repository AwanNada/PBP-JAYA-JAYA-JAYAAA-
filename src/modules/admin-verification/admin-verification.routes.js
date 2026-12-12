const express = require('express');
const requireAuth = require('../../middleware/require-auth');
const requireRole = require('../../middleware/require-role');
const controller = require('./admin-verification.controller');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/admin/achievements', controller.list);
router.get('/admin/achievements/:achievementId', controller.detail);
router.get('/admin/achievements/:achievementId/documents/:documentId', controller.serveEvidence);
router.post('/admin/achievements/:achievementId/verify', controller.verify);
router.post('/admin/achievements/:achievementId/reject', controller.reject);
router.get('/admin/achievements/:achievementId/edit', controller.editForm);
router.post('/admin/achievements/:achievementId/update', controller.update);

module.exports = router;
