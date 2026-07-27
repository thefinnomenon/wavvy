-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "submittedTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
