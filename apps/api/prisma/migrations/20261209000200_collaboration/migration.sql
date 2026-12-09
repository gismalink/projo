ALTER TABLE "Workspace" ADD COLUMN "planRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Project" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ProjectAssignment" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PlanChange" ADD COLUMN "undone" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "PlanTab" (
  "workspaceId" TEXT NOT NULL, "userId" TEXT NOT NULL, "tabId" TEXT NOT NULL,
  "expires" TIMESTAMP(3) NOT NULL, "target" TEXT, "editingUntil" TIMESTAMP(3),
  PRIMARY KEY ("workspaceId","userId","tabId"),
  FOREIGN KEY ("workspaceId","userId") REFERENCES "WorkspaceMember"("workspaceId","userId") ON DELETE CASCADE
);
CREATE INDEX "PlanTab_expires_idx" ON "PlanTab" ("expires");

-- Never reuse an entity version, even if undo restores a deleted row.
CREATE SEQUENCE projo_edit_version START 2;
CREATE FUNCTION projo_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := nextval('projo_edit_version');
  RETURN NEW;
END $$;
CREATE TRIGGER project_version BEFORE INSERT OR UPDATE ON "Project" FOR EACH ROW EXECUTE FUNCTION projo_version();
CREATE TRIGGER assignment_version BEFORE INSERT OR UPDATE ON "ProjectAssignment" FOR EACH ROW EXECUTE FUNCTION projo_version();

-- A move or deletion of the whole project depends on its children as well.
CREATE FUNCTION projo_child_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    UPDATE "Project" SET version = version WHERE id = OLD."projectId";
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW."projectId" <> OLD."projectId") THEN
    UPDATE "Project" SET version = version WHERE id = NEW."projectId";
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER changed_assignment AFTER INSERT OR UPDATE OR DELETE ON "ProjectAssignment" FOR EACH ROW EXECUTE FUNCTION projo_child_change();
CREATE TRIGGER changed_member AFTER INSERT OR UPDATE OR DELETE ON "ProjectMember" FOR EACH ROW EXECUTE FUNCTION projo_child_change();
CREATE TRIGGER changed_limit AFTER INSERT OR UPDATE OR DELETE ON "ProjectBudgetLimit" FOR EACH ROW EXECUTE FUNCTION projo_child_change();

CREATE FUNCTION projo_plan_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Workspace" SET "planRevision" = "planRevision" + 1
    WHERE id = COALESCE(NEW."workspaceId", OLD."workspaceId");
  RETURN NULL;
END $$;
CREATE TRIGGER changed_project AFTER INSERT OR UPDATE OR DELETE ON "Project" FOR EACH ROW EXECUTE FUNCTION projo_plan_change();
