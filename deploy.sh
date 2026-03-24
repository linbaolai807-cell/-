#!/bin/bash
# ========================================
# 自动外链提交工具 - 一键部署脚本
# 在 Ubuntu 22.04 VPS 上运行此脚本
# 用法: bash deploy.sh
# ========================================

set -e

echo "╔══════════════════════════════════════════════════╗"
echo "║                                                  ║"
echo "║   🔗 自动外链提交工具 - 一键部署                  ║"
echo "║                                                  ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""

# 颜色
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

# 检查是否 root
if [ "$EUID" -ne 0 ]; then
  echo -e "${RED}❌ 请用 root 用户运行此脚本${NC}"
  echo "   执行: sudo bash deploy.sh"
  exit 1
fi

# ======== 1. 系统更新 ========
echo -e "${YELLOW}📦 Step 1/6: 更新系统包...${NC}"
apt-get update -qq
apt-get upgrade -y -qq
echo -e "${GREEN}✅ 系统已更新${NC}"

# ======== 2. 安装 Node.js 22 ========
echo -e "${YELLOW}📦 Step 2/6: 安装 Node.js...${NC}"
if command -v node &> /dev/null; then
  NODE_VER=$(node -v)
  echo "   已安装 Node.js $NODE_VER"
else
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
  echo -e "${GREEN}✅ Node.js $(node -v) 已安装${NC}"
fi

# ======== 3. 安装编译工具 (for better-sqlite3) ========
echo -e "${YELLOW}📦 Step 3/6: 安装编译工具...${NC}"
apt-get install -y -qq python3 make g++ build-essential
echo -e "${GREEN}✅ 编译工具已安装${NC}"

# ======== 4. 安装项目依赖 ========
echo -e "${YELLOW}📦 Step 4/6: 安装项目依赖...${NC}"
cd /opt/backlink-tool 2>/dev/null || {
  echo -e "${RED}❌ 目录 /opt/backlink-tool 不存在${NC}"
  echo "   请先上传项目文件到 /opt/backlink-tool/"
  echo "   需要的文件: server.js, package.json, config/, src/, public/, data/"
  exit 1
}

npm install --production
echo -e "${GREEN}✅ npm 依赖已安装${NC}"

# ======== 5. 安装 Playwright + Chromium ========
echo -e "${YELLOW}📦 Step 5/6: 安装 Playwright 和 Chromium...${NC}"
npx playwright install chromium
npx playwright install-deps chromium
echo -e "${GREEN}✅ Playwright + Chromium 已安装${NC}"

# ======== 6. 配置 PM2 ========
echo -e "${YELLOW}📦 Step 6/6: 配置 PM2 进程管理...${NC}"
npm install -g pm2

# 创建 PM2 配置
cat > ecosystem.config.cjs << 'EOF'
module.exports = {
  apps: [{
    name: 'backlink-tool',
    script: 'server.js',
    cwd: '/opt/backlink-tool',
    env: {
      NODE_ENV: 'production'
    },
    max_memory_restart: '1G',
    restart_delay: 5000,
    max_restarts: 10,
    log_date_format: 'YYYY-MM-DD HH:mm:ss',
  }]
};
EOF

# 启动服务
pm2 delete backlink-tool 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup -u root --hp /root 2>/dev/null || true

echo -e "${GREEN}✅ PM2 已配置并启动${NC}"

# ======== 7. 添加 Swap (防止 OOM) ========
if [ ! -f /swapfile ]; then
  echo -e "${YELLOW}📦 Bonus: 创建 2G swap 空间...${NC}"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo -e "${GREEN}✅ Swap 已创建${NC}"
fi

# ======== 完成 ========
echo ""
echo "╔══════════════════════════════════════════════════╗"
echo "║                                                  ║"
echo "║   ✅ 部署完成!                                    ║"
echo "║                                                  ║"
echo "║   仪表盘: http://localhost:3700                  ║"
echo "║                                                  ║"
echo "║   常用命令:                                       ║"
echo "║   pm2 logs backlink-tool    # 查看日志            ║"
echo "║   pm2 restart backlink-tool # 重启服务            ║"
echo "║   pm2 status                # 查看状态            ║"
echo "║                                                  ║"
echo "║   本地访问仪表盘 (SSH隧道):                       ║"
echo "║   ssh -L 3700:localhost:3700 root@服务器IP        ║"
echo "║   然后浏览器打开 http://localhost:3700            ║"
echo "║                                                  ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""
echo -e "${GREEN}🎉 一切就绪! 开始提交外链吧!${NC}"
