# WorkManager (the Moodle watcher) creates these two by name. Since Android's build tools 9
# the optimizer drops a constructor nobody calls directly, and the app closed on start.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.InputMerger { <init>(); }
