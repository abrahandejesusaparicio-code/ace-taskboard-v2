// Redraws every icon of the app from lib/logo.ts: desktop, website, Android and iOS.
// Usage: npm run icons (needs rsvg-convert and ImageMagick)
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOGO, LOGO_GREEN } from "../lib/logo.ts";

const root = join(import.meta.dirname, "..");
const icons = join(root, "src-tauri/icons");
const res = join(root, "src-tauri/gen/android/app/src/main/res");
const tmp = mkdtempSync(join(tmpdir(), "ace-icons-"));
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, stdio: "pipe" });

/** The letter, enlarged around the middle of the square and with thicker strokes if asked. */
const letter = (scale = 1, bolder = 0) =>
  `<path transform="translate(256 256) scale(${scale}) translate(-${scale > 1 ? 261 : 256} -${scale > 1 ? 244 : 256})" fill="#fff" stroke="#fff" stroke-width="${bolder}" stroke-linejoin="round" d="${LOGO}"/>`;
const tile = (radius) => `<rect width="512" height="512" rx="${radius}" fill="${LOGO_GREEN}"/>`;
const svg = (name, inner) => {
  const file = join(tmp, `${name}.svg`);
  writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1024" height="1024">${inner}</svg>`);
  return file;
};

const app = svg("app", tile(104) + letter());
const square = svg("square", tile(0) + letter());
// Below 64 pixels the strokes would fade away, so the letter grows and gets heavier.
const small = svg("small", tile(104) + letter(1.12, 9));
const tiny = svg("tiny", tile(104) + letter(1.22, 16));
const drawing = (size) => (size <= 24 ? tiny : size < 64 ? small : app);

const png = (file, size, out) => (run("rsvg-convert", "-w", String(size), "-h", String(size), file, "-o", out), out);
const ico = (out, sizes) => run("magick", ...sizes.map((s) => png(drawing(s), s, join(tmp, `${s}.png`))), out);

// Desktop, iOS and Android launcher. Android only shows the middle two thirds of its layers.
svg("fg", letter(2 / 3));
svg("bg", tile(0));
writeFileSync(join(tmp, "icon.json"), JSON.stringify({ default: "app.svg", bg_color: LOGO_GREEN, android_bg: "bg.svg", android_fg: "fg.svg", android_monochrome: "fg.svg", android_fg_scale: 68 }));
run("npx", "tauri", "icon", join(tmp, "icon.json"), "-o", join(tmp, "out"));
cpSync(join(tmp, "out/android"), res, { recursive: true });
rmSync(join(tmp, "out/android"), { recursive: true });
cpSync(join(tmp, "out"), icons, { recursive: true });
png(small, 32, join(icons, "32x32.png"));
ico(join(icons, "icon.ico"), [16, 24, 32, 48, 64, 256]);

// Website.
png(app, 512, join(root, "app/icon.png"));
png(square, 180, join(root, "app/apple-icon.png"));
for (const size of [192, 512]) png(app, size, join(root, `public/android-chrome-${size}x${size}.png`));
png(square, 512, join(root, "public/android-chrome-maskable-512x512.png"));
ico(join(root, "app/favicon.ico"), [16, 32, 48]);

// Android's notification icon: only the letter, almost as big as its 24 units.
const zoom = 0.0632;
writeFileSync(
  join(res, "drawable/ic_notify.xml"),
  `<!-- Made by scripts/icons.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <group android:scaleX="${zoom}" android:scaleY="${zoom}" android:translateX="${(12 - 262 * zoom).toFixed(2)}" android:translateY="${(12 - 243 * zoom).toFixed(2)}">
        <path android:fillColor="#FFFFFFFF" android:strokeColor="#FFFFFFFF" android:strokeWidth="13" android:strokeLineJoin="round" android:pathData="${LOGO}" />
    </group>
</vector>
`,
);
rmSync(tmp, { recursive: true });
console.log("Icons ready.");
