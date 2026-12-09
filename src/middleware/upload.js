const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.resolve(__dirname, '../../storage/uploads');

function detectMimeFromMagicBytes(buffer) {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return 'application/pdf';
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.pdf', '.jpg', '.jpeg', '.png'].includes(ext) ? ext : '';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  }
});

function createUploader({ allowedMimes, maxBytes }) {
  const upload = multer({
    storage,
    limits: { fileSize: maxBytes }
  });

  return (fieldName) => (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        req.fileValidationError =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Ukuran file melebihi batas maksimum.'
            : 'Gagal mengunggah file.';
        return next();
      }

      if (!req.file) {
        return next();
      }

      try {
        const fd = fs.openSync(req.file.path, 'r');
        const header = Buffer.alloc(8);
        fs.readSync(fd, header, 0, 8, 0);
        fs.closeSync(fd);

        const detectedMime = detectMimeFromMagicBytes(header);
        if (!detectedMime || !allowedMimes.includes(detectedMime)) {
          fs.unlinkSync(req.file.path);
          req.file = null;
          req.fileValidationError = 'Format file tidak valid.';
          return next();
        }

        req.file.detectedMime = detectedMime;
        return next();
      } catch (_readErr) {
        if (req.file && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
        req.file = null;
        req.fileValidationError = 'File gagal diverifikasi.';
        return next();
      }
    });
  };
}

const uploadProfilePhoto = createUploader({
  allowedMimes: ['image/jpeg', 'image/png'],
  maxBytes: 2 * 1024 * 1024 // 2 MiB
});

const uploadEvidenceDocument = createUploader({
  allowedMimes: ['application/pdf', 'image/jpeg', 'image/png'],
  maxBytes: 5 * 1024 * 1024 // 5 MiB (5,242,880 bytes)
});

module.exports = {
  UPLOAD_DIR,
  uploadProfilePhoto,
  uploadEvidenceDocument
};