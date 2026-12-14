const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./admin-dashboard.controller');

const router = express.Router();

router.get('/admin/dashboard', requireRole('admin'), controller.showDashboard);

module.exports = router;
