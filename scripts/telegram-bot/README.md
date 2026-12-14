# Telegram bot for herdr-core

Runs outside the Herdr window, so it keeps working when the window is closed. Uses only `hc` (herdr-core) and
Telegram long polling: no open port, no dependencies beyond Bun.

| Command | What |
|---|---|
| `/agents` | terminals (incl. other machines) with status |
| `/read <t> [n]` | the screen plus `n` history lines (default 40) |
| `/send <t> <text>` | pastes text and presses Enter **after you tap 確定** (valid 2 min, only for the user who asked) |
| (automatic) | a message when a terminal becomes **blocked**, or finishes a turn (**working → done**); checked every 10 s |

## Setup
1. `@BotFather` → `/newbot` → token. Get your numeric user id (e.g. from `@userinfobot`).
2. `mkdir -p ~/.config/herdr-max && install -m 600 /dev/null ~/.config/herdr-max/telegram.env`, then put in it:
   ```
   HERDR_TG_TOKEN=123456:abc...
   HERDR_TG_ALLOW=11111111
   ```
   The bot refuses to start if the file is group/world readable. Env vars of the same name win over the file.
3. `bun scripts/telegram-bot/bot.js`, then message the bot `/agents`.
4. To keep it running: a launchd user agent whose `ProgramArguments` are `bun` and the absolute path of `bot.js`, with `KeepAlive` true and a `PATH` that contains `hc` (`~/.local/bin`) or `HC_BIN` set.

## Safety
- Only private chats with the user ids in `HERDR_TG_ALLOW`; everyone else is ignored without a reply.
- `/send` is remote input to a running agent. It is never sent without the button, never uses `--force` (a blocked dialog is not answered blindly), and the terminal must be one `hc ls` lists at that moment.
- Anyone holding the bot token can impersonate nothing (ids come from Telegram), but can read the bot's messages: don't put the token in git.
