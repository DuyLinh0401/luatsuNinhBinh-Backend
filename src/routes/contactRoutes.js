const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const { createContact, getContacts, getContactById, updateContact, deleteContact, assignContact, getAssignees } = require('../controllers/contactController');

// Public - Guest gửi liên hệ
router.post('/', createContact);

// Protected
router.use(protect);
router.get('/', checkPermission('CONTACT', 'READ'), getContacts);
router.get('/assignees', checkPermission('CONTACT', 'ASSIGN'), getAssignees);
router.get('/:id', checkPermission('CONTACT', 'READ'), getContactById);
router.put('/:id', checkPermission('CONTACT', 'UPDATE'), updateContact);
router.put('/:id/assign', checkPermission('CONTACT', 'ASSIGN'), assignContact);
router.delete('/:id', checkPermission('CONTACT', 'DELETE'), deleteContact);

module.exports = router;