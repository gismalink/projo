ALTER TABLE "Workspace" ADD COLUMN "viewerFinancials" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Employee" ADD COLUMN "hiredOn" DATE, ADD COLUMN "leftOn" DATE,
  ADD CONSTRAINT "Employee_employment_dates" CHECK ("leftOn" >= "hiredOn");
CREATE TABLE "ProjectBudgetLimit" (
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "year" INTEGER NOT NULL, "amount" DECIMAL(14,2) NOT NULL CHECK ("amount" >= 0),
  PRIMARY KEY ("projectId", "year")
);
