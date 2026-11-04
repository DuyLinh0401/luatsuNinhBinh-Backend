const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getEvents,
  getEventBySlug,
  getManagedEvents,
  getManagedEventById,
  createEvent,
  updateEvent,
  deleteEvent
} = require('../controllers/eventController');

// Public routes
router.get('/', getEvents);
router.get('/slug/:slug', getEventBySlug);

// Protected routes
router.get('/manage', protect, checkPermission('EVENT', 'READ'), getManagedEvents);
router.get('/manage/:id', protect, checkPermission('EVENT', 'READ'), getManagedEventById);
router.post('/', protect, checkPermission('EVENT', 'CREATE'), createEvent);
router.put('/:id', protect, checkPermission('EVENT', 'UPDATE'), updateEvent);
router.delete('/:id', protect, checkPermission('EVENT', 'DELETE'), deleteEvent);

module.exports = router;
