const fs = require('fs');
const express = require('express');
const requireRole = require('../../middleware/require-role');
const csrfProtection = require('../../middleware/csrf');
const { uploadEvidenceDocument } = require('../../middleware/upload');
const controller = require('./achievements.controller');

const router = express.Router();

function cleanupUploadOnCsrfReject(req, res, next) {
  res.once('finish', () => {
    if (res.statusCode === 403 && req.file && req.file.path && fs.existsSync(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch (_err) {
        // ignore cleanup error
      }
    }
  });
  return next();
}

router.get('/me/achievements', requireRole('mahasiswa'), controller.listAchievements);
router.get('/me/achievements/new', requireRole('mahasiswa'), controller.showNewForm);
router.post('/me/achievements', requireRole('mahasiswa'), controller.createAchievement);
router.get('/me/achievements/:achievementId/edit', requireRole('mahasiswa'), controller.showEditForm);
router.post('/me/achievements/:achievementId/update', requireRole('mahasiswa'), controller.updateAchievement);
router.post('/me/achievements/:achievementId/deactivate', requireRole('mahasiswa'), controller.deactivateAchievement);

router.post(
  '/me/achievements/:achievementId/documents',
  requireRole('mahasiswa'),
  uploadEvidenceDocument('evidence_file'),
  cleanupUploadOnCsrfReject,
  csrfProtection,
  controller.uploadDocument
);
router.get(
  '/me/achievements/:achievementId/documents/:documentId',
  requireRole('mahasiswa'),
  controller.serveDocument
);
router.post(
  '/me/achievements/:achievementId/documents/:documentId/deactivate',
  requireRole('mahasiswa'),
  controller.deactivateDocument
);

module.exports = router;
