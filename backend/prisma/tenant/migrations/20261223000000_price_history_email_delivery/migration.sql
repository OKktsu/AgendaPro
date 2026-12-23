-- Preço de cada reserva. As existentes recebem o preço atual do serviço, único valor conhecido.
ALTER TABLE "Appointment" ADD COLUMN "priceInCents" INTEGER;
UPDATE "Appointment" AS a SET "priceInCents" = s."priceInCents"
FROM "Service" AS s WHERE s."id" = a."serviceId";
ALTER TABLE "Appointment" ALTER COLUMN "priceInCents" SET NOT NULL;

-- Entrega real de lembretes: SENT = aceito pelo provedor de e-mail.
ALTER TYPE "ReminderStatus" ADD VALUE 'SENT';
ALTER TYPE "ReminderStatus" ADD VALUE 'FAILED';
ALTER TABLE "ReminderOutbox"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "lastError" TEXT;

-- Histórico de alterações.
CREATE TYPE "AuditAction" AS ENUM ('CREATED', 'UPDATED', 'CANCELLED');
CREATE TYPE "AuditEntity" AS ENUM ('APPOINTMENT', 'CUSTOMER', 'SERVICE', 'PROFESSIONAL');
CREATE TABLE "AuditLog" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "actorId" UUID,
  "actorName" TEXT NOT NULL,
  "action" "AuditAction" NOT NULL,
  "entity" "AuditEntity" NOT NULL,
  "entityId" UUID NOT NULL,
  "summary" TEXT NOT NULL,
  "changes" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditLog_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AuditLog_organizationId_createdAt_id_idx" ON "AuditLog"("organizationId", "createdAt", "id");
