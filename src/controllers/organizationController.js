// Tổ chức hành nghề luật sư (văn phòng, công ty luật)
const prisma = require('../utils/prisma');
const {
  HttpError, asyncHandler, parsePagination, paginated, parseId, toDate, pick, assertEnum, requireFields
} = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { values } = require('../utils/labels');
const { foldSearch } = require('../utils/search');

const buildWhere = (query) => {
  const where = {};
  if (query.type) where.type = assertEnum(query.type, values('organizationType'), 'Loại hình');
  if (query.status) where.status = assertEnum(query.status, values('organizationStatus'), 'Trạng thái');
  // Tìm không dấu trên tên, số đăng ký, người đại diện, địa chỉ: "ninh binh" khớp "Ninh Bình"
  const keyword = query.q ? foldSearch(query.q) : '';
  if (keyword) where.searchText = { contains: keyword };
  return where;
};

// Bỏ cột nội bộ searchText khỏi dữ liệu trả ra API
const publicOrg = (org) => {
  if (!org) return org;
  const { searchText, ...rest } = org;
  return rest;
};

const getOrganizations = asyncHandler(async (req, res) => {
  const pagination = parsePagination(req.query, 20);
  const where = buildWhere(req.query);
  const [items, total] = await Promise.all([
    prisma.practiceOrganization.findMany({
      where,
      include: { _count: { select: { lawyers: { where: { isActive: true } } } } },
      orderBy: { name: 'asc' },
      skip: pagination.skip,
      take: pagination.limit
    }),
    prisma.practiceOrganization.count({ where })
  ]);
  res.json({ success: true, data: paginated(items.map(publicOrg), total, pagination) });
}, 'Lỗi tra cứu tổ chức hành nghề');

const getOrganizationBySlug = asyncHandler(async (req, res) => {
  const org = await prisma.practiceOrganization.findUnique({
    where: { slug: req.params.slug },
    include: {
      lawyers: {
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, slug: true, avatar: true, cardNumber: true, memberStatus: true }
      }
    }
  });
  if (!org) throw new HttpError(404, 'Không tìm thấy tổ chức hành nghề');
  res.json({ success: true, data: publicOrg(org) });
}, 'Lỗi lấy tổ chức hành nghề');

const getOrganizationById = asyncHandler(async (req, res) => {
  const org = await prisma.practiceOrganization.findUnique({ where: { id: parseId(req.params.id) } });
  if (!org) throw new HttpError(404, 'Không tìm thấy tổ chức hành nghề');
  res.json({ success: true, data: publicOrg(org) });
}, 'Lỗi lấy tổ chức hành nghề');

const ORG_FIELDS = ['name', 'registrationNumber', 'representativeName', 'address', 'phone', 'email', 'website'];

const buildData = (body) => {
  const data = pick(body, ORG_FIELDS);
  if (data.registrationNumber === '') data.registrationNumber = null;
  if (body.type !== undefined) data.type = assertEnum(body.type, values('organizationType'), 'Loại hình');
  if (body.status !== undefined) data.status = assertEnum(body.status, values('organizationStatus'), 'Trạng thái');
  if (body.registrationDate !== undefined) data.registrationDate = toDate(body.registrationDate);
  return data;
};

const createOrganization = asyncHandler(async (req, res) => {
  requireFields(req.body, ['name', 'type']);
  const data = buildData(req.body);
  data.slug = await uniqueSlug(prisma.practiceOrganization, req.body.slug || req.body.name);
  const org = await prisma.practiceOrganization.create({ data });
  res.status(201).json({ success: true, data: publicOrg(org) });
}, 'Lỗi tạo tổ chức hành nghề');

const updateOrganization = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = buildData(req.body);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.practiceOrganization, req.body.slug, id);
  const org = await prisma.practiceOrganization.update({ where: { id }, data });
  res.json({ success: true, data: publicOrg(org) });
}, 'Lỗi cập nhật tổ chức hành nghề');

const deleteOrganization = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const lawyerCount = await prisma.lawyer.count({ where: { organizationId: id } });
  if (lawyerCount) throw new HttpError(409, `Tổ chức đang có ${lawyerCount} luật sư. Hãy chuyển luật sư sang tổ chức khác trước.`);
  await prisma.practiceOrganization.delete({ where: { id } });
  res.json({ success: true, message: 'Đã xoá tổ chức hành nghề' });
}, 'Lỗi xoá tổ chức hành nghề');

module.exports = {
  getOrganizations,
  getOrganizationBySlug,
  getOrganizationById,
  createOrganization,
  updateOrganization,
  deleteOrganization
};
