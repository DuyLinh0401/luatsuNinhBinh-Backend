// Theo dõi dung lượng & mức tiêu thụ Cloudinary (chỉ dùng phía server, dùng chung client ở utils/cloudinary.js).
//
// Hai nguồn số liệu KHÔNG được cộng lẫn vào nhau:
//  - Usage API (GET /usage): storage, bandwidth, transformations, credits, tổng resources — số liệu tính phí.
//  - Search API: đếm/tính dung lượng theo resource_type — thống kê tài nguyên, chỉ để tham khảo.
//
// Không tự đặt quota: limit nào API không trả về thì để null và không tính phần trăm.
const prisma = require('./prisma');
const { HttpError } = require('./http');
const { isConfigured, client } = require('./cloudinary');

const MINUTE = 60 * 1000;
const intEnv = (name, fallback, min, max) => {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

// Ngưỡng cảnh báo là cấu hình của ứng dụng (không phải giới hạn của Cloudinary)
const parseThresholds = () => {
  const parts = `${process.env.CLOUDINARY_ALERT_THRESHOLDS || ''}`.split(',').map(Number);
  const valid = parts.length === 3 && parts.every((n) => Number.isFinite(n) && n > 0 && n <= 100) && parts[0] < parts[1] && parts[1] < parts[2];
  const [warning, critical, danger] = valid ? parts : [50, 80, 95];
  return { warning, critical, danger };
};

const config = {
  cacheMs: intEnv('CLOUDINARY_USAGE_CACHE_MINUTES', 20, 15, 30) * MINUTE,
  timeoutMs: intEnv('CLOUDINARY_API_TIMEOUT_MS', 15000, 1, 60000),
  minSyncIntervalMs: intEnv('CLOUDINARY_SYNC_MIN_INTERVAL_MINUTES', 5, 1, 120) * MINUTE,
  retentionDays: intEnv('CLOUDINARY_USAGE_RETENTION_DAYS', 400, 30, 3650),
  // Mỗi trang Search API tối đa 500 tài nguyên; vượt số trang này thì dung lượng theo loại chỉ là một phần
  maxScanPages: intEnv('CLOUDINARY_RESOURCE_SCAN_MAX_PAGES', 20, 1, 200),
  thresholds: parseThresholds()
};

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const round = (n, digits = 2) => (n == null ? null : Number(n.toFixed(digits)));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---------- Lỗi & timeout ----------

// Không bao giờ để lộ API key/secret trong log hoặc thông báo lỗi
const redact = (text) => {
  let out = `${text || ''}`;
  for (const key of ['CLOUDINARY_API_SECRET', 'CLOUDINARY_API_KEY']) {
    if (process.env[key]) out = out.split(process.env[key]).join('***');
  }
  return out.slice(0, 300);
};

const withTimeout = (promise, label) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${label} quá thời gian ${config.timeoutMs}ms`), { isTimeout: true })), config.timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

// Chuyển lỗi SDK/timeout thành HttpError có mã để client xử lý
const toServiceError = (error, label) => {
  if (error instanceof HttpError) return error;
  const httpCode = error?.error?.http_code || error?.http_code;
  const message = redact(error?.error?.message || error?.message);
  console.error(`[cloudinary-usage] ${label} lỗi${httpCode ? ` (HTTP ${httpCode})` : ''}: ${message}`);
  if (error?.isTimeout) return new HttpError(504, 'Cloudinary không phản hồi kịp. Vui lòng thử lại sau.', 'CLOUDINARY_TIMEOUT');
  if (httpCode === 420 || httpCode === 429) return new HttpError(429, 'Đã chạm giới hạn số lần gọi Admin API của Cloudinary. Vui lòng thử lại sau.', 'CLOUDINARY_RATE_LIMITED');
  if (httpCode === 401 || httpCode === 403) return new HttpError(502, 'Cloudinary từ chối xác thực. Kiểm tra CLOUDINARY_* trong .env của server.', 'CLOUDINARY_AUTH_FAILED');
  return new HttpError(502, 'Không lấy được dữ liệu từ Cloudinary.', 'CLOUDINARY_ERROR');
};

const call = async (label, fn) => {
  if (!isConfigured()) throw new HttpError(503, 'Chưa cấu hình Cloudinary trên server.', 'CLOUDINARY_NOT_CONFIGURED');
  try {
    return await withTimeout(fn(client()), label);
  } catch (error) {
    throw toServiceError(error, label);
  }
};

// ---------- Chuẩn hóa Usage API ----------

const statusOf = (percent) => {
  if (percent == null) return 'unknown';
  const t = config.thresholds;
  if (percent >= t.danger) return 'danger';
  if (percent >= t.critical) return 'critical';
  if (percent >= t.warning) return 'warning';
  return 'normal';
};

// Một chỉ số của Usage API: { usage, limit?, used_percent?, credits_usage? }
const normalizeMetric = (metric, unit) => {
  if (!metric || typeof metric !== 'object') return { available: false, unit };
  const usage = num(metric.usage);
  const limit = num(metric.limit) > 0 ? num(metric.limit) : null;
  // Chỉ tính % khi có limit thật; nếu API tự trả used_percent thì dùng lại
  const usedPercent = limit != null && usage != null ? (usage / limit) * 100 : num(metric.used_percent);
  const remaining = limit != null && usage != null ? Math.max(limit - usage, 0) : null;
  const result = {
    available: usage != null,
    unit,
    usage,
    limit,
    remaining,
    usedPercent: round(usedPercent),
    credits: num(metric.credits_usage),
    status: statusOf(usedPercent)
  };
  if (unit === 'bytes') {
    const conv = (v, d) => (v == null ? null : round(v / d, 3));
    Object.assign(result, {
      usageMb: conv(usage, MB), usageGb: conv(usage, GB),
      limitGb: conv(limit, GB), remainingGb: conv(remaining, GB)
    });
  }
  return result;
};

const CREDIT_PARTS = [
  ['storage', 'Lưu trữ'],
  ['bandwidth', 'Băng thông'],
  ['transformations', 'Transformations'],
  ['impressions', 'Lượt hiển thị'],
  ['seconds_delivered', 'Giây video phát']
];

const normalizeUsage = (raw, fetchedAt) => {
  const credits = raw.credits && typeof raw.credits === 'object' ? raw.credits : null;
  const creditsUsage = num(credits?.usage);
  const creditsLimit = num(credits?.limit) > 0 ? num(credits.limit) : null;
  const creditsPercent = creditsLimit != null && creditsUsage != null ? (creditsUsage / creditsLimit) * 100 : num(credits?.used_percent);

  // Thành phần đóng góp credits: chỉ những mục API trả credits_usage
  const parts = CREDIT_PARTS.map(([key, label]) => ({ key, label, credits: num(raw[key]?.credits_usage) })).filter((p) => p.credits != null);
  const partsTotal = parts.reduce((sum, p) => sum + p.credits, 0);
  const breakdown = parts.map((p) => ({ ...p, share: partsTotal > 0 ? round((p.credits / partsTotal) * 100, 1) : null }));

  const storage = normalizeMetric(raw.storage, 'bytes');
  const bandwidth = normalizeMetric(raw.bandwidth, 'bytes');
  const transformations = normalizeMetric(raw.transformations, 'count');

  const notes = [];
  for (const [label, metric] of [['Storage', storage], ['Bandwidth', bandwidth], ['Transformations', transformations]]) {
    if (!metric.available) notes.push(`${label}: Usage API không trả về số liệu.`);
    else if (metric.limit == null) notes.push(`${label}: gói hiện tại không có giới hạn riêng${metric.credits != null ? ', được quy đổi sang credits' : ''}.`);
  }
  if (!credits) notes.push('Credits: Usage API không trả về (gói không tính theo credits).');
  notes.push('Số ảnh/video/raw theo loại lấy từ Search API khi đồng bộ, không phải từ Usage API.');

  return {
    plan: raw.plan || null,
    usageDate: raw.last_updated || null,
    requestedAt: raw.date_requested || null,
    fetchedAt,
    billingModel: creditsLimit != null ? 'credits' : 'quota',
    storage,
    bandwidth,
    transformations,
    impressions: normalizeMetric(raw.impressions, 'count'),
    secondsDelivered: normalizeMetric(raw.seconds_delivered, 'seconds'),
    credits: {
      available: creditsUsage != null,
      usage: creditsUsage,
      limit: creditsLimit,
      remaining: creditsLimit != null && creditsUsage != null ? round(Math.max(creditsLimit - creditsUsage, 0)) : null,
      usedPercent: round(creditsPercent),
      status: statusOf(creditsPercent),
      breakdown
    },
    resources: {
      total: num(raw.resources),
      derived: num(raw.derived_resources),
      objects: num(raw.objects?.usage)
    },
    requests: num(raw.requests),
    mediaLimits: raw.media_limits || null,
    rateLimit: raw.rate_limit_allowed != null
      ? { allowed: raw.rate_limit_allowed, remaining: raw.rate_limit_remaining ?? null, resetAt: raw.rate_limit_reset_at || null }
      : null,
    thresholds: config.thresholds,
    notes
  };
};

// Các chỉ số đang ở mức cảnh báo trở lên (để hiển thị "gần chạm giới hạn")
const alertsOf = (usage) => {
  const items = [
    ['credits', 'Credits', usage.credits],
    ['storage', 'Storage', usage.storage],
    ['bandwidth', 'Bandwidth', usage.bandwidth],
    ['transformations', 'Transformations', usage.transformations]
  ];
  return items
    .filter(([, , m]) => m && ['warning', 'critical', 'danger'].includes(m.status))
    .map(([key, label, m]) => ({ key, label, status: m.status, usedPercent: m.usedPercent, usage: m.usage, limit: m.limit }));
};

// ---------- Cache Usage API (15–30 phút, chống gọi dồn) ----------

let usageCache = null; // { data, fetchedAt, expiresAt, source }
let inflightUsage = null;

const fetchUsageRaw = () => call('Usage API', (cld) => cld.api.usage());

const cacheUsage = (raw, fetchedAt, source) => {
  const data = normalizeUsage(raw, fetchedAt.toISOString());
  usageCache = { data, raw, fetchedAt, expiresAt: new Date(fetchedAt.getTime() + config.cacheMs), source };
  return usageCache;
};

const latestSnapshot = () => prisma.cloudinaryUsageSnapshot.findFirst({ orderBy: { syncedAt: 'desc' } });

/**
 * Số liệu Usage đã chuẩn hóa. Thứ tự: cache bộ nhớ còn hạn → snapshot DB còn hạn → gọi Cloudinary.
 * force: bỏ qua cache (chỉ dùng khi đồng bộ).
 */
const getUsage = async ({ force = false } = {}) => {
  const now = Date.now();
  if (!force && usageCache && usageCache.expiresAt.getTime() > now) {
    return { ...usageCache, source: 'cache' };
  }
  if (!force) {
    // Server vừa khởi động: dùng snapshot gần nhất nếu còn trong thời hạn cache, tránh gọi API
    const snap = await latestSnapshot().catch(() => null);
    if (snap?.raw && now - snap.syncedAt.getTime() < config.cacheMs) {
      return { ...cacheUsage(snap.raw, snap.syncedAt, 'snapshot'), source: 'snapshot' };
    }
  }
  if (!inflightUsage) {
    inflightUsage = fetchUsageRaw()
      .then((raw) => cacheUsage(raw, new Date(), 'cloudinary'))
      .finally(() => { inflightUsage = null; });
  }
  const fresh = await inflightUsage;
  return { ...fresh, source: 'cloudinary' };
};

const cacheInfo = (entry) => ({
  source: entry.source,
  fetchedAt: entry.fetchedAt.toISOString(),
  expiresAt: entry.expiresAt.toISOString(),
  ttlMinutes: config.cacheMs / MINUTE
});

// ---------- Search API: thống kê tài nguyên ----------

const RESOURCE_TYPES = ['image', 'video', 'raw'];

const countByType = (type) =>
  call(`Search API (đếm ${type})`, (cld) => cld.search.expression(`resource_type:${type}`).fields(['bytes']).max_results(1).execute())
    .then((r) => num(r.total_count));

// Cộng dồn bytes theo từng trang (500/trang), không giữ danh sách trong bộ nhớ
const sumBytesByType = async (type) => {
  let cursor;
  let bytes = 0;
  for (let page = 0; page < config.maxScanPages; page++) {
    const result = await call(`Search API (dung lượng ${type})`, (cld) => {
      const query = cld.search.expression(`resource_type:${type}`).fields(['bytes']).max_results(500);
      return (cursor ? query.next_cursor(cursor) : query).execute();
    });
    for (const r of result.resources || []) bytes += num(r.bytes) || 0;
    cursor = result.next_cursor;
    if (!cursor) return { bytes, complete: true };
  }
  return { bytes, complete: false };
};

const getResourceStats = async () => {
  const stats = { complete: true, errors: [] };
  for (const type of RESOURCE_TYPES) {
    try {
      stats[`${type}Count`] = await countByType(type);
      if (stats[`${type}Count`] === 0) {
        stats[`${type}Bytes`] = 0;
      } else {
        const { bytes, complete } = await sumBytesByType(type);
        stats[`${type}Bytes`] = bytes;
        if (!complete) stats.complete = false;
      }
    } catch (error) {
      stats[`${type}Count`] = null;
      stats[`${type}Bytes`] = null;
      stats.complete = false;
      stats.errors.push(`${type}: ${error.message}`);
    }
  }
  return stats;
};

// ---------- Danh sách tài nguyên (Search API, phân trang theo cursor) ----------

const resourceCache = new Map(); // key -> { expiresAt, data }
const RESOURCE_CACHE_MS = MINUTE;

const SEARCH_TOKEN = /^[\p{L}\p{N}_\-./]+$/u;

// Từ khóa => biểu thức Search: mỗi từ khớp tiền tố tên tệp; có "/" thì khớp tiền tố public_id (thư mục)
const buildExpression = ({ q, resourceType, format }) => {
  const parts = [];
  if (resourceType) parts.push(`resource_type:${resourceType}`);
  if (format) parts.push(`format:${format}`);
  for (const token of (q || '').split(/\s+/).filter(Boolean)) {
    if (!SEARCH_TOKEN.test(token)) continue;
    parts.push(token.includes('/') ? `public_id:${token.replace(/\/+$/, '')}/*` : `${token}*`);
  }
  return parts.join(' AND ');
};

const toResourceItem = (r) => ({
  assetId: r.asset_id,
  publicId: r.public_id,
  resourceType: r.resource_type,
  format: r.format || null,
  bytes: num(r.bytes),
  width: num(r.width),
  height: num(r.height),
  duration: num(r.duration),
  folder: r.asset_folder ?? r.folder ?? null,
  createdAt: r.created_at || null,
  secureUrl: r.secure_url || null
});

const listResources = async ({ q, resourceType, format, sortBy, order, limit, cursor }) => {
  const expression = buildExpression({ q, resourceType, format });
  const key = JSON.stringify([expression, sortBy, order, limit, cursor || '']);
  const hit = resourceCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return { ...hit.data, cached: true };

  const result = await call('Search API (danh sách)', (cld) => {
    let query = cld.search.max_results(limit).sort_by(sortBy, order);
    if (expression) query = query.expression(expression);
    if (cursor) query = query.next_cursor(cursor);
    return query.execute();
  });

  const data = {
    items: (result.resources || []).map(toResourceItem),
    totalCount: num(result.total_count),
    nextCursor: result.next_cursor || null,
    limit,
    query: { q: q || '', resourceType: resourceType || 'all', format: format || '', sortBy, order }
  };
  if (resourceCache.size > 200) resourceCache.clear();
  resourceCache.set(key, { expiresAt: Date.now() + RESOURCE_CACHE_MS, data });
  return { ...data, cached: false };
};

// ---------- Đồng bộ & lịch sử ----------

let inflightSync = null;

const snapshotSummary = (s) => s && ({
  id: s.id,
  syncedAt: s.syncedAt.toISOString(),
  source: s.source,
  usageDate: s.usageDate ? s.usageDate.toISOString().slice(0, 10) : null,
  imageCount: s.imageCount,
  videoCount: s.videoCount,
  rawCount: s.rawCount,
  imageBytes: s.imageBytes,
  videoBytes: s.videoBytes,
  rawBytes: s.rawBytes,
  resourceBytesComplete: s.resourceBytesComplete
});

/**
 * Gọi Usage API + Search API, lưu snapshot. Lần đồng bộ trước còn mới hơn minSyncInterval
 * => không gọi Cloudinary, không lưu trùng, trả lại snapshot gần nhất (deduplicated: true).
 */
const syncUsage = async ({ userId = null, source = 'manual' } = {}) => {
  if (inflightSync) return { ...(await inflightSync), joined: true };

  inflightSync = (async () => {
    const last = await latestSnapshot();
    if (last && Date.now() - last.syncedAt.getTime() < config.minSyncIntervalMs) {
      const usage = await getUsage();
      return {
        deduplicated: true,
        nextAllowedAt: new Date(last.syncedAt.getTime() + config.minSyncIntervalMs).toISOString(),
        snapshot: snapshotSummary(last),
        usage: usage.data,
        cache: cacheInfo(usage)
      };
    }

    const usage = await getUsage({ force: true });
    const raw = usage.raw;
    const stats = await getResourceStats();
    const n = usage.data;

    const snapshot = await prisma.cloudinaryUsageSnapshot.create({
      data: {
        plan: n.plan,
        usageDate: n.usageDate ? new Date(`${n.usageDate}T00:00:00Z`) : null,
        storageUsage: n.storage.usage,
        storageLimit: n.storage.limit,
        storageCredits: n.storage.credits,
        bandwidthUsage: n.bandwidth.usage,
        bandwidthLimit: n.bandwidth.limit,
        bandwidthCredits: n.bandwidth.credits,
        transformationsUsage: n.transformations.usage,
        transformationsLimit: n.transformations.limit,
        transformationsCredits: n.transformations.credits,
        creditsUsage: n.credits.usage,
        creditsLimit: n.credits.limit,
        resourcesCount: n.resources.total,
        derivedResourcesCount: n.resources.derived,
        imageCount: stats.imageCount,
        videoCount: stats.videoCount,
        rawCount: stats.rawCount,
        imageBytes: stats.imageBytes,
        videoBytes: stats.videoBytes,
        rawBytes: stats.rawBytes,
        resourceBytesComplete: stats.complete,
        raw,
        source,
        syncedById: userId,
        syncedAt: usage.fetchedAt
      }
    });

    // Chính sách lưu trữ: xóa snapshot cũ hơn CLOUDINARY_USAGE_RETENTION_DAYS
    const cutoff = new Date(Date.now() - config.retentionDays * 24 * 60 * MINUTE);
    const pruned = await prisma.cloudinaryUsageSnapshot.deleteMany({ where: { syncedAt: { lt: cutoff } } });

    return {
      deduplicated: false,
      snapshot: snapshotSummary(snapshot),
      usage: n,
      cache: cacheInfo(usage),
      resourceStatsErrors: stats.errors,
      pruned: pruned.count
    };
  })().finally(() => { inflightSync = null; });

  return inflightSync;
};

const HISTORY_RANGES = { '7d': 7, '30d': 30, '90d': 90 };

// Lịch sử theo ngày: mỗi ngày lấy snapshot cuối cùng (giờ Việt Nam)
const getHistory = async (range) => {
  const days = HISTORY_RANGES[range];
  const since = new Date(Date.now() - days * 24 * 60 * MINUTE);
  const rows = await prisma.cloudinaryUsageSnapshot.findMany({
    where: { syncedAt: { gte: since } },
    orderBy: { syncedAt: 'asc' },
    select: {
      syncedAt: true, storageUsage: true, storageLimit: true, bandwidthUsage: true, bandwidthLimit: true,
      transformationsUsage: true, transformationsLimit: true, creditsUsage: true, creditsLimit: true,
      resourcesCount: true, imageCount: true, videoCount: true, rawCount: true
    }
  });
  const byDay = new Map();
  for (const row of rows) {
    const day = new Date(row.syncedAt.getTime() + 7 * 60 * MINUTE).toISOString().slice(0, 10);
    byDay.set(day, row);
  }
  const points = [...byDay.entries()].map(([date, r]) => ({
    date,
    syncedAt: r.syncedAt.toISOString(),
    storageUsage: r.storageUsage,
    storageLimit: r.storageLimit,
    bandwidthUsage: r.bandwidthUsage,
    bandwidthLimit: r.bandwidthLimit,
    transformationsUsage: r.transformationsUsage,
    transformationsLimit: r.transformationsLimit,
    creditsUsage: r.creditsUsage,
    creditsLimit: r.creditsLimit,
    resourcesCount: r.resourcesCount,
    imageCount: r.imageCount,
    videoCount: r.videoCount,
    rawCount: r.rawCount
  }));
  return { range, days, since: since.toISOString(), snapshotCount: rows.length, points };
};

module.exports = {
  config,
  HISTORY_RANGES,
  RESOURCE_TYPES,
  getUsage,
  cacheInfo,
  alertsOf,
  listResources,
  syncUsage,
  getHistory,
  latestSnapshot,
  snapshotSummary,
  normalizeUsage
};
