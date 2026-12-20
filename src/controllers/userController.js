const bcrypt = require('bcryptjs');
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parseId, toBool } = require('../utils/http');
const { generatePassword } = require('../utils/password');
const { sendAccountCreated, sendPasswordReset, sendTwoFactorChanged, notify } = require('../utils/mailer');
const { LOGIN_GUARD_RESET } = require('../utils/loginGuard');
const { TWO_FACTOR_RESET } = require('../utils/twoFactor');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,50}$/;

const USER_INCLUDE = {
  roleAssignments: { include: { role: true } },
  lawyerProfile: { select: { id: true, name: true, slug: true, cardNumber: true, certificateNumber: true } }
};

const serializeUser = (user) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  fullName: user.fullName,
  isActive: user.isActive,
  mustChangePassword: user.mustChangePassword,
  passwordChangedAt: user.passwordChangedAt,
  twoFactorEnabled: user.twoFactorEnabled,
  loginLockedUntil: user.lockedUntil && user.lockedUntil > new Date() ? user.lockedUntil : null,
  lastLogin: user.lastLogin,
  roles: user.roleAssignments.map((ra) => ra.role.name),
  lawyer: user.lawyerProfile || null,
  createdAt: user.createdAt
});

const normalizeEmail = (email) => {
  const value = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(value)) throw new HttpError(400, 'Email không hợp lệ');
  return value;
};

const assertEmailFree = async (email, excludeId) => {
  const found = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, ...(excludeId && { id: { not: excludeId } }) }
  });
  if (found) throw new HttpError(409, 'Email đã được dùng cho tài khoản khác');
};

// Tên đăng nhập: dùng giá trị nhập vào, nếu bỏ trống thì lấy phần trước @ của email (thêm số nếu trùng)
const resolveUsername = async (input, email, excludeId) => {
  const notSelf = excludeId ? { id: { not: excludeId } } : {};
  if (input && String(input).trim()) {
    const username = String(input).trim();
    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, 'Tên đăng nhập 3–50 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới');
    }
    if (await prisma.user.findFirst({ where: { username, ...notSelf } })) throw new HttpError(409, 'Tên đăng nhập đã tồn tại');
    return username;
  }
  const base = (email.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '') || 'user').slice(0, 40).padEnd(3, '0');
  for (let i = 0; ; i += 1) {
    const candidate = i ? `${base}${i}` : base;
    if (!(await prisma.user.findFirst({ where: { username: candidate, ...notSelf } }))) return candidate;
  }
};

const resolveRoles = async (roleNames) => {
  if (!Array.isArray(roleNames) || !roleNames.length) throw new HttpError(400, 'Chọn ít nhất một vai trò');
  const names = [...new Set(roleNames)];
  const roles = await prisma.role.findMany({ where: { name: { in: names } } });
  if (roles.length !== names.length) throw new HttpError(400, 'Vai trò không hợp lệ');
  return roles;
};

// Liên kết hồ sơ luật sư: để luật sư đăng nhập bằng số CCHN / số thẻ.
// undefined = không đổi, null/'' = bỏ liên kết
const resolveLawyer = async (lawyerId, userId) => {
  if (lawyerId === undefined) return undefined;
  if (lawyerId === null || lawyerId === '') return null;
  const lawyer = await prisma.lawyer.findUnique({ where: { id: parseId(lawyerId) } });
  if (!lawyer) throw new HttpError(400, 'Không tìm thấy hồ sơ luật sư');
  if (lawyer.userId && lawyer.userId !== userId) {
    throw new HttpError(409, `Luật sư ${lawyer.name} đã được liên kết với tài khoản khác`);
  }
  return lawyer;
};

const linkLawyer = async (tx, userId, lawyer) => {
  if (lawyer === undefined) return;
  await tx.lawyer.updateMany({ where: { userId, ...(lawyer && { id: { not: lawyer.id } }) }, data: { userId: null } });
  if (lawyer) await tx.lawyer.update({ where: { id: lawyer.id }, data: { userId } });
};

const fetchUser = (id) => prisma.user.findUnique({ where: { id }, include: USER_INCLUDE });

const getUsers = asyncHandler(async (req, res) => {
  const users = await prisma.user.findMany({ include: USER_INCLUDE, orderBy: { createdAt: 'desc' } });
  res.json({ success: true, data: users.map(serializeUser) });
}, 'Lỗi lấy danh sách người dùng');

// Danh sách hồ sơ luật sư để chọn khi tạo tài khoản
const getLawyerOptions = asyncHandler(async (req, res) => {
  const lawyers = await prisma.lawyer.findMany({
    select: { id: true, name: true, email: true, cardNumber: true, certificateNumber: true, userId: true, isActive: true },
    orderBy: { name: 'asc' }
  });
  res.json({ success: true, data: lawyers });
}, 'Lỗi lấy danh sách luật sư');

