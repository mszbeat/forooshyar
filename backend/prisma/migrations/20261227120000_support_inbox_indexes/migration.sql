-- Default inbox and unread feeds use ORDER BY updatedAt DESC LIMIT 20/50.
CREATE INDEX "SupportTicket_updatedAt_idx" ON "SupportTicket"("updatedAt");
CREATE INDEX "SupportTicket_adminUnread_updatedAt_idx" ON "SupportTicket"("adminUnread", "updatedAt");
CREATE INDEX "SupportTicket_ownerId_userUnread_updatedAt_idx" ON "SupportTicket"("ownerId", "userUnread", "updatedAt");
