const bcrypt = require('bcryptjs');
const prisma = require('../utils/prisma');
const { generateTokens, verifyRefreshToken, generateTwoFactorChallenge, verifyTwoFactorChallenge } = require('../utils/jwt');
const { ROLE_PERMISSION_INCLUDE, toAuthUser, isTwoFactorRequired } = require('../utils/permissions');
const { HttpError, asyncHandler } = require('../utils/http');
const { passwordPolicyError } = require('../utils/password');
const {
  assertIpAllowed,
  recordIpFailure,
  assertAccountNotLocked,
  recordAccountFailure,
  lockMessage,
  isTrustedDevice,
  rememberDevice,
  LOGIN_GUARD_RESET
} = require('../utils/loginGuard');
const {
  TWO_FACTOR_RESET,
  createSetup,
  verifyTotp,
  generateBackupCodes,
  hashBackupCode,
  consumeBackupCode,
  isBackupCodeFormat
} = require('../utils/twoFactor');
const { sendLoginLocked, sendTwoFactorChanged, notify } = require('../utils/mailer');

const INVALID_LOGIN = 'Sai thông tin đăng nhập hoặc mật khẩu';
const INVALID_CODE = 'Mã xác thực không đúng hoặc đã hết hạn';
const CHALLENGE_EXPIRED = 'Phiên xác thực đã hết hạn, vui lòng đăng nhập lại';

// Một ô "tài khoản" nhận: tên đăng nhập, email, số CCHN hoặc số thẻ luật sư (của hồ sơ luật sư liên kết)
const findUserByIdentifier = async (identifier) => {
  const value = identifier.trim();
  const insensitive = { equals: value, mode: 'insensitive' };
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { username: insensitive },
        { email: insensitive },
        { lawyerProfile: { is: { certificateNumber: insensitive } } },
        { lawyerProfile: { is: { cardNumber: insensitive } } }
      ]
    },
    include: ROLE_PERMISSION_INCLUDE,
    take: 2
  });
  // Khớp nhiều tài khoản (vd. "Admin" và "admin", hoặc số thẻ trùng tên đăng nhập người khác)
  // => chỉ chấp nhận khi tên đăng nhập trùng khít, tránh đăng nhập nhầm tài khoản
  if (users.length > 1) return users.find((u) => u.username === value) || null;
  return users[0] || null;
};

// Ghi nhận đăng nhập sai (mật khẩu hoặc mã 2FA); sai quá giới hạn thì tạm khóa và báo qua email.
// Từ thiết bị quen: chỉ tính theo IP, không góp vào khoá tài khoản.
const failLogin = async (req, user, message, trusted = false) => {
  recordIpFailure(req.ip);
  if (user && !trusted) {
    const lockedUntil = await recordAccountFailure(user);
    if (lockedUntil) {
      notify(() => sendLoginLocked(user, lockedUntil, req.ip));
      throw new HttpError(429, lockMessage(lockedUntil));
    }
  }
  throw new HttpError(401, message);
};

// Đăng nhập thành công: cấp token, ghi nhớ thiết bị, xóa bộ đếm sai.
// Từ thiết bị quen thì giữ nguyên bộ đếm / khoá: khoá đang chặn kẻ dò mật khẩu ở thiết bị lạ,
// chủ tài khoản đăng nhập không được mở lại thêm lượt đoán cho họ.
const issueSession = async (req, res, user, extraData = {}, trusted = false) => {
  const tokens = generateTokens(user);
  const { deviceToken, trustedDevices } = rememberDevice(user, req.body.deviceToken);
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      refreshToken: tokens.refreshToken, lastLogin: new Date(), trustedDevices,
      ...(!trusted && LOGIN_GUARD_RESET), ...extraData
    },
    include: ROLE_PERMISSION_INCLUDE
  });
  res.json({ success: true, data: { user: toAuthUser(updated), ...tokens, deviceToken } });
};

// Bước 1: tài khoản + mật khẩu. Tài khoản đã bật 2FA nhận challengeToken để sang bước 2.
const login = asyncHandler(async (req, res) => {
  const { username, password } = req.body;
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
    throw new HttpError(400, 'Nhập tài khoản và mật khẩu');
  }
  assertIpAllowed(req.ip);

  const user = await findUserByIdentifier(username);
  const trusted = isTrustedDevice(user, req.body.deviceToken);
  if (user && !trusted) assertAccountNotLocked(user);
  if (!user || !(await bcrypt.compare(password, user.password))) await failLogin(req, user, INVALID_LOGIN, trusted);
  if (!user.isActive) throw new HttpError(403, 'Tài khoản đã bị khóa');

  if (user.twoFactorEnabled) {
    // Chưa xóa bộ đếm sai: nếu không, kẻ biết mật khẩu có thể đoán mã 2FA vô hạn
    return res.json({ success: true, data: { twoFactorRequired: true, challengeToken: generateTwoFactorChallenge(user) } });
  }
  await issueSession(req, res, user, {}, trusted);
}, 'Lỗi đăng nhập');

