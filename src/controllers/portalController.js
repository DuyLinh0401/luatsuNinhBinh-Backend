// Endpoint tổng hợp cho giao diện công khai: trang chủ, sidebar, tìm kiếm, nhãn enum
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, toInt } = require('../utils/http');
const { collectDescendantIds } = require('../utils/categoryTree');
const { LABELS } = require('../utils/labels');
const { hasPermission } = require('../utils/permissions');
const { LIST_INCLUDE, publishedWhere, serializePost } = require('./postController');
const { activeBannerWhere } = require('./bannerController');

const POSTS_PER_SECTION = 6;

// GET /api/portal/home — toàn bộ dữ liệu trang chủ trong 1 request
const getHome = asyncHandler(async (req, res) => {
  const perSection = Math.min(toInt(req.query.perSection) || POSTS_PER_SECTION, 12);

  const [categories, featured, banners, upcomingEvents, latestDocuments] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true, type: 'POST' },
      select: { id: true, name: true, slug: true, parentId: true, showOnHome: true, homeOrder: true, order: true }
    }),
    prisma.post.findMany({
      where: { ...publishedWhere(), isFeatured: true },
      include: LIST_INCLUDE,
      orderBy: { publishedAt: 'desc' },
      take: 7
    }),
    prisma.banner.findMany({ where: activeBannerWhere(), orderBy: [{ position: 'asc' }, { order: 'asc' }] }),
    prisma.event.findMany({
      where: { isPublished: true, startAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
      orderBy: { startAt: 'asc' },
      take: 6
    }),
    prisma.legalDocument.findMany({
      where: { isPublished: true },
      select: { id: true, title: true, slug: true, documentNumber: true, documentType: true, issuedDate: true },
      orderBy: [{ issuedDate: { sort: 'desc', nulls: 'last' } }, { publishedAt: 'desc' }],
      take: 6
    })
  ]);

  const homeCategories = categories
    .filter((c) => c.showOnHome)
    .sort((a, b) => (a.homeOrder ?? 999) - (b.homeOrder ?? 999));

  const sections = await Promise.all(
    homeCategories.map(async (category) => {
      const ids = collectDescendantIds(categories, category.id);
      const children = categories
        .filter((c) => c.parentId === category.id)
        .sort((a, b) => a.order - b.order)
        .map(({ id, name, slug }) => ({ id, name, slug }));
      const posts = await prisma.post.findMany({
        where: { ...publishedWhere(), categories: { some: { categoryId: { in: ids } } } },
        include: LIST_INCLUDE,
        orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
        take: perSection
      });
      return {
        category: { id: category.id, name: category.name, slug: category.slug, parentId: category.parentId },
        children,
        posts: posts.map(serializePost)
      };
    })
  );

  // Nếu chưa đánh dấu bài nổi bật nào thì lấy bài mới nhất
  const featuredPosts = featured.length
    ? featured
    : await prisma.post.findMany({ where: publishedWhere(), include: LIST_INCLUDE, orderBy: { publishedAt: 'desc' }, take: 7 });

  const bannersByPosition = {};
  for (const b of banners) (bannersByPosition[b.position] ||= []).push(b);

  res.json({
    success: true,
    data: {
      featured: featuredPosts.map(serializePost),
      sections,
      banners: bannersByPosition,
      upcomingEvents,
      latestDocuments
    }
  });
}, 'Lỗi lấy dữ liệu trang chủ');

