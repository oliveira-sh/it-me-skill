# Manage Engine MCP: exact calls

The documentation of these tools has wrong headers, missing values and answers that don't match. The calls below were tested and work. Copy them as they are and change only what is between `< >`.

- [Rules for every call](#rules-for-every-call)
- [Find the PC](#find-the-pc)
- [What is installed, disk, hardware](#what-is-installed-disk-hardware)
- [Announcement](#announcement): message to the employee without a live shell
- [Script](#script): command without a live shell
- [Clean up](#clean-up)
- [What doesn't work](#what-doesnt-work)
- [Not for tickets](#not-for-tickets)

## Rules for every call

- All names start with `EndpointCentral_`, for example `EndpointCentral_Computers_getcomputers`.
- **IDs as text**, `"123456789012345678"`. As numbers they get rounded, and the call fails with `20003` or hits another PC.
- **Headers exactly as shown.** For some tools the description asks for `"Accept": "application/json"`, but the server then answers `406`. Where this file shows only `{"dc_instance": null}`, send only that, even if the tool says that `Accept` is required.
- About 30 calls per minute. Above that the server can lock the API for 5 minutes.
- Put the ticket number in every label, so that the team knows later what it was for.

| Code | Meaning |
|---|---|
| `406` | Wrong `Accept` header |
| `1001`, `IAM0002` | No access |
| `1003` | A value has the wrong format |
| `IAM0018` | Field that doesn't exist |
| `IAM0020` | Missing or invalid field |
| `IAM0023` | Text too long |
| `IAM0025` | The value has something the server blocks |
| `20003` | Wrong target ID |

## Find the PC

The normal way, from the e-mail to the PC and if it's on, is in step 3 of `SKILL.md`. The Windows login often looks like the start of the e-mail: `jane.doe@…` → `jane.doe` or similar. If nothing comes back, try only the last name. `searchcomputerfilter` doesn't find logins, and the list of all PCs is long and doesn't help.

**To check an ID,** `Computers_getcomputers` with the ID. Compare `resource_name` and `agent_logged_on_users` with the ticket. The domain for the announcement is `domain_netbios_name`, which is `WORKGROUP` on a PC without a domain:

```json
{"headers": {"dc_instance": null}, "query_params": {"residfilter": "<computer ID>"}}
```

**If you have the full login,** `Chat_getChatComputerNames` gives PC, computer ID and user ID at once:

```json
{"headers": {"dc_instance": null}, "query_params": {"loginName": "<jane.doe>", "domainName": "<WORKGROUP, or the short name of your Windows domain>"}}
```

## What is installed, disk, hardware

This comes from the last scan and can be days old. With a live shell open, ask the PC itself.

```json
{
  "headers": {"dc_instance": null, "Accept": "<from the table>"},
  "path_variables": {"resourceID": "<computer ID>"}
}
```

| Tool | `Accept` |
|---|---|
| `Inventory_getComputerGeneralSummary` | `application/computerInfo.v1+json` |
| `Inventory_getComputerDiskUsageSummary` | `application/diskUsageSummary.v1+json` |
| `Inventory_getComputerSoftwareInfo` | `application/softwareInfo.v1+json`, and add `"query_params": {"limit": 100, "offset": 0}` |

## Announcement

A window bottom right, about 80 seconds after the call. One way: no answer and no sign that they read it. With a live shell open, `message_user` is better.

`Announcement_deployAnnouncement`. `label` is the title of the window, `TITLE` and `TEXT` are the words in it, all in the language of the ticket. Accents work. The domain comes from `domain_netbios_name`, and the `;\n` at the end is needed. Never send start or end times, the server ignores or breaks them.

```json
{
  "headers": {
    "dc_instance": null,
    "Content-Type": "application/announcementCollectionDetails.v1+json",
    "Accept": "application/announcementDeployStatus.v1+json"
  },
  "body": {
    "label": "<title>",
    "deployAction": "Deploy",
    "isModify": false,
    "isImageAnnouncement": false,
    "collectionID": "0",
    "configType": "Computer",
    "targetDetails": {"targetType": "Computer", "targetValue": "<domain_netbios_name> : <LAPTOP-042>;\n", "envType": "1"},
    "configDetails": [
      {
        "configName": "ANNOUNCEMENT",
        "toolDetails": {
          "message": "<p style=\"font-family:Segoe UI;font-size:14px\"><b>TITLE</b><br>TEXT</p>",
          "repeatFrequency": 1
        }
      }
    ]
  }
}
```

It never expires. Keep the `collectionID` of the answer and delete it when the ticket is closed.

## Script

The slow way, for when no live shell can be opened. The script waits for the next refresh of the agent: up to 90 minutes, or about 1 minute after the employee right-clicks the icon of the Endpoint Central agent near the clock and picks **Apply Configurations**. Ask the technician before each deploy: show the command and the PC.

**1. Create it.** `ConfigPolicies_createCustomScriptPolicy` gives `templateId`. Send all the fields, short bodies fail with `1003`. `"configType": "computer"` runs as SYSTEM, `"user"` as the logged-on user.

```json
{
  "headers": {"dc_instance": null, "Content-Type": "application/json", "Accept": "application/json"},
  "body": {
    "label": "<ticket number> <short description>",
    "description": "<what it does and why>",
    "configType": "computer",
    "applyAtRefresh": true,
    "applyAtStartupLogon": true,
    "applyAlways": false,
    "enableRetry": false,
    "noOfRetries": 0,
    "enableRefreshMinRetry": false,
    "refreshMinRetry": 0,
    "enableLogonStartupMinRetry": false,
    "logonStartupMinRetry": 0,
    "enableNotification": false,
    "enableEmailNotify": false,
    "email": "",
    "configDetails": [
      {
        "executionType": "commandLine",
        "command": "@chcp 65001>nul & powershell -NoProfile \"<command>\"",
        "execFrequency": "once",
        "exitCodes": "0",
        "isMaskScriptArgs": false,
        "enableLogging": true,
        "dependencyFiles": []
      }
    ]
  }
}
```

Limits of `command`: 235 characters, no `..` and no `::`, no accents.

**2. Deploy it.** `DeploymentFW_deployConfigTemplate` gives `collectionId`. For a `user` script, use `"type": "user"` and the user ID.

```json
{
  "headers": {
    "dc_instance": null,
    "Content-Type": "application/deployConfigurationTemplate.v1+json",
    "Accept": "application/configDeployTemplateStatus.v1+json"
  },
  "body": {"templateId": "<templateId>", "targets": {"type": "computer", "values": ["<computer ID>"]}}
}
```

**3. Read the result,** once per minute. `DeploymentFW_getExecutionStatus`: `status_label` is `Yet To Apply`, `Succeeded` or `Failed`, and `remarks` has the first 500 bytes of the output, so print the important line first.

```json
{
  "headers": {"dc_instance": null, "Accept": "application/executionStatus.v1+json"},
  "path_variables": {"collectionId": "<collectionId>"}
}
```

## Clean up

Only the IDs that you got in this ticket. The same list has the configurations of other people, and some run on every PC.

| What | Tool | Headers besides `"dc_instance": null` | Body |
|---|---|---|---|
| Deployed script | `DeploymentFW_moveConfigToTrash` | `"Content-Type": "application/moveConfigToTrash.v1+json"`, `"Accept": "application/moveConfigToTrashStatus.v1+json"` | `{"collectionIds": ["<collectionId>"]}` |
| Its template, after that | `DeploymentFW_deleteTemplates` | `"Content-Type": "application/deleteTemplate.v1+json"`, `"Accept": "application/deleteTemplateStatus.v1+json"` | `{"templateIds": ["<templateId>"]}` |
| Announcement | `Announcement_deleteAnnouncement` | `"Content-Type": "application/collectionDetails.v1+json"`, `"Accept": "application/collectionDeletionStatus.v1+json"` | `{"collectionIDs": ["<collectionID>"]}` |

## What doesn't work

- **Chat** (`Chat_initiateChat`). The employee gets a page that says "Access restricted", while the API says that it worked. A chat only works when the technician starts it by hand in the console, `Tools > Chat`.
- **Message Box with `msgExecType: 2`.** The API says `Succeeded` and nothing appears.
- **A live shell.** No tool opens one, that's why `live-shell` exists.
- **Upload of a script.** `ScriptRepository_addScript` needs a file ID that no tool gives.

## Not for tickets

One wrong value in these reaches many PCs, or can't be undone. If a ticket seems to need one, tell the technician and let them do it in the console:

- `Shutdown_executeNow`
- `Computers_`: everything that uninstalls, removes, moves or imports
- `ComputerSettings_`, `Roles_`, `UsersPublic_`, `Media_`, `CustomGroups_` that create, change or delete
- `Deployment_`, `DeploymentTask_`, `DeploymentFW_emptyTrash`, `DeploymentFW_modifyTargetsNew`
- `ScriptRepository_modifyScriptFile` and `ScriptRepository_deleteScript`: other configurations use the same scripts
- Every configuration, template and script that you didn't create in this ticket. Don't change, stop, delete or deploy them: the name doesn't say what they do or how many PCs they reach
- Any target that is a group, an office or a domain instead of one PC
