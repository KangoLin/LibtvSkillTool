Add-Type -AssemblyName System.IO.Compression.FileSystem
try {
    [System.IO.Compression.ZipFile]::ExtractToDirectory('E:\libtv-project\libtv-desktop\src\ffmpeg\ffmpeg.zip', 'E:\libtv-project\libtv-desktop\src\ffmpeg\extract')
    Write-Host "Extracted successfully"
    Get-ChildItem 'E:\libtv-project\libtv-desktop\src\ffmpeg\extract' | ForEach-Object { Write-Host $_.Name }
} catch {
    Write-Host "Error: $_"
}