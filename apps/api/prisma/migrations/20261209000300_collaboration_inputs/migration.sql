-- Changes to shared employees affect the load and workbook preview of every company plan.
CREATE FUNCTION projo_company_input() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_id text := COALESCE(NEW."workspaceId", OLD."workspaceId");
BEGIN
  UPDATE "Workspace" SET "planRevision" = "planRevision" + 1
    WHERE id = source_id OR "companyId" = (SELECT "companyId" FROM "Workspace" WHERE id = source_id);
  RETURN NULL;
END $$;
CREATE TRIGGER changed_employee AFTER INSERT OR UPDATE OR DELETE ON "Employee" FOR EACH ROW EXECUTE FUNCTION projo_company_input();
CREATE TRIGGER changed_salary AFTER INSERT OR UPDATE OR DELETE ON "CostRate" FOR EACH ROW EXECUTE FUNCTION projo_company_input();
CREATE TRIGGER changed_vacation AFTER INSERT OR UPDATE OR DELETE ON "Vacation" FOR EACH ROW EXECUTE FUNCTION projo_company_input();
