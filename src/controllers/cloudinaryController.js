// API theo dõi Cloudinary cho quản trị viên: /api/admin/cloudinary/*
const { HttpError, asyncHandler } = require('../utils/http');
const usageService = require('../utils/cloudinaryUsage');

// Lỗi kết nối database (Prisma) => 503 thay vì 500 chung chung
const DB_DOWN_CODES = ['P1001', 'P1002', 'P1008', 'P1017'];
const isDbDown = (error) =>
  DB_DOWN_CODES.includes(error?.code) || error?.name === 'PrismaClientInitializationError' || error?.name === 'PrismaClientRustPanicError';
const dbSafe = (fn, message) => asyncHandler(async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (error) {
    if (isDbDown(error)) {
      console.error('[cloudinary-usage] database không kết nối được:', error.code || error.name);
      throw new HttpError(503, 'Không kết nối được cơ sở dữ liệu. Vui lòng thử lại sau.', 'DATABASE_UNAVAILABLE');
    }
    throw error;
  }
}, message);

// ---------- Kiểm tra tham số ----------

const SORT_FIELDS = { created_at: 'created_at', createdAt: 'created_at', bytes: 'bytes', size: 'bytes' };
const CURSOR_PATTERN = /^[A-Za-z0-9+/=_-]{1,512}$/;

const parseResourceQuery = (query) => {
  const errors = [];
  const out = {};

  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.push('limit phải là số nguyên từ 1 đến 100');
  out.limit = limit;

  if (query.page !== undefined) errors.push('Cloudinary phân trang theo cursor: dùng tham số cursor (nextCursor của trang trước) thay cho page');

  const type = query.resource_type ?? query.resourceType ?? 'all';
  if (!['all', ...usageService.RESOURCE_TYPES].includes(type)) errors.push('resource_type phải là all, image, video hoặc raw');
  out.resourceType = type === 'all' ? null : type;

  const format = `${query.format ?? ''}`.trim().toLowerCase();
  if (format && !/^[a-z0-9]{1,10}$/.test(format)) errors.push('format không hợp lệ (vd jpg, png, mp4)');
  out.format = format || null;

  const q = `${query.q ?? ''}`.trim();
  if (q.length > 100) errors.push('q tối đa 100 ký tự');
  out.q = q;

  const sortBy = SORT_FIELDS[query.sort_by ?? query.sortBy ?? 'created_at'];
  if (!sortBy) errors.push('sort_by phải là created_at hoặc bytes');
  out.sortBy = sortBy;

  const order = `${query.order ?? 'desc'}`.toLowerCase();
  if (!['asc', 'desc'].includes(order)) errors.push('order phải là asc hoặc desc');
  out.order = order;

  if (query.cursor !== undefined && query.cursor !== '' && !CURSOR_PATTERN.test(`${query.cursor}`)) errors.push('cursor không hợp lệ');
  out.cursor = query.cursor || null;

  if (errors.length) throw new HttpError(400, errors.join('; '), 'INVALID_QUERY');
  return out;
};

// ---------- Handlers ----------

// GET /usage — số liệu Usage API đã chuẩn hóa (qua cache)
const getUsage = asyncHandler(async (req, res) => {
  const entry = await usageService.getUsage();
  res.json({ success: true, data: { usage: entry.data, alerts: usageService.alertsOf(entry.data), cache: usageService.cacheInfo(entry) } });
}, 'Lỗi lấy số liệu Cloudinary');

// GET /resources — danh sách tài nguyên (Search API)
const getResources = asyncHandler(async (req, res) => {
  const params = parseResourceQuery(req.query);
  res.json({ success: true, data: await usageService.listResources(params) });
}, 'Lỗi lấy danh sách tài nguyên');

// GET /usage/history?range=7d|30d|90d (hoặc days=7|30|90)
const getHistory = dbSafe(async (req, res) => {
  const range = req.query.range ?? (req.query.days !== undefined ? `${req.query.days}d` : '30d');
  if (!usageService.HISTORY_RANGES[range]) throw new HttpError(400, 'range phải là 7d, 30d hoặc 90d', 'INVALID_QUERY');
  res.json({ success: true, data: await usageService.getHistory(range) });
}, 'Lỗi lấy lịch sử Cloudinary');

