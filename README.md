# herdr-max

A customized [Herdr](https://herdr.dev) desktop layout (`main-custom`) and mod suite designed for multi-repo workspaces, issue-driven Git worktrees, TUI-style `Ctrl+A` prefix navigation, multi-account AI quota tracking, and lightweight system telemetry.

![herdr-max preview](preview.png)

---

## Features / 核心功能

### 1. `spaces-plus` — Unified Spaces & Worktrees Tree with Live Agent & Issue Badges
- **Automatic Worktree Nesting**: Nests linked Git worktrees (`~/.herdr/worktrees/<repo>/<branch>`) directly under their parent Space, decided by repo identity (`mods/spaces-plus/nest.js`): the Space a worktree was opened from, else the Space on the same repo (same machine), else a Space named like the repo, else an umbrella folder holding the repo (never `$HOME`). Worktrees of a repo whose main checkout is not open sit under one dimmed repo row (click it to open the repo). A repo whose `.git` lives elsewhere (`--separate-git-dir`, e.g. an Obsidian vault in iCloud) is a plain Space, not a worktree.
- **Live Agent Status Pill**: Shows which coding agent (`omp`, `claude`, `codex`, etc.) is active inside each Space/Worktree and its real-time status (`working`, `blocked`, `done`, `idle`).
- **Dynamic Issue Binding**: Displays the currently bound GitHub Issue (`🎯 #235 ...`) on a second line under each Worktree. Click the badge (or press `Ctrl+A` → `i`) at any time to switch or rebind the Issue as your work evolves.
- **Per-agent rows**: a Space with two or more agents lists them underneath, one row each: status light, the agent's program icon (from `programs.json` / the built-in program table, a generic bot icon when it has none), agent name, and a `wt` chip (linked git worktree, shows its branch) or a `path` chip (plain checkout, shows the folder relative to the Space). Click a row to jump to that agent's pane; click the `▾ omp×3` badge to fold / unfold the list (remembered across restarts). A worktree is told apart from a plain path by the agent pane's own cwd, so agents in a worktree made inside one Space are labelled correctly.
- **Needs-you word on the pill**: when a Space's most urgent agent is `blocked` or `done`, its pill reads `omp · needs you` (red) or `omp · done` (blue); working and idle stay a bare `omp`. Together with the Agents panel this answers both "which project" (Spaces) and "which agent" (Agents).
- **Log in button on a remote machine**: when a machine's header says `needs login`, a **Log in** button next to it opens a new tab running `hc machine login <name>`. Type the password or code there, then press Enter to close the tab (it waits so you can read an error). The state refreshes within 15 s.
- **Pinned Spaces**: hover a Space row and click the pin to keep it (with its worktrees) at the top of its machine's list; click it again to unpin. Remembered across restarts by Space id. Worktree and repo rows cannot be pinned.
- **Zero-Friction Worktree Auto-Cleanup**: Whenever the set of open Spaces/panes changes (e.g. you close a Worktree Space with `Cmd+W`, `Ctrl+A` → `x`, or `exit`), `~/.herdr/worktrees` is scanned and clean worktrees that are no longer open are removed in the background (`git worktree remove` + `git branch -d`). If uncommitted files or unpushed commits exist, a safety dialog prompts before anything is deleted.
  - **Merged work counts as pushed**: a worktree whose HEAD is already in `origin/<default>` (normal merge / fast-forward), or whose GitHub PR was **squash/rebase-merged** with exactly this head commit (checked with `gh pr list --state merged`, 8s timeout), is cleaned without a prompt and its local branch is deleted with `-D` (`-d` refuses squash-merged branches). Dirty worktrees always still prompt.
  - Only worktrees under `~/.herdr/worktrees/<repo>/<branch>` are scanned, so create worktrees there (`git worktree add ~/.herdr/worktrees/<repo>/<branch> -b <branch> origin/main`) to have them cleaned automatically.

### 1b. `agents-plus` — Agents Panel with Header Counts (`Ctrl+A` → `I`)
- Cloned from Herdr's `agents` (the sections `Needs you` / `Done` / `Working` / `Idle` and priority ordering are Herdr's). It adds:
  - **Counts in the header**: a red `2` chip (needs you) and a `● 1` (done) next to the title, with a tooltip each, so a waiting agent shows even when its section is folded. The bottom bar (`workspace-status-plus`) also counts `done` now, not only blocked.
  - **Session tags under each row** (omp, Claude Code, Codex): a second line of small tags with the machine, task progress (`7/7`), the PR it opened (`#52`, click opens it), context once it passes `60%`, and the first warning (same rules as the `agent-info` status block; hover for all). Only warnings and context at `85%`+ are colored. Idle agents stay one line unless a warning applies. The focused agent's row is framed. Numbers refresh every `15s` while the window is active and the list is wide enough to show them, one run per machine.
  - **Dock badge**: while any agent is blocked, the macOS Dock icon carries a red count of how many need you, so a waiting agent shows even with the window minimized or covered (Herdr app 0.1.16+ `setBadge`).
- **`Ctrl+A` → `I` (`Shift+I`)** jumps to the agent that needs you most: blocked before done, the most recent first. Herdr turns `done` into `idle` once you look at it, so a seen agent is not picked again. Nothing happens when no agent is waiting.

