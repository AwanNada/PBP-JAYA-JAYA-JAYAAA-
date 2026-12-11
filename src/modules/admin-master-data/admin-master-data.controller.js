const defaultPool = require('../../config/database');
const { setFlash } = require('../../shared/i18n');

const PER_PAGE = 10;
const CODE_REGEX = /^[a-z0-9_]{2,40}$/;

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

function parseOptionalActiveFlag(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (raw === true || raw === 'true' || raw === '1' || raw === 1) {
    return true;
  }
  if (raw === false || raw === 'false' || raw === '0' || raw === 0) {
    return false;
  }
  return undefined;
}

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
}

/**
 * Factory for admin master data controller handlers with injectable database pool.
 */
function createAdminMasterDataController(pool = defaultPool) {
  // ---------------------------------------------------------------------------
  // Study Programs
  // ---------------------------------------------------------------------------
  async function listStudyPrograms(req, res) {
    const page = parsePage(req.query.page);
    const offset = (page - 1) * PER_PAGE;

    try {
      const [countRows] = await pool.query(
        'SELECT COUNT(*) AS total FROM study_programs'
      );
      const totalItems = Number(countRows[0].total) || 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

      const [items] = await pool.query(
        `SELECT spg.id, spg.name, spg.is_active, spg.created_at, spg.updated_at,
                COUNT(sp.user_id) AS usage_count
         FROM study_programs spg
         LEFT JOIN student_profiles sp ON sp.study_program_id = spg.id
         GROUP BY spg.id, spg.name, spg.is_active, spg.created_at, spg.updated_at
         ORDER BY spg.is_active DESC, spg.name ASC
         LIMIT ? OFFSET ?`,
        [PER_PAGE, offset]
      );

      return res.render('admin/master-study-programs', {
        title: msg(res, 'Master Program Studi', 'Master Study Programs'),
        items,
        pagination: { page, totalPages, totalItems }
      });
    } catch (err) {
      console.error('List study programs error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat data program studi.', 'Failed to load study programs.')
      );
    }
  }

  async function createStudyProgram(req, res) {
    const basePath = '/admin/master/study-programs';
    const cleanName = (req.body.name || '').trim();

    if (!cleanName || cleanName.length > 120) {
      setFlash(
        req,
        'danger',
        msg(
          res,
          'Nama program studi wajib diisi (maksimal 120 karakter).',
          'Study program name is required (max 120 characters).'
        )
      );
      return res.redirect(basePath);
    }

    try {
      await pool.query(
        'INSERT INTO study_programs (name, is_active) VALUES (?, TRUE)',
        [cleanName]
      );
      setFlash(
        req,
        'success',
        msg(res, 'Program studi berhasil ditambahkan.', 'Study program created successfully.')
      );
      return res.redirect(basePath);
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') {
        setFlash(
          req,
          'danger',
          msg(res, 'Nama program studi sudah terdaftar.', 'Study program name already exists.')
        );
        return res.redirect(basePath);
      }
      console.error('Create study program error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menambahkan program studi.', 'Failed to create study program.')
      );
    }
  }

  async function updateStudyProgram(req, res) {
    const basePath = '/admin/master/study-programs';
    const programId = parsePositiveInt(req.params.programId);
    if (!programId) {
      return res.status(400).send(
        msg(res, 'ID program studi tidak valid.', 'Invalid study program ID.')
      );
    }

    try {
      const [existingRows] = await pool.query(
        'SELECT id, is_active FROM study_programs WHERE id = ? LIMIT 1',
        [programId]
      );
      if (existingRows.length === 0) {
        return res.status(404).send(
          msg(res, 'Program studi tidak ditemukan.', 'Study program not found.')
        );
      }

      const cleanName = (req.body.name || '').trim();
      if (!cleanName || cleanName.length > 120) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Nama program studi wajib diisi (maksimal 120 karakter).',
            'Study program name is required (max 120 characters).'
          )
        );
        return res.redirect(basePath);
      }

      const requestedActive = parseOptionalActiveFlag(req.body.is_active);
      const nextActive =
        requestedActive !== undefined
          ? requestedActive
          : Boolean(existingRows[0].is_active);

      await pool.query(
        'UPDATE study_programs SET name = ?, is_active = ? WHERE id = ?',
        [cleanName, nextActive, programId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Program studi berhasil diperbarui.', 'Study program updated successfully.')
      );
      return res.redirect(basePath);
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') {
        setFlash(
          req,
          'danger',
          msg(res, 'Nama program studi sudah terdaftar.', 'Study program name already exists.')
        );
        return res.redirect(basePath);
      }
      console.error('Update study program error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memperbarui program studi.', 'Failed to update study program.')
      );
    }
  }

  async function deactivateStudyProgram(req, res) {
    const basePath = '/admin/master/study-programs';
    const programId = parsePositiveInt(req.params.programId);
    if (!programId) {
      return res.status(400).send(
        msg(res, 'ID program studi tidak valid.', 'Invalid study program ID.')
      );
    }

    try {
      const [existingRows] = await pool.query(
        'SELECT id FROM study_programs WHERE id = ? LIMIT 1',
        [programId]
      );
      if (existingRows.length === 0) {
        return res.status(404).send(
          msg(res, 'Program studi tidak ditemukan.', 'Study program not found.')
        );
      }

      await pool.query(
        'UPDATE study_programs SET is_active = FALSE WHERE id = ?',
        [programId]
      );

      setFlash(
        req,
        'success',
        msg(res, 'Program studi berhasil dinonaktifkan.', 'Study program deactivated.')
      );
      return res.redirect(basePath);
    } catch (err) {
      console.error('Deactivate study program error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal menonaktifkan program studi.', 'Failed to deactivate study program.')
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Bilingual Master Data Factory (Achievement Categories & Competition Levels)
  // ---------------------------------------------------------------------------
  function createBilingualMasterHandlers(config) {
    const {
      tableName,
      achievementFkColumn,
      paramName,
      basePath,
      viewName,
      titleId,
      titleEn,
      singularId,
      singularEn
    } = config;

    async function list(req, res) {
      const page = parsePage(req.query.page);
      const offset = (page - 1) * PER_PAGE;

      try {
        const [countRows] = await pool.query(
          `SELECT COUNT(*) AS total FROM ${tableName}`
        );
        const totalItems = Number(countRows[0].total) || 0;
        const totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));

        const [items] = await pool.query(
          `SELECT m.id, m.code, m.name_id, m.name_en, m.is_active, m.created_at, m.updated_at,
                  COUNT(a.id) AS usage_count
           FROM ${tableName} m
           LEFT JOIN achievements a ON a.${achievementFkColumn} = m.id
           GROUP BY m.id, m.code, m.name_id, m.name_en, m.is_active, m.created_at, m.updated_at
           ORDER BY m.is_active DESC, m.id ASC
           LIMIT ? OFFSET ?`,
          [PER_PAGE, offset]
        );

        return res.render(viewName, {
          title: msg(res, titleId, titleEn),
          items,
          pagination: { page, totalPages, totalItems }
        });
      } catch (err) {
        console.error(`List ${tableName} error:`, err.message);
        return res.status(500).send(
          msg(res, `Gagal memuat data ${singularId}.`, `Failed to load ${singularEn}s.`)
        );
      }
    }

    async function create(req, res) {
      const code = (req.body.code || '').trim().toLowerCase();
      const nameId = (req.body.name_id || '').trim();
      const nameEn = (req.body.name_en || '').trim();

      if (!CODE_REGEX.test(code)) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Kode harus 2–40 karakter huruf kecil, angka, atau garis bawah (_).',
            'Code must be 2–40 lowercase letters, digits, or underscores (_).'
          )
        );
        return res.redirect(basePath);
      }

      if (!nameId || nameId.length > 100 || !nameEn || nameEn.length > 100) {
        setFlash(
          req,
          'danger',
          msg(
            res,
            'Nama Indonesia dan Nama Inggris wajib diisi (maksimal 100 karakter).',
            'Both Indonesian and English names are required (max 100 characters).'
          )
        );
        return res.redirect(basePath);
      }

      try {
        await pool.query(
          `INSERT INTO ${tableName} (code, name_id, name_en, is_active) VALUES (?, ?, ?, TRUE)`,
          [code, nameId, nameEn]
        );
        setFlash(
          req,
          'success',
          msg(res, `${singularId} berhasil ditambahkan.`, `${singularEn} created successfully.`)
        );
        return res.redirect(basePath);
      } catch (err) {
        if (err && err.code === 'ER_DUP_ENTRY') {
          setFlash(
            req,
            'danger',
            msg(
              res,
              `Kode ${singularId} sudah digunakan.`,
              `${singularEn} code already exists.`
            )
          );
          return res.redirect(basePath);
        }
        console.error(`Create ${tableName} error:`, err.message);
        return res.status(500).send(
          msg(res, `Gagal menambahkan ${singularId}.`, `Failed to create ${singularEn}.`)
        );
      }
    }

    async function update(req, res) {
      const recordId = parsePositiveInt(req.params[paramName]);
      if (!recordId) {
        return res.status(400).send(
          msg(res, `ID ${singularId} tidak valid.`, `Invalid ${singularEn} ID.`)
        );
      }

      try {
        const [existingRows] = await pool.query(
          `SELECT id, is_active FROM ${tableName} WHERE id = ? LIMIT 1`,
          [recordId]
        );
        if (existingRows.length === 0) {
          return res.status(404).send(
            msg(res, `${singularId} tidak ditemukan.`, `${singularEn} not found.`)
          );
        }

        const nameId = (req.body.name_id || '').trim();
        const nameEn = (req.body.name_en || '').trim();
        if (!nameId || nameId.length > 100 || !nameEn || nameEn.length > 100) {
          setFlash(
            req,
            'danger',
            msg(
              res,
              'Nama Indonesia dan Nama Inggris wajib diisi (maksimal 100 karakter).',
              'Both Indonesian and English names are required (max 100 characters).'
            )
          );
          return res.redirect(basePath);
        }

        const requestedActive = parseOptionalActiveFlag(req.body.is_active);
        const nextActive =
          requestedActive !== undefined
            ? requestedActive
            : Boolean(existingRows[0].is_active);

        // Keep stable `code` immutable on update per PLAN.md
        await pool.query(
          `UPDATE ${tableName} SET name_id = ?, name_en = ?, is_active = ? WHERE id = ?`,
          [nameId, nameEn, nextActive, recordId]
        );

        setFlash(
          req,
          'success',
          msg(res, `${singularId} berhasil diperbarui.`, `${singularEn} updated successfully.`)
        );
        return res.redirect(basePath);
      } catch (err) {
        console.error(`Update ${tableName} error:`, err.message);
        return res.status(500).send(
          msg(res, `Gagal memperbarui ${singularId}.`, `Failed to update ${singularEn}.`)
        );
      }
    }

    async function deactivate(req, res) {
      const recordId = parsePositiveInt(req.params[paramName]);
      if (!recordId) {
        return res.status(400).send(
          msg(res, `ID ${singularId} tidak valid.`, `Invalid ${singularEn} ID.`)
        );
      }

      try {
        const [existingRows] = await pool.query(
          `SELECT id FROM ${tableName} WHERE id = ? LIMIT 1`,
          [recordId]
        );
        if (existingRows.length === 0) {
          return res.status(404).send(
            msg(res, `${singularId} tidak ditemukan.`, `${singularEn} not found.`)
          );
        }

        await pool.query(
          `UPDATE ${tableName} SET is_active = FALSE WHERE id = ?`,
          [recordId]
        );

        setFlash(
          req,
          'success',
          msg(res, `${singularId} berhasil dinonaktifkan.`, `${singularEn} deactivated.`)
        );
        return res.redirect(basePath);
      } catch (err) {
        console.error(`Deactivate ${tableName} error:`, err.message);
        return res.status(500).send(
          msg(res, `Gagal menonaktifkan ${singularId}.`, `Failed to deactivate ${singularEn}.`)
        );
      }
    }

    return { list, create, update, deactivate };
  }

  const categoryHandlers = createBilingualMasterHandlers({
    tableName: 'achievement_categories',
    achievementFkColumn: 'category_id',
    paramName: 'categoryId',
    basePath: '/admin/master/achievement-categories',
    viewName: 'admin/master-achievement-categories',
    titleId: 'Master Kategori Prestasi',
    titleEn: 'Master Achievement Categories',
    singularId: 'Kategori prestasi',
    singularEn: 'Achievement category'
  });

  const levelHandlers = createBilingualMasterHandlers({
    tableName: 'competition_levels',
    achievementFkColumn: 'competition_level_id',
    paramName: 'levelId',
    basePath: '/admin/master/competition-levels',
    viewName: 'admin/master-competition-levels',
    titleId: 'Master Tingkat Kompetisi',
    titleEn: 'Master Competition Levels',
    singularId: 'Tingkat kompetisi',
    singularEn: 'Competition level'
  });

  return {
    listStudyPrograms,
    createStudyProgram,
    updateStudyProgram,
    deactivateStudyProgram,
    listAchievementCategories: categoryHandlers.list,
    createAchievementCategory: categoryHandlers.create,
    updateAchievementCategory: categoryHandlers.update,
    deactivateAchievementCategory: categoryHandlers.deactivate,
    listCompetitionLevels: levelHandlers.list,
    createCompetitionLevel: levelHandlers.create,
    updateCompetitionLevel: levelHandlers.update,
    deactivateCompetitionLevel: levelHandlers.deactivate
  };
}

const defaultController = createAdminMasterDataController();

module.exports = {
  ...defaultController,
  createAdminMasterDataController,
  PER_PAGE,
  CODE_REGEX,
  parsePositiveInt
};
