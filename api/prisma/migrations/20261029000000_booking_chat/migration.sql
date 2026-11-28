BEGIN;
-- CreateTable
CREATE TABLE "chat_conversations" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "last_sequence" INTEGER NOT NULL DEFAULT 0,
    "customer_read_sequence" INTEGER NOT NULL DEFAULT 0,
    "branch_read_sequence" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "from_branch" BOOLEAN NOT NULL,
    "sequence" INTEGER NOT NULL,
    "client_message_id" UUID NOT NULL,
    "body" TEXT,
    "booking_id" UUID,
    "attachment_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_attachments" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "uploader_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chat_conversations_branch_id_last_message_at_idx" ON "chat_conversations"("branch_id", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "chat_conversations_customer_id_branch_id_key" ON "chat_conversations"("customer_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_messages_attachment_id_key" ON "chat_messages"("attachment_id");

-- CreateIndex
CREATE INDEX "chat_messages_sender_id_idx" ON "chat_messages"("sender_id");

-- CreateIndex
CREATE INDEX "chat_messages_booking_id_idx" ON "chat_messages"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_messages_conversation_id_sequence_key" ON "chat_messages"("conversation_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "chat_messages_conversation_id_sender_id_client_message_id_key" ON "chat_messages"("conversation_id", "sender_id", "client_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_attachments_storage_key_key" ON "chat_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "chat_attachments_conversation_id_idx" ON "chat_attachments"("conversation_id");

-- CreateIndex
CREATE INDEX "chat_attachments_uploader_id_idx" ON "chat_attachments"("uploader_id");

-- AddForeignKey
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "chat_attachments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE chat_conversations ADD CONSTRAINT chat_read_bounds CHECK (
 last_sequence>=0 AND customer_read_sequence BETWEEN 0 AND last_sequence AND branch_read_sequence BETWEEN 0 AND last_sequence);
ALTER TABLE chat_messages ADD CONSTRAINT chat_message_shape CHECK (
 sequence>0 AND (body IS NULL OR (length(btrim(body))>0 AND length(body)<=4000)) AND (body IS NOT NULL OR booking_id IS NOT NULL OR attachment_id IS NOT NULL));
ALTER TABLE chat_attachments ADD CONSTRAINT chat_image_shape CHECK (
 size_bytes BETWEEN 1 AND 8388608 AND mime_type IN ('image/png','image/jpeg','image/webp') AND sha256 ~ '^[a-f0-9]{64}$' AND storage_key ~ '^[a-f0-9-]{36}[.]bin$');

CREATE FUNCTION chat_message_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c chat_conversations%ROWTYPE; b bookings%ROWTYPE; a chat_attachments%ROWTYPE; customer_user uuid; target_business uuid;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Chat messages are append-only' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM chat_conversations WHERE id=NEW.conversation_id FOR UPDATE;
 SELECT user_id INTO customer_user FROM customer_profiles WHERE id=c.customer_id;
 SELECT branches.business_id INTO target_business FROM branches WHERE id=c.branch_id;
 IF NEW.sequence<>c.last_sequence+1 THEN RAISE EXCEPTION 'Invalid message sequence' USING ERRCODE='23514'; END IF;
 IF NOT NEW.from_branch AND NEW.sender_id IS DISTINCT FROM customer_user THEN RAISE EXCEPTION 'Invalid customer sender' USING ERRCODE='23514'; END IF;
 IF NEW.from_branch AND NOT EXISTS (
  SELECT 1 FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=NEW.sender_id AND g.business_id=target_business
  AND (g.expires_at IS NULL OR g.expires_at>now()) AND (
   (r.code='RECEPTIONIST' AND g.branch_id=c.branch_id) OR
   (r.code='BUSINESS_OWNER' AND g.branch_id IS NULL AND EXISTS (SELECT 1 FROM businesses x JOIN business_owner_profiles o ON o.id=x.owner_id WHERE x.id=target_business AND o.user_id=NEW.sender_id AND o.deleted_at IS NULL))))
 THEN RAISE EXCEPTION 'Invalid branch sender' USING ERRCODE='23514'; END IF;
 IF NEW.booking_id IS NOT NULL THEN
  SELECT * INTO b FROM bookings WHERE id=NEW.booking_id;
  IF ROW(b.customer_id,b.branch_id) IS DISTINCT FROM ROW(c.customer_id,c.branch_id) THEN RAISE EXCEPTION 'Unrelated booking' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.attachment_id IS NOT NULL THEN
  SELECT * INTO a FROM chat_attachments WHERE id=NEW.attachment_id FOR SHARE;
  IF ROW(a.conversation_id,a.uploader_id) IS DISTINCT FROM ROW(c.id,NEW.sender_id) THEN RAISE EXCEPTION 'Unrelated attachment' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER chat_message_guard BEFORE INSERT OR UPDATE OR DELETE ON chat_messages FOR EACH ROW EXECUTE FUNCTION chat_message_guard();
CREATE FUNCTION chat_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='chat_conversations' THEN
  IF ROW(NEW.id,NEW.customer_id,NEW.branch_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.customer_id,OLD.branch_id,OLD.created_at)
   OR NEW.customer_read_sequence<OLD.customer_read_sequence OR NEW.branch_read_sequence<OLD.branch_read_sequence OR NEW.last_sequence<OLD.last_sequence
  THEN RAISE EXCEPTION 'Chat identity and read positions are immutable/monotonic' USING ERRCODE='23514'; END IF;
 ELSE
  RAISE EXCEPTION 'Chat attachment identity is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER chat_conversation_identity BEFORE UPDATE ON chat_conversations FOR EACH ROW EXECUTE FUNCTION chat_identity_guard();
CREATE TRIGGER chat_attachment_identity BEFORE UPDATE ON chat_attachments FOR EACH ROW EXECUTE FUNCTION chat_identity_guard();
CREATE FUNCTION chat_sequence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE conversation uuid; expected integer; actual integer;
BEGIN
 IF TG_TABLE_NAME='chat_messages' THEN conversation:=NEW.conversation_id; ELSE conversation:=NEW.id; END IF;
 SELECT last_sequence INTO expected FROM chat_conversations WHERE id=conversation;
 SELECT coalesce(max(sequence),0) INTO actual FROM chat_messages WHERE conversation_id=conversation;
 IF expected IS DISTINCT FROM actual THEN RAISE EXCEPTION 'Chat aggregate sequence mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER chat_message_sequence AFTER INSERT ON chat_messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chat_sequence_guard();
CREATE CONSTRAINT TRIGGER chat_conversation_sequence AFTER INSERT OR UPDATE ON chat_conversations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION chat_sequence_guard();
COMMIT;
