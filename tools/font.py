# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools[woff]==4.60.1"]
# ///
"""Cuts the Korean font down to the letters the page uses. Run it after every change of a Korean text: uv run tools/font.py

fonts/Jua.txt lists the letters that are in the font; npm test fails when a text needs one that is not.
"""
import re, tempfile, urllib.request
from pathlib import Path
from fontTools import subset

SOURCE = 'https://raw.githubusercontent.com/google/fonts/c6f97839901e4707d3792b1c50f3f92eb66b3d2f/ofl/jua/Jua-Regular.ttf'
root = Path(__file__).resolve().parent.parent
letters = ''.join(sorted(set(re.findall('[ㄱ-ㅣ가-힣]', ''.join((root / f).read_text('utf-8') for f in ('index.html', 'js/words.js', 'js/teams.js', 'js/main.js'))))))
with tempfile.TemporaryDirectory() as d:
    full = Path(d) / 'Jua.ttf'; urllib.request.urlretrieve(SOURCE, full)
    subset.main([str(full), '--text=' + letters, f'--output-file={root / "fonts/Jua.woff2"}', '--flavor=woff2'])
(root / 'fonts/Jua.txt').write_text(letters + '\n', 'utf-8'); print(len(letters), 'letters')
