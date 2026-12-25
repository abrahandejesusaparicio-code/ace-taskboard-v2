#!/usr/bin/env bash
# Builds and installs the native apps, with the interface inside them (build-app-ui.mjs).
# Tasks stay in Supabase, shared by phone and computer. Moodle is read on the device, only the PDF
# import calls the website, and new versions come from GitHub.
#
#   scripts/build-apps.sh [desktop|android]             next to the old app, with its own data
#   scripts/build-apps.sh --replace [desktop|android]   takes the old app's place
#
#   desktop → ~/.local/bin and the applications menu      android → dist-android/*.apk
#
# Public build values: ~/.config/ace-taskboard/app.env (Supabase URL + anon key).
# Signing key: ~/.config/ace-taskboard/{release.jks,keystore.properties} (keep it: updates need the same key).
# update-key.pem, in the same folder, signs the releases (scripts/release.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."

NAME=ace-taskboard-v2 LABEL="Ace Taskboard V2" CONFIG='{}' WHAT=all
for arg in "$@"; do
  case "$arg" in
    --replace) NAME=ace-taskboard LABEL="Ace Taskboard" CONFIG='{"identifier":"com.ace.taskboard","mainBinaryName":"ace-taskboard"}'; export ACE_REPLACE=1 ;;
    desktop | android) WHAT="$arg" ;;
    *) sed -n '2,12p' "$0"; exit 2 ;;
  esac
done
K="$HOME/.config/ace-taskboard"
set -a; . "$K/app.env"; set +a
# What is only for testing never goes into an app that gets installed.
unset ACE_MOODLE_SIM ACE_UPDATE_SIM ACE_UPDATE_KEY ACE_UPDATES
# Only whoever publishes the releases makes apps that look for new versions. Any other one, with its
# own board or taking the old app's place, would end up being the published one.
if [ -z "${ACE_REPLACE:-}" ] && [ -f "$K/update-key.pem" ]; then export ACE_UPDATES=1; fi

if [ "$WHAT" != android ]; then
  npx tauri build --no-bundle --config "$CONFIG"
  mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/256x256/apps"
  install -m755 "src-tauri/target/release/$NAME" "$HOME/.local/bin/$NAME.new"
  mv "$HOME/.local/bin/$NAME.new" "$HOME/.local/bin/$NAME"
  install -m644 "src-tauri/icons/128x128@2x.png" "$HOME/.local/share/icons/hicolor/256x256/apps/$NAME.png"
  cat >"$HOME/.local/share/applications/$NAME.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=$LABEL
Comment=Materias, notas, tareas y horario
Exec=$HOME/.local/bin/$NAME
Icon=$HOME/.local/share/icons/hicolor/256x256/apps/$NAME.png
StartupWMClass=$NAME
Terminal=false
Categories=Education;Office;
EOF
  echo "listo: ~/.local/bin/$NAME"
fi

if [ "$WHAT" != desktop ]; then
  export JAVA_HOME="${JAVA_HOME:-/opt/android-studio/jbr}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
  NDK_HOME="$(ls -d "$ANDROID_HOME"/ndk/* | sort -V | tail -1)"
  BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
  export NDK_HOME PATH="$JAVA_HOME/bin:$PATH"
  npx tauri android build --apk --target aarch64
  PW=$(grep storePassword "$K/keystore.properties" | cut -d= -f2)
  mkdir -p dist-android
  "$BT/zipalign" -f -p 4 src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk dist-android/aligned.apk
  "$BT/apksigner" sign --ks "$K/release.jks" --ks-key-alias ace --ks-pass "pass:$PW" --key-pass "pass:$PW" --out "dist-android/$NAME.apk" dist-android/aligned.apk 2>/dev/null
  rm dist-android/aligned.apk
  echo "listo: dist-android/$NAME.apk"
fi
