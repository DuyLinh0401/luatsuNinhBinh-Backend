const { verifyAccessToken } = require('../utils/jwt');
const prisma = require('../utils/prisma');
const { ROLE_PERMISSION_INCLUDE, isTwoFactorRequired } = require('../utils/permissions');

const PASSWORD_CHANGE_ALLOWED = ['/api/auth/me', '/api/auth/change-password', '/api/auth/logout'];
const TWO_FACTOR_SETUP_ALLOWED = [...PASSWORD_CHANGE_ALLOWED, '/api/auth/2fa/setup', '/api/auth/2fa/enable'];

const protect = async (req, res, next) => {
  try {
    let token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'Không có token xác thực' });

    const decoded = verifyAccessToken(token);
    if (!decoded) return res.status(401).json({ success: false, message: 'Token không hợp lệ' });

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: ROLE_PERMISSION_INCLUDE
    });

    if (!user || !user.isActive) return res.status(401).json({ success: false, message: 'Tài khoản không hợp lệ' });

    // Token cấp trước lần đổi / cấp lại mật khẩu hoặc lần đăng xuất gần nhất không còn hiệu lực
    const issuedBefore = (date) => date && decoded.iat < Math.floor(date.getTime() / 1000);
    if (issuedBefore(user.passwordChangedAt) || issuedBefore(user.sessionsRevokedAt)) {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
    }

    // Đang dùng mật khẩu tạm: chỉ cho xem thông tin, đổi mật khẩu và đăng xuất
    if (user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.includes(req.baseUrl + req.path)) {
      return res.status(403).json({
        success: false,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Bạn cần đổi mật khẩu trước khi tiếp tục'
      });
    }

    // Vai trò bắt buộc 2FA (ADMIN) nhưng chưa bật: chỉ cho thiết lập 2FA
    if (isTwoFactorRequired(user) && !user.twoFactorEnabled && !TWO_FACTOR_SETUP_ALLOWED.includes(req.baseUrl + req.path)) {
      return res.status(403).json({
        success: false,
        code: 'TWO_FACTOR_SETUP_REQUIRED',
        message: 'Tài khoản quản trị bắt buộc bật xác thực 2 bước trước khi tiếp tục'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    // Mất kết nối database: báo 503 rõ ràng thay vì lỗi xác thực chung chung
    if (['P1001', 'P1002', 'P1008', 'P1017'].includes(error?.code) || error?.name === 'PrismaClientInitializationError') {
      return res.status(503).json({ success: false, code: 'DATABASE_UNAVAILABLE', message: 'Không kết nối được cơ sở dữ liệu. Vui lòng thử lại sau.' });
    }
    res.status(500).json({ success: false, message: 'Lỗi xác thực' });
  }
};

const checkPermission = (resource, action) => {
  return (req, res, next) => {
    const isAdmin = req.user.roleAssignments.some(ra => ra.role.name === 'ADMIN');
    if (isAdmin) return next();

    const hasPermission = req.user.roleAssignments.some(ra =>
      ra.role.permissions.some(rp => rp.permission.resource === resource && rp.permission.action === action)
    );

    if (!hasPermission) return res.status(403).json({ success: false, message: `Không có quyền ${action} ${resource}` });
    next();
  };
};

// Chỉ vai trò quản trị hệ thống (ADMIN). Dùng sau protect.
const requireAdmin = (req, res, next) => {
  const isAdmin = req.user.roleAssignments.some(ra => ra.role.name === 'ADMIN');
  if (!isAdmin) return res.status(403).json({ success: false, message: 'Chỉ quản trị viên hệ thống được truy cập', code: 'ADMIN_ONLY' });
  next();
};

module.exports = { protect, checkPermission, requireAdmin };