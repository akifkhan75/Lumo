-- CreateTable
CREATE TABLE "SafetyPlace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "tier" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyPlace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SafetyPlace_latitude_longitude_idx" ON "SafetyPlace"("latitude", "longitude");
