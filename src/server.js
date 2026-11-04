const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const dotenv = require('dotenv');

dotenv.config();

const app = express();

// Chạy sau reverse proxy (Nginx...): TRUST_PROXY=1 để req.ip là IP thật của người dùng
// (giới hạn đăng nhập sai theo IP dựa vào đây)
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// CORS: chỉ cho phép các origin trong CORS_ORIGIN (phân tách bằng dấu phẩy)
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001,http://localhost:3002')
  .split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({
  origin: corsOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Import routes - MỖI ROUTE CHỈ IMPORT 1 LẦN
const authRoutes = require('./routes/authRoutes');
const officeRoutes = require('./routes/officeRoutes');
const contactRoutes = require('./routes/contactRoutes');
const userRoutes = require('./routes/userRoutes');
const lawyerRoutes = require('./routes/lawyerRoutes');  // ✅ CHỈ 1 LẦN
const categoryRoutes = require('./routes/categoryRoutes');
const postRoutes = require('./routes/postRoutes');
const legalDocumentRoutes = require('./routes/legalDocumentRoutes');
const pageRoutes = require('./routes/pageRoutes');
const eventRoutes = require('./routes/eventRoutes');
const termRoutes = require('./routes/termRoutes');
const organizationRoutes = require('./routes/organizationRoutes');
const practiceAreaRoutes = require('./routes/practiceAreaRoutes');
const bannerRoutes = require('./routes/bannerRoutes');
const menuRoutes = require('./routes/menuRoutes');
const settingRoutes = require('./routes/settingRoutes');
const portalRoutes = require('./routes/portalRoutes');
const aiRoutes = require('./routes/aiRoutes');
const cloudinaryRoutes = require('./routes/cloudinaryRoutes');
const chatbotRoutes = require('./routes/chatbotRoutes');
const { startCloudinaryUsageScheduler } = require('./utils/cloudinaryUsageScheduler');
const { router: uploadRoutes, UPLOAD_ROOT } = require('./routes/uploadRoutes');

// Middleware
app.use(helmet());
app.use(express.json({ limit: '5mb' }));
// Body JSON sai định dạng / quá lớn: trả lỗi JSON tiếng Việt thay vì trang lỗi HTML mặc định
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ success: false, message: 'Dữ liệu gửi lên không đúng định dạng JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'Dữ liệu gửi lên quá lớn' });
  next(err);
});
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Tệp tải lên: cho phép frontend khác origin hiển thị ảnh và nhúng PDF trong iframe
// (helmet mặc định đặt CORP same-origin và X-Frame-Options SAMEORIGIN)
app.use('/uploads', express.static(UPLOAD_ROOT, {
  setHeaders: (res) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.removeHeader('X-Frame-Options');
    res.set('Content-Security-Policy', 'frame-ancestors *');
  }
}));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/offices', officeRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/users', userRoutes);
app.use('/api/lawyers', lawyerRoutes);  // ✅ CHỈ 1 LẦN
app.use('/api/categories', categoryRoutes); // phải sau express.json() để đọc được body POST/PUT

// Cổng thông tin Đoàn Luật sư
app.use('/api/posts', postRoutes);
app.use('/api/legal-documents', legalDocumentRoutes);
app.use('/api/pages', pageRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/terms', termRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/practice-areas', practiceAreaRoutes);
app.use('/api/banners', bannerRoutes);
app.use('/api/menus', menuRoutes);
app.use('/api/settings', settingRoutes);
app.use('/api/portal', portalRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/admin/cloudinary', cloudinaryRoutes);
app.use('/api/chatbot', chatbotRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

app.get('/', (req, res) => {
  res.json({ message: 'LawNB API - Cổng thông tin Đoàn Luật sư tỉnh Ninh Bình' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🔗 http://localhost:${PORT}`);
  startCloudinaryUsageScheduler();
});