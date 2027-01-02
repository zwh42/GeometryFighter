"""Run with npm run test:release. All package edits stay in a temporary folder."""

import contextlib
import hashlib
import io
import json
import stat
import sys
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/release'))

import preflight as pf
from packages import InvalidPackage, Resource, check_wechat, inspect, object_from_json


def digest(data):
    return hashlib.sha256(data).hexdigest()


def limits(rule, **used):
    result = {'errors': [], 'warnings': [], 'budgets': []}
    pf.check_limits(rule, used, result)
    return result


class BudgetTests(unittest.TestCase):
    def test_cap_is_inclusive_and_nearby_sizes_warn(self):
        rule = pf.PLATFORMS['xhs']
        cases = [(8_999_999, 0, 0), (9_000_000, 0, 1), (10_000_000, 0, 1), (10_000_001, 1, 0)]
        for used, errors, reminders in cases:
            with self.subTest(used=used):
                r = limits(rule, zipBytes=used)
                self.assertEqual((len(r['errors']), len(r['warnings'])), (errors, reminders))
                self.assertEqual(r['budgets'][0]['remaining'], 10_000_000 - used)

    def test_wechat_excludes_only_the_music_subpackage(self):
        rule = pf.PLATFORMS['wechat']
        entries = {'game.js': 400, 'music/a.mp3': 1234, 'open-data/index.js': 500, 'music-old/file': 55}
        metrics = pf.measure('wechat', rule, {k: Resource(n, '', b'') for k, n in entries.items()}, None)
        self.assertEqual(metrics['mainBytes'], 955)
        self.assertEqual(metrics['musicBytes'], 1234)
        self.assertEqual(metrics['uncompressedBytes'], 2189)
        self.assertEqual(len(limits(rule, mainBytes=4 * 1024**2 + 1, uncompressedBytes=30 * 1024**2 + 1)['errors']), 2)

    def test_youtube_strictly_below_both_boundaries(self):
        rule = pf.PLATFORMS['youtube']
        for offset, failures in [(-1, 0), (0, 2)]:
            result = limits(rule, largestFile=30 * 1024**2 + offset, uncompressedBytes=250 * 1024**2 + offset)
            self.assertEqual(len(result['errors']), failures)
            self.assertEqual(result['budgets'][0]['remaining'], -offset - 1)

    def test_crazygames_mobile_target_does_not_block_basic_launch(self):
        rule = pf.PLATFORMS['crazygames']
        result = limits(rule, uncompressedBytes=20_000_001, fileCount=42)
        self.assertFalse(result['errors'])
        self.assertEqual(len(result['warnings']), 1)
        self.assertEqual(len(limits(rule, uncompressedBytes=50_000_001, fileCount=1501)['errors']), 2)

    def test_staged_bytes_use_path_boundary(self):
        rule = pf.PLATFORMS['play']
        f = {k: Resource(v, '', b'') for k, v in
             {'index.html': 5, 'cover.webp': 1, 'packs/a': 100, 'packs2/a': 7}.items()}
        metrics = pf.measure('play', rule, f, 71)
        self.assertEqual(metrics['stagedBytes'], 13)
        self.assertEqual(metrics['coverBytes'], 1)
        self.assertEqual(metrics['zipBytes'], 71)
        self.assertEqual(metrics['uncompressedBytes'], 113)

    def test_itch_file_count_path_and_single_file(self):
        r = limits(pf.PLATFORMS['itch'], fileCount=1001, pathLength=241,
                   uncompressedBytes=200_000_001, largestFile=200_000_001)
        self.assertEqual(len(r['errors']), 3)


class Fixture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.project = pf.project_inputs()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.zip = self.root / 'sample.zip'

    def write(self, files, path=None):
        path = path or self.zip
        path.parent.mkdir(parents=True, exist_ok=True)
        with warnings.catch_warnings(), zipfile.ZipFile(path, 'w', zipfile.ZIP_STORED) as archive:
            warnings.simplefilter('ignore', UserWarning)
            for name, data in files.items() if isinstance(files, dict) else files:
                archive.writestr(name, data)
        return path

    def web(self):
        files = {'index.html': '<html lang="zh-CN"><canvas id="game"></canvas><script src="game.js"></script></html>',
                 'game.js': '"expedition"', 'icon.png': b'\x89PNG\r\n\x1a\n'}
        files.update({n: b'ID3' for n in self.project['tracks']})
        files.update({n: files['icon.png'] for n in self.project['skies']})
        files.update({n: 'SIL OPEN FONT LICENSE' if n.endswith('.txt') else b'OTTO' for n in self.project['fonts']})
        return files

    def check(self, key='itch', dist=None):
        return pf.check_channel(key, self.project, self.root, dist, self.zip)


