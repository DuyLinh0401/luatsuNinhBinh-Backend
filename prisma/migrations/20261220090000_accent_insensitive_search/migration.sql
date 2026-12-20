-- Tìm kiếm không dấu: cột sinh "searchText" = các trường tra cứu, bỏ dấu tiếng Việt, chữ thường.
-- Postgres tự tính lại mỗi khi ghi; ứng dụng không bao giờ ghi vào cột này.
-- Quy tắc chuẩn hoá phải khớp foldSearch() trong src/utils/search.js.

ALTER TABLE "lawyers" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (
  lower(translate(coalesce("name", '') || ' ' || coalesce("cardNumber", '') || ' ' || coalesce("certificateNumber", ''), 'àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ̛̣̀́̂̃̆̉', 'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyaaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy'))
) STORED;

ALTER TABLE "practice_organizations" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (
  lower(translate(coalesce("name", '') || ' ' || coalesce("registrationNumber", '') || ' ' || coalesce("representativeName", '') || ' ' || coalesce("address", ''), 'àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ̛̣̀́̂̃̆̉', 'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyaaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy'))
) STORED;
