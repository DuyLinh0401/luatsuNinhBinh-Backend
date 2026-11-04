const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parseId, toInt, toBool, pick, requireFields } = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { buildTree, collectDescendantIds } = require('../utils/categoryTree');

const PAGE_LIST_SELECT = { id: true, title: true, slug: true, summary: true, thumbnail: true, parentId: true, order: true };

// GET /api/pages/slug/:slug — kèm trang cha, trang con, trang cùng cấp (menu bên)
const getPageBySlug = asyncHandler(async (req, res) => {
  const page = await prisma.page.findFirst({
    where: { slug: req.params.slug, isPublished: true },
    include: {
      parent: { select: { id: true, title: true, slug: true } },
      children: { where: { isPublished: true }, orderBy: { order: 'asc' }, select: PAGE_LIST_SELECT },
      attachments: { orderBy: { order: 'asc' } }
    }
  });
  if (!page) throw new HttpError(404, 'Không tìm thấy trang');

  const siblings = page.parentId
    ? await prisma.page.findMany({
        where: { parentId: page.parentId, isPublished: true },
        orderBy: { order: 'asc' },
        select: PAGE_LIST_SELECT
      })
    : [];
  res.json({ success: true, data: { ...page, siblings } });
}, 'Lỗi lấy trang');

const getManagedPages = asyncHandler(async (req, res) => {
  const pages = await prisma.page.findMany({
    select: { ...PAGE_LIST_SELECT, isPublished: true, updatedAt: true },
    orderBy: [{ order: 'asc' }, { id: 'asc' }]
  });
  res.json({ success: true, data: toBool(req.query.flat) ? pages : buildTree(pages) });
}, 'Lỗi lấy danh sách trang');

const getManagedPageById = asyncHandler(async (req, res) => {
  const page = await prisma.page.findUnique({
    where: { id: parseId(req.params.id) },
    include: { attachments: { orderBy: { order: 'asc' } } }
  });
  if (!page) throw new HttpError(404, 'Không tìm thấy trang');
  res.json({ success: true, data: page });
}, 'Lỗi lấy trang');

const PAGE_FIELDS = ['title', 'summary', 'content', 'thumbnail', 'metaTitle', 'metaDescription'];

const buildPageData = async (body, currentId) => {
  const data = pick(body, PAGE_FIELDS);
  if (body.order !== undefined) data.order = toInt(body.order) ?? 0;
  if (body.isPublished !== undefined) data.isPublished = toBool(body.isPublished);
  if (body.parentId !== undefined) {
    const parentId = toInt(body.parentId) ?? null;
    if (parentId && currentId) {
      const all = await prisma.page.findMany({ select: { id: true, parentId: true } });
      if (collectDescendantIds(all, currentId).includes(parentId)) {
        throw new HttpError(400, 'Không thể chuyển trang vào trang con của nó');
      }
    }
    data.parentId = parentId;
  }
  return data;
};

const syncAttachments = async (tx, pageId, attachments) => {
  if (!Array.isArray(attachments)) return;
  await tx.attachment.deleteMany({ where: { pageId } });
  if (!attachments.length) return;
  await tx.attachment.createMany({
    data: attachments.map((a, i) => {
      requireFields(a, ['fileUrl', 'fileName']);
      return { pageId, fileUrl: a.fileUrl, fileName: a.fileName, mimeType: a.mimeType, size: a.size, order: i };
    })
  });
};

const createPage = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'content']);
  const data = await buildPageData(req.body);
  data.slug = await uniqueSlug(prisma.page, req.body.slug || req.body.title);
  const page = await prisma.$transaction(async (tx) => {
    const created = await tx.page.create({ data });
    await syncAttachments(tx, created.id, req.body.attachments);
    return tx.page.findUnique({ where: { id: created.id }, include: { attachments: true } });
  });
  res.status(201).json({ success: true, data: page });
}, 'Lỗi tạo trang');

const updatePage = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await buildPageData(req.body, id);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.page, req.body.slug, id);
  const page = await prisma.$transaction(async (tx) => {
    await tx.page.update({ where: { id }, data });
    await syncAttachments(tx, id, req.body.attachments);
    return tx.page.findUnique({ where: { id }, include: { attachments: true } });
  });
  res.json({ success: true, data: page });
}, 'Lỗi cập nhật trang');

const deletePage = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const childCount = await prisma.page.count({ where: { parentId: id } });
  if (childCount) throw new HttpError(409, `Trang đang có ${childCount} trang con`);
  await prisma.page.delete({ where: { id } });
  res.json({ success: true, message: 'Đã xoá trang' });
}, 'Lỗi xoá trang');

module.exports = { getPageBySlug, getManagedPages, getManagedPageById, createPage, updatePage, deletePage };
