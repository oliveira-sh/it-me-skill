// What may run in the live shell, and what the answers hide. Everything about safety is in this file.
//
// run_read: one command that only reads, then | and filters. No person sees it before it runs, so these are lists
//           of what is good, never of what is bad.
// run_change: anything else, after a person approved it. Here the job is that the person can read all of it.

// Looking up a name shows it to the owner of the domain (secret.evil.example), so only these domains and names without a dot.
const DOMAINS = (process.env.LIVE_SHELL_HOSTS ?? 'google.com,microsoft.com,microsoftonline.com,office.com,office365.com,slack.com,manageengine.com,zoho.com').split(',').map(h => h.trim().replace(/\W/g, '\\$&')).filter(Boolean);
const HOST = `(\\d+(\\.\\d+){3}|\\w[\\w-]*|(\\w[\\w-]*\\.)*(${DOMAINS.join('|') || '(?!)'}))`, TEXT = '(Q|[\\w.*][\\w.*-]*)';
// Who answers sees the name too: only two well-known servers, private addresses and names without a dot.
const DNS = '(1\\.1\\.1\\.1|8\\.8\\.8\\.8|10(\\.\\d+){3}|192\\.168(\\.\\d+){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d+){2}|[a-z][\\w-]*)';

// Commands in their complete form ("sc" alone is Set-Content in PowerShell, so only sc.exe is a read):
const COMPLETE = new RegExp(`^(${[
  'hostname', 'systeminfo', 'quser', 'qwinsta', 'query (user|session)', 'whoami( /(all|groups|priv|user))?', 'dsregcmd /status', 'klist', 'gpresult /r( /scope (computer|user))?',
  'tasklist( /(svc|v))*', 'driverquery( /(v|si))*', 'schtasks /query( /(v|fo (list|csv|table)))*', `sc\\.exe (query|queryex|qc)( ${TEXT})?`, `reg query (Q|[\\w\\\\.-]+)( /ve| /v ${TEXT})?`,
  'ipconfig( /(all|displaydns))?', 'getmac( /v)?', 'netstat( -[a-z]+)*', 'route print', 'arp -a', 'net (use|share|start|accounts|user|localgroup)',
  'netsh wlan show (interfaces|profiles|drivers|networks)', 'netsh winhttp show proxy', 'netsh advfirewall show allprofiles', 'netsh interface ip(v4)? show (config|subinterfaces)',
  `ping( -(4|6|a|[nlw] \\d+))* ${HOST}( -n \\d+)?`, `tracert( -d)? ${HOST}`, `nslookup ${HOST}( ${DNS})?`, `Resolve-DnsName( -Name)? ${HOST}( -Type \\w+| -Server ${DNS})*`,
  `Test-NetConnection( -ComputerName)? ${HOST}( -Port \\d+| -InformationLevel \\w+)*`, `Test-Connection( -ComputerName)? ${HOST}( -Count \\d+| -Quiet)*`,
  'dism /online /cleanup-image /(checkhealth|scanhealth)', 'sfc /verifyonly', 'chkdsk( [a-z]:)?', 'fsutil (volume diskfree|dirty query) [a-z]:', 'manage-bde -status( [a-z]:)?', 'Confirm-SecureBootUEFI',
  'powercfg /(list|a|requests|lastwake|waketimers|getactivescheme)', 'pnputil /enum-(drivers|devices)( /problem)?', 'w32tm /query /(status|source|peers|configuration)', 'tzutil /g',
  'wsl (-l|--list|--status|--version)( -v| --verbose)?', `Get-Package( -Name)?( ${TEXT})?`, `Get-WindowsOptionalFeature -Online( -FeatureName ${TEXT})?`,
].join('|')})$`, 'i');

