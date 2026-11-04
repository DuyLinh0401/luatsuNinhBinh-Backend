const prisma = require('../utils/prisma');
const {
  HttpError, asyncHandler, parsePagination, paginated, parseId, toDate, toBool, pick, assertEnum, requireFields
} = require('../utils/http');
const { slugify, uniqueSlug } = require('../utils/slug');
const { hasPermission } = require('../utils/permissions');
const { resolveCategoryScope } = require('../utils/categoryTree');
const { values } = require('../utils/labels');

const LIST_INCLUDE = {
  author: { select: { id: true, fullName: true } },
  categories: { include: { category: { select: { id: true, name: true, slug: true, parentId: true } } } }
};

const DETAIL_INCLUDE = {
  ...LIST_INCLUDE,
  reviewedBy: { select: { id: true, fullName: true } },
  tags: { include: { tag: true } },
  attachments: { orderBy: { order: 'asc' } }
};

const publishedWhere = () => ({ status: 'PUBLISHED', publishedAt: { lte: new Date() } });

// Làm phẳng bảng nối cho frontend: categories[], primaryCategory, tags[]
const serializePost = (post) => {
  if (!post) return post;
  const { categories = [], tags, ...rest } = post;
  const flatCategories = categories.map((pc) => ({ ...pc.category, isPrimary: pc.isPrimary }));
  return {
    ...rest,
    categories: flatCategories,
    primaryCategory: flatCategories.find((c) => c.isPrimary) || flatCategories[0] || null,
    ...(tags && { tags: tags.map((pt) => pt.tag) })
  };
};

const buildListWhere = async (query) => {
  const where = {};
  if (query.category) {
    const ids = await resolveCategoryScope(query.category, 'POST');
    if (!ids) throw new HttpError(404, 'Không tìm thấy chuyên mục');
    where.categories = { some: { categoryId: { in: ids } } };
  }
  if (query.tag) where.tags = { some: { tag: { slug: query.tag } } };
  if (query.q) {
    where.OR = [
      { title: { contains: query.q, mode: 'insensitive' } },
      { summary: { contains: query.q, mode: 'insensitive' } }
    ];
  }
  if (query.format) where.format = assertEnum(query.format, values('postFormat'), 'Định dạng');
  if (toBool(query.featured)) where.isFeatured = true;
  return where;
};

// ---------- Public ----------

const getPosts = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 12);
  const where = { ...(await buildListWhere(req.query)), ...publishedWhere() };

  const [items, total] = await Promise.all([
    prisma.post.findMany({
      where,
      include: LIST_INCLUDE,
      // sort=newest: thuần theo ngày đăng (dòng tin mới chạy), mặc định bài ghim lên trước
      orderBy: req.query.sort === 'newest'
        ? [{ publishedAt: 'desc' }]
        : [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
      skip: pagination.skip,
      take: pagination.limit
    }),
    prisma.post.count({ where })
  ]);

  res.json({ success: true, data: paginated(items.map(serializePost), total, pagination) });
}, 'Lỗi lấy danh sách bài viết');

const getPopularPosts = asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 5, 20);
  const where = { ...(await buildListWhere({ category: req.query.category })), ...publishedWhere() };
  const items = await prisma.post.findMany({
    where,
    include: LIST_INCLUDE,
    orderBy: [{ views: 'desc' }, { publishedAt: 'desc' }],
    take: limit
  });
  res.json({ success: true, data: items.map(serializePost) });
}, 'Lỗi lấy bài xem nhiều');

const getPostBySlug = asyncHandler(async (req, res) => {
  const post = await prisma.post.findFirst({
    where: { slug: req.params.slug, ...publishedWhere() },
    include: DETAIL_INCLUDE
  });
  if (!post) throw new HttpError(404, 'Không tìm thấy bài viết');
  // Lượt xem được ghi riêng qua POST /posts/:id/view (có lọc trùng, bot, người đăng nhập)

  const data = serializePost(post);
  const primary = data.primaryCategory;
  const [related, breadcrumbParent] = await Promise.all([
    primary
      ? prisma.post.findMany({
          where: { id: { not: post.id }, categories: { some: { categoryId: primary.id } }, ...publishedWhere() },
          include: LIST_INCLUDE,
          orderBy: { publishedAt: 'desc' },
          take: 6
        })
      : [],
    primary?.parentId
      ? prisma.category.findUnique({ where: { id: primary.parentId }, select: { id: true, name: true, slug: true } })
      : null
  ]);

  res.json({
    success: true,
    data: {
      ...data,
      breadcrumb: [breadcrumbParent, primary && { id: primary.id, name: primary.name, slug: primary.slug }].filter(Boolean),
      related: related.map(serializePost)
    }
  });
}, 'Lỗi lấy chi tiết bài viết');

