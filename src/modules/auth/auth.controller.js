const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../../config/database');
const { setFlash } = require('../../shared/i18n');

async function showRegister(req, res) {
  try {
    const [programs] = await pool.query(
      'SELECT id, name FROM study_programs WHERE is_active = TRUE ORDER BY name ASC'
    );
    return res.render('auth/register', {
      title: 'Daftar Akun Mahasiswa',
      programs,
      formData: {},
      error: null
    });
  } catch (err) {
    console.error('Error loading register page:', err.message);
    return res.status(500).send('Terjadi kesalahan pada server.');
  }
}

async function handleRegister(req, res) {
  const { email, password, confirm_password, nim, full_name, study_program_id } = req.body;
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanNim = (nim || '').trim();
  const cleanName = (full_name || '').trim();
  const programId = Number(study_program_id);

  const renderError = async (message) => {
    const [programs] = await pool.query(
      'SELECT id, name FROM study_programs WHERE is_active = TRUE ORDER BY name ASC'
    );
    return res.status(400).render('auth/register', {
      title: 'Daftar Akun Mahasiswa',
      programs,
      formData: { email: cleanEmail, nim: cleanNim, full_name: cleanName, study_program_id: programId },
      error: message
    });
  };

  if (!cleanEmail || !password || !cleanNim || !cleanName || !programId) {
    return renderError('Semua kolom wajib diisi.');
  }
  if (password.length < 8) {
    return renderError('Password minimal 8 karakter.');
  }
  if (password !== confirm_password) {
    return renderError('Konfirmasi password tidak cocok.');
  }
  if (!/^[0-9]{6,20}$/.test(cleanNim)) {
    return renderError('Format NIM tidak valid (6–20 digit angka).');
  }

  const connection = await pool.getConnection();
  try {
    const [activePrograms] = await connection.query(
      'SELECT id FROM study_programs WHERE id = ? AND is_active = TRUE',
      [programId]
    );
    if (activePrograms.length === 0) {
      connection.release();
      return renderError('Program studi tidak valid atau tidak aktif.');
    }

    const [existingEmail] = await connection.query(
      'SELECT id FROM users WHERE email = ?',
      [cleanEmail]
    );
    if (existingEmail.length > 0) {
      connection.release();
      return renderError('Email sudah terdaftar.');
    }

    const [existingNim] = await connection.query(
      'SELECT user_id FROM student_profiles WHERE nim = ?',
      [cleanNim]
    );
    if (existingNim.length > 0) {
      connection.release();
      return renderError('NIM sudah terdaftar.');
    }

    await connection.beginTransaction();

    const passwordHash = await bcrypt.hash(password, 12);
    const [userResult] = await connection.query(
      "INSERT INTO users (email, password_hash, role, account_status) VALUES (?, ?, 'mahasiswa', 'active')",
      [cleanEmail, passwordHash]
    );

    const newUserId = userResult.insertId;
    const publicId = crypto.randomUUID();

    await connection.query(
      `INSERT INTO student_profiles (user_id, public_id, nim, full_name, study_program_id, portfolio_is_public)
       VALUES (?, ?, ?, ?, ?, FALSE)`,
      [newUserId, publicId, cleanNim, cleanName, programId]
    );

    await connection.commit();
    connection.release();

    setFlash(req, 'success', 'Registrasi berhasil! Silakan masuk menggunakan akun Anda.');
    return res.redirect('/auth/login');
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error('Register error:', err.message);
    return renderError('Gagal membuat akun. Periksa kembali data Anda.');
  }
}

function showLogin(req, res) {
  return res.render('auth/login', {
    title: 'Masuk ke Sistem',
    email: '',
    error: null
  });
}

async function handleLogin(req, res) {
  const cleanEmail = (req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';

  if (!cleanEmail || !password) {
    return res.status(400).render('auth/login', {
      title: 'Masuk ke Sistem',
      email: cleanEmail,
      error: 'Email dan password wajib diisi.'
    });
  }

  try {
    const [users] = await pool.query(
      'SELECT id, email, password_hash, role, account_status FROM users WHERE email = ? LIMIT 1',
      [cleanEmail]
    );

    if (users.length === 0) {
      return res.status(401).render('auth/login', {
        title: 'Masuk ke Sistem',
        email: cleanEmail,
        error: 'Email atau password salah.'
      });
    }

    const user = users[0];
    if (user.account_status !== 'active') {
      return res.status(403).render('auth/login', {
        title: 'Masuk ke Sistem',
        email: cleanEmail,
        error: 'Akun Anda dinonaktifkan. Hubungi administrator.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).render('auth/login', {
        title: 'Masuk ke Sistem',
        email: cleanEmail,
        error: 'Email atau password salah.'
      });
    }

    let profileInfo = null;
    if (user.role === 'mahasiswa') {
      const [profiles] = await pool.query(
        `SELECT sp.public_id, sp.full_name, sp.profile_photo_path, prog.name AS program_name
         FROM student_profiles sp
         JOIN study_programs prog ON prog.id = sp.study_program_id
         WHERE sp.user_id = ? LIMIT 1`,
        [user.id]
      );
      profileInfo = profiles[0] || null;
    }

    const currentLang = req.session.lang || 'id';
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error('Session regenerate error:', regenErr.message);
        return res.status(500).send('Gagal memulai sesi.');
      }

      req.session.lang = currentLang;
      req.session.user = {
        id: user.id,
        email: user.email,
        role: user.role,
        full_name: profileInfo ? profileInfo.full_name : 'Administrator FST',
        program_name: profileInfo ? profileInfo.program_name : 'Fakultas Sains dan Teknologi',
        public_id: profileInfo ? profileInfo.public_id : null,
        has_photo: Boolean(profileInfo && profileInfo.profile_photo_path)
      };

      if (user.role === 'admin') {
        return res.redirect('/admin/dashboard');
      }
      return res.redirect('/me/profile');
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).send('Terjadi kesalahan pada server.');
  }
}

function handleLogout(req, res) {
  req.session.destroy((err) => {
    if (err) {
      console.error('Logout error:', err.message);
    }
    res.clearCookie('connect.sid');
    return res.redirect('/auth/login');
  });
}

module.exports = {
  showRegister,
  handleRegister,
  showLogin,
  handleLogin,
  handleLogout
};