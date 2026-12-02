[Setup]
AppId={{56D48B0C-B503-4C55-9D30-15A798E7CBE3}
AppName=Molo Typer
AppVersion={#AppVersion}
AppPublisher=Molo Typer
AppPublisherURL=https://github.com/AmirMolotov/molo-typer
DefaultDirName={localappdata}\Programs\Molo Typer
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SetupIconFile=..\assets\molo-typer.ico
UninstallDisplayIcon={app}\molo-typer.exe
OutputDir=..\target\release
OutputBaseFilename=molo-typer-v{#AppVersion}-windows-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "{#WebViewBootstrapper}"; DestName: "MicrosoftEdgeWebView2Setup.exe"; Flags: dontcopy
Source: "..\target\release\molo-typer.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\ui\OFL-Barlow.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\ui\LICENSE-jsmediatags.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Molo Typer"; Filename: "{app}\molo-typer.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\molo-typer.exe"; Description: "Launch Molo Typer"; Flags: nowait postinstall skipifsilent

[Code]
const
  WebViewKey = 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function HasWebViewVersion(RootKey: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(RootKey, WebViewKey, 'pv', Version)
    and (Trim(Version) <> '') and (Version <> '0.0.0.0');
end;

function HasWebView: Boolean;
begin
  Result := HasWebViewVersion(HKLM32) or HasWebViewVersion(HKCU);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExitCode: Integer;
begin
  Result := '';
  if HasWebView then
    exit;

  ExtractTemporaryFile('MicrosoftEdgeWebView2Setup.exe');
  if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebView2Setup.exe'), '/silent /install',
    '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
    Log('Could not start the WebView2 bootstrapper: ' + IntToStr(ExitCode))
  else
    Log('WebView2 bootstrapper finished with code ' + IntToStr(ExitCode));

  if not HasWebView then
    Result := 'Microsoft Edge WebView2 Runtime is required. Connect to the internet and retry, or install the Evergreen WebView2 Runtime from Microsoft before running this installer again.';
end;
