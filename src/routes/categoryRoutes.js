const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getCategoryTree,
  getAllCategories,
  getCategoryBySlug,
  createCategory,
  updateCategory,
  deleteCategory
} = require('../controllers/contentCategoryController');

// Public routes
router.get('/', getCategoryTree);
router.get('/slug/:slug', getCategoryBySlug);

// Protected routes
router.get('/all', protect, checkPermission('CATEGORY', 'READ'), getAllCategories);
router.post('/', protect, checkPermission('CATEGORY', 'CREATE'), createCategory);
router.put('/:id', protect, checkPermission('CATEGORY', 'UPDATE'), updateCategory);
router.delete('/:id', protect, checkPermission('CATEGORY', 'DELETE'), deleteCategory);

module.exports = router;
