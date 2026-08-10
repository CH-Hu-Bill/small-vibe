#!/usr/bin/env bash
set -euo pipefail

FILE_PATH="${1:?用法: upload.sh <文件路径>}"
BASE_URL="${2:-http://toolbox.billspace.top/projects/drop}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOKEN_FILE="${SCRIPT_DIR}/.drop_token"

[ -f "$FILE_PATH" ] || { echo "文件不存在: $FILE_PATH" >&2; exit 1; }

# token 优先级：环境变量 DROP_TOKEN > 文件 ~/.drop_token > 脚本同目录 .drop_token
if [ -n "${DROP_TOKEN:-}" ]; then
    TOKEN="$DROP_TOKEN"
elif [ -f "$HOME/.drop_token" ]; then
    TOKEN="$(tr -d '[:space:]' < "$HOME/.drop_token")"
elif [ -f "$TOKEN_FILE" ]; then
    TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
else
    echo "缺少 token：请设置环境变量 DROP_TOKEN，或在 ~/.drop_token 存放 token" >&2
    exit 1
fi

SIZE=$(stat -c%s "$FILE_PATH" 2>/dev/null || stat -f%z "$FILE_PATH")
if [ "$SIZE" -gt 524288000 ]; then
    echo "文件超过 500MB 上限，无法上传" >&2
    exit 1
fi

RESP="$(curl -s -X POST -H "X-Api-Token: $TOKEN" -F "file=@$FILE_PATH" "$BASE_URL/api.php?action=upload")"

if ! echo "$RESP" | grep -q '"ok":true'; then
    echo "上传失败: $RESP" >&2
    exit 1
fi

echo "上传成功"
echo "$RESP" | grep -o '"url":"[^"]*"' | sed 's/"url":"\(.*\)"/下载链接: \1/'