// Tạo tài khoản: hệ thống sinh mật khẩu tạm và gửi vào email; lần đầu đăng nhập phải đổi mật khẩu
const createUser = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  await assertEmailFree(email);
  const username = await resolveUsername(req.body.username, email);
  const roles = await resolveRoles(req.body.roleNames);
  const lawyer = await resolveLawyer(req.body.lawyerId || undefined, null);
  const fullName = String(req.body.fullName || lawyer?.name || '').trim().slice(0, 150) || null;

  const password = generatePassword();
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username,
        email,
        fullName,
        password: await bcrypt.hash(password, 10),
        mustChangePassword: true,
        roleAssignments: { create: roles.map((role) => ({ roleId: role.id, assignedBy: req.user.id })) }
      }
    });
    await linkLawyer(tx, user.id, lawyer);
    return user;
  });

  const user = await fetchUser(created.id);
  let emailError = null;
  try {
    await sendAccountCreated(user, password);
  } catch (error) {
    console.error('Send account email error:', error);
    emailError = error.message;
  }

  res.status(201).json({
    success: true,
    message: emailError
      ? 'Đã tạo tài khoản nhưng gửi email thất bại. Hãy dùng "Cấp lại mật khẩu" để gửi lại.'
      : `Đã tạo tài khoản và gửi mật khẩu tới ${email}`,
    data: { ...serializeUser(user), emailSent: !emailError, emailError }
  });
}, 'Lỗi tạo người dùng');

const updateUser = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const existing = await fetchUser(id);
  if (!existing) throw new HttpError(404, 'Không tìm thấy người dùng');
  const isSelf = id === req.user.id;

  const data = {};
  if (req.body.fullName !== undefined) data.fullName = String(req.body.fullName || '').trim().slice(0, 150) || null;
  if (req.body.email !== undefined) {
    data.email = normalizeEmail(req.body.email);
    await assertEmailFree(data.email, id);
  }
  if (req.body.username !== undefined && req.body.username !== existing.username) {
    data.username = await resolveUsername(req.body.username || existing.username, existing.email, id);
  }
  if (req.body.isActive !== undefined) {
    data.isActive = toBool(req.body.isActive);
    if (isSelf && !data.isActive) throw new HttpError(400, 'Không thể tự khóa tài khoản của mình');
    if (!data.isActive) data.refreshToken = null;
  }

  let roles;
  if (req.body.roleNames !== undefined) {
    roles = await resolveRoles(req.body.roleNames);
    const wasAdmin = existing.roleAssignments.some((ra) => ra.role.name === 'ADMIN');
    if (isSelf && wasAdmin && !roles.some((r) => r.name === 'ADMIN')) {
      throw new HttpError(400, 'Không thể tự bỏ vai trò ADMIN của mình');
    }
  }
  const lawyer = await resolveLawyer(req.body.lawyerId, id);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data });
    if (roles) {
      await tx.roleAssignment.deleteMany({ where: { userId: id } });
      await tx.roleAssignment.createMany({
        data: roles.map((role) => ({ userId: id, roleId: role.id, assignedBy: req.user.id }))
      });
    }
    await linkLawyer(tx, id, lawyer);
  });

  res.json({ success: true, data: serializeUser(await fetchUser(id)) });
}, 'Lỗi cập nhật người dùng');

// Cấp lại mật khẩu: chỉ lưu mật khẩu mới khi đã gửi email thành công, tránh khóa người dùng ra ngoài
const resetUserPassword = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const user = await fetchUser(id);
  if (!user) throw new HttpError(404, 'Không tìm thấy người dùng');

  const password = generatePassword();
  try {
    await sendPasswordReset(user, password);
  } catch (error) {
    console.error('Send reset email error:', error);
    throw new HttpError(502, `Không gửi được email tới ${user.email}: ${error.message}`);
  }

  await prisma.user.update({
    where: { id },
    data: {
      password: await bcrypt.hash(password, 10),
      mustChangePassword: true,
      passwordChangedAt: new Date(), // đăng xuất mọi phiên đang mở
      refreshToken: null,
      trustedDevices: [], // thiết bị của người chiếm tài khoản (nếu có) không còn được miễn khoá

      ...LOGIN_GUARD_RESET
    }
  });
  res.json({ success: true, message: `Đã gửi mật khẩu mới tới ${user.email}` });
}, 'Lỗi cấp lại mật khẩu');

