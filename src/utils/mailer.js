// Gửi email qua SMTP (Gmail). Cấu hình SMTP_* trong .env.
// MAIL_TRANSPORT=json: không gửi thật, chỉ ghi nội dung ra console (dùng khi thử nghiệm).
const nodemailer = require('nodemailer');

const ORG_NAME = 'Đoàn Luật sư tỉnh Ninh Bình';

let transporter;
const getTransporter = () => {
  if (transporter) return transporter;
  if (process.env.MAIL_TRANSPORT === 'json') {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) {
      throw new Error('Chưa cấu hình SMTP (SMTP_* trong .env)');
    }
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      // Báo lỗi sớm thay vì treo request vài phút khi cổng SMTP bị chặn (vd. Render gói miễn phí)
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 30000
    });
  }
  return transporter;
};

const escapeHtml = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const loginUrl = () => `${(process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/login`;

const DEFAULT_FOOTER = `Email được gửi tự động từ hệ thống quản trị cổng thông tin ${ORG_NAME}. Vui lòng không trả lời email này.`;

const layout = (title, body, footer = DEFAULT_FOOTER) => `
<div style="font-family:Arial,Helvetica,sans-serif;background:#F5F8FC;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #DCE4EE">
    <div style="background:#0B2545;color:#fff;padding:18px 24px">
      <div style="font-size:12px;letter-spacing:1px;color:#E2B649;text-transform:uppercase">${ORG_NAME}</div>
      <div style="font-size:18px;font-weight:bold;margin-top:4px">${title}</div>
    </div>
    <div style="padding:24px;color:#1f2937;font-size:14px;line-height:1.6">${body}</div>
    <div style="padding:14px 24px;background:#F7F9FC;color:#6b7280;font-size:12px;border-top:1px solid #eee">
      ${footer}
    </div>
  </div>
</div>`;

const credentialBlock = (user, password) => `
  <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#F7F9FC;border-radius:8px">
    <tr><td style="padding:10px 14px;color:#6b7280;width:140px">Tên đăng nhập</td><td style="padding:10px 14px;font-weight:bold">${escapeHtml(user.username)}</td></tr>
    <tr><td style="padding:10px 14px;color:#6b7280">Email</td><td style="padding:10px 14px">${escapeHtml(user.email)}</td></tr>
    <tr><td style="padding:10px 14px;color:#6b7280">Mật khẩu tạm</td><td style="padding:10px 14px;font-family:Consolas,monospace;font-size:16px;font-weight:bold;letter-spacing:1px">${escapeHtml(password)}</td></tr>
  </table>`;

const loginHint = (user) => {
  const lawyer = user.lawyerProfile;
  const extra = [lawyer?.certificateNumber && 'số chứng chỉ hành nghề', lawyer?.cardNumber && 'số thẻ luật sư'].filter(Boolean);
  return `Bạn có thể đăng nhập bằng tên đăng nhập, email${extra.length ? `, ${extra.join(' hoặc ')}` : ''}.`;
};

const button = () => `
  <p style="margin:20px 0"><a href="${loginUrl()}" style="display:inline-block;background:#0F5AA6;color:#ffffff;text-decoration:none;font-weight:bold;padding:10px 20px;border-radius:6px">Đăng nhập hệ thống</a></p>`;

const send = async ({ to, subject, html, replyTo }) => {
  const info = await getTransporter().sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    html,
    ...(replyTo && { replyTo })
  });
  // Chế độ thử nghiệm: in toàn bộ email (kể cả mật khẩu) ra console thay vì gửi
  if (process.env.MAIL_TRANSPORT === 'json') console.log('[mail:json]', info.message);
  return info;
};

// Tài khoản mới: gửi mật khẩu tạm, yêu cầu đổi khi đăng nhập lần đầu
const sendAccountCreated = (user, password) => send({
  to: user.email,
  subject: `[${ORG_NAME}] Thông tin tài khoản quản trị`,
  html: layout('Tài khoản của bạn đã được tạo', `
    <p>Xin chào <strong>${escapeHtml(user.fullName || user.username)}</strong>,</p>
    <p>Quản trị viên đã tạo cho bạn tài khoản trên hệ thống quản trị cổng thông tin ${ORG_NAME}.</p>
    ${credentialBlock(user, password)}
    <p>${loginHint(user)}</p>
    <p><strong>Lần đăng nhập đầu tiên, hệ thống sẽ yêu cầu bạn đổi mật khẩu.</strong></p>
    ${button()}
  `)
});

