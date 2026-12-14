const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./organizations.controller');

const router = express.Router();

router.get('/me/organizations', requireRole('mahasiswa'), controller.listOrganizations);
router.get('/me/organizations/new', requireRole('mahasiswa'), controller.showNewForm);
router.post('/me/organizations', requireRole('mahasiswa'), controller.createOrganization);
router.get('/me/organizations/:experienceId/edit', requireRole('mahasiswa'), controller.showEditForm);
router.post('/me/organizations/:experienceId/update', requireRole('mahasiswa'), controller.updateOrganization);
router.post('/me/organizations/:experienceId/deactivate', requireRole('mahasiswa'), controller.deactivateOrganization);

module.exports = router;
