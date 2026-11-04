const express = require('express');
const router = express.Router();
const { protect, checkPermission } = require('../middlewares/authMiddleware');
const { asyncHandler, HttpError } = require('../utils/http');
const { fetchArticle, articleFromText, allowedDomains } = require('../utils/articleFetcher');
const { summarizeArticle } = require('../utils/aiSummarizer');

// Giới hạn mỗi người: số lần tạo bản nháp AI trong một giờ (chặn bấm liên tục làm tốn hạn mức API)
const MAX_DRAFTS_PER_HOUR = 30;
const usage = new Map(); // userId -> [thời điểm]

const assertQuota = (userId) => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const recent = (usage.get(userId) || []).filter((t) => t > cutoff);
  if (recent.length >= MAX_DRAFTS_PER_HOUR) {
    throw new HttpError(429, `Bạn đã tạo ${MAX_DRAFTS_PER_HOUR} bản nháp AI trong một giờ qua, vui lòng thử lại sau`);
  }
  usage.set(userId, [...recent, Date.now()]);
};

router.use(protect, checkPermission('POST', 'CREATE'));

// Danh sách trang nguồn được phép (hiển thị cho người dùng)
router.get('/sources', (req, res) => {
  res.json({ success: true, data: allowedDomains() });
});

// Đọc bài từ URL (hoặc nội dung người dùng dán vào) và soạn bản nháp tóm tắt (chưa lưu gì vào CSDL)
router.post('/post-draft', asyncHandler(async (req, res) => {
  const source = req.body.text
    ? articleFromText(req.body)
    : await fetchArticle(req.body.url);
  assertQuota(req.user.id);
  const result = await summarizeArticle(source);
  res.json({ success: true, data: { source, ...result } });
}, 'Lỗi tạo bản nháp bằng AI'));

module.exports = router;
