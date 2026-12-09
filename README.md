Buat file **`README.md`** di folder utama proyek (`PBP-JAYA-JAYA-JAYAAA-/README.md`), lalu salin dan tempel isi lengkap berikut agar anggota tim langsung paham cara menjalankan proyek, akun uji coba, dan status halaman yang masih kosong:

```markdown
# Student Achievement & Portfolio System — FST

Sistem Informasi Portofolio dan Prestasi Mahasiswa Fakultas Sains dan Teknologi berbasis **Node.js**, **Express**, **EJS**, **MySQL 8.4**, dan **Bootstrap 5**.

---

## Cara Menjalankan Proyek (Lokal)

1. **Instalasi Dependensi**
   ```bash
   npm install

```

2. **Konfigurasi Environment**
Salin `.env.example` menjadi `.env`, lalu sesuaikan kredensial MySQL lokal:
```env
PORT=3000
NODE_ENV=development
SESSION_SECRET=pbp_fst_uinjkt_secret_2026_dev_only
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=1234
DB_NAME=student_achievement_portfolio

```


3. **Inisialisasi Database**
Pastikan service **MySQL 8.4** aktif, lalu jalankan skema database:
```sql
SOURCE schema.sql;

```


4. **Jalankan Server**
```bash
npm start

```


Akses aplikasi melalui browser di `http://localhost:3000`.

---

## Akun Uji Coba (Dummy Accounts)

Jika database baru saja di-import dari `schema.sql`, jalankan perintah berikut di terminal untuk membuat akun uji coba **Admin** dan **Mahasiswa**:

```powershell
node -e "require('dotenv').config(); const crypto = require('crypto'); const bcrypt = require('bcryptjs'); const pool = require('./src/config/database'); (async () => { const adminHash = await bcrypt.hash('admin123', 12); await pool.query('INSERT IGNORE INTO users (email, password_hash, role, account_status) VALUES (?, ?, ?, ?)', ['admin@fst.ac.id', adminHash, 'admin', 'active']); const userHash = await bcrypt.hash('user123', 12); const [res] = await pool.query('INSERT IGNORE INTO users (email, password_hash, role, account_status) VALUES (?, ?, ?, ?)', ['user@fst.ac.id', userHash, 'mahasiswa', 'active']); if (res.insertId) { const [progs] = await pool.query('SELECT id FROM study_programs WHERE is_active = TRUE LIMIT 1'); const progId = progs[0] ? progs[0].id : 1; await pool.query('INSERT IGNORE INTO student_profiles (user_id, public_id, nim, full_name, study_program_id, bio, portfolio_is_public) VALUES (?, ?, ?, ?, ?, ?, TRUE)', [res.insertId, crypto.randomUUID(), '11220910000099', 'Mahasiswa Demo FST', progId, 'Mahasiswa aktif Fakultas Sains dan Teknologi.']); } console.log('Akun uji coba berhasil dibuat.'); process.exit(0); })();"

```

| Role | Email | Kata Sandi |
| --- | --- | --- |
| **Admin** | `admin@fst.ac.id` | `admin123` |
| **Mahasiswa** | `user@fst.ac.id` | `user123` |

---

## Status Pengembangan & Catatan Penting

### Modul yang Sudah Tersedia (Fondasi, Auth, Profil & Bahasa)

* **Beranda Publik (`/`):** Direktori portofolio mahasiswa publik, pencarian, filter (Prodi, Kategori, Tahun, Urutan), dan paginasi.
* **Autentikasi (`/auth/register`, `/auth/login`, `/auth/logout`):** Registrasi mahasiswa, login multi-role, proteksi sesi, dan CSRF token.
* **Profil Mahasiswa (`/me/profile`, `/me/profile/edit`):** Pembaruan biodata, unggah/hapus foto profil (validasi *magic bytes* JPG/PNG maks. 2 MB), serta pengaturan privasi portofolio (Publik/Privat).
* **Multibahasa (`/language`):** Pergantian bahasa antarmuka **ID | EN** berbasis sesi.

### Catatan Halaman Kosong (404 / Belum Diimplementasikan)

Halaman berikut **memang sengaja masih kosong** karena merupakan bagian modul Anggota 2 dan Anggota 3 yang belum digabung ke `src/app.js`:

* **Prestasi Saya** (`/me/achievements`)
* **Organisasi** (`/me/organizations`)
* **Pelatihan** (`/me/trainings`)
* **Notifikasi Mahasiswa** (`/me/notifications`)
* **Dashboard & Verifikasi Admin** (`/admin/dashboard`, `/admin/achievements`, dll.)

---

## Komponen Bersama untuk Anggota Tim

* **Template Partials (`src/views/partials/`):** Gunakan `<%- include('../partials/head') %>`, `<%- include('../partials/navbar') %>`, dan `<%- include('../partials/footer') %>` untuk menjaga konsistensi layout sidebar dan navbar.
* **Middleware (`src/middleware/`):**
* `requireAuth` & `requireRole('mahasiswa' | 'admin')` untuk pembatasan akses rute.
* `csrfProtection` otomatis aktif pada form non-multipart (wajib sertakan `<input type="hidden" name="_csrf" value="<%= csrfToken %>" />` pada setiap form `POST`).
* `uploadEvidenceDocument('evidence_file')` tersedia untuk unggahan bukti PDF/JPG/PNG maks. 5 MB ke `storage/uploads/`.
