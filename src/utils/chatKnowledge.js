// Kho tri thức của trợ lý ảo: chỉ nội dung CHÍNH THỨC đã xuất bản trên cổng.
// Nguồn: câu hỏi thường gặp đã duyệt, văn bản, bài viết, trang giới thiệu, thông tin liên hệ, lịch công tác sắp tới.
// Chỉ mục tìm kiếm (BM25) nằm trong bộ nhớ, tự dựng lại khi nội dung thay đổi.
// Đủ nhanh cho vài nghìn đoạn; khi kho lớn có thể chuyển sang pgvector (Giai đoạn 2).
const prisma = require('./prisma');
const { loadSettings } = require('../controllers/settingController');
const { LABELS } = require('./labels');

// ---------- Xử lý văn bản tiếng Việt ----------

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»' };

const stripHtml = (html = '') =>
  String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();

// Bỏ dấu để "thu tuc" khớp "thủ tục"
const fold = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const STOPWORDS = new Set(fold(`
  là của và có không gì nào thế như cho tôi mình em anh chị được các những một để với về trong khi thì mà này đó
  ạ ơi nhé vậy sao ra vào lên xuống đã đang sẽ rồi cũng nếu hay hoặc bao nhiêu ai đâu bị bởi tại theo từ đến
  muốn cần biết hỏi xin vui lòng giúp ad admin bạn ở làm gì thì nên phải có thể nhiều ít rất
`).split(/\s+/).filter(Boolean));

const tokenize = (text) => fold(text).split(/[^a-z0-9]+/).filter((t) => t && (t.length > 1 || /\d/.test(t)));
const contentTokens = (text) => tokenize(text).filter((t) => !STOPWORDS.has(t));
// Từ giữ nguyên dấu: phân biệt "phở/phố", "bò/bộ" khi người hỏi gõ có dấu
const accentTokens = (text) => String(text).normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter((t) => t && (t.length > 1 || /\d/.test(t)) && !STOPWORDS.has(fold(t)));
const hasDiacritics = (text) => /[̀-ͯ]/.test(String(text).normalize('NFD')) || /đ/i.test(text);
// Cụm 2 từ liền nhau ("gia nhap", "tap su") giúp xếp hạng chính xác hơn
const bigrams = (tokens) => tokens.slice(1).map((t, i) => `${tokens[i]}_${t}`);

// ---------- Chia đoạn ----------

const MAX_CHUNK = 1200;