class ArchiveTests(Fixture):
    def test_traversal_absolute_hidden_and_nonportable_paths(self):
        for name in ('../outside', '/var/tmp/a', 'C:/x', 'a\\b', 'a/./b', 'a//b', 'a/../b', 'a\nb',
                     '.env', 'node_modules/a.js', 'src/a.ts', 'x.pem', 'project.private.config.json',
                     '__MACOSX/flag', 'a.zip', 'a.js.map', 'promo.mp4'):
            with self.subTest(name=name):
                self.write({name: 'x'})
                with self.assertRaises(InvalidPackage):
                    inspect(self.zip, False)
        self.assertEqual(list(self.root.iterdir()), [self.zip])

    def test_duplicate_entries_and_case_collisions(self):
        for second in ['game.js', 'GAME.js']:
            self.write([('game.js', 'one'), (second, 'two')])
            with self.assertRaisesRegex(InvalidPackage, '重复'):
                inspect(self.zip, False)

    def test_links_never_followed(self):
        info = zipfile.ZipInfo('index.html')
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.write([(info, 'outside')])
        with self.assertRaisesRegex(InvalidPackage, '链接'):
            inspect(self.zip, False)
        folder = self.root / 'wechat'
        folder.mkdir()
        (folder / 'link').symlink_to(self.zip)
        with self.assertRaisesRegex(InvalidPackage, '链接'):
            inspect(folder, True)

    def test_crc_and_truncated_archives_report_failure(self):
        raw = self.write({'index.html': b'hello-world'}).read_bytes()
        for damaged in (raw.replace(b'hello-world', b'hello-again'), raw[:-30], b''):
            self.zip.write_bytes(damaged)
            self.assertEqual(self.check()['status'], 'failed')

    def test_no_credentials_echoed(self):
        secret = 'synthetic-do-not-print'
        self.write({'game.js': 'client_' + 'secret="' + secret + '"'})
        result = self.check()
        self.assertIn('凭据', result['errors'][0])
        self.assertNotIn(secret, json.dumps(result))

    def test_malformed_and_duplicate_json(self):
        for value in ['{}junk', '{"key":1,"key":2}', '[]', b'\xff']:
            with self.assertRaises(InvalidPackage):
                object_from_json(value, 'demo.json')


