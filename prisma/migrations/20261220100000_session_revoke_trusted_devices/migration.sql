-- Đăng xuất thu hồi mọi access token đã cấp (sessionsRevokedAt);
-- thiết bị quen vẫn đăng nhập được khi tài khoản bị khoá do người khác nhập sai (trustedDevices).
ALTER TABLE "users" ADD COLUMN     "sessionsRevokedAt" TIMESTAMP(3),
ADD COLUMN     "trustedDevices" TEXT[] DEFAULT ARRAY[]::TEXT[];
