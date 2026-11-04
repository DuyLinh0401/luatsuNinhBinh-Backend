const prisma = require('../utils/prisma');
const {
  HttpError, asyncHandler, parsePagination, paginated, parseId, toInt, toDate, toBool, pick, assertEnum, requireFields
} = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { resolveCategoryScope } = require('../utils/categoryTree');
const { LABELS, values } = require('../utils/labels');

const INCLUDE = {
  category: { select: { id: true, name: true, slug: true, parentId: true } },
  attachments: { orderBy: { order: 'asc' } }
};

const buildWhere = async (query) => {
  const where = {};
  if (query.category) {
    const ids = await resolveCategoryScope(query.category, 'DOCUMENT');
    if (!ids) throw new HttpError(404, 'Không tìm thấy chuyên mục văn bản');
    where.categoryId = { in: ids };
  }
  if (query.documentType) where.documentType = assertEnum(query.documentType, values('documentType'), 'Loại văn bản');
  if (query.effectStatus) where.effectStatus = assertEnum(query.effectStatus, values('effectStatus'), 'Tình trạng hiệu lực');
  if (query.issuingBody) where.issuingBody = { equals: query.issuingBody, mode: 'insensitive' };
  const year = toInt(query.year);
  if (year) where.issuedDate = { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) };
  if (query.q) {
    where.OR = [
      { title: { contains: query.q, mode: 'insensitive' } },
      { documentNumber: { contains: query.q, mode: 'insensitive' } },
      { summary: { contains: query.q, mode: 'insensitive' } }
    ];
  }
  return where;
};

const ORDER = [{ issuedDate: { sort: 'desc', nulls: 'last' } }, { publishedAt: 'desc' }];

// ---------- Public ----------

const getLegalDocuments = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 15);
  const where = { ...(await buildWhere(req.query)), isPublished: true };
  const [items, total] = await Promise.all([
    prisma.legalDocument.findMany({ where, include: INCLUDE, orderBy: ORDER, skip: pagination.skip, take: pagination.limit }),
    prisma.legalDocument.count({ where })
  ]);
  res.json({ success: true, data: paginated(items, total, pagination) });
}, 'Lỗi lấy danh sách văn bản');

// Dữ liệu cho bộ lọc: loại văn bản, cơ quan ban hành, các năm có văn bản
const getLegalDocumentFilters = asyncHandler(async (req, res) => {
  const [bodies, dates] = await Promise.all([
    prisma.legalDocument.findMany({
      where: { isPublished: true, issuingBody: { not: null } },
      distinct: ['issuingBody'],
      select: { issuingBody: true },
      orderBy: { issuingBody: 'asc' }
    }),
    prisma.legalDocument.findMany({
      where: { isPublished: true, issuedDate: { not: null } },
      select: { issuedDate: true }
    })
  ]);
  const years = [...new Set(dates.map((d) => d.issuedDate.getFullYear()))].sort((a, b) => b - a);
  res.json({
    success: true,
    data: {
      documentTypes: LABELS.documentType,
      effectStatuses: LABELS.effectStatus,
      issuingBodies: bodies.map((b) => b.issuingBody),
      years
    }
  });
}, 'Lỗi lấy bộ lọc văn bản');

const getLegalDocumentBySlug = asyncHandler(async (req, res) => {
  const doc = await prisma.legalDocument.findFirst({
    where: { slug: req.params.slug, isPublished: true },
    include: INCLUDE
  });
  if (!doc) throw new HttpError(404, 'Không tìm thấy văn bản');
  // Lượt xem được ghi riêng qua POST /legal-documents/:id/view

  const related = await prisma.legalDocument.findMany({
    where: { categoryId: doc.categoryId, isPublished: true, id: { not: doc.id } },
    select: { id: true, title: true, slug: true, documentNumber: true, issuedDate: true },
    orderBy: ORDER,
    take: 6
  });
  res.json({ success: true, data: { ...doc, related } });
}, 'Lỗi lấy chi tiết văn bản');

// ---------- Quản trị ----------

