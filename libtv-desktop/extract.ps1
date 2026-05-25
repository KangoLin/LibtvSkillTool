Add-Type -AssemblyName System.IO.Compression.FileSystem
try {
    [System.IO.Compression.ZipFile]::ExtractToDirectory('E:\libtv-project\libtv-desktop\src\ffmpeg\ffmpeg.zip', 'E:\libtv-project\libtv-desktop\src\ffmpeg')
    Write-Host "Extracted successfully"
} catch {
    Write-Host "Error: $_"
}