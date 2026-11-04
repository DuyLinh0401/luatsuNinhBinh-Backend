const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const { getMenu, getManagedMenu, replaceMenu } = require('../controllers/menuController');

// Protected routes (khai báo trước để /manage/... không bị /:location bắt)
router.get('/manage/:location', protect, checkPermission('MENU', 'READ'), getManagedMenu);
router.put('/:location', protect, checkPermission('MENU', 'UPDATE'), replaceMenu);

// Public routes
router.get('/:location', getMenu);

module.exports = router;
