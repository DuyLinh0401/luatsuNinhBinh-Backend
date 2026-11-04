// Tiện ích dùng chung cho controller của cổng thông tin

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code; // mã lỗi cho client xử lý riêng (tùy chọn)
  }
}

// Bọc handler: chuyển lỗi Prisma/HttpError thành response chuẩn { success, message }
const asyncHandler = (fn, fallbackMessage = 'Lỗi máy chủ') => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message, ...(error.code && { code: error.code }) });
    }
    if (error.code === 'P2002') {
      const fields = [].concat(error.meta?.target || []).join(', ');
      return res.status(409).json({ success: false, message: `Giá trị đã tồn tại: ${fields}` });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy dữ liệu' });
    }
    if (error.code === 'P2003') {
      return res.status(409).json({ success: false, message: 'Dữ liệu đang được sử dụng ở nơi khác' });
    }
    console.error(`${fallbackMessage}:`, error);
    res.status(500).json({ success: false, message: fallbackMessage });
  }
};

const parsePagination = (query, defaultLimit = 10, maxLimit = 100) => {
  const page = Math.max(parseInt(query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit) || defaultLimit, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

const paginated = (items, total, { page, limit }) => ({
  items,
  pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
});

const toInt = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = parseInt(value);
  return Number.isNaN(n) ? undefined : n;
};

const parseId = (value) => {
  const id = toInt(value);
  if (!id) throw new HttpError(400, 'ID không hợp lệ');
  return id;
};

// '' -> null, undefined -> undefined (không cập nhật), chuỗi -> Date
const toDate = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `Ngày không hợp lệ: ${value}`);
  return d;
};

const toBool = (value) => {
  if (value === undefined) return undefined;
  return value === true || value === 'true' || value === 1 || value === '1';
};

// Chỉ lấy các key có trong body (để PUT không ghi đè trường không gửi lên)
const pick = (source, keys) =>
  keys.reduce((acc, key) => {
    if (source[key] !== undefined) acc[key] = source[key];
    return acc;
  }, {});

const assertEnum = (value, allowed, label) => {
  if (value === undefined) return undefined;
  if (!allowed.includes(value)) throw new HttpError(400, `${label} không hợp lệ: ${value}`);
  return value;
};

const requireFields = (body, fields) => {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === null || body[f] === '');
  if (missing.length) throw new HttpError(400, `Thiếu thông tin bắt buộc: ${missing.join(', ')}`);
};

module.exports = {
  HttpError,
  asyncHandler,
  parsePagination,
  paginated,
  toInt,
  parseId,
  toDate,
  toBool,
  pick,
  assertEnum,
  requireFields
};