class PlatformTests(Fixture):
    def test_wrapper_boundaries(self):
        normal = self.web()
        wrapped = {'html5/' + k: v for k, v in normal.items()}
        self.write(normal)
        self.assertEqual(self.check()['status'], 'pass')
        self.assertIn('html5/index.html', self.check('taptap')['errors'][0])
        self.write(wrapped)
        self.assertFalse(self.check('taptap')['errors'])
        self.assertEqual(self.check()['status'], 'failed')
        self.write(dict(wrapped, extra='file'))
        self.assertIn('一级目录', self.check('taptap')['errors'][0])

    def test_missing_game_assets_and_demo_hooks(self):
        for path in (self.project['tracks'][0], self.project['skies'][-1], self.project['fonts'][1]):
            files = self.web()
            del files[path]
            self.write(files)
            self.assertIn(path, self.check()['errors'][0])
        for code in ('expedition;captureFrame()', 'expedition;?demo=showcase', 'no modes'):
            self.write({**self.web(), 'game.js': code})
            self.assertEqual('failed', self.check()['status'])

    def test_page_references_are_case_sensitive_and_local(self):
        for ref in ('../game.js', 'Game.js', 'https://example.org/game.js', '/abs.js',
                    'bad.js', '%2e%2e/game.js', '//example.org/app.js'):
            files = self.web()
            files['index.html'] = files['index.html'].replace('game.js', ref)
            self.write(files)
            self.assertEqual('failed', self.check()['status'], ref)

    def test_wechat_checks_both_context_and_id(self):
        game = {'deviceOrientation': 'portrait', 'openDataContext': 'open-data',
                'subpackages': [{'name': 'music', 'root': 'music'}]}
        config = {'appid': 'wxfixture', 'compileType': 'game'}
        files = {'game.json': Resource(1, '', b'', json.dumps(game)),
                 'project.config.json': Resource(1, '', b'', json.dumps(config))}
        check_wechat(files, 'wxfixture')
        with self.assertRaisesRegex(InvalidPackage, 'AppID'):
            check_wechat(files, 'wxdifferent')
        game['openDataContext'] = 'music'
        files['game.json'].text = json.dumps(game)
        with self.assertRaisesRegex(InvalidPackage, 'open-data'):
            check_wechat(files, 'wxfixture')

    def test_bilibili_checks_actual_asset_digest(self):
        files = self.web()
        changed = {}
        for name, value in files.items():
            if name != 'index.html':
                sha = digest(value.encode() if isinstance(value, str) else value)[:12]
                stem, ext = name.rsplit('.', 1)
                key = stem + '.' + sha + '.' + ext
                changed[key] = value
                if name == 'game.js':
                    game = key
        changed['index.html'] = files['index.html'].replace('game.js', game)
        self.write(changed)
        self.assertFalse(self.check('bilibili')['errors'])
        changed[game] += ' '
        self.write(changed)
        self.assertIn('SHA-256', self.check('bilibili')['errors'][0])

    def test_dual_language_itch_zip_is_recognized_also_when_supplied_directly(self):
        files = self.web()
        files['language.js'] = 'window.novaText = String'
        files['index.html'] = files['index.html'].replace('zh-CN', 'en').replace(
            '<script', '<script src="language.js"></script><script')
        self.write(files)
        self.assertFalse(self.check()['errors'])

    def test_wrong_locale_and_unauthorized_sdk(self):
        self.write(self.web())
        self.assertEqual(self.check('crazygames')['status'], 'failed')
        web = self.web()
        web['index.html'] = web['index.html'].replace('zh-CN', 'en')
        self.write(web)
        self.assertIn('SDK', self.check('youtube')['errors'][0])
        web['index.html'] += '<script src="https://www.youtube.com/game_api/v1"></script>'
        web['game.js'] += ' ytgame firstFrameReady gameReady loadData saveData sendScore'
        self.write(web)
        self.assertFalse(self.check('youtube')['errors'])
        self.assertTrue(self.check('crazygames')['errors'])


