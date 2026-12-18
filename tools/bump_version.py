"""Set the app version everywhere it appears: python3 tools/bump_version.py 16

sw.js (new cache, so phones pick up the new files), index.html (Settings → About)
and version.json (what running apps compare against to know they should reload).
"""
import re, sys

v = sys.argv[1]
for path, pattern, repl in [
    ('sw.js', r"var VERSION = '[^']*';", "var VERSION = '%s';" % v),
    ('index.html', r'<span id="appVersion">[^<]*</span>', '<span id="appVersion">%s</span>' % v),
]:
    with open(path) as f:
        text = f.read()
    new, n = re.subn(pattern, repl, text)
    if n != 1:
        sys.exit('%s: expected one match, found %d' % (path, n))
    with open(path, 'w') as f:
        f.write(new)
with open('version.json', 'w') as f:
    f.write('{ "version": "%s" }\n' % v)
print('version', v)
