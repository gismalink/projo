# Release Runbook (test/prod)

Актуализация 2 декабря 2026 года

## Оперативное правило (для команд в чате)
- Деплой делается **на сервере по SSH**, repo лежит в `~/srv/projo`.
- `test` деплоим из **feature-ветки** (`origin/feature/<name>`); `prod` — только из `origin/main` после merge и smoke в `test`.
- Test (пример):
   - `ssh mac-mini 'cd ~/srv/projo && ./scripts/examples/deploy-test-from-ref.sh origin/feature/<name> ~/srv/projo'`
- Prod (пример):
   - `ssh mac-mini 'cd ~/srv/projo && ./scripts/examples/deploy-prod-from-ref.sh origin/main ~/srv/projo'`

Скрипты требуют чистую серверную копию и утилиту `jq`. При сборке передают полный Git SHA через `BUILD_VERSION` и перед записью маркера сверяют этот SHA в `/version.json` и `/api/health/ready`. Production-скрипт проверяет, что коммит входит в опубликованную основную ветку origin. При rollback эта проверка также обязательна.

## 1) Модель окружений
- `dev` — локально на машине разработчика, без внешней публикации.
- `test` — публичный стенд для проверки релизного кандидата.
- `prod` — публичный боевой контур.
- Внешний reverse proxy для `test/prod` вынесен в отдельный `edge` stack; `projo` compose управляет только app+db сервисами.

## 2) Environment matrix
| Параметр | dev | test | prod |
|---|---|---|---|
| Web URL | `http://localhost:5173` | `https://test.projo.gismalink.art` | `https://projo.gismalink.art` |
| API URL | `http://localhost:4000/api` | `https://test.projo.gismalink.art/api` | `https://projo.gismalink.art/api` |
| DB | локальная (`localhost:5432`) | отдельная БД `projo_test` | отдельная БД `projo_prod` |
| API env template | `apps/api/.env.example` | `apps/api/.env.test.example` | `apps/api/.env.prod.example` |
| Web env template | `apps/web/.env.example` | `apps/web/.env.test.example` | `apps/web/.env.prod.example` |
| Секреты | локальные dev | отдельные test-secrets | отдельные prod-secrets |

## 3) Release flow
1. Разработка в `dev` (локально).
2. Создание feature-ветки `feature/<name>` и публикация ветки.
3. Проверка CI (`check`, `Audit API dependencies`).
4. Deploy feature-ветки на `test`.
   - Примечание: для быстрых итераций (без выката в `prod`) допустимо не обновлять `test`, если поведение полностью проверено локально.
5. Проверка на `test`:
   - `npm run check`,
   - `SMOKE_API=1 npm run check`,
   - ручной smoke критических сценариев.

Минимальный ручной smoke (SSO, test/prod):
- Открыть web (`test.projo...` / `projo...`) и выполнить вход через SSO (Google/Yandex).
- Убедиться, что загружается Timeline и нет 401 на запросах.
- (Опционально) проверить `GET /api/auth/me` и `GET /api/auth/projects` через UI.
- Выполнить logout и убедиться, что происходит редирект на central auth logout.

Примечание по web build:
- В `test/prod` web собирается как Vite bundle; `VITE_*` переменные должны попасть в `vite build`.
- Для окружений на сервере используем `VITE_API_URL=/api` (в bundle), чтобы не получить `localhost:4000/api`.
6. Promote того же релизного коммита на `prod`.

## 3.1) Пошагово: dev -> test -> prod

### Шаг A. Подготовка релиз-кандидата (локально)
1. Создать feature-ветку от `main` и внести изменения.
2. Выполнить проверки:
   - `npm run check`
   - `npm run audit:api`
3. Открыть PR в `main` (merge делаем после успешного smoke в `test`).

### Шаг B. Deploy на test (сервер, из feature-ветки)
1. Использовать deploy-скрипт:
   - `./scripts/examples/deploy-test-from-ref.sh origin/feature/<name> ~/srv/projo`
2. Проверить test:
   - `curl -fsS https://test.projo.gismalink.art/api/health`
   - `curl -I https://test.projo.gismalink.art`
   - ручной smoke ключевых сценариев.

### Шаг C. Merge и фиксация SHA для prod
1. После green smoke в `test` сделать merge feature -> `main`.
2. Получить SHA релиза:
   - `git fetch origin`
   - `git log origin/main -1 --oneline`
3. (Опционально) поставить тег релиз-кандидата:
   - `git tag -a rc-YYYYMMDD-HHMM <sha> -m "release candidate"`
   - `git push origin rc-YYYYMMDD-HHMM`

### Шаг C.1. Pre-prod checklist (обязательный)
Перед promote на `prod` должны быть выполнены и зафиксированы все пункты:

