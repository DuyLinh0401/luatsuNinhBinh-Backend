const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getLawyerDirectory,
  getManagedLawyers,
  getLawyers,
  getAllLawyers,
  getLawyerBySlug,
  getLawyerById,
  createLawyer,
  updateLawyer,
  deleteLawyer,
  getSpecializations
} = require('../controllers/lawyerController');

// Public routes
router.get('/', getLawyers);
router.get('/all', getAllLawyers);
router.get('/directory', getLawyerDirectory);         // Tra cứu luật sư thành viên
router.get('/manage', protect, checkPermission('LAWYER', 'READ'), getManagedLawyers);
router.get('/specializations', getSpecializations);
router.get('/slug/:slug', getLawyerBySlug);
router.get('/manage/:id', protect, checkPermission('LAWYER', 'READ'), getLawyerById);

// Protected routes - Admin only
router.post('/', protect, checkPermission('LAWYER', 'CREATE'), createLawyer);
router.put('/:id', protect, checkPermission('LAWYER', 'UPDATE'), updateLawyer);
router.delete('/:id', protect, checkPermission('LAWYER', 'DELETE'), deleteLawyer);

module.exports = router;