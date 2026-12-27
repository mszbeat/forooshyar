-- orders_v2 added ReceiptVerdict but left the original OrderStatus unchanged.
-- Some installations already have the new values from db push.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'RECEIPT_RECEIVED' BEFORE 'PAID';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'NEEDS_REVIEW' BEFORE 'PAID';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PREPARING' BEFORE 'SHIPPED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TABLE "TelegramConversation" ADD COLUMN IF NOT EXISTS "receiptOrderId" UUID;
