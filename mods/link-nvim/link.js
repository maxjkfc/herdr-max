// Ctrl/Cmd-click a file path in a terminal: open it in Neovim in a new split to the
// right, at its line and column when the path carries them. The app resolves the path
// (~ and relative to the terminal's cwd) and only offers existing files; URLs and
// links on other machines pass to the default handler (the browser, or nothing).
import { run } from "herdr";

export async function handleLink(click) {
  if (click.source?.machine) return "pass";
  const link = click.link ?? {};
  if (!link.path) return "pass";
  const argv = ["nvim", link.path];
  if (link.line) {
    if (link.column) argv.push("-c", `call cursor(${link.line}, ${link.column})`);
    else argv.push(`+${link.line}`);
  }
  run("terminal.open", { argv, place: "right", ...(click.source?.cwd ? { folder: click.source.cwd } : {}) });
  return "handled";
}
