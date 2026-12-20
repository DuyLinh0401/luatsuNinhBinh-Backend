const jwt = require('jsonwebtoken');

// Access token nằm trong localStorage: nếu bị lộ (vd. qua XSS) thì chỉ dùng được trong thời gian ngắn.
// Cố định trong code, không đọc JWT_EXPIRES_IN, để môi trường cũ còn đặt "7d" không kéo dài lại.
// Frontend tự làm mới bằng refresh token khi hết hạn.
const ACCESS_TOKEN_TTL = '30m';

const generateTokens = (user) => {
  const payload = { id: user.id, username: user.username, email: user.email };
  const accessToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
  const refreshToken = jwt.sign(payload, process.env.JWT_REFRESH_SECRET, { expiresIn: '30d' });
  return { accessToken, refreshToken };
};

const verifyAccessToken = (token) => {
  try { return jwt.verify(token, process.env.JWT_SECRET); } catch { return null; }
};

const verifyRefreshToken = (token) => {
  try { return jwt.verify(token, process.env.JWT_REFRESH_SECRET); } catch { return null; }
};

// Token tạm giữa bước mật khẩu và bước nhập mã 2FA. Ký bằng secret riêng
// để không thể dùng thay access token.
const challengeSecret = () => `${process.env.JWT_SECRET}:2fa-challenge`;

const generateTwoFactorChallenge = (user) =>
  jwt.sign({ id: user.id, purpose: '2fa' }, challengeSecret(), { expiresIn: '5m' });

const verifyTwoFactorChallenge = (token) => {
  try {
    const decoded = jwt.verify(token, challengeSecret());
    return decoded.purpose === '2fa' ? decoded : null;
  } catch { return null; }
};

module.exports = { generateTokens, verifyAccessToken, verifyRefreshToken, generateTwoFactorChallenge, verifyTwoFactorChallenge };