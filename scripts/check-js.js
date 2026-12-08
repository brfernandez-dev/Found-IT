
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const ignored = new Set(["node_modules", ".git", ".next", "coverage"]);
const files = [];

function findJavaScriptFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!ignored.has(entry.name)) {
                findJavaScriptFiles(path.join(directory, entry.name));
            }
        } else if (entry.isFile() && entry.name.endsWith(".js")) {
            files.push(path.join(directory, entry.name));
        }
    }
}

findJavaScriptFiles(root);

let failed = 0;

for (const file of files) {
    const result = spawnSync(
        process.execPath,
        ["--check", file],
        { encoding: "utf8" }
    );

    if (result.status !== 0) {
        failed++;
        console.error(`FAILED: ${path.relative(root, file)}`);
        console.error(result.stderr || result.stdout);
    }
}

console.log("\nJavaScript Syntax Check Summary");
console.log(`Total checked: ${files.length}`);
console.log(`Passed: ${files.length - failed}`);
console.log(`Failed: ${failed}`);

process.exitCode = failed > 0 ? 1 : 0;
