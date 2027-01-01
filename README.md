# it-me-skill

Claude Code plugin for IT teams that use Slack and ManageEngine Endpoint Central. You give it a ticket, it opens a live PowerShell on the employee's PC, finds the cause, fixes it and shows a window on the employee's screen saying that it's done.

```
ticket in Slack → find the PC → live shell → fix → window for the employee → answer in the thread
```

What's inside:

- `skills/service-desk`: the skill. How to go from the ticket to the fix, and the exact calls of the Manage Engine MCP that work.
- `live-shell`: a small MCP server that opens the live shell. The Manage Engine MCP can't do this. It uses the terminal of the Endpoint Central console (`Tools > System Manager > Command Prompt`) in your own Chrome, so nothing is installed on the PCs.

This isn't an official product of ManageEngine, Zoho or Slack. Use it only on PCs that your team manages.

## What you need

- Claude Code 2.1.246 or newer (`claude --version`), signed in with your claude.ai account, because the connectors come from there
- The Slack and Manage Engine connectors turned on at claude.ai (`/mcp` in Claude Code shows them as `claude.ai Slack` and `claude.ai Manage Engine MCP`). [How to make the second one](#make-the-manage-engine-connector)
- Your login of the Endpoint Central console in the cloud, with permission to open System Manager
- Chrome 144 or newer
- Node 22 or newer (`node --version`), in the same place where Claude Code runs

Limits:

- It opens Windows PCs only.
- The windows for the employees take only Western European letters.
- It was only tested with the console at `endpointcentral.manageengine.com`. For another address there is [a setting](#settings), but nobody tried it yet.
- It was made in WSL. When Claude Code runs on Windows, macOS or Linux it connects to Chrome directly, and that part was only tested with a simulated Chrome.

## Install

In a terminal:

```
claude plugin marketplace add oliveira-sh/it-me-skill
claude plugin install manage-engine@it-me-skill
```

Or inside Claude Code: `/plugin marketplace add oliveira-sh/it-me-skill`, then `/plugin install manage-engine@it-me-skill`.

Start a new session and type `/mcp`. `live-shell` must be connected.

## Make the Manage Engine connector

Only once, and only if your company doesn't have it yet. ManageEngine has [a page with the same steps](https://www.manageengine.com/products/desktop-central/help/configuring_desktop_central/mcp-server-integration.html).

1. Create an MCP server at [zoho.com/mcp](https://www.zoho.com/mcp/). In **Tools**, search for **Endpoint Central** and add what the skill uses (Claude sees these names with `EndpointCentral_` in front):
   - to find the PC: `CustomGroups_getAvailableResources`, `Common_getComputerNames`, `Chat_getChatComputerNames`, `Computers_getcomputers`, `Computers_getComputerLiveStatus`
   - inventory: `Inventory_getComputerGeneralSummary`, `Inventory_getComputerDiskUsageSummary`, `Inventory_getComputerSoftwareInfo`
   - only if you want a second way, for the days without a live shell: `Announcement_deployAnnouncement`, `Announcement_deleteAnnouncement`, `ConfigPolicies_createCustomScriptPolicy`, `DeploymentFW_deployConfigTemplate`, `DeploymentFW_getExecutionStatus`, `DeploymentFW_moveConfigToTrash`, `DeploymentFW_deleteTemplates`. Careful: with these one call can run a script as SYSTEM on many PCs, and the checks, the pilot list and the log of `live-shell` don't cover it
2. In **Connection**, keep **Authorization on Demand**. Then everybody works with their own account.
3. Copy the address from **Connect**. At claude.ai, add it as a custom connector with the name `Manage Engine MCP`. In a Team or Enterprise plan only an owner can do this, then each person connects with their own account. The skill uses this name to let Claude read without asking you. With another name you approve more calls.

Leave the other tools out. Some restart, remove or change many PCs with one call, and what isn't there can't be used by mistake.

## Turn on Chrome's remote control

The live shell only works while this is on, and only after you accept it.

1. Open Chrome and sign in to the Endpoint Central console.
2. Go to `chrome://inspect/#remote-debugging` and turn on **Allow remote debugging for this browser instance**.
3. When Claude opens the first shell, Chrome asks if you allow the connection. Click **Allow**, but only when Claude is opening a shell. It asks once per session.
4. When you're done for the day, turn it off again.

Step 4 matters: while it's on, any program on your PC can bring up the same question, and one wrong **Allow** gives it a Chrome that can open a shell on any PC of the company.

## Tell it about your company

The skill knows nothing about your company. Write what it should know into the `CLAUDE.md` of the folder where you work on tickets, for example:

```
- Tickets are in the Slack channel #it-tickets
- PCs are called LAPTOP-001, LAPTOP-002 and so on
- VPN client: OpenVPN
- Fixed in the admin console of the tool, not on the PC: CRM, password manager, HR
```

Keep that file private.

## Use it

Give it the ticket, or just say what you need:

- `solve this ticket: <link of the message in Slack>`
- `what are the open tickets in #it-tickets? pick one that we can fix on the PC`
- `is LAPTOP-042 on? it has no space left, find out why`
- `uninstall VLC from the PC of jane.doe`

What to expect:

1. Claude finds the PC and asks if it may open the shell. A Chrome window with the terminal opens. Leave it open. You can watch, but what you type there is ignored.
2. Commands that only read run by themselves. If Claude Code asks about `run_read`, pick "don't ask again": the server refuses everything that changes something, and it's many small reads.
3. You see every other command in the shell and approve it, every time. **Read the whole command before you say yes**, it runs as SYSTEM.
4. The employee gets a window on the screen with the result, in the language of the ticket. Claude Code asks you before it, unless you told it not to ask. Then you get the text for the ticket's thread.

Try it first on your own PC: `open a live shell on my PC, LAPTOP-042, and tell me how much disk space is free`.

## Good to know

- **Log.** Every command goes to `live-shell.log` in `~/.claude/plugins/data/manage-engine-it-me-skill/`. It's a work record for the ticket. The console keeps its own history too.
- **Pilot.** To allow the live shell only on some PCs, set `LIVE_SHELL_COMPUTERS=LAPTOP-042,LAPTOP-043` before you start Claude Code.
- **No passwords.** What is typed in the shell is recorded. If a password has to be set, do it by hand in a remote control session, never in a terminal.
- **Your console account opens a SYSTEM shell on every PC.** Use your own account with MFA, not a shared one.
- **Tell the employees** that IT works on the PCs this way. The console can also be set to ask the employee before each session.
- **Closing Claude Code** closes the shells, and what still runs in them is stopped.
- **If a session ends badly** (Chrome closed, network gone), the terminal program can stay open on the PC. The next `open_shell` on that PC shows it and says how to end it.

## Settings

All optional, as environment variables:

| Variable | What for |
|---|---|
| `LIVE_SHELL_COMPUTERS` | Only these PCs may be opened, names separated by commas |
| `LIVE_SHELL_HOSTS` | Domains that Claude may ping or look up without asking you, separated by commas. The default is a short list with Google, Microsoft, Slack and Zoho. Empty means that it asks for every domain |
| `LIVE_SHELL_CONSOLE` | Address of your Endpoint Central console, if it isn't `https://endpointcentral.manageengine.com` |
| `LIVE_SHELL_TECHNICIAN` | Your name in the log. The default is your login |
| `CHROME_PROFILE` | Chrome's `User Data` folder, if it isn't in the usual place. In WSL as a Windows path, `C:\Users\...` |

## Update and remove

```
claude plugin marketplace update it-me-skill
claude plugin update manage-engine@it-me-skill
```

Start a new session after it. To remove it:

```
claude plugin uninstall --keep-data manage-engine@it-me-skill
claude plugin marketplace remove it-me-skill
```

Without `--keep-data` the log is deleted too.

## Tests

In a copy of this repository, no packages needed. `faults.test.mjs` runs in WSL, macOS or Linux, not on Windows itself:

```
node live-shell/test/gate.test.mjs      # what may run without asking
node live-shell/test/skill.test.mjs     # every command in the skill is accepted
node live-shell/test/faults.test.mjs    # terminal with a bad network and a bad screen
node live-shell/test/connect.test.mjs   # connection to Chrome
```

An earlier version was tested on a real PC from WSL (Windows 11, Chrome 159): commands as SYSTEM and as the employee, install, uninstall and the window for the employee. The changes after it only ran against the simulated Chrome.

## License

[GNU General Public License v3.0](LICENSE)
