const fs = require('node:fs/promises');
const path = require('node:path');

async function withEvidenceFile(contents, callback) {
  const root = path.resolve(process.cwd(), 'storage', 'uploads');
  await fs.mkdir(root, { recursive: true });
  const directory = await fs.mkdtemp(path.join(root, 'member3-test-'));
  const filename = path.join(directory, 'evidence.pdf');
  const bytes = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
  await fs.writeFile(filename, bytes);
  const document = {
    storage_path: path.relative(process.cwd(), filename),
    mime_type: 'application/pdf',
    file_size_bytes: bytes.length,
  };
  try {
    return await callback({ filename, document, bytes });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

module.exports = { withEvidenceFile };
