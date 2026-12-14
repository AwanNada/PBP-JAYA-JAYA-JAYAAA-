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

---

## Update Branch `feat/prestasi-organisasi-pelatihan` (Anggota 2)

Branch ini bercabang bersih dari `feat/fondasi-auth-profil` (fondasi Anggota 1) dan mengimplementasikan seluruh **4 modul kode Anggota 2 (25 route)** sesuai kontrak `PLAN.md` dan `schema.sql`:

1. **Prestasi & Bukti Mahasiswa (`src/modules/achievements/` — 9 route):** CRUD prestasi milik sendiri (pagination 10/halaman), validasi tahun `event_date` vs `achievement_year`, aturan tingkat lomba khusus kategori `competition`, proteksi edit untuk prestasi `verified`, pengajuan ulang otomatis (`rejected` → `pending`), soft-deactivate (`is_active = FALSE`, tanpa `DELETE`), serta unggah/buka/nonaktifkan dokumen bukti privat (PDF/JPG/PNG maks. 5 MB) menggunakan `uploadEvidenceDocument`.
2. **Pengalaman Organisasi (`src/modules/organizations/` — 6 route):** CRUD pengalaman organisasi milik sendiri (pagination 10/halaman), validasi `end_date >= start_date`, visibilitas publik/privat, dan soft-deactivate (`is_active = FALSE`).
3. **Pelatihan & Seminar (`src/modules/trainings/` — 9 route):** CRUD pelatihan/seminar milik sendiri (pagination 10/halaman), validasi `end_date >= start_date`, soft-deactivate, serta unggah/buka/nonaktifkan dokumen sertifikat privat (PDF/JPG/PNG maks. 5 MB).
4. **Pencarian Prestasi Admin (`src/modules/achievement-search/` — 1 route):** `POST /admin/achievement-search` menerima filter `keyword`, `nim`, `program`, `category`, `year`, dan `page` melalui body `POST` (NIM tidak muncul di URL maupun log), `keyword` hanya mencari `title`, `description`, `organizer`, dan `rank_or_award` (tidak pernah nama mahasiswa), serta pagination menggunakan form `POST`.

### Catatan Perubahan Terkait `AI_RULES.md` & Koordinasi Tim

1. **File bersama milik Anggota 1 yang diubah sementara di branch ini:**
   - `src/app.js`: me-require dan me-mount 4 router Anggota 2 (ditandai komentar `Anggota 2`). Rute `GET /` milik Anggota 1 tidak diubah.
   - `src/views/partials/navbar.ejs`: menambahkan tombol form `POST /admin/achievement-search` (dengan token `_csrf`) di sidebar admin agar halaman pencarian dapat diakses tanpa menambah route `GET` di luar kontrak `PLAN.md` (tautan mahasiswa `/me/achievements`, `/me/organizations`, `/me/trainings` sudah tersedia dari Anggota 1).
   - `README.md`: menambahkan dokumentasi update branch Anggota 2 ini.
   - **Tindak lanjut:** koordinasikan diff `src/app.js` dan `src/views/partials/navbar.ejs` dengan Anggota 1 saat integrasi/merge.

2. **Pencarian `nim` pada `POST /admin/achievement-search`:**
   - Menggunakan query parameterized `sp.nim LIKE ?` (`%nim%`) sesuai aturan `PLAN.md` bagian 7 (*Search uses parameterized LIKE queries*), sehingga mendukung pencarian NIM lengkap maupun sebagian tanpa pernah mencatat NIM ke URL atau log.

3. **Pembersihan file upload saat CSRF ditolak:**
   - Pada route upload bukti (`achievements.routes.js` dan `trainings.routes.js`), ditambahkan wrapper pembersihan ringan sebelum `csrfProtection` agar file sementara yang sudah terunggah oleh `multer` langsung dihapus jika token CSRF ditolak (`403`), tanpa mengubah `src/middleware/csrf.js` maupun `src/middleware/upload.js` milik Anggota 1.

4. **File yang dijaga tetap tidak diubah:**
   - `package.json`, `package-lock.json`, `schema.sql`, `src/shared/i18n.js`, `src/middleware/*`, `src/views/home.ejs`, serta seluruh modul milik Anggota 1 (`auth`, `profile`, `language`).

### Menjalankan Tes Otomatis Anggota 2

```powershell
node --test tests/achievements/achievements.test.js tests/organizations/organizations.test.js tests/trainings/trainings.test.js tests/achievement-search/achievement-search.test.js
```


---

## Update Branch `feat/admin-portofolio-notifikasi` (Anggota 3)

Branch ini mengimplementasikan seluruh **5 modul kode Anggota 3 (27 route)** sesuai kontrak `PLAN.md` dan `schema.sql`:

