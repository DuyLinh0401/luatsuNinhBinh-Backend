// Nhãn tiếng Việt cho các enum, frontend lấy qua GET /api/portal/meta

const LABELS = {
  postStatus: {
    DRAFT: 'Bản nháp',
    PENDING: 'Chờ duyệt',
    PUBLISHED: 'Đã xuất bản',
    ARCHIVED: 'Lưu trữ'
  },
  postFormat: {
    STANDARD: 'Bài viết',
    VIDEO: 'Video',
    GALLERY: 'Thư viện ảnh'
  },
  categoryType: {
    POST: 'Bài viết',
    DOCUMENT: 'Văn bản'
  },
  documentType: {
    LAW: 'Luật',
    DECREE: 'Nghị định',
    CIRCULAR: 'Thông tư',
    DECISION: 'Quyết định',
    RESOLUTION: 'Nghị quyết',
    DIRECTIVE: 'Chỉ thị',
    OFFICIAL_LETTER: 'Công văn',
    NOTICE: 'Thông báo',
    REGULATION: 'Quy chế – Quy định',
    OTHER: 'Khác'
  },
  effectStatus: {
    NOT_YET_EFFECTIVE: 'Chưa có hiệu lực',
    IN_EFFECT: 'Còn hiệu lực',
    PARTIALLY_EXPIRED: 'Hết hiệu lực một phần',
    EXPIRED: 'Hết hiệu lực'
  },
  lawyerStatus: {
    PRACTICING: 'Đang hành nghề',
    SUSPENDED: 'Tạm ngừng hành nghề',
    TRANSFERRED: 'Đã chuyển Đoàn',
    REMOVED: 'Đã xoá tên'
  },
  gender: {
    MALE: 'Nam',
    FEMALE: 'Nữ',
    OTHER: 'Khác'
  },
  organizationType: {
    LAW_OFFICE: 'Văn phòng luật sư',
    LLC_ONE_MEMBER: 'Công ty luật TNHH một thành viên',
    LLC_MULTI_MEMBER: 'Công ty luật TNHH hai thành viên trở lên',
    PARTNERSHIP: 'Công ty luật hợp danh'
  },
  organizationStatus: {
    ACTIVE: 'Đang hoạt động',
    SUSPENDED: 'Tạm ngừng hoạt động',
    DISSOLVED: 'Đã chấm dứt hoạt động'
  },
  boardType: {
    EXECUTIVE_BOARD: 'Ban Chủ nhiệm',
    REWARD_DISCIPLINE_COUNCIL: 'Hội đồng khen thưởng, kỷ luật'
  },
  boardPosition: {
    CHAIRMAN: 'Chủ nhiệm',
    VICE_CHAIRMAN: 'Phó Chủ nhiệm',
    MEMBER: 'Uỷ viên',
    SECRETARY: 'Thư ký'
  },
  eventType: {
    MEETING: 'Lịch họp',
    WORK_SCHEDULE: 'Lịch công tác',
    TRAINING: 'Bồi dưỡng nghiệp vụ',
    EXAM: 'Kiểm tra kết quả tập sự',
    CONFERENCE: 'Hội nghị – Hội thảo',
    OTHER: 'Khác'
  },
  bannerPosition: {
    HOME_SLIDER: 'Slider trang chủ',
    HOME_FEATURED: 'Thông báo nổi bật',
    HOME_INLINE: 'Banner giữa trang chủ',
    QUICK_LINK: 'Liên kết nhanh',
    PARTNER: 'Đơn vị liên kết',
    SIDEBAR: 'Thanh bên'
  },
  menuLocation: {
    HEADER: 'Menu chính',
    FOOTER: 'Chân trang'
  }
};

const values = (group) => Object.keys(LABELS[group]);

module.exports = { LABELS, values };
