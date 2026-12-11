const fs = require('fs');
const path = require('path');

const ALLOWED_EVIDENCE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png'
]);

const MAX_EVIDENCE_BYTES = 5242880; // 5 MiB per PLAN.md & schema.sql

/**
 * Resolve an uploaded file path safely inside `uploadDir`, rejecting traversal attempts.
 */
function resolveSafeUploadPath(storagePath, uploadDir) {
  if (!storagePath || typeof storagePath !== 'string') {
    return null;
  }
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..')) {
    return null;
  }

  const resolvedDir = path.resolve(uploadDir);
  if (path.isAbsolute(trimmed)) {
    const resolvedInput = path.resolve(trimmed);
    if (!resolvedInput.startsWith(resolvedDir + path.sep)) {
      return null;
    }
    return resolvedInput;
  }

  const filename = path.basename(trimmed);
  if (!filename || filename === '.' || filename === '..') {
    return null;
  }

  const candidate = path.resolve(resolvedDir, filename);
  if (!candidate.startsWith(resolvedDir + path.sep)) {
    return null;
  }
  return candidate;
}

/**
 * Inspect magic bytes of the file header to verify real content format.
 */
function detectMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    return null;
  }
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

/**
 * Verify an active evidence record has an existing, non-empty, valid file on disk.
 */
function isEvidenceFileValid(doc, uploadDir) {
  if (!doc || !doc.is_active || !ALLOWED_EVIDENCE_MIMES.has(doc.mime_type)) {
    return false;
  }

  const absPath = resolveSafeUploadPath(doc.storage_path, uploadDir);
  if (!absPath || !fs.existsSync(absPath)) {
    return false;
  }

  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size < 1 || stat.size > MAX_EVIDENCE_BYTES) {
      return false;
    }

    const fd = fs.openSync(absPath, 'r');
    const header = Buffer.alloc(8);
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, header, 0, 8, 0);
    } finally {
      fs.closeSync(fd);
    }

    const detectedMime = detectMimeFromMagicBytes(header.subarray(0, bytesRead));
    return detectedMime === doc.mime_type;
  } catch (_err) {
    return false;
  }
}

/**
 * Return true only if at least one active evidence document passes disk + magic-byte validation.
 */
function hasValidActiveEvidence(documents, uploadDir) {
  return (
    Array.isArray(documents) &&
    documents.some((doc) => isEvidenceFileValid(doc, uploadDir))
  );
}

/**
 * Sanitize original filename for safe Content-Disposition header usage.
 */
function sanitizeDownloadFilename(name) {
  const clean = String(name || 'evidence')
    .replace(/[\r\n"\\/:*?<>|]/g, '_')
    .trim();
  return clean || 'evidence';
}

module.exports = {
  ALLOWED_EVIDENCE_MIMES,
  MAX_EVIDENCE_BYTES,
  resolveSafeUploadPath,
  detectMimeFromMagicBytes,
  isEvidenceFileValid,
  hasValidActiveEvidence,
  sanitizeDownloadFilename
};
