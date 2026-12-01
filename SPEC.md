# Исправление дефектов после code review
## Goal
Исправить все обязательные дефекты W1–W8 в local-first Habit Tracker: обеспечить полный и атомарный backup/import, достоверный результат grid/reminder mutations, строгую календарную валидацию, атомарность reminder tap и check-in, линейную группировку check-ins для XP и реальные XP-тесты без fallback. Сохранить текущие публичные бизнес-правила и формулы XP, не менять схему SQLite без доказанной необходимости и завершить работу полным test/type/lint/build прогоном.

## Non-goals
- Не менять интерфейс и поведение, не относящиеся к найденным дефектам.
- Не добавлять cloud service, тяжёлые зависимости или `@dnd-kit/sortable`.
- Не менять формулу XP, правила streak/schedule, допустимость будущих дат либо local-first модель.
- Не выполнять миграцию БД, если решение возможно в текущей схеме.
- Не закрывать в этой фазе все A1–A8: см. «Later» для отложенных пунктов.
- Не выполнять destructive git-команды и не перезаписывать пользовательские изменения.

## Decisions
Выбран вариант 1: backup JSON повышается с version 1 до version 2; импорт принимает v1 и v2. У v1 отсутствующие `category`/`tags` получают безопасные значения `null`/`[]`, а отсутствующие координаты распределяются детерминированно по свободным ячейкам без коллизий; у v2 полный набор полей обязателен. Координаты, присутствующие в файле, должны быть целыми допустимыми grid-координатами и уникальными; некорректные или конфликтующие значения отклоняются до транзакции, без изменения БД. Для legacy v1 с отсутствующими координатами сначала резервируются допустимые уникальные заданные координаты, недостающие распределяются через существующую grid-логику в стабильном порядке привычек.

Цитата ограничения пользователя: «Работа должна выполняться в TDD-режиме: 1. Сначала написать или расширить failing tests. 2. Убедиться, что тесты падают по ожидаемой причине. 3. Реализовать исправление…»; «Не менять DB schema, если проблему можно решить на уровне query/action/backup format»; «Все операции импорта и связанных мутаций должны быть атомарными.»

В backup v2 включить `user_preferences` (A1), включая typed `language`; импорт/экспорт этих строк является частью той же операции. Экспорт должен формировать согласованный snapshot чтением всех backup-таблиц внутри одной синхронной read transaction `better-sqlite3`, если подтверждённый API текущего проекта это допускает; иначе сохранить безопасный синхронный snapshot-механизм в query/DB layer и документировать его гарантии. A4 (дубли `daysOfWeek`), A7 (расширенное покрытие backup) и A8 (dead-code audit) включить в текущую фазу. A3, A5, A6 отложить. A2 реализовать как согласованный snapshot.

Границы транзакций: импорт — одна immediate transaction; move — одна immediate transaction с проверкой существования/изменённых строк; reminder creation — условная вставка только если привычка активна, внутри одной транзакции; toggle — query возвращает факт изменения; reminder claim вместе с increment check-in — одна immediate transaction, включая существующий check-in engine без повторения его правил. Даты валидируются единым pure helper строгого ISO day-key: календарная проверка без нормализации через `new Date(year, month, day)`, с согласованием принятого диапазона года с текущими helpers/schema. Будущие реальные даты остаются допустимыми.

Стабильные ошибки action остаются совместимыми с текущим `{ ok: true, data } | { ok: false, error }`. Новые ошибки для отсутствующих/архивированных записей используют стабильные тексты/коды, пригодные для локализации и не включающие динамический ID в качестве контракта; UI-facing переводы добавить в `src/locales/ru.json` и `src/locales/en.json` и использовать существующий способ отображения ошибок. Не проводить массовый рефакторинг всех старых action errors.

