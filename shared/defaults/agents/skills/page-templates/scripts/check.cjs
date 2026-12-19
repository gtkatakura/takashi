const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const fs = require("fs"), path = require("path"), os = require("os");
const shots = process.env.SHOTS || path.join(os.tmpdir(), "page-templates-shots");
const dir = path.join(__dirname,"..","templates");
(async () => { fs.mkdirSync(shots,{recursive:true});
  const b = await chromium.launch({ channel: "chrome" });
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".html"))) {
    for (const [vw, scheme] of [[1280, "light"], [1280, "dark"], [390, "light"]]) {
      const p = await b.newPage({ viewport: { width: vw, height: 900 }, colorScheme: scheme });
      const errs = [];
      p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
      p.on("console", (m) => m.type() === "error" && errs.push("console: " + m.text()));
      p.on("requestfailed", (r) => errs.push("reqfail: " + r.url()));
      await p.goto("file://" + path.join(dir, f));
      await p.waitForTimeout(300);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await p.screenshot({ path: shots+"/" + f.replace(".html", "") + "-" + vw + "-" + scheme + ".png", fullPage: vw === 390 ? false : true });
      console.log(f, vw, scheme, "overflow=" + overflow, errs.join(" | ") || "ok");
      await p.close();
    }
  }
  await b.close();
})();
