// Xác thực 2 bước bằng TOTP (Google Authenticator, Microsoft Authenticator, Authy...)
const crypto = require('crypto');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');

const ISSUER = 'Đoàn Luật sư Ninh Bình';
const STEP_SECONDS = 30;
const BACKUP_CODE_COUNT = 8;

// Chấp nhận lệch ±1 bước (30 giây) do đồng hồ điện thoại
authenticator.options = { step: STEP_SECONDS, window: 1 };

// --- Mã hóa secret trước khi lưu DB (AES-256-GCM) ---
const encryptionKey = () => {
  const source = process.env.TWO_FACTOR_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!source) throw new Error('Thiếu TWO_FACTOR_ENCRYPTION_KEY trong .env');
  return crypto.createHash('sha256').update(source).digest();
};

const encryptSecret = (secret) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
};

const decryptSecret = (stored) => {
  const [iv, tag, data] = stored.split('.').map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
};

// --- Thiết lập ---
const createSetup = async (user) => {
  const secret = authenticator.generateSecret(20);
  const otpauthUrl = authenticator.keyuri(user.email || user.username, ISSUER, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240 });
  return { secret, encrypted: encryptSecret(secret), otpauthUrl, qrDataUrl };
};

// --- Kiểm tra mã 6 số ---
// Trả về bước thời gian của mã nếu hợp lệ (và chưa dùng), ngược lại null
const verifyTotp = (encryptedSecret, code, lastStep) => {
  const token = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(token) || !encryptedSecret) return null;
  const delta = authenticator.checkDelta(token, decryptSecret(encryptedSecret));
  if (delta === null) return null;
  const step = Math.floor(Date.now() / 1000 / STEP_SECONDS) + delta;
  // Mã đã dùng ở lần đăng nhập trước (hoặc mã cũ hơn) không được dùng lại
  if (lastStep !== null && lastStep !== undefined && step <= lastStep) return null;
  return step;
};

// --- Mã dự phòng (dạng ABCD-EFGH), lưu dạng băm ---
const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const normalizeBackupCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashBackupCode = (code) => crypto.createHash('sha256').update(normalizeBackupCode(code)).digest('hex');

const generateBackupCodes = () =>
  Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const chars = Array.from(crypto.randomBytes(8), (b) => BACKUP_ALPHABET[b % BACKUP_ALPHABET.length]).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });

// Mã TOTP có 6 chữ số, mã dự phòng có 8 ký tự => phân biệt theo độ dài
const isBackupCodeFormat = (code) => normalizeBackupCode(code).length === 8;

// Trả về danh sách mã băm còn lại nếu mã dự phòng đúng, ngược lại null
const consumeBackupCode = (hashedCodes, code) => {
  if (!isBackupCodeFormat(code)) return null;
  const hashed = hashBackupCode(code);
  if (!hashedCodes.includes(hashed)) return null;
  return hashedCodes.filter((h) => h !== hashed);
};

// Dữ liệu ghi vào user khi tắt / gỡ 2FA
const TWO_FACTOR_RESET = { twoFactorEnabled: false, twoFactorSecret: null, twoFactorBackupCodes: [], twoFactorLastStep: null };

module.exports = {
  TWO_FACTOR_RESET,
  createSetup,
  verifyTotp,
  generateBackupCodes,
  hashBackupCode,
  consumeBackupCode,
  isBackupCodeFormat
};