const splitParagraphs = (text) => {
  const chunks = [];
  let current = '';
  for (const para of text.split('\n').map((p) => p.trim()).filter(Boolean)) {
    if (current && current.length + para.length > MAX_CHUNK) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n${para}` : para;
    while (current.length > MAX_CHUNK * 1.5) {
      const cut = current.lastIndexOf('. ', MAX_CHUNK) > 200 ? current.lastIndexOf('. ', MAX_CHUNK) + 1 : MAX_CHUNK;
      chunks.push(current.slice(0, cut).trim());
      current = current.slice(cut).trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

// Văn bản pháp luật: chia theo "Điều N" để mỗi đoạn là một điều trọn vẹn
const splitLegal = (text) => {
  const parts = text.split(/\n(?=(?:Điều|ĐIỀU)\s+\d+[a-zđ]?\s*[.:])/u);
  return parts.length > 1 ? parts.flatMap(splitParagraphs) : splitParagraphs(text);
};

// ---------- Thu thập nguồn ----------

const formatDay = (d) => (d ? new Date(d).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : null);
const formatDateTime = (d) => (d ? new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : null);
const label = (group, value) => LABELS[group]?.[value] || value;

const TYPE_BOOST = { faq: 1.6, contact: 1.3, document: 1.15, page: 1.1, event: 1.0, post: 1.0 };
const TYPE_LABEL = { faq: 'Câu hỏi thường gặp', contact: 'Thông tin liên hệ', document: 'Văn bản', page: 'Giới thiệu', event: 'Lịch công tác', post: 'Bài viết' };

const collectSources = async () => {
  const now = new Date();
  const [faqs, posts, documents, pages, events, offices, settings] = await Promise.all([
    prisma.chatbotFaq.findMany({ where: { isPublished: true }, orderBy: [{ order: 'asc' }, { id: 'asc' }] }),
    prisma.post.findMany({
      where: { status: 'PUBLISHED', publishedAt: { lte: now } },
      select: { id: true, title: true, slug: true, summary: true, content: true, publishedAt: true }
    }),
    prisma.legalDocument.findMany({
      where: { isPublished: true },
      select: {
        id: true, title: true, slug: true, documentNumber: true, documentType: true, issuingBody: true, signer: true,
        issuedDate: true, effectiveDate: true, expiryDate: true, effectStatus: true, summary: true, content: true
      }
    }),
    prisma.page.findMany({
      where: { isPublished: true },
      select: { id: true, title: true, slug: true, summary: true, content: true, parent: { select: { slug: true } } }
    }),
    prisma.event.findMany({
      where: { isPublished: true, startAt: { gte: new Date(now.getTime() - 24 * 3600 * 1000), lte: new Date(now.getTime() + 90 * 24 * 3600 * 1000) } },
      select: { id: true, title: true, slug: true, description: true, startAt: true, endAt: true, location: true, type: true },
      orderBy: { startAt: 'asc' }
    }),
    prisma.office.findMany({ where: { isActive: true }, orderBy: [{ isMain: 'desc' }, { order: 'asc' }] }),
    loadSettings()
  ]);

  const sources = [];

  for (const f of faqs) {
    sources.push({ type: 'faq', id: f.id, title: f.question, url: null, text: f.answer, extraTerms: `${f.question} ${f.keywords || ''}` });
  }

  for (const d of documents) {
    const header = [
      `${label('documentType', d.documentType) || 'Văn bản'}${d.documentNumber ? ` số ${d.documentNumber}` : ''}: ${d.title}`,
      d.issuingBody && `Cơ quan ban hành: ${d.issuingBody}`,
      d.signer && `Người ký: ${d.signer}`,
      d.issuedDate && `Ngày ban hành: ${formatDay(d.issuedDate)}`,
      d.effectiveDate && `Ngày hiệu lực: ${formatDay(d.effectiveDate)}`,
      d.expiryDate && `Ngày hết hiệu lực: ${formatDay(d.expiryDate)}`,
      `Tình trạng hiệu lực: ${label('effectStatus', d.effectStatus)}`
    ].filter(Boolean).join('\n');
    sources.push({
      type: 'document', id: d.id, title: d.title, url: `/van-ban/chi-tiet/${d.slug}`,
      text: [header, d.summary, stripHtml(d.content)].filter(Boolean).join('\n'),
      split: splitLegal, header,
      meta: { documentNumber: d.documentNumber, effectStatus: d.effectStatus, effectLabel: label('effectStatus', d.effectStatus) }
    });
  }

  for (const p of posts) {
    sources.push({
      type: 'post', id: p.id, title: p.title, url: `/bai-viet/${p.slug}`,
      text: [p.summary, stripHtml(p.content)].filter(Boolean).join('\n'),
      meta: { date: formatDay(p.publishedAt) }
    });
  }

  for (const p of pages) {
    sources.push({
      type: 'page', id: p.id, title: p.title, url: p.parent ? `/${p.parent.slug}/${p.slug}` : `/${p.slug}`,
      text: [p.summary, stripHtml(p.content)].filter(Boolean).join('\n')
    });
  }

  for (const e of events) {
    const lines = [
      `Lịch công tác: ${e.title}`,
      `Thời gian: ${formatDateTime(e.startAt)}${e.endAt ? ` đến ${formatDateTime(e.endAt)}` : ''}`,
      e.location && `Địa điểm: ${e.location}`,
      e.description && stripHtml(e.description)
    ].filter(Boolean);
    sources.push({ type: 'event', id: e.id, title: e.title, url: `/lich-cong-tac/${e.slug}`, text: lines.join('\n') });
  }

  // Thông tin liên hệ: cấu hình chung + trụ sở/văn phòng đang hiển thị
  const contact = settings.contact || {};
  const siteName = settings.general?.siteName || 'Đoàn Luật sư tỉnh Ninh Bình';
  const contactLines = [
    `Thông tin liên hệ ${siteName}`,
    contact.address && `Địa chỉ: ${contact.address}`,
    (contact.phones || []).filter(Boolean).length && `Điện thoại: ${contact.phones.filter(Boolean).join(', ')}`,
    contact.hotline && `Đường dây nóng: ${contact.hotline}`,
    contact.email && `Email: ${contact.email}`,
    contact.workingHours && `Giờ làm việc: ${contact.workingHours}`,
    ...offices.map((o) => `${o.isMain ? 'Trụ sở chính' : 'Văn phòng'} ${o.name}: ${o.address}; điện thoại ${o.phone}${o.email ? `; email ${o.email}` : ''}${o.workingHours ? `; giờ làm việc ${o.workingHours}` : ''}`)
  ].filter(Boolean);
  if (contactLines.length > 1) {
    sources.push({ type: 'contact', id: 0, title: `Liên hệ ${siteName}`, url: '/lien-he', text: contactLines.join('\n'), extraTerms: 'liên hệ địa chỉ trụ sở văn phòng điện thoại email giờ làm việc ở đâu' });
  }

  return sources;
};

// ---------- Chỉ mục BM25 ----------

const K1 = 1.4;
const B = 0.75;

const buildIndex = (sources) => {
  const chunks = [];
  for (const s of sources) {
    const pieces = s.type === 'faq' ? [s.text] : (s.split || splitParagraphs)(s.text);
    pieces.forEach((piece, i) => {
      // Đoạn sau của văn bản vẫn mang theo số hiệu + tình trạng hiệu lực để AI không trích sai
      const text = s.header && i > 0 ? `${s.header}\n${piece}` : piece;
      chunks.push({
        key: `${s.type}:${s.id}#${i}`,
        type: s.type, sourceId: s.id, title: s.title, url: s.url, meta: s.meta || null, text
      });
    });
  }

  const postings = new Map(); // term -> Map(chunkIndex -> tf)
  const lengths = [];
  chunks.forEach((chunk, idx) => {
    const source = sources.find((s) => s.type === chunk.type && s.id === chunk.sourceId);
    const titleTokens = contentTokens(`${chunk.title} ${source?.extraTerms || ''}`);
    const bodyTokens = contentTokens(chunk.text);
    // Tiêu đề / câu hỏi FAQ nặng gấp 3 lần nội dung
    const all = [...bodyTokens, ...titleTokens, ...titleTokens, ...titleTokens];
    const terms = [...all, ...bigrams(bodyTokens), ...bigrams(titleTokens), ...bigrams(titleTokens)];
    lengths.push(all.length || 1);
    const tf = new Map();
    for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
    for (const [t, n] of tf) {
      if (!postings.has(t)) postings.set(t, new Map());
      postings.get(t).set(idx, n);
    }
    chunk.termSet = new Set(terms);
    chunk.accentSet = new Set(accentTokens(`${chunk.title} ${source?.extraTerms || ''} ${chunk.text}`));
  });
  const avgLength = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
  return { chunks, postings, lengths, avgLength };
};