Техническая база, установленная осмотром: Next.js 15.5.29 App Router, TypeScript, `better-sqlite3` + Drizzle, Zod, Vitest; `package.json` содержит `npm test` (`vitest run`), `npm run lint`, `npm run build`; runtime Node v26.13.0, Python 3.8.10. Релевантные текущие файлы: `src/actions/data.ts`, `src/types/backup.ts`, `src/actions/data.test.ts`, `src/actions/habits.ts`, `src/actions/settings.ts`, `src/db/queries.ts`, соответствующие action/query tests, `src/lib/habit-grid.ts`, `src/lib/xp.ts`, `src/lib/xp.test.ts`, `src/app/profile/profile-data.ts`, date helpers и локали. Существующий импорт backup использует синхронный Drizzle transaction с `behavior: "immediate"`; `moveHabits()` уже транзакционный, но не проверяет affected rows; `claimReminderTap()` и `incrementCheckin()` сейчас отдельны; `xp.test.ts` подменяет ошибку импорта zero fallback.

## User flow
1. Пользователь экспортирует данные из `/settings`; получает backup v2, содержащий привычки со всеми полями, check-ins, reminders, settings и user preferences из одного snapshot.
2. Пользователь загружает backup. JSON и версия валидируются до записи. v1 принимается с legacy defaults; v2 проверяется по полной схеме.
3. При конфликтных/некорректных заданных grid-координатах импорт сообщает ошибку и оставляет текущую БД без изменений. У legacy backup без координат привычки получают свободные ячейки детерминированно.
4. Валидный импорт заменяет содержимое в одной транзакции. Ошибка на любой вставке откатывает все таблицы, включая preferences и reminder log; существующее уведомление об успехе показывается лишь после commit.
5. При перемещении привычек пустая ячейка, swap и multi-update сохраняются целиком; отсутствующий ID или stale state дает ошибку и не оставляет частичный move.
6. Даты check-in принимаются только если являются реальными Gregorian day keys. Реальная будущая дата продолжает проходить.
7. Reminder можно создать только для активной привычки. Удалённый reminder при toggle дает ошибку. Tap напоминания вместе с check-in либо фиксируется полностью, либо не фиксируется совсем; повторный tap сохраняет защиту от дублей.
8. Профиль получает прежние XP/streak-результаты, но check-ins группируются по habitId одним проходом. Если XP-модуль не импортируется, Vitest завершает suite ошибкой.

## Visual design
Изменений визуального интерфейса не планируется. Сохранить существующие компоненты `/settings`, grid и профиль. Для новых action error-состояний использовать существующие механизмы отображения ошибок, без новых визуальных компонентов. Все новые пользовательские сообщения локализовать через `src/locales/ru.json` и `src/locales/en.json`.

