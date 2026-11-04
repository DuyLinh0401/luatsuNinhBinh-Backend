const prisma = require('../utils/prisma');
const { HttpError, asyncHandler } = require('../utils/http');

const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;

const loadSettings = async () => {
  const rows = await prisma.siteSetting.findMany();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
};

// GET /api/settings — toàn bộ cấu hình dạng { key: value }
const getSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await loadSettings() });
}, 'Lỗi lấy cấu hình');

// PUT /api/settings — body { contact: {...}, social: {...} }, chỉ cập nhật các key gửi lên
const updateSettings = asyncHandler(async (req, res) => {
  const entries = Object.entries(req.body || {});
  if (!entries.length) throw new HttpError(400, 'Không có cấu hình nào để cập nhật');
  for (const [key] of entries) {
    if (!KEY_PATTERN.test(key)) throw new HttpError(400, `Tên cấu hình không hợp lệ: ${key}`);
  }
  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.siteSetting.upsert({ where: { key }, update: { value }, create: { key, value } })
    )
  );
  res.json({ success: true, data: await loadSettings() });
}, 'Lỗi cập nhật cấu hình');

module.exports = { loadSettings, getSettings, updateSettings };
