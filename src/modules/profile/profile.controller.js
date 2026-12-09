const fs = require('fs');
const path = require('path');
const pool = require('../../config/database');
const { UPLOAD_DIR } = require('../../middleware/upload');
const { setFlash } = require('../../shared/i18n');

async function getStudentProfile(userId) {
  const [rows] = await pool.query(
    `SELECT sp.user_id, sp.public_id, sp.nim, sp.full_name, sp.study_program_id,
            sp.profile_photo_path, sp.bio, sp.portfolio_is_public,
            u.email, prog.name AS program_name
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN study_programs prog ON prog.id = sp.study_program_id
     WHERE sp.user_id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function showProfile(req, res) {
  try {
    const profile = await getStudentProfile(req.session.user.id);
    if (!profile) {
      return res.status(404).send('Profil mahasiswa tidak ditemukan.');
    }
    return res.render('profile/index', {
      title: 'Profil Saya',
      profile
    });
  } catch (err) {
    console.error('Show profile error:', err.message);
    return res.status(500).send('Terjadi kesalahan pada server.');
  }
}

async function showEditProfile(req, res) {
  try {
    const profile = await getStudentProfile(req.session.user.id);
    if (!profile) {
      return res.status(404).send('Profil mahasiswa tidak ditemukan.');
    }
    const [programs] = await pool.query(
      'SELECT id, name FROM study_programs WHERE is_active = TRUE OR id = ? ORDER BY name ASC',
      [profile.study_program_id]
    );
    return res.render('profile/edit', {
      title: 'Edit Profil',
      profile,
      programs,
      error: null
    });
  } catch (err) {
    console.error('Show edit profile error:', err.message);
    return res.status(500).send('Terjadi kesalahan pada server.');
  }
}

async function updateProfile(req, res) {
  const userId = req.session.user.id;
  const cleanName = (req.body.full_name || '').trim();
  const programId = Number(req.body.study_program_id);
  const cleanBio = (req.body.bio || '').trim() || null;
  const isPublic = req.body.portfolio_is_public === '1';

  try {
    const profile = await getStudentProfile(userId);
    if (!profile) {
      return res.status(404).send('Profil mahasiswa tidak ditemukan.');
    }

    if (!cleanName || !programId) {
      const [programs] = await pool.query(
        'SELECT id, name FROM study_programs WHERE is_active = TRUE OR id = ? ORDER BY name ASC',
        [profile.study_program_id]
      );
      return res.status(400).render('profile/edit', {
        title: 'Edit Profil',
        profile: { ...profile, full_name: cleanName, study_program_id: programId, bio: cleanBio, portfolio_is_public: isPublic },
        programs,
        error: 'Nama lengkap dan program studi wajib diisi.'
      });
    }

    const [validProgram] = await pool.query(
      'SELECT id, name FROM study_programs WHERE id = ? AND (is_active = TRUE OR id = ?)',
      [programId, profile.study_program_id]
    );
    if (validProgram.length === 0) {
      return res.status(400).send('Program studi tidak valid.');
    }

    await pool.query(
      `UPDATE student_profiles
       SET full_name = ?, study_program_id = ?, bio = ?, portfolio_is_public = ?
       WHERE user_id = ?`,
      [cleanName, programId, cleanBio, isPublic, userId]
    );

    req.session.user.full_name = cleanName;
    req.session.user.program_name = validProgram[0].name;

    setFlash(req, 'success', 'Profil berhasil diperbarui.');
    return res.redirect('/me/profile');
  } catch (err) {
    console.error('Update profile error:', err.message);
    return res.status(500).send('Terjadi kesalahan pada server.');
  }
}

async function serveOwnPhoto(req, res) {
  try {
    const profile = await getStudentProfile(req.session.user.id);
    if (!profile || !profile.profile_photo_path) {
      return res.status(404).send('Foto profil tidak ditemukan.');
    }

    const absolutePath = path.resolve(UPLOAD_DIR, path.basename(profile.profile_photo_path));
    if (!absolutePath.startsWith(UPLOAD_DIR) || !fs.existsSync(absolutePath)) {
      return res.status(404).send('File foto tidak ditemukan.');
    }

    return res.sendFile(absolutePath);
  } catch (err) {
    console.error('Serve photo error:', err.message);
    return res.status(500).send('Gagal memuat foto profil.');
  }
}

async function uploadPhoto(req, res) {
  const userId = req.session.user.id;

  if (req.fileValidationError) {
    setFlash(req, 'danger', req.fileValidationError);
    return res.redirect('/me/profile/edit');
  }
  if (!req.file) {
    setFlash(req, 'danger', 'Pilih file foto (JPG/PNG maksimal 2 MB) terlebih dahulu.');
    return res.redirect('/me/profile/edit');
  }

  try {
    const profile = await getStudentProfile(userId);
    if (!profile) {
      fs.unlinkSync(req.file.path);
      return res.status(404).send('Profil tidak ditemukan.');
    }

    const storedFilename = path.basename(req.file.path);

    if (profile.profile_photo_path) {
      const oldPath = path.resolve(UPLOAD_DIR, path.basename(profile.profile_photo_path));
      if (oldPath.startsWith(UPLOAD_DIR) && fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }

    await pool.query(
      'UPDATE student_profiles SET profile_photo_path = ? WHERE user_id = ?',
      [storedFilename, userId]
    );

    req.session.user.has_photo = true;
    setFlash(req, 'success', 'Foto profil berhasil diperbarui.');
    return res.redirect('/me/profile');
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    console.error('Upload photo error:', err.message);
    return res.status(500).send('Gagal menyimpan foto profil.');
  }
}

async function removePhoto(req, res) {
  const userId = req.session.user.id;

  try {
    const profile = await getStudentProfile(userId);
    if (profile && profile.profile_photo_path) {
      const oldPath = path.resolve(UPLOAD_DIR, path.basename(profile.profile_photo_path));
      if (oldPath.startsWith(UPLOAD_DIR) && fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }

      await pool.query(
        'UPDATE student_profiles SET profile_photo_path = NULL WHERE user_id = ?',
        [userId]
      );
    }

    req.session.user.has_photo = false;
    setFlash(req, 'success', 'Foto profil berhasil dihapus.');
    return res.redirect('/me/profile');
  } catch (err) {
    console.error('Remove photo error:', err.message);
    return res.status(500).send('Gagal menghapus foto profil.');
  }
}

module.exports = {
  showProfile,
  showEditProfile,
  updateProfile,
  serveOwnPhoto,
  uploadPhoto,
  removePhoto
};