// Cmdlets that only read, with any value but only with the parameters below (no -ComputerName, -OutVariable, -LogPath, -Wait...):
const CMDLETS = new RegExp(`^(Get-(${[
  'Acl|AppxPackage|AuthenticodeSignature|ChildItem|Command|ComputerInfo|ComputerRestorePoint|Counter|Culture|Date|DeliveryOptimizationStatus|Disk|EventLog',
  'ExecutionPolicy|FileHash|HotFix|Host|Item|ItemProperty|LocalGroup|LocalGroupMember|LocalUser|Location|Module|MpComputerStatus|MpPreference|MpThreat|MpThreatDetection|Partition',
  'PhysicalDisk|PnpDevice|PnpDeviceProperty|Process|PSDrive|ScheduledTask|ScheduledTaskInfo|Service|StorageReliabilityCounter|TimeZone|Tpm|Volume|WinEvent|WinHomeLocation',
  'WinSystemLocale|WinUserLanguageList|DnsClient|DnsClientCache|DnsClientGlobalSetting|DnsClientNrptPolicy|DnsClientNrptRule|DnsClientServerAddress|NetAdapter',
  'NetAdapterAdvancedProperty|NetAdapterBinding|NetAdapterPowerManagement|NetAdapterStatistics|NetConnectionProfile|NetFirewallProfile|NetFirewallRule|NetIPAddress',
  'NetIPConfiguration|NetIPInterface|NetNeighbor|NetRoute|NetTCPConnection|NetUDPEndpoint|SmbClientConfiguration|SmbConnection|SmbMapping|SmbShare|VpnConnection',
  'PrintConfiguration|Printer|PrinterDriver|PrinterPort|PrinterProperty|PrintJob',
].join('|')})|(Test|Resolve)-Path)( |$)`, 'i');
// What may follow a |. No commands that take a path here, because text from a log would become that path.
const FILTERS = /^((Select|Sort|Group|Measure|Where)-Object|Format-(Table|List)|Out-String|ConvertTo-Csv|Get-(Member|Unique))( |$)/i;
// Select-String opens every file that comes through the |, so something before it must have made text. After that no filter gives files again.
const TEXT_FILTER = new RegExp(`^Select-String( -Pattern)? ${TEXT}(,${TEXT})*( -(SimpleMatch|CaseSensitive|NotMatch|AllMatches|Context \\d+(,\\d+)?))*$`, 'i');
const PARAMETERS = new Set(`name displayname id path literalpath filter include exclude recurse depth force file directory hidden pathtype
  logname listlog listprovider providername maxevents filterxpath oldest newest source entrytype namespace property expandproperty first last skip value
  unique descending noelement sum average maximum minimum autosize wrap width groupby notypeinformation taskname taskpath interfacealias interfaceindex
  addressfamily state localport localaddress remoteport remoteaddress owningprocess driveletter disknumber number friendlyname instanceid presentonly class status
  keyname member group sid algorithm format listavailable alluserconnection allusers printername profile displaygroup enabled direction action counter listset
  maxsamples mountpoint membertype includeusername dependentservices requiredservices erroraction module fileversioninfo
  eq ne like notlike match notmatch gt ge lt le contains notcontains in notin`.split(/\s+/));

