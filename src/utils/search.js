// Chuẩn hoá chuỗi tìm kiếm: bỏ dấu tiếng Việt, đ -> d, chữ thường.
// Phải cho cùng kết quả với cột sinh "searchText" trong Postgres
// (migration 20261220090000_accent_insensitive_search), vì từ khoá đã chuẩn hoá
// ở đây được so khớp `contains` với cột đó.
const foldSearch = (text = '') =>
  text
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

module.exports = { foldSearch };
