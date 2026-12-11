const express = require('express');
const requireRole = require('../../middleware/require-role');
const controller = require('./admin-master-data.controller');

const router = express.Router();

// Study Programs
router.get('/admin/master/study-programs', requireRole('admin'), controller.listStudyPrograms);
router.post('/admin/master/study-programs', requireRole('admin'), controller.createStudyProgram);
router.post('/admin/master/study-programs/:programId/update', requireRole('admin'), controller.updateStudyProgram);
router.post('/admin/master/study-programs/:programId/deactivate', requireRole('admin'), controller.deactivateStudyProgram);

// Achievement Categories
router.get('/admin/master/achievement-categories', requireRole('admin'), controller.listAchievementCategories);
router.post('/admin/master/achievement-categories', requireRole('admin'), controller.createAchievementCategory);
router.post('/admin/master/achievement-categories/:categoryId/update', requireRole('admin'), controller.updateAchievementCategory);
router.post('/admin/master/achievement-categories/:categoryId/deactivate', requireRole('admin'), controller.deactivateAchievementCategory);

// Competition Levels
router.get('/admin/master/competition-levels', requireRole('admin'), controller.listCompetitionLevels);
router.post('/admin/master/competition-levels', requireRole('admin'), controller.createCompetitionLevel);
router.post('/admin/master/competition-levels/:levelId/update', requireRole('admin'), controller.updateCompetitionLevel);
router.post('/admin/master/competition-levels/:levelId/deactivate', requireRole('admin'), controller.deactivateCompetitionLevel);

module.exports = router;
