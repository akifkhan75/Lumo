-- AlterTable
ALTER TABLE "SafetySession" ADD COLUMN     "lastBatteryPct" INTEGER,
ADD COLUMN     "lastFixAt" TIMESTAMP(3),
ADD COLUMN     "lastHeardAt" TIMESTAMP(3),
ADD COLUMN     "quietAdvancedAt" TIMESTAMP(3);
