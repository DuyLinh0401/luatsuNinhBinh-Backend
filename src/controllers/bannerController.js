const prisma = require('../utils/prisma');
const { asyncHandler, parseId, toInt, toDate, toBool, pick, assertEnum, requireFields } = require('../utils/http');
const { values } = require('../utils/labels');

// Banner đang bật và nằm trong khung thời gian hiển thị
const activeBannerWhere = (position) => {
  const now = new Date();
  return {
    isActive: true,
    ...(position && { position }),
    AND: [
      { OR: [{ startAt: null }, { startAt: { lte: now } }] },
      { OR: [{ endAt: null }, { endAt: { gte: now } }] }
    ]
  };
};

// GET /api/banners?position=HOME_SLIDER
const getBanners = asyncHandler(async (req, res) => {
  const position = assertEnum(req.query.position, values('bannerPosition'), 'Vị trí');
  const banners = await prisma.banner.findMany({
    where: activeBannerWhere(position),
    orderBy: [{ position: 'asc' }, { order: 'asc' }]
  });
  res.json({ success: true, data: banners });
}, 'Lỗi lấy banner');

const getManagedBanners = asyncHandler(async (req, res) => {
  const position = assertEnum(req.query.position, values('bannerPosition'), 'Vị trí');
  const banners = await prisma.banner.findMany({
    where: position ? { position } : {},
    orderBy: [{ position: 'asc' }, { order: 'asc' }]
  });
  res.json({ success: true, data: banners });
}, 'Lỗi lấy banner');

const buildData = (body) => {
  const data = pick(body, ['title', 'description', 'imageUrl', 'icon', 'linkUrl']);
  if (body.position !== undefined) data.position = assertEnum(body.position, values('bannerPosition'), 'Vị trí');
  if (body.order !== undefined) data.order = toInt(body.order) ?? 0;
  for (const key of ['isActive', 'openInNewTab']) {
    if (body[key] !== undefined) data[key] = toBool(body[key]);
  }
  for (const key of ['startAt', 'endAt']) {
    if (body[key] !== undefined) data[key] = toDate(body[key]);
  }
  return data;
};

const createBanner = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'position']);
  const banner = await prisma.banner.create({ data: buildData(req.body) });
  res.status(201).json({ success: true, data: banner });
}, 'Lỗi tạo banner');

const updateBanner = asyncHandler(async (req, res) => {
  const banner = await prisma.banner.update({ where: { id: parseId(req.params.id) }, data: buildData(req.body) });
  res.json({ success: true, data: banner });
}, 'Lỗi cập nhật banner');

const deleteBanner = asyncHandler(async (req, res) => {
  await prisma.banner.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xoá banner' });
}, 'Lỗi xoá banner');

module.exports = { activeBannerWhere, getBanners, getManagedBanners, createBanner, updateBanner, deleteBanner };