## Technical design
- `src/types/backup.ts`: описать Backup v2, включая category, tags, positionX, positionY и остальные поля существующей habit-схемы; определить тип v1 для совместимого чтения и коллекцию preferences. Экспортируемый `BackupFile` имеет `version: 2`.
- `src/actions/data.ts`: Zod-схемы v1/v2, безопасная нормализация legacy v1, предварительная проверка координат/ссылок/дубликатов, экспорт snapshot, полное отображение habit полей и атомарная замена данных. Не отбрасывать null, пустой массив или валидное необязательное поле. Не чистить явный `null` у `category`; `tags: []` должен оставаться пустым массивом. Добавить `userPreferences` в backup с совместимым правилом v1 default.
- `src/actions/data.test.ts`: использовать существующий тестовый SQLite DB и миграции; проверки полного round-trip, v1/v2, координат, null/empty, preferences и отката всех таблиц.
- `src/lib/habit-grid.ts`: переиспользовать существующие константы/механику свободных ячеек для legacy распределения; не создавать второй алгоритм, не вводить `sortOrder`.
- `src/db/queries.ts`: `moveHabits` проверяет наличие каждого ID до записей в transaction и каждое `changes` после UPDATE; любой отсутствующий/устаревший ID прерывает transaction. Swap/multi-update сохраняют промежуточную уникальность без ложного конфликта, если текущая схема не задаёт unique constraint ячеек. Добавить атомарную условную операцию создания reminder для active habit, boolean return из `updateReminderEnabled`, и единый transaction helper для claim + increment.
- `src/actions/habits.ts`, `src/actions/settings.ts`: проверять результаты query, возвращать стабильные ошибки; все новые date-taking actions используют общий strict day-key helper. Архивирование между чтением и созданием reminder закрывается транзакционной проверкой, не только предварительным `getHabitById`.
- Date helper: в `src/lib/analytics.ts:60-63` `fromKey()` лишь строит local Date через `new Date(y, m - 1, d)` и не валидирует; в `src/lib/streaks.ts:83` есть parser day-key, но строгая календарная проверка не найдена. Добавить единый pure helper `src/lib/day-key.ts` с `isValidDayKey(value: string): boolean` и tests `src/lib/day-key.test.ts`; actions проверяют `z.string().refine(isValidDayKey, ...)`. Проверка точных компонентов без Date-нормализации; год 0001–9999, leap years по Gregorian rules.
- Reminder tap: транзакционный query в `src/db/queries.ts` использует те же check-in query/business rules, что `incrementCheckin`; вызывающий action не выполняет отдельный increment после commit claim. Исключение/ошибка check-in откатывает `tappedAt`.
- `src/lib/xp.ts`: создать `Map<number, Checkin[]>` одним проходом, затем передать привычке только собственные строки; сохранить все существующие pure engines и формулы без изменений. `src/app/profile/profile-data.ts` не меняет public result/load contract.
- `src/lib/xp.test.ts`: статически импортировать реальные функции из `./xp`, удалить fake fallback. Расширить тесты идентичностью результатов, изоляцией habits и большой синтетической выборкой; не использовать нестабильные временные benchmarks как единственный критерий сложности — проверять группировку/результат без повторного полного фильтра.
- A4: добавить Zod unique-days refinement в схему создания reminder и тест `[1, 1]`; допустимые расписания сохраняются.
- A8: аудитировать unused exports/helpers/imports/localization keys/ветки поиском callers и запуском тестов; удалять только подтверждённый dead code и только необходимые фрагменты. Удаление fallback `xp.test.ts` обязательно.
- Database schema: плановое решение — не менять. Перед итогом проверить diff миграций и зафиксировать отсутствие миграции. Если исследование покажет невозможность требования без schema change, остановиться и обновить спецификацию до реализации.
- Первым этапом сделать read-only проверку `git status`; из-за неработающего PowerShell-обёртывания в разведке статус получить не удалось. Сохранить любые пользовательские изменения.

## Test plan
Все новые/расширенные тесты писать первыми, запустить и зафиксировать ожидаемые падения до реализации (TDD). Основной test file для каждого случая указан в таблице; точечный запуск Vitest: `npx vitest run <путь-файла>`. Полный suite: `npm test`. Интеграционные DB-тесты (`src/actions/data.test.ts`, `src/db/queries.test.ts`) задают `DATABASE_URL` в `vi.hoisted`, передают `better-sqlite3` Drizzle DB, применяют все SQL migrations из `drizzle/` и очищают таблицы в `beforeEach`; использовать этот доказанный паттерн. Action tests в `src/actions/habits.test.ts` mock-ят `@/db/queries`; отдельного `src/actions/settings.test.ts` нет — создать его только если проверить реальный DB integration contract целесообразно, иначе покрыть settings actions через новый файл с согласованным mocking и query logic в `src/db/queries.test.ts`. Locale/error consumer tests доступны в `src/lib/action-error.test.ts`.

