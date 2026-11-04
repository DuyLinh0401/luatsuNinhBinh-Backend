// Seed dữ liệu nền cho cổng thông tin Đoàn Luật sư (hướng A).
// Idempotent: chạy lại nhiều lần không tạo trùng, không ghi đè dữ liệu admin đã sửa.
// Chạy: node prisma/seed-portal.js
const { PrismaClient } = require('@prisma/client');
require('dotenv').config();

const prisma = new PrismaClient();

const ORG_NAME = 'Đoàn Luật sư tỉnh Ninh Bình';

const slugify = (text) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

// Cây chuyên mục theo cấu trúc luatsuhanoi.vn. homeOrder != null => hiển thị khối trên trang chủ
const POST_CATEGORIES = [
  {
    name: 'Tin hoạt động', slug: 'tin-hoat-dong',
    children: [
      { name: 'Hoạt động Đoàn Luật sư', slug: 'hoat-dong-doan-luat-su', homeOrder: 3 },
      { name: 'Tin đối ngoại', slug: 'tin-doi-ngoai', homeOrder: 4 },
      { name: 'Bồi dưỡng chuyên môn', slug: 'boi-duong-chuyen-mon', homeOrder: 5 },
      { name: 'Bảo vệ quyền lợi luật sư', slug: 'bao-ve-quyen-loi-luat-su' },
      { name: 'Giám sát hoạt động hành nghề', slug: 'giam-sat-hoat-dong-hanh-nghe' },
      { name: 'Chính sách luật sư', slug: 'chinh-sach-luat-su' },
      { name: 'Xây dựng pháp luật – Trợ giúp pháp lý', slug: 'xay-dung-phap-luat-tro-giup-phap-ly' },
      { name: 'Hoạt động luật sư thành viên', slug: 'hoat-dong-luat-su-thanh-vien', homeOrder: 9 }
    ]
  },
  {
    name: 'Thông báo – Thông tin', slug: 'thong-bao-thong-tin', homeOrder: 1,
    children: [
      { name: 'Thông báo mới', slug: 'thong-bao-moi' },
      { name: 'Lịch công tác – Lịch họp', slug: 'lich-cong-tac-lich-hop' },
      { name: 'Bồi dưỡng – Đào tạo', slug: 'boi-duong-dao-tao' }
    ]
  },
  {
    name: 'Hướng dẫn', slug: 'huong-dan',
    children: [
      { name: 'Thông tin hướng dẫn', slug: 'thong-tin-huong-dan' },
      { name: 'Hồ sơ – Thủ tục', slug: 'ho-so-thu-tuc' }
    ]
  },
  {
    name: 'Nghiên cứu, Trao đổi', slug: 'nghien-cuu-trao-doi', homeOrder: 7,
    children: [
      { name: 'Phân tích – Nghiên cứu', slug: 'phan-tich-nghien-cuu' },
      { name: 'Trao đổi – Ý kiến', slug: 'trao-doi-y-kien' }
    ]
  },
  {
    name: 'Tin tức', slug: 'tin-tuc', homeOrder: 2,
    children: [
      { name: 'Tin tức sự kiện', slug: 'tin-tuc-su-kien' },
      { name: 'Văn bản chính sách mới', slug: 'van-ban-chinh-sach-moi', homeOrder: 8 },
      { name: 'Luật sư ngày nay', slug: 'luat-su-ngay-nay' },
      { name: 'Quy định pháp luật về luật sư', slug: 'quy-dinh-phap-luat-ve-luat-su' },
      { name: 'Tư vấn pháp luật', slug: 'tu-van-phap-luat' },
      { name: 'Hình ảnh & Video', slug: 'hinh-anh-video', homeOrder: 6 }
    ]
  }
];

const DOCUMENT_CATEGORIES = [
  {
    name: 'Văn bản', slug: 'van-ban',
    children: [
      { name: `Văn bản ${ORG_NAME}`, slug: 'van-ban-doan-luat-su' },
      { name: 'Văn bản Liên đoàn Luật sư Việt Nam', slug: 'van-ban-lien-doan-luat-su' },
      { name: 'Văn bản Đảng – Nhà nước', slug: 'van-ban-dang-nha-nuoc' }
    ]
  }
];

