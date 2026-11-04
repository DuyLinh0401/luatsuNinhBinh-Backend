const checkPermission = (resource, action) => {
  return async (req, res, next) => {
    try {
      const user = req.user;
      
      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'Chưa xác thực người dùng.',
        });
      }

      // Admin có toàn quyền
      const isAdmin = user.roleAssignments.some(
        (ra) => ra.role.name === 'ADMIN'
      );

      if (isAdmin) {
        return next();
      }

      // Kiểm tra permission
      const hasPermission = user.roleAssignments.some((ra) =>
        ra.role.permissions.some(
          (rp) => rp.permission.resource === resource && rp.permission.action === action
        )
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: `Bạn không có quyền ${action} trên ${resource}.`,
        });
      }

      next();
    } catch (error) {
      console.error('Role middleware error:', error);
      res.status(500).json({
        success: false,
        message: 'Lỗi kiểm tra quyền.',
      });
    }
  };
};

const checkRole = (...roles) => {
  return (req, res, next) => {
    const userRoles = req.user.roleAssignments.map((ra) => ra.role.name);
    const hasRole = roles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền truy cập.',
      });
    }

    next();
  };
};

module.exports = { checkPermission, checkRole };