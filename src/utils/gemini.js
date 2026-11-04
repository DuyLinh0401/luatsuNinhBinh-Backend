// Gọi Google Gemini dùng chung (tóm tắt bài từ liên kết, trợ lý ảo): client, danh sách model dự phòng,
// trả JSON theo schema và chuẩn hóa lỗi. Model lỗi tạm thời / quá tải => thử model kế tiếp.
const { GoogleGenAI } = require('@google/genai');
const { HttpError } = require('./http');

const DEFAULT_MODELS = ['gemini-3.5-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest'];
const models = () => (process.env.GEMINI_MODELS ? process.env.GEMINI_MODELS.split(',') : DEFAULT_MODELS)
  .map((m) => m.trim()).filter(Boolean);

const isConfigured = () => !!process.env.GEMINI_API_KEY;

let client;
const getClient = () => {
  if (!isConfigured()) throw new HttpError(503, 'Chưa cấu hình GEMINI_API_KEY trong .env');
  if (!client) {
    client = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      // Model quá tải thì bỏ sớm để chuyển model sau, thay vì để SDK tự thử lại lâu
      httpOptions: { timeout: 90000, retryOptions: { attempts: 2 } }
    });
  }
  return client;
};

// Lỗi tạm thời / model không dùng được => thử model tiếp theo
const RETRYABLE = new Set([404, 408, 429, 500, 502, 503, 504]);

// Model vừa báo hết hạn mức (429) => tạm bỏ qua 60 giây, không tốn thời gian thử lại
const COOLDOWN_MS = 60 * 1000;
const cooldownUntil = new Map();

// Hủy request quá hạn (abortSignal) và chặn chờ thêm nếu SDK không dừng kịp
const withTimeout = (promiseFactory, ms) => {
  if (!ms) return promiseFactory(undefined);
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(Object.assign(new Error(`quá thời gian ${ms}ms`), { status: 408 }));
    }, ms);
  });
  return Promise.race([promiseFactory(controller.signal), timeout]).finally(() => clearTimeout(timer));
};

/**
 * Sinh nội dung JSON theo schema. Trả { data, model, usage }.
 * options: { systemInstruction, contents, schema, temperature, label,
 *            timeoutMs: thời gian chờ tối đa mỗi model, deadlineMs: tổng thời gian tối đa (dùng cho hỏi đáp trực tiếp) }
 */
const generateJson = async ({ systemInstruction, contents, schema, temperature, label = 'ai', timeoutMs, deadlineMs }) => {
  const ai = getClient();
  const startedAll = Date.now();
  let lastError;
  for (const model of models()) {
    if ((cooldownUntil.get(model) || 0) > Date.now()) continue;
    const left = deadlineMs ? deadlineMs - (Date.now() - startedAll) : null;
    if (left !== null && left < 3000) break; // không đủ thời gian cho model tiếp theo
    const budget = left !== null ? Math.min(timeoutMs || left, left) : timeoutMs;
    const startedAt = Date.now();
    try {
      const response = await withTimeout((signal) => ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          ...(temperature !== undefined && { temperature }),
          ...(signal && { abortSignal: signal })
        }
      }), budget);
      const data = JSON.parse(response.text);
      return { data, model: response.modelVersion || model, usage: response.usageMetadata };
    } catch (error) {
      lastError = error;
      if (error.status === 429) cooldownUntil.set(model, Date.now() + COOLDOWN_MS);
      if (error instanceof SyntaxError || RETRYABLE.has(error.status) || error.name === 'AbortError') {
        console.warn(`[${label}] ${model} lỗi (${error.status || error.name}) sau ${Date.now() - startedAt}ms, thử model khác`);
        continue;
      }
      break;
    }
  }
  console.error(`[${label}] Gemini error:`, lastError?.status || '', lastError?.message);
  if (lastError?.status === 429) throw new HttpError(429, 'Dịch vụ AI đang quá tải hoặc hết hạn mức, vui lòng thử lại sau', 'AI_RATE_LIMITED');
  if (lastError?.status === 400 || lastError?.status === 403) throw new HttpError(502, 'API key Gemini không hợp lệ hoặc không có quyền dùng model', 'AI_AUTH_FAILED');
  throw new HttpError(502, 'Dịch vụ AI không phản hồi, vui lòng thử lại sau', 'AI_UNAVAILABLE');
};

module.exports = { isConfigured, generateJson };
