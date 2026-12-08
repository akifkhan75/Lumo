-- CreateEnum
CREATE TYPE "HazardModeration" AS ENUM ('VISIBLE', 'HIDDEN');

-- AlterTable
ALTER TABLE "HazardReport" ADD COLUMN     "moderation" "HazardModeration" NOT NULL DEFAULT 'VISIBLE';

-- CreateTable
CREATE TABLE "HazardFlag" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HazardFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HazardFlag_userId_idx" ON "HazardFlag"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "HazardFlag_reportId_userId_key" ON "HazardFlag"("reportId", "userId");

-- CreateIndex
CREATE INDEX "HazardReport_moderation_idx" ON "HazardReport"("moderation");

-- AddForeignKey
ALTER TABLE "HazardFlag" ADD CONSTRAINT "HazardFlag_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "HazardReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HazardFlag" ADD CONSTRAINT "HazardFlag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

