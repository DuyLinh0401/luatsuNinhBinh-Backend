const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getPublicConfig, ask, listFaqs, createFaq, updateFaq, deleteFaq, getStatus, updateSettings
} = require('../controllers/chatbotController');

// Công khai (khách)
router.get('/config', getPublicConfig);
router.post('/ask', ask);

// Quản trị (quyền CHATBOT; ADMIN luôn được phép)
router.get('/faqs', protect, checkPermission('CHATBOT', 'READ'), listFaqs);
router.post('/faqs', protect, checkPermission('CHATBOT', 'CREATE'), createFaq);
router.put('/faqs/:id', protect, checkPermission('CHATBOT', 'UPDATE'), updateFaq);
router.delete('/faqs/:id', protect, checkPermission('CHATBOT', 'DELETE'), deleteFaq);
router.get('/admin/status', protect, checkPermission('CHATBOT', 'READ'), getStatus);
router.put('/admin/settings', protect, checkPermission('CHATBOT', 'UPDATE'), updateSettings);

module.exports = router;
