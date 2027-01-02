#!/usr/bin/env python3
"""Read-only, offline release preflight for 新星裂隙. No platform credentials."""

import argparse
import json
import os
import re
import subprocess
import sys
import zipfile
import zlib
from datetime import datetime, timezone
from pathlib import Path

from packages import InvalidPackage, check_contents, inspect, object_from_json, sha256_file

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
PLATFORMS = json.loads((HERE / 'platforms.json').read_text(encoding='utf-8'))
METRICS = {'zipBytes': 'ZIP', 'uncompressedBytes': '展开总量', 'largestFile': '最大文件',
           'entryBytes': '入口', 'mainBytes': '主包', 'stagedBytes': 'packs/ 外',
           'coverBytes': '内置封面', 'fileCount': '文件数', 'pathLength': '最长路径'}
STATUS = {'pass': '通过', 'warning': '有提醒', 'failed': '未通过', 'manual': '待专用流程'}
EVIDENCE = Path('原画与记录/校验')


def project_inputs():
    value = subprocess.check_output(
        ['node', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', str(HERE / 'inputs.js')],
        cwd=PROJECT, timeout=20)
    project = object_from_json(value, '项目构建输入')
    if project['modes'] != ['expedition'] or project['mode'] != 'expedition':
        raise InvalidPackage('当前项目须只有首领远征 expedition 一个玩法')
    project['wechatVersion'] = project['version'].replace('.', '-')
    return project


def measure(channel, rule, files, zip_bytes):
    sizes = {name: f.size for name, f in files.items()}
    total = sum(sizes.values())
    metrics = {
        'fileCount': len(files), 'uncompressedBytes': total, 'zipBytes': zip_bytes,
        'entryBytes': sizes.get(rule['entry'], 0), 'largestFile': max(sizes.values()),
        'pathLength': max(map(len, files))}
    if channel == 'wechat':
        metrics['musicBytes'] = sum(n for path, n in sizes.items() if path.startswith('music/'))
        metrics['mainBytes'] = total - metrics['musicBytes']
    if channel == 'play':
        metrics['stagedBytes'] = sum(n for path, n in sizes.items() if not path.startswith('packs/'))
        metrics['coverBytes'] = sizes.get('cover.webp', 0)
    return metrics


def check_limits(rule, metrics, result):
    for group in ('limits', 'advisory'):
        for key, limit in rule.get(group, {}).items():
            used = metrics[key]
            exclusive = key in rule.get('exclusive', [])
            remaining = limit - used - int(exclusive)
            advisory = group == 'advisory'
            target = ('建议' if advisory else '上限') + (' < ' if exclusive else ' ≤ ')
            label = f'{METRICS[key]} {used:,}，{target}{limit:,}'
            result['budgets'].append({
                'metric': key, 'advisory': advisory, 'limit': limit, 'exclusive': exclusive,
                'used': used, 'remaining': remaining})
            if remaining < 0:
                result['warnings' if advisory else 'errors'].append(f'{label}，超出 {-remaining:,}')
            elif used * 10 >= limit * 9:
                result['warnings'].append(f'{label}，仅余 {remaining:,}')


def read_record(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 4 * 1024 * 1024:
        raise InvalidPackage(f'{path.name} 不是可读取的小型本地清单')
    return path.read_bytes()


def checksum_index(dist):
    sums = dist / 'SHA256SUMS.txt'
    if not sums.exists():
        return {}
    values = {}
    for line in read_record(sums).decode('utf-8-sig').splitlines():
        match = re.fullmatch(r'([a-fA-F0-9]{64}) [ *](.+)', line)
        if not match or match[2] in values:
            raise InvalidPackage('SHA256SUMS.txt 格式错误或含重复路径')
        # Use the manifest for comparison only. Never open a path provided by it.
        values[match[2]] = match[1].lower()
    if not values:
        raise InvalidPackage('SHA256SUMS.txt 为空')
    return values


def verify_batch(dist, channel, rule, result):
    index = checksum_index(dist)
    folder = Path(rule['folder']) if rule.get('manual') else Path(rule['distribution']).parent

    def check_digest(relative, digest=None):
        if index and index.get(relative.as_posix()) != (digest or sha256_file(dist / relative)):
            result['errors'].append(f'{relative} 与 SHA256SUMS.txt 不符或缺少条目')

    def metadata(filename):
        path = EVIDENCE / filename
        if not (dist / path).exists():
            return None
        raw = read_record(dist / path)
        check_digest(path)
        return object_from_json(raw, filename)

    for name in ['上架资料.txt', *rule.get('materials', [])]:
        relative = folder / name
        file = dist / relative
        if file.is_symlink() or not file.is_file() or not file.stat().st_size:
            result['warnings'].append(f'待补充或核对渠道资料 {relative}')
        else:
            check_digest(relative)
    if rule.get('manual'):
        return
    source = metadata('source.json')
    if source is not None:
        snapshot = source.get('snapshot')
        if isinstance(snapshot, str) and re.fullmatch(r'[\w.-]{1,96}', snapshot):
            result['snapshot'] = snapshot
        else:
            result['warnings'].append('本批次缺少可识别的构建编号')
        if source.get('version') != result['version']:
            result['errors'].append('批次 source.json 版本与当前项目不符，请核对构建来源')
    else:
        result['warnings'].append('缺少 source.json，批次版本未核实')
    check_digest(Path(rule['distribution']), result['sha256'])
    receipts = metadata('packages.json')
    if receipts is None:
        result['warnings'].append('没有 packages.json，无法与打包时的文件清单比对')
        return
    row = receipts.get(rule.get('receiptKey', channel))
    if not isinstance(row, dict):
        result['errors'].append('packages.json 缺少本渠道记录')
        return
    expected = {'file': rule['distribution'], 'sha256': result['sha256'], 'mode': 'expedition'}
    for key in ('fileCount', 'zipBytes', 'uncompressedBytes', 'largestFile'):
        expected[key] = result['metrics'][key]
    bad = [k for k, v in expected.items() if row.get(k) != v]
    if bad:
        result['errors'].append('与 packages.json 不符的字段包括 ' + '、'.join(bad))
    else:
        result['matchedReceipt'] = True


def package_path(build, dist, rule, project):
    if dist and 'distribution' in rule:
        return dist / rule['distribution']
    if 'local' in rule:
        return build / rule['local'].format(**project)
    return None


def check_channel(key, project, build, dist=None, override=None):
    rule = PLATFORMS[key]
    path = override or package_path(build, dist, rule, project)
    version = project['xhsVersion' if key == 'xhs' else 'version']
    relative = os.path.relpath(path, PROJECT) if path else None
    if relative and relative.startswith('..' + os.sep):
        relative = path.name
    result = {
        'channel': key, 'name': rule['name'], 'version': version, 'entry': rule.get('entry'),
        'artifact': relative, 'metrics': {}, 'budgets': [], 'largestFiles': [],
        'sha256': None, 'errors': [], 'warnings': [], 'next': rule['next'], 'source': rule['source']}
    errors = result['errors']
    warnings = result['warnings']
    use_batch = dist and ('distribution' in rule or rule.get('manual'))
    try:
        if rule.get('manual'):
            if dist:
                verify_batch(dist, key, rule, result)
        elif path is None:
            errors.append('未找到发行批次，请用 --dist 指定资料目录或 --artifact 指定单包')
        elif not path.exists():
            message = '缺少目标产物，请按清单构建或指定实际路径'
            if key == 'wechat' and build.is_dir():
                other = sorted(p.name for p in build.glob('wechat-*') if p.is_dir())
                if other:
                    message += '。另有 ' + '、'.join(other[:3]) + '，未自动替代'
            errors.append(message)
        else:
            if override and 'local' in rule and not use_batch and key != 'itch':
                if path.name != Path(rule['local'].format(**project)).name:
                    warnings.append('手动路径与当前版本的构建名称不同，请核对版本号和构建号')
            files, result['sha256'], zip_bytes = inspect(path, key == 'wechat')
            metrics = measure(key, rule, files, zip_bytes)
            result['metrics'] = metrics
            result['largestFiles'] = [
                {'path': name, 'bytes': file.size}
                for name, file in sorted(files.items(), key=lambda item: (-item[1].size, item[0].lower()))[:3]]
            if key == 'wechat':
                main = {n: f.size for n, f in files.items() if not n.startswith('music/')}
                result['largestMainFiles'] = [
                    {'path': n, 'bytes': main[n]} for n in sorted(main, key=main.get, reverse=True)[:3]]
                config = read_record(PROJECT / 'project.config.json')
                project = dict(project, appId=object_from_json(config, '项目配置').get('appid'))
            check_limits(rule, metrics, result)
            if use_batch:
                verify_batch(dist, key, rule, result)
            check_contents(key, rule, files, project, bool(use_batch))
    except InvalidPackage as exc:
        errors.append(str(exc))
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError):
        errors.append('ZIP 结构、压缩数据或 CRC 校验失败，请重新打包')
    except (OSError, ValueError, RecursionError) as exc:
        errors.append(f'无法读取文件、条目名称或元数据，请核实输入（{type(exc).__name__}）')
    if key == 'xhs':
        result['rewardEnabled'] = project['xhsReward']
    result['status'] = ('failed' if errors else 'manual' if rule.get('manual')
                        else 'warning' if warnings else 'pass')
    return result


def arguments(argv):
    parser = argparse.ArgumentParser(description='新星裂隙 · 多平台包体预检。仅访问本地文件，不执行包内脚本。')
    parser.add_argument('--list', action='store_true', help='显示渠道编号与预期入口')
    parser.add_argument('--only', help='只检查给定渠道，多个编号用逗号分隔')
    parser.add_argument('--build-dir', type=Path, default=PROJECT / 'build', help='本地构建根目录，默认 build/')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--local', action='store_true', help='只用工程构建的微信、TapTap 国内版、小红书、itch 中文包')
    mode.add_argument('--dist', type=Path, help='指定 distribution-批次目录，默认仅当恰有一个批次时自动选用')
    parser.add_argument('--artifact', action='append', default=[], metavar='ID=PATH',
                        help='直接检查指定产物，可重复。仅检查列出的渠道，可加 --dist 比对原批次')
    parser.add_argument('--strict', action='store_true', help='提醒和人工待办也以非零状态退出')
    parser.add_argument('--json', action='store_true', help='仅将 JSON 写入标准输出')
    parser.add_argument('--report', type=Path, help='写出 preflight.json 和 checklist.md，拒绝覆盖已有报告')
    args = parser.parse_args(argv)
    if args.list:
        return args
    args.overrides = {}
    for assignment in args.artifact:
        key, _, path = assignment.partition('=')
        if key not in PLATFORMS or not path or key in args.overrides or PLATFORMS[key].get('manual'):
            parser.error('--artifact 需要唯一的可检查渠道编号和路径，如 itch=build/itch/nova-breach-html5.zip')
        args.overrides[key] = Path(path)
    if args.overrides and (args.only is not None or args.local):
        parser.error('--artifact 已选择目标，不能与 --only 或 --local 共用')
    local = [k for k, r in PLATFORMS.items() if 'local' in r]
    keys = [s.strip() for s in args.only.split(',')] if args.only is not None else (
        list(args.overrides) or (local if args.local else list(PLATFORMS)))
    if len(keys) != len(set(keys)) or any(k not in (local if args.local else PLATFORMS) for k in keys):
        parser.error('渠道名重复、不存在或不支持当前模式，请用 --list 查看')
    args.keys = keys
    if args.dist and not args.dist.is_dir():
        parser.error('--dist 需要存在的发行目录')
    if not args.dist and not args.local and not args.overrides and any(
            'distribution' in PLATFORMS[k] or PLATFORMS[k].get('manual') for k in keys):
        choices = [p for p in args.build_dir.glob('distribution-*') if p.is_dir()]
        if len(choices) > 1:
            parser.error('存在多个发行批次，请显式指定 --dist，或用 --local 检查本地构建')
        args.dist = choices[0] if choices else None
    return args


def run(args):
    project = project_inputs()
    rows = [check_channel(key, project, args.build_dir, args.dist, args.overrides.get(key))
            for key in args.keys]
    totals = {status: sum(r['status'] == status for r in rows) for status in STATUS}
    passed = (not totals['failed'] and bool(totals['pass'] + totals['warning'])
              and (not args.strict or totals['pass'] == len(rows)))
    return {'schema': 1, 'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'version': project['version'], 'mode': project['mode'],
            'distribution': args.dist.name if args.dist else None, 'strict': args.strict,
            'preflightPassed': passed, 'summary': totals, 'channels': rows}


def summary(report):
    label = '可检包通过' if report['preflightPassed'] else '本地预检未通过'
    counts = ' · '.join(f'{text} {report["summary"][key]}' for key, text in STATUS.items())
    strict = '（严格）' if report['strict'] else ''
    return f'{label}{strict}　{counts}'


def display(number):
    return f'{number:,}' if number is not None else '—'


def console(report):
    for row in report['channels']:
        metrics = row['metrics']
        stats = '　'.join(f'{METRICS[k]} {display(metrics[k])}' for k in
                          ('zipBytes', 'mainBytes', 'uncompressedBytes', 'fileCount')
                          if metrics.get(k) is not None)
        print(f'[{STATUS[row["status"]]}] {row["name"]}　{stats}')
        if row['errors'] and row['artifact']:
            print('  ' + row['artifact'])
        for message in row['errors'] + row['warnings']:
            print('  ' + message)
        if row['status'] == 'manual':
            print('  ' + row['next'])
    print(summary(report) + '　体积单位 B，仅检查本地文件。')


def markdown(report):
    def plain(s):
        return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace(
            '|', '&#124;').replace(chr(96), '&#96;').replace('\n', ' ')

    lines = ['# 新星裂隙 · 多平台发布清单', '', '**' + summary(report) + '**', '',
             f'工程 {plain(report["version"])} · 首领远征 · 批次 {plain(report["distribution"] or "本地构建")} · {report["generatedAt"]}',
             '', '本表只记录静态检查。填写实际版本、构建号和回执前，账号、上传、审核与公开状态均待确认。体积按字节计。',
             '', '| 渠道 | 目标版本 | 检查 | ZIP | 展开总量 | 最大文件 | 文件数 |',
             '|---|---|---|---:|---:|---:|---:|']
    for row in report['channels']:
        sizes = ' | '.join(display(row['metrics'].get(k)) for k in
                           ('zipBytes', 'uncompressedBytes', 'largestFile', 'fileCount'))
        version = '待转换' if row['status'] == 'manual' else plain(row['version'])
        lines.append(f'| {row["name"]} | {version} | {STATUS[row["status"]]} | {sizes} |')

    lines.extend(['', '## 批次核对', '',
                  '- [ ] 确认目标渠道、提交版本、构建号、源码快照与可回滚版本。只提交本批次选定的渠道文件。',
                  '- [ ] 运行 npm run check、npm test 和 npm run test:release。真机确认竖屏单手操作、改装、首领、航线、再战及存档。演示不计分。',
                  '- [ ] 核实音乐、图像、字体、录屏授权和 AI 披露，核对分级、隐私、价格与客服资料。',
                  '- [ ] 逐个核实授权身份与历史作品，检查平台预览、可见性和开关。请勿在清单里记录密码或登录链接。'])
    for row in report['channels']:
        lines.extend(['', f'## [{row["name"]}]({row["source"]}) · {STATUS[row["status"]]}', ''])
        if row['artifact']:
            lines.append('- 产物 ' + plain(row['artifact']) + '，入口 ' + row['entry'])
        if row['status'] != 'manual':
            done = 'x' if row['status'] in ('pass', 'warning') else ' '
            lines.append(f'- [{done}] 入口、资源和包体硬性检查通过')
        if row.get('snapshot'):
            lines.append('- 批次快照 ' + plain(row['snapshot']))
        if row['sha256']:
            lines.append('- ' + ('目录清单' if row['channel'] == 'wechat' else '文件') + ' SHA-256 ' + row['sha256'])
        if row.get('matchedReceipt'):
            lines.append('- 已匹配打包时的 packages.json 记录')
        if 'rewardEnabled' in row:
            lines.append('- 工程赞赏开关为' + ('开启' if row['rewardEnabled'] else '关闭'))
        if 'musicBytes' in row['metrics']:
            lines.append(f'- 配乐分包 {row["metrics"]["musicBytes"]:,} B')
        for limit in row['budgets']:
            key = limit['metric']
            sign = '＜' if limit['exclusive'] else '≤'
            kind = '建议' if limit['advisory'] else '上限'
            unit = {'fileCount': '个', 'pathLength': '字符'}.get(key, 'B')
            lines.append(f'- {METRICS[key]} {limit["used"]:,} {unit}，{kind} {sign} {limit["limit"]:,} {unit}，'
                         f'余量 {limit["remaining"]:,} {unit}')
        for key, label in [('largestFiles', '最大文件'), ('largestMainFiles', '主包最大文件')]:
            if row.get(key):
                lines.append('- ' + label + '　' + '、'.join(
                    f'{plain(f["path"])}（{f["bytes"]:,} B）' for f in row[key]))
        for message in row['errors']:
            lines.append('- **阻断**　' + plain(message))
        for message in row['warnings']:
            lines.append('- **提醒**　' + plain(message))
        lines.extend(['- [ ] ' + row['next'], '- [ ] 实际版本 ____　构建号 ____　平台接收回执 ____',
                      '- [ ] 审核状态 ____　公开链接 ____　未登录复测 ____　回滚依据 ____'])
    lines.extend(['', '## 全部目标接收后', '',
                  '- [ ] 按实际发布范围逐项比对平台已接收的版本和构建号。仅编译、本地预检、推送代码、上传失败或结果未确认时不清理。',
                  '- [ ] 全部接收后按工程发布记录自动清理可再生成的旧产物和用完的临时文件。保留交付、回滚、审计、签名、源码、受版本控制文件、调试符号和共享缓存，归属不明则跳过。',
                  '- [ ] 复查保留文件、SHA-256 和可回滚性，记录释放空间 ____ 与跳过原因 ____。本预检脚本不上传也不删除。'])
    return '\n'.join(lines) + '\n'


def write_report(args, report, raw):
    directory = args.report.resolve()
    protected = [args.dist] if args.dist else []
    if 'wechat' in args.keys:
        protected.append(args.overrides.get('wechat', args.build_dir / ('wechat-' + report['version'].replace('.', '-'))))
    if any(directory == p.resolve() or p.resolve() in directory.parents for p in protected):
        raise InvalidPackage('报告请写到发行批次及待检目录之外')
    outputs = {'preflight.json': raw, 'checklist.md': markdown(report)}
    if any((directory / name).exists() or (directory / name).is_symlink() for name in outputs):
        raise InvalidPackage('已有同名报告，为保留人工填写内容，请更换 --report 目录')
    directory.mkdir(parents=True, exist_ok=True)
    for name, content in outputs.items():
        with (directory / name).open('x', encoding='utf-8') as f:
            f.write(content)


def main(argv):
    args = arguments(argv)
    if args.list:
        if args.json:
            print(json.dumps(PLATFORMS, ensure_ascii=False, indent=2))
            return 0
        for key, rule in PLATFORMS.items():
            print(f'{key:12} {rule["name"]}　{rule.get("entry", "专用流程")}')
        return 0
    try:
        report = run(args)
        raw = json.dumps(report, ensure_ascii=False, indent=2) + '\n'
        if args.report:
            write_report(args, report, raw)
        if args.json:
            sys.stdout.write(raw)
        else:
            console(report)
            if args.report:
                print('清单与 JSON 已写入 ' + str(args.report))
        return 0 if report['preflightPassed'] else 1
    except InvalidPackage as exc:
        print(str(exc), file=sys.stderr)
    except (OSError, subprocess.SubprocessError) as exc:
        print(f'请检查 Node 环境、项目输入或报告目录权限（{type(exc).__name__}）', file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
