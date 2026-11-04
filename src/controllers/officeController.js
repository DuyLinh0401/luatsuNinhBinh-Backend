// Trụ sở & văn phòng hiển thị ở trang Liên hệ.
// Quy tắc: luôn có đúng một trụ sở chính (đang hiển thị); bản đồ chỉ nhận mã nhúng/URL Google Maps hợp lệ,
// tọa độ lấy từ chính mã nhúng nếu có để hai thông tin không lệch nhau.
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parseId } = require('../utils/http');

const LIMITS = { name: 200, address: 500, phone: 50, email: 160, workingHours: 200 };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// URL nhúng Google Maps: /maps/embed?pb=... hoặc maps?q=...&output=embed
const EMBED_URL = /^https:\/\/(www\.|maps\.)?google\.[a-z.]+\/maps(\/embed\?|\?)[^\s"'<>]*$/i;

const ORDER_BY = [{ isMain: 'desc' }, { order: 'asc' }, { id: 'asc' }];

// Nhận mã <iframe> dán từ Google Maps hoặc URL nhúng => trả URL đã kiểm tra, '' => null
const normalizeMapEmbed = (value) => {
  const raw = `${value ?? ''}`.trim();
  if (!raw) return null;
  const src = (/<iframe[^>]*\ssrc=["']([^"']+)["']/i.exec(raw)?.[1] || raw).replace(/&amp;/g, '&');
  const isEmbed = EMBED_URL.test(src) && (/\/maps\/embed\?/i.test(src) || /[?&]output=embed\b/i.test(src));
  if (!isEmbed) {
    throw new HttpError(400, 'Mã nhúng bản đồ không hợp lệ. Trên Google Maps chọn Chia sẻ → Nhúng bản đồ → Sao chép HTML rồi dán vào.');
  }
  return src;
};

// Mã nhúng dạng pb=...!2d<kinh độ>!3d<vĩ độ>... => tọa độ
const coordsFromEmbed = (src) => {
  const lng = /!2d(-?\d+(?:\.\d+)?)/.exec(src || '')?.[1];
  const lat = /!3d(-?\d+(?:\.\d+)?)/.exec(src || '')?.[1];
  return lat && lng ? { latitude: Number(Number(lat).toFixed(6)), longitude: Number(Number(lng).toFixed(6)) } : null;
};

const toCoordinate = (value, min, max, label) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} không hợp lệ`);
  return n;
};

// Chỉ nhận các trường cho phép; isCreate => bắt buộc tên, địa chỉ, điện thoại
const buildData = (body, isCreate) => {
  const data = {};
  for (const key of Object.keys(LIMITS)) {
    if (body[key] === undefined) continue;
    const text = `${body[key] ?? ''}`.trim().slice(0, LIMITS[key]);
    data[key] = text || null;
  }
  for (const key of ['name', 'address', 'phone']) {
    if ((isCreate || key in data) && !data[key]) {
      throw new HttpError(400, { name: 'Vui lòng nhập tên văn phòng', address: 'Vui lòng nhập địa chỉ', phone: 'Vui lòng nhập số điện thoại' }[key]);
    }
  }
  if (data.email && !EMAIL_PATTERN.test(data.email)) throw new HttpError(400, 'Email không hợp lệ');

  const latitude = toCoordinate(body.latitude, -90, 90, 'Vĩ độ');
  const longitude = toCoordinate(body.longitude, -180, 180, 'Kinh độ');
  if (latitude !== undefined) data.latitude = latitude;
  if (longitude !== undefined) data.longitude = longitude;

  if (body.mapEmbed !== undefined) {
    data.mapEmbed = normalizeMapEmbed(body.mapEmbed);
    const fromEmbed = coordsFromEmbed(data.mapEmbed);
    if (fromEmbed) Object.assign(data, fromEmbed);
  }
  if ((data.latitude == null) !== (data.longitude == null) && ('latitude' in data || 'longitude' in data)) {
    throw new HttpError(400, 'Cần nhập đủ cả vĩ độ và kinh độ (hoặc để trống cả hai)');
  }

  if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
  if (typeof body.isMain === 'boolean') data.isMain = body.isMain;
  return data;
};

// Bảo đảm còn đúng một trụ sở chính đang hiển thị (gọi trong transaction)
const ensureMainOffice = async (tx) => {
  const mains = await tx.office.findMany({ where: { isMain: true, isActive: true }, orderBy: ORDER_BY, select: { id: true } });
  if (mains.length === 1) return;
  if (mains.length > 1) {
    await tx.office.updateMany({ where: { isMain: true, id: { not: mains[0].id } }, data: { isMain: false } });
    return;
  }
  await tx.office.updateMany({ where: { isMain: true }, data: { isMain: false } });
  const next = await tx.office.findFirst({ where: { isActive: true }, orderBy: [{ order: 'asc' }, { id: 'asc' }], select: { id: true } });
  if (next) await tx.office.update({ where: { id: next.id }, data: { isMain: true } });
};

// GET /offices — công khai: chỉ văn phòng đang hiển thị, trụ sở chính đứng đầu
const getOffices = asyncHandler(async (req, res) => {
  const offices = await prisma.office.findMany({ where: { isActive: true }, orderBy: ORDER_BY });
  res.json({ success: true, data: offices });
}, 'Lỗi lấy danh sách văn phòng');

// GET /offices/manage — quản trị: cả văn phòng đang ẩn, theo thứ tự hiển thị
const getManageOffices = asyncHandler(async (req, res) => {
  const offices = await prisma.office.findMany({ orderBy: [{ order: 'asc' }, { id: 'asc' }] });
  res.json({ success: true, data: offices });
}, 'Lỗi lấy danh sách văn phòng');

const getOfficeById = asyncHandler(async (req, res) => {
  const office = await prisma.office.findUnique({ where: { id: parseId(req.params.id) } });
  if (!office) throw new HttpError(404, 'Không tìm thấy văn phòng');
  res.json({ success: true, data: office });
}, 'Lỗi lấy chi tiết văn phòng');

const createOffice = asyncHandler(async (req, res) => {
  const data = buildData(req.body || {}, true);
  if (data.isMain && data.isActive === false) throw new HttpError(400, 'Trụ sở chính phải ở trạng thái hiển thị');

  const office = await prisma.$transaction(async (tx) => {
    // Văn phòng mới xếp cuối danh sách
    const last = await tx.office.aggregate({ _max: { order: true } });
    if (data.isMain) await tx.office.updateMany({ where: { isMain: true }, data: { isMain: false } });
    const created = await tx.office.create({ data: { ...data, order: (last._max.order ?? 0) + 1 } });
    await ensureMainOffice(tx);
    return tx.office.findUnique({ where: { id: created.id } });
  });
  res.status(201).json({ success: true, data: office });
}, 'Lỗi tạo văn phòng');

const updateOffice = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await prisma.office.findUnique({ where: { id } });
  if (!current) throw new HttpError(404, 'Không tìm thấy văn phòng');

  const data = buildData(req.body || {}, false);
  const willBeMain = data.isMain ?? current.isMain;
  const willBeActive = data.isActive ?? current.isActive;
  if (willBeMain && !willBeActive) {
    throw new HttpError(400, 'Không thể ẩn trụ sở chính. Hãy đặt văn phòng khác làm trụ sở chính trước.');
  }
  if (current.isMain && data.isMain === false) {
    throw new HttpError(400, 'Phải luôn có một trụ sở chính. Hãy đặt văn phòng khác làm trụ sở chính.');
  }

  const office = await prisma.$transaction(async (tx) => {
    if (data.isMain && !current.isMain) await tx.office.updateMany({ where: { isMain: true }, data: { isMain: false } });
    await tx.office.update({ where: { id }, data });
    await ensureMainOffice(tx);
    return tx.office.findUnique({ where: { id } });
  });
  res.json({ success: true, data: office });
}, 'Lỗi cập nhật văn phòng');

// PUT /offices/reorder — { ids: [...] } theo thứ tự mới
const reorderOffices = asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((v) => parseId(v)) : [];
  if (!ids.length || new Set(ids).size !== ids.length) throw new HttpError(400, 'Danh sách sắp xếp không hợp lệ');
  const total = await prisma.office.count({ where: { id: { in: ids } } });
  if (total !== ids.length) throw new HttpError(400, 'Danh sách có văn phòng không tồn tại');
  await prisma.$transaction(ids.map((id, index) => prisma.office.update({ where: { id }, data: { order: index + 1 } })));
  res.json({ success: true, data: await prisma.office.findMany({ orderBy: [{ order: 'asc' }, { id: 'asc' }] }) });
}, 'Lỗi sắp xếp văn phòng');

// Xóa trụ sở chính => tự chuyển văn phòng đang hiển thị kế tiếp thành trụ sở chính
const deleteOffice = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  await prisma.$transaction(async (tx) => {
    await tx.office.delete({ where: { id } });
    await ensureMainOffice(tx);
  });
  res.json({ success: true, message: 'Đã xóa văn phòng' });
}, 'Lỗi xóa văn phòng');

module.exports = { getOffices, getManageOffices, getOfficeById, createOffice, updateOffice, reorderOffices, deleteOffice };
