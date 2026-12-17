# Colour tokens (WCAG contrast)

> Moved from `AGENTS.md`. All accent/theming tokens, contrast tables and the
> per-token rationale. Components consume tokens, never hex.
> Original heading: `## Цветовые токены: таблица контрастов (WCAG)`.

## Glass tokens (v1.6.0)

The liquid-glass skin lives in `src/app/glass.css`, loaded after `globals.css`.
It derives its values from the base theme with `color-mix(in oklch, …)` and
never hardcodes a palette colour:

- surfaces — `--glass-canvas`, `--glass-surface*`, `--glass-surface-sidebar`,
  `--glass-surface-nav-active`, `--glass-surface-splash-tile`, `--glass-overlay`;
- borders and edge highlights — `--glass-border*`, `--glass-edge*`;
- depth — `--glass-shadow*`;
- blur — `--glass-blur*` (`blur(24px) saturate(1.4)` for panels,
  `blur(28px)` for floating surfaces).

Dark values sit in `:root`; `:root:not(.dark)` overrides them with a toned
cool-grey canvas (`oklch(0.895 0.012 255)`), glass lighter than that canvas,
white edge highlights and cool blue-grey ambient shadows. `body` uses
`--glass-canvas`. The `prefers-reduced-motion` block drops `backdrop-filter`
and swaps the glass for opaque backgrounds, so the layer stays readable without
blur. Change the layer's tokens rather than adding page-level glass styles.

## Цветовые токены: таблица контрастов (WCAG)

Основные пары «акцент × тема» проверены по WCAG 2.1. Числа сняты с
**собранного** CSS: Lightning CSS конвертирует каждый `oklch()` в sRGB-фолбэк,
и именно этот `#rrggbb` (после gamut mapping в гамат дисплея) видит браузер —
поэтому таблица не зависит от того, как конкретный движок клиппит цвет.
Порог: **≥ 4.5:1** для текста, **≥ 3:1** для нетекстового индикатора (ring).

Токены `src/app/globals.css`:

| Токен | Назначение | Light | Dark |
| --- | --- | --- | --- |
| `--primary` | брендовая поверхность | L 0.48–0.60 | L 0.62–0.75 |
| `--primary-foreground` | текст/иконка **на** `--primary` | `oklch(0.985 0 0)` | `oklch(0.18 0 0)` |
| `--primary-hover` | hover дефолтной кнопки | темнее primary (L −0.05) | светлее primary (L +0.045) |
| `--primary-text` | `--primary` **как текст** на card/background | L 0.43–0.45 | L 0.75–0.78 |
| `--ring` | focus ring (всегда без альфы) | = `--primary` | = `--primary` |

Правила, которые нельзя нарушать:

- В **каждом** accent-блоке задавать все пять значений явно. Blue — исключение:
  он живёт в `:root` / `.dark` и не имеет `[data-accent="blue"]`. Каждый
  `.dark[data-accent="…"]` обязан переопределять `--primary-foreground`
  (тёмный текст) — наследование белого из `.dark` на светлый пастельный
  `--primary` даёт 2.4–3.8:1.
- `--primary-hover` всегда **увеличивает** контраст с `--primary-foreground`:
  в светлой теме hover темнее, в тёмной — светлее. Старый `hover:bg-primary/80`
  осветлял кнопку и ронял emerald до ~2.8:1.
- `--primary` как текст использовать нельзя — только `--primary-text`.
  Декоративные иконки в заголовках карточек тоже переведены на
  `--primary-text`, чтобы все акценты выглядели одинаково.
- focus ring — `focus-visible:ring-ring` (без `/50`): полупрозрачный ring давал
  1.8–2.7:1. Базовый `* { @apply … outline-ring }` тоже без альфы.
- `--chart-1` и `--sidebar-ring` держатся равными `--primary` своего блока —
  так контраст гарантирован и для графика, и для focus-ring в сайдбаре.

`primary-foreground` на `primary` (текст ≥ 4.5):

| Акцент | Light | Dark |
| --- | --- | --- |
| blue | 4.95:1 (`#fafafa` / `#2563eb`) | 5.05:1 (`#121212` / `#3080ff`) |
| violet | 5.65:1 (`#fafafa` / `#7f22fe`) | 5.05:1 (`#121212` / `#9567ff`) |
| emerald | 5.42:1 (`#fafafa` / `#007651`) | 7.51:1 (`#121212` / `#00bb7f`) |
| orange | 5.19:1 (`#fafafa` / `#c23900`) | 6.64:1 (`#121212` / `#fe6e00`) |
| rose | 6.69:1 (`#fafafa` / `#b5002f`) | 5.02:1 (`#121212` / `#ff2357`) |