### 1c. `agent-board` — Every Agent on One Screen (`Ctrl+A` → `B`)
- For when many agents run at once and each one handles several issues: one dialog (92% × 90% of the window) drawn as an office, a character at a desk per agent. Open it with the **Office** button at the right of the tab bar (it shows how many agents wait for you), the agent count in the status bar, `Ctrl+A` → `B` (`Shift+B`), the screen button in the Agents header, or **Agent board** in the command palette.
- **Each agent is one of a cast of twelve** painted in watercolor (ten people, a fox and a cat, each in five poses; original characters in a Ghibli-inspired storybook style, made with an image model and kept as `mods/agent-board/art/*.webp`). Which one comes from the agent's terminal address, so it is the same every time, and no two agents share a character until all twelve are taken.
- **Two skins**: watercolor (the default), a cottage room, and **8-bit**, an office: the same twelve characters as pixel sprites (`mods/agent-board/art8/*.webp`) on carpet tiles, with city windows, a whiteboard, a shelf of binders, a copier, a water cooler, a coffee counter and a vending machine. In the 8-bit office **the idle walk about** instead of sitting down: each paces the break area in front of the furniture, two steps in turn, wearing its title on a name plate (hover for the rest, click for the conversation). It is all native animation, so nothing redraws while they walk. The button with the skin's name in the board's header, or `v`, switches; the choice is kept across restarts, and a seat keeps its character in both. `agent-board.close` and `agent-board.style` do the same from a key binding or `herdr-app do` while the board is open.
- **The room** is a painting on paper, so it is light whatever the theme: a back wall with windows (day from 06:00 to 18:00, night otherwise), a cork board, the time and a picture; desks in rows for the agents that have work or news, drawn as large as they all fit (up to 3.2×) with the leftover height as aisles; and a lounge at the bottom with a bookshelf, plants, a sofa with a sleeping cat, a stove with a kettle and a tea cabinet.
- **State decides where a character is**, as in the agent offices people share (Pixel Agents, whatsmyagentdoing, Star Office UI): working, needing you or just finished, it is at a desk; **idle, it leaves the desk for the lounge** and sits there with a cup of tea, its title and Space under it (the lounge takes a third of the floor then, and its furniture makes way when many rest). Desks are ordered by Space name, then terminal; the header counts who is resting.
- **Rooms**: the desks of one Space (by name, so the same project on several machines is one room) stand on one washed patch of floor, and the first carries the Space's door plate.
- **A character's pose shows its state**: working, it types (and sways a little); **needing you, it raises its hand**, hops, and its bubble gets a `!`; finished, it cheers under a check. The bubble right above it says what it is doing now (the step it reports), what it asks, or the first paragraph of its last reply, and while it works a tag on the bubble's corner names the tool and what it works on (`edit main.js`, `bash bun test`, `task`). Under the desk: the seat's number (`1`–`9`) and what the agent is on now; the agent's icon, tab, machine and time in that state; and a bar of how full its context is (green, yellow from `60%`, red from `85%`).
- **What it is on now is read from the session, not from its title.** omp names a session once and renames it only when it re-plans (the tag before the colon never changes), so after a few topics the title is about an old one. The line is, the first that applies: the newest issue or PR that is still open and is the session's own business (it opened, reopened or readied it, or one of your last two instructions names it), as `#123` and its GitHub title; else your latest instruction with something to it (24 characters or more; else the longest of the last five), in `「」`; else the session's title. Hover the line for where it came from and the session's own title; the conversation window shows that title beside the Space.
- **Sub-agents at work** sit by the desk as little sprout helpers, up to three and then `+N`; hover for their names. These are the other session files the agent holds open (omp and Codex; Claude Code holds none open, so it shows none).
- **Click a character** (or `Enter`) for the conversation window: your last five instructions, newest first, each followed by what the agent answered (its last text before your next instruction, shortened); then **任務** done / total, the task in progress and each phase's progress; the issues and PRs; a line to answer on; and a footer with the folder, the PR it opened, context from `60%`, cost and warnings (the same rules as the Agents rows). **前往** or `Enter` there goes to the agent's terminal.
- **Answering from the window**: click the line (or press `i`), type, `Enter`: the text goes to the agent's terminal with `hc send`, as if typed there. An agent waiting at a question or a permission dialog can't be answered this way (the window says so): go to its terminal.
- **Issues and PRs come from the session log**, not from a binding, so one agent can carry many: the numbers in `gh issue|pr <verb> <n>` commands, the URLs `gh issue create` / `gh pr create` printed, omp's `issue://` / `pr://` reads, and the `#123` and GitHub URLs in your own instructions. The session's last 40 are kept; the window lists the 10 most recent and the numbers of the rest. A bare number is read as one of the repo the session names most (`-R`, URLs), else of the folder's `origin`.
- **Titles and Open / Merged / Closed** are asked from GitHub: one `gh api graphql` call per machine and repo, only while the board is open, kept in `localStorage` and asked again after 10 minutes (open) or 6 hours (merged, closed, not found). It runs on the agent's machine as the account its folder's nearest `.envrc` names (`gh auth token --user NAME`, as in the Git panel), else gh's active one. Without an answer a line shows the number and what this session did to it (這裡開的 / 這裡合併 / 這裡關閉); a `#n` that is neither an issue nor a PR is dropped.
- **Keys**: `h` `j` `k` `l` or the arrows move between seats (down from the last row of desks goes to the lounge), `Enter` / `Space` opens the selected agent's conversation, `1`–`9` go straight to that agent's terminal (desks are numbered first, then the lounge), `r` reads again, `Esc` / `q` closes. In the conversation window: `Enter` goes to the agent, `i` starts typing to it (`Esc` stops), `←` / `→` (`h` / `l`) turn to the neighboring agents, `Esc` / `q` or a click outside returns to the office; clicking an issue or PR line opens it in the browser.
- Reads the same saved session summaries as the Agents rows and the Agent panel (`probe.js`, mirrored here too), every `10s` while the board is open and the window active. omp, Claude Code and Codex; the issue / PR reading was checked against real omp sessions only (for Claude Code and Codex it reads the shell commands those logs already gave, not checked against a recorded session).

