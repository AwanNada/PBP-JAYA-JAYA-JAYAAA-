const fs = require('fs');
const defaultPool = require('../../config/database');
const { UPLOAD_DIR } = require('../../middleware/upload');
const { setFlash } = require('../../shared/i18n');
const {
  resolveSafeUploadPath,
  isEvidenceFileValid,
  hasValidActiveEvidence,
  sanitizeDownloadFilename
} = require('./admin-verification.service');

const PER_PAGE = 10;
const VALID_STATUSES = ['pending', 'verified', 'rejected'];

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

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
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

/**
 * Factory for admin verification controller handlers with injectable pool and upload directory.
 */
function createAdminVerificationController(
  pool = defaultPool,
  uploadDir = UPLOAD_DIR
) {
  async function listQueue(req, res) {
    const rawStatus = (req.query.status || 'pending').trim();
    const status = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'pending';
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [statusCountRows] = await pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN verification_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
           COALESCE(SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END), 0) AS verified_count,
           COALESCE(SUM(CASE WHEN verification_status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_count
         FROM achievements
         WHERE is_active = TRUE`
      );
      const counts = {
        pending: Number(statusCountRows[0]?.pending_count) || 0,
        verified: Number(statusCountRows[0]?.verified_count) || 0,
        rejected: Number(statusCountRows[0]?.rejected_count) || 0
      };

      const totalItems = counts[status] || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT a.id, a.title, a.organizer, a.achievement_year, a.rank_or_award,
                a.verification_status, a.is_public, a.updated_at, a.created_at,
                sp.full_name AS student_name,
                prog.name AS program_name,
                cat.code AS category_code,
                cat.name_id AS category_name_id,
                cat.name_en AS category_name_en,
                COUNT(ad.id) AS active_doc_count
         FROM achievements a
         JOIN student_profiles sp ON sp.user_id = a.student_user_id
         JOIN study_programs prog ON prog.id = sp.study_program_id
         JOIN achievement_categories cat ON cat.id = a.category_id
         LEFT JOIN achievement_documents ad
           ON ad.achievement_id = a.id
           AND ad.is_active = TRUE
         WHERE a.is_active = TRUE AND a.verification_status = ?
         GROUP BY a.id, a.title, a.organizer, a.achievement_year, a.rank_or_award,
                  a.verification_status, a.is_public, a.updated_at, a.created_at,
                  sp.full_name, prog.name, cat.code, cat.name_id, cat.name_en
         ORDER BY a.updated_at DESC, a.id DESC
         LIMIT ? OFFSET ?`,
        [status, PER_PAGE, offset]
      );

      return res.render('admin/achievements-list', {
        title: msg(res, 'Verifikasi Prestasi', 'Verify Achievements'),
        status,
        counts,
        items,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('Admin verification queue error:', err.message);
      return res.status(500).send(
        msg(
          res,
          'Gagal memuat antrean verifikasi prestasi.',
          'Failed to load achievement review queue.'
        )
      );
    }
  }

  async function showDetail(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT a.id, a.student_user_id, a.title, a.description, a.category_id,
                a.competition_level_id, a.organizer, a.achievement_year, a.event_date,
                a.rank_or_award, a.verification_status, a.reviewed_by, a.reviewed_at,
                a.rejection_reason, a.is_public, a.is_active, a.created_at, a.updated_at,
                sp.full_name AS student_name, sp.nim AS student_nim, sp.public_id,
                prog.name AS program_name,
                cat.code AS category_code, cat.name_id AS category_name_id, cat.name_en AS category_name_en,
                cl.name_id AS level_name_id, cl.name_en AS level_name_en,
                rev.email AS reviewer_email
         FROM achievements a
         JOIN student_profiles sp ON sp.user_id = a.student_user_id
         JOIN study_programs prog ON prog.id = sp.study_program_id
         JOIN achievement_categories cat ON cat.id = a.category_id
         LEFT JOIN competition_levels cl ON cl.id = a.competition_level_id
         LEFT JOIN users rev ON rev.id = a.reviewed_by
         WHERE a.id = ?
         LIMIT 1`,
        [achievementId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data prestasi tidak ditemukan.', 'Achievement record not found.')
        );
      }

      const achievement = rows[0];
      const [rawDocs] = await pool.query(
        `SELECT id, achievement_id, original_filename, storage_path, mime_type,
                file_size_bytes, is_active, created_at
         FROM achievement_documents
         WHERE achievement_id = ? AND is_active = TRUE
         ORDER BY id ASC`,
        [achievementId]
      );

      const documents = rawDocs.map((doc) => ({
        ...doc,
        fileValid: isEvidenceFileValid(doc, uploadDir)
      }));

      const canVerify =
        Boolean(achievement.is_active) && documents.some((d) => d.fileValid);

      return res.render('admin/achievement-detail', {
        title: msg(res, 'Detail Verifikasi Prestasi', 'Achievement Review Detail'),
        achievement,
        documents,
        canVerify
      });
    } catch (err) {
      console.error('Admin achievement detail error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat detail prestasi.', 'Failed to load achievement detail.')
      );
    }
  }

  async function serveDocument(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    const documentId = parsePositiveInt(req.params.documentId);
    if (!achievementId || !documentId) {
      return res.status(400).send(
        msg(res, 'Parameter dokumen tidak valid.', 'Invalid document parameters.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, original_filename, storage_path, mime_type, is_active
         FROM achievement_documents
         WHERE id = ? AND achievement_id = ? AND is_active = TRUE
         LIMIT 1`,
        [documentId, achievementId]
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

      const safeName = sanitizeDownloadFilename(doc.original_filename);
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      return res.sendFile(absPath);
    } catch (err) {
      console.error('Serve admin evidence error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal membuka dokumen bukti.', 'Failed to open evidence document.')
      );
    }
  }

  async function verifyAchievement(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }
    const detailPath = `/admin/achievements/${achievementId}`;

    try {
      const [rows] = await pool.query(
        'SELECT id, title, is_active FROM achievements WHERE id = ? LIMIT 1',
        [achievementId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data prestasi tidak ditemukan.', 'Achievement record not found.')
        );
      }

      const achievement = rows[0];
      if (!achievement.is_active) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Prestasi yang sudah dinonaktifkan tidak dapat diverifikasi.',
            'Deactivated achievements cannot be verified.'
          )
        );
        return res.redirect(detailPath);
      }

      const [docs] = await pool.query(
        `SELECT id, storage_path, mime_type, is_active
         FROM achievement_documents
         WHERE achievement_id = ? AND is_active = TRUE`,
        [achievementId]
      );

      if (!hasValidActiveEvidence(docs, uploadDir)) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Verifikasi ditolak: minimal 1 dokumen bukti aktif yang valid harus tersedia di penyimpanan.',
            'Verification blocked: at least one active, valid evidence file must exist in storage.'
          )
        );
        return res.redirect(detailPath);
      }

      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query(
          `UPDATE achievements
           SET verification_status = 'verified',
               reviewed_by = ?,
               reviewed_at = UTC_TIMESTAMP(),
               rejection_reason = NULL
           WHERE id = ? AND is_active = TRUE`,
          [req.session.user.id, achievementId]
        );
        await connection.query(
          `INSERT INTO notifications
             (achievement_id, achievement_title_snapshot, notification_type)
           VALUES (?, ?, 'achievement_verified')`,
          [achievementId, achievement.title]
        );
        await connection.commit();
      } catch (txErr) {
        await connection.rollback();
        throw txErr;
      } finally {
        connection.release();
      }

      setFlash(
        req,
        'success',
        msg(
          res,
          'Prestasi berhasil diverifikasi dan notifikasi telah dikirim ke mahasiswa.',
          'Achievement verified and notification sent to the student.'
        )
      );
      return res.redirect(detailPath);
    } catch (err) {
      console.error('Verify achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memverifikasi prestasi.', 'Failed to verify achievement.')
      );
    }
  }

  async function rejectAchievement(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }
    const detailPath = `/admin/achievements/${achievementId}`;
    const cleanReason = (req.body.rejection_reason || '').trim();

    if (!cleanReason || cleanReason.length > 500) {
      setFlash(
        req,
        'danger',
        msg(
          res,
          'Alasan penolakan wajib diisi (maksimal 500 karakter).',
          'Rejection reason is required (max 500 characters).'
        )
      );
      return res.redirect(detailPath);
    }

    try {
      const [rows] = await pool.query(
        'SELECT id, title, is_active FROM achievements WHERE id = ? LIMIT 1',
        [achievementId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data prestasi tidak ditemukan.', 'Achievement record not found.')
        );
      }

      const achievement = rows[0];
      if (!achievement.is_active) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Prestasi yang sudah dinonaktifkan tidak dapat ditolak.',
            'Deactivated achievements cannot be rejected.'
          )
        );
        return res.redirect(detailPath);
      }

      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query(
          `UPDATE achievements
           SET verification_status = 'rejected',
               reviewed_by = ?,
               reviewed_at = UTC_TIMESTAMP(),
               rejection_reason = ?
           WHERE id = ? AND is_active = TRUE`,
          [req.session.user.id, cleanReason, achievementId]
        );
        await connection.query(
          `INSERT INTO notifications
             (achievement_id, achievement_title_snapshot, notification_type)
           VALUES (?, ?, 'achievement_rejected')`,
          [achievementId, achievement.title]
        );
        await connection.commit();
      } catch (txErr) {
        await connection.rollback();
        throw txErr;
      } finally {
        connection.release();
      }

      setFlash(
        req,
        'success',
        msg(
          res,
          'Prestasi ditolak dan notifikasi telah dikirim ke mahasiswa.',
          'Achievement rejected and notification sent to the student.'
        )
      );
      return res.redirect(detailPath);
    } catch (err) {
      console.error('Reject achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menolak prestasi.', 'Failed to reject achievement.')
      );
    }
  }

  async function showEditForm(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT a.id, a.title, a.description, a.category_id, a.competition_level_id,
                a.organizer, a.achievement_year, a.event_date, a.rank_or_award,
                a.verification_status, a.is_active,
                sp.full_name AS student_name
         FROM achievements a
         JOIN student_profiles sp ON sp.user_id = a.student_user_id
         WHERE a.id = ?
         LIMIT 1`,
        [achievementId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data prestasi tidak ditemukan.', 'Achievement record not found.')
        );
      }

      const achievement = rows[0];
      const [categories] = await pool.query(
        'SELECT id, code, name_id, name_en FROM achievement_categories WHERE is_active = TRUE OR id = ? ORDER BY id ASC',
        [achievement.category_id]
      );
      const [competitionLevels] = await pool.query(
        'SELECT id, code, name_id, name_en FROM competition_levels WHERE is_active = TRUE OR id = ? ORDER BY id ASC',
        [achievement.competition_level_id || 0]
      );

      return res.render('admin/achievement-edit', {
        title: msg(res, 'Koreksi Data Prestasi', 'Correct Achievement Record'),
        achievement,
        categories,
        competitionLevels
      });
    } catch (err) {
      console.error('Show admin edit achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat form koreksi.', 'Failed to load correction form.')
      );
    }
  }

  async function updateAchievement(req, res) {
    const achievementId = parsePositiveInt(req.params.achievementId);
    if (!achievementId) {
      return res.status(400).send(
        msg(res, 'ID prestasi tidak valid.', 'Invalid achievement ID.')
      );
    }

    const editPath = `/admin/achievements/${achievementId}/edit`;
    const detailPath = `/admin/achievements/${achievementId}`;

    try {
      const [existingRows] = await pool.query(
        `SELECT id, category_id, competition_level_id, verification_status,
                rejection_reason, is_active
         FROM achievements
         WHERE id = ?
         LIMIT 1`,
        [achievementId]
      );
      if (existingRows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data prestasi tidak ditemukan.', 'Achievement record not found.')
        );
      }
      const existing = existingRows[0];

      const cleanTitle = (req.body.title || '').trim();
      const cleanOrganizer = (req.body.organizer || '').trim();
      const cleanDescription = (req.body.description || '').trim() || null;
      const cleanRankOrAward = (req.body.rank_or_award || '').trim() || null;
      const yearNum = parsePositiveInt(req.body.achievement_year);
      const rawEventDate = (req.body.event_date || '').trim();
      const categoryId = parsePositiveInt(req.body.category_id);
      const rawLevelId = (req.body.competition_level_id || '').trim();

      if (!cleanTitle || cleanTitle.length > 200) {
        setFlash(
          req,
          'danger',
          msg(res, 'Judul prestasi wajib diisi (maksimal 200 karakter).', 'Achievement title is required (max 200 characters).')
        );
        return res.redirect(editPath);
      }

      if (!cleanOrganizer || cleanOrganizer.length > 150) {
        setFlash(
          req,
          'danger',
          msg(res, 'Penyelenggara wajib diisi (maksimal 150 karakter).', 'Organizer is required (max 150 characters).')
        );
        return res.redirect(editPath);
      }

      if (cleanRankOrAward && cleanRankOrAward.length > 120) {
        setFlash(
          req,
          'danger',
          msg(res, 'Peringkat/penghargaan maksimal 120 karakter.', 'Rank or award must be at most 120 characters.')
        );
        return res.redirect(editPath);
      }

      if (!yearNum || yearNum < 1990 || yearNum > 2100) {
        setFlash(
          req,
          'danger',
          msg(res, 'Tahun prestasi harus berupa 4 digit angka yang valid.', 'Achievement year must be a valid 4-digit year.')
        );
        return res.redirect(editPath);
      }

      let cleanEventDate = null;
      if (rawEventDate) {
        if (!isValidIsoDate(rawEventDate)) {
          setFlash(
            req,
            'danger',
            msg(res, 'Format tanggal kegiatan tidak valid.', 'Invalid event date format.')
          );
          return res.redirect(editPath);
        }
        if (Number(rawEventDate.slice(0, 4)) !== yearNum) {
          setFlash(
            req,
            'danger',
            msg(
              res,
              'Tahun pada tanggal kegiatan harus sama dengan tahun prestasi.',
              'Event date year must match the achievement year.'
            )
          );
          return res.redirect(editPath);
        }
        cleanEventDate = rawEventDate;
      }

      if (!categoryId) {
        setFlash(
          req,
          'danger',
          msg(res, 'Kategori prestasi wajib dipilih.', 'Achievement category is required.')
        );
        return res.redirect(editPath);
      }

      const [catRows] = await pool.query(
        'SELECT id, code FROM achievement_categories WHERE id = ? AND (is_active = TRUE OR id = ?) LIMIT 1',
        [categoryId, existing.category_id]
      );
      if (catRows.length === 0) {
        setFlash(
          req,
          'danger',
          msg(res, 'Kategori prestasi tidak valid atau nonaktif.', 'Invalid or inactive achievement category.')
        );
        return res.redirect(editPath);
      }
      const selectedCategory = catRows[0];

      let finalLevelId = null;
      if (selectedCategory.code === 'competition') {
        const levelId = parsePositiveInt(rawLevelId);
        if (!levelId) {
          setFlash(
            req,
            'danger',
            msg(
              res,
              'Tingkat kompetisi wajib dipilih untuk kategori Kompetisi.',
              'Competition level is required for the Competition category.'
            )
          );
          return res.redirect(editPath);
        }
        const [lvlRows] = await pool.query(
          'SELECT id FROM competition_levels WHERE id = ? AND (is_active = TRUE OR id = ?) LIMIT 1',
          [levelId, existing.competition_level_id || 0]
        );
        if (lvlRows.length === 0) {
          setFlash(
            req,
            'danger',
            msg(res, 'Tingkat kompetisi tidak valid.', 'Invalid competition level.')
          );
          return res.redirect(editPath);
        }
        finalLevelId = levelId;
      } else if (rawLevelId) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Tingkat kompetisi hanya boleh diisi untuk kategori Kompetisi.',
            'Competition level must be empty unless the category is Competition.'
          )
        );
        return res.redirect(editPath);
      }

      // Preserve existing status and obey chk_achievements_review_metadata
      if (existing.verification_status === 'pending') {
        await pool.query(
          `UPDATE achievements
           SET title = ?, description = ?, category_id = ?, competition_level_id = ?,
               organizer = ?, achievement_year = ?, event_date = ?, rank_or_award = ?,
               reviewed_by = NULL, reviewed_at = NULL, rejection_reason = NULL
           WHERE id = ?`,
          [
            cleanTitle,
            cleanDescription,
            categoryId,
            finalLevelId,
            cleanOrganizer,
            yearNum,
            cleanEventDate,
            cleanRankOrAward,
            achievementId
          ]
        );
      } else {
        await pool.query(
          `UPDATE achievements
           SET title = ?, description = ?, category_id = ?, competition_level_id = ?,
               organizer = ?, achievement_year = ?, event_date = ?, rank_or_award = ?,
               reviewed_by = ?, reviewed_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          [
            cleanTitle,
            cleanDescription,
            categoryId,
            finalLevelId,
            cleanOrganizer,
            yearNum,
            cleanEventDate,
            cleanRankOrAward,
            req.session.user.id,
            achievementId
          ]
        );
      }

      setFlash(
        req,
        'success',
        msg(
          res,
          'Koreksi data prestasi berhasil disimpan.',
          'Achievement correction saved successfully.'
        )
      );
      return res.redirect(detailPath);
    } catch (err) {
      console.error('Admin update achievement error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menyimpan koreksi prestasi.', 'Failed to save achievement correction.')
      );
    }
  }

  return {
    listQueue,
    showDetail,
    serveDocument,
    verifyAchievement,
    rejectAchievement,
    showEditForm,
    updateAchievement
  };
}

const defaultController = createAdminVerificationController();

module.exports = {
  ...defaultController,
  createAdminVerificationController,
  PER_PAGE,
  VALID_STATUSES
};
