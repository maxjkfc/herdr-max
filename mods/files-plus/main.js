// A lazy file browser for the focused pane's folder, with bounded read-only previews. Fork of Herdr's `files`, plus
// buttons that open the file (or folder) in Finder, Zed or Chrome.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, home, readTextFile, writeTextFile, watchFolder, theme, settings, window, notify, props, openOverlay, closeOverlay } from "herdr";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

const ico = (name, size, color) => svg(`mods/files-plus/icons/${name}.svg`).size(size).flex_none().when(Boolean(color), el => el.text_color(color));
// `open` is on every Mac and finds the apps by name; a file is revealed (selected) in Finder, a folder is opened.
// A plain promise, not cx.spawn: the right-click menu closes its own view right after the click.
function openPath(app, abs, isFile) {
  const args = app === "finder" ? (isFile ? ["-R", abs] : [abs]) : ["-a", app === "zed" ? "Zed" : "Google Chrome", abs];
  exec("open", args).catch(e => ({ code: 1, stderr: String(e) })).then(r => {
    if (r.code !== 0) notify({ title: "開啟失敗", body: (r.stderr || r.stdout || "").trim().slice(0, 200) || args.join(" "), level: "error" });
  });
}

// Moves to the Trash (recoverable, Finder's Put Back works): `trash` ships with macOS 14+. Same plain-promise reason as openPath.
function trashPath(abs) {
  exec("trash", [abs]).catch(e => ({ code: 1, stderr: String(e) })).then(r => {
    if (r.code === 0) notify({ title: "已移到垃圾桶", body: abs.split("/").pop(), level: "success" });
    else notify({ title: "無法移到垃圾桶", body: (r.stderr || r.stdout || "").trim().slice(0, 200) || abs, level: "error" });
  });
}