| # | case | input | expected output |
|---|---|---|---|
| 1 | Backup полный round-trip | Habit с category, несколькими tags, координатами, всеми nullable и обязательными полями | Export v2 → import → значения совпадают, timestamps/типы корректны (`src/actions/data.test.ts`) |
| 2 | Разные ячейки после round-trip | Несколько habits с разными позициями | Экспорт/импорт сохраняет пары positionX/positionY, коллизий нет (`src/actions/data.test.ts`) |
| 3 | Legacy v1 без новых полей | Валидный version 1 fixture | Импорт успешен; category null, tags [], отсутствующие координаты выделены детерминированно и без коллизий (`src/actions/data.test.ts`) |
| 4 | v2 duplicate/invalid coordinates | Повтор клетки, x вне диапазона, отрицательный/non-integer y | Импорт отклонён до записи; все таблицы прежние (`src/actions/data.test.ts`) |
| 5 | Null и пустые значения | category null, tags [] | После round-trip null и пустой массив сохранены точно (`src/actions/data.test.ts`) |
| 6 | Import rollback включая preferences | Нарушение реального constraint в середине вставок | Ошибка; snapshot всех импортируемых таблиц до/после совпадает (`src/actions/data.test.ts`) |
| 7 | Preferences round-trip и legacy default | Предпочтение language в v2; отсутствующая коллекция v1 | v2 сохраняет preference; v1 получает документированный default (`src/actions/data.test.ts`) |
| 8 | Export consistency | Тестовый snapshot/query contract | Все коллекции читаются из одного согласованного snapshot; гарантии отражены в query test либо конкретном integration test (`src/actions/data.test.ts`/query test) |
| 9 | Move IDs и изменения строк | Один существующий, один отсутствующий ID в multi-update | Action error; ни одна позиция не изменилась (`src/actions/habits.test.ts`, `src/db/queries.test.ts`) |
| 10 | Move пустая клетка и swap | Валидные позиции двух habits | Оба сценария успешны, итоговые позиции корректны и атомарны (`src/actions/habits.test.ts`, `src/db/queries.test.ts`) |
| 11 | Повтор stale move | Устаревший state с ID/занятой клеткой после другого move | Предсказуемая ошибка без частичной записи (`src/actions/habits.test.ts`, `src/db/queries.test.ts`) |
| 12 | Строгий ISO day-key | `2026-02-28`, `2024-02-29`, `2026-02-29`, `2026-02-31`, `2026-99-99`, `0000-00-00`, invalid month/day, valid future key | Только существующие календарные дни проходят; valid future остается допустимой (`src/lib/<фактический date helper>.test.ts` и все relevant actions tests) |
| 13 | Все date actions используют общий валидатор | Некалендарная дата на toggle/increment/set и иных date-taking actions | Каждая отклоняет одинаково на validation до DB mutation (`src/actions/habits.test.ts`) |
| 14 | Reminder create активный/архивный/отсутствующий | ID active, archived, nonexistent | Создание только для active; два других дают стабильные ошибки (`src/actions/settings.test.ts`, `src/db/queries.test.ts`) |
| 15 | Race archive/create reminder | Архивирование конкурирует с созданием | Если архивирование успело первым — reminder не создаётся; сериализованная транзакция обеспечивает отсутствие reminder у archived habit (`src/db/queries.test.ts`) |
| 16 | Reminder toggle affected rows | Существующий и отсутствующий ID, повтор после удаления | Existing меняется; отсутствующий дает action error; query возвращает false/0 при `changes=0` (`src/actions/settings.test.ts`, `src/db/queries.test.ts`) |
| 17 | Reminder tap success/idempotency | Непогашенный log и повторный tap | Первый claim + increment атомарно успешен; повтор не увеличивает check-in повторно (`src/actions/habits.test.ts`, `src/db/queries.test.ts`) |
| 18 | Reminder tap rollback | Ошибка check-in или claim; несуществующий reminder | После исключения нет tappedAt/check-in частичного состояния; отсутствующий log не создает check-in (`src/db/queries.test.ts`, `src/actions/habits.test.ts`) |
| 19 | XP regrouping equivalence | Несколько habits с разными check-ins, пустой массив, archived, разные типы | Результаты идентичны прежним fixture expectations; строки не пересекаются между habits (`src/lib/xp.test.ts`) |
| 20 | XP synthetic dataset | Большое число habits и check-ins с известным результатом | Правильные результаты; структура реализации группирует массив одним проходом, не вызывает повторный полный filter (`src/lib/xp.test.ts`) |
| 21 | XP формула и levels regression | Существующие XP fixtures/boundaries | Все текущие assertions продолжают проходить без изменения результатов (`src/lib/xp.test.ts`) |
| 22 | XP module import failure | Удаление/ошибка static-import target в изолированной проверке | Suite не подменяет модуль fake-результатом и падает на import (`src/lib/xp.test.ts`; подтвердить штатной загрузкой Vitest без внесения постоянной ошибки в рабочее дерево) |
| 23 | Duplicate reminder weekdays | `daysOfWeek: [1, 1]` и валидный уникальный список | Дубли отклоняются, уникальные принимаются (`src/actions/settings.test.ts`) |
| 24 | Dead-code/regression audit | Все изменённые модули | Нет fallback XP, obsolete imports, неиспользуемых новых ключей/типов; существующая suite проходит (`npm test`) |