1. **Dashboard Admin (`src/modules/admin-dashboard/`):** `GET /admin/dashboard` (statistik mahasiswa aktif, portofolio publik, status verifikasi prestasi, prestasi per kategori, dan mahasiswa per program studi; tanpa grafik tahunan).
2. **Master Data Admin (`src/modules/admin-master-data/`):** 12 route CRUD + deaktivasi (`is_active = FALSE`, tanpa `DELETE`) untuk Program Studi, Kategori Prestasi, dan Tingkat Kompetisi.
3. **Verifikasi Prestasi Admin (`src/modules/admin-verification/`):** 7 route untuk antrean review (`pending`/`verified`/`rejected`), detail prestasi, akses dokumen bukti privat dari `storage/uploads/`, verifikasi (wajib lolos validasi minimal 1 dokumen aktif & file fisik valid di disk dengan magic bytes), penolakan (wajib alasan), koreksi data admin, dan pembuatan notifikasi otomatis dalam transaksi SQL UTC.
4. **Notifikasi Mahasiswa (`src/modules/notifications/`):** 3 route (`/me/notifications`, tandai 1 dibaca, tandai semua dibaca) dengan pengecekan kepemilikan melalui `achievements.student_user_id`.
5. **Portofolio Publik & Ekspor PDF (`src/modules/portfolios/`):** 4 route publik (`/portfolios`, `/portfolio/:publicId`, `/portfolio/:publicId/photo`, `/portfolio/:publicId/pdf`) dengan aturan privasi ketat (tanpa NIM, email, maupun dokumen bukti; organisasi & pelatihan dilabeli *Diajukan Mahasiswa / Student-Submitted*).

### Catatan Perubahan Terkait `AI_RULES.md` & Koordinasi Tim

Agar fitur dapat dijalankan dan diuji secara lokal tanpa melanggar batas dependency dan skema, berikut rincian hal yang diubah serta poin yang perlu dikonfirmasi saat integrasi/merge dengan Anggota 1 & Anggota 2:

1. **File bersama milik Anggota 1 yang diubah sementara di branch ini:**
   - `src/app.js`: me-require dan me-mount 5 router Anggota 3 serta mendelegasikan `GET /` ke `portfoliosController.showHome` (ditandai komentar `Anggota 3`).
   - `src/views/partials/navbar.ejs`: menambahkan link sidebar ke `/portfolios` serta link & highlight menu admin (`/admin/dashboard`, `/admin/achievements`, `/admin/master/*`) dengan label bilingual langsung di template agar tidak mengubah `src/shared/i18n.js`.
   - `README.md`: menambahkan dokumentasi update branch ini.
   - **Tindak lanjut:** koordinasikan diff `src/app.js` dan `src/views/partials/navbar.ejs` dengan Anggota 1 sebelum merge ke branch utama.

2. **Integrasi Opsi 2 (`GET /` dan `GET /portfolios`):**
   - Query direktori portofolio sepanjang ~130 baris yang sebelumnya ditulis inline di `src/app.js` dipindahkan ke `src/modules/portfolios/portfolios.service.js` agar `GET /` dan `GET /portfolios` memakai satu sumber logika yang sama (tampilan `src/views/home.ejs` milik Anggota 1 tetap dipertahankan).
   - Sekaligus memperbaiki dua bug pada implementasi `GET /` sebelumnya: typo `\%` pada pencarian kata kunci (`q`) dan filter `category` + `year` yang kini dievaluasi bersamaan dalam satu subquery `EXISTS`.

3. **Interpretasi filter `program` saja di `/portfolios` (Pilihan B):**
   - Sesuai kesepakatan sementara di branch ini, jika pengunjung **hanya** memilih filter `program` (tanpa memilih `category` maupun `year`), seluruh portofolio publik aktif pada program studi tersebut ditampilkan (konsisten dengan perilaku `GET /`). Jika `category` dan/atau `year` dipilih, portofolio wajib memiliki minimal 1 prestasi aktif, publik, dan terverifikasi yang memenuhi seluruh filter secara bersamaan.
   - **Tindak lanjut:** konfirmasikan ke tim apakah saat merge tetap memakai perilaku ini atau memperketat ke interpretasi literal `PLAN.md` bagian 8 (mewajibkan minimal 1 prestasi terverifikasi bahkan saat hanya filter `program` yang diisi).

4. **Ekspor PDF tanpa menambah package baru (`package.json` & `package-lock.json` tidak disentuh):**
   - Mematuhi `AI_RULES.md` yang melarang menambah dependency baru tanpa persetujuan tim, ekspor `/portfolio/:publicId/pdf` saat ini menggunakan generator PDF 1.4 murni berbasis Node.js (`src/modules/portfolios/portfolio-pdf.js`).
   - **Tindak lanjut:** apabila tim menyetujui penambahan `pdfkit` di `package.json`, cukup ganti implementasi di `src/modules/portfolios/portfolio-pdf.js` tanpa mengubah route maupun controller.