### 2. `worktree-plus` — Multi-Repo & GitHub Issue Worktree Manager (`Ctrl+A` → `G`)
- **Umbrella Workspace Support**: If your current Space is a parent folder containing multiple Git repositories, Step 1 lets you pick which sub-repository to branch from.
- **3 Branch Creation Modes**:
  1. **Timestamp (`omp` style)**: `wt/YYYYMMDD-HHMMSS` (press `Enter` immediately without typing).
  2. **GitHub Open Issues**: Fetches open issues via `gh issue list` (automatically honoring `.envrc` / `direnv` per repo) and generates `feat/issue-<N>-<slug>` or `fix/issue-<N>-<slug>`.
  3. **Custom Branch Name**: Type any branch name directly.
- **Switch / Rebind Issue Mode (`Ctrl+A` → `i`)**: Re-assign any open Worktree or Space to a different GitHub Issue or custom task note on the fly.

### 3. `status-quota` — Adaptive Bottom-Left Multi-Account Quota Panel (`Ctrl+A` → `u`)
- **Real-Time Multi-Account Quotas**: Reads **Claude** (OAuth 5h/7d), **Codex** (5h/7d + credit balance), and **multiple Google Gemini / Antigravity accounts** (`5h`, `7d`, `Argon`) from `~/.omp/agent/agent.db` and local credentials.
- **Spacious Two-Tier Cards**: Separates provider/account headers from per-window progress bars so account names and percentages never truncate.
- **3-Way Height Control**:
  - Auto-resizes (`layout.resize`) to fit all active provider cards without clipping.
  - Mouse-draggable top divider inside the sidebar.
  - Click the `▾ Quotas` header to collapse/expand (`28px` folded rail).
- **Detail Drawer**: Click any card or press `Ctrl+A` → `u` to open the full countdown popup with exact reset timestamps.

