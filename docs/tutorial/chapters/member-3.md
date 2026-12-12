# Bab Anggota 3: Admin, Portofolio Publik, dan Notifikasi

Bab ini menjelaskan modul yang menjadi tanggung jawab Anggota 3: verifikasi prestasi, master data, dashboard admin, direktori dan halaman portofolio publik, ekspor PDF, serta notifikasi mahasiswa.

## Cakupan modul

- `src/modules/admin-verification/` menampilkan antrean review, detail prestasi, bukti privat, koreksi data, serta aksi verifikasi atau penolakan.
- `src/modules/admin-master-data/` mengelola program studi, kategori prestasi, dan tingkat kompetisi. Kode kategori dan tingkat kompetisi tetap stabil setelah dibuat. Data yang sudah direferensikan dinonaktifkan, bukan dihapus.
- `src/modules/admin-dashboard/` menghitung mahasiswa aktif dan prestasi aktif per kategori.
- `src/modules/portfolios/` menyediakan direktori, detail publik, foto profil publik, dan PDF portofolio.
- `src/modules/notifications/` menampilkan notifikasi hasil review dan menandai notifikasi telah dibaca.

Setiap router memakai path lengkap sesuai kontrak di `PLAN.md` dan diekspor sebagai Express router. Anggota 1 memasang router tersebut di `src/app.js`; file entry point dan middleware bersama tetap dikelola Anggota 1.

## Aturan review dan bukti

Prestasi hanya dapat diverifikasi atau ditolak saat statusnya `pending`. Penolakan wajib menyimpan alasan. Verifikasi membutuhkan setidaknya satu dokumen bukti yang aktif, berada di `storage/uploads/`, berukuran 1 sampai 5 MiB, cocok dengan metadata tipe file, dan mempunyai signature PDF/JPEG/PNG yang sesuai. Pembaruan status dan pembuatan notifikasi dilakukan dalam satu transaksi database.

Bukti dibuka melalui route admin terautentikasi. Route tidak melayani file langsung dari folder publik. Koreksi admin mempertahankan status verifikasi yang ada. Perubahan pada prestasi terverifikasi juga memperbarui reviewer dan waktu review.

## Privasi portofolio

Direktori hanya menampilkan profil yang portofolionya publik dan akunnya aktif, serta memiliki minimal satu prestasi aktif, publik, dan terverifikasi yang sesuai semua filter. Filter memakai ID program, kode kategori, tahun, dan halaman; jumlah data per halaman ditetapkan 10.

Halaman publik dan PDF hanya memuat informasi profil yang diizinkan dan item yang aktif serta dipilih untuk publik. NIM, email, path penyimpanan, dan file bukti tidak dimasukkan ke halaman publik atau PDF. Pengalaman organisasi dan pelatihan diberi label sebagai data yang dikirim mahasiswa, bukan data yang diverifikasi admin. Foto publik hanya dikirim melalui route khusus saat portofolio pemilik masih publik.

PDF dibuat menggunakan modul Node.js bawaan, tanpa menambah dependency. Karakter yang tidak didukung font standar PDF diubah menjadi teks ASCII sederhana.

## Integrasi aplikasi

Router memakai modul bersama sesuai struktur di `PLAN.md`:

- `src/config/database.js` mengekspor pool MySQL Promise yang mendukung `execute()` dan `getConnection()`.
- `src/middleware/require-auth.js` mengekspor middleware autentikasi.
- `src/middleware/require-role.js` mengekspor fungsi `requireRole(role)` dan memastikan data pengguna tepercaya tersedia di `req.user` dengan `id` dan `role`.
- Middleware CSRF dipasang oleh aplikasi sebelum router. Form mengirim token lewat field `_csrf`; view membaca token dari local `csrfToken`.

Sebelum menjalankan aplikasi, cocokkan bentuk export middleware bersama dan local CSRF dengan implementasi Anggota 1. Jangan mengubah schema atau menambah package dari bab ini.

## Route yang disediakan

Route admin mencakup `/admin/dashboard`, `/admin/achievements`, seluruh route detail, review, koreksi, dan dokumen admin, serta route CRUD/nonaktif master data di `/admin/master/...`. Route publik mencakup `/portfolios`, `/portfolio/:publicId`, `/portfolio/:publicId/photo`, dan `/portfolio/:publicId/pdf`. Route mahasiswa mencakup `/me/notifications`, `/me/notifications/:notificationId/read`, dan `/me/notifications/read-all`.

## Status pemeriksaan

Langkah integrasi, render EJS, database, dan alur browser belum dijalankan di sini. Tandai sebagai belum teruji sampai source aplikasi bersama, konfigurasi koneksi MySQL, dan middleware tersedia. Jalankan skema pada database lokal kosong sesuai instruksi proyek sebelum mencoba route yang memerlukan data.

## Menjalankan unit test Anggota 3

Dari root repository di PowerShell, jalankan:

```powershell
$testFiles = Get-ChildItem tests -Recurse -File -Filter '*.test.js' | ForEach-Object { $_.FullName }
node --test $testFiles
```

Baris pertama mencari file `*.test.js` di bawah `tests/` dan menyimpan path-nya di `$testFiles`. Baris kedua meminta test runner bawaan Node.js menjalankan file tersebut. Unit test ini tidak memerlukan `npm install`, package test tambahan, atau database karena koneksi database dimock.

Test mencakup validasi data dan bukti, transaksi keputusan review beserta notifikasinya, operasi master data, statistik dashboard, kepemilikan notifikasi, filter dan privasi portofolio, struktur PDF, serta kontrak route terhadap `PLAN.md`.

**Batas cakupan:** mock database tidak membuktikan query terhadap server MySQL nyata. Test ini juga belum menguji render EJS, middleware autentikasi/CSRF yang sebenarnya, atau alur browser. Lakukan tes integrasi setelah konfigurasi database, aplikasi Express, dan middleware bersama tersedia.

**Hasil run terakhir di workspace ini:** 31 test lulus, 0 gagal pada Node.js v24.16.0. Target proyek adalah Node.js v26.14.0, jadi hasil dengan versi target belum diverifikasi.
