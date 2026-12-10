CREATE TABLE "PlanChange" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorUserId" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "details" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlanChange_workspaceId_createdAt_idx" ON "PlanChange" ("workspaceId", "createdAt");

-- Existing curve rows originally stored a continuous integral. For a segment
-- of n days, the sum on days 1..n is n*a + (b-a)*(n+1)/2.
WITH points AS (
  SELECT a.id, (p.value->>'date')::timestamptz AT TIME ZONE 'UTC' AS t,
         LEAST(100, GREATEST(0, (p.value->>'value')::numeric)) AS v, p.ordinality AS pos
  FROM "ProjectAssignment" a
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a."loadProfile"->'points') = 'array'
    THEN a."loadProfile"->'points' ELSE '[]'::jsonb END) WITH ORDINALITY AS p
  WHERE a."loadProfile"->>'mode' = 'curve'
), segments AS (
  SELECT *, t::date - lag(t::date) OVER w AS days, lag(v) OVER w AS prev,
         first_value(v) OVER w AS first, row_number() OVER (PARTITION BY id ORDER BY t DESC, pos DESC) AS last_rank,
         first_value(v) OVER (PARTITION BY id,t::date ORDER BY t,pos) AS first_on_day
  FROM points WINDOW w AS (PARTITION BY id ORDER BY t,pos)
), means AS (
  SELECT id, round((max(first) + sum(CASE WHEN days > 0 THEN days*prev + (v-prev)*(days+1)/2 ELSE 0 END)
    + CASE WHEN sum(days) > 0 THEN max(CASE WHEN last_rank=1 THEN v-first_on_day END) ELSE 0 END)
    / (1 + sum(days)), 2) AS mean
  FROM segments GROUP BY id HAVING count(*) >= 2
)
UPDATE "ProjectAssignment" a SET "allocationPercent" = means.mean
FROM means WHERE a.id = means.id AND a."allocationPercent" <> means.mean;