class BatchTests(Fixture):
    def setUp(self):
        super().setUp()
        self.dist = self.root / 'distribution-sample'
        self.entry = pf.PLATFORMS['netease']['distribution']
        self.target = self.write(self.web(), self.dist / self.entry)
        for name in ['上架资料.txt', *pf.PLATFORMS['netease']['materials']]:
            (self.target.parent / name).write_bytes(b'local-file')
        self.evidence = self.dist / pf.EVIDENCE
        self.evidence.mkdir(parents=True)
        (self.evidence / 'source.json').write_text(json.dumps(
            {'version': self.project['version'], 'snapshot': 'test-build'}))
        with zipfile.ZipFile(self.target) as z:
            sizes = [n.file_size for n in z.infolist()]
        receipt = {'zh': {'mode': 'expedition', 'file': self.entry, 'fileCount': len(sizes),
                          'zipBytes': self.target.stat().st_size, 'uncompressedBytes': sum(sizes),
                          'largestFile': max(sizes), 'sha256': digest(self.target.read_bytes())}}
        self.receipt = self.evidence / 'packages.json'
        self.receipt.write_text(json.dumps(receipt))
        self.sums = self.dist / 'SHA256SUMS.txt'
        self.sums.write_text(''.join(
            f'{digest(f.read_bytes())}  {f.relative_to(self.dist).as_posix()}\n'
            for f in self.dist.rglob('*') if f.is_file()), encoding='utf-8')

    def netease(self):
        return pf.check_channel('netease', self.project, self.root, self.dist)

    def test_matching_receipt_checks_bytes_and_mode(self):
        before = self.netease()
        self.assertEqual(before['status'], 'pass')
        self.assertEqual(before['snapshot'], 'test-build')
        self.assertTrue(before['matchedReceipt'])
        data = json.loads(self.receipt.read_text())
        data['zh']['mode'] = 'invalid'
        data['zh']['uncompressedBytes'] += 1
        self.receipt.write_text(json.dumps(data))
        errors = ' '.join(self.netease()['errors'])
        self.assertIn('mode', errors)
        self.assertIn('uncompressedBytes', errors)
        self.assertIn('SHA256SUMS', errors)

    def test_changed_candidate_even_if_crc_and_size_are_valid(self):
        files = self.web()
        files['game.js'] = "'expedition'"
        self.write(files, self.target)
        errors = ' '.join(self.netease()['errors'])
        self.assertIn('sha256', errors)
        self.assertIn('SHA256SUMS', errors)

    def test_input_version_rejected_even_without_checksum_index(self):
        self.sums.unlink()
        (self.evidence / 'source.json').write_text('{"version":"0.0.1"}')
        self.assertIn('版本', self.netease()['errors'][0])

    def test_manifest_is_not_used_to_open_arbitrary_paths(self):
        with self.sums.open('a', encoding='utf-8') as f:
            f.write('0' * 64 + '  ../../outside\n')
        self.assertEqual(self.netease()['status'], 'pass')
        with self.sums.open('a', encoding='utf-8') as f:
            f.write('0' * 64 + '  ' + self.entry + '\n')
        self.assertEqual(self.netease()['status'], 'failed')

    def test_material_missing_is_warning_and_changed_is_error(self):
        file = self.target.parent / '方形备选.png'
        file.write_bytes(b'new-image')
        self.assertEqual(self.netease()['status'], 'failed')
        file.unlink()
        self.assertEqual(self.netease()['status'], 'warning')

    def cli(self, *argv):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr), \
                patch.object(pf, 'project_inputs', return_value=self.project.copy()):
            try:
                status = pf.main(['--build-dir', str(self.root), *argv])
            except SystemExit as exc:
                status = exc.code
        return status, stdout.getvalue(), stderr.getvalue()

    def test_cli_json_checklist_and_protection_against_overwriting(self):
        out = self.root / 'reports'
        args = ['--only', 'netease', '--report', str(out), '--json']
        status, raw, _ = self.cli(*args)
        self.assertEqual(status, 0)
        data = json.loads(raw)
        self.assertEqual(data, json.loads((out / 'preflight.json').read_text()))
        self.assertEqual(data['summary']['pass'], 1)
        self.assertNotIn('appId', raw)
        md = out / 'checklist.md'
        self.assertIn('回滚', md.read_text())
        md.write_text('human notes')
        self.assertEqual(self.cli(*args)[0], 2)
        self.assertEqual(md.read_text(), 'human notes')
        self.assertEqual(self.cli('--only', 'netease', '--report', str(self.dist / 'report'))[0], 2)
        self.assertFalse((self.dist / 'report').exists())

    def test_strict_missing_manual_and_unknown_targets(self):
        self.assertEqual(self.cli('--only', 'missing')[0], 2)
        self.assertEqual(self.cli('--only', 'itch,itch')[0], 2)
        self.assertEqual(self.cli('--only', 'wechat')[0], 1)
        self.assertEqual(self.cli('--artifact', 'douyin=' + str(self.target))[0], 2)
        self.assertEqual(self.cli('--only', 'douyin')[0], 1)
        args = ['--only', 'netease,douyin', '--json']
        rc, output, _ = self.cli(*args)
        self.assertEqual(rc, 0)
        self.assertEqual(json.loads(output)['summary']['manual'], 1)
        self.assertEqual(self.cli(*args, '--strict')[0], 1)
        self.sums.unlink()
        self.receipt.unlink()
        self.assertEqual(self.cli('--only', 'netease')[0], 0)
        self.assertEqual(self.cli('--only', 'netease', '--strict')[0], 1)

    def test_multiple_batches_require_selection(self):
        (self.root / 'distribution-other').mkdir()
        self.assertEqual(self.cli('--only', 'netease')[0], 2)
        self.assertEqual(self.cli('--only', 'netease', '--dist', str(self.dist))[0], 0)
        self.assertEqual(self.cli('--local', '--only', 'itch')[0], 1)


