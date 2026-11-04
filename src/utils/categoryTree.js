const prisma = require('./prisma');

const buildTree = (categories) => {
  const byId = new Map(categories.map((c) => [c.id, { ...c, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    const parent = node.parentId ? byId.get(node.parentId) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (nodes) => {
    nodes.sort((a, b) => a.order - b.order || a.id - b.id);
    nodes.forEach((n) => sort(n.children));
    return nodes;
  };
  return sort(roots);
};

const collectDescendantIds = (categories, rootId) => {
  const ids = [rootId];
  for (let i = 0; i < ids.length; i++) {
    for (const c of categories) {
      if (c.parentId === ids[i]) ids.push(c.id);
    }
  }
  return ids;
};

// Trả về id của chuyên mục (theo slug) và toàn bộ chuyên mục con; null nếu không có slug đó
const resolveCategoryScope = async (slug, type) => {
  const categories = await prisma.category.findMany({
    where: { isActive: true, ...(type && { type }) },
    select: { id: true, slug: true, parentId: true }
  });
  const root = categories.find((c) => c.slug === slug);
  if (!root) return null;
  return collectDescendantIds(categories, root.id);
};

module.exports = { buildTree, collectDescendantIds, resolveCategoryScope };
