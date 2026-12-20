const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { generatePassword } = require('../src/utils/password');
require('dotenv').config();

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Bắt đầu seed database...');

  // Tạo permissions
const permissions = [
    { resource: 'MAP', action: 'CREATE', name: 'CREATE_MAP' },
    { resource: 'MAP', action: 'READ', name: 'READ_MAP' },
    { resource: 'MAP', action: 'UPDATE', name: 'UPDATE_MAP' },
    { resource: 'MAP', action: 'DELETE', name: 'DELETE_MAP' },
    { resource: 'CONTACT', action: 'CREATE', name: 'CREATE_CONTACT' },
    { resource: 'CONTACT', action: 'READ', name: 'READ_CONTACT' },
    { resource: 'CONTACT', action: 'UPDATE', name: 'UPDATE_CONTACT' },
    { resource: 'CONTACT', action: 'DELETE', name: 'DELETE_CONTACT' },
    { resource: 'CONTACT', action: 'ASSIGN', name: 'ASSIGN_CONTACT' },
    { resource: 'USER', action: 'MANAGE', name: 'MANAGE_USER' },
    { resource: 'LAWYER', action: 'CREATE', name: 'CREATE_LAWYER' },
    { resource: 'LAWYER', action: 'READ', name: 'READ_LAWYER' },
    { resource: 'LAWYER', action: 'UPDATE', name: 'UPDATE_LAWYER' },
    { resource: 'LAWYER', action: 'DELETE', name: 'DELETE_LAWYER' },
  ];

  for (const perm of permissions) {
    await prisma.permission.upsert({
      where: { name: perm.name },
      update: {},
      create: perm,
    });
  }
  console.log('✅ Created permissions');

  // Tạo roles
  const adminRole = await prisma.role.upsert({
    where: { name: 'ADMIN' },
    update: {},
    create: { name: 'ADMIN', description: 'Quản trị viên' },
  });

  const staffRole = await prisma.role.upsert({
    where: { name: 'STAFF' },
    update: {},
    create: { name: 'STAFF', description: 'Nhân viên' },
  });

  const guestRole = await prisma.role.upsert({
    where: { name: 'GUEST' },
    update: {},
    create: { name: 'GUEST', description: 'Khách hàng' },
  });
  console.log('✅ Created roles');

  // Tạo users
  // Mật khẩu ngẫu nhiên mỗi lần seed (không dùng mật khẩu cố định: ai đọc mã nguồn cũng biết),
  // chỉ áp dụng khi tài khoản chưa tồn tại; lần đăng nhập đầu bắt buộc đổi.
  const adminPlain = generatePassword();
  const staffPlain = generatePassword();
  const adminPassword = await bcrypt.hash(adminPlain, 10);
  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      email: 'admin@vielaw.com',
      password: adminPassword,
      mustChangePassword: true,
      fullName: 'Quản trị viên',
      isActive: true,
    },
  });

  const staffPassword = await bcrypt.hash(staffPlain, 10);
  const staff = await prisma.user.upsert({
    where: { username: 'staff.nguyen' },
    update: {},
    create: {
      username: 'staff.nguyen',
      email: 'nguyen@vielaw.com',
      password: staffPassword,
      mustChangePassword: true,
      fullName: 'Nguyễn Văn A',
      isActive: true,
    },
  });
  console.log('✅ Created users');

  // Gán role
  await prisma.roleAssignment.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: adminRole.id } },
    update: {},
    create: { userId: admin.id, roleId: adminRole.id, assignedBy: admin.id },
  });

  await prisma.roleAssignment.upsert({
    where: { userId_roleId: { userId: staff.id, roleId: staffRole.id } },
    update: {},
    create: { userId: staff.id, roleId: staffRole.id, assignedBy: admin.id },
  });

  // Gán permissions cho ADMIN (tất cả)
  const allPermissions = await prisma.permission.findMany();
  for (const perm of allPermissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: adminRole.id, permissionId: perm.id },
    });
  }

  // Gán permissions cho STAFF
  const staffPermissions = await prisma.permission.findMany({
    where: { 
      name: { 
        in: [
          'READ_CONTACT', 'UPDATE_CONTACT'
        ] 
      } 
    },
  });
  for (const perm of staffPermissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: staffRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: staffRole.id, permissionId: perm.id },
    });
  }

  // Gán permissions cho GUEST
  const guestPermissions = await prisma.permission.findMany({
    where: { 
      name: { 
        in: [
          'READ_MAP', 'CREATE_CONTACT'
        ] 
      } 
    },
  });
  for (const perm of guestPermissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: guestRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: guestRole.id, permissionId: perm.id },
    });
  }
  console.log('✅ Assigned permissions');

