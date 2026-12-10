# Исправление зависимостей Projo API

План от 3 ноября 2026 года. Ремонт зависимостей выполнен 8 декабря 2026 года для тестового контура.

## Зафиксированное состояние

- Main947ebdb уже имел красные CI и Security Audit до SSO-изменений. [Исходный main CI](https://github.com/gismalink/projo/actions/runs/25332306445), [main audit](https://github.com/gismalink/projo/actions/runs/25332306432).
- [Первый PR audit](https://github.com/gismalink/projo/actions/runs/41530978806):23finding nodes —7moderate/15high/1critical. Это число npm audit nodes, не уникальных CVE. Lock SHA256 и исходные данные сохранены в [baseline/trial receipt](../../audits/2026-11-03-dependency-security-baseline.json).
- Неподготовленный Prisma client ломал обычный CI build (AppRole/Prisma type exports). Исправлено отдельно05ee683: verify-all генерирует client до проверок и запускает реальный SSO routing test. [CI lint/test/build SUCCESS](https://github.com/gismalink/projo/actions/runs/41532135213); [security gate всё ещё FAILURE](https://github.com/gismalink/projo/actions/runs/41532135248).
- Изолированный npm audit fix --package-lock-only --ignore-scripts --omit=dev --workspace=@projo/api, без force:25resolved changes,0мажорных; trial дал15nodes —9moderate/6high/0critical. Он не перенесён в рабочий lock и не выкачен. Оставшиеся high связаны с Nest platform-express/multer и Prisma config/effect/deepmerge-ts; точную достижимость и безопасную совместимость ещё нужно проверить.
- SSO PR1 отдельно проверен настоящими test Passport fixtures: current-user/get-token, public issuer, logout/rejection, Datowave session exchange и cleanup. [SSO PR](https://github.com/gismalink/projo/pull/1). Успех SSO не обходит Security Audit и не разрешает merge/release с красным gate.

## Исправления

- NestJS 11.2.12 и Multer 2.5.0 обслуживают HTTP и multipart. Для чтения, проверки и выгрузки XLSX используется совместимый пакет DevExpress 6.0.0. Минимальная версия Node.js для API — 22.21.1.
- Prisma Client и CLI закреплены на 6.19.3. CLI необходим контейнеру для применения миграций при старте. Его загрузчик конфигурации использует исправленные версии `deepmerge-ts` 8.0.2 и `effect` 3.22.6 через корневые npm overrides. При последующем обновлении Prisma проверить необходимость этих двух закреплений.
- Сборка API выполняется TypeScript, перезапуск при разработке — через Node watch и ts-node. Тесты проекта используют `node:test`. Runtime контейнера устанавливает только производственные зависимости workspace API.
- Команда `npm run audit:api` проверяет также dev-зависимости API и завершается ошибкой при замечании любой степени тяжести. Обновлён общий npm lock-файл.

## Проверки

- На исходном коммите `44b37ab` производственный аудит выявил 27 проблемных узлов. После чистого `npm ci` полный аудит workspace API и отдельный `--omit=dev` показали ноль. [Отчёты и контрольные суммы](../../audits/2026-12-08-api-dependency-repair.json).
- Прошли `npm run check`, генерация клиента Prisma, применение миграций на пустой PostgreSQL 16, запуск API в режиме разработки, 17 HTTP-сценариев без пропусков и двусторонний обмен XLSX на шаблоне РП.
- Процедура тестовой выкладки сверяет SHA в готовности API и клиентском `version.json`. Для проверки установленного дерева в `projo-api-test` выполнить `npm audit -w @projo/api --omit=dev` и `npm ls -w @projo/api --omit=dev`. Порядок выкладки и smoke описан в [release runbook](../../release-runbook.md).
