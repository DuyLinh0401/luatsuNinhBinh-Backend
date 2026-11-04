// Tóm tắt bài báo pháp luật bằng Google Gemini, rồi tự đối chiếu từng câu với bài gốc.
// AI chỉ soạn bản nháp: người duyệt luôn kiểm tra trước khi xuất bản.
const { HttpError } = require('./http');
const { generateJson } = require('./gemini');

const SYSTEM_INSTRUCTION = `Bạn là biên tập viên của Cổng thông tin điện tử Đoàn Luật sư tỉnh Ninh Bình. Nhiệm vụ: tóm tắt một bài báo về pháp luật thành bản nháp tin bài, để người duyệt kiểm tra trước khi đăng.

Yêu cầu bắt buộc, vì đây là thông tin pháp luật:
1. Chỉ dùng thông tin có trong BÀI GỐC. Không thêm kiến thức bên ngoài, không suy luận, không bình luận, không đánh giá, không đưa ra lời khuyên.
2. Giữ NGUYÊN VĂN, không làm tròn, không đổi cách viết: số hiệu văn bản (vd "Nghị định 168/2024/NĐ-CP"), điều/khoản/điểm, con số, số tiền, tỷ lệ, ngày tháng, thời hạn, ngày hiệu lực, tên cơ quan, tên người, chức danh, địa danh.
3. Văn phong hành chính, trung tính, rõ ràng. Không dùng từ ngữ cảm xúc, phóng đại, giật tít hay "hoa mĩ" (vd: "cực kỳ", "chấn động", "bất ngờ", "đặc biệt quan trọng") trừ khi trích dẫn nguyên văn.
4. Không đổi nghĩa: không biến "dự thảo/đề xuất" thành "quy định", không biến "có thể" thành "sẽ", không gộp các đối tượng khác nhau, giữ nguyên các điều kiện và ngoại lệ.
5. Mỗi câu tóm tắt PHẢI kèm "sourceQuote": một đoạn chép NGUYÊN VĂN, đúng từng ký tự, liền mạch từ bài gốc làm căn cứ cho câu đó (không sửa chữ, không ghép các đoạn rời nhau, không dùng dấu "..."). Câu nào không tìm được căn cứ nguyên văn thì không được viết.
6. Thông tin nào bài gốc nêu chưa rõ, mâu thuẫn NGAY TRONG bài, hoặc là ý kiến riêng của tác giả thì ghi vào "notes" để người duyệt lưu ý, không tự diễn giải. Không dùng hiểu biết riêng để nhận xét bài gốc đúng hay sai (kể cả ngày tháng, chức danh, tình trạng hiệu lực văn bản) vì hiểu biết của bạn có thể đã cũ; không cần ghi chú việc đã giữ nguyên văn hay chú thích ảnh.
7. Tiêu đề bám sát tiêu đề gốc, không giật tít. "excerpt" là 1-2 câu nêu nội dung chính.
8. Độ dài phần tóm tắt khoảng 250-500 chữ, chia 2-5 mục theo ý chính (heading ngắn gọn, có thể để trống nếu bài ngắn).
9. Nếu trang không phải bài viết về pháp luật/hoạt động nghề luật hoặc không đủ thông tin, trả về sections rỗng và ghi lý do vào notes.`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Tiêu đề tin bài, bám sát tiêu đề gốc' },
    excerpt: { type: 'string', description: '1-2 câu nêu nội dung chính' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          sentences: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'Câu tóm tắt' },
                sourceQuote: { type: 'string', description: 'Đoạn chép nguyên văn, liền mạch từ bài gốc làm căn cứ' }
              },
              required: ['text', 'sourceQuote']
            }
          }
        },
        required: ['heading', 'sentences']
      }
    },
    notes: { type: 'array', items: { type: 'string' }, description: 'Điểm người duyệt cần lưu ý' }
  },
  required: ['title', 'excerpt', 'sections', 'notes']
};

const generate = (source) => {
  const prompt = [
    `URL: ${source.url}`,
    `Trang: ${source.siteName}`,
    `Tiêu đề gốc: ${source.title}`,
    source.publishedAt ? `Ngày đăng: ${source.publishedAt}` : null,
    '',
    '<bai_goc>',
    source.text,
    '</bai_goc>'
  ].filter((l) => l !== null).join('\n');
  return generateJson({ systemInstruction: SYSTEM_INSTRUCTION, contents: prompt, schema: RESPONSE_SCHEMA, label: 'ai' });
};

// ---------- Đối chiếu với bài gốc ----------