// Thêm lawyers vào seed.js
const lawyers = [
  {
    name: 'Nguyễn Văn A',
    slug: 'nguyen-van-a',
    position: 'Luật sư chuyên án hình sự',
    avatar: 'https://randomuser.me/api/portraits/men/1.jpg',
    experience: 15,
    specialization: 'Hình sự',
    biography: '<p>Luật sư Nguyễn Văn A có hơn 15 năm kinh nghiệm trong lĩnh vực hình sự. Ông đã tham gia bào chữa thành công nhiều vụ án lớn, được khách hàng tin tưởng và đánh giá cao.</p>',
    languages: ['Tiếng Việt', 'Tiếng Anh'],
    isActive: true,
    order: 1,
    isFeatured: true
  },
  {
    name: 'Trần Thị B',
    slug: 'tran-thi-b',
    position: 'Luật sư chuyên dân sự',
    avatar: 'https://randomuser.me/api/portraits/women/1.jpg',
    experience: 10,
    specialization: 'Dân sự',
    biography: '<p>Luật sư Trần Thị B chuyên tư vấn các vấn đề dân sự, tranh chấp hợp đồng, bồi thường thiệt hại... Với sự tận tâm và chuyên nghiệp, cô đã giúp nhiều khách hàng giải quyết thành công các vụ việc.</p>',
    languages: ['Tiếng Việt', 'Tiếng Anh', 'Tiếng Pháp'],
    isActive: true,
    order: 2,
    isFeatured: true
  },
  {
    name: 'Lê Văn C',
    slug: 'le-van-c',
    position: 'Chuyên viên pháp lý doanh nghiệp',
    avatar: 'https://randomuser.me/api/portraits/men/2.jpg',
    experience: 8,
    specialization: 'Doanh nghiệp',
    biography: '<p>Chuyên gia tư vấn pháp lý doanh nghiệp với 8 năm kinh nghiệm. Lê Văn C đã hỗ trợ nhiều doanh nghiệp trong việc tuân thủ pháp luật, soạn thảo hợp đồng và giải quyết tranh chấp thương mại.</p>',
    languages: ['Tiếng Việt', 'Tiếng Anh'],
    isActive: true,
    order: 3,
    isFeatured: false
  },
  {
    name: 'Phạm Thị D',
    slug: 'pham-thi-d',
    position: 'Luật sư đất đai - bất động sản',
    avatar: 'https://randomuser.me/api/portraits/women/2.jpg',
    experience: 12,
    specialization: 'Đất đai',
    biography: '<p>Luật sư Phạm Thị D có hơn 12 năm kinh nghiệm trong lĩnh vực đất đai và bất động sản. Cô đã tư vấn thành công cho nhiều dự án lớn và giải quyết tranh chấp đất đai phức tạp.</p>',
    languages: ['Tiếng Việt'],
    isActive: true,
    order: 4,
    isFeatured: false
  },
  {
    name: 'Hoàng Văn E',
    slug: 'hoang-van-e',
    position: 'Luật sư hôn nhân - gia đình',
    avatar: 'https://randomuser.me/api/portraits/men/3.jpg',
    experience: 7,
    specialization: 'Hôn nhân',
    biography: '<p>Luật sư Hoàng Văn E chuyên tư vấn các vấn đề hôn nhân và gia đình, bao gồm ly hôn, chia tài sản, giành quyền nuôi con... Với cách tiếp cận nhân văn và thấu hiểu, anh đã giúp nhiều gia đình vượt qua khủng hoảng.</p>',
    languages: ['Tiếng Việt', 'Tiếng Anh'],
    isActive: true,
    order: 5,
    isFeatured: false
  }
];

for (const lawyer of lawyers) {
  await prisma.lawyer.upsert({
    where: { slug: lawyer.slug },
    update: lawyer,
    create: lawyer,
  });
}
console.log('✅ Created lawyers');

  // Tạo offices
  const offices = [
    { name: 'Trụ sở chính TP. Hồ Chí Minh', address: 'Tầng 8, Tòa nhà ABC, 123 Nguyễn Huệ, Quận 1, TP. HCM', latitude: 10.7756, longitude: 106.7019, phone: '(028) 1234 5678', email: 'hcm@vielaw.com', workingHours: 'Thứ 2 - Thứ 6: 8:00 - 17:30', isMain: true, order: 1, isActive: true },
    { name: 'Chi nhánh Hà Nội', address: 'Tầng 5, Tòa nhà XYZ, 456 Láng Hạ, Đống Đa, Hà Nội', latitude: 21.0145, longitude: 105.8113, phone: '(024) 8765 4321', email: 'hanoi@vielaw.com', workingHours: 'Thứ 2 - Thứ 6: 8:00 - 17:30', isMain: false, order: 2, isActive: true },
  ];

  for (const office of offices) {
    await prisma.office.upsert({
      where: { id: office.id || 0 },
      update: office,
      create: office,
    });
  }
  console.log('✅ Created offices');

  console.log('\n🎉 Seed completed successfully!');
  console.log('📝 Mật khẩu tạm (chỉ đúng nếu tài khoản vừa được tạo trong lần seed này; bắt buộc đổi khi đăng nhập):');
  console.log(`   Admin: admin / ${adminPlain}`);
  console.log(`   Staff: staff.nguyen / ${staffPlain}`);
}

main()
  .catch((e) => {
    console.error('❌ Lỗi seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });