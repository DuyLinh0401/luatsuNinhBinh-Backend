-- CreateTable
CREATE TABLE "cloudinary_usage_snapshots" (
    "id" SERIAL NOT NULL,
    "plan" TEXT,
    "usageDate" TIMESTAMP(3),
    "storageUsage" DOUBLE PRECISION,
    "storageLimit" DOUBLE PRECISION,
    "storageCredits" DOUBLE PRECISION,
    "bandwidthUsage" DOUBLE PRECISION,
    "bandwidthLimit" DOUBLE PRECISION,
    "bandwidthCredits" DOUBLE PRECISION,
    "transformationsUsage" DOUBLE PRECISION,
    "transformationsLimit" DOUBLE PRECISION,
    "transformationsCredits" DOUBLE PRECISION,
    "creditsUsage" DOUBLE PRECISION,
    "creditsLimit" DOUBLE PRECISION,
    "resourcesCount" INTEGER,
    "derivedResourcesCount" INTEGER,
    "imageCount" INTEGER,
    "videoCount" INTEGER,
    "rawCount" INTEGER,
    "imageBytes" DOUBLE PRECISION,
    "videoBytes" DOUBLE PRECISION,
    "rawBytes" DOUBLE PRECISION,
    "resourceBytesComplete" BOOLEAN,
    "raw" JSONB,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "syncedById" INTEGER,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cloudinary_usage_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cloudinary_usage_snapshots_syncedAt_idx" ON "cloudinary_usage_snapshots"("syncedAt");