// Gỡ 2FA cho người dùng mất điện thoại. Vai trò bắt buộc 2FA sẽ phải thiết lập lại khi đăng nhập.
const resetUserTwoFactor = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const user = await fetchUser(id);
  if (!user) throw new HttpError(404, 'Không tìm thấy người dùng');
  if (!user.twoFactorEnabled && !user.twoFactorSecret) throw new HttpError(400, 'Tài khoản chưa bật xác thực 2 bước');

  await prisma.user.update({ where: { id }, data: TWO_FACTOR_RESET });
  notify(() => sendTwoFactorChanged(user, { enabled: false, byAdmin: true }));
  res.json({ success: true, message: `Đã tắt xác thực 2 bước của ${user.fullName || user.username}`, data: serializeUser(await fetchUser(id)) });
}, 'Lỗi tắt xác thực 2 bước');

// Mở khóa đăng nhập bị tạm khóa do nhập sai nhiều lần
const unlockUserLogin = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  await prisma.user.update({ where: { id }, data: LOGIN_GUARD_RESET });
  res.json({ success: true, message: 'Đã mở khóa đăng nhập', data: serializeUser(await fetchUser(id)) });
}, 'Lỗi mở khóa đăng nhập');

const deleteUser = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'Không thể tự xóa tài khoản của mình');
  try {
    await prisma.$transaction([
      prisma.lawyer.updateMany({ where: { userId: id }, data: { userId: null } }),
      prisma.roleAssignment.deleteMany({ where: { userId: id } }),
      prisma.user.delete({ where: { id } })
    ]);
  } catch (error) {
    if (error.code === 'P2003') {
      throw new HttpError(409, 'Tài khoản đã có bài viết, văn bản hoặc dữ liệu khác. Hãy khóa tài khoản thay vì xóa.');
    }
    throw error;
  }
  res.json({ success: true, message: 'Xóa người dùng thành công' });
}, 'Lỗi xóa người dùng');

// ADMIN luôn có toàn quyền (middleware bỏ qua kiểm tra) nên không cho sửa
const LOCKED_ROLES = ['ADMIN'];
const ADMIN_ONLY_RESOURCES = ['USER', 'ROLE'];

const getRolesAndPermissions = asyncHandler(async (req, res) => {
  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({
      orderBy: { id: 'asc' },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { roleAssignments: true } }
      }
    }),
    prisma.permission.findMany({ orderBy: [{ resource: 'asc' }, { action: 'asc' }] })
  ]);

  const formattedRoles = roles.map((role) => ({
    id: role.id,
    name: role.name,
    description: role.description,
    userCount: role._count.roleAssignments,
    locked: LOCKED_ROLES.includes(role.name),
    permissions: role.permissions.map((rp) => rp.permission.name)
  }));

  res.json({ success: true, data: { roles: formattedRoles, permissions } });
}, 'Lỗi lấy danh sách quyền');

const updateRolePermissions = asyncHandler(async (req, res) => {
  const roleId = parseId(req.params.roleId);
  const { permissionNames } = req.body;
  if (!Array.isArray(permissionNames) || permissionNames.some((n) => typeof n !== 'string')) {
    throw new HttpError(400, 'Danh sách quyền không hợp lệ');
  }

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new HttpError(404, 'Không tìm thấy vai trò');
  if (LOCKED_ROLES.includes(role.name)) {
    throw new HttpError(400, `Vai trò ${role.name} luôn có toàn quyền, không thể chỉnh sửa`);
  }

  const names = [...new Set(permissionNames)];
  const permissions = await prisma.permission.findMany({ where: { name: { in: names } } });
  if (permissions.length !== names.length) {
    const known = new Set(permissions.map((p) => p.name));
    throw new HttpError(400, `Quyền không tồn tại: ${names.filter((n) => !known.has(n)).join(', ')}`);
  }
  // Ai có quyền quản lý người dùng/phân quyền thì có thể tự nâng mình lên ADMIN
  const adminOnly = permissions.filter((p) => ADMIN_ONLY_RESOURCES.includes(p.resource));
  if (adminOnly.length) {
    throw new HttpError(400, `Chỉ quản trị viên được giữ quyền: ${adminOnly.map((p) => p.name).join(', ')}`);
  }

  // Xóa và ghi lại trong cùng transaction để không bao giờ để vai trò ở trạng thái trống quyền
  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({
      data: permissions.map((p) => ({ roleId, permissionId: p.id }))
    })
  ]);

  res.json({ success: true, message: 'Cập nhật phân quyền thành công', data: { permissions: names.sort() } });
}, 'Lỗi cập nhật phân quyền');

module.exports = {
  getUsers,
  getLawyerOptions,
  createUser,
  updateUser,
  resetUserPassword,
  resetUserTwoFactor,
  unlockUserLogin,
  deleteUser,
  getRolesAndPermissions,
  updateRolePermissions
};
