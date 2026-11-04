// Chuyên mục nhiều cấp của cổng thông tin (bảng categories).
// Khác categoryController.js (NewsCategory/ServiceCategory cũ, sẽ bị xoá).
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parseId, toInt, toBool, pick, assertEnum, requireFields } = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { buildTree, collectDescendantIds } = require('../utils/categoryTree');
const { values } = require('../utils/labels');

const typeFilter = (type) => (type ? { type: assertEnum(type, values('categoryType'), 'Loại chuyên mục') } : {});

// GET /api/categories?type=POST&flat=true
const getCategoryTree = asyncHandler(async (req, res) => {
  const categories = await prisma.category.findMany({
    where: { isActive: true, ...typeFilter(req.query.type) },
    orderBy: [{ order: 'asc' }, { id: 'asc' }]
  });
  res.json({ success: true, data: toBool(req.query.flat) ? categories : buildTree(categories) });
}, 'Lỗi lấy danh sách chuyên mục');

// GET /api/categories/all — gồm cả chuyên mục ẩn, kèm số bài/văn bản
const getAllCategories = asyncHandler(async (req, res) => {
  const categories = await prisma.category.findMany({
    where: typeFilter(req.query.type),
    include: { _count: { select: { posts: true, legalDocuments: true } } },
    orderBy: [{ order: 'asc' }, { id: 'asc' }]
  });
  res.json({ success: true, data: toBool(req.query.flat) ? categories : buildTree(categories) });
}, 'Lỗi lấy danh sách chuyên mục');

// GET /api/categories/slug/:slug — kèm cha (breadcrumb) và các chuyên mục con
const getCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await prisma.category.findFirst({
    where: { slug: req.params.slug, isActive: true },
    include: {
      parent: { select: { id: true, name: true, slug: true } },
      children: { where: { isActive: true }, orderBy: { order: 'asc' }, select: { id: true, name: true, slug: true } }
    }
  });
  if (!category) throw new HttpError(404, 'Không tìm thấy chuyên mục');

  // Chuyên mục con thì trả về anh em cùng cấp để làm tab/sidebar
  const siblings = category.parentId
    ? await prisma.category.findMany({
        where: { parentId: category.parentId, isActive: true },
        orderBy: { order: 'asc' },
        select: { id: true, name: true, slug: true }
      })
    : [];

  res.json({
    success: true,
    data: { ...category, siblings, breadcrumb: [category.parent, { id: category.id, name: category.name, slug: category.slug }].filter(Boolean) }
  });
}, 'Lỗi lấy chi tiết chuyên mục');

const CATEGORY_FIELDS = ['name', 'description', 'thumbnail'];

const buildCategoryData = async (body, currentId) => {
  const data = pick(body, CATEGORY_FIELDS);
  if (body.type !== undefined) data.type = assertEnum(body.type, values('categoryType'), 'Loại chuyên mục');
  if (body.order !== undefined) data.order = toInt(body.order) ?? 0;
  if (body.homeOrder !== undefined) data.homeOrder = toInt(body.homeOrder) ?? null;
  for (const key of ['isActive', 'showInMenu', 'showOnHome']) {
    if (body[key] !== undefined) data[key] = toBool(body[key]);
  }

  if (body.parentId !== undefined) {
    const parentId = toInt(body.parentId) ?? null;
    if (parentId) {
      if (parentId === currentId) throw new HttpError(400, 'Chuyên mục không thể là cha của chính nó');
      const all = await prisma.category.findMany({ select: { id: true, parentId: true } });
      if (currentId && collectDescendantIds(all, currentId).includes(parentId)) {
        throw new HttpError(400, 'Không thể chuyển chuyên mục vào chuyên mục con của nó');
      }
      if (!all.some((c) => c.id === parentId)) throw new HttpError(400, 'Chuyên mục cha không tồn tại');
    }
    data.parentId = parentId;
  }
  return data;
};

const createCategory = asyncHandler(async (req, res) => {
  requireFields(req.body, ['name']);
  const data = await buildCategoryData(req.body);
  data.slug = await uniqueSlug(prisma.category, req.body.slug || req.body.name);
  const category = await prisma.category.create({ data });
  res.status(201).json({ success: true, data: category });
}, 'Lỗi tạo chuyên mục');

const updateCategory = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = await buildCategoryData(req.body, id);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.category, req.body.slug, id);
  const category = await prisma.category.update({ where: { id }, data });
  res.json({ success: true, data: category });
}, 'Lỗi cập nhật chuyên mục');

const deleteCategory = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const category = await prisma.category.findUnique({
    where: { id },
    include: { _count: { select: { children: true, posts: true, legalDocuments: true } } }
  });
  if (!category) throw new HttpError(404, 'Không tìm thấy chuyên mục');
  const { children, posts, legalDocuments } = category._count;
  if (children || posts || legalDocuments) {
    throw new HttpError(409, `Chuyên mục đang có ${children} chuyên mục con, ${posts} bài viết, ${legalDocuments} văn bản. Hãy chuyển hoặc xoá trước.`);
  }
  await prisma.category.delete({ where: { id } });
  res.json({ success: true, message: 'Đã xoá chuyên mục' });
}, 'Lỗi xoá chuyên mục');

module.exports = {
  getCategoryTree,
  getAllCategories,
  getCategoryBySlug,
  createCategory,
  updateCategory,
  deleteCategory
};
