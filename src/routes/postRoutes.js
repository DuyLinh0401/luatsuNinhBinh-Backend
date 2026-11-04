const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const {
  getPosts,
  getPopularPosts,
  getPostBySlug,
  getManagedPosts,
  getManagedPostById,
  createPost,
  updatePost,
  updatePostStatus,
  deletePost,
  publishedWhere
} = require('../controllers/postController');
const { recordViewHandler } = require('../utils/viewCounter');

// Public routes
router.get('/', getPosts);
router.get('/popular', getPopularPosts);
router.get('/slug/:slug', getPostBySlug);
router.post('/:id/view', recordViewHandler('post', publishedWhere, 'Không tìm thấy bài viết'));

// Protected routes
router.get('/manage', protect, checkPermission('POST', 'READ'), getManagedPosts);
router.get('/manage/:id', protect, checkPermission('POST', 'READ'), getManagedPostById);
router.post('/', protect, checkPermission('POST', 'CREATE'), createPost);
router.put('/:id/status', protect, checkPermission('POST', 'PUBLISH'), updatePostStatus);
router.put('/:id', protect, checkPermission('POST', 'UPDATE'), updatePost);
router.delete('/:id', protect, checkPermission('POST', 'DELETE'), deletePost);

module.exports = router;
