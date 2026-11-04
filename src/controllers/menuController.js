const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, toBool, assertEnum } = require('../utils/http');
const { buildTree } = require('../utils/categoryTree');
const { values } = require('../utils/labels');

const parseLocation = (value) => {
  const location = assertEnum(`${value || ''}`.toUpperCase(), values('menuLocation'), 'Vị trí menu');
  if (!location) throw new HttpError(400, 'Thiếu vị trí menu');
  return location;
};

const loadMenu = async (location, onlyActive) => {
  const items = await prisma.menuItem.findMany({
    where: { location, ...(onlyActive && { isActive: true }) },
    orderBy: [{ order: 'asc' }, { id: 'asc' }]
  });
  // Bỏ mục con có cha bị ẩn
  const ids = new Set(items.map((i) => i.id));
  return buildTree(items.filter((i) => !i.parentId || ids.has(i.parentId)));
};

// GET /api/menus/header | /api/menus/footer
const getMenu = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await loadMenu(parseLocation(req.params.location), true) });
}, 'Lỗi lấy menu');

const getManagedMenu = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await loadMenu(parseLocation(req.params.location), false) });
}, 'Lỗi lấy menu');

// PUT /api/menus/:location — thay toàn bộ cây menu (trình sửa menu kéo-thả gửi cả cây)
const MAX_DEPTH = 3;

const replaceMenu = asyncHandler(async (req, res) => {
  const location = parseLocation(req.params.location);
  const tree = req.body.items;
  if (!Array.isArray(tree)) throw new HttpError(400, 'items phải là mảng');

  const insert = async (tx, nodes, parentId, depth) => {
    if (depth > MAX_DEPTH) throw new HttpError(400, `Menu tối đa ${MAX_DEPTH} cấp`);
    for (const [order, node] of nodes.entries()) {
      if (!node.label?.trim()) throw new HttpError(400, 'Mục menu thiếu nhãn');
      const created = await tx.menuItem.create({
        data: {
          label: node.label.trim(),
          url: node.url || null,
          location,
          parentId,
          order,
          isActive: node.isActive === undefined ? true : toBool(node.isActive),
          openInNewTab: !!toBool(node.openInNewTab)
        }
      });
      if (Array.isArray(node.children) && node.children.length) {
        await insert(tx, node.children, created.id, depth + 1);
      }
    }
  };

  await prisma.$transaction(async (tx) => {
    // Xoá mục con trước để không vướng khoá ngoại tự tham chiếu
    await tx.menuItem.deleteMany({ where: { location, parentId: { not: null } } });
    await tx.menuItem.deleteMany({ where: { location } });
    await insert(tx, tree, null, 1);
  });

  res.json({ success: true, data: await loadMenu(location, false) });
}, 'Lỗi lưu menu');

module.exports = { getMenu, getManagedMenu, replaceMenu };
