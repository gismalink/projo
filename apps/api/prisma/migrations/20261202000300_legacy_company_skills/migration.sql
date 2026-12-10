-- A legacy skill had no owner. An employee assignment identifies the company.
-- Preserve unassigned custom entries for the companies that shared the old catalog.
WITH custom AS (
  SELECT * FROM "Skill" WHERE "companyId" IS NULL AND name NOT IN
    ('C#', 'Unity', 'UI Design', 'UX Research', 'Node.js', 'SQL', 'QA Automation', 'Product Analytics', '3D Modeling')
), owners AS (
  SELECT DISTINCT es."skillId", w."companyId"
  FROM "EmployeeSkill" es JOIN "Employee" e ON e.id = es."employeeId"
  JOIN "Workspace" w ON w.id = e."workspaceId" WHERE w."companyId" IS NOT NULL
), targets AS (
  SELECT s.id, o."companyId" FROM custom s JOIN owners o ON o."skillId" = s.id
  UNION ALL
  SELECT s.id, c.id FROM custom s CROSS JOIN "Company" c
  WHERE NOT EXISTS (SELECT 1 FROM owners o WHERE o."skillId" = s.id)
)
INSERT INTO "Skill" (id, name, description, "createdAt", "updatedAt", "companyId")
SELECT gen_random_uuid()::text, s.name, s.description, s."createdAt", s."updatedAt", t."companyId"
FROM targets t JOIN custom s ON s.id = t.id
ON CONFLICT ("companyId", name) DO NOTHING;

UPDATE "EmployeeSkill" es SET "skillId" = scoped.id
FROM "Employee" e JOIN "Workspace" w ON w.id = e."workspaceId"
JOIN "Skill" scoped ON scoped."companyId" = w."companyId"
JOIN "Skill" legacy ON legacy.name = scoped.name AND legacy."companyId" IS NULL
WHERE es."employeeId" = e.id AND es."skillId" = legacy.id;
