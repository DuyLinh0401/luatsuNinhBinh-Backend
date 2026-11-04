// Hộp thư liên hệ: người dân gửi qua form công khai, cán bộ phân công, xử lý và phản hồi qua email
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, pick, requireFields, parsePagination, paginated, parseId } = require('../utils/http');
const { loadSettings } = require('./settingController');
const { sendContactReply } = require('../utils/mailer');

const STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED'];
const LIMITS = { fullName: 120, email: 160, phone: 20, subject: 200, message: 5000 };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9 .()-]{8,20}$/;

const ASSIGNEE_SELECT = { id: true, fullName: true, username: true };
const DETAIL_INCLUDE = { assignee: { select: ASSIGNEE_SELECT } };

// ---------- Form công khai ----------

// Chống spam form: tối đa 5 lần gửi / 10 phút / IP (bộ nhớ trong tiến trình)
const SUBMIT_WINDOW_MS = 10 * 60 * 1000;
const SUBMIT_MAX = 5;
const submissions = new Map();

const assertCanSubmit = (ip) => {
  const cutoff = Date.now() - SUBMIT_WINDOW_MS;
  const recent = (submissions.get(ip) || []).filter((t) => t > cutoff);
  if (recent.length >= SUBMIT_MAX) throw new HttpError(429, 'Bạn đã gửi quá nhiều liên hệ. Vui lòng thử lại sau ít phút.');
  recent.push(Date.now());
  submissions.set(ip, recent);
  if (submissions.size > 5000) for (const [key, list] of submissions) if (!list.some((t) => t > cutoff)) submissions.delete(key);
};

const createContact = asyncHandler(async (req, res) => {
  requireFields(req.body, ['fullName', 'email', 'phone', 'message']);
  const data = {};
  for (const [key, value] of Object.entries(pick(req.body, Object.keys(LIMITS)))) {
    // subject có thể gửi null: không biến thành chuỗi "null"
    if (value === null || value === undefined) continue;
    const text = `${value}`.trim().slice(0, LIMITS[key]);
    if (text) data[key] = text;
  }
  if (!data.fullName || !data.message) throw new HttpError(400, 'Vui lòng nhập họ tên và nội dung');
  if (!EMAIL_PATTERN.test(data.email || '')) throw new HttpError(400, 'Email không hợp lệ');
  if (!PHONE_PATTERN.test(data.phone || '')) throw new HttpError(400, 'Số điện thoại không hợp lệ');
  assertCanSubmit(req.ip);

  const contact = await prisma.contact.create({ data, select: { id: true, createdAt: true } });
  res.status(201).json({ success: true, data: contact });
}, 'Lỗi gửi liên hệ');

// ---------- Quản trị ----------

// GET /contacts?status=&q=&mine=1&unread=1&page=&limit=
// Trả kèm số lượng theo trạng thái để hiển thị trên các tab
const getContacts = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 20, 100);
  const base = {};
  const q = `${req.query.q || ''}`.trim();
  if (q) {
    base.OR = ['fullName', 'email', 'phone', 'subject', 'message'].map((field) => ({ [field]: { contains: q, mode: 'insensitive' } }));
  }
  if (req.query.mine === '1') base.assignedTo = req.user.id;

  const where = { ...base };
  if (STATUSES.includes(req.query.status)) where.status = req.query.status;
  if (req.query.unread === '1') where.isRead = false;

  const [items, total, byStatus, unread] = await Promise.all([
    prisma.contact.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, include: DETAIL_INCLUDE }),
    prisma.contact.count({ where }),
    prisma.contact.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.contact.count({ where: { ...base, isRead: false } })
  ]);

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of byStatus) counts[row.status] = row._count._all;
  counts.ALL = Object.values(counts).reduce((a, b) => a + b, 0);
  counts.UNREAD = unread;

  res.json({ success: true, data: { ...paginated(items, total, { page, limit }), counts } });
}, 'Lỗi lấy danh sách liên hệ');

// Mở xem chi tiết => đánh dấu đã đọc
const getContactById = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const existing = await prisma.contact.findUnique({ where: { id }, select: { isRead: true } });
  if (!existing) throw new HttpError(404, 'Không tìm thấy liên hệ');
  const contact = existing.isRead
    ? await prisma.contact.findUnique({ where: { id }, include: DETAIL_INCLUDE })
    : await prisma.contact.update({ where: { id }, data: { isRead: true }, include: DETAIL_INCLUDE });
  res.json({ success: true, data: contact });
}, 'Lỗi lấy liên hệ');

