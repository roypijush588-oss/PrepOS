# PrepOS integration applied

- PrepOS is mounted inside the existing Plan-X application; the old Madhyamik Focus Overview, Planner, Exam Routine, Focus Timer, Progress, Board Updates and Settings remain in the host app.
- The app display name is PrepOS. The original Android application ID `com.madhyamikfocus.app` is intentionally preserved.
- PrepOS feature source lives in `src/prepos/`.
- The existing StudyAlarm plugin remains registered; GemmaRuntime is additionally registered.
- Pro notes, flashcards and quizzes can be imported from the Pro Zustand JSON export in PrepOS Settings. Plan-X data is migrated from the old IndexedDB/localStorage on first PrepOS load.

## Required before building

1. Review the added Kotlin 2.5.0 Gradle plugin and LiteRT-LM 0.21.0 dependency against the installed toolchain.
2. Compile and fix any API/version mismatches, run the web typecheck/build, then `npx cap sync android` and `./gradlew assembleDebug`.
3. Test the actual .litertlm artifact on target hardware. The native bridge is starter code, not a verified production runtime.