### 4. `workspace-status-plus` + `system-monitor` — Bottom Bar with macOS Telemetry (powered by `macmon`)
- Right side of the bottom status bar shows live `CPU %`, `GPU %`, `TEMP`, `RAM used/total GB (%)`, and `SSD free GB`, sampled with [`macmon`](https://github.com/vladkens/macmon) (`brew install macmon`, Apple Silicon only; found via PATH plus both Homebrew prefixes) plus `df`.
- Polls only when the Herdr window is active (default every 8s; the first poll is immediate).
- **Click the readout** to open the `system-monitor` popup: CPU / GPU / RAM tiles, SSD, temperature, power, fans, and local / Tailscale / public IPv4 (the public IP is looked up through `api.ipify.org` only when the popup opens or is refreshed).
- The popup also sets the **refresh interval** (2s / 5s / 8s / 15s / 30s / manual) and has buttons that open **Activity Monitor** or **macmon** in a new Herdr tab.

### 4a. `machine-monitor` — Uptime and Load of Other Machines (sidebar, above Quotas)
- One block in the sidebar lists the machines you pick (from `hc machine ls`): a status dot, **uptime** (`up 4d 21h`), **Load** (1-minute load average), **GPU %** (when the machine has a readable GPU), **RAM %** and **SSD %**. Colors go green / amber / red by load per core, RAM and disk. Hover a row for cores, 1/5/15-minute load, total RAM and free disk. A machine that cannot be reached shows the error instead.
- **Click a row** for a details popup: Load / RAM / SSD tiles with bars, one **GPU** card per GPU (utilisation bar, VRAM and temperature where reported), uptime with the boot time, load average (1 / 5 / 15 min), RAM and SSD used / total / free, and the **five busiest processes by CPU and by memory**, plus OS, kernel and hostname. It reads that machine every `5s` while open (`↻` or `r` refreshes now, `Esc` / `q` closes). The process lists come from `ps` run on that machine; a machine whose `ps` lacks `-o pcpu=,pmem=,comm=` (e.g. BusyBox) shows no processes.
- **Warnings** (a `warning` notification, 15 s): a machine's **SSD reaches 92%**, and a machine has been **up 28 days or more** (the row's `up …` and the popup's uptime turn amber from then on; the SSD figure turns amber 12 points under the line and red at it). Each fires once when it starts to hold: SSD again only after it has dropped 2 points under the line, uptime again only after a reboot. What was already announced is remembered across restarts (`localStorage` `machine-monitor.alerts`).
- **Choose which machines and the warning lines**: click the **⚙ 設定** button in the block's header. Machines that are not in its list must first be registered with Herdr (the sidebar's **Add machine**, or `hc machine add <name>`); the picker says so under the list. The top is a checklist of the registered machines (saved in `shared("machine-monitor.machines")`; on first run it watches the machines registered at that moment, and machines you never tick are never contacted). Each ticked machine also has a **移除** button: it asks `不再監控？` with **確定** / **取消** and only then unticks it (it stops the monitoring only; the machine stays registered with Herdr, so `hc machine rm` is a separate step). Under it, `SSD 用量達` (50–99%, `−5 −1 +1 +5`, default 92) and `開機超過` (1–365 days, `−7 −1 +1 +7`, default 28) set the two lines for every machine, and `同步間隔` (10–600 s, `−30 −10 +10 +30`, default 30) is how often the sidebar reads each machine (saved in `shared("machine-monitor.limits")`; defaults in `mods/machine-monitor/alerts.js`). Lowering a line below a machine's current value notifies on the next poll.
- Reads run on each machine through herdr-core (`exec(..., { on })`), one small POSIX `sh` script (`mods/machine-monitor/probe.js`) for Linux or macOS: nothing to install there. GPU: `nvidia-smi` on Linux (else AMD's `/sys/class/drm` counters), `ioreg` on macOS (utilisation only; unified memory has no VRAM figure); a machine with neither shows no GPU. Polls every `30s` by default (`同步間隔` in ⚙), only while the window is active. macOS RAM counts free + inactive + speculative pages as available, so it can read a little higher than Activity Monitor's "Memory Used".
- **Fold like Quotas**: click the header (chevron + `Machines`) to fold the block to its header; folded, each machine shows as one status light next to the title and the `⚙ 設定` button stays. Polling and warnings keep running while folded. The state is remembered across restarts (`localStorage` `machine-monitor.folded`).
- **The block sizes itself to the number of machines** (when unfolded; header + `42px` per row, via `layout.resize`; `120px` in `layouts/main-custom.json` is only the starting value). It stops growing at 6 machines and scrolls beyond that, so the Spaces and Agents lists keep their room. Ticking or unticking a machine in ⚙ resizes it at once.

### 4b. `toast-plus` — Restyled Notifications
- Rounded card with a level-colored border, accent strip, and icon badge. It is not a copy of Herdr's `toast` any more: `layouts/main-custom.json` selects it with the root key `"toast": "toast-plus"` (Herdr 0.1.15+), so Herdr updating or resetting its shipped `toast` does not touch it. Where a toast appears is decided by Herdr and cannot be changed from a mod.

### 5. `tmux-prefix` & `picker-copy` — Herdr TUI (`Ctrl+A`) Keybindings
- Brings Herdr TUI's `Ctrl+A` prefix workflow to Herdr App, reading bindings dynamically from `keys.json` (`mod:tmux-prefix`).
- Includes repeatable pane navigation (`h/j/k/l`), space/tab switching, side panel toggles (`f` for Files, `d` / `r` / `o` for Git Panel → Changes / Graph / PRs·Issues·CI), and `Ctrl+J/K` / `Ctrl+N/P` list navigation across pickers.

### 6. `git-graph` — Branch / Merge Route Map in the Right Panel (`Ctrl+A` → `r`)
- Draws the commit graph (lanes, merge curves, merge rings) of the repo under the focused pane, newest first (latest 500 commits).
- Ref chips per commit: `HEAD`/current branch, local branches, `origin/*` remotes, tags.
- Header toggle switches between **All branches** (local + remote + tags) and **HEAD only**; `↻` forces a refresh. The graph also auto-refreshes every 6s when refs change.
- Click a commit to open its detail drawer: hash, author, date, message body, changed files (first-parent diff for merges).
- **Right-click a commit → menu**: **顯示詳細資訊** opens an 88% × 92% dialog like the PR one: header (hash, ref chips, subject, author, date, parents), the full message, the changed files as a folder tree on the left (collapsible folders, `+N −N` per file, a filter box, `j`/`k` to switch) and the selected file's diff on the right (first-parent diff for merges, root diff for the first commit; the **配色** button cycles the diff colors). The menu also copies the full hash or the subject.
- Lives inside the unified **Git** right-hand panel (`Changes` | `Graph` | `PRs` | `Issues` | `CI`). The tab bar (`tabs-plus`) keeps three panel buttons: **Files**, **Git** and **Agent**, and next to them **Office**, which opens the Agent board.

### 7. `git-hub` & `git-remote` — Unified Git Panel (`Changes | Graph | PRs | Issues | CI`) & Issue-to-Worktree (`Ctrl+A` → `o`)
- Consolidates local working-tree diff (`Changes`), branch route map (`Graph`), and the GitHub side (`PRs`, `Issues`, `CI`; the repo overview, Milestones and Projects sit behind them) under a single **Git** button in the top-right tab bar (`mods/git-hub` switcher + `mods/git-remote`). The PRs / Issues / CI tabs are one mod, `git-remote`; "Remote" is only that mod's name, not a tab. `git-remote` was called `github` before; `install.sh` leaves an old `~/.config/herdr-app/mods/github` in place, delete it by hand after upgrading.
- **Platform detection**: the sync row shows a chip with the platform of `origin` (GitHub, GitLab, Bitbucket, Codeberg, Gitea/Forgejo, Azure DevOps, SourceHut, AWS CodeCommit, GitHub Enterprise; any other host shows its hostname), decided from the remote URL's host only (`mods/git-remote/platform.js`, no network). Only GitHub is wired up for PRs / Issues / CI (through `gh`): in a GitLab, Bitbucket, … folder the PRs / Issues / CI tabs say which platform they found and that it is not supported yet, instead of a misleading "gh not found" / "no GitHub repo" message. `Changes`, `Graph` and Pull work on any platform.
- **Per-folder GitHub account**: with more than one account logged in to `gh`, the PRs / Issues / CI tabs act as the account of the focused folder instead of gh's single global "active" one (which any process can flip with `gh auth switch`). Order: the account picked from the dropdown on the chip in the filter row (lists **auto** and every logged-in account with the current one ticked; remembered per space folder and its subfolders, and per machine) → the account the folder's nearest `.envrc` names with `GH_TOKEN="$(gh auth token --user NAME)"` (the direnv convention) → gh's active account. The token is read inside a shell and placed in `GH_TOKEN` there (never in an argument list); an account gh doesn't know fails with an error instead of quietly using another. In a Space on another machine the repo is found from that machine's `origin` (read over there), but PRs, Issues and CI are fetched with this computer's gh, so the account needs access to the repo. The same order applies there: the dropdown pick works as it does locally, and the folder's `.envrc` is read on that machine but only counts when this computer's gh is logged in to the account it names. The agent and worktree buttons use a local clone of the repo if there is one. Cached lists are keyed by account.
- **One-click Pull**: a sync row under the tab bar shows the current branch with `↓behind` / `↑ahead` (read from the last fetch, no network) and a **↓ 拉取** button that runs `git pull --ff-only` in the focused pane's repo (also on remote machines). Fast-forward only: no merge commits, and a diverged branch fails with a toast instead of being rewritten. The result (already up to date / N commits pulled / failure reason) shows as a notification. The panel header height in `layouts/main-custom.json` is `72px` to fit this row.
- **88% × 92% PR & Issue Dialog**:
  - **Conversation & Timeline**: Markdown with inline images, comments, review verdicts, labels, assignees, and close/reopen/comment composer.
  - **Files Changed (Diff) Tab**: Folder-tree file column with a filter box (`+`/`−` counts, collapsible folders) + virtualized unified diff viewer inside the PR dialog. The commit dialog in `git-graph` uses the same layout; `filetree.js` exists in both mods and must stay identical (a mod cannot import another mod's files).
  - **Draft → Ready**: a draft PR shows a **Ready** button on its card and **Ready for review [D]** in the dialog; both run `gh pr ready` and refresh, after which Merge is available.
  - **Direct PR Merge**: Embedded in `mergeBox` with **Merge commit / Squash and merge / Rebase and merge** confirmation and `--match-head-commit` SHA guard.
- **1-Click Issue → Herdr Worktree (`spaces-plus` + `worktree-plus` integration)**:
  - Click the branch icon on any hovered Issue row, or click **Open Worktree** inside the Issue dialog, to automatically create `~/.herdr/worktrees/<repo>/feat/issue-<N>-<slug>`, bind `🎯 #<N>` in `shared("worktree-plus.meta")`, and switch to the new nested Worktree Space.
  - **Start agent** (PR or Issue, and the review dialog's 啟動) goes through one shared `startagent.js`: always in the space you are looking at; beside a terminal of the repo in that space as a split pane to the right (the brief is sent with `hc send` once the agent is up), otherwise as a new tab with the brief as its first task. For a **PR**, if a worktree of the local clone already has the PR's branch checked out, the agent starts there and the brief names that path and says not to `gh pr checkout` (without one, it still tells the agent to check the PR out). On an Issue the `🌱 在新 Worktree 啟動并綁定 Issue` toggle launches the agent inside the isolated Issue Worktree instead.

### 8. `agent-info` — Agent Session Panel (right panel **Agent** button)
- Shows the focused **omp**, **Claude Code**, or **Codex** agent, most important first. It follows the focused agent pane on this machine or another machine and keeps the last one while focus is in a non-agent pane.
- **Status block** (top, tinted by state): working / waiting for you / done / idle, the session title, and what it is doing now (latest step of this turn), asking you, or its last result (first paragraph of the reply). Warnings sit inside it when something applies: an API error, `3`+ tool failures in a row, "working" with nothing logged for `10` minutes, or context at `85%`+ of the model's window.
- **Three numbers**: tasks done / total, context as a share of the model's window (window from that machine's `~/.omp/agent/models.db`, or Codex's own log), and cost. omp records cost in its session; Claude Code and Codex show an **estimate**, not an invoice, from the model prices in the same database. Unknown prices show `—`; subscription billing and price changes can make estimates differ.
- **Tasks**: the agent's own list (omp `todo`, Claude Code `TodoWrite` / `update_plan`); open items stay visible, finished ones fold away.
- **Output**: the PR it opened (Claude Code `pr-link`; omp and Codex from `gh pr create` output; click opens it), files it edited or wrote (omp, Claude Code), and Claude Code's added / removed lines. Codex task lists and patch-edited files are not read: no recorded sample to verify the format.
- **Tokens**: the session's cumulative total; a bar in usage order where each run of replies on one model is a colored segment sized by its tokens (hover for model, tokens and time), so a mid-session switch shows where it happened and how much each stretch used; each model's tokens, share and cost; background side calls (omp titles, auto-thinking) folded into one line; and a switch log of the runs, newest first.
- **Last round**: your last instruction and the full reply. **Details** (folded): Session ID (copy button), model, start time, prompt / reply / tool-failure counts, token breakdown (cache reads count on every turn, so cumulative usage is not the context size), Codex rate limits, and the compaction summary.
- **Subagents** (folded to a one-line tally; click to list): subagent tasks, usage and recorded status when available. Claude uses subagent metadata, Codex uses rollout thread relationships, and omp uses its session tree. Missing Claude metadata means status is unknown.
- Session discovery runs on the agent's machine. omp uses open session files, Claude Code uses its PID-indexed session metadata, and Codex uses open rollout files including descendant processes. Requires `jq` and `lsof`; cost estimates also need `sqlite3` and omp's model cache. Only polls while the Agent panel is visible and the window active.
- **Incremental reads**: each session file's summary is saved on its own machine (`$TMPDIR/herdr-agent-info-*`, private to the user) with the byte offset read so far, so a poll reads only lines added since the last one; a line still being written waits for the next poll, and a file that shrank is read again from the start. The panel, the `agents-plus` row tags and the `agent-board` cards share the saved summaries (`probe.js` is mirrored into `agents-plus` and `agent-board`).

### 9. `link-nvim` — Open Clicked File Paths in Neovim
- Ctrl/Cmd-click a file path in any terminal to open it in Neovim in a new split to the right, jumping to its line (and column) when the path carries them (`src/foo.rs:42`). The app resolves `~` and paths relative to the terminal's cwd and only offers existing files; URLs and links on other machines pass to the default handler (the browser). A view-less mod: only `link.js` with a `handleLink` export, registered in the layout root (`"link_handlers": ["link-nvim"]`, Herdr app 0.1.17+).

---

## Keybindings (`Ctrl+A` Prefix & Global)

| Key | Action | Description |
|---|---|---|
| `Ctrl+A` → `h / j / k / l` | `pane.go` | Move focus left / down / up / right (repeatable within 500ms) |
| `Ctrl+A` → `v` or `\` | `pane.split:right` | Split pane right |
| `Ctrl+A` → `-` | `pane.split:down` | Split pane down |
| `Ctrl+A` → `G` (`Shift+G`) | `worktree-plus` | Create Git Worktree (Timestamp / GitHub Issue / Custom) |
| `Ctrl+A` → `i` | `worktree-issue` | Bind or switch the current Worktree's GitHub Issue |
| `Ctrl+A` → `I` (`Shift+I`) | `agent-urgent` | Jump to the agent that needs you most (blocked, then done) |
| `Ctrl+A` → `B` (`Shift+B`) | `agent-board` | Open the Agent board: every agent as a character in an office, what it does now, your conversation, its issues and PRs |
| `Ctrl+A` → `u` | `status-quota` | Open AI Quota & Reset Countdown drawer |
| `Ctrl+A` → `f` | `files` | Toggle right-hand Files panel |
| `Ctrl+A` → `d` | `changes` | Toggle right-hand Git panel → **Changes** (diff & commit) |
| `Ctrl+A` → `r` | `graph` | Toggle right-hand Git panel → **Graph** (branch route map) |
| `Ctrl+A` → `o` | `github` | Toggle right-hand Git panel → **PRs / Issues / CI** (the last one used) |
| `Ctrl+A` → `g` / `w` | `picker-copy` | Open Goto Picker (with empty spaces expanded & `Ctrl+J/K` support) |
| `Ctrl+A` → `m` | `new-menu` | Open New Agent / Tab menu |
| `Ctrl+A` → `c` / `n` / `p` | `tab.*` | New tab / Next tab / Previous tab |
| `Ctrl+A` → `J` / `K` (`Shift+J/K`) | `space.next` / `prev` | Next / Previous Space |
| `Ctrl+Shift+L` | `layout.switch` | Toggle between `main-custom` and Herdr's default `main` layout |
| `Cmd+M` | `window.minimize` | Minimize the window (macOS menu bar, Herdr app 0.1.16+) |

---

## Installation

### Option 1: One-Line Script
```bash
git clone https://github.com/maxjkfc/herdr-max.git ~/code/herdr-max
~/code/herdr-max/install.sh
```

### Option 2: Ask Your Agent in Herdr
Paste into any agent running inside Herdr:
> Read `https://github.com/maxjkfc/herdr-max` (`RECIPE.md`) and install the `main-custom` layout and mods into `~/.config/herdr-app`.

---

## Rollback / Uninstall
`herdr-max` never overwrites Herdr's built-in `layouts/main.json` or built-in mods (`spaces`, `worktree`, `workspace-status`, `picker`).
- Press **`Ctrl+Shift+L`** at any time to switch back to the default `main` layout.
- Your previous `keys.json` is backed up to `~/.config/herdr-app/keys.json.bak`.

## Scroll & Search Keys

| Key | Action |
|---|---|
| `Cmd+F` | `terminal.search` — find in the focused terminal's screen and scrollback (Herdr app 0.1.13+) |
| `Cmd+Shift+K` / `Cmd+Shift+J` | Scroll history up / down 3 lines (vim-style) |
| `Cmd+Ctrl+G` / `Cmd+Ctrl+Shift+G` | Scroll to top / bottom |
| `Cmd+Shift+↑` / `↓` | Scroll half a page up / down |
| `Cmd+Shift+Home` / `End` | Scroll to top / bottom |
| `Cmd+A` | `terminal.select_all` — select all text in the focused terminal (Herdr app 0.1.16+) |

## Pane gaps (Settings › Look)

`main-custom` declares a **Pane gaps** option in its root (Herdr app 0.1.19+ `options`): **Flush** (edge to edge, no border or radius), **8** (the default, as installed) and **12** (roomier). The choice is saved in `settings.json` under `layouts.main-custom.pane_gaps` and applies without a reload.

## Agent Icons

Since Herdr app 0.1.16, `omp` (Oh My Pi) has its own icon shipped by Herdr itself; `icons/omp.svg` is kept identical to it, because the app rewrites the folder's icons on start whenever they differ. `programs.json` gives it the name **Oh My Pi** and sets `tint: true` so the glyph follows the theme (the app's built-in entry is merged under it). `install.sh` copies the icon and only creates `programs.json` if you don't already have one.

## Button icons

Buttons in our own panels are **colored icons**, and where a word is needed it is a universal git term in **English** (Review, Pull, Merge, Diff, Commit, Send, Open / Merged / Closed, Draft, Conflicts, Agent, Worktree…); the Chinese explanation is in the tooltip. Sentences, errors and empty-state hints are still Chinese text (Herdr has no locale setting and the mods carry no translations). The Git panel's sync row has an eye + **Review** and a down arrow + **Pull**; in the review dialog **Send** is a paper plane (with the comment count), ↻ refresh, ✕ close, the three scopes are pencil / commit / branch + **Uncommitted** / **Last commit** / **vs base**, **Commit N** a check, the palette a half-filled circle, **Add** / **Update** / **Cancel** a plus or check / ✕; in the Files panel **Finder** / **Zed** / **Chrome** are folder / code / globe, and the right-click menu reads Reveal / Open in …, Copy path. Icon colors come from the theme (ansi colors, accent), dimmed when a button is off. The icons are [Lucide](https://lucide.dev) (ISC, `icons/LICENSE` next to them) plus a few drawn in the same style, one copy per mod under `mods/<name>/icons/` (a mod can only draw files from its own folder).

## Files (`files-plus`)

A fork of Herdr's built-in `files` panel (`main-custom` shows it instead; the built-in is untouched). Under the header a row shows what the buttons act on, with **Finder**, **Zed** and **Chrome** buttons: the file being previewed, else the folder you last clicked, else the project root. **Right-click any row** (file or folder; the empty area below the rows means the project root) for a menu at the pointer: Finder, Zed, Chrome, Copy path (the absolute path), **New file…**, **New folder…** and **Move to Trash**. Finder reveals a file (selects it) or opens a folder; Zed and Chrome open the path (`open -a Zed|"Google Chrome" <path>`, macOS). New file / New folder ask for a name in a dialog (Enter creates, Esc cancels) and create it inside the clicked folder, or beside the clicked file; a name with `/`, `.`, `..`, or one already taken is refused with a message and nothing is created. Move to Trash runs macOS `trash <path>` (macOS 14+): recoverable with Finder's Put Back, no confirmation, a toast says what moved; the project root itself has no such item. A file being previewed when it is trashed keeps showing until you go back. Buttons and menu are off for a space on another machine, whose paths aren't on this computer.

Image files (png, jpg, gif, webp, svg) preview as pictures, not as text or "binary": the file is copied to `~/.config/herdr-app/data/files-plus/` (a mod can only draw images from there; one preview at a time, 20 MB at most) and drawn from the copy. Not for a space on another machine, where an image falls back to the text/binary message.

## Review (`review`)

The **審查** button in the Git panel's sync row (next to **↓ 拉取**) opens a review dialog of the repo under the focused pane, the same layout as the commit dialog: a changed-files folder tree with a filter on the left, the selected file's syntax-colored diff on the right. It also covers what the Changes panel does: the **worktree** button in the header (shown when the repo has more than one worktree) lists every worktree with its branch and how many uncommitted entries it holds, so you can look at a worktree an agent works in without focusing a terminal there (each worktree has its own scope and comment drafts); and when the shown worktree has uncommitted changes, a commit box under the file tree runs `git add -A` and `git commit` there (the box says how many changes go to which branch and worktree). Apart from that box and its own comment drafts, review writes nothing. Three scopes (keys `1` `2` `3`, remembered per repo; a branch that has left its base opens in the third):

| Scope | Compares |
|---|---|
| 1 未提交 | working tree vs `HEAD` |
| 2 最後一個 commit | the commit before `HEAD` → working tree (so the last commit plus anything uncommitted) |
| 3 對 base | the merge-base with the base branch → working tree. Base is `origin/HEAD`, else `main`, else `master` |

Untracked files are listed too (marked 新). Diffs are read per file when picked, with the same safe git flags as the Changes panel (no `index.lock`, no fsmonitor, no index rewrite). `j`/`k` switch files, `r` re-reads, `Esc` closes. It is modelled on [herdr-reviewer](https://github.com/vytasgavelis/herdr-reviewer).

**Comments → agent.**
- Click a diff line to comment on it; click another line to widen a one-line selection to a range; click the same line again to deselect; click an `@@` header to select the whole hunk. Write the comment in the box below the diff and press **加入留言** (or `Cmd/Ctrl+Enter`). Commented lines get an accent edge.
- Drafts are kept per repo and scope (they survive closing the dialog and restarting Herdr), listed under the file tree as **待送出留言**: click one to jump to its lines and edit it, `✕` deletes it. A draft finds its lines again after a reload by kind, line number and text, falling back to kind and text when only the number moved; if the lines are gone it is marked （過期）.
- **送出審查 · N** opens the send dialog: the agents are listed with the one working in this repo (or its worktree) first, then one whose space is this repo, then the rest; add a note and send. The message names the repo and scope and lists every comment under `### file, lines a–b` with the quoted lines in a `diff` fence, sorted by file and line. It is sent with `hc send`; if the agent is working or blocked you confirm first, because the text is typed into its input. With no agent running you can start one: it opens as a split pane to the right of the repo's terminal (same tab; the focused one, else one in the current tab), and the review is sent to it once it is up (1.5 s after it appears, waiting up to 10 s for it to be recognised as an agent, then sending into the pane anyway). With no terminal in the repo (or on a remote machine) it opens in a new tab in the current space with the review as its first task. After sending, the drafts are cleared and the dialog closes.
- **Right-click** a line (or the selection, or a hunk header) to ask an agent about those lines: same dialog, with your question first and the quoted lines after it. Drafts are untouched.

## PR Diff Viewer

In the PR dialog the changed files are a column on the left of the diff (virtual list, `j`/`k` or `↑`/`↓` to switch, `+N −N` per file); the selected file's diff fills the right, **syntax-colored** in your theme's colors (JS/TS, Python, Rust, Go, C-family, Java/Kotlin, Ruby, PHP, shell, SQL, CSS, HTML/XML, YAML/TOML, JSON, Swift; other files stay plain). The **配色** button in the diff header cycles the diff colors (theme / vivid / GitHub / blue-orange colorblind-friendly) and remembers the choice. Add presets in `DIFF_PALETTES` in `mods/git-remote/diffview.js`. The commit dialog in `git-graph` renders its diff with the same `diffview.js`. The tokenizer (`highlight.js`) is from [herdr-reviewer](https://github.com/vytasgavelis/herdr-reviewer) (MIT, see `THIRD-PARTY-NOTICES`).

## Development

| Command | What it checks |
|---|---|
| `bun test tests/` | Pure logic: remote-URL platform detection (`platform.js`), unified-diff parsing (`diff.js`), the changed-files folder tree (`filetree.js`), the syntax tokenizer (`highlight.js`), agent briefs (`brief.js`), review drafts / messages / agent matching (`review/drafts.js`), worktree list parsing (`review/worktrees.js`), git checkout facts and worktree nesting (`spaces-plus/repo.js`, `spaces-plus/nest.js`), agent counts (`agents-plus/logic.js`), the most urgent agent (`tmux-prefix/urgent.js`), omp session summaries and the `lsof` probe (`agent-info/probe.js`, macOS: needs `jq` and `lsof`), the board's seats, cast, room and lounge layout, walks, moves, tool tags and GitHub lookup (`agent-board/logic.js`). |
| `scripts/agent-board-sprites.py <sheets> mods/agent-board/art` (`<pixel sheets> mods/agent-board/art8 pixel` for the 8-bit set) | Not a check: cuts the agent board's painted sheets (white background: a 2×2 sheet of four poses per character, its off-duty pose, the helper sprite, the furniture) into the `.webp` pictures and prints the measurements `mods/agent-board/cast.js` holds. Needs `pillow`, `numpy` and `scipy`; the sheets and their prompt are described at the top of the script. |
| `scripts/check-mirrors.sh` | Files that must be identical copies because a mod cannot import another mod's files (`platform.js`, `diff.js`, `filetree.js`, `highlight.js`, `diffview.js`, `startagent.js`, `probe.js`). Add pairs to `PAIRS` in the script. |
| `scripts/diff-live.sh [-d]` | What the repo ships vs what runs in `~/.config/herdr-app` (`HERDR_APP_HOME`): lists differing or missing files, `-d` prints the diffs. Run it before opening a PR so live fixes don't stay out of the repo. |

The `worktree-plus` auto-clean leaves a worktree alone for 6 hours unless it has been open in a Herdr space at least once, so a worktree made with plain `git worktree add` is not removed the moment it is created. Mark a worktree permanent with `wt-helper.py keep-wt <path>`.

## License
Apache-2.0