Тесты действий и запросов должны использовать существующие интеграционные fixtures SQLite; сначала изучить их setup и не изобретать параллельную инфраструктуру. Полные команды: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.

Соответствие тестовых сценариев срезам шага 2: строки 1 и 5 → 2a (export) и 2b (import round-trip); 2 → 2b; 3 и 7 → 2c; 4 → 2b (отклонение до записи); 6 и 8 → 2d. Остальные строки: 9–11 → шаг 4, 12–13 → шаг 5, 14–18 → шаги 6–7, 19–22 → шаги 8–9, 23 → шаг 6, 24 → шаг 10.

## Manual checks
- В `/settings` экспортировать файл и проверить, что JSON содержит `version: 2`, `category`, `tags`, `positionX`, `positionY`, `userPreferences` и существующие коллекции; импортировать его обратно и проверить grid.
- Импортировать fixture backup v1 с отсутствующими новыми полями; проверить успешное восстановление и отсутствие наложения карточек.
- Проверить UI-отображение локализованных ошибок для некорректного backup, отсутствующей привычки/reminder и archived habit.
- Проверить реальные привычки в grid после пустого-cell move и swap; после ошибки stale move позиции остаются прежними.
- Визуально подтвердить, что пользовательский интерфейс не получил непредусмотренных изменений.

## Step plan
1. Зафиксировать baseline: получить `git status --short`, перечитать точные файлы, определить существующие date helper, action/query тестовые fixtures и baseline результатов `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`; не затрагивать сторонние изменения.
2. Backup W1 — четыре независимых среза. Каждый срез закрывается своим полным циклом `tester` → `checker-red` → `worker` → `checker` и имеет собственный бюджет правила 8b. Срезы нельзя объединять в один шаг, расширять его критерии по ходу или переносить работу из соседнего среза.
   2a. Export v2: `version: 2`, все поля habit (`category`, `tags`, `positionX`, `positionY`, nullable и пустые значения), коллекции `reminder_log` и `user_preferences`. Тесты только на экспорт, импорт не трогаем.
   2b. Import v2: полный round-trip всех полей, null/empty, отклонение duplicate и невалидных координат до записи.
   2c. Legacy v1: импорт без новых полей, `category` null, `tags` [], детерминированное выделение свободных клеток сетки без коллизий, документированный default preferences.
   2d. Атомарность: rollback одной транзакцией по всем импортируемым таблицам; A2 (согласованный snapshot) проверяется статической инспекцией callback и integration assertions содержимого export, отдельного concurrency-теста нет.
3. Поглощён срезами 2a–2d: отдельной работы по шагу 3 нет, выполнять его не нужно.
4. Написать failing W2 tests для несуществующих IDs, partial multi-update, swap и stale state; затем исправить query/action с проверкой affected rows в transaction.
5. Написать failing W3 tests на общий ISO day-key и все date-taking actions; затем добавить/переиспользовать helper и подключить его везде.
6. Написать failing W4/W5/A4 tests: active/archived/missing habit, race, missing reminder toggle, duplicate weekdays; затем реализовать query/action поведение и локализуемые ошибки.
7. Написать failing W6 transaction tests для success, duplicate, claim failure и check-in exception; затем объединить tap claim и check-in в одной транзакции.
8. Удалить fallback в `src/lib/xp.test.ts` после добавления/сверки static-import XP regressions; сначала показать, что соответствующий импортный тестовый контракт не может проходить за счёт заглушки.
9. Написать/расширить тесты группировки XP (меж-habit isolation, empty, archived, types, synthetic workload), затем сгруппировать check-ins одним проходом без изменения engines/formulas.
10. Провести аудит A8: callers/imports/localization keys/obsolete backup types/date/grid duplication; удалить только доказанный dead code, локализовать новые сообщения, выполнить `git diff --check` и проверить отсутствие нежелательной migration.
11. Запустить все focused tests, затем полный порядок проверок `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`; исправления после теста вновь проверить целевыми и полными командами. Составить отчёт по каждому W и A1–A8 с реальными результатами.

