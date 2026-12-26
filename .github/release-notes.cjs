const fs = require("node:fs");

function releaseNotes(changelog, version, repository) {
  const sections = changelog
    .replace(/\r\n/g, "\n")
    .split(/^##[ \t]+/m)
    .slice(1)
    .filter((section) => section.split(/\s+/, 1)[0] === version);
  if (sections.length !== 1)
    throw new Error(`CHANGELOG.md에 ${version} 항목이 정확히 하나 있어야 합니다.`);
  const body = sections[0].split("\n").slice(1).join("\n").trim();
  if (!body) throw new Error(`CHANGELOG.md의 ${version} 본문이 비어 있습니다.`);

  const root = `https://github.com/${repository}/blob/main`;
  return [
    `## v${version} 변경 사항`,
    body,
    `[버전별 업데이트 내역](${root}/README.md#업데이트-내역) · [상세 변경 기록](${root}/CHANGELOG.md)`,
  ].join("\n\n");
}

if (require.main === module) {
  console.log(releaseNotes(
    fs.readFileSync("CHANGELOG.md", "utf8"),
    require("../package.json").version,
    process.env.GITHUB_REPOSITORY || "GGomgi/codex-extension-drawer",
  ));
}

module.exports = { releaseNotes };
