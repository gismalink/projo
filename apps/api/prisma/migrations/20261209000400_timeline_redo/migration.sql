ALTER TABLE "PlanChange" ADD COLUMN "redoOrder" INTEGER, ADD COLUMN "replaySnapshot" JSONB;
CREATE INDEX "PlanChange_workspaceId_actorUserId_redoOrder_idx"
  ON "PlanChange" ("workspaceId", "actorUserId", "redoOrder");
CREATE SEQUENCE projo_redo_order;
CREATE TABLE "PlanRestore" (
  version INTEGER PRIMARY KEY,
  original INTEGER NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"(id) ON DELETE CASCADE
);
CREATE INDEX "PlanRestore_workspaceId_idx" ON "PlanRestore" ("workspaceId");
