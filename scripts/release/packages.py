"""Inspect release inputs without extracting archives or executing package code."""

import hashlib
import io
import json
import re
import stat
import unicodedata
import zipfile
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import PurePosixPath
from urllib.parse import unquote, urlsplit


class InvalidPackage(ValueError):
    pass


def sha256_file(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for buf in iter(lambda: f.read(256 * 1024), b''):
            h.update(buf)
    return h.hexdigest()


def object_from_json(value, label):
    def pairs(items):
        obj = {}
        for key, item in items:
            if key in obj:
                raise InvalidPackage(f'{label} 含重复字段')
            obj[key] = item
        return obj

    try:
        result = json.loads(value, object_pairs_hook=pairs)
    except (json.JSONDecodeError, UnicodeError, RecursionError):
        raise InvalidPackage(f'{label} 无法解析为 JSON') from None
    if not isinstance(result, dict):
        raise InvalidPackage(f'{label} 需要 JSON 对象')
    return result


# These are local resource safeguards, separate from the platform limits.
MAX_ENTRIES = 10000
MAX_TOTAL = 1024 ** 3
MAX_TEXT = 64 * 1024 ** 2
TEXT = {'.js', '.mjs', '.html', '.css', '.json', '.txt', '.xml', '.svg'}
UNWANTED = re.compile(
    r'(^|/)(?:\.|__MACOSX(?:/|$)|node_modules(?:/|$)|project\.private\.config\.json$)'
    r'|\.(?:map|zip|tgz|tar|rar|7z|pem|key|p12|mobileprovision|mp4|webm|log|ts|tsx)$', re.I)
PRIVATE = re.compile(
    rb'(?:/Users/|/home/[^/\s]+/|file:///|https?://(?:localhost|127\.0\.0\.1)(?=[:/])'
    rb'|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:access_token|refresh_token|client_secret|X-Amz-Signature)='
    rb'|(?:api[_-]?key|client_secret|access_token|refresh_token)["\x27]?\s*[:=]\s*["\x27][^"\x27\s]{8,})', re.I)


@dataclass
class Resource:
    size: int
    sha256: str
    header: bytes
    text: str = ''


def validate_name(name, seen):
    parts = name.split('/')
    if (not name or any(p in ('', '.', '..') for p in parts)
            or re.search(r'[\\:\x00-\x1f\x7f]', name)):
        raise InvalidPackage('存在绝对路径、上级目录、控制字符或非规范分隔符')
    key = unicodedata.normalize('NFC', name).casefold()
    if key in seen:
        raise InvalidPackage(f'包内路径重复或仅大小写不同，检查 {name}')
    seen.add(key)
    if UNWANTED.search(name):
        raise InvalidPackage(f'混入隐藏、开发、签名或非运行时文件，检查 {name}')


def read_resources(entries):
    """The iterator owns the current stream. Enforce budgets before reading payloads."""
    resources = {}
    seen = set()
    total = text_bytes = 0
    for index, (name, size, opener) in enumerate(entries):
        if index >= MAX_ENTRIES:
            raise InvalidPackage('超出预检工具的 10,000 条目安全上限')
        validate_name(name, seen)
        if opener is None:
            continue
        total += size
        if total > MAX_TOTAL:
            raise InvalidPackage('超出预检工具的 1 GiB 展开安全上限')
        is_text = PurePosixPath(name).suffix.lower() in TEXT
        if is_text:
            text_bytes += size
            if text_bytes > MAX_TEXT:
                raise InvalidPackage('超出预检工具的 64 MiB 文本安全上限')
        digest, head, data = hashlib.sha256(), b'', io.BytesIO()
        actual = 0
        with opener() as stream:
            for chunk in iter(lambda: stream.read(256 * 1024), b''):
                actual += len(chunk)
                if actual > size:
                    raise InvalidPackage(f'{name} 展开长度超过标称值')
                digest.update(chunk)
                if not head:
                    head = chunk[:32]
                if is_text:
                    data.write(chunk)
        if actual != size or not actual:
            raise InvalidPackage(f'{name} 为空或长度不一致')
        buf = data.getvalue()
        if PRIVATE.search(buf):
            raise InvalidPackage(f'{name} 疑似含本地路径、调试地址或凭据，请在本机核对')
        try:
            resources[name] = Resource(actual, digest.hexdigest(), head, buf.decode('utf-8-sig'))
        except UnicodeError:
            raise InvalidPackage(f'{name} 文本编码应为 UTF-8') from None
    if not resources:
        raise InvalidPackage('包内没有可检查的文件')
    return resources


def zip_entries(archive):
    for info in archive.infolist():
        name = info.orig_filename
        if info.flag_bits & 1:
            raise InvalidPackage('不接收加密 ZIP')
        if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise InvalidPackage('ZIP 请使用 Store 或 Deflate 压缩')
        kind = stat.S_IFMT(info.external_attr >> 16)
        if kind not in (0, stat.S_IFDIR if info.is_dir() else stat.S_IFREG):
            raise InvalidPackage('ZIP 含符号链接或特殊文件')
        if info.is_dir():
            if info.file_size:
                raise InvalidPackage('目录条目不可包含数据')
            yield name[:-1], 0, None
        else:
            yield name, info.file_size, lambda: archive.open(info)


def directory_entries(root):
    for path in sorted(root.rglob('*')):
        meta = path.lstat()
        name = path.relative_to(root).as_posix()
        if stat.S_ISDIR(meta.st_mode):
            yield name, 0, None
        elif stat.S_ISREG(meta.st_mode):
            yield name, meta.st_size, lambda: path.open('rb')
        else:
            raise InvalidPackage('目录含符号链接或特殊文件')


def inspect(path, directory):
    if path.is_symlink():
        raise InvalidPackage('请指定实际产物，不能使用软链接')
    if directory:
        if not path.is_dir():
            raise InvalidPackage('微信需要包含 game.js 的构建目录')
        files = read_resources(directory_entries(path))
        manifest = ''.join(f'{f.sha256}  {name}\n' for name, f in sorted(files.items()))
        return files, hashlib.sha256(manifest.encode()).hexdigest(), None
    if not path.is_file() or path.suffix.lower() != '.zip':
        raise InvalidPackage('请指定渠道 ZIP 文件')
    meta = path.stat()
    if meta.st_size > MAX_TOTAL:
        raise InvalidPackage('超出预检工具的 1 GiB ZIP 安全上限')
    fingerprint = sha256_file(path)
    with zipfile.ZipFile(path) as archive:
        files = read_resources(zip_entries(archive))
    after = path.stat()
    if (meta.st_size, meta.st_mtime_ns, meta.st_ino) != (after.st_size, after.st_mtime_ns, after.st_ino):
        raise InvalidPackage('检查期间文件已变化，请在构建完成后重试')
    return files, fingerprint, meta.st_size


class EntryPage(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.references = []
        self.scripts = []
        self.canvas = False
        self.lang = ''
        self.feed(text)
        self.close()
        self.references.extend(re.findall(r'''(?i)url\(\s*['"]?([^'")\s]+)''', text))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'html':
            self.lang = (attrs.get('lang') or '').lower().split('-')[0]
        if tag == 'base':
            raise InvalidPackage('请移除 base 标签，使用相对路径')
        if tag == 'canvas' and attrs.get('id') == 'game':
            self.canvas = True
        if tag == 'script' and attrs.get('src'):
            self.scripts.append(attrs['src'])
        self.references.extend(attrs[k] for k in ('src', 'href', 'poster') if attrs.get(k))


YT_SDK = 'https://www.youtube.com/game_api/v1'
BILI_HASH = re.compile(r'\.([0-9a-f]{12})(?=\.[^.]+$)')


def check_page(channel, files, distributed):
    text = files['index.html'].text
    page = EntryPage(text)
    english = channel in ('play', 'crazygames', 'youtube') or (channel == 'itch' and distributed)
    if page.lang != ('en' if english else 'zh'):
        raise InvalidPackage('入口默认语言与渠道不符，请核对 HTML lang 和渠道包')
    if not page.canvas or '{{GAME_NAME}}' in text:
        raise InvalidPackage('入口缺少 #game 画布或仍含未替换的游戏名')
    for ref in page.references:
        if channel == 'youtube' and ref == YT_SDK and ref in page.scripts:
            continue
        if ref.startswith(('#', 'data:')):
            continue
        url = urlsplit(ref)
        path = unquote(url.path)
        if url.scheme or url.netloc or path.startswith('/') or '\\' in path or '..' in path.split('/'):
            raise InvalidPackage('入口资源使用了未允许的外链、绝对路径或上级目录')
        if str(PurePosixPath(path)) not in files:
            raise InvalidPackage(f'入口引用的本地文件不存在，检查 {path[:150]}')
    scripts = [str(PurePosixPath(urlsplit(f).path)) for f in page.scripts]
    if channel == 'play':
        if 'xd-i18n.js' not in scripts or not re.search(r'''\.src\s*=\s*['"]game\.js['"]''', text):
            raise InvalidPackage('Play 入口缺少国际化或游戏加载脚本')
    elif not any((BILI_HASH.sub('', f) if channel == 'bilibili' else f) == 'game.js' for f in scripts):
        raise InvalidPackage('index.html 必须实际加载游戏脚本')
    if channel == 'itch' and distributed and 'language.js' not in scripts:
        raise InvalidPackage('双语发行包没有加载 language.js')
    if channel == 'youtube' and page.scripts.count(YT_SDK) != 1:
        raise InvalidPackage('入口需要且只允许一个官方 YouTube Playables SDK 脚本')


def validate_media(name, resource):
    suffix = PurePosixPath(name).suffix.lower()
    signatures = {
        '.ttf': (b'\x00\x01\x00\x00', b'OTTO'), '.woff': (b'wOFF',), '.woff2': (b'wOF2',),
        '.png': (b'\x89PNG\r\n\x1a\n',), '.jpg': (b'\xff\xd8\xff',), '.webp': (b'RIFF',)
    }
    header = resource.header
    if suffix in signatures and not header.startswith(signatures[suffix]):
        raise InvalidPackage(f'{name} 文件头与扩展名不符')
    if suffix == '.webp' and header[8:12] != b'WEBP':
        raise InvalidPackage(f'{name} 不是 WebP 图像')
    if suffix == '.mp3' and not (header.startswith(b'ID3') or
                                  (len(header) > 1 and header[0] == 255 and header[1] & 224 == 224)):
        raise InvalidPackage(f'{name} 缺少 MP3 标识')


def check_play(files, project):
    meta = object_from_json(files['game.json'].text, 'game.json')
    expected = {'title': project['title'], 'orientation': 'portrait', 'takeover': 'fresh',
                'staged': True, 'ai': True, 'cover': 'cover.webp'}
    for key, value in expected.items():
        if meta.get(key) != value or type(meta[key]) is not type(value):
            raise InvalidPackage(f'Play game.json 的 {key} 与项目发布方案不符')
    locales = []
    for lang in ('zh-CN', 'en'):
        name = f'locales/{lang}.json'
        data = object_from_json(files[name].text, name)
        if (not isinstance(data.get('_meta'), dict) or not data['_meta'].get('title')
                or not isinstance(data.get('ui'), dict) or not data['ui']):
            raise InvalidPackage(f'{name} 缺少标题或 UI 翻译')
        locales.append(data)
    if (locales[0]['_meta']['title'] != project['title']
            or locales[0]['ui'].keys() != locales[1]['ui'].keys()):
        raise InvalidPackage('Play 中英文词条不匹配或中文标题不一致')
    if re.search(r'\b(?:localStorage|sessionStorage|indexedDB)\b', files['game.js'].text):
        raise InvalidPackage('Play 请使用宿主存档，禁止直接读写浏览器存储')


def check_wechat(files, app_id):
    game = object_from_json(files['game.json'].text, 'game.json')
    config = object_from_json(files['project.config.json'].text, 'project.config.json')
    if (not isinstance(app_id, str) or not app_id.startswith('wx')
            or config.get('appid') != app_id or config.get('compileType') != 'game'
            or config.get('isGameTourist') is True):
        raise InvalidPackage('微信构建的 AppID、项目类型或游客标志与正式配置不符')
    if (game.get('deviceOrientation') != 'portrait' or game.get('openDataContext') != 'open-data'
            or game.get('subpackages') != [{'name': 'music', 'root': 'music'}]):
        raise InvalidPackage('微信要求竖屏、open-data 开放数据域和独立的 music 分包')


def logical_files(channel, files):
    if channel == 'taptap':
        if any(not name.startswith('html5/') for name in files):
            raise InvalidPackage('TapTap 国内 H5 必须只含 html5/ 一级目录')
        return {name[6:]: f for name, f in files.items()}
    if channel != 'bilibili':
        return files
    result = {}
    for name, f in files.items():
        tag = BILI_HASH.search(name)
        if name != 'index.html' and (not tag or tag.group(1) != f.sha256[:12]):
            raise InvalidPackage(f'B 站资源名与 SHA-256 前 12 位不符，检查 {name}')
        logical = BILI_HASH.sub('', name)
        if logical in result:
            raise InvalidPackage(f'B 站资源包含新旧两份，检查 {logical}')
        result[logical] = f
    return result


def required_files(channel, project, distributed):
    names = {'game.js', *project['skies']}
    tracks = project['xhsTracks'] if channel == 'xhs' else project['tracks']
    names.update(('packs/' if channel == 'play' else '') + n for n in tracks)
    if channel == 'wechat':
        names.update(('game.json', 'project.config.json', 'music/game.js', 'open-data/index.js', 'share.png'))
    else:
        names.add('index.html')
        if channel != 'xhs':
            names.add('icon.png')
    if channel == 'xhs':
        names.add('fonts/licenses.json')
        names.update(n.replace('.ttf', '.woff') for n in project['fonts'] if n.endswith('.ttf'))
    elif channel == 'play':
        names.update(n.replace('.ttf', '.woff2') for n in project['fonts'])
        names.update(('cover.webp', 'game.json', 'xd-i18n.js', 'packs/effects.json',
                      'locales/en.json', 'locales/zh-CN.json'))
    else:
        names.update(project['fonts'])
    if channel == 'itch' and distributed:
        names.add('language.js')
    return names


def check_contents(channel, rule, files, project, distributed):
    entry = rule['entry']
    if entry not in files:
        raise InvalidPackage(f'缺少正确入口 {entry}，核实包内根目录层级')
    logical = logical_files(channel, files)
    # A standalone itch artifact can be either the local Chinese build or the bilingual export.
    if channel == 'itch' and 'language.js' in logical:
        distributed = True
    expected = required_files(channel, project, distributed)
    missing, extra = sorted(expected - logical.keys()), sorted(logical.keys() - expected)
    if missing:
        raise InvalidPackage(f'缺少 {len(missing)} 个项目文件，检查 ' + '、'.join(missing[:5]))
    if extra:
        raise InvalidPackage(f'存在 {len(extra)} 个当前构建清单外文件，检查 ' + '、'.join(extra[:5]))
    for name, resource in logical.items():
        validate_media(name, resource)
        if name.endswith('.json'):
            object_from_json(resource.text, name)
        if name.endswith(('.html', '.js', '.mjs')):
            debug = ['?demo=', 'TRACE_SEED', 'captureFrame', 'recordReady', '__stage']
            if channel != 'wechat':
                debug.append('__novaBreach')
            if any(tag in resource.text for tag in debug):
                raise InvalidPackage(f'{name} 含演示或录制专用入口')
            if name.endswith('.js') and re.search(r'''["'\x60]https?://''', resource.text):
                raise InvalidPackage(f'{name} 含未经清单允许的外链')
    code = logical['game.js'].text
    if 'expedition' not in code:
        raise InvalidPackage('game.js 缺少首领远征标识 expedition')
    if channel == 'wechat':
        check_wechat(logical, project.get('appId'))
    else:
        check_page(channel, logical if channel == 'taptap' else files, distributed)
    if channel == 'play':
        check_play(logical, project)
    if channel == 'youtube':
        for key in ('ytgame', 'firstFrameReady', 'gameReady', 'loadData', 'saveData', 'sendScore'):
            if key not in code:
                raise InvalidPackage(f'YouTube 构建缺少 {key} 接入标识')
    if channel == 'xhs':
        licenses = object_from_json(logical['fonts/licenses.json'].text, 'fonts/licenses.json')
        if re.search(r'\b(localStorage|sessionStorage|XMLHttpRequest|WebSocket|WebAssembly|indexedDB|globalThis)\b'
                     r'|\b(fetch|eval|Function)\(', code):
            raise InvalidPackage('小红书包出现构建脚本禁止的 Web API')
    for path in project['fonts']:
        if path.endswith('.txt'):
            text = licenses.get(path) if channel == 'xhs' else logical[path].text
            if not isinstance(text, str) or 'open font license' not in text.lower():
                raise InvalidPackage(f'缺少有效字体许可 {path}')
