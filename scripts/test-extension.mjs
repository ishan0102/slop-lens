// Give tests their own extension copy and loopback port; leave the installed helper alone.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
export async function testExtension(base) {
  const server = net.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), "slop-lens-test-")),
    folder = path.join(workdir, "extension"),
    stub = path.join(workdir, "stub"),
    artifacts = path.join(os.tmpdir(), "slop-lens-test-results");
  fs.mkdirSync(stub);
  fs.mkdirSync(artifacts, { recursive: true });
  fs.cpSync(
    path.resolve(
      base,
      process.env.SLOP_EXTENSION_SOURCE || ".output/chrome-mv3",
    ),
    folder,
    { recursive: true },
  );
  for (const file of fs.readdirSync(folder, { recursive: true })) {
    if (!/\.(js|json)$/.test(file)) continue;
    const target = path.join(folder, file);
    fs.writeFileSync(
      target,
      fs
        .readFileSync(target, "utf8")
        .replaceAll("127.0.0.1:18765", "127.0.0.1:" + port),
    );
  }
  return {
    folder,
    port,
    stub,
    artifacts,
    workdir,
    remove: () => fs.rmSync(workdir, { recursive: true, force: true }),
  };
}
