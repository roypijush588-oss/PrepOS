# PrepOS — Offline AI Study Companion

PrepOS is an offline-first study workspace for **WBBSE Class 10 (Madhyamik 2027)** students.
It brings two things into one installable app:

- **Madhyamik Focus** — a day-by-day study planner built around a detailed weekly routine, the exam routine, a focus timer with alarm sounds, progress analytics and an exam checklist.
- **PrepOS workspace** — an adaptive planner, a local Gemma tutor, MCQ/written practice and mock tests, spaced revision and progress insights, plus a notes/flashcards library (the "PRO" tools).

Everything is stored on the device (IndexedDB with a localStorage fallback) and the app works without a network connection. The AI tutor runs on-device through LiteRT-LM on Android — there is no cloud AI fallback.

## Features

| Area | What it does |
| --- | --- |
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
- The web build runs fine without the native bridge. The AI Tutor, notes and flashcard generation need an imported `.litertlm` model on an Android device (Settings → Gemma runtime).

## Project layout

```
src/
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
- The starter subjects, chapters and study windows are editable examples, not an official syllabus.
