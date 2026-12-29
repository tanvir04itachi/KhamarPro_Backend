-- B17: uploaded files (DatabaseSchema §19; FR-SYN-06, NFR-SEC-09) and photos of deaths (FR-DLY-02).

-- CreateEnum
CREATE TYPE "media_purpose" AS ENUM ('MORTALITY', 'SYMPTOM', 'RECEIPT', 'CONSENT', 'LOSS', 'PREPARATION', 'AVATAR');

-- CreateEnum
CREATE TYPE "media_status" AS ENUM ('UPLOADING', 'READY', 'REJECTED');

-- AlterTable
ALTER TABLE "mortality_detail" ADD COLUMN "media_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "media" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "purpose" "media_purpose" NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storage_key" TEXT,
    "thumb_key" TEXT,
    "status" "media_status" NOT NULL DEFAULT 'UPLOADING',
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_upload" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "chunk_size" INTEGER NOT NULL,
    "total_chunks" INTEGER NOT NULL,
    "received" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "media_upload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_tenant_id_id_key" ON "media"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "media_upload_expires_at_idx" ON "media_upload"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "media_upload_tenant_id_media_id_key" ON "media_upload"("tenant_id", "media_id");

-- CreateIndex
CREATE INDEX "mortality_detail_media_ids_idx" ON "mortality_detail" USING GIN ("media_ids");

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_upload" ADD CONSTRAINT "media_upload_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_upload" ADD CONSTRAINT "media_upload_tenant_id_media_id_fkey" FOREIGN KEY ("tenant_id", "media_id") REFERENCES "media"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "media" ADD CONSTRAINT "media_file_check" CHECK (size_bytes > 0 AND sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE "media" ADD CONSTRAINT "media_stored_check" CHECK (
  (status = 'READY') = (storage_key IS NOT NULL) AND (thumb_key IS NULL OR storage_key IS NOT NULL));
ALTER TABLE "media_upload" ADD CONSTRAINT "media_upload_chunks_check" CHECK (
  chunk_size > 0 AND total_chunks > 0 AND received IS NOT NULL
  AND 0 <= ALL (received) AND total_chunks > ALL (received));
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_media_check" CHECK (media_ids IS NOT NULL);

-- Row-level security: tenant-isolated per command, no DELETE policy.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['media', 'media_upload'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