// PUT /contacts/:id — chỉ nhận: status, isRead, response (+ sendEmail: gửi phản hồi cho người liên hệ)
const updateContact = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await prisma.contact.findUnique({ where: { id } });
  if (!current) throw new HttpError(404, 'Không tìm thấy liên hệ');

  const data = {};
  if (req.body.status !== undefined) {
    if (!STATUSES.includes(req.body.status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
    data.status = req.body.status;
  }
  if (typeof req.body.isRead === 'boolean') data.isRead = req.body.isRead;

  const sendEmail = req.body.sendEmail === true;
  if (req.body.response !== undefined) {
    const response = `${req.body.response || ''}`.trim().slice(0, 10000);
    if (!response) throw new HttpError(400, 'Vui lòng nhập nội dung phản hồi');
    data.response = response;
    data.respondedAt = new Date();
    // Đã phản hồi mà chưa chọn trạng thái => coi như xử lý xong
    if (!data.status) data.status = 'COMPLETED';
  } else if (sendEmail) {
    throw new HttpError(400, 'Không có nội dung phản hồi để gửi');
  }
  if (!Object.keys(data).length) throw new HttpError(400, 'Không có thay đổi nào');

  // Gửi email trước khi lưu: gửi lỗi thì không ghi nhận "đã phản hồi" để cán bộ biết mà thử lại
  if (sendEmail) {
    const settings = await loadSettings();
    try {
      await sendContactReply(current, data.response, settings.contact?.email);
    } catch (error) {
      console.error('Gửi email phản hồi liên hệ lỗi:', error.message);
      throw new HttpError(502, 'Không gửi được email phản hồi. Kiểm tra cấu hình email hoặc thử lại sau.');
    }
  }

  const contact = await prisma.contact.update({ where: { id }, data, include: DETAIL_INCLUDE });
  res.json({ success: true, data: contact, emailSent: sendEmail });
}, 'Lỗi cập nhật liên hệ');

const deleteContact = asyncHandler(async (req, res) => {
  await prisma.contact.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xóa liên hệ' });
}, 'Lỗi xóa liên hệ');

// Điều kiện "có thể xử lý liên hệ": tài khoản đang hoạt động, là ADMIN hoặc có quyền xem liên hệ
const ASSIGNABLE_WHERE = {
  isActive: true,
  roleAssignments: {
    some: {
      role: {
        OR: [
          { name: 'ADMIN' },
          { permissions: { some: { permission: { resource: 'CONTACT', action: 'READ' } } } }
        ]
      }
    }
  }
};

// GET /contacts/assignees — danh sách người có thể nhận phân công (không cần quyền quản lý tài khoản)
const getAssignees = asyncHandler(async (req, res) => {
  const users = await prisma.user.findMany({ where: ASSIGNABLE_WHERE, select: ASSIGNEE_SELECT, orderBy: { fullName: 'asc' } });
  res.json({ success: true, data: users });
}, 'Lỗi lấy danh sách cán bộ');

// PUT /contacts/:id/assign — { assignedTo: id | null }
const assignContact = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await prisma.contact.findUnique({ where: { id }, select: { status: true } });
  if (!current) throw new HttpError(404, 'Không tìm thấy liên hệ');

  const raw = req.body.assignedTo;
  const assignedTo = raw === null || raw === '' || raw === undefined ? null : parseId(raw);
  if (assignedTo) {
    const ok = await prisma.user.count({ where: { id: assignedTo, ...ASSIGNABLE_WHERE } });
    if (!ok) throw new HttpError(400, 'Cán bộ này không tồn tại, đã bị khóa hoặc không có quyền xem liên hệ');
  }

  const data = { assignedTo };
  // Giao việc cho liên hệ mới => chuyển "Đang xử lý"; bỏ giao khi đang xử lý => về "Chờ xử lý"
  if (assignedTo && current.status === 'PENDING') data.status = 'PROCESSING';
  if (!assignedTo && current.status === 'PROCESSING') data.status = 'PENDING';

  const contact = await prisma.contact.update({ where: { id }, data, include: DETAIL_INCLUDE });
  res.json({ success: true, data: contact });
}, 'Lỗi phân công liên hệ');

module.exports = { createContact, getContacts, getContactById, updateContact, deleteContact, assignContact, getAssignees };
