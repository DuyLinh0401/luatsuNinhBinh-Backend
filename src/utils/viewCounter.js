// Đếm lượt xem bài viết / văn bản:
// - mỗi người xem chỉ tính 1 lần cho một nội dung trong VIEW_WINDOW
// - không tính tài khoản đang đăng nhập (admin, nhân viên xem lại bài) và bot
const crypto = require('crypto');
const prisma = require('./prisma');
const { verifyAccessToken } = require('./jwt');
const { HttpError, asyncHandler, parseId } = require('./http');

const VIEW_WINDOW_MS = 6 * 60 * 60 * 1000;
// Một IP (vd. mạng văn phòng dùng chung) được tính tối đa chừng này lượt / nội dung / VIEW_WINDOW,
// chặn việc gửi visitorId ngẫu nhiên để thổi số
const MAX_VIEWS_PER_IP = 30;

const BOT_UA = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|headless|lighthouse|curl|wget|python|java\/|go-http|axios|node-fetch|undici|^node$|postman/i;
const VISITOR_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;

// key -> thời điểm hết hạn
const seen = new Map();
const perIp = new Map(); // `${resource}:${ip}` -> { count, expiresAt }

const sweep = () => {
  const now = Date.now();
  for (const [key, expiresAt] of seen) if (expiresAt <= now) seen.delete(key);
  for (const [key, entry] of perIp) if (entry.expiresAt <= now) perIp.delete(key);
};
setInterval(sweep, 10 * 60 * 1000).unref();

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);

// Trả về lý do không tính (để debug/kiểm thử), hoặc null nếu được tính
const skipReason = (req) => {
  const ua = req.get('user-agent') || '';
  if (!ua || BOT_UA.test(ua)) return 'bot';
  const token = req.headers.authorization?.split(' ')[1];
  if (token && verifyAccessToken(token)) return 'signed-in';
  return null;
};

const shouldCount = (resourceKey, req) => {
  const now = Date.now();
  // visitorId do trình duyệt sinh và lưu lại; thiếu thì dùng IP + trình duyệt
  const visitorId = typeof req.body?.visitorId === 'string' && VISITOR_ID_RE.test(req.body.visitorId)
    ? req.body.visitorId
    : hash(`${req.ip}|${req.get('user-agent')}`);

  const visitorKey = `${resourceKey}:${visitorId}`;
  if ((seen.get(visitorKey) || 0) > now) return 'duplicate';

  const ipKey = `${resourceKey}:${req.ip}`;
  const ipEntry = perIp.get(ipKey);
  if (ipEntry && ipEntry.expiresAt > now && ipEntry.count >= MAX_VIEWS_PER_IP) return 'ip-limit';

  seen.set(visitorKey, now + VIEW_WINDOW_MS);
  perIp.set(ipKey, ipEntry && ipEntry.expiresAt > now
    ? { ...ipEntry, count: ipEntry.count + 1 }
    : { count: 1, expiresAt: now + VIEW_WINDOW_MS });
  return null;
};

/**
 * Tạo handler POST /:id/view cho một model Prisma.
 * publishedWhere: điều kiện "đang công khai" (chỉ đếm nội dung người ngoài xem được)
 */
const recordViewHandler = (modelName, publishedWhere, notFoundMessage) => asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const model = prisma[modelName];
  const item = await model.findFirst({ where: { id, ...publishedWhere() }, select: { id: true, views: true } });
  if (!item) throw new HttpError(404, notFoundMessage);

  const reason = skipReason(req) || shouldCount(`${modelName}:${id}`, req);
  if (reason) return res.json({ success: true, data: { counted: false, reason, views: item.views } });

  const updated = await model.update({ where: { id }, data: { views: { increment: 1 } }, select: { views: true } });
  res.json({ success: true, data: { counted: true, views: updated.views } });
}, 'Lỗi ghi nhận lượt xem');

module.exports = { recordViewHandler };
