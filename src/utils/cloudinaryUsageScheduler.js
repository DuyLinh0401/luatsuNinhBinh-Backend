// Đồng bộ định kỳ số liệu Cloudinary (chạy trong tiến trình server, không cần thư viện cron).
// CLOUDINARY_USAGE_SYNC_INTERVAL_MINUTES: chu kỳ (mặc định 360 = 6 giờ, tối thiểu 30); 0 = tắt.
// Lỗi đồng bộ chỉ ghi log, không ảnh hưởng chức năng tải media.
const { isConfigured } = require('./cloudinary');
const { syncUsage } = require('./cloudinaryUsage');

const FIRST_RUN_DELAY_MS = 60 * 1000;
let timer = null;

const runOnce = async () => {
  try {
    const result = await syncUsage({ source: 'scheduled' });
    if (!result.deduplicated) console.log(`[cloudinary-usage] đồng bộ định kỳ xong (snapshot #${result.snapshot.id})`);
  } catch (error) {
    console.error(`[cloudinary-usage] đồng bộ định kỳ thất bại: ${error.code || ''} ${error.message}`);
  }
};

const startCloudinaryUsageScheduler = () => {
  const raw = process.env.CLOUDINARY_USAGE_SYNC_INTERVAL_MINUTES;
  const minutes = raw === undefined || raw === '' ? 360 : parseInt(raw, 10);
  if (!minutes || minutes <= 0 || !isConfigured()) return null;

  const intervalMs = Math.max(minutes, 30) * 60 * 1000;
  setTimeout(runOnce, FIRST_RUN_DELAY_MS).unref();
  timer = setInterval(runOnce, intervalMs);
  timer.unref(); // không giữ tiến trình sống chỉ vì lịch đồng bộ
  console.log(`[cloudinary-usage] đồng bộ định kỳ mỗi ${Math.max(minutes, 30)} phút`);
  return timer;
};

module.exports = { startCloudinaryUsageScheduler, runOnce };
