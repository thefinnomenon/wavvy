import { execFileSync } from "node:child_process";

const workerOnlyFiles = new Set([
  ".github/workflows/deploy-worker.yml",
  "Dockerfile",
  "compose.worker.yml",
]);

const workerOnlyPrefixes = ["server/worker/"];

function git(args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function hasCommit(ref) {
  if (!ref) {
    return false;
  }

  try {
    execFileSync("git", ["cat-file", "-e", `${ref}^{commit}`], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function changedFiles() {
  const currentSha = process.env.VERCEL_GIT_COMMIT_SHA || "HEAD";
  const previousSha = process.env.VERCEL_GIT_PREVIOUS_SHA;

  if (hasCommit(previousSha) && hasCommit(currentSha)) {
    return git(["diff", "--name-only", previousSha, currentSha])
      .split("\n")
      .filter(Boolean);
  }

  if (hasCommit("HEAD^")) {
    return git(["diff", "--name-only", "HEAD^", "HEAD"])
      .split("\n")
      .filter(Boolean);
  }

  return git(["show", "--name-only", "--format=", "HEAD"])
    .split("\n")
    .filter(Boolean);
}

function isWorkerOnly(file) {
  return (
    workerOnlyFiles.has(file) ||
    workerOnlyPrefixes.some((prefix) => file.startsWith(prefix))
  );
}

const files = changedFiles();

if (files.length > 0 && files.every(isWorkerOnly)) {
  console.log("Skipping Vercel build: only worker-only files changed.");
  process.exit(0);
}

console.log("Running Vercel build: web or shared files changed.");
process.exit(1);