const VARIABLES = /\$(env:(temp|tmp|userprofile|localappdata|appdata|programdata|programfiles|windir|systemroot|systemdrive|public|username|computername)|home)(?=[\\ ,|"]|$)/gi;
// File contents only from logs: the ticket is written by someone else and could ask for a private document.
const LOG_FILE = /^Get-Content (-Path )?("[^"$`*?]+\.log"|'[^'*?]+\.log'|(?!-)[\w\u00C0-\u00FF.:\\-]+\.log|C:\\Windows\\System32\\drivers\\etc\\hosts)( -Tail \d+| -Encoding \w+)*(?= *(\||$))/i;
// Not on this list: Win32_Product (Windows then repairs every program), Win32_PingStatus (network), Win32_Environment (tokens).
const WMI = new RegExp(`^Get-CimInstance (-Namespace [\\w\\\\/]+ )?(-ClassName )?(Win32_(${[
  'BaseBoard|Battery|BIOS|ComputerSystem|ComputerSystemProduct|DesktopMonitor|DiskDrive|DiskPartition|Keyboard|LoggedOnUser|LogicalDisk|LogonSession|NetworkAdapter',
  'NetworkAdapterConfiguration|OperatingSystem|OptionalFeature|PageFileUsage|PerfFormattedData_\\w+|PhysicalMemory|PnPEntity|PnPSignedDriver|PointingDevice|Printer',
  'PrintJob|Process|Processor|QuickFixEngineering|ReliabilityRecords|Service|SoundDevice|StartupCommand|SystemDriver|SystemEnclosure|TCPIPPrinterPort|Tpm|USBController',
  'USBHub|UserProfile|VideoController|Volume',
].join('|')})|AntiVirusProduct|Battery(Status|StaticData|CycleCount|FullChargedCapacity)|MSAcpi_ThermalZoneTemperature|MSStorageDriver_FailurePredictStatus|WmiMonitorID)(?=[ |]|$)`, 'i');
// Good commands with a bad target:
const DENIED = [
  /[\\/](\?\?)?[\\/]|::/,  // \\server and FileSystem::/\server send the login to that server
  /\.\./,                  // C:\good\..\bad
  /^(?!Get-WinEvent ).*[[\]~]/i, // UEMS_Agen[t] and UEMS_A~1 are other ways to write a name of this list. Only -FilterXPath needs brackets
  /wsman:/i,               // offers to start a service
  /leveldb|\d{6}\.log/i,   // browser storage, with logins in files called 000003.log
  /uems_agent|desktopcentral|adventnet/i, // the agent's own files and registry
  /\bhk(?!(lm|cu|ey_local_machine|ey_current_user):?[\\/](software|system|hardware|control panel|network|printers)\b)/i, // SAM, SECURITY, other users
  /\bhk.*-(recurse|depth)\b|-(recurse|depth)\b.*\bhk/i, // registry: one level at a time,
  /\bhk[^|]*?([^\\/][*?[]|[*?\]][\\/])/i, /\bhk[^|]*?[*?](?=[^\s"',|])/i, /windows nt[\\/]currentversion[\\/]\*/i, // and * only as the whole last name, so that Winlogo? does not show the sign-in password
  /session manager|startinfo|environmentvariables/i, /-expandproperty(?![ :]+\w+([ |]|$))/i, // ways to list the environment, which can hold tokens
];

function isReadOnly(command) {
  const plain = command.trim().replace(VARIABLES, 'V');
  if (DENIED.some(bad => bad.test(plain))) return false;
  // Quoted text becomes Q, but only when it stands alone. In  Get-Date :x';Restart-Computer # '  PowerShell sees no quoted text.
  const bare = plain.replace(LOG_FILE, 'hostname').replace(WMI, 'Get-Date').replace(/(?<![^ ,|])('[^']*'|"[^"$`]*")(?![^ ,|])/g, 'Q').replace(/ *, */g, ',');
  if (!/^[\w\u00AA\u00B0\u00BA\u00C0-\u00FF .\\/:*?,|-]+$/.test(bare)) return false; // no quotes left, no ; & ( ) { } > < @ ` [ ] = # $ %
  return bare.split('|').map(part => part.trim()).every((part, i, parts) => {
    if (!i && COMPLETE.test(part)) return true;
    if (TEXT_FILTER.test(part)) return parts.slice(0, i).some(p => COMPLETE.test(p) || /^(Out-String|ConvertTo-Csv)( |$)/i.test(p));
    return (i ? FILTERS : CMDLETS).test(part) && [...part.matchAll(/(?<=[ ,:])-([^\s\d][^\s:]*)/g)].every(m => PARAMETERS.has(m[1].toLowerCase()));
  });
}

const NEVER = /\b(format(\.com)?\s+[a-z]:|format-volume|diskpart|clear-disk|initialize-disk|remove-partition|cipher\s+\/w|vssadmin\s+delete|manage-bde\s+-off|disable-bitlocker|bcdedit(?!(\.exe)?\s+\/(enum|set\s+(['"]?\{current\}['"]?\s+)?hypervisorlaunchtype)\b))/i;
// Files and places that hold passwords or keys, refused in both tools:
const SECRETS = /\.ssh\b|(?<![$][\w:]*)\.(env|pem|pfx|p12|key|kdbx)\b|\\config\\(sam|security|system)\b|(hklm|hkey_local_machine):?[\\/](sam|security)\b|winlogon|login data|consolehost_history|unattend\.xml|keyprotector/i;
// Words that are normal in a change (Set-LocalUser -PasswordNeverExpires), refused only when nobody looks at the command:
const PRIVATE = /\\cookies\b|clipboard|credential|cmdkey|senha|password(?!last|exp|req|change|never)|(?<![$\w])env:/i;

// Gives the reason, or nothing when the command may run.
export function refuse(command, readOnly) {
  if (!/^[\x20-\x7E\u00AA\u00B0\u00BA\u00C0-\u00FF]+$/.test(command) || !command.trim()) return 'Send one line with plain letters and straight quotes, no tabs. Use ; between statements. In a path, ? can stand for another character.';
  if (NEVER.test(command)) return 'This command is never allowed here: it can destroy the disk or the start-up.';
  // A seat belt against accidents, not a wall. The wall is the person who approves.
  if (SECRETS.test(command)) return 'This command touches a place that usually holds passwords or keys. A technician must do it by hand.';
  if (readOnly) return isReadOnly(command) && !PRIVATE.test(command) ? undefined : 'Not on the list of read-only commands, parameters and hosts. Simplify it, or use run_change.';
  if (command.length > 600 || / {3}|(^|[\s"'])[-/]+e(c|n\w*)?[ :]+["']?[\w+/=]{20}|frombase64/i.test(command)) return 'The person who approves must be able to read it: at most 600 characters, no rows of spaces, nothing encoded.';
}

// Straight quotes and simple dashes instead of the ones that chat programs and word processors put in.
export const plain = s => s.normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');

// Hides what looks like a password, a token or a BitLocker recovery key. A help, not a guarantee.
export const mask = s => s
  .replace(/\b\d(\s*\d){5}(-\s*\d(\s*\d){5}){7}\b/g, '<hidden>')
  .replace(/\b(eyJ[\w-]{10,}(\.[\w-]+){0,2}|AKIA[A-Z0-9]{16}|gh[a-z]_\w{20,}|xox[a-z]-[\w-]{10,}|sk-[\w-]{20,})/g, '<hidden>')
  .replace(/((?:--?(?:password|pwd|token|secret|api-?key) |(?:password(?!last|exp|req|change|never)|passwd|senha|secret|token|(?:api|access)[_-]?key)[\w-]{0,40}["']?(?:\s*[:=>]\s*|\s+REG_\w+\s+))["']?)[^\s"',;]{4,}/gi, '$1<hidden>');
