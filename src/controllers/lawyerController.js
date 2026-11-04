const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parsePagination, paginated, toInt, toDate, assertEnum } = require('../utils/http');
const { values } = require('../utils/labels');

const PROFILE_INCLUDE = {
  organization: { select: { id: true, name: true, slug: true, type: true, address: true, phone: true } },
  practiceAreas: { include: { practiceArea: { select: { id: true, name: true, slug: true } } } }
};

const serializeLawyer = (lawyer) =>
  lawyer && { ...lawyer, practiceAreas: (lawyer.practiceAreas || []).map((lp) => lp.practiceArea) };

// Chuẩn hoá body: ngày tháng, enum, chuỗi rỗng ở cột unique -> null; tách practiceAreaIds
const normalizeLawyerBody = ({ languages, practiceAreaIds, practiceAreas, organization, cases, ...data }) => {
  for (const key of ['cardIssuedDate', 'certificateDate', 'joinedDate']) {
    if (data[key] !== undefined) data[key] = toDate(data[key]);
  }
  for (const key of ['cardNumber', 'certificateNumber']) {
    if (data[key] === '') data[key] = null;
  }
  for (const key of ['organizationId', 'userId', 'birthYear', 'experience', 'order']) {
    if (data[key] !== undefined) data[key] = toInt(data[key]) ?? null;
  }
  if (data.memberStatus !== undefined) data.memberStatus = assertEnum(data.memberStatus, values('lawyerStatus'), 'Trạng thái hành nghề');
  if (data.gender !== undefined) data.gender = data.gender ? assertEnum(data.gender, values('gender'), 'Giới tính') : null;
  if (languages !== undefined) data.languages = languages || [];
  return { data, practiceAreaIds };
};

const practiceAreaWrite = (practiceAreaIds, isUpdate) =>
  Array.isArray(practiceAreaIds)
    ? {
        ...(isUpdate && { deleteMany: {} }),
        create: practiceAreaIds.map((id) => ({ practiceAreaId: parseInt(id) }))
      }
    : undefined;

// Tra cứu luật sư thành viên: chỉ trả trường công khai
const DIRECTORY_SELECT = {
  id: true, name: true, slug: true, avatar: true, gender: true, birthYear: true,
  cardNumber: true, certificateNumber: true, joinedDate: true, memberStatus: true,
  organization: { select: { id: true, name: true, slug: true } },
  practiceAreas: { include: { practiceArea: { select: { id: true, name: true, slug: true } } } }
};

const buildDirectoryWhere = (query, baseWhere) => {
  const { q, organization, practiceArea, memberStatus } = query;
  const where = { ...baseWhere };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { cardNumber: { contains: q, mode: 'insensitive' } },
      { certificateNumber: { contains: q, mode: 'insensitive' } }
    ];
  }
  if (organization) where.organization = toInt(organization) ? { id: toInt(organization) } : { slug: organization };
  if (practiceArea) where.practiceAreas = { some: { practiceArea: { slug: practiceArea } } };
  if (memberStatus) where.memberStatus = assertEnum(memberStatus, values('lawyerStatus'), 'Trạng thái hành nghề');
  return where;
};

const listLawyers = async (req, res, where, select) => {
  const pagination = parsePagination(req.query, 20);
  const [items, total] = await Promise.all([
    prisma.lawyer.findMany({ where, select, orderBy: { name: 'asc' }, skip: pagination.skip, take: pagination.limit }),
    prisma.lawyer.count({ where })
  ]);
  res.json({ success: true, data: paginated(items.map(serializeLawyer), total, pagination) });
};

const getLawyerDirectory = asyncHandler(
  (req, res) => listLawyers(req, res, buildDirectoryWhere(req.query, { isActive: true }), DIRECTORY_SELECT),
  'Lỗi tra cứu luật sư'
);

// Quản trị: gồm cả luật sư đang ẩn, lọc thêm theo isActive
const getManagedLawyers = asyncHandler((req, res) => {
  const isActive = req.query.isActive;
  const base = isActive === undefined || isActive === '' ? {} : { isActive: isActive === 'true' };
  return listLawyers(req, res, buildDirectoryWhere(req.query, base), { ...DIRECTORY_SELECT, isActive: true, isFeatured: true });
}, 'Lỗi lấy danh sách luật sư');

// Lấy danh sách luật sư
const getLawyers = async (req, res) => {
  try {
    const { isActive, isFeatured, specialization, page = 1, limit = 10 } = req.query;
    const where = {};
    
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (isFeatured !== undefined) where.isFeatured = isFeatured === 'true';
    if (specialization) where.specialization = specialization;

    const [items, total] = await Promise.all([
      prisma.lawyer.findMany({
        where,
        skip: (parseInt(page) - 1) * parseInt(limit),
        take: parseInt(limit),
        orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.lawyer.count({ where })
    ]);

    res.json({
      success: true,
      data: {
        items,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit))
        }
      }
    });
  } catch (error) {
    console.error('Get lawyers error:', error);
    res.status(500).json({ success: false, message: 'Lỗi lấy danh sách luật sư' });
  }
};

