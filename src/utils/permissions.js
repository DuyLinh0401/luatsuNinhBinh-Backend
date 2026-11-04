// Kiểm tra quyền trên req.user (đã được middleware protect nạp kèm roleAssignments)

const isAdmin = (user) => !!user?.roleAssignments?.some((ra) => ra.role.name === 'ADMIN');

const hasPermission = (user, resource, action) =>
  isAdmin(user) ||
  !!user?.roleAssignments?.some((ra) =>
    ra.role.permissions.some((rp) => rp.permission.resource === resource && rp.permission.action === action)
  );

// include để nạp vai trò kèm quyền (và hồ sơ luật sư liên kết) cho một user
const ROLE_PERMISSION_INCLUDE = {
  roleAssignments: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
  lawyerProfile: { select: { id: true, name: true, slug: true, cardNumber: true, certificateNumber: true } }
};

// Vai trò bắt buộc bật xác thực 2 bước
const TWO_FACTOR_REQUIRED_ROLES = ['ADMIN'];
const isTwoFactorRequired = (user) =>
  !!user?.roleAssignments?.some((ra) => TWO_FACTOR_REQUIRED_ROLES.includes(ra.role.name));

// Thông tin user trả về client: không lộ mật khẩu/refresh token, kèm danh sách quyền đã gộp
const toAuthUser = (user) => {
  const permissions = new Set();
  user.roleAssignments.forEach((ra) => ra.role.permissions?.forEach((rp) => permissions.add(rp.permission.name)));
  const twoFactorRequired = isTwoFactorRequired(user);
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    avatar: user.avatar,
    roles: user.roleAssignments.map((ra) => ra.role.name),
    permissions: [...permissions].sort(),
    mustChangePassword: !!user.mustChangePassword,
    twoFactorEnabled: !!user.twoFactorEnabled,
    twoFactorRequired,
    twoFactorSetupRequired: twoFactorRequired && !user.twoFactorEnabled,
    backupCodesLeft: user.twoFactorEnabled ? (user.twoFactorBackupCodes || []).length : 0,
    lawyer: user.lawyerProfile || null
  };
};

module.exports = { isAdmin, hasPermission, isTwoFactorRequired, ROLE_PERMISSION_INCLUDE, toAuthUser };
