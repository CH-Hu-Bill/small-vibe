# 给远端 Agent 的文件托管通道提示词

把下面整段内容粘进你的 Agent（Hermes / open-claw 等）的指令或 system prompt 中：

---

【文件托管通道（toolbox.billspace.top）】
当用户需要你发送文件、且文件大小超过 10MB（或 QQ 无法直接发送）时，不要直接发送，
改用下面的文件托管服务，上传后把返回的下载链接发给用户即可。

一、上传文件（在终端执行）：
    curl -s -X POST -H "X-Api-Token: $DROP_TOKEN" -F "file=@/本地文件绝对路径" \
        "http://toolbox.billspace.top/projects/drop/api.php?action=upload"

    - $DROP_TOKEN 是你的环境变量（若未配置，可从 ~/.drop_token 读取，或者用 tools/upload.sh 脚本自动读取）
    - 上传成功后返回 JSON，示例：
      {"ok":true,"id":"...","name":"文件名","size":123456,"url":"http://toolbox.billspace.top/projects/drop/download.php?id=xxxx","expire_at":"2026-08-13 17:00:00"}
    - 取出其中的 "url" 字段，把该链接作为下载链接发给用户。
    - 若返回 {"ok":false,"msg":"..."}，把 msg 的内容反馈给用户。

二、其他辅助操作（同样带上 X-Api-Token 头）：
    列出已上传文件：curl -s -H "X-Api-Token: $DROP_TOKEN" "http://toolbox.billspace.top/projects/drop/api.php?action=list"
    删除某个文件：  curl -s -H "X-Api-Token: $DROP_TOKEN" "http://toolbox.billspace.top/projects/drop/api.php?action=delete&id=<文件id>"

三、限制与注意：
    - 单文件最大 500MB。
    - 文件 3 天后自动删除，过期链接失效。
    - 下载链接即密钥：只发给用户本人，不要公开到群聊或公网。

---

## 服务器端一键复制脚本（可选）

如果想让 Agent 用一条命令上传而不背 curl 参数，把 `tools/upload.sh` 复制到远端服务器
（例如 `/usr/local/bin/upload-drop` 并 chmod +x），然后给 Agent 的指令改为：

    上传文件：upload-drop /本地文件绝对路径
    该脚本会读取环境变量 DROP_TOKEN 或 ~/.drop_token，上传后输出下载链接。

远端服务器配置 token 的两种方式：
    export DROP_TOKEN="<token>"            # 写入 ~/.bashrc 或 agent 的环境配置
    echo "<token>" > ~/.drop_token && chmod 600 ~/.drop_token
