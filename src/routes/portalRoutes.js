const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const { getHome, getSidebar, search, getMeta, getDashboard } = require('../controllers/portalController');

router.get('/home', getHome);
router.get('/sidebar', getSidebar);
router.get('/search', search);
router.get('/meta', getMeta);
router.get('/dashboard', protect, checkPermission('POST', 'READ'), getDashboard);

module.exports = router;