class SpecializationTests(Fixture):
    def play(self):
        src = self.web()
        files = {}
        for name, data in src.items():
            if name.endswith('.ttf'):
                files[name[:-4] + '.woff2'] = b'wOF2'
            elif name.startswith('music/'):
                files['packs/' + name] = data
            else:
                files[name] = data
        files['index.html'] = ('<html lang="en"><canvas id="game"></canvas>'
                               '<script src="xd-i18n.js"></script><script>bundle.src="game.js"</script></html>')
        files['xd-i18n.js'] = 'void 0'
        files['packs/effects.json'] = '{"boss":{},"space":{}}'
        files['game.json'] = json.dumps({'title': self.project['title'], 'orientation': 'portrait', 'ai': True,
                                         'takeover': 'fresh', 'staged': True, 'cover': 'cover.webp'})
        files['cover.webp'] = b'RIFF1234WEBP'
        for name, title in [('zh-CN', self.project['title']), ('en', 'Nova Breach')]:
            files[f'locales/{name}.json'] = json.dumps({'_meta': {'title': title}, 'ui': {'start': title}})
        return files

    def test_play_fresh_start_and_staged_data(self):
        files = self.play()
        self.write(files)
        result = self.check('play')
        self.assertFalse(result['errors'])
        self.assertLess(result['metrics']['stagedBytes'], result['metrics']['uncompressedBytes'])
        files['game.json'] = files['game.json'].replace('fresh', 'continue')
        self.write(files)
        self.assertIn('takeover', self.check('play')['errors'][0])

    def test_play_uses_host_storage_and_consistent_locales(self):
        files = self.play()
        for key, bad in [('game.js', 'expedition localStorage.getItem("k")'),
                         ('locales/en.json', files['locales/en.json'].replace('start', 'different')),
                         ('locales/en.json', '{}'), ('cover.webp', b'RIFF1234FAKE'),
                         ('index.html', files['index.html'].replace('bundle.src', 'value'))]:
            with self.subTest(file=key):
                self.write({**files, key: bad})
                self.assertTrue(self.check('play')['errors'])

    def test_xhs_font_licenses_and_restricted_api(self):
        files, licenses = {}, {}
        for name, data in self.web().items():
            if name.endswith('.ttf'):
                files[name[:-4] + '.woff'] = b'wOFF'
            elif name.endswith('.txt'):
                licenses[name] = data
            elif name == 'icon.png' or (name.startswith('music/') and name not in self.project['xhsTracks']):
                continue
            else:
                files[name] = data
        files['fonts/licenses.json'] = json.dumps(licenses)
        self.write(files)
        result = self.check('xhs')
        self.assertFalse(result['errors'])
        self.assertEqual(result['rewardEnabled'], self.project['xhsReward'])
        self.write({**files, 'fonts/licenses.json': '{}'})
        self.assertIn('字体许可', self.check('xhs')['errors'][0])
        self.write({**files, 'game.js': 'expedition fetch("local")'})
        self.assertIn('Web API', self.check('xhs')['errors'][0])

    def test_wechat_directory_fingerprint_is_reproducible(self):
        path = self.root / ('wechat-' + self.project['wechatVersion'])
        files = self.web()
        del files['index.html']
        files['share.png'] = files.pop('icon.png')
        files['open-data/index.js'] = 'void 0'
        files['music/game.js'] = 'module.exports = {}'
        files['game.json'] = json.dumps({'deviceOrientation': 'portrait', 'openDataContext': 'open-data',
                                         'subpackages': [{'name': 'music', 'root': 'music'}]})
        files['project.config.json'] = json.dumps({'appid': 'wxfixture', 'compileType': 'game'})
        for name, data in reversed(list(files.items())):
            f = path / name
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data.encode() if isinstance(data, str) else data)
        with patch.object(pf, 'PROJECT', self.root):
            (self.root / 'project.config.json').write_text(files['project.config.json'])
            row = pf.check_channel('wechat', self.project, self.root)
            self.assertEqual(row['status'], 'pass')
            self.assertIsNone(row['metrics']['zipBytes'])
            manifest = ''.join(f'{digest((path / name).read_bytes())}  {name}\n' for name in sorted(files))
            self.assertEqual(digest(manifest.encode()), row['sha256'])
            (path / 'music/game.js').write_bytes(b'void 0')
            other = pf.check_channel('wechat', self.project, self.root)
            self.assertNotEqual(row['sha256'], other['sha256'])
            self.assertEqual(row['metrics']['mainBytes'], other['metrics']['mainBytes'])
            doc = pf.markdown({'version': self.project['version'], 'distribution': None, 'channels': [row],
                               'summary': {key: int(key == 'pass') for key in pf.STATUS},
                               'strict': False, 'preflightPassed': True, 'generatedAt': 'test'})
            self.assertIn('主包最大文件', doc)
            self.assertNotIn('wxfixture', doc)

    def test_empty_invalid_utf8_and_local_scan_budget(self):
        for data in [b'', b'\xff']:
            self.write({'game.js': data})
            self.assertEqual(self.check()['status'], 'failed')
        self.write(self.web())
        for limit in ('MAX_TEXT', 'MAX_TOTAL', 'MAX_ENTRIES'):
            with self.subTest(limit=limit), patch('packages.' + limit, 1):
                self.assertEqual(self.check()['status'], 'failed')
