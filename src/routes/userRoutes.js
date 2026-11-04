const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/authMiddleware');
const { checkPermission } = require('../middlewares/roleMiddleware');
const {
  getUsers,
  getLawyerOptions,
  createUser,
  updateUser,
  resetUserPassword,
  resetUserTwoFactor,
  unlockUserLogin,
  deleteUser,
  getRolesAndPermissions,
  updateRolePermissions
} = require('../controllers/userController');

// Tất cả routes đều yêu cầu xác thực
router.use(protect);

// Routes yêu cầu quyền MANAGE_USER
router.get('/', checkPermission('USER', 'MANAGE'), getUsers);
router.get('/lawyer-options', checkPermission('USER', 'MANAGE'), getLawyerOptions);
router.post('/', checkPermission('USER', 'MANAGE'), createUser);
router.put('/:id', checkPermission('USER', 'MANAGE'), updateUser);
router.post('/:id/reset-password', checkPermission('USER', 'MANAGE'), resetUserPassword);
router.post('/:id/reset-2fa', checkPermission('USER', 'MANAGE'), resetUserTwoFactor);
router.post('/:id/unlock-login', checkPermission('USER', 'MANAGE'), unlockUserLogin);
router.delete('/:id', checkPermission('USER', 'MANAGE'), deleteUser);

// Routes cho role và permission
router.get('/roles/permissions', checkPermission('ROLE', 'MANAGE'), getRolesAndPermissions);
router.put('/roles/:roleId/permissions', checkPermission('ROLE', 'MANAGE'), updateRolePermissions);

module.exports = router;
