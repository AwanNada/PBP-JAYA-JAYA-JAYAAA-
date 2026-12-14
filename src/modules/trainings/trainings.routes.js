const fs = require('fs');
const express = require('express');
const requireRole = require('../../middleware/require-role');
const csrfProtection = require('../../middleware/csrf');
const { uploadEvidenceDocument } = require('../../middleware/upload');
const controller = require('./trainings.controller');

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

router.get('/me/trainings', requireRole('mahasiswa'), controller.listTrainings);
router.get('/me/trainings/new', requireRole('mahasiswa'), controller.showNewForm);
router.post('/me/trainings', requireRole('mahasiswa'), controller.createTraining);
router.get('/me/trainings/:trainingId/edit', requireRole('mahasiswa'), controller.showEditForm);
router.post('/me/trainings/:trainingId/update', requireRole('mahasiswa'), controller.updateTraining);
router.post('/me/trainings/:trainingId/deactivate', requireRole('mahasiswa'), controller.deactivateTraining);

router.post(
  '/me/trainings/:trainingId/documents',
  requireRole('mahasiswa'),
  uploadEvidenceDocument('evidence_file'),
  cleanupUploadOnCsrfReject,
  csrfProtection,
  controller.uploadDocument
);
router.get(
  '/me/trainings/:trainingId/documents/:documentId',
  requireRole('mahasiswa'),
  controller.serveDocument
);
router.post(
  '/me/trainings/:trainingId/documents/:documentId/deactivate',
  requireRole('mahasiswa'),
  controller.deactivateDocument
);

module.exports = router;
