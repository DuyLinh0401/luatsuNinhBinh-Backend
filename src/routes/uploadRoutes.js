const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { protect } = require('../middlewares/authMiddleware');
const { hasPermission } = require('../utils/permissions');
const { uploadMedia } = require('../utils/cloudinary');

const router = express.Router();

// Tài liệu (PDF/Word/Excel) lưu trên server: Cloudinary bản miễn phí chặn phát PDF và
// trang chi tiết cần nhúng PDF. Ảnh và video lưu trên Cloudinary.
const UPLOAD_ROOT = path.join(__dirname, '../../uploads');
const TMP_DIR = path.join(os.tmpdir(), 'lawnb-uploads');

const MB = 1024 * 1024;
// Giới hạn theo gói miễn phí của Cloudinary: ảnh 10MB, video 100MB
const LIMITS = { image: 10 * MB, video: 100 * MB, document: 20 * MB };

// Không nhận SVG/HTML để tránh XSS
const ALLOWED = {
  '.pdf': { mime: 'application/pdf', kind: 'document' },
  '.doc': { mime: 'application/msword', kind: 'document' },
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'document' },
  '.xls': { mime: 'application/vnd.ms-excel', kind: 'document' },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'document' },
  '.jpg': { mime: 'image/jpeg', kind: 'image' },
  '.jpeg': { mime: 'image/jpeg', kind: 'image' },
  '.png': { mime: 'image/png', kind: 'image' },
  '.webp': { mime: 'image/webp', kind: 'image' },
  '.gif': { mime: 'image/gif', kind: 'image' },
  '.mp4': { mime: 'video/mp4', kind: 'video' },
  '.webm': { mime: 'video/webm', kind: 'video' },
  '.mov': { mime: 'video/quicktime', kind: 'video' }
};

const typeOf = (name) => ALLOWED[path.extname(name).toLowerCase()];
const sizeLabel = (bytes) => `${bytes / MB}MB`;

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => fs.mkdir(TMP_DIR, { recursive: true }, (err) => cb(err, TMP_DIR)),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    }
  }),
  limits: { fileSize: LIMITS.video, files: 10 },
  fileFilter: (req, file, cb) => {
    if (!typeOf(file.originalname)) {
      const ext = path.extname(file.originalname).toLowerCase();
      return cb(new Error(`Định dạng ${ext || 'không xác định'} không được hỗ trợ`));
    }
    cb(null, true);
  }
});

// Ai được tạo nội dung thì được upload file đính kèm
const canUpload = (req, res, next) => {
  const allowed = ['POST', 'LEGAL_DOCUMENT', 'PAGE', 'BANNER', 'LAWYER', 'EVENT', 'BOARD', 'CATEGORY', 'SETTING']
    .some((r) => hasPermission(req.user, r, 'CREATE') || hasPermission(req.user, r, 'UPDATE'));
  if (!allowed) return res.status(403).json({ success: false, message: 'Bạn không có quyền tải tệp lên' });
  next();
};

const removeQuietly = (filePath) => fs.promises.unlink(filePath).catch(() => {});

// Tài liệu: chuyển từ thư mục tạm sang uploads/YYYY/MM
const storeDocument = async (file) => {
  const now = new Date();
  const dir = path.join(UPLOAD_ROOT, `${now.getFullYear()}`, `${now.getMonth() + 1}`.padStart(2, '0'));
  await fs.promises.mkdir(dir, { recursive: true });
  const target = path.join(dir, file.filename);
  await fs.promises.rename(file.path, target).catch(async () => {
    // Thư mục tạm khác ổ đĩa => rename lỗi, chép rồi xóa
    await fs.promises.copyFile(file.path, target);
    await removeQuietly(file.path);
  });
  return `/uploads/${path.relative(UPLOAD_ROOT, target).split(path.sep).join('/')}`;
};

const storeFile = async (file) => {
  const type = typeOf(file.originalname);
  // multer giữ originalname ở latin1, đổi lại UTF-8 để giữ tên tiếng Việt
  const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const base = { fileName, mimeType: type.mime, size: file.size, kind: type.kind };

  if (type.kind === 'document') {
    return { ...base, fileUrl: await storeDocument(file), storage: 'local' };
  }
  try {
    const media = await uploadMedia(file.path, type.kind, file.size);
    return { ...base, fileUrl: media.url, publicId: media.publicId, storage: 'cloudinary' };
  } finally {
    await removeQuietly(file.path);
  }
};

// POST /api/uploads — multipart, field "files" (tối đa 10 tệp)
router.post('/', protect, canUpload, (req, res) => {
  upload.array('files', 10)(req, res, async (err) => {
    const files = req.files || [];
    if (err) {
      files.forEach((f) => removeQuietly(f.path));
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `Tệp vượt quá ${sizeLabel(LIMITS.video)}`
        : err.message || 'Lỗi tải tệp';
      return res.status(400).json({ success: false, message });
    }
    if (!files.length) return res.status(400).json({ success: false, message: 'Chưa chọn tệp' });

    const tooBig = files.find((f) => f.size > LIMITS[typeOf(f.originalname).kind]);
    if (tooBig) {
      files.forEach((f) => removeQuietly(f.path));
      const kind = typeOf(tooBig.originalname).kind;
      const label = { image: 'Ảnh', video: 'Video', document: 'Tài liệu' }[kind];
      return res.status(400).json({ success: false, message: `${label} "${Buffer.from(tooBig.originalname, 'latin1').toString('utf8')}" vượt quá ${sizeLabel(LIMITS[kind])}` });
    }

    try {
      const stored = [];
      for (const file of files) stored.push(await storeFile(file));
      res.status(201).json({ success: true, data: stored });
    } catch (error) {
      files.forEach((f) => removeQuietly(f.path));
      console.error('Upload error:', error);
      const status = error.status || 502;
      res.status(status).json({
        success: false,
        message: error.status ? error.message : `Không tải được lên Cloudinary: ${error.message || 'lỗi không xác định'}`
      });
    }
  });
});

module.exports = { router, UPLOAD_ROOT, LIMITS };
