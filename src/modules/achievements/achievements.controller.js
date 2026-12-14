const fs = require('fs');
const path = require('path');
const defaultPool = require('../../config/database');
const { UPLOAD_DIR } = require('../../middleware/upload');
const { setFlash } = require('../../shared/i18n');

const PER_PAGE = 10;
const ALLOWED_EVIDENCE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png'
]);
const MAX_EVIDENCE_BYTES = 5242880; // 5 MiB per PLAN.md & schema.sql

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

function parsePage(raw) {
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function isValidIsoDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function resolveSafeUploadPath(storagePath, uploadDir) {
  if (!storagePath || typeof storagePath !== 'string') {
    return null;
  }
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..')) {
    return null;
  }
  const resolvedDir = path.resolve(uploadDir);
  if (path.isAbsolute(trimmed)) {
    const resolvedInput = path.resolve(trimmed);
    return resolvedInput.startsWith(resolvedDir + path.sep) ? resolvedInput : null;
  }
  const filename = path.basename(trimmed);
  if (!filename || filename === '.' || filename === '..') {
    return null;
  }
  const candidate = path.resolve(resolvedDir, filename);
  return candidate.startsWith(resolvedDir + path.sep) ? candidate : null;
}

function sanitizeDownloadFilename(name) {
  const clean = String(name || 'evidence')
    .replace(/[\r\n"\\/:*?<>|]/g, '_')
    .trim();
  return clean || 'evidence';
}

function cleanupUploadedFile(file) {
  if (file && file.path && fs.existsSync(file.path)) {
    try {
      fs.unlinkSync(file.path);
    } catch (_err) {
      // ignore cleanup error
    }
  }
}

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
}

/**
 * Factory for student achievements controller handlers with injectable pool and upload directory.
 */
function createAchievementsController(pool = defaultPool, uploadDir = UPLOAD_DIR) {
  async function validateAchievementPayload(body, res, existing = null) {
    const title = (body.title || '').trim();
    const organizer = (body.organizer || '').trim();
    const description = (body.description || '').trim() || null;
    const rankOrAward = (body.rank_or_award || '').trim() || null;
    const yearNum = parsePositiveInt(body.achievement_year);
    const rawEventDate = (body.event_date || '').trim();
    const categoryId = parsePositiveInt(body.category_id);
    const rawLevelId = (body.competition_level_id || '').trim();
    const isPublic = body.is_public === '1' || body.is_public === 'true' || body.is_public === true;

    if (!title || title.length > 200) {
      return {
        error: msg(
          res,
          'Judul prestasi wajib diisi (maksimal 200 karakter).',
          'Achievement title is required (max 200 characters).'
        )
      };
    }

    if (!organizer || organizer.length > 150) {
      return {
        error: msg(
          res,
          'Penyelenggara wajib diisi (maksimal 150 karakter).',
          'Organizer is required (max 150 characters).'
        )
      };
    }

    if (rankOrAward && rankOrAward.length > 120) {
      return {
        error: msg(
          res,
          'Peringkat atau penghargaan maksimal 120 karakter.',
          'Rank or award must be at most 120 characters.'
        )
      };
    }

    if (!yearNum || yearNum < 1990 || yearNum > 2100) {
      return {
        error: msg(
          res,
          'Tahun prestasi harus berupa 4 digit angka yang valid (1990–2100).',
          'Achievement year must be a valid 4-digit year (1990–2100).'
        )
      };
    }

    let eventDate = null;
    if (rawEventDate) {
      if (!isValidIsoDate(rawEventDate)) {
        return {
          error: msg(res, 'Format tanggal kegiatan tidak valid.', 'Invalid event date format.')
        };
      }
      if (Number(rawEventDate.slice(0, 4)) !== yearNum) {
        return {
          error: msg(
            res,
            'Tahun pada tanggal kegiatan harus sama dengan tahun prestasi.',
            'Event date year must match the achievement year.'
          )
        };
      }
      eventDate = rawEventDate;
    }

    if (!categoryId) {
      return {
        error: msg(res, 'Kategori prestasi wajib dipilih.', 'Achievement category is required.')
      };
    }

    const catQuery = existing
      ? 'SELECT id, code FROM achievement_categories WHERE id = ? AND (is_active = TRUE OR id = ?) LIMIT 1'
      : 'SELECT id, code FROM achievement_categories WHERE id = ? AND is_active = TRUE LIMIT 1';
    const catParams = existing ? [categoryId, existing.category_id] : [categoryId];
    const [catRows] = await pool.query(catQuery, catParams);
    if (catRows.length === 0) {
      return {
        error: msg(
          res,
          'Kategori prestasi tidak valid atau sudah dinonaktifkan.',
          'Invalid or inactive achievement category.'
        )
      };
    }

    const selectedCategory = catRows[0];
    let competitionLevelId = null;

    if (selectedCategory.code === 'competition') {
      const levelId = parsePositiveInt(rawLevelId);
      if (!levelId) {
        return {
          error: msg(
            res,
            'Tingkat kompetisi wajib dipilih untuk kategori Kompetisi.',
            'Competition level is required for the Competition category.'
          )
        };
      }
      const lvlQuery = existing
        ? 'SELECT id FROM competition_levels WHERE id = ? AND (is_active = TRUE OR id = ?) LIMIT 1'
        : 'SELECT id FROM competition_levels WHERE id = ? AND is_active = TRUE LIMIT 1';
      const lvlParams = existing
        ? [levelId, existing.competition_level_id || 0]
        : [levelId];
      const [lvlRows] = await pool.query(lvlQuery, lvlParams);
      if (lvlRows.length === 0) {
        return {
          error: msg(
            res,
            'Tingkat kompetisi tidak valid atau sudah dinonaktifkan.',
            'Invalid or inactive competition level.'
          )
        };
      }
      competitionLevelId = levelId;
    } else if (rawLevelId) {
      return {
        error: msg(
          res,
          'Tingkat kompetisi hanya boleh diisi untuk kategori Kompetisi.',
          'Competition level must be empty unless the category is Competition.'
        )
      };
    }

    return {
      data: {
        title,
        description,
        categoryId,
        competitionLevelId,
        organizer,
        achievementYear: yearNum,
        eventDate,
        rankOrAward,
        isPublic
      }
    };
  }

  async function listAchievements(req, res) {
    const userId = req.session.user.id;
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM achievements WHERE student_user_id = ? AND is_active = TRUE',
        [userId]
      );
      const totalItems = Number(countRows[0]?.total) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT a.id, a.title, a.organizer, a.achievement_year, a.event_date,
                a.rank_or_award, a.verification_status, a.rejection_reason,
                a.is_public, a.updated_at,
                cat.code AS category_code,
                cat.name_id AS category_name_id,
                cat.name_en AS category_name_en,
                cl.name_id AS level_name_id,
                cl.name_en AS level_name_en,
                COUNT(ad.id) AS active_doc_count
         FROM achievements a
         JOIN achievement_categories cat ON cat.id = a.category_id
         LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
         LEFT JOIN achievement_documents ad
           ON ad.achievement_id = a.id
           AND ad.is_active = TRUE
         WHERE a.student_user_id = ? AND a.is_active = TRUE
         GROUP BY a.id, a.title, a.organizer, a.achievement_year, a.event_date,
                  a.rank_or_award, a.verification_status, a.rejection_reason,
                  a.is_public, a.updated_at, cat.code, cat.name_id, cat.name_en,
                  cl.name_id, cl.name_en
         ORDER BY a.achievement_year DESC, a.updated_at DESC, a.id DESC
         LIMIT ? OFFSET ?`,
        [userId, PER_PAGE, offset]
      );

      // Load active documents for displayed items so students can download evidence even when verified
      const docsByAchievement = {};
      if (items.length > 0) {
        const ids = items.map((item) => item.id);
        const placeholders = ids.map(() => '?').join(', ');
        const [docRows] = await pool.query(
          `SELECT id, achievement_id, original_filename, mime_type, file_size_bytes
           FROM achievement_documents
           WHERE achievement_id IN (${placeholders}) AND is_active = TRUE
           ORDER BY id ASC`,
          ids
        );
        for (const doc of docRows) {
          if (!docsByAchievement[doc.achievement_id]) {
            docsByAchievement[doc.achievement_id] = [];
          }
          docsByAchievement[doc.achievement_id].push(doc);
        }
      }

      return res.render('achievements/index', {
        title: msg(res, 'Prestasi Saya', 'My Achievements'),
        items,
        docsByAchievement,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('List achievements error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat daftar prestasi.', 'Failed to load achievements.')
      );
    }
  }

  async function showNewForm(req, res) {
    try {
      const [categories] = await pool.query(
        'SELECT id, code, name_id, name_en FROM achievement_categories WHERE is_active = TRUE ORDER BY id ASC'
      );
      const [competitionLevels] = await pool.query(
        'SELECT id, code, name_id, name_en FROM competition_levels WHERE is_active = TRUE ORDER BY id ASC'
      );

      return res.render('achievements/new', {
        title: msg(res, 'Tambah Prestasi', 'Add Achievement'),
        categories,
        competitionLevels,
        formData: {}
      });
    } catch (err) {
      console.error('Show new achievement form error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat form tambah prestasi.', 'Failed to load new achievement form.')
      );
    }
  }

  async function createAchievement(req, res) {
    const userId = req.session.user.id;

    try {
      const { data, error } = await validateAchievementPayload(req.body, res, null);
      if (error) {
        setFlash(req, 'danger', error);
        return res.redirect('/me/achievements/new');
      }

      const [result] = await pool.query(
        `INSERT INTO achievements
           (student_user_id, title, description, category_id, competition_level_id,
            organizer, achievement_year, event_date, rank_or_award,
            verification_status, is_public, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, TRUE)`,
        [
          userId,
          data.title,
          data.description,
          data.categoryId,
          data.competitionLevelId,
          data.organizer,
          data.achievementYear,
          data.eventDate,
          data.rankOrAward,
          data.isPublic
        ]
      );

      setFlash(
        req,
        'success',
        msg(
          res,
          'Prestasi berhasil ditambahkan. Silakan unggah dokumen bukti agar dapat diverifikasi admin.',
          'Achievement created. Please upload supporting evidence so an administrator can verify it.'
        )
      );
      return res.redirect(`/me/achievements/${result.insertId}/edit`);
    } catch (err) {
      console.error('Create achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menyimpan prestasi.', 'Failed to create achievement.')
      );
    }
  }

  async function showEditForm(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, student_user_id, title, description, category_id, competition_level_id,
                organizer, achievement_year, event_date, rank_or_award,
                verification_status, rejection_reason, is_public, is_active
         FROM achievements
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE
         LIMIT 1`,
        [achievementId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Prestasi tidak ditemukan.', 'Achievement not found.')
        );
      }

      const achievement = rows[0];
      if (achievement.verification_status === 'verified') {
        return res.status(403).send(
          msg(
            res,
            'Prestasi yang sudah terverifikasi tidak dapat diubah oleh mahasiswa.',
            'Verified achievements cannot be edited by students.'
          )
        );
      }

      const [categories] = await pool.query(
        'SELECT id, code, name_id, name_en FROM achievement_categories WHERE is_active = TRUE OR id = ? ORDER BY id ASC',
        [achievement.category_id]
      );
      const [competitionLevels] = await pool.query(
        'SELECT id, code, name_id, name_en FROM competition_levels WHERE is_active = TRUE OR id = ? ORDER BY id ASC',
        [achievement.competition_level_id || 0]
      );
      const [documents] = await pool.query(
        `SELECT id, original_filename, mime_type, file_size_bytes, created_at
         FROM achievement_documents
         WHERE achievement_id = ? AND is_active = TRUE
         ORDER BY id ASC`,
        [achievementId]
      );

      return res.render('achievements/edit', {
        title: msg(res, 'Edit Prestasi & Bukti', 'Edit Achievement & Evidence'),
        achievement,
        categories,
        competitionLevels,
        documents
      });
    } catch (err) {
      console.error('Show edit achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat form edit prestasi.', 'Failed to load achievement edit form.')
      );
    }
  }

  async function updateAchievement(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, category_id, competition_level_id, verification_status
         FROM achievements
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE
         LIMIT 1`,
        [achievementId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Prestasi tidak ditemukan.', 'Achievement not found.')
        );
      }

      const existing = rows[0];
      if (existing.verification_status === 'verified') {
        return res.status(403).send(
          msg(
            res,
            'Prestasi yang sudah terverifikasi tidak dapat diubah oleh mahasiswa.',
            'Verified achievements cannot be edited by students.'
          )
        );
      }

      const { data, error } = await validateAchievementPayload(req.body, res, existing);
      if (error) {
        setFlash(req, 'danger', error);
        return res.redirect(`/me/achievements/${achievementId}/edit`);
      }

      // Resubmitting a rejected achievement returns it to `pending` and clears reviewer metadata
      await pool.query(
        `UPDATE achievements
         SET title = ?, description = ?, category_id = ?, competition_level_id = ?,
             organizer = ?, achievement_year = ?, event_date = ?, rank_or_award = ?,
             is_public = ?, verification_status = 'pending',
             reviewed_by = NULL, reviewed_at = NULL, rejection_reason = NULL
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE`,
        [
          data.title,
          data.description,
          data.categoryId,
          data.competitionLevelId,
          data.organizer,
          data.achievementYear,
          data.eventDate,
          data.rankOrAward,
          data.isPublic,
          achievementId,
          userId
        ]
      );

      const wasRejected = existing.verification_status === 'rejected';
      setFlash(
        req,
        'success',
        wasRejected
          ? msg(
              res,
              'Prestasi berhasil diperbarui dan diajukan ulang untuk verifikasi admin.',
              'Achievement updated and resubmitted for administrator verification.'
            )
          : msg(res, 'Prestasi berhasil diperbarui.', 'Achievement updated successfully.')
      );
      return res.redirect('/me/achievements');
    } catch (err) {
      console.error('Update achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memperbarui prestasi.', 'Failed to update achievement.')
      );
    }
  }

  async function deactivateAchievement(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM achievements WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [achievementId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Prestasi tidak ditemukan.', 'Achievement not found.')
        );
      }

      await pool.query(
        'UPDATE achievements SET is_active = FALSE WHERE id = ? AND student_user_id = ? AND is_active = TRUE',
        [achievementId, userId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Prestasi berhasil dinonaktifkan.', 'Achievement deactivated successfully.')
      );
      return res.redirect('/me/achievements');
    } catch (err) {
      console.error('Deactivate achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan prestasi.', 'Failed to deactivate achievement.')
      );
    }
  }

  async function uploadDocument(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      cleanupUploadedFile(req.file);
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    const editPath = `/me/achievements/${achievementId}/edit`;

    if (req.fileValidationError) {
      cleanupUploadedFile(req.file);
      setFlash(req, 'danger', req.fileValidationError);
      return res.redirect(editPath);
    }

    if (!req.file) {
      setFlash(
        req,
        'danger',
        msg(
          res,
          'Pilih file bukti terlebih dahulu (PDF, JPG, atau PNG maksimal 5 MB).',
          'Please select an evidence file first (PDF, JPG, or PNG, max 5 MB).'
        )
      );
      return res.redirect(editPath);
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, verification_status
         FROM achievements
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE
         LIMIT 1`,
        [achievementId, userId]
      );

      if (rows.length === 0) {
        cleanupUploadedFile(req.file);
        return res.status(404).send(
          msg(res, 'Prestasi tidak ditemukan.', 'Achievement not found.')
        );
      }

      if (rows[0].verification_status === 'verified') {
        cleanupUploadedFile(req.file);
        return res.status(403).send(
          msg(
            res,
            'Bukti tidak dapat ditambahkan ke prestasi yang sudah terverifikasi.',
            'Evidence cannot be added to a verified achievement.'
          )
        );
      }

      const detectedMime = req.file.detectedMime;
      const fileSize = Number(req.file.size) || 0;
      if (
        !ALLOWED_EVIDENCE_MIMES.has(detectedMime) ||
        fileSize < 1 ||
        fileSize > MAX_EVIDENCE_BYTES
      ) {
        cleanupUploadedFile(req.file);
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Format atau ukuran file tidak valid (wajib PDF/JPG/PNG, 1 byte–5 MB).',
            'Invalid file format or size (must be PDF/JPG/PNG, 1 byte–5 MB).'
          )
        );
        return res.redirect(editPath);
      }

      const storedFilename = path.basename(req.file.path);
      const originalName = String(req.file.originalname || storedFilename).slice(0, 255);

      await pool.query(
        `INSERT INTO achievement_documents
           (achievement_id, original_filename, storage_path, mime_type, file_size_bytes, is_active)
         VALUES (?, ?, ?, ?, ?, TRUE)`,
        [achievementId, originalName, storedFilename, detectedMime, fileSize]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Dokumen bukti berhasil diunggah.', 'Evidence document uploaded successfully.')
      );
      return res.redirect(editPath);
    } catch (err) {
      cleanupUploadedFile(req.file);
      console.error('Upload achievement document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal mengunggah dokumen bukti.', 'Failed to upload evidence document.')
      );
    }
  }

  async function serveDocument(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    const documentId = parsePositiveInt(req.params.documentId);
    if (!achievementId || !documentId) {
      return res.status(400).send(
        msg(res, 'Parameter dokumen tidak valid.', 'Invalid document parameters.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT d.id, d.original_filename, d.storage_path, d.mime_type
         FROM achievement_documents d
         JOIN achievements a ON a.id = d.achievement_id
         WHERE d.id = ?
           AND d.achievement_id = ?
           AND a.student_user_id = ?
           AND a.is_active = TRUE
           AND d.is_active = TRUE
         LIMIT 1`,
        [documentId, achievementId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Dokumen bukti tidak ditemukan.', 'Evidence document not found.')
        );
      }

      const doc = rows[0];
      const absPath = resolveSafeUploadPath(doc.storage_path, uploadDir);
      if (!absPath || !fs.existsSync(absPath)) {
        return res.status(404).send(
          msg(res, 'File bukti tidak ditemukan di penyimpanan.', 'Evidence file missing from storage.')
        );
      }

      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${sanitizeDownloadFilename(doc.original_filename)}"`
      );
      return res.sendFile(absPath);
    } catch (err) {
      console.error('Serve achievement document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal membuka dokumen bukti.', 'Failed to open evidence document.')
      );
    }
  }

  async function deactivateDocument(req, res) {
    const userId = req.session.user.id;
    const achievementId = parsePositiveInt(req.params.achievementId);
    const documentId = parsePositiveInt(req.params.documentId);
    if (!achievementId || !documentId) {
      return res.status(400).send(
        msg(res, 'Parameter dokumen tidak valid.', 'Invalid document parameters.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT d.id, a.verification_status
         FROM achievement_documents d
         JOIN achievements a ON a.id = d.achievement_id
         WHERE d.id = ?
           AND d.achievement_id = ?
           AND a.student_user_id = ?
           AND a.is_active = TRUE
           AND d.is_active = TRUE
         LIMIT 1`,
        [documentId, achievementId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Dokumen bukti tidak ditemukan.', 'Evidence document not found.')
        );
      }

      if (rows[0].verification_status === 'verified') {
        return res.status(403).send(
          msg(
            res,
            'Bukti pada prestasi terverifikasi tidak dapat dinonaktifkan.',
            'Evidence on a verified achievement cannot be deactivated.'
          )
        );
      }

      await pool.query(
        'UPDATE achievement_documents SET is_active = FALSE WHERE id = ? AND achievement_id = ? AND is_active = TRUE',
        [documentId, achievementId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Dokumen bukti berhasil dinonaktifkan.', 'Evidence document deactivated.')
      );
      return res.redirect(`/me/achievements/${achievementId}/edit`);
    } catch (err) {
      console.error('Deactivate achievement document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan dokumen bukti.', 'Failed to deactivate evidence document.')
      );
    }
  }

  return {
    listAchievements,
    showNewForm,
    createAchievement,
    showEditForm,
    updateAchievement,
    deactivateAchievement,
    uploadDocument,
    serveDocument,
    deactivateDocument
  };
}

const defaultController = createAchievementsController();

module.exports = {
  ...defaultController,
  createAchievementsController,
  PER_PAGE,
  parsePositiveInt,
  resolveSafeUploadPath
};