// POST /sync — đồng bộ thủ công (giới hạn tần suất theo người dùng)
const SYNC_WINDOW_MS = 10 * 60 * 1000;
const SYNC_MAX_PER_WINDOW = 5;
const syncAttempts = new Map(); // userId -> [timestamps]

const assertSyncAllowed = (userId) => {
  const cutoff = Date.now() - SYNC_WINDOW_MS;
  const recent = (syncAttempts.get(userId) || []).filter((t) => t > cutoff);
  if (recent.length >= SYNC_MAX_PER_WINDOW) {
    const retryAfter = Math.ceil((recent[0] + SYNC_WINDOW_MS - Date.now()) / 1000);
    throw Object.assign(new HttpError(429, `Bạn đã đồng bộ quá nhiều lần. Thử lại sau ${Math.ceil(retryAfter / 60)} phút.`, 'SYNC_RATE_LIMITED'), { retryAfter });
  }
  recent.push(Date.now());
  syncAttempts.set(userId, recent);
};

const syncUsage = dbSafe(async (req, res) => {
  try {
    assertSyncAllowed(req.user.id);
  } catch (error) {
    if (error.retryAfter) res.set('Retry-After', `${error.retryAfter}`);
    throw error;
  }
  const result = await usageService.syncUsage({ userId: req.user.id, source: 'manual' });
  res.status(result.deduplicated ? 200 : 201).json({
    success: true,
    message: result.deduplicated ? 'Dữ liệu vừa được đồng bộ gần đây, dùng lại bản mới nhất.' : 'Đã đồng bộ dữ liệu Cloudinary.',
    data: { ...result, alerts: usageService.alertsOf(result.usage) }
  });
}, 'Lỗi đồng bộ Cloudinary');

// GET /overview — dữ liệu tổng hợp cho Dashboard (Usage qua cache + snapshot gần nhất)
const getOverview = asyncHandler(async (req, res) => {
  const warnings = [];
  const [usageResult, snapshotResult] = await Promise.allSettled([usageService.getUsage(), usageService.latestSnapshot()]);

  if (usageResult.status === 'rejected' && snapshotResult.status === 'rejected') throw usageResult.reason;

  let lastSync = null;
  if (snapshotResult.status === 'fulfilled') lastSync = usageService.snapshotSummary(snapshotResult.value);
  else warnings.push({ code: 'DATABASE_UNAVAILABLE', message: 'Không đọc được lịch sử đồng bộ (cơ sở dữ liệu).' });

  let usage = null;
  let cache = null;
  if (usageResult.status === 'fulfilled') {
    usage = usageResult.value.data;
    cache = usageService.cacheInfo(usageResult.value);
  } else {
    const err = usageResult.reason;
    warnings.push({ code: err.code || 'CLOUDINARY_ERROR', message: err.message });
  }

  res.json({
    success: true,
    data: {
      usage,
      cache,
      alerts: usage ? usageService.alertsOf(usage) : [],
      thresholds: usageService.config.thresholds,
      // Thống kê theo loại từ Search API (lần đồng bộ gần nhất) — tách riêng khỏi số liệu Usage API
      mediaStats: {
        total: usage?.resources.total ?? null,
        derived: usage?.resources.derived ?? null,
        imageCount: lastSync?.imageCount ?? null,
        videoCount: lastSync?.videoCount ?? null,
        rawCount: lastSync?.rawCount ?? null,
        imageBytes: lastSync?.imageBytes ?? null,
        videoBytes: lastSync?.videoBytes ?? null,
        rawBytes: lastSync?.rawBytes ?? null,
        bytesComplete: lastSync?.resourceBytesComplete ?? null,
        countedAt: lastSync?.syncedAt ?? null
      },
      lastSync,
      syncPolicy: {
        minIntervalMinutes: usageService.config.minSyncIntervalMs / 60000,
        cacheMinutes: usageService.config.cacheMs / 60000
      },
      warnings
    }
  });
}, 'Lỗi lấy tổng quan Cloudinary');

module.exports = { getUsage, getResources, getHistory, syncUsage, getOverview, parseResourceQuery };
