const express = require('express');
const requireAuth = require('../../middleware/require-auth');
const requireRole = require('../../middleware/require-role');
const controller = require('./admin-dashboard.controller');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));
router.get('/admin/dashboard', controller.index);

module.exports = router;