// Bước 2: mã 6 số từ ứng dụng xác thực, hoặc một mã dự phòng
const loginTwoFactor = asyncHandler(async (req, res) => {
  const { challengeToken, code } = req.body;
  if (!code) throw new HttpError(400, 'Nhập mã xác thực');
  assertIpAllowed(req.ip);

  const decoded = verifyTwoFactorChallenge(challengeToken);
  if (!decoded) throw new HttpError(401, CHALLENGE_EXPIRED, 'TWO_FACTOR_CHALLENGE_EXPIRED');
  const user = await prisma.user.findUnique({ where: { id: decoded.id }, include: ROLE_PERMISSION_INCLUDE });
  const passwordChangedSince = user?.passwordChangedAt && decoded.iat < Math.floor(user.passwordChangedAt.getTime() / 1000);
  if (!user || !user.isActive || !user.twoFactorEnabled || passwordChangedSince) {
    throw new HttpError(401, CHALLENGE_EXPIRED, 'TWO_FACTOR_CHALLENGE_EXPIRED');
  }
  const trusted = isTrustedDevice(user, req.body.deviceToken);
  if (!trusted) assertAccountNotLocked(user);

  let extraData = null;
  if (isBackupCodeFormat(code)) {
    const remaining = consumeBackupCode(user.twoFactorBackupCodes, code);
    if (remaining) extraData = { twoFactorBackupCodes: remaining };
  } else {
    const step = verifyTotp(user.twoFactorSecret, code, user.twoFactorLastStep);
    if (step !== null) extraData = { twoFactorLastStep: step };
  }
  if (!extraData) await failLogin(req, user, INVALID_CODE, trusted);

  await issueSession(req, res, user, extraData, trusted);
}, 'Lỗi xác thực 2 bước');

const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) return res.status(401).json({ success: false, message: 'Refresh token không hợp lệ' });

    const user = await prisma.user.findUnique({ where: { id: decoded.id } });
    if (!user || !user.isActive || user.refreshToken !== refreshToken) {
      return res.status(401).json({ success: false, message: 'Refresh token không hợp lệ' });
    }

    const tokens = generateTokens(user);
    await prisma.user.update({ where: { id: user.id }, data: { refreshToken: tokens.refreshToken } });
    res.json({ success: true, data: tokens });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi refresh token' });
  }
};

// Đăng xuất: huỷ refresh token và mọi access token đã cấp (kể cả token bị lộ chưa hết hạn).
// Hệ thống chỉ giữ một refresh token mỗi tài khoản, nên đăng xuất vốn đã kết thúc phiên trên mọi thiết bị.
const logout = async (req, res) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { refreshToken: null, sessionsRevokedAt: new Date() } });
  res.json({ success: true, message: 'Đăng xuất thành công' });
};

const getCurrentUser = async (req, res) => {
  res.json({ success: true, data: toAuthUser(req.user) });
};

// Đổi mật khẩu (bắt buộc ở lần đăng nhập đầu với mật khẩu tạm)
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || !currentPassword) throw new HttpError(400, 'Nhập mật khẩu hiện tại');

  const policy = passwordPolicyError(newPassword);
  if (policy) throw new HttpError(400, policy);

  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(currentPassword, user.password))) throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
  if (await bcrypt.compare(newPassword, user.password)) throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu hiện tại');

  // Mốc đổi mật khẩu lấy TRƯỚC khi ký token mới, để token mới không bị middleware coi là token cũ.
  // Token cũ (vd. ở thiết bị khác) hết hiệu lực.
  const changedAt = new Date();
  const hashed = await bcrypt.hash(newPassword, 10);
  const tokens = generateTokens(user);
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashed,
      mustChangePassword: false,
      passwordChangedAt: changedAt,
      refreshToken: tokens.refreshToken
    },
    include: ROLE_PERMISSION_INCLUDE
  });

  res.json({ success: true, message: 'Đổi mật khẩu thành công', data: { user: toAuthUser(updated), ...tokens } });
}, 'Lỗi đổi mật khẩu');

// ===== Quản lý xác thực 2 bước của chính mình =====

