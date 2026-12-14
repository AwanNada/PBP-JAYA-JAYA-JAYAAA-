const defaultPool = require('../../config/database');
const { setFlash } = require('../../shared/i18n');

const PER_PAGE = 10;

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

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
}

/**
 * Factory for student organization experiences controller handlers with injectable pool.
 */
function createOrganizationsController(pool = defaultPool) {
  function validatePayload(body, res) {
    const organizationName = (body.organization_name || '').trim();
    const position = (body.position || '').trim();
    const description = (body.description || '').trim() || null;
    const startDate = (body.start_date || '').trim();
    const rawEndDate = (body.end_date || '').trim();
    const isPublic =
      body.is_public === '1' || body.is_public === 'true' || body.is_public === true;

    if (!organizationName || organizationName.length > 150) {
      return {
        error: msg(
          res,
          'Nama organisasi wajib diisi (maksimal 150 karakter).',
          'Organization name is required (max 150 characters).'
        )
      };
    }

    if (!position || position.length > 100) {
      return {
        error: msg(
          res,
          'Jabatan atau posisi wajib diisi (maksimal 100 karakter).',
          'Position is required (max 100 characters).'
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
        organizationName,
        position,
        description,
        startDate,
        endDate,
        isPublic
      }
    };
  }

  async function listOrganizations(req, res) {
    const userId = req.session.user.id;
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM organization_experiences WHERE student_user_id = ? AND is_active = TRUE',
        [userId]
      );
      const totalItems = Number(countRows[0]?.total) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT id, organization_name, position, description, start_date, end_date,
                is_public, updated_at
         FROM organization_experiences
         WHERE student_user_id = ? AND is_active = TRUE
         ORDER BY start_date DESC, id DESC
         LIMIT ? OFFSET ?`,
        [userId, PER_PAGE, offset]
      );

      return res.render('organizations/index', {
        title: msg(res, 'Pengalaman Organisasi', 'Organization Experiences'),
        items,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('List organizations error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat pengalaman organisasi.', 'Failed to load organization experiences.')
      );
    }
  }

  function showNewForm(_req, res) {
    return res.render('organizations/new', {
      title: msg(res, 'Tambah Pengalaman Organisasi', 'Add Organization Experience')
    });
  }

  async function createOrganization(req, res) {
    const userId = req.session.user.id;
    const { data, error } = validatePayload(req.body, res);
    if (error) {
      setFlash(req, 'danger', error);
      return res.redirect('/me/organizations/new');
    }

    try {
      await pool.query(
        `INSERT INTO organization_experiences
           (student_user_id, organization_name, position, description,
            start_date, end_date, is_public, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
        [
          userId,
          data.organizationName,
          data.position,
          data.description,
          data.startDate,
          data.endDate,
          data.isPublic
        ]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Pengalaman organisasi berhasil ditambahkan.', 'Organization experience added.')
      );
      return res.redirect('/me/organizations');
    } catch (err) {
      console.error('Create organization error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menambahkan pengalaman organisasi.', 'Failed to add organization experience.')
      );
    }
  }

  async function showEditForm(req, res) {
    const userId = req.session.user.id;
    const experienceId = parsePositiveInt(req.params.experienceId);
    if (!experienceId) {
      return res.status(400).send(
        msg(res, 'ID pengalaman organisasi tidak valid.', 'Invalid organization experience ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        `SELECT id, organization_name, position, description, start_date, end_date, is_public
         FROM organization_experiences
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE
         LIMIT 1`,
        [experienceId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Pengalaman organisasi tidak ditemukan.', 'Organization experience not found.')
        );
      }

      return res.render('organizations/edit', {
        title: msg(res, 'Edit Pengalaman Organisasi', 'Edit Organization Experience'),
        experience: rows[0]
      });
    } catch (err) {
      console.error('Show edit organization error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat form edit organisasi.', 'Failed to load organization edit form.')
      );
    }
  }

  async function updateOrganization(req, res) {
    const userId = req.session.user.id;
    const experienceId = parsePositiveInt(req.params.experienceId);
    if (!experienceId) {
      return res.status(400).send(
        msg(res, 'ID pengalaman organisasi tidak valid.', 'Invalid organization experience ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM organization_experiences WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [experienceId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Pengalaman organisasi tidak ditemukan.', 'Organization experience not found.')
        );
      }

      const { data, error } = validatePayload(req.body, res);
      if (error) {
        setFlash(req, 'danger', error);
        return res.redirect(`/me/organizations/${experienceId}/edit`);
      }

      await pool.query(
        `UPDATE organization_experiences
         SET organization_name = ?, position = ?, description = ?,
             start_date = ?, end_date = ?, is_public = ?
         WHERE id = ? AND student_user_id = ? AND is_active = TRUE`,
        [
          data.organizationName,
          data.position,
          data.description,
          data.startDate,
          data.endDate,
          data.isPublic,
          experienceId,
          userId
        ]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Pengalaman organisasi berhasil diperbarui.', 'Organization experience updated.')
      );
      return res.redirect('/me/organizations');
    } catch (err) {
      console.error('Update organization error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memperbarui pengalaman organisasi.', 'Failed to update organization experience.')
      );
    }
  }

  async function deactivateOrganization(req, res) {
    const userId = req.session.user.id;
    const experienceId = parsePositiveInt(req.params.experienceId);
    if (!experienceId) {
      return res.status(400).send(
        msg(res, 'ID pengalaman organisasi tidak valid.', 'Invalid organization experience ID.')
      );
    }

    try {
      const [rows] = await pool.query(
        'SELECT id FROM organization_experiences WHERE id = ? AND student_user_id = ? AND is_active = TRUE LIMIT 1',
        [experienceId, userId]
      );
      if (rows.length === 0) {
        return res.status(404).send(
          msg(res, 'Pengalaman organisasi tidak ditemukan.', 'Organization experience not found.')
        );
      }

      await pool.query(
        'UPDATE organization_experiences SET is_active = FALSE WHERE id = ? AND student_user_id = ? AND is_active = TRUE',
        [experienceId, userId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Pengalaman organisasi berhasil dinonaktifkan.', 'Organization experience deactivated.')
      );
      return res.redirect('/me/organizations');
    } catch (err) {
      console.error('Deactivate organization error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan pengalaman organisasi.', 'Failed to deactivate organization experience.')
      );
    }
  }

  return {
    listOrganizations,
    showNewForm,
    createOrganization,
    showEditForm,
    updateOrganization,
    deactivateOrganization
  };
}

const defaultController = createOrganizationsController();

module.exports = {
  ...defaultController,
  createOrganizationsController,
  PER_PAGE
};