// Lấy danh sách tất cả luật sư (không phân trang)
const getAllLawyers = async (req, res) => {
  try {
    const lawyers = await prisma.lawyer.findMany({
      where: { isActive: true },
      orderBy: { order: 'asc' }
    });
    res.json({ success: true, data: lawyers });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi lấy danh sách luật sư' });
  }
};

// Lấy chi tiết luật sư theo slug
const getLawyerBySlug = async (req, res) => {
  try {
    const lawyer = await prisma.lawyer.findFirst({
      where: { slug: req.params.slug, isActive: true },
      include: PROFILE_INCLUDE
    });

    if (!lawyer) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy luật sư' });
    }

    res.json({ success: true, data: serializeLawyer(lawyer) });
  } catch (error) {
    console.error('Get lawyer by slug error:', error);
    res.status(500).json({ success: false, message: 'Lỗi lấy chi tiết luật sư' });
  }
};

// Lấy chi tiết luật sư theo ID
const getLawyerById = async (req, res) => {
  try {
    const lawyer = await prisma.lawyer.findUnique({
      where: { id: parseInt(req.params.id) },
      include: PROFILE_INCLUDE
    });

    if (!lawyer) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy luật sư' });
    }

    res.json({ success: true, data: serializeLawyer(lawyer) });
  } catch (error) {
    console.error('Get lawyer by id error:', error);
    res.status(500).json({ success: false, message: 'Lỗi lấy chi tiết luật sư' });
  }
};

// Tạo luật sư mới
const createLawyer = asyncHandler(async (req, res) => {
  const { data, practiceAreaIds } = normalizeLawyerBody(req.body);
  if (!data.name || !data.slug) throw new HttpError(400, 'Thiếu họ tên hoặc slug');

  const lawyer = await prisma.lawyer.create({
    data: {
      ...data,
      languages: data.languages || [],
      practiceAreas: practiceAreaWrite(practiceAreaIds)
    },
    include: PROFILE_INCLUDE
  });

  res.status(201).json({ success: true, data: serializeLawyer(lawyer) });
}, 'Lỗi tạo luật sư');

// Cập nhật luật sư
const updateLawyer = asyncHandler(async (req, res) => {
  const { id, createdAt, updatedAt, ...body } = req.body;
  const { data, practiceAreaIds } = normalizeLawyerBody(body);

  const lawyer = await prisma.lawyer.update({
    where: { id: parseInt(req.params.id) },
    data: { ...data, practiceAreas: practiceAreaWrite(practiceAreaIds, true) },
    include: PROFILE_INCLUDE
  });

  res.json({ success: true, data: serializeLawyer(lawyer) });
}, 'Lỗi cập nhật luật sư');

// Xóa luật sư
const deleteLawyer = async (req, res) => {
  try {
    await prisma.lawyer.delete({
      where: { id: parseInt(req.params.id) }
    });
    res.json({ success: true, message: 'Xóa luật sư thành công' });
  } catch (error) {
    console.error('Delete lawyer error:', error);
    res.status(500).json({ success: false, message: 'Lỗi xóa luật sư' });
  }
};

// Lấy danh sách chuyên môn
const getSpecializations = async (req, res) => {
  try {
    const specializations = [
      { value: 'HINH_SU', label: 'Hình sự', icon: '⚖️' },
      { value: 'DAN_SU', label: 'Dân sự', icon: '📝' },
      { value: 'DAT_DAI', label: 'Đất đai - Bất động sản', icon: '🏠' },
      { value: 'HON_NHAN', label: 'Hôn nhân - Gia đình', icon: '💑' },
      { value: 'DOANH_NGHIEP', label: 'Doanh nghiệp - Thương mại', icon: '🏢' },
      { value: 'LAO_DONG', label: 'Lao động', icon: '👥' },
      { value: 'SO_HUU_TRI_TUE', label: 'Sở hữu trí tuệ', icon: '®️' },
      { value: 'DAU_TU', label: 'Đầu tư', icon: '💰' },
      { value: 'THUE', label: 'Thuế', icon: '📊' }
    ];
    res.json({ success: true, data: specializations });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi lấy danh sách chuyên môn' });
  }
};

module.exports = {
  getLawyerDirectory,
  getManagedLawyers,
  getLawyers,
  getAllLawyers,
  getLawyerBySlug,
  getLawyerById,
  createLawyer,
  updateLawyer,
  deleteLawyer,
  getSpecializations
};