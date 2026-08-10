# Agent 工作约定

本仓库是个人小创意聚合源码库。作为 Agent 在此仓库内工作，请遵守以下约定。

## 给用户发送大文件（>10MB）

QQ 有 10MB 发送上限。当需要把大于 10MB 的文件发给用户时，不要直接尝试发送，改用文件中转通道（托管在 `toolbox.billspace.top/projects/drop`）。

### 场景一：本机 opencode（本仓库环境）

```
powershell -File tools\upload.ps1 <文件路径>
# 或
bash tools/upload.sh <文件路径>
```

上传成功后会输出下载链接，把该链接发给用户即可。

### 场景二：远端 Agent（Hermes / open-claw 等，部署在别的服务器）

远端 Agent 通过终端执行 curl 请求网站完成上传。直接把 `tools/AGENT_PROMPT.md` 的内容粘进该 Agent 的指令/system prompt，核心命令：

```
curl -s -X POST -H "X-Api-Token: $DROP_TOKEN" -F "file=@/文件绝对路径" "http://toolbox.billspace.top/projects/drop/api.php?action=upload"
```

成功返回 `{"ok":true,"url":"http://toolbox.billspace.top/projects/drop/download.php?id=xxx",...}`，把 `url` 发给用户。也可把 `tools/upload.sh` 复制到远端服务器，让 Agent 一句 `upload-drop <文件路径>` 完成。

### 共同注意事项

- 文件 3 天后自动删除，过期链接失效。
- 单文件上限 500MB。
- token 保存在本机 `tools/.drop_token`（或远端 `~/.drop_token` / 环境变量 `DROP_TOKEN`），不要打印、不要提交到 git。
- 下载链接即密钥：只发给用户本人，不要公开。

## 其他

- 每个小创意项目单独放一个文件夹，并在 README 顶部"项目列表"登记。
