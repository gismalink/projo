CREATE TABLE "WorkspaceInvitation" (
    "digest" CHAR(64) PRIMARY KEY,
    "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "role" "AppRole" NOT NULL CHECK ("role" IN ('EDITOR', 'VIEWER')),
    "expiresAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "WorkspaceInvitation_workspaceId_expiresAt_idx"
    ON "WorkspaceInvitation"("workspaceId", "expiresAt");