// ---------- Quản trị ----------

const canPublish = (user) => hasPermission(user, 'POST', 'PUBLISH');

const getManagedPosts = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20);
  const where = await buildListWhere(req.query);
  if (req.query.status) where.status = assertEnum(req.query.status, values('postStatus'), 'Trạng thái');
  // Người không có quyền duyệt chỉ thấy bài của mình
  if (!canPublish(req.user)) where.authorId = req.user.id;
  else if (req.query.authorId) where.authorId = parseId(req.query.authorId);

  const [items, total, statusCounts] = await Promise.all([
    prisma.post.findMany({
      where,
      include: LIST_INCLUDE,
      orderBy: { updatedAt: 'desc' },
      skip: pagination.skip,
      take: pagination.limit
    }),
    prisma.post.count({ where }),
    prisma.post.groupBy({
      by: ['status'],
      where: canPublish(req.user) ? {} : { authorId: req.user.id },
      _count: true
    })
  ]);

  res.json({
    success: true,
    data: {
      ...paginated(items.map(serializePost), total, pagination),
      statusCounts: Object.fromEntries(statusCounts.map((s) => [s.status, s._count]))
    }
  });
}, 'Lỗi lấy danh sách bài viết quản trị');

const findManagedPost = async (id, user) => {
  const post = await prisma.post.findUnique({ where: { id }, include: DETAIL_INCLUDE });
  if (!post) throw new HttpError(404, 'Không tìm thấy bài viết');
  if (!canPublish(user) && post.authorId !== user.id) {
    throw new HttpError(403, 'Bạn chỉ được thao tác trên bài viết của mình');
  }
  return post;
};

const getManagedPostById = asyncHandler(async (req, res) => {
  const post = await findManagedPost(parseId(req.params.id), req.user);
  res.json({ success: true, data: serializePost(post) });
}, 'Lỗi lấy chi tiết bài viết');

const POST_FIELDS = [
  'title', 'summary', 'content', 'thumbnail', 'videoUrl', 'authorDisplay', 'source', 'metaTitle', 'metaDescription'
];

// Người không có quyền duyệt chỉ được lưu nháp hoặc gửi duyệt
const resolveStatus = (requested, user, current) => {
  const status = assertEnum(requested, values('postStatus'), 'Trạng thái') ?? current ?? 'DRAFT';
  if (canPublish(user)) return status;
  return ['PUBLISHED', 'ARCHIVED'].includes(status) ? 'PENDING' : status;
};

const validateCategoryIds = async (categoryIds) => {
  const ids = [...new Set(categoryIds.map((id) => parseId(id)))];
  const found = await prisma.category.count({ where: { id: { in: ids }, type: 'POST' } });
  if (found !== ids.length) throw new HttpError(400, 'Chuyên mục không hợp lệ');
  return ids;
};

// Ghi lại chuyên mục, tag, file đính kèm (chỉ khi body có gửi trường tương ứng)
const syncRelations = async (tx, postId, body) => {
  if (Array.isArray(body.categoryIds)) {
    const ids = await validateCategoryIds(body.categoryIds);
    if (!ids.length) throw new HttpError(400, 'Bài viết phải thuộc ít nhất một chuyên mục');
    const primaryId = ids.includes(parseInt(body.primaryCategoryId)) ? parseInt(body.primaryCategoryId) : ids[0];
    await tx.postCategory.deleteMany({ where: { postId } });
    await tx.postCategory.createMany({
      data: ids.map((categoryId) => ({ postId, categoryId, isPrimary: categoryId === primaryId }))
    });
  }

  if (Array.isArray(body.tags)) {
    const names = [...new Set(body.tags.map((t) => `${t}`.trim()).filter(Boolean))];
    await tx.postTag.deleteMany({ where: { postId } });
    for (const name of names) {
      const slug = slugify(name);
      const tag = await tx.tag.upsert({ where: { slug }, update: {}, create: { name, slug } });
      await tx.postTag.create({ data: { postId, tagId: tag.id } });
    }
  }

  if (Array.isArray(body.attachments)) {
    await tx.attachment.deleteMany({ where: { postId } });
    if (body.attachments.length) {
      await tx.attachment.createMany({
        data: body.attachments.map((a, i) => {
          requireFields(a, ['fileUrl', 'fileName']);
          return { postId, fileUrl: a.fileUrl, fileName: a.fileName, mimeType: a.mimeType, size: a.size, order: i };
        })
      });
    }
  }
};

