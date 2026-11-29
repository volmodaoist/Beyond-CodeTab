import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// 此命令发布已提交的版本，不替维护者选版本号或提交工作区内容。
const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
  }).trim();
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

function release() {
  const { version, id } = json("manifest.json");
  const lock = json("package-lock.json");
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    id !== "beyond-code-tab" ||
    [json("package.json").version, lock.version, lock.packages[""].version].some(
      (value) => value !== version,
    )
  ) {
    throw new Error("请先统一 manifest、package 和 lockfile 的正式版本号。");
  }
  if (git("branch", "--show-current") !== "main" || git("status", "--porcelain")) {
    throw new Error("请先将发布变更提交到 main，确保工作区干净。");
  }
  const url = git("remote", "get-url", "--push", "--all", "origin");
  if (
    !/^(?:git@(?:github\.com|github-zizi):|https:\/\/github\.com\/)volmodaoist\/Beyond-CodeTab(?:\.git)?$/i.test(
      url,
    )
  ) {
    throw new Error("origin 的推送目标必须是 volmodaoist/Beyond-CodeTab。");
  }
  const tag = `refs/tags/${version}`;
  const head = git("rev-parse", "HEAD");
  if (git("ls-remote", url, tag)) {
    throw new Error(
      `远程标签 ${version} 已存在；不要移动它。请检查该版本的 Actions 或更新版本号。`,
    );
  }
  if (git("tag", "--list", version)) {
    if (git("rev-parse", `${tag}^{commit}`) !== head) {
      throw new Error(`本地标签 ${version} 指向其他提交，已停止。`);
    }
  } else {
    git("tag", version, head);
  }
  // 分支与标签同时成功或同时失败；远端 main 有独立提交时 Git 会拒绝，不强推。
  git("push", "--atomic", "origin", "HEAD:refs/heads/main", `${tag}:${tag}`);
  console.log(`已推送 ${version}（${head.slice(0, 8)}）。GitHub Actions 将构建并发布：`);
  console.log(`https://github.com/volmodaoist/Beyond-CodeTab/releases/tag/${version}`);
  console.log(
    "构建进度：https://github.com/volmodaoist/Beyond-CodeTab/actions/workflows/release.yml",
  );
}

try {
  release();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
