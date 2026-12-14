const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./achievement-search.controller');

const router = express.Router();

router.post('/admin/achievement-search', requireRole('admin'), controller.searchAchievements);

module.exports = router;
