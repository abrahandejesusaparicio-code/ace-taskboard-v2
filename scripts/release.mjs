// Prepares a release in dist-release/: the two files that people download, and update.json, with
// which the apps already installed find out and update themselves (src-tauri/src/update.rs).
//
//   1. The new version goes in package.json, package-lock.json, src-tauri/tauri.conf.json,
//      src-tauri/Cargo.toml and src-tauri/Cargo.lock.
//   2. docs/news/<version>.json says what is new, in a few short sentences in each language.
//   3. scripts/build-apps.sh
//   4. node scripts/release.mjs, which publishes nothing: at the end it says how to.
//
// It signs with ~/.config/ace-taskboard/update-key.pem. Whoever has that file can send a program to
// every computer with this app, so it never goes in the repository. If it is lost, the computers
// stay with the version they have until someone installs another one by hand.

import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...path) => join(root, ...path);
const stop = (why) => {
  console.error(`No release: ${why}`);
  process.exit(1);
};
const run = (program, args, how = {}) => execFileSync(program, args, { maxBuffer: 1 << 30, ...how });

const { version } = JSON.parse(readFileSync(at("package.json"), "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version)) stop(`${version} is not a version like 2.10.0.`);
const said = {
  "src-tauri/tauri.conf.json": JSON.parse(readFileSync(at("src-tauri/tauri.conf.json"), "utf8")).version,
  "src-tauri/Cargo.toml": /^version = "(.+)"$/m.exec(readFileSync(at("src-tauri/Cargo.toml"), "utf8"))?.[1],
};
for (const [file, other] of Object.entries(said)) if (other !== version) stop(`${file} says ${other} and package.json says ${version}.`);

const newsFile = at("docs/news", `${version}.json`);
if (!existsSync(newsFile)) stop(`docs/news/${version}.json is missing: what is new, for the apps that will be offered it.`);
const news = JSON.parse(readFileSync(newsFile, "utf8"));
if (!news.es?.length || news.es.length !== news.en?.length) stop(`docs/news/${version}.json needs the same sentences in "es" and "en".`);

// ── the two apps

const program = at("src-tauri/target/release/ace-taskboard-v2");
const apk = at("dist-android/ace-taskboard-v2.apk");
for (const file of [program, apk]) if (!existsSync(file)) stop(`${file} is missing: run scripts/build-apps.sh first.`);
const opens = run(program, ["--version"]).toString().trim();
if (opens !== version) stop(`the program for Linux is ${opens}: run scripts/build-apps.sh again.`);

const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Android/Sdk");
const tools = readdirSync(join(sdk, "build-tools")).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1);
const badge = run(join(sdk, "build-tools", tools, "aapt2"), ["dump", "badging", apk]).toString();
const [, name, inside] = /^package: name='([^']+)'.*versionName='([^']+)'/m.exec(badge) ?? [];
if (name !== "com.ace.taskboard.v2" || inside !== version || /application-debuggable/.test(badge)) stop(`the Android app is ${name} ${inside}: run scripts/build-apps.sh again.`);

const HOME = "abrahandejesusaparicio-code/ace-taskboard-v2";
// Apps made to be tested talk to servers on this computer, and those made without the key above don't
// look for new versions. Neither goes out.
const insides = { [program]: readFileSync(program), [apk]: run("unzip", ["-p", apk, "lib/arm64-v8a/libapp_lib.so"]) };
for (const [file, bytes] of Object.entries(insides)) {
  if (bytes.includes("http://127.0.0.1:")) stop(`${file} was made for testing.`);
  if (!bytes.includes(`https://github.com/${HOME}/releases`)) stop(`${file} would never update itself: run scripts/build-apps.sh where update-key.pem is.`);
}

const out = at("dist-release");
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
copyFileSync(apk, join(out, "AceTaskboard-Android.apk"));
run("python3", ["-I", "-m", "zipfile", "-c", join(out, "AceTaskboard-Linux.zip"), "ace-taskboard-v2"], { cwd: at("src-tauri/target/release") });

// ── what the installed apps read

const file = (name) => {
  const bytes = readFileSync(join(out, name));
  return { name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
};
const signed = JSON.stringify({ version, news, files: { linux: file("AceTaskboard-Linux.zip"), android: file("AceTaskboard-Android.apk") } });
const key = createPrivateKey(readFileSync(process.env.ACE_UPDATE_PEM ?? join(homedir(), ".config/ace-taskboard/update-key.pem")));
const half = createPublicKey(key);
if (!process.env.ACE_UPDATE_PEM && half.export({ type: "spki", format: "der" }).subarray(-32).toString("base64") !== readFileSync(at("src-tauri/assets/update.pub"), "utf8").trim())
  stop("the key is not the one that the apps know (src-tauri/assets/update.pub).");
const by = sign(null, Buffer.from(signed), key);
if (!verify(null, Buffer.from(signed), half, by)) stop("the signature came out wrong.");
writeFileSync(join(out, "update.json"), JSON.stringify({ signed, by: by.toString("base64") }));

for (const name of readdirSync(out)) console.log(`${name.padEnd(28)}${(readFileSync(join(out, name)).length / 1024 / 1024).toFixed(1).padStart(6)} MB`);
console.log(`\nReady. To publish it, with its notes in a file:\n\n  gh release create v${version} -R ${HOME} --title "Ace Taskboard ${version}" --notes-file NOTES dist-release/*\n`);
