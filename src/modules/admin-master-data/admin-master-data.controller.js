const pool = require('../../config/database');

const definitions = {
  studyPrograms: {
    table: 'study_programs',
    singular: 'program studi',
    idParam: 'programId',
    listPath: '/admin/master/study-programs',
    view: 'admin/master/study-programs',
    columns: ['name'],
    createFields: ['name'],
  },
  achievementCategories: {
    table: 'achievement_categories',
    singular: 'kategori prestasi',
    idParam: 'categoryId',
    listPath: '/admin/master/achievement-categories',
    view: 'admin/master/achievement-categories',
    columns: ['code', 'name_id', 'name_en'],
    createFields: ['code', 'name_id', 'name_en'],
  },
  competitionLevels: {
    table: 'competition_levels',
    singular: 'tingkat kompetisi',
    idParam: 'levelId',
    listPath: '/admin/master/competition-levels',
    view: 'admin/master/competition-levels',
    columns: ['code', 'name_id', 'name_en'],
    createFields: ['code', 'name_id', 'name_en'],
  },
};

function validId(value) {
  if (!/^\d+$/.test(String(value || ''))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function cleanFields(definition, body, creating) {
  const fields = {};
  if (definition.table === 'study_programs') {
    fields.name = String(body.name || '').trim();
    if (!fields.name || fields.name.length > 120) throw Object.assign(new Error('Nama wajib diisi dan maksimal 120 karakter.'), { status: 400 });
    return fields;
  }

  fields.name_id = String(body.name_id || '').trim();
  fields.name_en = String(body.name_en || '').trim();
  if (!fields.name_id || fields.name_id.length > 100 || !fields.name_en || fields.name_en.length > 100) {
    throw Object.assign(new Error('Nama Indonesia dan Inggris wajib diisi, masing-masing maksimal 100 karakter.'), { status: 400 });
  }
  if (creating) {
    fields.code = String(body.code || '').trim();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(fields.code)) {
      throw Object.assign(new Error('Kode harus 2 sampai 40 karakter, diawali huruf kecil, dan hanya berisi huruf kecil, angka, atau garis bawah.'), { status: 400 });
    }
  }
  return fields;
}

function errorResponse(error, res, next) {
  if (error.status) return res.status(error.status).render('admin/error', { message: error.message });
  if (error.code === 'ER_DUP_ENTRY') return res.status(409).render('admin/error', { message: 'Nama atau kode tersebut sudah digunakan.' });
  return next(error);
}

function makeHandlers(key) {
  const definition = definitions[key];
  const columns = definition.columns.map((column) => `\`${column}\``).join(', ');
  const placeholders = definition.createFields.map(() => '?').join(', ');

  async function list(req, res, next) {
    try {
      const [records] = await pool.execute(`SELECT id, ${columns}, is_active, created_at, updated_at FROM ${definition.table} ORDER BY is_active DESC, id`);
      return res.render(definition.view, {
        records,
        error: null,
        created: req.query.created === '1',
        updated: req.query.updated === '1',
        deactivated: req.query.deactivated === '1',
      });
    } catch (error) {
      return next(error);
    }
  }

  async function create(req, res, next) {
    try {
      const values = cleanFields(definition, req.body, true);
      await pool.execute(
        `INSERT INTO ${definition.table} (${definition.createFields.map((field) => `\`${field}\``).join(', ')}) VALUES (${placeholders})`,
        definition.createFields.map((field) => values[field]),
      );
      return res.redirect(`${definition.listPath}?created=1`);
    } catch (error) {
      return errorResponse(error, res, next);
    }
  }

  async function update(req, res, next) {
    const id = validId(req.params[definition.idParam]);
    if (!id) return res.status(400).render('admin/error', { message: 'ID tidak valid.' });
    try {
      const values = cleanFields(definition, req.body, false);
      const assignments = Object.keys(values).map((field) => `\`${field}\` = ?`).join(', ');
      const [result] = await pool.execute(`UPDATE ${definition.table} SET ${assignments} WHERE id = ?`, [...Object.values(values), id]);
      if (!result.affectedRows) {
        const [[record]] = await pool.execute(`SELECT id FROM ${definition.table} WHERE id = ? LIMIT 1`, [id]);
        if (!record) return res.status(404).render('admin/error', { message: `${definition.singular} tidak ditemukan.` });
      }
      return res.redirect(`${definition.listPath}?updated=1`);
    } catch (error) {
      return errorResponse(error, res, next);
    }
  }

  async function deactivate(req, res, next) {
    const id = validId(req.params[definition.idParam]);
    if (!id) return res.status(400).render('admin/error', { message: 'ID tidak valid.' });
    try {
      const [result] = await pool.execute(`UPDATE ${definition.table} SET is_active = FALSE WHERE id = ?`, [id]);
      if (!result.affectedRows) {
        const [[record]] = await pool.execute(`SELECT id FROM ${definition.table} WHERE id = ? LIMIT 1`, [id]);
        if (!record) return res.status(404).render('admin/error', { message: `${definition.singular} tidak ditemukan.` });
      }
      return res.redirect(`${definition.listPath}?deactivated=1`);
    } catch (error) {
      return next(error);
    }
  }

  return { list, create, update, deactivate };
}

module.exports = {
  studyPrograms: makeHandlers('studyPrograms'),
  achievementCategories: makeHandlers('achievementCategories'),
  competitionLevels: makeHandlers('competitionLevels'),
};
