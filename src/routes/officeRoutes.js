const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getOffices, getManageOffices, getOfficeById, createOffice, updateOffice, reorderOffices, deleteOffice
} = require('../controllers/officeController');

router.get('/', getOffices);
// Trang quản trị: gồm cả văn phòng đang ẩn (dữ liệu không nhạy cảm, chỉ cần đăng nhập)
router.get('/manage', protect, getManageOffices);
router.put('/reorder', protect, checkPermission('MAP', 'UPDATE'), reorderOffices);
router.get('/:id', getOfficeById);
router.post('/', protect, checkPermission('MAP', 'CREATE'), createOffice);
router.put('/:id', protect, checkPermission('MAP', 'UPDATE'), updateOffice);
router.delete('/:id', protect, checkPermission('MAP', 'DELETE'), deleteOffice);

module.exports = router;
