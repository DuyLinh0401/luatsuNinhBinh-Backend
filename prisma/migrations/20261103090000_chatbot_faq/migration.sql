-- CreateTable
CREATE TABLE "chatbot_faqs" (
    "id" SERIAL NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "keywords" TEXT,
    "topic" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chatbot_faqs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chatbot_faqs_isPublished_idx" ON "chatbot_faqs"("isPublished");


-- Quyền quản lý trợ lý ảo (câu hỏi thường gặp, cấu hình). ADMIN luôn có toàn quyền.
INSERT INTO "permissions" ("name", "resource", "action", "description") VALUES
  ('READ_CHATBOT', 'CHATBOT', 'READ', 'Xem câu hỏi thường gặp của trợ lý ảo'),
  ('CREATE_CHATBOT', 'CHATBOT', 'CREATE', 'Thêm câu hỏi thường gặp'),
  ('UPDATE_CHATBOT', 'CHATBOT', 'UPDATE', 'Sửa, duyệt câu hỏi thường gặp và cấu hình trợ lý ảo'),
  ('DELETE_CHATBOT', 'CHATBOT', 'DELETE', 'Xóa câu hỏi thường gặp')
ON CONFLICT ("name") DO NOTHING;