let index = { chunks: [], postings: new Map(), lengths: [], avgLength: 1 };
let indexMeta = { builtAt: null, fingerprint: null, sources: {} };
let indexVersion = 0; // tăng mỗi lần dựng lại, dùng làm khóa cache câu trả lời
let checkedAt = 0;
let building = null;

const CHECK_INTERVAL_MS = 30 * 1000;
const MAX_AGE_MS = 30 * 60 * 1000; // lịch công tác phụ thuộc thời gian => dựng lại tối thiểu 30 phút/lần

// Dấu vân tay rẻ: số bản ghi + lần sửa gần nhất của mỗi nguồn
const fingerprint = async () => {
  const agg = (model, where) => prisma[model].aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } });
  const parts = await Promise.all([
    agg('chatbotFaq', { isPublished: true }),
    agg('post', { status: 'PUBLISHED' }),
    agg('legalDocument', { isPublished: true }),
    agg('page', { isPublished: true }),
    agg('event', { isPublished: true }),
    agg('office', {}),
    agg('siteSetting', {})
  ]);
  return parts.map((p) => `${p._count._all}:${p._max.updatedAt?.getTime() || 0}`).join('|');
};

const ensureIndex = async () => {
  const now = Date.now();
  if (now - checkedAt < CHECK_INTERVAL_MS && indexMeta.builtAt) return;
  if (building) return building;
  building = (async () => {
    const fp = await fingerprint();
    checkedAt = Date.now();
    const stale = !indexMeta.builtAt || fp !== indexMeta.fingerprint || now - indexMeta.builtAt.getTime() > MAX_AGE_MS;
    if (!stale) return;
    const sources = await collectSources();
    index = buildIndex(sources);
    const counts = {};
    for (const s of sources) counts[s.type] = (counts[s.type] || 0) + 1;
    indexMeta = { builtAt: new Date(), fingerprint: fp, sources: counts, chunks: index.chunks.length };
    indexVersion += 1;
  })().finally(() => { building = null; });
  return building;
};

