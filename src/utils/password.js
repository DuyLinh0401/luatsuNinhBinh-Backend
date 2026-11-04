const crypto = require('crypto');

// Bỏ các ký tự dễ nhầm (0/O, 1/l/I) vì mật khẩu được gõ lại từ email
const SETS = {
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  lower: 'abcdefghijkmnopqrstuvwxyz',
  digit: '23456789',
  symbol: '@#$%&*!?'
};

const pick = (chars) => chars[crypto.randomInt(chars.length)];

// Mật khẩu tạm ngẫu nhiên, luôn có đủ chữ hoa, chữ thường, số và ký hiệu
const generatePassword = (length = 12) => {
  const all = Object.values(SETS).join('');
  const chars = Object.values(SETS).map(pick);
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
};

// Trả về thông báo lỗi đầu tiên, hoặc null nếu mật khẩu hợp lệ
const passwordPolicyError = (password) => {
  if (typeof password !== 'string' || password.length < 8) return 'Mật khẩu phải có ít nhất 8 ký tự';
  if (password.length > 72) return 'Mật khẩu không được dài quá 72 ký tự';
  if (!/[a-z]/.test(password)) return 'Mật khẩu phải có chữ thường';
  if (!/[A-Z]/.test(password)) return 'Mật khẩu phải có chữ hoa';
  if (!/\d/.test(password)) return 'Mật khẩu phải có chữ số';
  return null;
};

module.exports = { generatePassword, passwordPolicyError };
