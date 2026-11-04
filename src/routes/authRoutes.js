const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const {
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
} = require('../controllers/authController');

router.post('/login', login);
router.post('/login/2fa', loginTwoFactor);
router.post('/refresh-token', refreshToken);
router.post('/logout', protect, logout);
router.get('/me', protect, getCurrentUser);
router.post('/change-password', protect, changePassword);

// Xác thực 2 bước của chính người đang đăng nhập
router.post('/2fa/setup', protect, setupTwoFactor);
router.post('/2fa/enable', protect, enableTwoFactor);
router.post('/2fa/disable', protect, disableTwoFactor);
router.post('/2fa/backup-codes', protect, regenerateBackupCodes);

module.exports = router;
