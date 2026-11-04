const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getPracticeAreas,
  createPracticeArea,
  updatePracticeArea,
  deletePracticeArea
} = require('../controllers/practiceAreaController');

// Public routes
router.get('/', getPracticeAreas);

// Protected routes - dùng chung quyền quản lý luật sư
router.post('/', protect, checkPermission('LAWYER', 'CREATE'), createPracticeArea);
router.put('/:id', protect, checkPermission('LAWYER', 'UPDATE'), updatePracticeArea);
router.delete('/:id', protect, checkPermission('LAWYER', 'DELETE'), deletePracticeArea);

module.exports = router;
