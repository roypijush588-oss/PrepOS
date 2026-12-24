# PrepOS — Offline AI Study Companion

PrepOS is an offline-first study workspace for **WBBSE Class 10 (Madhyamik 2027)** students.
It opens in a **simple helper** built around an offline AI day planner, and keeps the detailed workspace one tap away:

- **Simple UI (default)** — four tabs: **Today** (a planner box that turns “busy 4–6 today” or “Physics exam next Friday” into a schedule, today’s blocks, exams), **Plan** (next seven days, exams and busy times), **Study** (auto quizzes, mock tests, tutor with photo questions), **You** (profile, study hours, AI model, backup).
- **Offline day planner** — understands free text with built-in rules (works with no model and no network) and is refined by the on-device Gemma model when one is loaded. Busy times are cut out of your study windows, exams add a countdown and a study plan, and study blocks carry an automatic quiz.
- **Detailed workspace** (opened from You → Open the detailed workspace) — **Madhyamik Focus** (weekly routine, exam routine, focus timer, progress, board updates) and the full **PrepOS workspace** (adaptive planner, AI Tutor, practice and mock tests, spaced revision, PRO notes/flashcards).

Everything is stored on the device (IndexedDB with a localStorage fallback) and the app works without a network connection. AI features run on-device through LiteRT-LM on Android using **Gemma 4 E2B-IT** (a Gemma 4 model that accepts text and image input) — there is no cloud AI fallback.

## Features

| Area | What it does |
| --- | --- |
| Simple · Today | One box to tell the planner about your day (“Busy 4–6 pm today”, “History exam in 3 days”, “plan tomorrow”); today’s blocks with check-off and a quiz attached; exam countdown. |
| Simple · Plan | Next seven days preview, add/remove exams and busy times, rebuild the week. |
| Simple · Study | Quick quizzes per subject, mock tests from your exam list, offline tutor chat with image attach (Gemma 4 E2B-IT). |
| Simple · You | Name, class, exam date, language; study windows; Gemma model import/load; backup export/import; switch to the detailed workspace. |
| Overview | Today's plan, weekly focus time, exam countdown, quick actions. |
| Study Planner | Detailed weekly routine, calendar week/month view, add or tick off study tasks. |
| Exam Routine | WBBSE Madhyamik 2027 exam dates with a per-subject checklist. |
| Focus Timer | Wheel-style hour/minute/second timer, subject and topic, alarm sound previews, native Android alarm scheduling. |
| Progress | Weekly focus bars, subject-wise progress, session history. |
| PrepOS → Dashboard | Today's blocks, adaptive focus suggestion, streak chip, exam countdown. |
| PrepOS → Study Plan | Generates study blocks inside your free study windows from confidence, due revisions, weekly targets and practice accuracy; a seven-day plan preview. |
| PrepOS → AI Tutor | Chat with a local Gemma model on the phone, optionally grounded in a pasted textbook passage. |
| PrepOS → Practice | Generates MCQ or mixed mock tests (5–100 questions), timed mock mode, answer explanations, written-answer review, saved question bank and attempt history. |
| PrepOS → Progress & Review | Study time, accuracy, spaced-revision queue (Again / Hard / Good / Easy), subject confidence, chapter statuses. |
| PrepOS → PRO Workspace | Turn a textbook passage into revision notes or flashcards, study flashcards with mastery states, open imported Pro question sets. |
| Settings | Profile, study windows, subjects/chapters, reminder time, model import/load, JSON export and import (PrepOS backup, Plan-X export or Pro Zustand export). |

## Tech stack

- **React 19** + **TypeScript**, built with **Vite 8**
- **Tailwind CSS v4** for the host shell, custom CSS for the PrepOS workspace theme
- **lucide-react** icons, **motion** for animation
- **Capacitor 8** Android shell (`com.madhyamikfocus.app`)
- **LiteRT-LM** (`litertlm-android`) for on-device Gemma inference through a small Capacitor plugin (`GemmaRuntimePlugin.kt`)
- PWA: manifest, icons and a service worker with an injected precache manifest (hashed per build)