// A new empty file or folder `name` inside `dir`. Throws a short message the dialog shows.
async function createEntry(dir, name, folder) {
  if (!name || name.includes("/") || name === "." || name === "..") throw new Error("Use a plain name, without /");
  const abs = `${dir}/${name}`;
  const taken = await exec("sh", ["-c", '[ -e "$1" ] || [ -L "$1" ]', "files", abs]);
  if (taken.code === 0) throw new Error(`${name} already exists`);
  if (folder) {
    const r = await exec("mkdir", [abs]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot create the folder");
  } else await writeTextFile(abs, "", null);
}

// The menu is its own view with no tree state, so it is given the root; `shown` is the folder as the dialog names it.
function openAsk(folder, dir, root) {
  openOverlay({ mod: "files-plus", kind: "dialog", width: 380, height: 196, props: { ask: { folder, dir, shown: dir.startsWith(root + "/") ? dir.slice(root.length + 1) : "" } } });
}

export default class Files extends View {
  init(_props, cx) {
    // The right-click menu is this mod opened as a popup, told so by props.
    const pr = props() ?? {};
    if (pr.menu) { this.menu = { ...pr.menu, overlay: pr.overlay }; return; }
    // The New file / New folder dialog is this mod opened as a dialog.
    if (pr.ask) {
      this.ask = { ...pr.ask, overlay: pr.overlay }; this.text = ""; this.askError = null;
      this.input = InputState.new({ value: "" });
      this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.askError = null; cx.notify(); });
      this.input.on("submit", (_e, cx) => this.submit(cx));
      this.inputFocused = true;
      this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
      this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
      this.handle = cx.focus_handle();
      return;
    }
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.sel = null; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // An image can only be drawn from the app's own folder, so it is copied there (one preview at a time, 20 MB at most).
  showImage(path, cx) {
    const ext = path.split(".").pop().toLowerCase(), n = (this.imageN = (this.imageN ?? 0) + 1);
    const rel = `data/files-plus/preview-${n}.${ext}`, context = this.context, src = `${this.root}/${path}`;
    cx.spawn(async cx => {
      try {
        const script = 'dir=$(dirname "$2"); mkdir -p "$dir" && [ "$(wc -c < "$1")" -le 20971520 ] && rm -f "$dir"/preview-* && cp "$1" "$2"';
        const r = await exec("sh", ["-c", script, "files", src, `${home()}/.config/herdr-app/${rel}`]);
        if (this.file !== path || !this.current(context)) return;
        if (r.code === 0) this.image = rel; else this.fileError = "Cannot preview this image (too large or unreadable)";
      } catch { if (this.file === path) this.fileError = "Cannot preview this image"; }
      finally { cx.notify(); }
    });
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null; this.image = null;
    if (!path || !cx) return;
    if (!this.on && IMAGES.has(path.split(".").pop().toLowerCase())) { this.showImage(path, cx); return; }
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(under(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  // What the open buttons act on: the file being viewed, else the folder last clicked, else the root.
  target() {
    const rel = this.file ?? this.sel ?? "";
    return { rel, abs: rel ? `${this.root}/${rel}` : this.root, isFile: Boolean(this.file) };
  }

  openWith(app) {
    const { abs, isFile } = this.target();
    if (abs && !this.on) openPath(app, abs, isFile);
  }

  // Right-click on a row (or the empty area: the root): a small menu at the pointer for that entry, not just the selected one.
  // New file / New folder go inside a folder, or beside a file; the root cannot be trashed.
  openMenu(abs, isFile) {
    if (!this.root || this.on) return;
    const rows = 6 + (abs === this.root ? 0 : 1);
    openOverlay({ mod: "files-plus", kind: "popup", width: 200, height: rows * 34 + 8 + 9, at: "pointer",
      props: { menu: { abs, isFile, root: this.root, dir: isFile ? abs.slice(0, abs.lastIndexOf("/")) : abs, trash: abs !== this.root } } });
  }

  submit(cx) {
    const a = this.ask, name = this.text.trim();
    cx.spawn(async cx => {
      try { await createEntry(a.dir, name, a.folder); closeOverlay(a.overlay); }
      catch (e) { this.askError = String(e.message ?? e).replace(/^Error: /, ""); cx.notify(); }
    });
  }

  renderAsk(t) {
    const a = this.ask;
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("files-ask").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(a.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(a.folder ? "New folder" : "New file"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).truncate().child(`in ${a.shown || "the root folder"}`))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(this.askError ? t.blocked : this.inputFocused ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(div().pt(6).h(22).text_size(11.5).text_color(t.blocked).child(this.askError ?? ""))
      .child(h_flex().pt(8).gap(8).justify_end()
        .child(button("fa-cancel", "Cancel", false, () => closeOverlay(a.overlay)))
        .child(button("fa-create", "Create", true, (_e, cx) => this.submit(cx))));
  }

  renderMenu(t) {
    const m = this.menu;
    const item = (id, icon, color, label, on_click) => h_flex().id(id).h(34).px(10).gap(8).items_center().rounded(6).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { on_click(cx); closeOverlay(m.overlay); })
      .child(ico(icon, 14, color)).child(div().text_size(13).child(label));
    return v_flex().id("files-menu").size_full().p(4).bg(t.popover).text_color(t.foreground)
      .child(item("fm-finder", "folder", t.ansi3, m.isFile ? "Reveal in Finder" : "Open in Finder", () => openPath("finder", m.abs, m.isFile)))
      .child(item("fm-zed", "code", t.ansi4, "Open in Zed", () => openPath("zed", m.abs, m.isFile)))
      .child(item("fm-chrome", "globe", t.ansi6, "Open in Chrome", () => openPath("chrome", m.abs, m.isFile)))
      .child(item("fm-copy", "copy", t.muted, "Copy path", cx => cx.write_to_clipboard(m.abs)))
      .child(div().h(1).my(4).bg(t.border))
      .child(item("fm-new-file", "file-plus", t.ansi2, "New file…", () => openAsk(false, m.dir, m.root)))
      .child(item("fm-new-folder", "folder-plus", t.ansi2, "New folder…", () => openAsk(true, m.dir, m.root)))
      .when(m.trash, el => el.child(item("fm-trash", "trash", t.ansi1, "Move to Trash", () => trashPath(m.abs))));
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { this.sel = entry.dir ? path : prefix; entry.dir ? this.toggle(path, cx) : this.show(path, cx); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openMenu(`${this.root}/${path}`, !entry.dir); })
        .child(entry.dir ? svg(`mods/files-plus/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/files-plus/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (this.menu) return this.renderMenu(theme());
    if (this.ask) return this.renderAsk(theme());
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null;
    const bare = props()?.bare === true;
    const target = this.target(), local = Boolean(this.root) && !this.on;
    // An icon in the app's color and its name (apps are named the same in every language); the tooltip has the rest.
    const open = (id, label, app, icon, color) => div().id(id).h(24).px(8).gap(5).flex().items_center().flex_none().rounded(6).border_1().border_color(t.border)
      .text_size(12).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`用 ${label} 開啟 ${target.rel || "這個資料夾"}`).on_click((_e, cx) => this.openWith(app, cx)).child(ico(icon, 14, color)).child(label);
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
      // Open the file being viewed, else the folder last clicked, else the root: in Finder, Zed or Chrome (this computer only).
      .when(local, el => el.child(h_flex().flex_none().h(36).px(14).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(target.rel || ico("folder", 14, t.ansi3)))
        .child(open("files-open-finder", "Finder", "finder", "folder", t.ansi3))
        .child(open("files-open-zed", "Zed", "zed", "code", t.ansi4))
        .child(open("files-open-chrome", "Chrome", "chrome", "globe", t.ansi6))))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).on_mouse_down("right", () => this.openMenu(this.root, false)).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file) && Boolean(this.image), el => el.child(div().id("files-image").flex_1().min_h(0).p(12).flex().items_center().justify_center().overflow_hidden()
        .child(image(this.image).max_w_full().max_h_full())))
      .when(Boolean(this.file) && !this.image, el => el.child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
