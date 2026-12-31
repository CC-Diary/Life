# LifeOS · Windows 本地版

适用于 Windows 10/11，需 Node.js ≥ 24.2 和 Windows PowerShell。可直接使用已安装的 DeepSeek Harness 自带 Node，或到 https://nodejs.org/ 安装当前 LTS；压缩包不捆绑运行时。此包仅供已获授权的用户使用，许可见 `app/LICENSE`。

1. 先在原窗口按 Ctrl+C 关闭正在运行的 LifeOS。将压缩包**全部解压**到普通文件夹，保留安装包用于卸载。
2. 双击 `Install.cmd`，将代码安装到 `%LOCALAPPDATA%\LifeOS\app`，为当前用户创建桌面快捷方式。不需要管理员权限。若系统不允许脚本执行，请咨询管理员，不要关闭系统防护。
3. 双击桌面 LifeOS 打开本机工作台 http://127.0.0.1:4319/ 。保持启动窗口开启，结束时按 Ctrl+C。启动器只连接本机，不启用云端模型。不要在项目版运行时使用此快捷方式，以免访问了另一个版本的服务。
4. 数据在 `%LOCALAPPDATA%\LifeOS\data`，个人库与演示库分别存于 `personal`、`stage`；**与项目源码目录下的 data 独立，不自动迁移**。请先关闭所有服务，再备份此目录到安全位置。仅在首次安装且目标目录为空时，可在停止服务后复制原项目的 `data\personal` 到新位置。不要在安装目录中保存个人资料。
5. 升级前先关闭服务并备份数据，解压新版后再运行 `Install.cmd`。安装器只替换程序，保留用户数据。卸载请关闭服务后双击解压目录里的 `Uninstall.cmd` 并按 Y 确认；卸载保留数据和手工修改的文件。安装包校验用于检测文件损坏，不等同于数字签名。

开发者：在仓库根目录运行 `python windows/build.py`，按发布白名单生成上一级目录中的 `LifeOS-Windows.zip`。完整解压后，可运行 `node windows/check.mjs 解压目录` 进行临时目录模拟测试，不会写入桌面或真实安装目录。
