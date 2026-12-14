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
const MAX_EVIDENCE_BYTES = 5242880; // 5 MiB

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
  const clean = String(name || 'document')
    .replace(/[\r\n"\\/:*?<>|]/g, '_')
    .trim();
  return clean || 'document';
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
 * Factory for student trainings & seminars controller handlers with injectable pool and upload directory.
 */
function createTrainingsController(pool = defaultPool, uploadDir = UPLOAD_DIR) {
  function validatePayload(body, res) {
    const name = (body.name || '').trim();
    const organizer = (body.organizer || '').trim();
    const startDate = (body.start_date || '').trim();
    const rawEndDate = (body.end_date || '').trim();
    const description = (body.description || '').trim() || null;
    const isPublic =
      body.is_public === '1' || body.is_public === 'true' || body.is_public === true;

    if (!name || name.length > 200) {
      return {
        error: msg(
          res,
          'Nama pelatihan atau seminar wajib diisi (maksimal 200 karakter).',
          'Training or seminar name is required (max 200 characters).'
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

    if (!isValidIsoDate(startDate)) {
      return {
        error: msg(
          res,
          'Tanggal mulai wajib diisi dengan format yang valid.',
          'A valid start date is required.'
        )
      };
    }

    let endDate = null;
    if (rawEndDate) {
      if (!isValidIsoDate(rawEndDate)) {
        return {
          error: msg(res, 'Format tanggal selesai tidak valid.', 'Invalid end date format.')
        };
      }
      if (rawEndDate < startDate) {
        return {
          error: msg(
            res,
            'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.',
            'End date cannot be earlier than start date.'
          )
        };
      }
      endDate = rawEndDate;
    }

    return {
      data: {
        name,
        organizer,
        startDate,
        endDate,
        description,
        isPublic
      }
    };
  }

  async function listTrainings(req, res) {
    const userId = req.session.user.id;
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM trainings WHERE student_user_id = ? AND is_active = TRUE',
        [userId]
      );
      const totalItems = Number(countRows[0]?.total) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT t.id, t.name, t.organizer, t.start_date, t.end_date, t.description,
                t.is_public, t.updated_at,
                COUNT(td.id) AS active_doc_count
         FROM trainings t
         LEFT JOIN training_documents td
           ON td.training_id = t.id
           AND td.is_active = TRUE
         WHERE t.student_user_id = ? AND t.is_active = TRUE
         GROUP BY t.id, t.name, t.organizer, t.start_date, t.end_date,
                  t.description, t.is_public, t.updated_at
         ORDER BY t.start_date DESC, t.id DESC
         LIMIT ? OFFSET ?`,
        [userId, PER_PAGE, offset]
      );

      return res.render('trainings/index', {
        title: msg(res, 'Pelatihan & Seminar', 'Trainings & Seminars'),
        items,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('List trainings error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat daftar pelatihan.', 'Failed to load trainings.')
      );
    }
  }

  function showNewForm(_req, res) {
    return res.render('trainings/new', {
      title: msg(res, 'Tambah Pelatihan / Seminar', 'Add Training / Seminar')
    });
  }

  async function createTraining(req, res) {
    const userId = req.session.user.id;
    const { data, error } = validatePayload(req.body, res);
    if (error) {
      setFlash(req, 'danger', error);
      return res.redirect('/me/trainings/new');
    }

    try {
      const [result] = await pool.query(
        `INSERT INTO trainings
           (student_user_id, name, organizer, start_date, end_date,
            description, is_public, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
        [
          userId,
          data.name,
          data.organizer,
          data.startDate,
          data.endDate,
          data.description,
          data.isPublic
        ]
      );

      setFlash(
        req,
        'success',
        msg(
          res,
          'Data pelatihan berhasil ditambahkan. Anda dapat mengunggah sertifikat pendukung di bawah ini.',
          'Training record added. You can upload supporting certificates below.'
        )
      );
      return res.redirect(`/me/trainings/${result.insertId}/edit`);
    } catch (err) {
      console.error('Create training error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menambahkan pelatihan.', 'Failed to create training record.')
      );
    }
  }

  async function showEditForm(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    if (!trainingId) {
      return res.status(400).send(
        msg(res, 'ID pelatihan tidak valid.', 'Invalid training ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, name, organizer, start_date, end_date, description, is_public
         FROM trainings
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE
         LIMIT 1`,
        [trainingId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data pelatihan tidak ditemukan.', 'Training record not found.')
        );
      }

      const [documents] = await pool.query(
        `SELECT id, original_filename, mime_type, file_size_bytes, created_at
         FROM training_documents
         WHERE training_id = ? AND is_active = TRUE
         ORDER BY id ASC`,
        [trainingId]
      );

      return res.render('trainings/edit', {
        title: msg(res, 'Edit Pelatihan & Dokumen', 'Edit Training & Documents'),
        training: rows[0],
        documents
      });
    } catch (err) {
      console.error('Show edit training error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat form edit pelatihan.', 'Failed to load training edit form.')
      );
    }
  }

  async function updateTraining(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    if (!trainingId) {
      return res.status(400).send(
        msg(res, 'ID pelatihan tidak valid.', 'Invalid training ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM trainings WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [trainingId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data pelatihan tidak ditemukan.', 'Training record not found.')
        );
      }

      const { data, error } = validatePayload(req.body, res);
      if (error) {
        setFlash(req, 'danger', error);
        return res.redirect(`/me/trainings/${trainingId}/edit`);
      }

      await pool.query(
        `UPDATE trainings
         SET name = ?, organizer = ?, start_date = ?, end_date = ?,
             description = ?, is_public = ?
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE`,
        [
          data.name,
          data.organizer,
          data.startDate,
          data.endDate,
          data.description,
          data.isPublic,
          trainingId,
          userId
        ]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Data pelatihan berhasil diperbarui.', 'Training record updated.')
      );
      return res.redirect('/me/trainings');
    } catch (err) {
      console.error('Update training error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memperbarui pelatihan.', 'Failed to update training record.')
      );
    }
  }

  async function deactivateTraining(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    if (!trainingId) {
      return res.status(400).send(
        msg(res, 'ID pelatihan tidak valid.', 'Invalid training ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM trainings WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [trainingId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Data pelatihan tidak ditemukan.', 'Training record not found.')
        );
      }

      await pool.query(
        'UPDATE trainings SET is_active = FALSE WHERE id = ? AND student_user_id = ? AND is_active = TRUE',
        [trainingId, userId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Data pelatihan berhasil dinonaktifkan.', 'Training record deactivated.')
      );
      return res.redirect('/me/trainings');
    } catch (err) {
      console.error('Deactivate training error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan pelatihan.', 'Failed to deactivate training record.')
      );
    }
  }

  async function uploadDocument(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    if (!trainingId) {
      cleanupUploadedFile(req.file);
      return res.status(400).send(
        msg(res, 'ID pelatihan tidak valid.', 'Invalid training ID.')
      );
    }

    const editPath = `/me/trainings/${trainingId}/edit`;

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
          'Pilih file dokumen terlebih dahulu (PDF, JPG, atau PNG maksimal 5 MB).',
          'Please select a document first (PDF, JPG, or PNG, max 5 MB).'
        )
      );
      return res.redirect(editPath);
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM trainings WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [trainingId, userId]
      );
      if (rows.length === 0) {
        cleanupUploadedFile(req.file);
        return res.status(404).send(
          msg(res, 'Data pelatihan tidak ditemukan.', 'Training record not found.')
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
        `INSERT INTO training_documents
           (training_id, original_filename, storage_path, mime_type, file_size_bytes, is_active)
         VALUES (?, ?, ?, ?, ?, TRUE)`,
        [trainingId, originalName, storedFilename, detectedMime, fileSize]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Dokumen pelatihan berhasil diunggah.', 'Training document uploaded.')
      );
      return res.redirect(editPath);
    } catch (err) {
      cleanupUploadedFile(req.file);
      console.error('Upload training document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal mengunggah dokumen pelatihan.', 'Failed to upload training document.')
      );
    }
  }

  async function serveDocument(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    const documentId = parsePositiveInt(req.params.documentId);
    if (!trainingId || !documentId) {
      return res.status(400).send(
        msg(res, 'Parameter dokumen tidak valid.', 'Invalid document parameters.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT td.id, td.original_filename, td.storage_path, td.mime_type
         FROM training_documents td
         JOIN trainings t ON t.id = td.training_id
         WHERE td.id = ?
           AND td.training_id = ?
           AND t.student_user_id = ?
           AND t.is_active = TRUE
           AND td.is_active = TRUE
         LIMIT 1`,
        [documentId, trainingId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Dokumen pelatihan tidak ditemukan.', 'Training document not found.')
        );
      }

      const doc = rows[0];
      const absPath = resolveSafeUploadPath(doc.storage_path, uploadDir);
      if (!absPath || !fs.existsSync(absPath)) {
        return res.status(404).send(
          msg(res, 'File dokumen tidak ditemukan di penyimpanan.', 'Document file missing from storage.')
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
      console.error('Serve training document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal membuka dokumen pelatihan.', 'Failed to open training document.')
      );
    }
  }

  async function deactivateDocument(req, res) {
    const userId = req.session.user.id;
    const trainingId = parsePositiveInt(req.params.trainingId);
    const documentId = parsePositiveInt(req.params.documentId);
    if (!trainingId || !documentId) {
      return res.status(400).send(
        msg(res, 'Parameter dokumen tidak valid.', 'Invalid document parameters.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT td.id
         FROM training_documents td
         JOIN trainings t ON t.id = td.training_id
         WHERE td.id = ?
           AND td.training_id = ?
           AND t.student_user_id = ?
           AND t.is_active = TRUE
           AND td.is_active = TRUE
         LIMIT 1`,
        [documentId, trainingId, userId]
      );

      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Dokumen pelatihan tidak ditemukan.', 'Training document not found.')
        );
      }

      await pool.query(
        'UPDATE training_documents SET is_active = FALSE WHERE id = ? AND training_id = ? AND is_active = TRUE',
        [documentId, trainingId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Dokumen pelatihan berhasil dinonaktifkan.', 'Training document deactivated.')
      );
      return res.redirect(`/me/trainings/${trainingId}/edit`);
    } catch (err) {
      console.error('Deactivate training document error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan dokumen pelatihan.', 'Failed to deactivate training document.')
      );
    }
  }

  return {
    listTrainings,
    showNewForm,
    createTraining,
    showEditForm,
    updateTraining,
    deactivateTraining,
    uploadDocument,
    serveDocument,
    deactivateDocument
  };
}

const defaultController = createTrainingsController();

module.exports = {
  ...defaultController,
  createTrainingsController,
  PER_PAGE
};
