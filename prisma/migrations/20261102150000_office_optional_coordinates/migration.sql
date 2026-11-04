-- Tọa độ không bắt buộc: văn phòng chưa có vị trí thì để trống thay vì 0,0
ALTER TABLE "offices" ALTER COLUMN "latitude" DROP NOT NULL,
                      ALTER COLUMN "longitude" DROP NOT NULL;
