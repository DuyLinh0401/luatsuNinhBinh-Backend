const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getOrganizations,
  getOrganizationBySlug,
  getOrganizationById,
  createOrganization,
  updateOrganization,
  deleteOrganization
} = require('../controllers/organizationController');

// Public routes
router.get('/', getOrganizations);
router.get('/slug/:slug', getOrganizationBySlug);

// Protected routes
router.get('/manage/:id', protect, checkPermission('PRACTICE_ORGANIZATION', 'READ'), getOrganizationById);
router.post('/', protect, checkPermission('PRACTICE_ORGANIZATION', 'CREATE'), createOrganization);
router.put('/:id', protect, checkPermission('PRACTICE_ORGANIZATION', 'UPDATE'), updateOrganization);
router.delete('/:id', protect, checkPermission('PRACTICE_ORGANIZATION', 'DELETE'), deleteOrganization);

module.exports = router;
