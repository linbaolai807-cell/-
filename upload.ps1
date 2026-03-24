# ========================================
# 上传项目到云服务器 (在本地 Windows PowerShell 执行)
# 用法: .\upload.ps1 -ServerIP "你的服务器IP"
# ========================================

param(
    [Parameter(Mandatory=$true)]
    [string]$ServerIP,
    [string]$User = "root",
    [string]$RemotePath = "/opt/backlink-tool"
)

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "╔══════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║   📤 上传项目到云服务器                            ║" -ForegroundColor Cyan
Write-Host "║   服务器: $User@$ServerIP                         " -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# Step 1: 在服务器上创建目录
Write-Host "📁 Step 1: 创建远程目录..." -ForegroundColor Yellow
ssh "${User}@${ServerIP}" "mkdir -p ${RemotePath}/data ${RemotePath}/config ${RemotePath}/src ${RemotePath}/public"

# Step 2: 上传核心文件
Write-Host "📤 Step 2: 上传项目文件..." -ForegroundColor Yellow

$filesToUpload = @(
    "server.js",
    "package.json",
    "package-lock.json",
    "deploy.sh"
)

foreach ($file in $filesToUpload) {
    $localPath = Join-Path $ProjectDir $file
    if (Test-Path $localPath) {
        Write-Host "  → $file" -ForegroundColor Gray
        scp $localPath "${User}@${ServerIP}:${RemotePath}/"
    }
}

# Step 3: 上传目录
Write-Host "📤 Step 3: 上传目录..." -ForegroundColor Yellow

$dirsToUpload = @("config", "src", "public")
foreach ($dir in $dirsToUpload) {
    $localPath = Join-Path $ProjectDir $dir
    if (Test-Path $localPath) {
        Write-Host "  → $dir/" -ForegroundColor Gray
        scp -r $localPath "${User}@${ServerIP}:${RemotePath}/"
    }
}

# Step 4: 上传数据库
Write-Host "📤 Step 4: 上传数据库..." -ForegroundColor Yellow
$dbPath = Join-Path $ProjectDir "data\database.sqlite"
if (Test-Path $dbPath) {
    Write-Host "  → data/database.sqlite ($('{0:N1}' -f ((Get-Item $dbPath).Length / 1MB)) MB)" -ForegroundColor Gray
    scp $dbPath "${User}@${ServerIP}:${RemotePath}/data/"
}

# Step 5: 在服务器运行部署脚本
Write-Host ""
Write-Host "🚀 Step 5: 运行部署脚本..." -ForegroundColor Yellow
ssh "${User}@${ServerIP}" "cd ${RemotePath} && bash deploy.sh"

Write-Host ""
Write-Host "✅ 上传完成!" -ForegroundColor Green
Write-Host ""
Write-Host "📌 下一步:" -ForegroundColor Cyan
Write-Host "  1. 建立 SSH 隧道访问仪表盘:" -ForegroundColor White
Write-Host "     ssh -L 3700:localhost:3700 ${User}@${ServerIP}" -ForegroundColor Gray
Write-Host "  2. 浏览器打开: http://localhost:3700" -ForegroundColor White
Write-Host ""