## Progress
- [x] 1. Зафиксировать baseline и изучить тестовые fixtures
- [x] 2a. Backup export v2: поля habit, `reminder_log`, `user_preferences` (тесты → код → GREEN)
- [x] 2b. Backup import v2: round-trip, null/empty, отклонение некорректных координат
- [x] 2c. Legacy v1 import: defaults, детерминированная выдача клеток сетки
- [x] 2d. Атомарный import: rollback по всем таблицам + snapshot-гарантия
- [ ] 4. Добавить failing grid mutation tests и исправить move
- [ ] 5. Добавить failing strict-date tests и единый валидатор
- [ ] 6. Добавить failing reminder creation/toggle/weekday tests и исправить queries/actions
- [ ] 7. Добавить failing reminder tap transaction tests и объединить операцию
- [ ] 8. Удалить XP test fallback, зафиксировать static import
- [ ] 9. Перегруппировать XP check-ins одним проходом и покрыть regressions
- [ ] 10. Провести dead-code/localization/migration audit
- [ ] 11. Выполнить полный verification и подготовить отчёт

> Шаг 3 («реализовать backup v2 export/import») поглощён срезами 2a–2d: каждый срез закрывается своим циклом тесты → код → GREEN, отдельного шага 3 нет.

## Journal
- [2026-12-01] step 1: baseline `npm test` PASS (23 files/292 tests), `npx tsc --noEmit` PASS, `npm run lint` PASS, `npm run build` PASS; Node v26.13.0, npm 11.20.0, Python 3.8.10, Windows PowerShell. `git status --short` показал только `M SPEC.md` (создан текущей задачей); изучены SQLite fixtures `data.test.ts`/`queries.test.ts`, action mock tests `habits.test.ts`; `settings.test.ts` отсутствует. `analytics.ts:60-63` и streak parser не являются подтверждёнными строгими валидаторами. SPEC уточнён конкретным helper `src/lib/day-key.ts`, test `src/lib/day-key.test.ts`, диапазоном 0001–9999 и DB-test паттерном. Checker verdict: PASS.
- [2026-12-01] step 2 (частично): `src/actions/data.test.ts` расширен для Backup v2, полей категории/tags/координат, null/empty, legacy v1, конфликтных координат, user_preferences и rollback. RED run фактически выполнен checker-red через `npm test -- src/actions/data.test.ts`: 14 tests, 9 passed / 5 failed; hash `A434BD8640C6F4BA0E81FF2FB5A3710DBED63D4C44C666D4E2CF91BE9B2EE2B`. Checker-red FAIL: тест A2 snapshot consistency отсутствует; кроме того аудит лидом выявил, что legacy fixture содержит новые поля, а v2 invalid-coordinates тесты могут отвергаться лишь из-за неподдерживаемой версии. Пользователь разрешил структурную альтернативу: A2 snapshot test без artificial hook, read transaction проверяется inspection + export integration test в GREEN. Тестировщика попросить исправить слабые fixtures/assertions прежде чем кодировать.
- [2026-12-01] step 2 переразбит на 2a–2d по указанию пользователя. Причина: один шаг W1 исчерпывал бюджет правила 8b по построению — 5 вызовов `tester` на одном шаге и ~71 минута без GREEN. Шаг 3 поглощён 2a–2d. Границы срезов: 2a — export v2, 2b — import v2 + валидация координат, 2c — legacy v1 + сетка, 2d — атомарность и snapshot. Уже написанные RED-тесты в `src/actions/data.test.ts` переиспользовать по правилу 2a, но каждый срез обязан пройти свой `checker-red`. Частичная реализация откачена: `src/actions/data.ts` и `src/types/backup.ts` совпадают с HEAD.
- [2026-12-01] окружение: `opencode-snip` обновлён до 3.0.1 (версия 3.0.0 оборачивала команды в `"C:\Users\Haru\bin\snip.exe" run -- …` и роняла любой `shell` с PowerShell ParserError до запуска команды). Если shell снова падает на `Unexpected token 'run'`, использовать `git.exe` / `npm.cmd` / `npx.cmd` или `& "C:\Users\Haru\bin\snip.exe" run -- <команда>` и сообщить пользователю.
- [2026-12-01] step 2a: добавлен `src/actions/data-export.test.ts` (SHA256 `D803AF31A85AE290B722ABD24B79560689A75F78C0D0DEDD43FB66EB52D4E0C8`) с экспортом populated/empty v2. Export включает полные habit поля, `reminderLog`, `userPreferences`, ISO/nullable/empty значения и читает все коллекции в одной синхронной read transaction. Реализация в `src/actions/data.ts`, `src/types/backup.ts`; импорт оставлен строго v1, тип `BackupV1File` отделён от v2 `BackupFile`, чтобы не расширять scope 2a. `npm.cmd test -- src/actions/data-export.test.ts`: 1 файл / 2 теста PASS; `npx.cmd tsc --noEmit` PASS; полный suite: 23 файла PASS, `src/actions/data.test.ts` FAIL из-за 7 заранее зафиксированных контрактов 2b–2d, 298 тестов PASS из 305. `git diff --check` чист; schema/migrations не менялись. Checker verdict: PASS.
- [2026-12-01] step 2b: существующие integration tests в `src/actions/data.test.ts` прошли RED checker (SHA256 `E76427735D48DBF96203064C3D101C9423262028730DD406E66CA1E91CC2971B`): valid v2 и полный habit round-trip падали именно из-за v1-only importer; coordinate invalidation assertions уже покрыты. Реализованы раздельные v1/v2 schemas, v2 full habit restore, pre-write coordinate/duplicate validation, reference validation и сохранение `reminderLog`/`userPreferences`; source изменён только в `src/actions/data.ts`. Focused полный файл: 16 passed, 2 expected 2c legacy-grid failures; focused `vitest run ... -t` исключив legacy: 16 passed, 2 skipped. `npx.cmd tsc --noEmit` PASS; `npm.cmd run lint` exit 0 (14 warnings, в существующих test fixtures); `npm.cmd run build` PASS; hash тестов unchanged; `git diff --check` чист, schema/migrations unchanged. Checker verdict: PASS; 2c legacy allocation — следующий срез.
- [2026-12-01] step 2c: RED checker подтвердил, что v1 fixtures действительно не содержат `category`/`tags`/координаты и две проверки падали именно на коллизиях (SHA256 test `E76427735D48DBF96203064C3D101C9423262028730DD406E66CA1E91CC2971B`). Исправлен только `src/actions/data.ts`: defaults `category:null`, `tags:[]`; explicit клетки резервируются, отсутствующие распределяются детерминированно через `nextFreeCell` без коллизий; отсутствие preferences сохраняет отсутствие строки; v2 путь не изменён. `npm.cmd test -- src/actions/data.test.ts`: 18 passed; полный suite: 305 тестов / 24 файла PASS; `npx.cmd tsc --noEmit` PASS; `npm.cmd run build` PASS; lint exit 0, 16 warnings; diff-check чист; schema/migrations unchanged. Checker verdict: PASS.
- [2026-12-01] step 2d: RED пропущен по правилу reuse existing coverage: integration import test уже вызывал реальные unique constraint failures в checkins и reminderLog после удаления/частичных вставок и сверял полный pre/post snapshot шести таблиц; checker-red PASS, test SHA `E76427735D48DBF96203064C3D101C9423262028730DD406E66CA1E91CC2971B`. Статический audit подтвердил один synchronous snapshot transaction для export и одну immediate transaction для delete/insert всех шести таблиц. `npm.cmd test -- src/actions/data.test.ts`: 18 passed; полный `npm.cmd test`: 24 файла/305 tests PASS; `npx.cmd tsc --noEmit` PASS; `npm.cmd run lint` exit 0 (16 warnings); `npm.cmd run build` PASS. No schema/migration changes. Checker verdict: PASS.
## Acceptance criteria
- Все W1–W8 реализованы и покрыты регрессионными тестами, написанными до соответствующей реализации; каждое предписанное падение проверено по правильной причине.
- Backup export имеет version 2 и сохраняет все habit поля, включая `category`, `tags`, `positionX`, `positionY`, nullable и empty значения; включает `user_preferences`.
- Backup v1 импортируется с документированными defaults; некорректные/duplicate заданные координаты отклоняются до записи; восстановление без координат детерминировано и не имеет коллизий.
- Export имеет согласованную snapshot-гарантию: один synchronous `db.transaction` callback выполняет `.all()` чтение всех пяти export-таблиц до выхода из транзакции. Проверка — статическая inspection всех вызовов в callback плюс integration assertions содержимого export; отдельный concurrency test не добавляется, поскольку у action нет естественной точки синхронизации, а test-only hook добавлять запрещено пользователем. Import одной транзакцией, ошибка не оставляет изменений ни в одной импортируемой таблице.
- `moveHabitsAction` никогда не возвращает success для отсутствующих IDs/неприменённой строки и не оставляет частичный move; пустая клетка и swap работают.
- Все date-taking actions отклоняют несуществующие Gregorian даты единым валидатором; valid future day key сохраняет допустимость.
- Archived habit не может получить reminder, включая гонку с archive; toggle отсутствующего reminder завершается стабильной ошибкой.
- Claim reminder + increment check-in атомарны и сохраняют защиту от повторного tap.
- XP значения/уровни неизменны; check-ins группируются одним проходом; `src/lib/xp.test.ts` использует static import и не содержит fake fallback.
- Все новые user-facing сообщения переведены в `src/locales/ru.json` и `src/locales/en.json`.
- Нет ненужной migration/schema change; `git diff --check` чист.
- Команды должны фактически завершиться с кодом 0: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`. В финальном отчёте привести PASS/FAIL отдельно.
- Финальный отчёт имеет разделы Summary, CRITICAL, WARNING-таблица W1–W8, ADDITIONAL A1–A8 со статусом и follow-up, Verification, Files Changed, Database and Backup Compatibility, Residual Risks, Dead Code Audit. CRITICAL явно сообщает: RCE не обнаружен; удалённый обход серверного доверия не подтверждён; безусловная потеря всей базы не подтверждена; отсутствие auth не классифицируется как CRITICAL для local-first deployment.

## Open questions
- Существующий day-key helper может иметь собственный диапазон лет. По умолчанию сохранить уже используемый проектный диапазон, исключая нулевой год и календарно невозможные даты; если helper не задаёт контракт, выбрать 0001–9999 и покрыть границы тестами.
- Точная синхронная read-transaction API и возможность Drizzle операций внутри неё должны быть подтверждены на `src/db/index.ts` до реализации. По умолчанию использовать синхронный SQLite transaction для последовательного чтения, не удерживая транзакцию через `await`.
- Предпочтение `user_preferences` — singleton по существующей модели. Если строка отсутствует в legacy backup, по умолчанию не создавать дополнительную строку, полагаясь на текущий default при последующем чтении; проверить этот выбор по фактическому query contract до кода.
- Требование стабильных локализуемых action errors сохранить совместимым с текущим string error contract; перед выбором добавления error-code union проверить потребителей и локальный `action-error.ts`. По умолчанию использовать существующий способ локализации на UI-слое, не менять все action contracts.

## Later
- **A3 — deferred:** решить, освобождают ли archived habits grid cells и как это взаимодействует с unarchive; follow-up: тесты create/archive/unarchive и проверка текущей occupancy модели.
- **A5 — deferred:** единый кодированный action error contract; follow-up: инвентаризация потребителей `action-error.ts`, миграция текстов и тесты без изменения несвязанных контрактов.
- **A6 — deferred:** CSRF/Origin/Host защита POST `/api/autostart`; follow-up: исследовать localhost и LAN deployment, добавить route tests без поломки Windows Run сценария.
