const prisma = require('../utils/prisma');
const { asyncHandler, parseId, toInt, pick, requireFields } = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');

const getPracticeAreas = asyncHandler(async (req, res) => {
  const areas = await prisma.practiceArea.findMany({
    orderBy: [{ order: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { lawyers: true } } }
  });
  res.json({ success: true, data: areas });
}, 'Lỗi lấy lĩnh vực hành nghề');

const buildData = (body) => {
  const data = pick(body, ['name', 'description']);
  if (body.order !== undefined) data.order = toInt(body.order) ?? 0;
  return data;
};

const createPracticeArea = asyncHandler(async (req, res) => {
  requireFields(req.body, ['name']);
  const data = buildData(req.body);
  data.slug = await uniqueSlug(prisma.practiceArea, req.body.slug || req.body.name);
  const area = await prisma.practiceArea.create({ data });
  res.status(201).json({ success: true, data: area });
}, 'Lỗi tạo lĩnh vực');

const updatePracticeArea = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = buildData(req.body);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.practiceArea, req.body.slug, id);
  const area = await prisma.practiceArea.update({ where: { id }, data });
  res.json({ success: true, data: area });
}, 'Lỗi cập nhật lĩnh vực');

const deletePracticeArea = asyncHandler(async (req, res) => {
  await prisma.practiceArea.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xoá lĩnh vực' });
}, 'Lỗi xoá lĩnh vực');

module.exports = { getPracticeAreas, createPracticeArea, updatePracticeArea, deletePracticeArea };