const PRACTICE_AREAS = [
  { name: 'Hình sự', aliases: ['hình sự'] },
  { name: 'Dân sự', aliases: ['dân sự'] },
  { name: 'Đất đai', aliases: ['đất đai', 'bất động sản'] },
  { name: 'Hôn nhân và gia đình', aliases: ['hôn nhân', 'ly hôn', 'gia đình'] },
  { name: 'Doanh nghiệp – Thương mại', aliases: ['doanh nghiệp', 'thương mại'] },
  { name: 'Lao động', aliases: ['lao động'] },
  { name: 'Hành chính', aliases: ['hành chính'] },
  { name: 'Sở hữu trí tuệ', aliases: ['sở hữu trí tuệ'] }
];

const PAGES = [
  {
    title: 'Giới thiệu', slug: 'gioi-thieu',
    children: [
      { title: `Giới thiệu ${ORG_NAME}`, slug: 'gioi-thieu-doan-luat-su' },
      { title: 'Lịch sử hình thành và phát triển', slug: 'lich-su-hinh-thanh' },
      { title: 'Quy chế – Quy định', slug: 'quy-che-quy-dinh' }
    ]
  },
  { title: 'Hồ sơ gia nhập Đoàn Luật sư', slug: 'ho-so-gia-nhap-doan' },
  { title: 'Hướng dẫn đăng ký tập sự hành nghề luật sư', slug: 'huong-dan-dang-ky-tap-su' },
  { title: 'Hồ sơ cấp chứng chỉ hành nghề luật sư', slug: 'ho-so-cap-chung-chi-hanh-nghe' }
];

const HEADER_MENU = [
  { label: 'Trang chủ', url: '/' },
  {
    label: 'Giới thiệu', url: '/gioi-thieu',
    children: [
      { label: `Giới thiệu ${ORG_NAME}`, url: '/gioi-thieu/gioi-thieu-doan-luat-su' },
      { label: 'Ban Chủ nhiệm các nhiệm kỳ', url: '/gioi-thieu/ban-chu-nhiem' },
      { label: 'Hội đồng khen thưởng, kỷ luật', url: '/gioi-thieu/hoi-dong-khen-thuong-ky-luat' },
      { label: 'Quy chế – Quy định', url: '/gioi-thieu/quy-che-quy-dinh' },
      { label: 'Lịch sử hình thành', url: '/gioi-thieu/lich-su-hinh-thanh' }
    ]
  },
  ...POST_CATEGORIES.map((c) => ({
    label: c.name,
    url: `/p/${c.slug}`,
    children: c.children.map((child) => ({ label: child.name, url: `/p/${c.slug}/${child.slug}` }))
  })),
  {
    label: 'Văn bản', url: '/van-ban',
    children: DOCUMENT_CATEGORIES[0].children.map((c) => ({ label: c.name, url: `/van-ban/${c.slug}` }))
  },
  {
    label: 'CSDL Luật sư', url: '/tra-cuu',
    children: [
      { label: 'Tra cứu luật sư thành viên', url: '/tra-cuu/luat-su' },
      { label: 'Tra cứu tổ chức hành nghề', url: '/tra-cuu/to-chuc-hanh-nghe' }
    ]
  },
  { label: 'Liên hệ', url: '/lien-he' }
];

const FOOTER_MENU = [
  {
    label: 'Về chúng tôi',
    children: [
      { label: 'Giới thiệu', url: '/gioi-thieu/gioi-thieu-doan-luat-su' },
      { label: 'Ban Chủ nhiệm', url: '/gioi-thieu/ban-chu-nhiem' },
      { label: 'Quy chế – Quy định', url: '/gioi-thieu/quy-che-quy-dinh' },
      { label: 'Liên hệ', url: '/lien-he' }
    ]
  },
  {
    label: 'Tin hoạt động',
    children: [
      { label: 'Hoạt động Đoàn Luật sư', url: '/p/tin-hoat-dong/hoat-dong-doan-luat-su' },
      { label: 'Thông báo mới', url: '/p/thong-bao-thong-tin/thong-bao-moi' },
      { label: 'Lịch công tác', url: '/p/thong-bao-thong-tin/lich-cong-tac-lich-hop' }
    ]
  },
  {
    label: 'Cơ sở dữ liệu',
    children: [
      { label: 'Tra cứu luật sư', url: '/tra-cuu/luat-su' },
      { label: 'Tra cứu tổ chức hành nghề', url: '/tra-cuu/to-chuc-hanh-nghe' },
      { label: 'Văn bản', url: '/van-ban' }
    ]
  }
];

