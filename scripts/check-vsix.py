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
    # VS Code injects this module. Actual activation is exercised in the host tests.
    vscode = root / 'node_modules' / 'vscode'
    vscode.mkdir()
    (vscode / 'index.js').write_text('module.exports = {};', encoding='utf-8')
    subprocess.run([
        'node', '-e',
        """const assert = require('node:assert/strict');
        const extension = require('./' + process.argv[1]);
        assert.equal(typeof extension.activate, 'function');
        assert.equal(typeof extension.deactivate, 'function');""",
        manifest['main'],
    ], cwd=root, env={k: v for k, v in os.environ.items() if k != 'NODE_PATH'}, check=True)
    fonts = root / 'node_modules' / 'pdfjs-dist' / 'standard_fonts'
    for source in Path('node_modules/pdfjs-dist/standard_fonts').iterdir():
        if source.is_file() and (fonts / source.name).read_bytes() != source.read_bytes():
            sys.exit(f'Packaged PDF font resource changed: {source.name}')
