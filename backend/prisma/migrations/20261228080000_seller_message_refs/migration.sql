-- One seller message can be split into several provider messages.
ALTER TABLE "ChatMessage" ADD COLUMN "providerMessageIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
-- Indexed membership checks also protect replies after a shared bot changes shops.
CREATE INDEX "ChatMessage_providerMessageIds_idx" ON "ChatMessage" USING GIN ("providerMessageIds");