const QUICK_LINKS = [
  { title: 'Hướng dẫn đăng ký tập sự', icon: 'GraduationCap', linkUrl: '/huong-dan-dang-ky-tap-su' },
  { title: 'Hồ sơ cấp chứng chỉ hành nghề', icon: 'FileBadge', linkUrl: '/ho-so-cap-chung-chi-hanh-nghe' },
  { title: 'Hồ sơ gia nhập Đoàn', icon: 'UserPlus', linkUrl: '/ho-so-gia-nhap-doan' },
  { title: 'Tra cứu luật sư', icon: 'Search', linkUrl: '/tra-cuu/luat-su' }
];

const SITE_SETTINGS = {
  general: {
    siteName: ORG_NAME,
    shortName: 'LawNB',
    description: `Cổng thông tin điện tử ${ORG_NAME}`,
    copyright: `© ${new Date().getFullYear()} ${ORG_NAME}`
  },
  contact: {
    phones: ['0912 345 678'],
    hotline: '0912 345 678',
    fax: '',
    email: '',
    address: 'Đường Tràng An, TP. Ninh Bình',
    workingHours: 'Thứ 2 - Thứ 7 (08:00 - 18:00)'
  },
  bankAccounts: [],
  social: { facebook: '', youtube: '', zalo: '' }
};

const NEW_PERMISSION_RESOURCES = [
  'POST', 'CATEGORY', 'LEGAL_DOCUMENT', 'PAGE', 'EVENT', 'BANNER', 'MENU',
  'SETTING', 'PRACTICE_ORGANIZATION', 'BOARD'
];
const STAFF_NEW_PERMISSIONS = [
  'CREATE_POST', 'READ_POST', 'UPDATE_POST',
  'CREATE_LEGAL_DOCUMENT', 'READ_LEGAL_DOCUMENT', 'UPDATE_LEGAL_DOCUMENT',
  'CREATE_EVENT', 'READ_EVENT', 'UPDATE_EVENT',
  'READ_CATEGORY', 'READ_PAGE', 'READ_PRACTICE_ORGANIZATION', 'READ_BOARD', 'READ_LAWYER'
];

async function seedCategories(tree, type) {
  const bySlug = {};
  for (const [i, root] of tree.entries()) {
    const parent = await prisma.category.upsert({
      where: { slug: root.slug },
      update: {},
      create: {
        name: root.name, slug: root.slug, type, order: i,
        showOnHome: root.homeOrder != null, homeOrder: root.homeOrder ?? null
      }
    });
    bySlug[root.slug] = parent;
    for (const [j, child] of root.children.entries()) {
      bySlug[child.slug] = await prisma.category.upsert({
        where: { slug: child.slug },
        update: {},
        create: {
          name: child.name, slug: child.slug, type, order: j, parentId: parent.id,
          showOnHome: child.homeOrder != null, homeOrder: child.homeOrder ?? null
        }
      });
    }
  }
  return bySlug;
}

async function seedPracticeAreas() {
  const areas = [];
  for (const [i, area] of PRACTICE_AREAS.entries()) {
    const record = await prisma.practiceArea.upsert({
      where: { slug: slugify(area.name) },
      update: {},
      create: { name: area.name, slug: slugify(area.name), order: i }
    });
    areas.push({ ...area, id: record.id });
  }

  // Chuyển Lawyer.specialization (chuỗi) sang bảng nối
  const lawyers = await prisma.lawyer.findMany({ select: { id: true, specialization: true } });
  let linked = 0;
  for (const lawyer of lawyers) {
    const spec = (lawyer.specialization || '').toLowerCase();
    if (!spec) continue;
    for (const area of areas.filter((a) => a.aliases.some((alias) => spec.includes(alias)))) {
      await prisma.lawyerPracticeArea.upsert({
        where: { lawyerId_practiceAreaId: { lawyerId: lawyer.id, practiceAreaId: area.id } },
        update: {},
        create: { lawyerId: lawyer.id, practiceAreaId: area.id }
      });
      linked++;
    }
  }
  return { areas: areas.length, linked };
}

