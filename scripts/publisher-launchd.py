#!/usr/bin/env python3
"""Generate a private work publisher LaunchAgent; never install or run it."""
import argparse
import os
from pathlib import Path
import plistlib
import re
import shlex
import stat
from urllib.parse import urlsplit


def absolute_file(value, parser, description):
    path = Path(value).expanduser()
    if not path.is_absolute() or not path.is_file():
        parser.error(f'{description}需要已存在文件的绝对路径')
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--release', required=True, help='已安装独立发行目录的绝对路径')
    parser.add_argument('--node', required=True, help='已安装 Node 可执行文件的绝对路径')
    parser.add_argument('--token-file', required=True)
    parser.add_argument('--url', required=True, help='wss://HOST/room/publisher')
    parser.add_argument('--source', default='ws://127.0.0.1:4610/ws')
    parser.add_argument('--output', required=True)
    parser.add_argument('--log-dir', required=True)
    parser.add_argument('--label', default='local.agent-office.publisher')
    args = parser.parse_args()
    release = Path(args.release).expanduser()
    if not release.is_absolute() or not release.is_dir():
        parser.error('发行目录需要已存在目录的绝对路径')
    node = absolute_file(args.node, parser, 'Node')
    if not os.access(node, os.X_OK):
        parser.error('Node 文件不可执行')
    entry = absolute_file(str(release / 'bin/agent-office.js'), parser, '发布入口')
    absolute_file(str(release / 'dist/server/server/publisher/main.js'), parser, '发布模块')
    token = absolute_file(args.token_file, parser, '令牌')
    # Inspect and read the same descriptor. Refuse symlink leaves and world/group access.
    try:
        fd = os.open(token, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600 or info.st_uid != os.getuid() or info.st_size > 512:
                parser.error('令牌必须为本人拥有的 0600 普通文件')
            if not re.fullmatch(rb'[A-Za-z0-9_-]{32,256}', stream.read().strip()):
                parser.error('令牌文件格式无效')
    except OSError:
        parser.error('无法安全读取令牌文件')
    try:
        remote, source = urlsplit(args.url), urlsplit(args.source)
        if remote.scheme != 'wss' or not remote.hostname or remote.path != '/room/publisher' or remote.username or remote.password or remote.query or remote.fragment:
            raise ValueError()
        if source.scheme != 'ws' or source.hostname not in ('127.0.0.1', '::1') or source.path != '/ws' or source.username or source.password or source.query or source.fragment:
            raise ValueError()
        for url in (remote, source):
            if url.port is not None and not 1 <= url.port <= 65535:
                raise ValueError()
    except ValueError:
        parser.error('需要无凭据的 WSS 云端地址和 loopback WS 来源地址')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,127}', args.label):
        parser.error('服务标识格式无效')
    output, logs = Path(args.output).expanduser(), Path(args.log_dir).expanduser()
    if not output.is_absolute() or not logs.is_absolute():
        parser.error('输出文件和日志目录需要绝对路径')
    if not output.parent.is_dir():
        parser.error('输出文件的父目录必须已存在')
    plist = dict(
        Label=args.label, WorkingDirectory=str(release),
        ProgramArguments=[str(node), str(entry), 'publish', '--url', args.url,
                          '--token-file', str(token), '--source', args.source],
        RunAtLoad=True, KeepAlive=True, ThrottleInterval=30,
        ProcessType='Background', Nice=10,
        EnvironmentVariables={'PATH': str(node.parent) + ':/usr/bin:/bin'},
        StandardOutPath=str(logs / 'publisher.log'),
        StandardErrorPath=str(logs / 'publisher.log'),
    )
    try:
        fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'wb') as stream:
            plistlib.dump(plist, stream)
    except FileExistsError:
        parser.error('输出文件已存在；请另选文件名，保留原文件')
    print(f'已生成 {output}；未安装、启动或重启服务。')
    print(shlex.join(['mkdir', '-p', str(logs)]))
    print(f'launchctl bootstrap gui/$(id -u) {shlex.quote(str(output))}')
    print(f'launchctl print gui/$(id -u)/{shlex.quote(args.label)}')
    print(f'launchctl bootout gui/$(id -u) {shlex.quote(str(output))}  # 停止分享')


if __name__ == '__main__':
    main()
