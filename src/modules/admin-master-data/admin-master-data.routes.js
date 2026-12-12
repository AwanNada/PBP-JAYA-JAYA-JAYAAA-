const express = require('express');
const requireAuth = require('../../middleware/require-auth');
const requireRole = require('../../middleware/require-role');
const controllers = require('./admin-master-data.controller');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/admin/master/study-programs', controllers.studyPrograms.list);
router.post('/admin/master/study-programs', controllers.studyPrograms.create);
router.post('/admin/master/study-programs/:programId/update', controllers.studyPrograms.update);
router.post('/admin/master/study-programs/:programId/deactivate', controllers.studyPrograms.deactivate);

router.get('/admin/master/achievement-categories', controllers.achievementCategories.list);
router.post('/admin/master/achievement-categories', controllers.achievementCategories.create);
router.post('/admin/master/achievement-categories/:categoryId/update', controllers.achievementCategories.update);
router.post('/admin/master/achievement-categories/:categoryId/deactivate', controllers.achievementCategories.deactivate);

router.get('/admin/master/competition-levels', controllers.competitionLevels.list);
router.post('/admin/master/competition-levels', controllers.competitionLevels.create);
router.post('/admin/master/competition-levels/:levelId/update', controllers.competitionLevels.update);
router.post('/admin/master/competition-levels/:levelId/deactivate', controllers.competitionLevels.deactivate);

module.exports = router;