Hover дефолтной кнопки (`primary-hover`, тот же `primary-foreground`):

| Акцент | Light | Dark |
| --- | --- | --- |
| blue | 6.20:1 (`#1652d9`) | 5.99:1 (`#4990ff`) |
| violet | 6.93:1 (`#7200ea`) | 6.18:1 (`#a07eff`) |
| emerald | 6.65:1 (`#006744`) | 8.76:1 (`#00ca8b`) |
| orange | 6.40:1 (`#ac2e00`) | 7.57:1 (`#ff822e`) |
| rose | 8.18:1 (`#9d0025`) | 5.90:1 (`#ff506b`) |

`primary-text` на `--card` / `--background` (card / bg):

| Акцент | Light | Dark |
| --- | --- | --- |
| blue | 7.83 / 7.50 (`#1448bc`) | 8.04 / 8.88 (`#84aff4`) |
| violet | 8.52 / 8.17 (`#6311ca`) | 7.79 / 8.61 (`#b19ef9`) |
| emerald | 7.24 / 6.93 (`#006442`) | 8.47 / 9.35 (`#66c499`) |
| orange | 8.36 / 8.01 (`#922700`) | 8.60 / 9.49 (`#fb9c6b`) |
| rose | 8.67 / 8.30 (`#9b0027`) | 7.62 / 8.42 (`#f58a91`) |

`--ring` против `--background` / `--card` (индикатор ≥ 3):

| Акцент | Light bg / card | Dark bg / card |
| --- | --- | --- |
| blue | 4.95 / 5.17 | 5.33 / 4.83 |
| violet | 5.65 / 5.89 | 5.34 / 4.83 |
| emerald | 5.42 / 5.66 | 7.93 / 7.18 |
| orange | 5.19 / 5.41 | 7.02 / 6.36 |
| rose | 6.69 / 6.99 | 5.31 / 4.81 |

Минимум по всем десяти комбинациям: текст на primary 4.95, hover 5.90,
`primary-text` 6.93, ring 4.81. Свачи в настройках повторяют light-`--primary`,
белая галочка на них: 5.17–6.99.

Что было до правок (аудит): `primary-foreground` = `oklch(0.985 0 0)` на
тёмных primary давал blue 3.63, violet 4.21, emerald 2.36, orange 2.88,
rose 3.60; в светлой теме emerald 3.51, rose 4.32. `ring-ring/50` —
2.01–2.72:1 во всех десяти комбинациях.

### Chart-токены: series / heat / градиенты

Все палитры графиков выводятся из акцента и объявлены в тех же accent-блоках
(blue — в `:root` / `.dark`). Компоненты больше не держат hex:
`src/components/analytics/chart-theme.ts` экспортирует `SERIES_VARS` и
`HEAT_VARS`, то есть только `var(--…)`. Смена `data-accent` перекрашивает SVG
без JS-чтения цвета и без ре-рендера.

- `--chart-series-1..7` — категориальная ramp: hue акцента −30°…+30° шагом
  10°, светлота монотонна 0.56 → 0.44 (light) и 0.66 → 0.78 (dark).
- `--chart-heat-1..4` — однотональная ramp: L 0.60 → 0.39 (light) /
  0.62 → 0.86 (dark). Уровень 4 всегда визуально «сильнее» уровня 1, chroma
  подобрана под gamut sRGB.
- `--chart-1..3` — стопы градиентов (`completion-line`, `average-radial`,
  dashboard-ring). `chart-1` по-прежнему равен `--primary`; `chart-2`/`chart-3`
  на 0.07/0.14 L темнее в light и на столько же светлее в dark, поэтому
  градиент монотонно темнеет (light) или светлеет (dark) к концу.
- `AXIS_TICK.fontSize` — `0.6875rem` вместо `11px`, поэтому при
  `data-density="compact"` (`html { font-size: 93.75% }`) подписи осей
  уменьшаются вместе с интерфейсом.

Контраст к `--card` (`#ffffff` / `#171717`), минимум…максимум по токенам
группы; числа сняты с **собранного** CSS (sRGB-фолбэки Lightning CSS):

| Акцент | Тема | series (7) | heat (4) | chart-1..3 |
| --- | --- | --- | --- | --- |
| blue | light | 4.53–8.43 | 3.97–10.14 | 5.17–9.47 |
| blue | dark | 5.94–8.69 | 4.91–11.76 | 4.83–7.82 |
| violet | light | 4.90–8.75 | 4.06–10.85 | 5.89–10.37 |
| violet | dark | 5.61–8.24 | 4.75–11.56 | 4.83–8.04 |
| emerald | light | 4.47–7.50 | 3.85–9.15 | 5.66–10.51 |
| emerald | dark | 6.02–9.49 | 5.07–12.37 | 7.18–10.71 |
| rose | light | 5.23–8.19 | 4.12–10.47 | 6.99–12.60 |
| rose | dark | 5.22–8.60 | 4.71–11.39 | 4.81–8.00 |
| orange | light | 5.07–7.94 | 4.07–10.15 | 5.41–9.63 |
| orange | dark | 5.31–8.80 | 4.77–11.45 | 6.36–10.16 |