/**
 * Tìm đoạn liên quan. Trả [{ chunk, score, coverage }] — coverage: tỉ lệ từ khóa của câu hỏi có trong đoạn.
 */
const search = async (query, { limit = 6 } = {}) => {
  await ensureIndex();
  const qTokens = [...new Set(contentTokens(query))];
  const qAccent = hasDiacritics(query) ? [...new Set(accentTokens(query))] : [];
  if (!qTokens.length || !index.chunks.length) return [];
  const qTerms = [...qTokens, ...new Set(bigrams(contentTokens(query)))];
  const N = index.chunks.length;
  const scores = new Map();

  for (const term of qTerms) {
    const posting = index.postings.get(term);
    if (!posting) continue;
    const idf = Math.log(1 + (N - posting.size + 0.5) / (posting.size + 0.5));
    const weight = term.includes('_') ? 1.5 : 1;
    for (const [idx, tf] of posting) {
      const norm = tf * (K1 + 1) / (tf + K1 * (1 - B + B * index.lengths[idx] / index.avgLength));
      scores.set(idx, (scores.get(idx) || 0) + weight * idf * norm);
    }
  }

  const results = [...scores.entries()].map(([idx, score]) => {
    const chunk = index.chunks[idx];
    // Câu hỏi có dấu => đo độ phủ bằng từ có dấu (chặt hơn); không dấu => bằng từ đã bỏ dấu
    const coverage = qAccent.length
      ? qAccent.filter((t) => chunk.accentSet.has(t)).length / qAccent.length
      : qTokens.filter((t) => chunk.termSet.has(t)).length / qTokens.length;
    let boosted = score * (TYPE_BOOST[chunk.type] || 1);
    // Văn bản hết hiệu lực vẫn có thể được hỏi tới nhưng xếp sau
    if (chunk.meta?.effectStatus === 'EXPIRED') boosted *= 0.6;
    return { chunk, score: boosted, coverage };
  });

  results.sort((a, b) => b.score - a.score);
  // Mỗi nguồn tối đa 2 đoạn để câu trả lời không bị một bài lấn át
  const perSource = new Map();
  const picked = [];
  for (const r of results) {
    const key = `${r.chunk.type}:${r.chunk.sourceId}`;
    if ((perSource.get(key) || 0) >= 2) continue;
    perSource.set(key, (perSource.get(key) || 0) + 1);
    picked.push(r);
    if (picked.length >= limit) break;
  }
  return picked;
};

const status = async () => {
  await ensureIndex();
  return { builtAt: indexMeta.builtAt?.toISOString() || null, sources: indexMeta.sources, chunks: indexMeta.chunks || 0 };
};

// Buộc dựng lại ở lần tìm tiếp theo (vd ngay sau khi sửa FAQ)
const invalidate = () => { checkedAt = 0; };

const version = () => indexVersion;

module.exports = { search, status, invalidate, version, stripHtml, fold, contentTokens, TYPE_LABEL };
