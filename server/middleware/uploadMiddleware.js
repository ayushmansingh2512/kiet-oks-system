import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md', '.csv', '.json', '.docx']);
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function createUploader(subDir) {
  const targetDir = path.resolve('uploads', subDir);
  fs.mkdirSync(targetDir, { recursive: true });

  const storage = multer.diskStorage({
    destination(_req, _file, cb) {
      cb(null, targetDir);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeBase = path
        .basename(file.originalname || 'file', ext)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 60);
      cb(null, `${Date.now()}-${safeBase}${ext}`);
    },
  });

  function fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      const err = new Error(
        `Unsupported file type '${ext}'. Allowed: ${[...ALLOWED_EXTENSIONS].join(', ')}`
      );
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  }

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_FILE_SIZE_BYTES },
  });
}
