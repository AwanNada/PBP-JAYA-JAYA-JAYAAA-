const express = require('express');
const controller = require('./profile.controller');
const requireRole = require('../../middleware/require-role');
const csrfProtection = require('../../middleware/csrf');
const { uploadProfilePhoto } = require('../../middleware/upload');

const router = express.Router();

router.get('/me/profile', requireRole('mahasiswa'), controller.showProfile);
router.get('/me/profile/edit', requireRole('mahasiswa'), controller.showEditProfile);
router.post('/me/profile', requireRole('mahasiswa'), controller.updateProfile);

router.get('/me/profile/photo', requireRole('mahasiswa'), controller.serveOwnPhoto);
router.post(
  '/me/profile/photo',
  requireRole('mahasiswa'),
  uploadProfilePhoto('profile_photo'),
  csrfProtection,
  controller.uploadPhoto
);
router.post('/me/profile/photo/remove', requireRole('mahasiswa'), controller.removePhoto);

module.exports = router;