## Getting started

```bash
npm ci          # install from the lockfile
npm run dev     # dev server on http://localhost:3000
npm run typecheck
npm run build   # production bundle in dist/
npm run preview # serve the production build
```

### Android

```bash
npm run android:sync   # build the web app, then `npx cap sync android`
npm run android:apk    # sync + ./gradlew assembleDebug
```

- Debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`
- The GitHub Actions workflow `.github/workflows/android-apk.yml` runs typecheck, build, Capacitor sync and `assembleDebug` on every push to `main` and uploads the APK as an artifact.
- `litertlm-android` is pinned to **0.19.1** because that release still targets Java 21 bytecode; newer releases need a newer JDK than the current AGP 8.13 toolchain.
- The web build runs fine without the native bridge. The offline planner, schedule, progress and backup work without any model; the AI Tutor, photo questions, auto quizzes and model-refined planning need an imported `.litertlm` model on an Android device (You → AI model, or Settings → Gemma runtime). Gemma 4 E2B-IT (`gemma-4-E2B-it.litertlm`) is the recommended model because it accepts image input; the plugin initialises a CPU vision backend for it.
- The simple UI is the default entry. `localStorage.prepos-ui-mode = "classic"`, or the “Simple mode” button in the detailed workspace sidebar, switches between them.

## Project layout

```
src/
  main.tsx                Entry: SimpleRoot picks the simple UI or the detailed workspace
  simple/                 Simple UI (SimpleApp.tsx, simple.css), offline planner engine (plannerAI.ts), SimpleRoot.tsx
  App.tsx                 Host app (Madhyamik Focus pages + PrepOS route)
  data/studySystem.ts     Weekly routine, exam routine, phases, checklists
  components/             PlanTimeTracker (calendar/planner pieces)
  utils/                  Storage, native alarm bridge, alarm sounds
  prepos/
    PrepOSWorkspace.tsx   PrepOS workspace pages (dashboard, planner, tutor, practice, progress, PRO, settings)
    styles.css            PrepOS workspace theme
    types.ts              Shared data model
    data/defaults.ts      Starter profile, subjects and study windows
    lib/
      planner.ts          Adaptive daily/weekly plan generator, priority scoring, streak
      revision.ts         Spaced-revision scheduling and practice performance
      practice.ts         Question generation, grading, written-answer evaluation
      ai.ts               Local Gemma bridge calls (Capacitor plugin)
      reminders.ts        Study reminder scheduling
      storage.ts          IndexedDB/localStorage persistence, legacy migration, backup/import
      pro/                MCQ integrity checks and math text helpers
android/                  Capacitor Android project (Java/Kotlin sources, resources, Gradle)
public/                   Manifest, icons, sounds, service worker
```

## Data, backup and privacy

- Study data never leaves the device: IndexedDB is the primary store, with a timestamped localStorage fallback so older snapshots never overwrite newer ones.
- First load migrates older Plan-X data (`madhyamik-focus-v1`) and Pro data (`ai-summary-storage`) without deleting the originals.
- **Settings → Backup & migration** exports a JSON backup and accepts a PrepOS backup, a Plan-X export or a Pro Zustand export.
- Prompts, passages and chat messages for the AI Tutor go only to the locally loaded model.

## Known limits

- On-device Gemma inference is Android-only and depends on a compatible `.litertlm` model file supplied by the user. Web preview shows "AI not connected" — the planner, practice history, notes and progress work without it.
- Alarm reliability depends on Android battery-optimisation and exact-alarm permissions; the settings page links to the relevant prompts.
- Generated questions are practice material, not verified official WBBSE questions, unless they come from a source you paste in.
- The offline planner uses deterministic rules for common phrasings (times, “tomorrow”, weekdays, “next week”, “in N days”, month dates, subject names); unusual phrasing is handled better with the local model loaded.
- The starter subjects, chapters and study windows are editable examples, not an official syllabus.
