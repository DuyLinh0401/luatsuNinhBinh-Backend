// Trợ lý ảo: API công khai (hỏi đáp, cấu hình hiển thị) + quản trị câu hỏi thường gặp & cấu hình
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parsePagination, paginated, parseId } = require('../utils/http');
const chatbot = require('../utils/chatbot');
const knowledge = require('../utils/chatKnowledge');

// ---------- Công khai ----------

// GET /chatbot/config — lời chào, câu hỏi gợi ý, trạng thái bật/tắt
const getPublicConfig = asyncHandler(async (req, res) => {
  const { enabled, greeting, suggestions, disclaimer } = await chatbot.getConfig();
  res.json({ success: true, data: { enabled, greeting, suggestions, disclaimer } });
}, 'Lỗi lấy cấu hình trợ lý ảo');

// POST /chatbot/ask — { question, history: [{ role: 'user'|'assistant', content }] }
const ask = asyncHandler(async (req, res) => {
  const { question, history } = req.body || {};
  const data = await chatbot.ask({ question, history, ip: req.ip });
  res.json({ success: true, data });
}, 'Trợ lý ảo đang gặp sự cố, vui lòng thử lại sau');

// ---------- Quản trị: câu hỏi thường gặp ----------

const FAQ_LIMITS = { question: 300, answer: 5000, keywords: 500, topic: 100 };

const buildFaqData = (body, isCreate) => {
  const data = {};
  for (const [key, max] of Object.entries(FAQ_LIMITS)) {
    if (body[key] === undefined) continue;
    const text = `${body[key] ?? ''}`.trim().slice(0, max);
    data[key] = text || null;
  }
  if ((isCreate || 'question' in data) && !data.question) throw new HttpError(400, 'Vui lòng nhập câu hỏi');
  if ((isCreate || 'answer' in data) && !data.answer) throw new HttpError(400, 'Vui lòng nhập câu trả lời');
  if (typeof body.isPublished === 'boolean') data.isPublished = body.isPublished;
  if (body.order !== undefined) {
    const order = parseInt(body.order, 10);
    if (!Number.isFinite(order)) throw new HttpError(400, 'Thứ tự không hợp lệ');
    data.order = order;
  }
  return data;
};

// GET /chatbot/faqs?q=&status=published|draft&page=
const listFaqs = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20, 100);
  const where = {};
  const q = `${req.query.q || ''}`.trim();
  if (q) {
    where.OR = ['question', 'answer', 'keywords', 'topic'].map((field) => ({ [field]: { contains: q, mode: 'insensitive' } }));
  }
  if (req.query.status === 'published') where.isPublished = true;
  if (req.query.status === 'draft') where.isPublished = false;
  const [items, total, published, all] = await Promise.all([
    prisma.chatbotFaq.findMany({ where, orderBy: [{ order: 'asc' }, { id: 'desc' }], skip: pagination.skip, take: pagination.limit }),
    prisma.chatbotFaq.count({ where }),
    prisma.chatbotFaq.count({ where: { isPublished: true } }),
    prisma.chatbotFaq.count()
  ]);
  res.json({ success: true, data: { ...paginated(items, total, pagination), counts: { all, published, draft: all - published } } });
}, 'Lỗi lấy câu hỏi thường gặp');

const createFaq = asyncHandler(async (req, res) => {
  const data = buildFaqData(req.body || {}, true);
  const faq = await prisma.chatbotFaq.create({ data: { ...data, createdById: req.user.id, updatedById: req.user.id } });
  knowledge.invalidate();
  res.status(201).json({ success: true, data: faq });
}, 'Lỗi tạo câu hỏi thường gặp');

const updateFaq = asyncHandler(async (req, res) => {
  const data = buildFaqData(req.body || {}, false);
  if (!Object.keys(data).length) throw new HttpError(400, 'Không có thay đổi nào');
  const faq = await prisma.chatbotFaq.update({ where: { id: parseId(req.params.id) }, data: { ...data, updatedById: req.user.id } });
  knowledge.invalidate();
  res.json({ success: true, data: faq });
}, 'Lỗi cập nhật câu hỏi thường gặp');

const deleteFaq = asyncHandler(async (req, res) => {
  await prisma.chatbotFaq.delete({ where: { id: parseId(req.params.id) } });
  knowledge.invalidate();
  res.json({ success: true, message: 'Đã xóa câu hỏi' });
}, 'Lỗi xóa câu hỏi thường gặp');

// ---------- Quản trị: cấu hình & tình trạng ----------

// GET /chatbot/admin/status — kho tri thức + thống kê hôm nay
const getStatus = asyncHandler(async (req, res) => {
  const [config, index] = await Promise.all([chatbot.getConfig(), knowledge.status()]);
  res.json({ success: true, data: { config, index, today: chatbot.getStats() } });
}, 'Lỗi lấy tình trạng trợ lý ảo');

// PUT /chatbot/admin/settings — { enabled, greeting, suggestions[] }
const updateSettings = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const value = {};
  if (typeof body.enabled === 'boolean') value.enabled = body.enabled;
  if (body.greeting !== undefined) value.greeting = `${body.greeting || ''}`.trim().slice(0, 500);
  if (body.suggestions !== undefined) {
    if (!Array.isArray(body.suggestions)) throw new HttpError(400, 'Câu hỏi gợi ý phải là danh sách');
    value.suggestions = body.suggestions.map((s) => `${s ?? ''}`.trim().slice(0, 120)).filter(Boolean).slice(0, 6);
  }
  const current = await prisma.siteSetting.findUnique({ where: { key: 'chatbot' } });
  const merged = { ...(current?.value && typeof current.value === 'object' ? current.value : {}), ...value };
  await prisma.siteSetting.upsert({ where: { key: 'chatbot' }, update: { value: merged }, create: { key: 'chatbot', value: merged } });
  res.json({ success: true, data: await chatbot.getConfig() });
}, 'Lỗi lưu cấu hình trợ lý ảo');

module.exports = { getPublicConfig, ask, listFaqs, createFaq, updateFaq, deleteFaq, getStatus, updateSettings };
