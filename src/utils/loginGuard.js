// Giới hạn đăng nhập sai: theo tài khoản (lưu DB) và theo địa chỉ IP (trong bộ nhớ)
const crypto = require('crypto');
const prisma = require('./prisma');
const { HttpError } = require('./http');

const MAX_FAILED_PER_ACCOUNT = 5;
const ACCOUNT_LOCK_MINUTES = 15;
// Đếm lại từ đầu nếu lần sai gần nhất đã quá lâu
const FAILURE_WINDOW_MINUTES = 15;

const MAX_FAILED_PER_IP = 20;
const IP_WINDOW_MS = 15 * 60 * 1000;

const minutesLeft = (until) => Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));

// --- Theo IP: chặn dò mật khẩu hàng loạt trên nhiều tài khoản ---
const ipFailures = new Map(); // ip -> [thời điểm sai]

const recentIpFailures = (ip) => {
  const cutoff = Date.now() - IP_WINDOW_MS;
  const list = (ipFailures.get(ip) || []).filter((t) => t > cutoff);
  if (list.length) ipFailures.set(ip, list);
  else ipFailures.delete(ip);
  return list;
};

const assertIpAllowed = (ip) => {
  const list = recentIpFailures(ip);
  if (list.length >= MAX_FAILED_PER_IP) {
    const until = new Date(list[0] + IP_WINDOW_MS);
    throw new HttpError(429, `Đăng nhập sai quá nhiều lần từ thiết bị này. Vui lòng thử lại sau ${minutesLeft(until)} phút.`);
  }
};

const recordIpFailure = (ip) => {
  ipFailures.set(ip, [...recentIpFailures(ip), Date.now()]);
};

// --- Theo tài khoản ---
const lockMessage = (until) =>
  `Tài khoản tạm khóa đăng nhập do nhập sai nhiều lần. Vui lòng thử lại sau ${minutesLeft(until)} phút hoặc liên hệ quản trị viên.`;

const assertAccountNotLocked = (user) => {
  if (user.lockedUntil && user.lockedUntil > new Date()) throw new HttpError(429, lockMessage(user.lockedUntil));
};

// Ghi nhận một lần sai (mật khẩu hoặc mã 2FA). Trả về thời điểm mở khóa nếu vừa bị khóa.
const recordAccountFailure = async (user) => {
  const now = new Date();
  const stale = !user.lastFailedLoginAt || now - user.lastFailedLoginAt > FAILURE_WINDOW_MINUTES * 60000;
  const count = (stale ? 0 : user.failedLoginCount) + 1;

  if (count >= MAX_FAILED_PER_ACCOUNT) {
    const lockedUntil = new Date(now.getTime() + ACCOUNT_LOCK_MINUTES * 60000);
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lastFailedLoginAt: now, lockedUntil }
    });
    return lockedUntil;
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: count, lastFailedLoginAt: now } });
  return null;
};

const LOGIN_GUARD_RESET = { failedLoginCount: 0, lastFailedLoginAt: null, lockedUntil: null };

// --- Thiết bị quen ---
// Tên đăng nhập của luật sư (số thẻ, số CCHN) là thông tin công khai trên trang tra cứu, nên ai cũng
// có thể cố tình nhập sai để khoá tài khoản người khác. Thiết bị đã đăng nhập thành công giữ một mã
// ngẫu nhiên (server chỉ lưu bản băm); từ thiết bị đó, khoá tài khoản không áp dụng và nhập sai không
// tính vào khoá tài khoản (giới hạn theo IP vẫn áp dụng). Mã này không thay được mật khẩu hay 2FA.
const MAX_TRUSTED_DEVICES = 10;
const hashDevice = (token) => crypto.createHash('sha256').update(token).digest('hex');

const isTrustedDevice = (user, token) =>
  typeof token === 'string' && token.length >= 32 && token.length <= 128 &&
  (user?.trustedDevices || []).includes(hashDevice(token));

// Sau khi đăng nhập thành công: giữ mã cũ nếu thiết bị đã quen, không thì cấp mã mới.
// Trả về mã gửi cho thiết bị và danh sách băm cần lưu (mới nhất trước, tối đa MAX_TRUSTED_DEVICES).
const rememberDevice = (user, token) => {
  const deviceToken = isTrustedDevice(user, token) ? token : crypto.randomBytes(32).toString('base64url');
  const hash = hashDevice(deviceToken);
  const trustedDevices = [hash, ...(user.trustedDevices || []).filter((h) => h !== hash)].slice(0, MAX_TRUSTED_DEVICES);
  return { deviceToken, trustedDevices };
};

module.exports = {
  isTrustedDevice,
  rememberDevice,
  MAX_FAILED_PER_ACCOUNT,
  ACCOUNT_LOCK_MINUTES,
  assertIpAllowed,
  recordIpFailure,
  assertAccountNotLocked,
  recordAccountFailure,
  lockMessage,
  LOGIN_GUARD_RESET
};
