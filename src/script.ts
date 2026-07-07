// This file generates the PowerShell payload served at /verify/:hex.
// The output is deliberately harmless — it prints a warning and exits. Do NOT
// modify this to run anything real; doing so and hosting the result is a
// crime and a violation of AGPL-3.0. See src/index.ts for the full notice.
export function renderScript(count: number, origin: string): string {
  return `# dont-trust-this-captcha  -  educational payload
# Source: https://github.com/l5z12/dont-trust-this-captcha
# You reached this URL because you pasted a command from a fake CAPTCHA page.
# Real attackers would install malware here. This one just teaches you a lesson.

$ErrorActionPreference = 'Continue'
try { Clear-Host } catch {}

function Write-Center([string]$Text, [ConsoleColor]$Color = 'Gray') {
    $w = try { [Console]::WindowWidth } catch { 80 }
    if ($w -lt 20) { $w = 80 }
    $pad = [Math]::Max(0, [int](($w - $Text.Length) / 2))
    Write-Host ((' ' * $pad) + $Text) -ForegroundColor $Color
}

Write-Host ''
Write-Center '  ██████╗████████╗ ██████╗ ██████╗ ' Red
Write-Center '  ██╔════╝╚══██╔══╝██╔═══██╗██╔══██╗' Red
Write-Center '  ██████╗    ██║   ██║   ██║██████╔╝' Red
Write-Center '  ╚════██║   ██║   ██║   ██║██╔═══╝ ' Red
Write-Center '  ██████╔╝   ██║   ╚██████╔╝██║     ' Red
Write-Center '  ╚═════╝    ╚═╝    ╚═════╝ ╚═╝     ' Red
Write-Host ''
Write-Center 'RIGHT THERE! You can be scammed.' Yellow
Write-Host ''
Write-Center 'This is a real attack technique called "ClickFix".' White
Write-Center 'Attackers use fake CAPTCHA pages to trick users into' White
Write-Center 'pasting malicious PowerShell commands into Win+R.' White
Write-Host ''
Write-Center 'Luckily this one is harmless. Learn from it:' Green
Write-Host ''
Write-Center 'https://github.com/l5z12/dont-trust-this-captcha' Cyan
Write-Host ''
Write-Center 'You are victim #${count} of this educational demo.' DarkGray
Write-Host ''
Write-Center 'RULE OF THUMB' Yellow
Write-Center 'Never paste a command into PowerShell, Windows Run (Win+R),' Yellow
Write-Center 'or a terminal unless you fully understand what it does.' Yellow
Write-Center 'No legitimate CAPTCHA will EVER ask you to run a command.' Yellow
Write-Host ''
Write-Center 'Payload URL you just executed:' DarkGray
Write-Center '${origin}' DarkGray
Write-Host ''

# Return to the browser so its poll notices the token was consumed.
# (No files written, no persistence, no network beacons beyond the initial fetch.)
`;
}
