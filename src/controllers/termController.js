// Nhiệm kỳ và thành viên Ban Chủ nhiệm / Hội đồng khen thưởng, kỷ luật
const prisma = require('../utils/prisma');
const { HttpError, asyncHandler, parseId, toInt, toBool, pick, assertEnum, requireFields } = require('../utils/http');
const { uniqueSlug } = require('../utils/slug');
const { values } = require('../utils/labels');

const POSITION_RANK = { CHAIRMAN: 0, VICE_CHAIRMAN: 1, SECRETARY: 2, MEMBER: 3 };

const MEMBER_INCLUDE = {
  orderBy: [{ board: 'asc' }, { order: 'asc' }, { id: 'asc' }],
  include: { lawyer: { select: { id: true, slug: true, avatar: true } } }
};

// Nhóm thành viên theo board, sắp theo chức danh rồi thứ tự
const groupMembers = (members) => {
  const groups = {};
  for (const m of members) (groups[m.board] ||= []).push({ ...m, photo: m.photo || m.lawyer?.avatar || null });
  for (const list of Object.values(groups)) {
    list.sort((a, b) => POSITION_RANK[a.position] - POSITION_RANK[b.position] || a.order - b.order);
  }
  return groups;
};

const getTerms = asyncHandler(async (req, res) => {
  const terms = await prisma.term.findMany({
    orderBy: { startYear: 'desc' },
    include: {
      _count: { select: { members: true } },
      members: { where: { board: 'EXECUTIVE_BOARD', position: 'CHAIRMAN' }, select: { fullName: true }, take: 1 }
    }
  });
  res.json({
    success: true,
    data: terms.map(({ members, ...t }) => ({ ...t, chairman: members[0]?.fullName || null }))
  });
}, 'Lỗi lấy danh sách nhiệm kỳ');

const sendTerm = async (res, where) => {
  const term = await prisma.term.findFirst({ where, include: { members: MEMBER_INCLUDE } });
  if (!term) throw new HttpError(404, 'Không tìm thấy nhiệm kỳ');
  const { members, ...rest } = term;
  res.json({ success: true, data: { ...rest, boards: groupMembers(members) } });
};

const getCurrentTerm = asyncHandler((req, res) => sendTerm(res, { isCurrent: true }), 'Lỗi lấy nhiệm kỳ hiện tại');
const getTermBySlug = asyncHandler((req, res) => sendTerm(res, { slug: req.params.slug }), 'Lỗi lấy nhiệm kỳ');

const getManagedTermById = asyncHandler(async (req, res) => {
  const term = await prisma.term.findUnique({ where: { id: parseId(req.params.id) }, include: { members: MEMBER_INCLUDE } });
  if (!term) throw new HttpError(404, 'Không tìm thấy nhiệm kỳ');
  res.json({ success: true, data: term });
}, 'Lỗi lấy nhiệm kỳ');

const buildTermData = (body) => {
  const data = pick(body, ['name', 'description', 'coverImage']);
  if (body.startYear !== undefined) data.startYear = toInt(body.startYear);
  if (body.endYear !== undefined) data.endYear = toInt(body.endYear) ?? null;
  if (body.isCurrent !== undefined) data.isCurrent = toBool(body.isCurrent);
  if (data.endYear && data.startYear && data.endYear < data.startYear) {
    throw new HttpError(400, 'Năm kết thúc phải sau năm bắt đầu');
  }
  return data;
};

// Thay toàn bộ danh sách thành viên (form quản trị gửi cả mảng)
const replaceMembers = async (tx, termId, members) => {
  if (!Array.isArray(members)) return;
  await tx.boardMember.deleteMany({ where: { termId } });
  if (!members.length) return;
  await tx.boardMember.createMany({
    data: members.map((m, i) => {
      requireFields(m, ['fullName']);
      return {
        termId,
        fullName: m.fullName,
        board: assertEnum(m.board, values('boardType'), 'Ban/Hội đồng') ?? 'EXECUTIVE_BOARD',
        position: assertEnum(m.position, values('boardPosition'), 'Chức danh') ?? 'MEMBER',
        positionTitle: m.positionTitle || null,
        lawyerId: toInt(m.lawyerId) ?? null,
        photo: m.photo || null,
        order: toInt(m.order) ?? i
      };
    })
  });
};

const saveTerm = async (tx, id, data, members) => {
  // Chỉ một nhiệm kỳ hiện tại
  if (data.isCurrent) await tx.term.updateMany({ where: { isCurrent: true, ...(id && { id: { not: id } }) }, data: { isCurrent: false } });
  const term = id ? await tx.term.update({ where: { id }, data }) : await tx.term.create({ data });
  await replaceMembers(tx, term.id, members);
  return tx.term.findUnique({ where: { id: term.id }, include: { members: MEMBER_INCLUDE } });
};

const createTerm = asyncHandler(async (req, res) => {
  requireFields(req.body, ['name', 'startYear']);
  const data = buildTermData(req.body);
  data.slug = await uniqueSlug(prisma.term, req.body.slug || req.body.name);
  const term = await prisma.$transaction((tx) => saveTerm(tx, null, data, req.body.members));
  res.status(201).json({ success: true, data: term });
}, 'Lỗi tạo nhiệm kỳ');

const updateTerm = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const data = buildTermData(req.body);
  if (req.body.slug) data.slug = await uniqueSlug(prisma.term, req.body.slug, id);
  const term = await prisma.$transaction((tx) => saveTerm(tx, id, data, req.body.members));
  res.json({ success: true, data: term });
}, 'Lỗi cập nhật nhiệm kỳ');

const deleteTerm = asyncHandler(async (req, res) => {
  await prisma.term.delete({ where: { id: parseId(req.params.id) } });
  res.json({ success: true, message: 'Đã xoá nhiệm kỳ' });
}, 'Lỗi xoá nhiệm kỳ');

module.exports = { getTerms, getCurrentTerm, getTermBySlug, getManagedTermById, createTerm, updateTerm, deleteTerm };
