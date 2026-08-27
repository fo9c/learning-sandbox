[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

function Write-JsonResult {
    param([Parameter(Mandatory = $true)] [object] $Value)

    $json = $Value | ConvertTo-Json -Depth 10 -Compress
    [Console]::Out.Write($json)
}

function New-TopLevelError {
    param(
        [Parameter(Mandatory = $true)] [string] $Code,
        [Parameter(Mandatory = $true)] [string] $Message,
        [string] $Language = "zh-Hans-CN",
        [object[]] $AvailableLanguages = @()
    )

    return [ordered]@{
        available = $false
        engine = "Windows.Media.Ocr"
        language = $Language
        available_languages = @($AvailableLanguages)
        items = @()
        error = [ordered]@{
            code = $Code
            message = $Message
        }
    }
}

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime

    $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    $null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

    $script:asTaskMethod = [System.WindowsRuntimeSystemExtensions].GetMethods() |
        Where-Object {
            $_.Name -eq "AsTask" -and
            $_.IsGenericMethodDefinition -and
            $_.GetParameters().Count -eq 1
        } |
        Select-Object -First 1

    if ($null -eq $script:asTaskMethod) {
        throw "The Windows Runtime task bridge is unavailable."
    }

    function Wait-WinRtOperation {
        param(
            [Parameter(Mandatory = $true)] [object] $Operation,
            [Parameter(Mandatory = $true)] [type] $ResultType
        )

        $method = $script:asTaskMethod.MakeGenericMethod($ResultType)
        $task = $method.Invoke($null, @($Operation))
        $task.Wait()
        return $task.Result
    }

    $rawRequest = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawRequest)) {
        Write-JsonResult (New-TopLevelError -Code "empty_request" -Message "Expected a UTF-8 JSON request on stdin.")
        exit 0
    }

    try {
        $request = $rawRequest | ConvertFrom-Json
    }
    catch {
        Write-JsonResult (New-TopLevelError -Code "invalid_json" -Message $_.Exception.Message)
        exit 0
    }

    $languageTag = "zh-Hans-CN"
    if ($request.PSObject.Properties.Name -contains "language" -and -not [string]::IsNullOrWhiteSpace([string]$request.language)) {
        $languageTag = [string]$request.language
    }

    $requestedPaths = @()
    if ($request.PSObject.Properties.Name -contains "paths" -and $null -ne $request.paths) {
        $requestedPaths = @($request.paths)
    }

    $availableLanguages = @(
        [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages |
            ForEach-Object { $_.LanguageTag }
    )

    try {
        $language = New-Object Windows.Globalization.Language($languageTag)
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    }
    catch {
        Write-JsonResult (New-TopLevelError -Code "engine_initialization_failed" -Message $_.Exception.Message -Language $languageTag -AvailableLanguages $availableLanguages)
        exit 0
    }

    if ($null -eq $engine) {
        Write-JsonResult (New-TopLevelError -Code "engine_unavailable" -Message "No Windows OCR engine is installed for the requested language." -Language $languageTag -AvailableLanguages $availableLanguages)
        exit 0
    }

    $items = New-Object 'System.Collections.Generic.List[object]'

    foreach ($requestedPath in $requestedPaths) {
        $pathText = [string]$requestedPath
        $item = [ordered]@{
            path = $pathText
            ok = $false
            text = ""
            line_count = 0
            lines = @()
            error = $null
        }

        $stream = $null
        $bitmap = $null

        try {
            if ([string]::IsNullOrWhiteSpace($pathText)) {
                throw [System.IO.FileNotFoundException]::new("The image path is empty.")
            }

            $fullPath = [System.IO.Path]::GetFullPath($pathText)
            $item.path = $fullPath

            if (-not [System.IO.File]::Exists($fullPath)) {
                $item.error = [ordered]@{
                    code = "file_not_found"
                    message = "The image file does not exist."
                }
                $null = $items.Add($item)
                continue
            }

            $storageFile = Wait-WinRtOperation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fullPath)) ([Windows.Storage.StorageFile])
            $stream = Wait-WinRtOperation ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
            $decoder = Wait-WinRtOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $bitmap = Wait-WinRtOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $ocrResult = Wait-WinRtOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

            $lines = New-Object 'System.Collections.Generic.List[object]'
            foreach ($ocrLine in @($ocrResult.Lines)) {
                $words = New-Object 'System.Collections.Generic.List[object]'
                foreach ($ocrWord in @($ocrLine.Words)) {
                    $rect = $ocrWord.BoundingRect
                    $null = $words.Add([ordered]@{
                        text = [string]$ocrWord.Text
                        rect = [ordered]@{
                            x = [math]::Round([double]$rect.X, 2)
                            y = [math]::Round([double]$rect.Y, 2)
                            width = [math]::Round([double]$rect.Width, 2)
                            height = [math]::Round([double]$rect.Height, 2)
                        }
                    })
                }

                $null = $lines.Add([ordered]@{
                    text = [string]$ocrLine.Text
                    words = $words.ToArray()
                })
            }

            $item.ok = $true
            $item.text = [string]$ocrResult.Text
            $item.line_count = $lines.Count
            $item.lines = $lines.ToArray()
        }
        catch {
            $item.error = [ordered]@{
                code = "recognition_failed"
                message = $_.Exception.Message
            }
        }
        finally {
            if ($null -ne $bitmap) {
                $bitmap.Dispose()
            }
            if ($null -ne $stream) {
                $stream.Dispose()
            }
        }

        $null = $items.Add($item)
    }

    Write-JsonResult ([ordered]@{
        available = $true
        engine = "Windows.Media.Ocr"
        language = $languageTag
        available_languages = @($availableLanguages)
        items = $items.ToArray()
        error = $null
    })
}
catch {
    Write-JsonResult (New-TopLevelError -Code "helper_failure" -Message $_.Exception.Message)
}
