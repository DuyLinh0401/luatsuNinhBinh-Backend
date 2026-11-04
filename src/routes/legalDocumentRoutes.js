const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getLegalDocuments,
  getLegalDocumentFilters,
  getLegalDocumentBySlug,
  getManagedLegalDocuments,
  getManagedLegalDocumentById,
  createLegalDocument,
  updateLegalDocument,
  deleteLegalDocument
} = require('../controllers/legalDocumentController');
const { recordViewHandler } = require('../utils/viewCounter');

// Public routes
router.get('/', getLegalDocuments);
router.get('/filters', getLegalDocumentFilters);
router.get('/slug/:slug', getLegalDocumentBySlug);
router.post('/:id/view', recordViewHandler('legalDocument', () => ({ isPublished: true }), 'Không tìm thấy văn bản'));

// Protected routes
router.get('/manage', protect, checkPermission('LEGAL_DOCUMENT', 'READ'), getManagedLegalDocuments);
router.get('/manage/:id', protect, checkPermission('LEGAL_DOCUMENT', 'READ'), getManagedLegalDocumentById);
router.post('/', protect, checkPermission('LEGAL_DOCUMENT', 'CREATE'), createLegalDocument);
router.put('/:id', protect, checkPermission('LEGAL_DOCUMENT', 'UPDATE'), updateLegalDocument);
router.delete('/:id', protect, checkPermission('LEGAL_DOCUMENT', 'DELETE'), deleteLegalDocument);

module.exports = router;
