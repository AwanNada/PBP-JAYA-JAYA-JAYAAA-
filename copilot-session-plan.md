# Rencana Penyusunan `PLAN.md`

## Tujuan

Menyiapkan satu dokumen spesifikasi teknis yang menjadi sumber kebenaran bersama untuk proyek Student Achievement and Portfolio System. Dokumen akhir akan ditujukan ke root proyek baru `D:\PBP Harus Kelar`; repository `Project-UAS-RPLLanjut` tidak digunakan. Pada tahap ini hanya rencana yang disusun—belum membuat folder proyek, `PLAN.md` di root, kode aplikasi, atau file database.

## Pendekatan

Gunakan **Node.js + Express + EJS + MySQL**. Aplikasi dirender dari server agar halaman, backend, autentikasi, dan CRUD berada dalam satu aplikasi yang relatif mudah dijalankan secara lokal. Gunakan Express routes sebagai antarmuka internal aplikasi; tidak memerlukan layanan API pihak ketiga berbayar. Bila diperlukan, modul dapat menyediakan endpoint JSON internal.

Dokumen root akan menetapkan struktur folder modular dengan batas kepemilikan yang jelas untuk tiga anggota, satu skema database bersama, kontrak route dan nama file, serta aturan AI yang berlaku untuk model apa pun.

## Keputusan yang Sudah Dikonfirmasi

- **Stack:** Express + EJS + MySQL.
- **Visibilitas portofolio:** dapat dibuka publik; hanya profil yang dipilih untuk publik dan prestasi terverifikasi yang boleh tampil. NIM, email, dan dokumen bukti tetap privat.
- **Akun:** pendaftaran publik hanya membuat akun mahasiswa. Akun admin disediakan saat setup/seed; bukan pilihan role di formulir register publik.
- **Upload bukti:** simpan file di `storage/uploads/`, maksimum 5 MB per file, hanya PDF/JPG/PNG. Simpan metadata dan path di database; bukti tidak boleh diakses publik tanpa izin.
- **Empat paket bonus:** (1) statistik jumlah mahasiswa dan prestasi per kategori, tanpa grafik tahunan; (2) ekspor portofolio PDF; (3) filter tambahan program studi/kategori/tahun menggantikan QR Code; (4) pagination dan notifikasi status verifikasi.
- **Database:** satu skema kanonis yang dikoordinasikan Anggota 1. Anggota 2 dan 3 memberi kebutuhan modul, bukan membuat skema terpisah.
- **Lokasi tujuan:** `D:\PBP Harus Kelar`; tidak menyentuh repository lama.

## Rencana Pekerjaan

1. Mengubah spesifikasi tugas dan keputusan tim menjadi kebutuhan, batasan, serta asumsi yang eksplisit.
2. Menetapkan struktur folder dan pembagian file per anggota, termasuk aturan agar entry point aplikasi dan file bersama tidak diedit paralel tanpa koordinasi.
3. Merancang skema SQL final: tabel, tipe data, kunci utama/asing, indeks, enum status/kategori, aturan unik, dan relasi. Cakup akun, profil, program studi, prestasi, dokumen bukti, organisasi, pelatihan/seminar, dan notifikasi.
4. Menetapkan kontrak halaman/route Express untuk autentikasi/profil, prestasi/kegiatan, admin/verifikasi, portofolio publik, pencarian, serta fitur bonus; tandai kepemilikan modul dan penamaan file.
5. Menulis aturan coding dan dokumentasi universal untuk semua AI: jangan menebak kontrak, cek sumber kebenaran, perubahan lintas modul harus dikoordinasikan, validasi input/otorisasi/upload, hindari rahasia dan dependensi tanpa persetujuan, serta laporkan pengujian dengan jujur.
6. Menyusun konten akhir sebagai `PLAN.md` di root proyek baru setelah rencana ini disetujui; periksa konsistensi nama, relasi, route, dan fitur sebelum menyerahkan.

## Catatan dan Batasan

- Belum ada repository proyek baru yang diperiksa. Karena itu, rencana ini berangkat dari spesifikasi PDF dan keputusan percakapan; tidak mengasumsikan struktur kode yang sudah ada.
- `PLAN.md` final perlu cukup rinci agar tiga branch dapat bekerja paralel tanpa membuat kontrak tabel, kolom, route, atau nama file yang berbeda.
- Implementasi aplikasi dan pembuatan `schema.sql` sebagai file terpisah bukan bagian dari langkah saat ini; dokumen final akan memuat rancangan SQL yang siap dijadikan acuan.
- Batas teknis yang belum ditetapkan eksplisit (misalnya jumlah item per halaman dan versi runtime) akan diberi nilai awal yang sederhana dan dicatat sebagai keputusan arsitektur, bukan dibiarkan berbeda antaranggota.
- Setelah persetujuan rencana, pembuatan file di `D:\PBP Harus Kelar` tetap menunggu instruksi untuk mulai bekerja.