// GET /api/portal/sidebar?category=slug — bài xem nhiều, bài mới, lịch sắp tới
const getSidebar = asyncHandler(async (req, res) => {
  const [popular, latest, upcomingEvents, banners] = await Promise.all([
    prisma.post.findMany({
      where: publishedWhere(),
      select: { id: true, title: true, slug: true, thumbnail: true, publishedAt: true, views: true },
      orderBy: [{ views: 'desc' }, { publishedAt: 'desc' }],
      take: 5
    }),
    prisma.post.findMany({
      where: publishedWhere(),
      select: { id: true, title: true, slug: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
      take: 8
    }),
    prisma.event.findMany({
      where: { isPublished: true, startAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
      select: { id: true, title: true, slug: true, startAt: true, location: true, type: true },
      orderBy: { startAt: 'asc' },
      take: 4
    }),
    prisma.banner.findMany({ where: activeBannerWhere('SIDEBAR'), orderBy: { order: 'asc' } })
  ]);
  res.json({ success: true, data: { popular, latest, upcomingEvents, banners } });
}, 'Lỗi lấy dữ liệu thanh bên');

// GET /api/portal/search?q=... — tìm đồng thời bài viết, văn bản, luật sư
const search = asyncHandler(async (req, res) => {
  const q = `${req.query.q || ''}`.trim();
  if (q.length < 2) throw new HttpError(400, 'Từ khoá tìm kiếm cần ít nhất 2 ký tự');
  const limit = Math.min(toInt(req.query.limit) || 5, 20);
  const contains = { contains: q, mode: 'insensitive' };

  const postWhere = { ...publishedWhere(), OR: [{ title: contains }, { summary: contains }] };
  const docWhere = { isPublished: true, OR: [{ title: contains }, { documentNumber: contains }] };
  const lawyerWhere = { isActive: true, OR: [{ name: contains }, { cardNumber: contains }] };

  const [posts, postTotal, documents, documentTotal, lawyers, lawyerTotal] = await Promise.all([
    prisma.post.findMany({ where: postWhere, include: LIST_INCLUDE, orderBy: { publishedAt: 'desc' }, take: limit }),
    prisma.post.count({ where: postWhere }),
    prisma.legalDocument.findMany({
      where: docWhere,
      select: { id: true, title: true, slug: true, documentNumber: true, documentType: true, issuedDate: true },
      orderBy: { issuedDate: { sort: 'desc', nulls: 'last' } },
      take: limit
    }),
    prisma.legalDocument.count({ where: docWhere }),
    prisma.lawyer.findMany({
      where: lawyerWhere,
      select: { id: true, name: true, slug: true, avatar: true, cardNumber: true, memberStatus: true },
      orderBy: { name: 'asc' },
      take: limit
    }),
    prisma.lawyer.count({ where: lawyerWhere })
  ]);

  res.json({
    success: true,
    data: {
      query: q,
      posts: { items: posts.map(serializePost), total: postTotal },
      documents: { items: documents, total: documentTotal },
      lawyers: { items: lawyers, total: lawyerTotal }
    }
  });
}, 'Lỗi tìm kiếm');

// GET /api/portal/meta — nhãn tiếng Việt cho mọi enum
const getMeta = (req, res) => res.json({ success: true, data: LABELS });

// GET /api/portal/dashboard — số liệu bảng điều khiển. Người không có quyền duyệt chỉ thấy bài của mình.
const getDashboard = asyncHandler(async (req, res) => {
  const publisher = hasPermission(req.user, 'POST', 'PUBLISH');
  const postScope = publisher ? {} : { authorId: req.user.id };
  const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [postStatus, pendingPosts, recentPosts, upcomingEvents, viewsAgg, newPosts30d] = await Promise.all([
    prisma.post.groupBy({ by: ['status'], where: postScope, _count: true }),
    prisma.post.findMany({
      where: { ...postScope, status: 'PENDING' },
      select: { id: true, title: true, updatedAt: true, author: { select: { fullName: true } } },
      orderBy: { updatedAt: 'asc' },
      take: 6
    }),
    prisma.post.findMany({
      where: postScope,
      select: { id: true, title: true, slug: true, status: true, views: true, updatedAt: true, publishedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 6
    }),
    prisma.event.findMany({
      where: { isPublished: true, startAt: { gte: startOfToday } },
      select: { id: true, title: true, slug: true, startAt: true, location: true, type: true },
      orderBy: { startAt: 'asc' },
      take: 5
    }),
    prisma.post.aggregate({ where: { ...postScope, status: 'PUBLISHED' }, _sum: { views: true } }),
    prisma.post.count({ where: { ...postScope, status: 'PUBLISHED', publishedAt: { gte: monthAgo } } })
  ]);

  const data = {
    scope: publisher ? 'all' : 'mine',
    posts: {
      byStatus: Object.fromEntries(postStatus.map((s) => [s.status, s._count])),
      totalViews: viewsAgg._sum.views || 0,
      publishedLast30Days: newPosts30d
    },
    pendingPosts,
    recentPosts,
    upcomingEvents
  };

  // Số liệu toàn hệ thống chỉ dành cho người duyệt (admin)
  if (publisher) {
    const [documents, lawyersByStatus, organizations, pendingContacts, popularPosts] = await Promise.all([
      prisma.legalDocument.count({ where: { isPublished: true } }),
      prisma.lawyer.groupBy({ by: ['memberStatus'], where: { isActive: true }, _count: true }),
      prisma.practiceOrganization.count({ where: { status: 'ACTIVE' } }),
      prisma.contact.count({ where: { status: 'PENDING' } }),
      prisma.post.findMany({
        where: { status: 'PUBLISHED' },
        select: { id: true, title: true, slug: true, views: true },
        orderBy: { views: 'desc' },
        take: 5
      })
    ]);
    Object.assign(data, {
      documents,
      lawyers: Object.fromEntries(lawyersByStatus.map((s) => [s.memberStatus, s._count])),
      organizations,
      pendingContacts,
      popularPosts
    });
  }

  res.json({ success: true, data });
}, 'Lỗi lấy số liệu bảng điều khiển');

module.exports = { getHome, getSidebar, search, getMeta, getDashboard };
