const slugify = (text = '') =>
  text
    .toString()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 180);

// Sinh slug không trùng trong model (bỏ qua bản ghi excludeId khi cập nhật)
const uniqueSlug = async (delegate, source, excludeId) => {
  const base = slugify(source) || 'item';
  let candidate = base;
  for (let i = 2; ; i++) {
    const found = await delegate.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!found || found.id === excludeId) return candidate;
    candidate = `${base}-${i}`;
  }
};

module.exports = { slugify, uniqueSlug };
