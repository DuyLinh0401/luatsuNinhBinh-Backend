// Tải một bài báo từ URL và tách phần nội dung chính (bỏ menu, quảng cáo, bình luận...)
const { JSDOM, VirtualConsole } = require('jsdom');
const { Readability } = require('@mozilla/readability');
const { HttpError } = require('./http');

// Chỉ tải từ các trang nguồn tin cậy. Ghi đè bằng AI_SOURCE_DOMAINS trong .env (phân tách bằng dấu phẩy).
// Một mục khớp chính tên miền đó và mọi tên miền con (vd "gov.vn" gồm moj.gov.vn, toaan.gov.vn...).
const DEFAULT_SOURCE_DOMAINS = [
  'gov.vn', 'chinhphu.vn', 'baochinhphu.vn', 'quochoi.vn', 'dangcongsan.vn',
  'liendoanluatsu.org.vn', 'lsvn.vn', 'luatsuhanoi.vn', 'tapchitoaan.vn',
  'baophapluat.vn', 'plo.vn', 'nhandan.vn', 'vnexpress.net', 'tuoitre.vn', 'thanhnien.vn'
];

const allowedDomains = () =>
  (process.env.AI_SOURCE_DOMAINS ? process.env.AI_SOURCE_DOMAINS.split(',') : DEFAULT_SOURCE_DOMAINS)
    .map((d) => d.trim().toLowerCase().replace(/^\*?\./, ''))
    .filter(Boolean);

const isAllowedHost = (hostname) => {
  const host = hostname.toLowerCase();
  return allowedDomains().some((d) => host === d || host.endsWith(`.${d}`));
};

const FETCH_TIMEOUT_MS = 20000;
const MAX_HTML_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
// Bài dài hơn mức này thì báo lỗi thay vì cắt bớt (cắt bớt = tóm tắt thiếu thông tin)
const MAX_TEXT_CHARS = 150000;
const MIN_TEXT_CHARS = 300;

const parseUrl = (value) => {
  let url;
  try {
    url = new URL(String(value || '').trim());
  } catch {
    throw new HttpError(400, 'Đường dẫn không hợp lệ');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, 'Chỉ hỗ trợ đường dẫn http/https');
  if (!isAllowedHost(url.hostname)) {
    throw new HttpError(400, `Trang ${url.hostname} chưa nằm trong danh sách nguồn được phép. Liên hệ quản trị viên để bổ sung.`, 'SOURCE_NOT_ALLOWED');
  }
  return url;
};

// Tự theo chuyển hướng để kiểm tra từng bước vẫn nằm trong danh sách nguồn cho phép
const fetchHtml = async (startUrl) => {
  let url = startUrl;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let res;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.5'
        }
      });
    } catch (error) {
      const timeout = error.name === 'TimeoutError';
      throw new HttpError(502, timeout ? 'Trang nguồn phản hồi quá lâu' : `Không tải được trang nguồn: ${error.cause?.code || error.message}`);
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = parseUrl(new URL(res.headers.get('location'), url).href);
      continue;
    }
    if ([401, 403, 429, 503].includes(res.status)) {
      // Thường là tường lửa chống truy cập tự động (vd phapluat.gov.vn) - không vượt qua, chuyển sang dán nội dung
      throw new HttpError(502, `Trang nguồn chặn truy cập tự động (mã ${res.status}). Hãy mở bài trên trình duyệt, sao chép nội dung và dùng mục "Dán nội dung".`, 'SOURCE_BLOCKED');
    }
    if (!res.ok) throw new HttpError(502, `Trang nguồn trả về lỗi ${res.status}`);

    const type = res.headers.get('content-type') || '';
    if (!/html|xml/i.test(type)) throw new HttpError(415, 'Đường dẫn không phải trang bài viết (chỉ hỗ trợ trang HTML, chưa hỗ trợ PDF)');
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > MAX_HTML_BYTES) throw new HttpError(413, 'Trang nguồn quá lớn');

    const charset = /charset=([\w-]+)/i.exec(type)?.[1] || 'utf-8';
    let html;
    try {
      html = new TextDecoder(charset).decode(buffer);
    } catch {
      html = buffer.toString('utf8');
    }
    return { html, finalUrl: url };
  }
  throw new HttpError(502, 'Trang nguồn chuyển hướng quá nhiều lần');
};

const BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, td, th, figcaption';
const clean = (s) => s.replace(/ /g, ' ').replace(/[ \t\r\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

// Văn bản thuần, mỗi đoạn một dòng (giữ cấu trúc để AI và người duyệt dễ đối chiếu)
const htmlToText = (contentHtml) => {
  const doc = new JSDOM(`<body>${contentHtml}</body>`).window.document;
  const blocks = [...doc.body.querySelectorAll(BLOCK_SELECTOR)]
    // bỏ khối lồng trong khối khác (vd <p> trong <li>) để không lặp chữ
    .filter((el) => !el.parentElement.closest(BLOCK_SELECTOR))
    .map((el) => clean(el.textContent))
    .filter(Boolean);
  return blocks.length ? blocks.join('\n\n') : clean(doc.body.textContent);
};

const assertLength = (text) => {
  if (text.length > MAX_TEXT_CHARS) {
    throw new HttpError(413, `Bài quá dài (${text.length.toLocaleString('vi-VN')} ký tự) để tóm tắt chính xác trong một lần`);
  }
};

const meta = (doc, ...names) => {
  for (const name of names) {
    const el = doc.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`);
    if (el?.content) return el.content.trim();
  }
  return null;
};

/**
 * Trả về { url, siteName, title, byline, publishedAt, text }
 */
const fetchArticle = async (rawUrl) => {
  const { html, finalUrl } = await fetchHtml(parseUrl(rawUrl));

  // VirtualConsole rỗng: bỏ qua cảnh báo CSS/JS của trang nguồn; jsdom mặc định không chạy script
  const dom = new JSDOM(html, { url: finalUrl.href, virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  const siteName = meta(doc, 'og:site_name', 'application-name') || finalUrl.hostname.replace(/^www\./, '');
  const publishedAt = meta(doc, 'article:published_time', 'datePublished', 'pubdate', 'publishdate');

  const article = new Readability(doc).parse();
  const text = article?.content ? htmlToText(article.content) : '';
  if (text.length < MIN_TEXT_CHARS) {
    throw new HttpError(422, 'Không đọc được nội dung bài trên trang này (trang có thể yêu cầu đăng nhập hoặc tải nội dung bằng JavaScript). Hãy dùng mục "Dán nội dung".', 'SOURCE_BLOCKED');
  }
  assertLength(text);

  return {
    url: finalUrl.href,
    siteName: article.siteName || siteName,
    title: clean(article.title || meta(doc, 'og:title') || doc.title || ''),
    byline: article.byline ? clean(article.byline) : null,
    publishedAt: article.publishedTime || publishedAt || null,
    text
  };
};

/**
 * Nguồn do người dùng tự dán (trang chặn tải tự động / cần đăng nhập).
 * Không tải gì nên không cần danh sách nguồn; đường dẫn chỉ dùng để ghi nguồn.
 */
const articleFromText = ({ url, title, text }) => {
  const body = clean(String(text || '').replace(/\n{3,}/g, '\n\n'));
  if (body.length < MIN_TEXT_CHARS) throw new HttpError(400, `Nội dung dán vào quá ngắn (cần ít nhất ${MIN_TEXT_CHARS} ký tự)`);
  assertLength(body);

  let parsed = null;
  if (url && String(url).trim()) {
    try {
      parsed = new URL(String(url).trim());
    } catch {
      throw new HttpError(400, 'Đường dẫn nguồn không hợp lệ');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, 'Chỉ hỗ trợ đường dẫn http/https');
  }
  if (!parsed) throw new HttpError(400, 'Nhập đường dẫn bài gốc để ghi nguồn');

  return {
    url: parsed.href,
    siteName: parsed.hostname.replace(/^www\./, ''),
    title: clean(String(title || '')) || body.split('\n')[0].slice(0, 200),
    byline: null,
    publishedAt: null,
    text: body,
    pasted: true
  };
};

module.exports = { fetchArticle, articleFromText, allowedDomains };
