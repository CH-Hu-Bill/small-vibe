param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string]$BaseUrl = "http://toolbox.billspace.top/projects/drop",
    [string]$TokenFile = ""
)

$ErrorActionPreference = "Stop"

if ($TokenFile -eq "") {
    $TokenFile = Join-Path $PSScriptRoot ".drop_token"
}
if (-not (Test-Path -LiteralPath $FilePath)) {
    Write-Error "文件不存在: $FilePath"
    exit 1
}
if (-not (Test-Path -LiteralPath $TokenFile)) {
    Write-Error "缺少 token 文件: $TokenFile （请向管理员索取并保存为 .drop_token）"
    exit 1
}

$token = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
$fileSize = (Get-Item -LiteralPath $FilePath).Length
if ($fileSize -gt 500MB) {
    Write-Error "文件超过 500MB 上限，无法上传"
    exit 1
}

$raw = & curl.exe -s -X POST -H "X-Api-Token: $token" -F "file=@$FilePath" "$BaseUrl/api.php?action=upload" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Error "curl 调用失败，请检查网络"
    exit 1
}

$resp = $raw | ConvertFrom-Json
if ($resp.ok -ne $true) {
    Write-Error "上传失败: $($resp.msg)"
    exit 1
}

Write-Output "上传成功"
Write-Output "下载链接: $($resp.url)"
Write-Output "文件名: $($resp.name) 大小: $($resp.size) 过期时间: $($resp.expire_at)"