Минимумы: series 4.47 (emerald light) / 5.22 (rose dark), heat 3.85 (emerald
light) / 4.71 (rose dark), chart 4.81 (rose dark) / 5.17 (blue light). Все
палитры — графика, не текст; порог 3:1 выполнен с запасом. Печатный отчёт
графиков не содержит, поэтому `@media print` токены series/heat не
переопределяет.

**Решения по ходу сессии**

- Белый текст в светлой теме оставлен, но `--primary` у emerald (0.596 → 0.50),
  rose (0.586 → 0.48) и orange (0.553 → 0.543) притемнён: это дешевле по
  бренду, чем тёмный текст на зелёной кнопке, и заодно поднимает `--ring`.
  В тёмной теме, наоборот, primary остались пастельными, поэтому текст на
  них — `oklch(0.18 0 0)`.
- В тёмной теме `--primary-text` **светлее** `--primary` (L 0.75–0.78), а не
  темнее, как предполагал бриф: тёмный текст на `--card` (`oklch(0.205 0 0)`)
  не набирает 4.5 ни при каком `--primary`. Брифовое «L ≤ 0.55 в dark» здесь
  дало бы 1.6–2.9:1.
- Введены два новых токена (`--primary-hover`, `--primary-text`) вместо
  переиспользования `--primary` с альфой: альфа-модификаторы не проходят
  контраст в принципе и не выводятся из темы.
- Тёмный violet `--primary` поднят с L 0.606 до 0.64 (белый текст был 4.21 на
  хвосте допустимого); `--chart-1`, `--ring` в том же блоке идут за ним.
- Orange light проверялся с запасом: при L 0.553 белый текст давал 4.98 —
  слишком близко к порогу с учётом различий gamut mapping между движками,
  поэтому L 0.543 (5.19).

### Period-токены: времена суток (semantic, не accent-driven)

`--period-morning`, `--period-afternoon`, `--period-evening`, `--period-night`
и их `-bg`-варианты (`oklch(… / 15%)`) объявлены во всех десяти блоках
(blue — `:root` / `.dark`, остальные — `[data-accent=…]` /
`.dark[data-accent=…]`), но значения в них **одинаковые**: палитра
семантическая (утро / день / вечер / ночь), акцент её не меняет. Повтор
сохранён по тому же правилу, что и у primary: блок никогда не наследует
чужое значение.

- morning — тёплый янтарь: h 72, L 0.545 (light) / 0.86 (dark), C 0.116 / 0.16
- afternoon — холодный небесно-синий: h 240, L 0.54 / 0.80, C 0.123 / 0.118
- evening — закатный красно-оранжевый: h 38/55, L 0.545 / 0.80, C 0.178 / 0.13
- night — глубокий индиго: h 285, L 0.495 / 0.82, C 0.17 / 0.093
- chroma light-токенов ужата до gamut sRGB, чтобы фолбэк Lightning CSS
  совпадал с тем, что посчитано в таблице.
- Имена идут за union `TimeOfDayPeriod` (`afternoon`, а не `day`), чтобы CSS
  и TypeScript не разъезжались.

Применение: сегменты donut берут `fill` из `PERIOD_META[...].color`
(`var(--period-*)`), а чип легенды — `.period-badge[data-period=…]` из
`globals.css`, который задаёт `background-color: var(--period-*-bg)` и
`color: var(--period-*)`; иконка lucide красится через `currentColor`, поэтому
не нужен ни один inline-стиль. `grep 'style={{[^}]*color'` по
`src/components/analytics` пуст; единственное исключение во всём проекте, где
inline-цвет остаётся законно, — `habit.color` (цвет выбирает пользователь,
он приходит из БД и токеном быть не может; `src/app/analytics/print/page.tsx`).

Контраст снят с **собранного** CSS (sRGB-фолбэки Lightning CSS); фон чипа —
тот же цвет при alpha 0.15, скомпонованный с карточкой в sRGB:

| Период | Light: card / background | Light: иконка на чипе | Dark: card / background | Dark: иконка на чипе |
| --- | --- | --- | --- | --- |
| morning | 5.07 / 4.86 (`#996302`) | 4.17 | 11.74 / 12.26 (`#f7cd3a`) | 8.35 |
| afternoon | 4.99 / 4.78 (`#0276ae`) | 4.05 | 9.81 / 10.25 (`#69caff`) | 7.23 |
| evening | 5.36 / 5.14 (`#c13c01`) | 4.29 | 9.28 / 9.70 (`#fea668`) | 6.95 |
| night | 6.53 / 6.26 (`#5c4cbc`) | 5.23 | 10.07 / 10.53 (`#bdbcff`) | 7.33 |