async function seedPages() {
  const placeholder = '<p>[Nội dung đang được cập nhật]</p>';
  for (const [i, page] of PAGES.entries()) {
    const parent = await prisma.page.upsert({
      where: { slug: page.slug },
      update: {},
      create: { title: page.title, slug: page.slug, content: placeholder, order: i }
    });
    for (const [j, child] of (page.children || []).entries()) {
      await prisma.page.upsert({
        where: { slug: child.slug },
        update: {},
        create: { title: child.title, slug: child.slug, content: placeholder, order: j, parentId: parent.id }
      });
    }
  }
}

async function seedMenu(items, location) {
  // Chỉ tạo khi chưa có menu, để không ghi đè menu admin đã chỉnh
  const count = await prisma.menuItem.count({ where: { location } });
  if (count > 0) return false;
  for (const [i, item] of items.entries()) {
    const parent = await prisma.menuItem.create({
      data: { label: item.label, url: item.url ?? null, location, order: i }
    });
    for (const [j, child] of (item.children || []).entries()) {
      await prisma.menuItem.create({
        data: { label: child.label, url: child.url, location, order: j, parentId: parent.id }
      });
    }
  }
  return true;
}

async function seedQuickLinks() {
  const count = await prisma.banner.count({ where: { position: 'QUICK_LINK' } });
  if (count > 0) return;
  await prisma.banner.createMany({
    data: QUICK_LINKS.map((link, i) => ({ ...link, position: 'QUICK_LINK', order: i }))
  });
}

async function seedSettings() {
  for (const [key, value] of Object.entries(SITE_SETTINGS)) {
    await prisma.siteSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
}

async function seedPermissions() {
  const actions = ['CREATE', 'READ', 'UPDATE', 'DELETE'];
  const defs = NEW_PERMISSION_RESOURCES.flatMap((resource) =>
    actions.map((action) => ({ resource, action, name: `${action}_${resource}` }))
  );
  defs.push({ resource: 'POST', action: 'PUBLISH', name: 'PUBLISH_POST', description: 'Duyệt và xuất bản bài viết' });
  defs.push({ resource: 'ROLE', action: 'MANAGE', name: 'MANAGE_ROLE', description: 'Quản lý vai trò và phân quyền' });

  for (const def of defs) {
    await prisma.permission.upsert({ where: { name: def.name }, update: {}, create: def });
  }

  const assign = async (roleName, permissionNames) => {
    const role = await prisma.role.findUnique({ where: { name: roleName } });
    if (!role) return;
    const perms = await prisma.permission.findMany({ where: { name: { in: permissionNames } } });
    for (const perm of perms) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id }
      });
    }
  };

  await assign('ADMIN', defs.map((d) => d.name));
  await assign('STAFF', STAFF_NEW_PERMISSIONS);
  await assign('GUEST', NEW_PERMISSION_RESOURCES.map((r) => `READ_${r}`));
  return defs.length;
}

async function main() {
  console.log('🌱 Seed cổng thông tin Đoàn Luật sư...');

  await seedCategories(POST_CATEGORIES, 'POST');
  await seedCategories(DOCUMENT_CATEGORIES, 'DOCUMENT');
  console.log(`✅ Chuyên mục: ${await prisma.category.count()}`);

  const practice = await seedPracticeAreas();
  console.log(`✅ Lĩnh vực hành nghề: ${practice.areas}, liên kết luật sư: ${practice.linked}`);

  await seedPages();
  console.log(`✅ Trang tĩnh: ${await prisma.page.count()}`);

  const headerCreated = await seedMenu(HEADER_MENU, 'HEADER');
  const footerCreated = await seedMenu(FOOTER_MENU, 'FOOTER');
  console.log(`✅ Menu: header ${headerCreated ? 'đã tạo' : 'giữ nguyên'}, footer ${footerCreated ? 'đã tạo' : 'giữ nguyên'}`);

  await seedQuickLinks();
  await seedSettings();
  console.log('✅ Liên kết nhanh và cấu hình chung');

  const permCount = await seedPermissions();
  console.log(`✅ Quyền mới: ${permCount}`);

  console.log('🎉 Hoàn tất');
}

main()
  .catch((e) => {
    console.error('❌ Seed lỗi:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