const createPost = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'content']);
  if (!Array.isArray(req.body.categoryIds) || !req.body.categoryIds.length) {
    throw new HttpError(400, 'Bài viết phải thuộc ít nhất một chuyên mục');
  }

  const status = resolveStatus(req.body.status, req.user);
  const publisher = canPublish(req.user);
  const slug = await uniqueSlug(prisma.post, req.body.slug || req.body.title);

  const post = await prisma.$transaction(async (tx) => {
    const created = await tx.post.create({
      data: {
        ...pick(req.body, POST_FIELDS),
        slug,
        format: assertEnum(req.body.format, values('postFormat'), 'Định dạng'),
        status,
        isPinned: publisher ? !!toBool(req.body.isPinned) : false,
        isFeatured: publisher ? !!toBool(req.body.isFeatured) : false,
        authorId: req.user.id,
        publishedAt: status === 'PUBLISHED' ? toDate(req.body.publishedAt) || new Date() : null,
        ...(status === 'PUBLISHED' && { reviewedById: req.user.id, reviewedAt: new Date() })
      }
    });
    await syncRelations(tx, created.id, req.body);
    return tx.post.findUnique({ where: { id: created.id }, include: DETAIL_INCLUDE });
  });

  res.status(201).json({ success: true, data: serializePost(post) });
}, 'Lỗi tạo bài viết');

const updatePost = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const existing = await findManagedPost(id, req.user);
  const publisher = canPublish(req.user);

  if (!publisher && existing.status === 'PUBLISHED') {
    throw new HttpError(403, 'Bài đã xuất bản, cần người có quyền duyệt để chỉnh sửa');
  }

  const status = resolveStatus(req.body.status, req.user, existing.status);
  const becamePublished = status === 'PUBLISHED' && existing.status !== 'PUBLISHED';

  const data = {
    ...pick(req.body, POST_FIELDS),
    status,
    ...(req.body.format !== undefined && { format: assertEnum(req.body.format, values('postFormat'), 'Định dạng') }),
    ...(req.body.slug && { slug: await uniqueSlug(prisma.post, req.body.slug, id) }),
    ...(publisher && req.body.isPinned !== undefined && { isPinned: toBool(req.body.isPinned) }),
    ...(publisher && req.body.isFeatured !== undefined && { isFeatured: toBool(req.body.isFeatured) }),
    ...(publisher && req.body.publishedAt !== undefined && { publishedAt: toDate(req.body.publishedAt) }),
    ...(becamePublished && {
      publishedAt: toDate(req.body.publishedAt) || existing.publishedAt || new Date(),
      reviewedById: req.user.id,
      reviewedAt: new Date()
    })
  };

  const post = await prisma.$transaction(async (tx) => {
    await tx.post.update({ where: { id }, data });
    await syncRelations(tx, id, req.body);
    return tx.post.findUnique({ where: { id }, include: DETAIL_INCLUDE });
  });

  res.json({ success: true, data: serializePost(post) });
}, 'Lỗi cập nhật bài viết');

// Duyệt / trả lại / lưu trữ bài (quyền PUBLISH_POST)
const updatePostStatus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const status = assertEnum(req.body.status, values('postStatus'), 'Trạng thái');
  if (!status) throw new HttpError(400, 'Thiếu trạng thái');

  const existing = await prisma.post.findUnique({ where: { id }, select: { status: true, publishedAt: true } });
  if (!existing) throw new HttpError(404, 'Không tìm thấy bài viết');

  const post = await prisma.post.update({
    where: { id },
    data: {
      status,
      reviewedById: req.user.id,
      reviewedAt: new Date(),
      ...(status === 'PUBLISHED' && !existing.publishedAt && { publishedAt: new Date() })
    },
    include: DETAIL_INCLUDE
  });

  res.json({ success: true, data: serializePost(post) });
}, 'Lỗi cập nhật trạng thái bài viết');

const deletePost = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  await findManagedPost(id, req.user);
  await prisma.post.delete({ where: { id } });
  res.json({ success: true, message: 'Đã xoá bài viết' });
}, 'Lỗi xoá bài viết');

module.exports = {
  LIST_INCLUDE,
  publishedWhere,
  serializePost,
  getPosts,
  getPopularPosts,
  getPostBySlug,
  getManagedPosts,
  getManagedPostById,
  createPost,
  updatePost,
  updatePostStatus,
  deletePost
};