Минимумы: 4.78:1 для цвета на `--background` (порог текста 4.5) и 4.05:1 для
иконки на тонированном чипе (порог графики 3:1). Было: `#facc15` на белой
карточке — 1.53:1, чип и иконка фактически невидимы. Печатный отчёт графиков
не содержит, поэтому `@media print` period-токены не переопределяет.

### Success-токен: семантический (не follow-accent)

Решение: «успех / завершение / цель достигнута» — **семантический сигнал, а не
бренд**, поэтому `--success` всегда зелёный и **не** следует за акцентом.
Значения одинаковы во всех десяти блоках (`:root` / `.dark` + четыре пары
`[data-accent]`); повтор — по тому же правилу, что у primary и period: блок
не наследует чужое значение.

- `--success` — заливка прогресса, «done»-бордер/тинт, свечение завершения,
  галочка таймера, позитивная корреляция, зелёный тон бейджей категорий.
  Light `oklch(0.448 0.119 151.328)` → `#016630` (L ≤ 0.50, читается как
  текст); dark `oklch(0.78 0.17 152)` → `#4fd57f` (L ≥ 0.65, пастель для
  тёмной карточки).
- `--success-foreground` — текст/иконка **на** `--success`: light
  `oklch(0.985 0 0)` (`#fafafa`), dark `oklch(0.18 0 0)` (`#121212`).
- hue 151–152 намеренно **не** равен emerald-акценту (h 163): «готово» не
  должно сливаться с `--primary`, когда выбран зелёный акцент (light
  `#016630` vs `#007b4b`, dark `#4fd57f` vs `#00bc7d`).
- `@theme inline` пробрасывает `--color-success` / `--color-success-foreground`,
  поэтому в компонентах используются утилиты `text-success`, `bg-success`,
  `border-success/40`, `bg-success/5`, `bg-success/10`; хардкод `emerald-500`
  и `rgb(52 211 153)` из `src` удалён.
- `CompletionGlow` строит box-shadow из
  `color-mix(in oklch, var(--success) 55%, transparent)` (55 % ring / 35 %
  glow) — альфа-вариант без hex.
- Печатный отчёт success не использует, поэтому `@media print` его не
  переопределяет.

Контраст снят с **собранного** CSS (sRGB-фолбэки Lightning CSS); чип — тот же
цвет при alpha 0.10, скомпонованный с поверхностью в sRGB:

| Пара | Light | Dark |
| --- | --- | --- |
| `--success` на `--card` | 7.13:1 (`#016630` на `#ffffff`) | 9.52:1 (`#4fd57f` на `#171717`) |
| `--success` на `--background` | 6.83:1 | 10.52:1 |
| `--success-foreground` на `--success` | 6.83:1 | 9.95:1 |
| `--success` как текст на `bg-success/10` (card / bg) | 6.12 / 5.85 | 7.94 / 9.14 |

Минимум 5.85:1 — выше порога текста 4.5 и графики 3:1; бордеры
`success/25…40` декоративные и порог не нормируют.

### Destructive-токен: добавлен `--destructive-foreground`

`--destructive` был объявлен в `:root` / `.dark` (и проброшен в `@theme inline`
как `--color-destructive`), но парного foreground-токена не существовало:
первое же `bg-destructive text-destructive-foreground` отрендерилось бы
невалидным цветом. Добавлены обе половины — `@theme inline` и значения в
`:root` / `.dark` (accent-блоки `--destructive*` не переопределяют, поэтому
дублировать не нужно).

- light `--destructive: oklch(0.577 0.245 27.325)` → `#e7000b`,
  `--destructive-foreground: oklch(0.985 0 0)` → `#fafafa`.
- dark `--destructive: oklch(0.704 0.191 22.216)` → `#ff6467` (светлый красный),
  `--destructive-foreground: oklch(0.18 0 0)` → `#121212`. Белый текст на нём
  дал бы 2.77:1, поэтому foreground тёмный — как у остальных dark-пастелей.

| Пара | Light | Dark |
| --- | --- | --- |
| `--destructive-foreground` на `--destructive` | 4.56:1 (`#fafafa` на `#e7000b`) | 6.50:1 (`#121212` на `#ff6467`) |
| `--destructive` как текст на `--card` | 4.76:1 (`#e7000b` на `#ffffff`) | 6.19:1 (`#ff6467` на `#171717`) |

