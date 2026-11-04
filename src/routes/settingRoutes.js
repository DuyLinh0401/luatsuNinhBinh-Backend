const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const { getSettings, updateSettings } = require('../controllers/settingController');

// Public routes
router.get('/', getSettings);

// Protected routes
router.put('/', protect, checkPermission('SETTING', 'UPDATE'), updateSettings);

module.exports = router;
