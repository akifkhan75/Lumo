-- CreateEnum
CREATE TYPE "ProfileField" AS ENUM ('bloodType', 'allergies');

-- CreateTable
CREATE TABLE "ProfileShare" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "field" "ProfileField" NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ProfileShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileAccess" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "fields" TEXT[],
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncidentResponder" (
    "incidentId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "respondedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "IncidentResponder_pkey" PRIMARY KEY ("incidentId","contactId")
);

-- CreateIndex
CREATE INDEX "ProfileShare_userId_contactId_idx" ON "ProfileShare"("userId", "contactId");

-- CreateIndex
CREATE INDEX "ProfileAccess_ownerId_at_idx" ON "ProfileAccess"("ownerId", "at");

-- AddForeignKey
ALTER TABLE "ProfileShare" ADD CONSTRAINT "ProfileShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileAccess" ADD CONSTRAINT "ProfileAccess_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The access log is evidence for the owner of who read their health data: it is append-only, like the other ledgers. `prisma migrate diff`
-- does not see triggers, so this is written by hand. Account erasure deletes through the same procedure as the others (lumo.erasure).
CREATE TRIGGER "ProfileAccess_append_only" BEFORE UPDATE OR DELETE ON "ProfileAccess"
  FOR EACH ROW EXECUTE FUNCTION lumo_forbid_history_mutation();
CREATE TRIGGER "ProfileAccess_no_truncate" BEFORE TRUNCATE ON "ProfileAccess"
  FOR EACH STATEMENT EXECUTE FUNCTION lumo_forbid_history_truncate();
