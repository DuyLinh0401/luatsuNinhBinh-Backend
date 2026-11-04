const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getPageBySlug,
  getManagedPages,
  getManagedPageById,
  createPage,
  updatePage,
  deletePage
} = require('../controllers/pageController');

// Public routes
router.get('/slug/:slug', getPageBySlug);

// Protected routes
router.get('/manage', protect, checkPermission('PAGE', 'READ'), getManagedPages);
router.get('/manage/:id', protect, checkPermission('PAGE', 'READ'), getManagedPageById);
router.post('/', protect, checkPermission('PAGE', 'CREATE'), createPage);
router.put('/:id', protect, checkPermission('PAGE', 'UPDATE'), updatePage);
router.delete('/:id', protect, checkPermission('PAGE', 'DELETE'), deletePage);

module.exports = router;
