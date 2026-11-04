const prisma = require('../utils/prisma');
const {
  HttpError, asyncHandler, parsePagination, paginated, parseId, toInt, toDate, toBool, pick, assertEnum, requireFields
} = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { values } = require('../utils/labels');

const INCLUDE = { post: { select: { id: true, title: true, slug: true } } };

const buildWhere = (query) => {
  const where = {};
  if (query.type) where.type = assertEnum(query.type, values('eventType'), 'Loại sự kiện');
  const from = toDate(query.from);
  const to = toDate(query.to);
  if (toBool(query.upcoming)) where.startAt = { gte: new Date(new Date().setHours(0, 0, 0, 0)) };
  else if (from || to) where.startAt = { ...(from && { gte: from }), ...(to && { lte: to }) };
  if (query.q) where.title = { contains: query.q, mode: 'insensitive' };
  return where;
};

// GET /api/events?upcoming=true | ?from=&to= (lịch theo tháng)
const getEvents = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20);
  const where = { ...buildWhere(req.query), isPublished: true };
  const upcoming = toBool(req.query.upcoming) || req.query.from;
  const [items, total] = await Promise.all([
    prisma.event.findMany({
      where,
      include: INCLUDE,
      orderBy: { startAt: upcoming ? 'asc' : 'desc' },
      skip: pagination.skip,
      take: pagination.limit
    }),
    prisma.event.count({ where })
  ]);
  res.json({ success: true, data: paginated(items, total, pagination) });
}, 'Lỗi lấy lịch công tác');

const getEventBySlug = asyncHandler(async (req, res) => {
  const event = await prisma.event.findFirst({ where: { slug: req.params.slug, isPublished: true }, include: INCLUDE });
  if (!event) throw new HttpError(404, 'Không tìm thấy sự kiện');
  res.json({ success: true, data: event });
}, 'Lỗi lấy sự kiện');

const getManagedEvents = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20);
  const where = buildWhere(req.query);
  const orderBy = { startAt: toBool(req.query.upcoming) ? 'asc' : 'desc' };
  const [items, total] = await Promise.all([
    prisma.event.findMany({ where, include: INCLUDE, orderBy, skip: pagination.skip, take: pagination.limit }),
    prisma.event.count({ where })
  ]);
  res.json({ success: true, data: paginated(items, total, pagination) });
}, 'Lỗi lấy lịch công tác');

const getManagedEventById = asyncHandler(async (req, res) => {
  const event = await prisma.event.findUnique({ where: { id: parseId(req.params.id) }, include: INCLUDE });
  if (!event) throw new HttpError(404, 'Không tìm thấy sự kiện');
  res.json({ success: true, data: event });
}, 'Lỗi lấy sự kiện');

const buildEventData = (body) => {
  const data = pick(body, ['title', 'description', 'location', 'registrationUrl']);
  if (body.type !== undefined) data.type = assertEnum(body.type, values('eventType'), 'Loại sự kiện');
  for (const key of ['startAt', 'endAt', 'registrationDeadline']) {
    if (body[key] !== undefined) data[key] = toDate(body[key]);
  }
  if (body.startAt !== undefined && !data.startAt) throw new HttpError(400, 'Thiếu thời gian bắt đầu');
  if (data.startAt && data.endAt && data.endAt < data.startAt) {
    throw new HttpError(400, 'Thời gian kết thúc phải sau thời gian bắt đầu');
  }
  if (body.postId !== undefined) data.postId = toInt(body.postId) ?? null;
  if (body.isPublished !== undefined) data.isPublished = toBool(body.isPublished);
  return data;
};

const createEvent = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'startAt']);
  const data = buildEventData(req.body);
  data.slug = await uniqueSlug(prisma.event, req.body.slug || req.body.title);
  data.createdById = req.user.id;
  const event = await prisma.event.create({ data, include: INCLUDE });
  res.status(201).json({ success: true, data: event });
}, 'Lỗi tạo sự kiện');

const updateEvent = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = buildEventData(req.body);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.event, req.body.slug, id);
  const event = await prisma.event.update({ where: { id }, data, include: INCLUDE });
  res.json({ success: true, data: event });
}, 'Lỗi cập nhật sự kiện');

const deleteEvent = asyncHandler(async (req, res) => {
  await prisma.event.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xoá sự kiện' });
}, 'Lỗi xoá sự kiện');

module.exports = { getEvents, getEventBySlug, getManagedEvents, getManagedEventById, createEvent, updateEvent, deleteEvent };
