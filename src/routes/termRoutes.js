const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getTerms,
  getCurrentTerm,
  getTermBySlug,
  getManagedTermById,
  createTerm,
  updateTerm,
  deleteTerm
} = require('../controllers/termController');

// Public routes
router.get('/', getTerms);
router.get('/current', getCurrentTerm);
router.get('/slug/:slug', getTermBySlug);

// Protected routes
router.get('/manage/:id', protect, checkPermission('BOARD', 'READ'), getManagedTermById);
router.post('/', protect, checkPermission('BOARD', 'CREATE'), createTerm);
router.put('/:id', protect, checkPermission('BOARD', 'UPDATE'), updateTerm);
router.delete('/:id', protect, checkPermission('BOARD', 'DELETE'), deleteTerm);

module.exports = router;