1. **Backup БД (`prod`)**
   - Рекомендованный формат: `sql.gz` (plain dump + gzip).
   - Команда (на сервере):
     - `ssh mac-mini 'cd ~/srv/projo && mkdir -p backups/prod && TS=$(date -u +%Y%m%dT%H%M%SZ) && OUT="backups/prod/projo_prod_${TS}.sql.gz" && docker exec projo-db-prod sh -lc '\''pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"'\'' | gzip -9 > "$OUT" && gzip -t "$OUT" && ls -lh "$OUT"'`
   - Зафиксировать артефакт: timestamp + путь/имя файла backup + размер файла.

2. **Green test-smoke**
   - Выполнить: `ssh mac-mini 'cd ~/srv/edge && ./scripts/test-smoke.sh --local test'`
   - Результат должен завершиться `== smoke: OK ==`.
   - Зафиксировать timestamp прогона и релизный SHA (например, из `~/srv/projo/.deploy/last-deploy-test.env`).

3. **Подтвержденный changelog**
   - Подготовить краткий список изменений релиза (что вошло, риски, rollback).
   - Убедиться, что changelog согласован перед `prod`.

4. **Мониторинг после выката (`prod`)**
   - После promote проверить:
     - `curl -fsS https://projo.gismalink.art/api/health`
     - `curl -I https://projo.gismalink.art`
   - Просмотреть логи целевых контейнеров и отсутствие критичных ошибок в первые минуты после выката.

### Шаг D.1. Post-deploy monitoring window (`prod`, 15 минут)
Сразу после выката в `prod` выполняем короткое окно наблюдения:

1. **T+0..2 мин — базовый health**
   - `curl -fsS https://projo.gismalink.art/api/health`
   - `curl -I https://projo.gismalink.art`

2. **T+2..10 мин — контейнеры и логи**
   - `ssh mac-mini 'cd ~/srv/projo && docker compose -f infra/docker-compose.host.yml --profile prod ps'`
   - `ssh mac-mini 'docker logs --tail=200 projo-api-prod | tail -n 120'`
   - `ssh mac-mini 'docker logs --tail=200 projo-web-prod | tail -n 120'`

3. **T+10..15 мин — итоговая фиксация**
   - Убедиться, что нет ростa `5xx`, crash-loop, повторяющихся критичных ошибок в логах.
   - Зафиксировать результат мониторинга: timestamp, SHA и статус (`pass`/`needs-investigation`).

Если выявлена деградация:
- немедленно остановить rollout-активности,
- выполнить rollback по разделу `Rollback procedure`,
- повторно проверить health + smoke.

### Упрощённый сценарий (одной SSH-командой)
- Для обновления `test` конкретной feature-веткой:
   - `ssh mac-mini 'cd ~/srv/projo && ./scripts/examples/deploy-test-from-ref.sh origin/feature/<name> ~/srv/projo'`

### Шаг D. Promote на prod (из main, тот же SHA)
1. Promote только из `origin/main` после smoke в `test`:
   - `./scripts/examples/deploy-prod-from-ref.sh origin/main ~/srv/projo`
3. Проверить prod:
   - `curl -fsS https://projo.gismalink.art/api/health`
   - `curl -I https://projo.gismalink.art`
4. Если есть проблема — rollback на предыдущий стабильный SHA и повтор `up -d --force-recreate` только для затронутого окружения.

## 4) Rollback procedure
### 4.1 App rollback
1. Определить последний стабильный commit/tag.
2. Переключить deployment на стабильную ревизию.
3. Проверить `/api/health` и критический user-flow.

### 4.2 DB rollback
1. Перед rollout всегда делать backup БД (`test` и `prod` отдельно).
2. Если миграция критично ломает работу:
   - остановить rollout,
   - восстановить БД из backup,
   - откатить приложение к совместимой ревизии.
3. После восстановления выполнить smoke-проверки.

## 5) Инварианты
- `dev` не публикуется наружу.
- `test` и `prod` используют разные БД, секреты и env-файлы.
- Прямые изменения в `prod` без прохождения `test` не допускаются.
- `prod` выкатывается только тем же SHA, который успешно прошёл `test`.

## 6) Базовая наблюдаемость (операционный baseline)

### 6.1 Access/Error logs
- Быстрый снимок логов API/Web:
   - `ssh mac-mini 'docker logs --tail=200 projo-api-prod | tail -n 120'`
   - `ssh mac-mini 'docker logs --tail=200 projo-web-prod | tail -n 120'`

### 6.2 Uptime / 5xx / latency snapshot
- На сервере:
   - `cd ~/srv/projo && ./scripts/examples/observability-snapshot.sh prod`
- Для test:
   - `cd ~/srv/projo && ./scripts/examples/observability-snapshot.sh test`

Скрипт проверяет:
- 5 health probe (`/api/health`) и долю успешных ответов,
- p95 latency для health,
- ответ web (`HEAD`),
- статус контейнеров и хвост логов.

### 6.3 Alert criteria (операционные)
- ALERT, если не все health-probe успешны.
- ALERT, если p95 latency health > `1.50s` (не-load baseline).
- ALERT, если контейнеры не в `Up` или видны повторяющиеся критичные ошибки в tail логов.