const getManagedLegalDocuments = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20);
  const where = await buildWhere(req.query);
  if (req.query.isPublished !== undefined) where.isPublished = toBool(req.query.isPublished);
  const [items, total] = await Promise.all([
    prisma.legalDocument.findMany({
      where,
      include: { ...INCLUDE, createdBy: { select: { id: true, fullName: true } } },
      orderBy: { updatedAt: 'desc' },
      skip: pagination.skip,
      take: pagination.limit
    }),
    prisma.legalDocument.count({ where })
  ]);
  res.json({ success: true, data: paginated(items, total, pagination) });
}, 'Lỗi lấy danh sách văn bản');

const getManagedLegalDocumentById = asyncHandler(async (req, res) => {
  const doc = await prisma.legalDocument.findUnique({ where: { id: parseId(req.params.id) }, include: INCLUDE });
  if (!doc) throw new HttpError(404, 'Không tìm thấy văn bản');
  res.json({ success: true, data: doc });
}, 'Lỗi lấy chi tiết văn bản');

const DOC_FIELDS = ['title', 'documentNumber', 'issuingBody', 'signer', 'summary', 'content'];

const buildDocData = async (body, existing) => {
  const data = pick(body, DOC_FIELDS);
  if (body.documentType !== undefined) data.documentType = assertEnum(body.documentType, values('documentType'), 'Loại văn bản');
  if (body.effectStatus !== undefined) data.effectStatus = assertEnum(body.effectStatus, values('effectStatus'), 'Tình trạng hiệu lực');
  for (const key of ['issuedDate', 'effectiveDate', 'expiryDate']) {
    if (body[key] !== undefined) data[key] = toDate(body[key]);
  }
  if (body.categoryId !== undefined) {
    const categoryId = parseId(body.categoryId);
    const category = await prisma.category.findFirst({ where: { id: categoryId, type: 'DOCUMENT' } });
    if (!category) throw new HttpError(400, 'Chuyên mục văn bản không hợp lệ');
    data.categoryId = categoryId;
  }
  if (body.isPublished !== undefined) {
    data.isPublished = toBool(body.isPublished);
    if (data.isPublished && !existing?.publishedAt) data.publishedAt = new Date();
  }
  return data;
};

const syncAttachments = async (tx, legalDocumentId, attachments) => {
  if (!Array.isArray(attachments)) return;
  await tx.attachment.deleteMany({ where: { legalDocumentId } });
  if (!attachments.length) return;
  await tx.attachment.createMany({
    data: attachments.map((a, i) => {
      requireFields(a, ['fileUrl', 'fileName']);
      return { legalDocumentId, fileUrl: a.fileUrl, fileName: a.fileName, mimeType: a.mimeType, size: a.size, order: i };
    })
  });
};

const createLegalDocument = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'documentType', 'categoryId']);
  const data = await buildDocData(req.body);
  data.slug = await uniqueSlug(prisma.legalDocument, req.body.slug || [req.body.documentNumber, req.body.title].filter(Boolean).join(' '));
  data.createdById = req.user.id;

  const doc = await prisma.$transaction(async (tx) => {
    const created = await tx.legalDocument.create({ data });
    await syncAttachments(tx, created.id, req.body.attachments);
    return tx.legalDocument.findUnique({ where: { id: created.id }, include: INCLUDE });
  });
  res.status(201).json({ success: true, data: doc });
}, 'Lỗi tạo văn bản');

const updateLegalDocument = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const existing = await prisma.legalDocument.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, 'Không tìm thấy văn bản');

  const data = await buildDocData(req.body, existing);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.legalDocument, req.body.slug, id);

  const doc = await prisma.$transaction(async (tx) => {
    await tx.legalDocument.update({ where: { id }, data });
    await syncAttachments(tx, id, req.body.attachments);
    return tx.legalDocument.findUnique({ where: { id }, include: INCLUDE });
  });
  res.json({ success: true, data: doc });
}, 'Lỗi cập nhật văn bản');

const deleteLegalDocument = asyncHandler(async (req, res) => {
  await prisma.legalDocument.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xoá văn bản' });
}, 'Lỗi xoá văn bản');

module.exports = {
  getLegalDocuments,
  getLegalDocumentFilters,
  getLegalDocumentBySlug,
  getManagedLegalDocuments,
  getManagedLegalDocumentById,
  createLegalDocument,
  updateLegalDocument,
  deleteLegalDocument
};
