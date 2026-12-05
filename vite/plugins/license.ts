import fs, { readFileSync } from "node:fs";
import path from "node:path";

import checker from "license-checker";

import type { Plugin } from "vite";

function escapeHtml(string_: string): string {
  return string_
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// Vendored cleanEdge notice: license-checker only covers npm deps, so the
// vendored file's MIT notice is appended statically (header kept in sync with
// src/core/algorithm/cleanEdge.ts).
const VENDORED_LICENSES = `Package: cleanEdge (vendored in src/core/algorithm/cleanEdge.ts)
License: MIT
Repository: https://gist.github.com/torcado194/e2794f5a4b22049ac0a41f972d14c329
MIT LICENSE
Copyright (c) 2022 torcado

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
`;

export default function generateLicensePlugin(options: {
  outputDir: string;
}): Plugin {
  const distributionPath = options.outputDir || "dist";

  return {
    name: "vite-plugin-generate-license",
    apply: "build",
    async closeBundle() {
      try {
        const packages = await new Promise<checker.ModuleInfos>(
          (resolve, reject) => {
            checker.init(
              { start: process.cwd(), production: true },
              (error, packages) => {
                if (error) return reject(error);
                resolve(packages);
              },
            );
          },
        );

        let text = `Third-Party Licenses for This Project\n`;
        text += `Generated on: ${new Date().toISOString()}\n`;
        text += `\n===========================================\n\n`;

        const sorted = Object.entries(packages).toSorted(([a], [b]) =>
          a.localeCompare(b),
        );

        for (const [packageName, info] of sorted) {
          text += `Package: ${packageName}\n`;
          text += `License: ${info.licenses}\n`;
          if (info.repository) text += `Repository: ${info.repository}\n`;
          if (info.publisher) text += `Publisher: ${info.publisher}\n`;
          if (info.email) text += `Email: ${info.email}\n`;
          if (info.licenseFile) {
            const licenseFile = readFileSync(info.licenseFile, "utf8");
            text += `${licenseFile.trim()}\n`;
          }
          text += "\n" + "-".repeat(80) + "\n\n";
        }

        text += VENDORED_LICENSES;
        text += "\n" + "-".repeat(80) + "\n\n";

        const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Third-Party Licenses</title>
</head>
<body>
<pre>${escapeHtml(text)}</pre>
</body>
</html>
`;

        const outDirectory = path.resolve(process.cwd(), distributionPath);
        fs.mkdirSync(outDirectory, { recursive: true });
        fs.writeFileSync(
          path.join(outDirectory, "THIRD_PARTY_LICENSES.html"),
          htmlContent,
          "utf8",
        );
        fs.writeFileSync(
          path.join(outDirectory, "THIRD_PARTY_LICENSES.txt"),
          text,
          "utf8",
        );
        console.log(`✓ LICENSE files generated: ${outDirectory}`);
      } catch (error) {
        console.error("❌ Failed to generate license file:", error);
      }
    },
  };
}
