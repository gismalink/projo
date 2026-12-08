ALTER TABLE "CostRate" ADD COLUMN "amountPerMonth" DECIMAL(14,2);
ALTER TABLE "Skill" ADD COLUMN "companyId" TEXT REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
DROP INDEX "Skill_name_key";
CREATE UNIQUE INDEX "Skill_companyId_name_key" ON "Skill" ("companyId", "name");
CREATE UNIQUE INDEX "Skill_global_name_key" ON "Skill" ("name") WHERE "companyId" IS NULL;
CREATE TABLE "ImportReceipt" (
  "key" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "result" JSONB NOT NULL
);
CREATE UNIQUE INDEX "CostRate_monthly_effective_key"
  ON "CostRate" ("workspaceId", "employeeId", "validFrom") WHERE "amountPerMonth" IS NOT NULL;