// Bắt đầu thiết lập: tạo secret mới (chưa bật cho tới khi xác nhận mã)
const setupTwoFactor = asyncHandler(async (req, res) => {
  if (req.user.twoFactorEnabled) throw new HttpError(400, 'Xác thực 2 bước đã được bật');
  const setup = await createSetup(req.user);
  await prisma.user.update({ where: { id: req.user.id }, data: { twoFactorSecret: setup.encrypted } });
  res.json({ success: true, data: { qrDataUrl: setup.qrDataUrl, secret: setup.secret, otpauthUrl: setup.otpauthUrl } });
}, 'Lỗi thiết lập xác thực 2 bước');

// Xác nhận mã đầu tiên => bật 2FA, trả về mã dự phòng (chỉ hiển thị một lần)
const enableTwoFactor = asyncHandler(async (req, res) => {
  const user = req.user;
  if (user.twoFactorEnabled) throw new HttpError(400, 'Xác thực 2 bước đã được bật');
  if (!user.twoFactorSecret) throw new HttpError(400, 'Phiên thiết lập không tồn tại, vui lòng bắt đầu lại');
  const step = verifyTotp(user.twoFactorSecret, req.body.code, null);
  if (step === null) throw new HttpError(400, 'Mã không đúng. Kiểm tra lại mã trên ứng dụng và giờ của điện thoại.');

  const backupCodes = generateBackupCodes();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorEnabled: true, twoFactorLastStep: step, twoFactorBackupCodes: backupCodes.map(hashBackupCode) },
    include: ROLE_PERMISSION_INCLUDE
  });
  notify(() => sendTwoFactorChanged(updated, { enabled: true }));
  res.json({ success: true, message: 'Đã bật xác thực 2 bước', data: { user: toAuthUser(updated), backupCodes } });
}, 'Lỗi bật xác thực 2 bước');

// Kiểm tra mã 2FA của người đang đăng nhập (mã 6 số hoặc mã dự phòng). Trả về dữ liệu cần lưu, null nếu sai.
const checkOwnCode = (user, code, { allowBackup = true } = {}) => {
  if (allowBackup && isBackupCodeFormat(code)) {
    const remaining = consumeBackupCode(user.twoFactorBackupCodes, code);
    return remaining ? { twoFactorBackupCodes: remaining } : null;
  }
  const step = verifyTotp(user.twoFactorSecret, code, user.twoFactorLastStep);
  return step === null ? null : { twoFactorLastStep: step };
};

// Tắt 2FA (không áp dụng cho vai trò bắt buộc)
const disableTwoFactor = asyncHandler(async (req, res) => {
  const user = req.user;
  if (isTwoFactorRequired(user)) throw new HttpError(400, 'Tài khoản quản trị bắt buộc dùng xác thực 2 bước, không thể tắt');
  if (!user.twoFactorEnabled) throw new HttpError(400, 'Xác thực 2 bước chưa được bật');
  if (typeof req.body.password !== 'string' || !(await bcrypt.compare(req.body.password, user.password))) {
    throw new HttpError(400, 'Mật khẩu không đúng');
  }
  if (!checkOwnCode(user, req.body.code)) throw new HttpError(400, INVALID_CODE);

  const updated = await prisma.user.update({ where: { id: user.id }, data: TWO_FACTOR_RESET, include: ROLE_PERMISSION_INCLUDE });
  notify(() => sendTwoFactorChanged(updated, { enabled: false }));
  res.json({ success: true, message: 'Đã tắt xác thực 2 bước', data: { user: toAuthUser(updated) } });
}, 'Lỗi tắt xác thực 2 bước');

// Tạo bộ mã dự phòng mới (bộ cũ hết hiệu lực)
const regenerateBackupCodes = asyncHandler(async (req, res) => {
  const user = req.user;
  if (!user.twoFactorEnabled) throw new HttpError(400, 'Xác thực 2 bước chưa được bật');
  const verified = checkOwnCode(user, req.body.code, { allowBackup: false });
  if (!verified) throw new HttpError(400, INVALID_CODE);

  const backupCodes = generateBackupCodes();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { ...verified, twoFactorBackupCodes: backupCodes.map(hashBackupCode) },
    include: ROLE_PERMISSION_INCLUDE
  });
  res.json({ success: true, message: 'Đã tạo bộ mã dự phòng mới', data: { user: toAuthUser(updated), backupCodes } });
}, 'Lỗi tạo mã dự phòng');

module.exports = {
  login,
  loginTwoFactor,
  refreshToken,
  logout,
  getCurrentUser,
  changePassword,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  regenerateBackupCodes
};
