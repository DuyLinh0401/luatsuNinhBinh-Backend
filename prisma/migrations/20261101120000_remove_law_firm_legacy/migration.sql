-- DropForeignKey
ALTER TABLE "articles" DROP CONSTRAINT "articles_authorId_fkey";

-- DropForeignKey
ALTER TABLE "contact_order_history" DROP CONSTRAINT "contact_order_history_contactOrderId_fkey";

-- DropForeignKey
ALTER TABLE "contact_order_history" DROP CONSTRAINT "contact_order_history_userId_fkey";

-- DropForeignKey
ALTER TABLE "contact_orders" DROP CONSTRAINT "contact_orders_assignedTo_fkey";

-- DropForeignKey
ALTER TABLE "contact_orders" DROP CONSTRAINT "contact_orders_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "lawyer_cases" DROP CONSTRAINT "lawyer_cases_lawyerId_fkey";

-- DropForeignKey
ALTER TABLE "news" DROP CONSTRAINT "news_authorId_fkey";

-- DropForeignKey
ALTER TABLE "news" DROP CONSTRAINT "news_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_parentId_fkey";

-- DropTable
DROP TABLE "articles";

-- DropTable
DROP TABLE "contact_order_history";

-- DropTable
DROP TABLE "contact_orders";

-- DropTable
DROP TABLE "lawyer_cases";

-- DropTable
DROP TABLE "news";

-- DropTable
DROP TABLE "news_categories";

-- DropTable
DROP TABLE "service_categories";

-- DropTable
DROP TABLE "services";

-- DropEnum
DROP TYPE "ContactOrderStatus";

-- DropEnum
DROP TYPE "NewsType";

-- DropEnum
DROP TYPE "ServiceType";


-- Quyền của các chức năng công ty luật đã gỡ (dữ liệu đã sao lưu ở prisma/backups/)
DELETE FROM "role_permissions" WHERE "permissionId" IN (
  SELECT "id" FROM "permissions" WHERE "resource" IN ('ARTICLE', 'NEWS', 'SERVICE', 'CONTACT_ORDER', 'NEWS_CATEGORY', 'SERVICE_CATEGORY')
);
DELETE FROM "permissions" WHERE "resource" IN ('ARTICLE', 'NEWS', 'SERVICE', 'CONTACT_ORDER', 'NEWS_CATEGORY', 'SERVICE_CATEGORY');
