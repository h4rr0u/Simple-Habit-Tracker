# Screenshots & demo video

Fresh captures of the **v1.7.0 liquid-glass interface**, taken from the bundled
demo dataset (`npm run db:seed:demo`) on 2026-12-21. The interface is shown in
English; the demo data simulates a year of consistent use (12 habits, ~2,400
check-ins, streaks, freezes, reminders, categories and tags). Five core screens
are included in `Screenshots/`, and the videos also show templates, the habit
form, profile, light/dark themes, accent colors and reminders.

## Demo videos

| File                       | Subtitles | Length | Format                               |
| -------------------------- | --------- | ------ | ------------------------------------ |
| [`demo.mp4`](demo.mp4)     | English   | 1:38   | 1920×1080, 60 fps, H.264 + AAC       |
| [`demo-ru.mp4`](demo-ru.mp4) | Russian | 1:38   | 1920×1080, 60 fps, H.264 + AAC       |

One continuous take with a visible cursor, real clicks, typing and scrolling,
short subtitles at the bottom and an original ambient soundtrack:

- **Intro** — Apple-style liquid-glass title: drifting colour blobs, frosted
  brand tile, animated ring and check mark, wordmark and tagline.
- **Dashboard** — checking in a binary habit, typing `10000` into a quantitative
  habit and saving, logging doses with `+1`, filling the day ring to 100%.
- **Habits** — search, category filter, templates gallery, creating a custom
  habit from a template (name, icon, colours, schedule) and seeing it land in
  the grid.
- **Habit detail** — streak, schedule and the 12-week heatmap.
- **Analytics** — 90-day switch, chart tooltip, CSV/PDF report export card,
  weekday stats, long-term trends, year heatmap and correlation insights.
- **Profile** — level, XP, completed habits and streak records.
- **Settings** — light/dark theme, accent palette, scrolling to reminders and
  the Telegram bot section, then back to dark.
- **Outro** — liquid-glass end card with the feature summary.

Both videos show the same English interface; only the subtitle language differs.
The intro/outro title cards are in English in both.

## Screenshots

The five key screens, captured at 1920 CSS px width with device scale factor 2
(3840 px wide) in English, dark theme and the blue accent.

| File                                          | Size      | What it shows                                                               |
| --------------------------------------------- | --------- | --------------------------------------------------------------------------- |
| [`01-dashboard.png`](01-dashboard.png)        | 3840×2160 | Dashboard: 70% day ring, stat bubbles, habit capsules with categories/tags |
| [`02-habits.png`](02-habits.png)              | 3840×2160 | Habits grid: search, category filter, 12 glass cards                        |
| [`03-habit-detail.png`](03-habit-detail.png)  | 3840×1240 | Habit page: schedule, streaks, 90-day completion, 12-week heatmap         |
| [`04-analytics.png`](04-analytics.png)        | 3840×2160 | Analytics overview: records, report export, daily completion, ring          |
| [`06-settings.png`](06-settings.png)          | 3840×2160 | Settings top: language, appearance, data, system                            |

## Reproducing the data

```bash
npm run db:seed:demo
# Windows PowerShell
$env:DATABASE_URL="./data/demo.db"; $env:RUN_MIGRATIONS="0"; npm run start -- -p 3100
```

Then open <http://localhost:3100>. The demo seeder is deterministic for the
current date, so re-seeding on a different day shifts dates and headline numbers
slightly. The full-page charts need the page to finish animating (or reduced
motion enabled) before taking a screenshot; dialogs and theme variants were
captured through the UI.
