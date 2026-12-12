const service = require('./admin-verification.service');

function adminId(req) {
  return req.user && req.user.id;
}

function renderError(error, res, next) {
  if (error.status) return res.status(error.status).render('admin/error', { message: error.message });
  return next(error);
}

async function list(req, res, next) {
  const allowed = new Set(['pending', 'verified', 'rejected']);
  const status = req.query.status || 'pending';
  if (!allowed.has(status)) return res.status(400).render('admin/error', { message: 'Status tidak valid.' });
  try {
    const result = await service.listAchievements(status, req.query.page);
    return res.render('admin/achievements/index', result);
  } catch (error) {
    return next(error);
  }
}

async function detail(req, res, next) {
  try {
    const achievement = await service.getAchievementDetails(req.params.achievementId);
    return res.render('admin/achievements/show', { achievement, updated: req.query.updated || '' });
  } catch (error) {
    return renderError(error, res, next);
  }
}

async function serveEvidence(req, res, next) {
  const pool = require('../../config/database');
  const path = require('node:path');
  try {
    const achievementId = service.positiveId(req.params.achievementId, 'Prestasi');
    const documentId = service.positiveId(req.params.documentId, 'Dokumen');
    const [[document]] = await pool.execute(
      `SELECT d.storage_path, d.mime_type, d.file_size_bytes
         FROM achievement_documents d
         JOIN achievements a ON a.id = d.achievement_id
        WHERE d.id = ? AND d.achievement_id = ? AND d.is_active = TRUE AND a.is_active = TRUE
        LIMIT 1`,
      [documentId, achievementId],
    );
    if (!document) return res.sendStatus(404);
    const root = path.resolve(process.cwd(), 'storage', 'uploads');
    const file = path.resolve(process.cwd(), document.storage_path);
    const relative = path.relative(root, file);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return res.sendStatus(404);
    if (!(await service.isEvidenceValid(document))) return res.sendStatus(404);
    res.set('Cache-Control', 'private, no-store');
    res.type(document.mime_type);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'attachment');
    return res.sendFile(file);
  } catch (error) {
    if (error.status) return res.status(error.status).render('admin/error', { message: error.message });
    return next(error);
  }
}

async function verify(req, res, next) {
  try {
    await service.reviewPendingAchievement(req.params.achievementId, adminId(req), 'verified');
    return res.redirect(`/admin/achievements/${encodeURIComponent(req.params.achievementId)}?updated=verified`);
  } catch (error) {
    return renderError(error, res, next);
  }
}

async function reject(req, res, next) {
  try {
    await service.reviewPendingAchievement(req.params.achievementId, adminId(req), 'rejected', req.body.reason);
    return res.redirect(`/admin/achievements/${encodeURIComponent(req.params.achievementId)}?updated=rejected`);
  } catch (error) {
    return renderError(error, res, next);
  }
}

async function editForm(req, res, next) {
  try {
    const [achievement, options] = await Promise.all([
      service.getAchievementDetails(req.params.achievementId),
      service.getCorrectionOptions(),
    ]);
    if (!options.categories.some((item) => Number(item.id) === Number(achievement.category_id))) {
      options.categories.push({ id: achievement.category_id, name_id: achievement.category_name, code: achievement.category_code });
    }
    if (achievement.competition_level_id && !options.levels.some((item) => Number(item.id) === Number(achievement.competition_level_id))) {
      options.levels.push({ id: achievement.competition_level_id, name_id: achievement.competition_level_name });
    }
    return res.render('admin/achievements/edit', { achievement, ...options });
  } catch (error) {
    return renderError(error, res, next);
  }
}

async function update(req, res, next) {
  try {
    await service.saveCorrection(req.params.achievementId, adminId(req), req.body);
    return res.redirect(`/admin/achievements/${encodeURIComponent(req.params.achievementId)}?updated=correction`);
  } catch (error) {
    return renderError(error, res, next);
  }
}

module.exports = { list, detail, serveEvidence, verify, reject, editForm, update };
