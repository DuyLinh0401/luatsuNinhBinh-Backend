const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getBanners,
  getManagedBanners,
  createBanner,
  updateBanner,
  deleteBanner
} = require('../controllers/bannerController');

// Public routes
router.get('/', getBanners);

// Protected routes
router.get('/manage', protect, checkPermission('BANNER', 'READ'), getManagedBanners);
router.post('/', protect, checkPermission('BANNER', 'CREATE'), createBanner);
router.put('/:id', protect, checkPermission('BANNER', 'UPDATE'), updateBanner);
router.delete('/:id', protect, checkPermission('BANNER', 'DELETE'), deleteBanner);

module.exports = router;
