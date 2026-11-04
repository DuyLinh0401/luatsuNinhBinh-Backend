// /api/admin/cloudinary — chỉ quản trị viên (ADMIN). Credentials Cloudinary chỉ nằm ở server.
const express = require('express');
const router = express.Router();
const { protect, requireAdmin } = require('../middlewares/authMiddleware');
const { getUsage, getResources, getHistory, syncUsage, getOverview } = require('../controllers/cloudinaryController');

router.use(protect, requireAdmin);

router.get('/overview', getOverview);
router.get('/usage', getUsage);
router.get('/usage/history', getHistory);
router.get('/resources', getResources);
router.post('/sync', syncUsage);

module.exports = router;