// Chuẩn hóa để so khớp: bỏ khác biệt về hoa/thường, khoảng trắng, kiểu dấu nháy/gạch
const normalize = (s) => String(s || '')
  .normalize('NFC')
  .toLowerCase()
  .replace(/[“”„«»"]/g, '"')
  .replace(/[‘’`]/g, "'")
  .replace(/[–—−]/g, '-')
  .replace(/\s+/g, ' ')
  .replace(/\s+([,.;:!?)])/g, '$1')
  .replace(/([(])\s+/g, '$1')
  .trim();

// Số hiệu văn bản, điều khoản, con số, ngày tháng... phải xuất hiện nguyên văn trong bài gốc
const FACT_PATTERNS = [
  /(?:nghị định|thông tư liên tịch|thông tư|quyết định|nghị quyết|luật|bộ luật|pháp lệnh|công văn|chỉ thị|hiến pháp)(?:\s+số)?\s+\d+[\p{L}\p{N}/.-]*/giu,
  /(?:điều|khoản|điểm|chương|mục)\s+\d+[a-zđ]?(?![\p{L}\p{N}])/giu,
  /\d+(?:[.,/]\d+)*(?:\s?%)?/g
];

const extractFacts = (text) => {
  const found = new Set();
  for (const pattern of FACT_PATTERNS) {
    // bỏ dấu câu dính cuối (vd dấu chấm hết câu sau "NĐ-CP.")
    for (const match of text.matchAll(pattern)) found.add(match[0].trim().replace(/[.,/-]+$/, ''));
  }
  // Bỏ các số đã nằm trong một cụm dài hơn (vd "168" trong "Nghị định 168/2024/NĐ-CP")
  const facts = [...found];
  return facts.filter((f) => !facts.some((other) => other !== f && other.length > f.length && normalize(other).includes(normalize(f))));
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Khớp nguyên cụm: "6" không khớp vào "56", "06" hay "6.000.000"; "Điều 7" không khớp "Điều 70"
const factInSource = (fact, normalizedSource) => {
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?<!\\p{N}[.,/])${escapeRegExp(normalize(fact))}(?![.,/]?[\\p{N}])(?!\\p{L})`,
    'u'
  );
  return pattern.test(normalizedSource);
};

const missingFactsOf = (text, normalizedSource) =>
  extractFacts(text).filter((fact) => !factInSource(fact, normalizedSource));

const checkSentence = (sentence, normalizedSource) => {
  const quote = String(sentence.sourceQuote || '').trim();
  const quoteFound = quote.length >= 8 && normalizedSource.includes(normalize(quote));
  const missingFacts = missingFactsOf(sentence.text, normalizedSource);
  const status = !quoteFound ? 'unverified' : missingFacts.length ? 'warning' : 'verified';
  return { text: String(sentence.text || '').trim(), sourceQuote: quote, quoteFound, missingFacts, status };
};

// ---------- Tạo nội dung bài ----------

const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : null;
};

const buildContentHtml = (sections, source) => {
  const body = sections.map((section) => {
    const heading = section.heading ? `<h3>${escapeHtml(section.heading)}</h3>` : '';
    const paragraph = section.sentences.map((s) => escapeHtml(s.text)).join(' ');
    return `${heading}<p>${paragraph}</p>`;
  }).join('');
  const date = formatDate(source.publishedAt);
  const credit = `<p><em>Tóm tắt từ bài viết “${escapeHtml(source.title)}” đăng trên ${escapeHtml(source.siteName)}${date ? ` ngày ${date}` : ''}. `
    + `Xem toàn văn tại: <a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.url)}</a></em></p>`;
  return body + credit;
};

/**
 * Trả về bản nháp + kết quả đối chiếu cho người duyệt.
 */
const summarizeArticle = async (source) => {
  const { data, model, usage } = await generate(source);
  const normalizedSource = normalize(source.text);

  const sections = (data.sections || [])
    .map((section) => ({
      heading: String(section.heading || '').trim(),
      sentences: (section.sentences || []).filter((s) => s?.text?.trim()).map((s) => checkSentence(s, normalizedSource))
    }))
    .filter((section) => section.sentences.length);

  const notes = (data.notes || []).map((n) => String(n).trim()).filter(Boolean);
  if (!sections.length) {
    throw new HttpError(422, notes[0] || 'AI không tóm tắt được trang này (có thể không phải bài viết về pháp luật)');
  }

  const sentences = sections.flatMap((s) => s.sentences);
  const excerptMissingFacts = missingFactsOf(data.excerpt || '', normalizedSource);

  return {
    model,
    usage: usage && { inputTokens: usage.promptTokenCount, outputTokens: usage.candidatesTokenCount, totalTokens: usage.totalTokenCount },
    draft: {
      title: String(data.title || source.title).trim(),
      summary: String(data.excerpt || '').trim(),
      content: buildContentHtml(sections, source),
      source: source.siteName
    },
    sections,
    notes,
    excerptMissingFacts,
    stats: {
      total: sentences.length,
      verified: sentences.filter((s) => s.status === 'verified').length,
      warning: sentences.filter((s) => s.status === 'warning').length,
      unverified: sentences.filter((s) => s.status === 'unverified').length
    }
  };
};

module.exports = { summarizeArticle, normalize, extractFacts, missingFactsOf, factInSource };