// Quản trị viên cấp lại mật khẩu
const sendPasswordReset = (user, password) => send({
  to: user.email,
  subject: `[${ORG_NAME}] Mật khẩu mới cho tài khoản của bạn`,
  html: layout('Mật khẩu đã được cấp lại', `
    <p>Xin chào <strong>${escapeHtml(user.fullName || user.username)}</strong>,</p>
    <p>Quản trị viên vừa cấp lại mật khẩu cho tài khoản của bạn. Mật khẩu cũ không còn sử dụng được.</p>
    ${credentialBlock(user, password)}
    <p>${loginHint(user)}</p>
    <p><strong>Sau khi đăng nhập, hệ thống sẽ yêu cầu bạn đổi mật khẩu.</strong></p>
    ${button()}
    <p style="color:#6b7280;font-size:13px">Nếu bạn không yêu cầu cấp lại mật khẩu, hãy liên hệ ngay với quản trị viên.</p>
  `)
});

const formatTime = (date) => date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

// Tài khoản bị tạm khóa đăng nhập do nhập sai nhiều lần
const sendLoginLocked = (user, lockedUntil, ip) => send({
  to: user.email,
  subject: `[${ORG_NAME}] Cảnh báo: tài khoản tạm khóa đăng nhập`,
  html: layout('Tài khoản tạm khóa đăng nhập', `
    <p>Xin chào <strong>${escapeHtml(user.fullName || user.username)}</strong>,</p>
    <p>Hệ thống ghi nhận nhiều lần đăng nhập sai vào tài khoản <strong>${escapeHtml(user.username)}</strong>
    ${ip ? ` từ địa chỉ IP <strong>${escapeHtml(ip)}</strong>` : ''}. Để bảo vệ tài khoản, đăng nhập đã bị tạm khóa
    đến <strong>${formatTime(lockedUntil)}</strong>.</p>
    <p>Nếu không phải bạn, hãy đổi mật khẩu ngay sau khi đăng nhập lại và báo cho quản trị viên.</p>
  `)
});

// Bật / tắt xác thực 2 bước
const sendTwoFactorChanged = (user, { enabled, byAdmin = false }) => send({
  to: user.email,
  subject: `[${ORG_NAME}] Xác thực 2 bước đã được ${enabled ? 'bật' : 'tắt'}`,
  html: layout(`Xác thực 2 bước đã ${enabled ? 'bật' : 'tắt'}`, `
    <p>Xin chào <strong>${escapeHtml(user.fullName || user.username)}</strong>,</p>
    <p>${enabled
      ? 'Tài khoản của bạn đã bật xác thực 2 bước. Từ nay mỗi lần đăng nhập, bạn cần nhập thêm mã 6 số từ ứng dụng xác thực trên điện thoại.'
      : byAdmin
        ? 'Quản trị viên đã tắt xác thực 2 bước cho tài khoản của bạn (thường do mất điện thoại). Nếu vai trò của bạn bắt buộc 2FA, hệ thống sẽ yêu cầu thiết lập lại ở lần đăng nhập tới.'
        : 'Bạn đã tắt xác thực 2 bước. Đăng nhập giờ chỉ cần mật khẩu.'}
    </p>
    <p>Thời điểm: <strong>${formatTime(new Date())}</strong></p>
    <p style="color:#6b7280;font-size:13px">Nếu bạn không thực hiện thay đổi này, hãy liên hệ ngay với quản trị viên.</p>
  `)
});

// Phản hồi liên hệ từ form công khai. replyTo = email liên hệ của Đoàn (Cấu hình chung) để người dân trả lời tiếp được
const sendContactReply = (contact, response, replyTo) => send({
  to: contact.email,
  replyTo,
  subject: `[${ORG_NAME}] Phản hồi: ${contact.subject || "Liên hệ của ông/bà"}`,
  html: layout("Phản hồi liên hệ", `
    <p>Kính gửi ông/bà <strong>${escapeHtml(contact.fullName)}</strong>,</p>
    <p>${ORG_NAME} xin phản hồi nội dung ông/bà đã gửi qua cổng thông tin điện tử như sau:</p>
    <div style="margin:16px 0;padding:14px 16px;border-left:3px solid #C8992B;background:#F7F9FC;white-space:pre-wrap">${escapeHtml(response)}</div>
    <p style="margin-top:20px;color:#6b7280;font-size:13px">Nội dung ông/bà đã gửi ngày ${formatTime(new Date(contact.createdAt))}:</p>
    <div style="padding:10px 14px;border:1px solid #DCE4EE;border-radius:6px;color:#4b5563;font-size:13px;white-space:pre-wrap">${escapeHtml(contact.message)}</div>
    <p style="margin-top:20px">Trân trọng,<br><strong>${ORG_NAME}</strong></p>
  `, replyTo
    ? `Ông/bà có thể trả lời trực tiếp email này hoặc liên hệ ${escapeHtml(replyTo)} để được hỗ trợ thêm.`
    : `Email được gửi từ cổng thông tin ${ORG_NAME}.`)
});

// Gửi email thông báo không chặn luồng chính (lỗi gửi chỉ ghi log)
const notify = (promiseFactory) => {
  Promise.resolve().then(promiseFactory).catch((error) => console.error('Notify email error:', error.message));
};

module.exports = { sendContactReply, sendAccountCreated, sendPasswordReset, sendLoginLocked, sendTwoFactorChanged, notify, getTransporter };
