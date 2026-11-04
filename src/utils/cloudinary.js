// Lưu ảnh/video lên Cloudinary. Cấu hình đọc từ CLOUDINARY_* trong .env
const { v2: cloudinary } = require('cloudinary');
const { HttpError } = require('./http');

const isConfigured = () =>
  !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

let configured = false;
const client = () => {
  if (!isConfigured()) throw new HttpError(500, 'Chưa cấu hình Cloudinary (CLOUDINARY_* trong .env)');
  if (!configured) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true
    });
    configured = true;
  }
  return cloudinary;
};

const folderFor = (kind) => {
  const now = new Date();
  const month = `${now.getFullYear()}/${`${now.getMonth() + 1}`.padStart(2, '0')}`;
  return `${process.env.CLOUDINARY_FOLDER || 'lawnb'}/${kind}/${month}`;
};

// Ảnh: giới hạn cạnh dài 2560px để không lưu ảnh chụp gốc quá nặng
const IMAGE_OPTIONS = {
  resource_type: 'image',
  transformation: [{ width: 2560, height: 2560, crop: 'limit' }]
};

// Video > 20MB phải tải theo từng phần (upload_large)
const LARGE_VIDEO = 20 * 1024 * 1024;

/**
 * Tải một tệp (đường dẫn tạm trên đĩa hoặc data URI) lên Cloudinary.
 * kind: 'image' | 'video'
 */
const uploadMedia = async (source, kind, size = 0) => {
  const cld = client();
  const options = {
    ...(kind === 'video' ? { resource_type: 'video' } : IMAGE_OPTIONS),
    folder: folderFor(kind === 'video' ? 'videos' : 'images'),
    unique_filename: true,
    overwrite: false
  };
  const result = kind === 'video' && size > LARGE_VIDEO
    ? await new Promise((resolve, reject) =>
      cld.uploader.upload_large(source, { ...options, chunk_size: 20 * 1024 * 1024 }, (err, res) => (err ? reject(err) : resolve(res))))
    : await cld.uploader.upload(source, options);

  return {
    // Video phát dưới dạng mp4 để chạy trên mọi trình duyệt (kể cả khi tải lên .mov)
    url: kind === 'video'
      ? result.secure_url.replace(/\.[a-z0-9]+$/i, '.mp4')
      : result.secure_url,
    publicId: result.public_id,
    bytes: result.bytes
  };
};

// client: instance SDK đã cấu hình, dùng chung cho module theo dõi dung lượng (utils/cloudinaryUsage.js)
module.exports = { isConfigured, client, uploadMedia };
