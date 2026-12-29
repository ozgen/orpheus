"""Load a packaged extension without the source tree or development dependencies."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive, tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp) / 'extension'
    for name in archive.namelist():
        if name.startswith('extension/'):
            archive.extract(name, tmp)
    manifest = json.loads((root / 'package.json').read_text(encoding='utf-8'))
    from xml.etree import ElementTree
    identity = ElementTree.fromstring(archive.read('extension.vsixmanifest')).find('.//{*}Identity')
    if (identity is None or identity.get('Publisher') != 'ozgen' or identity.get('Id') != 'orpheus'
            or manifest.get('publisher') != 'ozgen' or manifest.get('name') != 'orpheus'):
        sys.exit('Expected Marketplace extension ozgen.orpheus')
    names = archive.namelist()
    if len(set(names)) != len(names) or b'TargetPlatform=' in archive.read('extension.vsixmanifest'):
        sys.exit('Expected one universal VSIX without duplicate entries')
    for name in names:
        if (name.startswith('extension/node_modules/') or 'oneauth' in name.lower()
                or name.endswith(('.exe', '.node', '.dylib', '.so', '.tgz', '/copilot', '/codex', '/claude'))):
            sys.exit(f'Unexpected runtime file: {name}')
    required = {'dist/extension.js', 'dist/mcpBridge.js', 'dist/runtimeWorker.js',
                'media/markdown.js', 'media/chat.js', 'media/chat.css', 'media/management.js',
                'media/management.css', 'THIRD_PARTY_LICENSES.md', 'LICENSE.txt',
                'dist/pdfjs-dist/LICENSE', manifest['icon']}
    skills = Path('resources/engineering-skills')
    if len(list((skills / 'skills').glob('*/SKILL.md'))) != 15:
        sys.exit('Expected 15 bundled engineering skills')
    for source in skills.rglob('*'):
        if source.is_file() and (root / source).read_bytes() != source.read_bytes():
            sys.exit(f'Packaged skill resource changed: {source}')
    contributes = manifest['contributes']
    items = list(contributes['commands'])
    for section in ('viewsContainers', 'views'):
        for group in contributes[section].values():
            items.extend(group)
    for item in items:
        icon = item.get('icon')
        if isinstance(icon, str) and icon.startswith('media/'):
            required.add(icon)
    for resource in required:
        if not (root / resource).is_file():
            sys.exit(f'Missing extension resource: {resource}')
    if manifest['version'] != json.loads(Path('package.json').read_text())['version']:
        sys.exit('VSIX version does not match the checkout')
    # VS Code injects this module. Actual activation is exercised in the host tests.
    vscode = root / 'node_modules' / 'vscode'
    vscode.mkdir(parents=True)
    (vscode / 'index.js').write_text('module.exports = {};', encoding='utf-8')
    subprocess.run([
        'node', '-e',
        """const assert = require('node:assert/strict');
        const extension = require('./' + process.argv[1]);
        assert.equal(typeof extension.activate, 'function');
        assert.equal(typeof extension.deactivate, 'function');""",
        manifest['main'],
    ], cwd=root, env={k: v for k, v in os.environ.items() if k != 'NODE_PATH'}, check=True)
    fonts = root / 'dist' / 'pdfjs-dist' / 'standard_fonts'
    for source in Path('node_modules/pdfjs-dist/standard_fonts').iterdir():
        if source.is_file() and (fonts / source.name).read_bytes() != source.read_bytes():
            sys.exit(f'Packaged PDF font resource changed: {source.name}')
