import sys, zipfile, re, shutil
src, dst = sys.argv[1:3]
zin = zipfile.ZipFile(src)
items = [(i, zin.read(i.filename)) for i in zin.infolist()]
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for info, data in items:
    if info.filename == 'word/document.xml':
        d = data.decode(); n = [0]; stack = []
        def rep(m):
            if m.group(1) == 'Start':
                n[0] += 1; stack.append(n[0])
                return m.group(0).replace(m.group(2), f'w:id="{n[0]}"')
            return m.group(0).replace(m.group(2), f'w:id="{stack.pop(0)}"')
        d = re.sub(r'<w:bookmark(Start|End)[^>]*?(w:id="\d+")[^>]*/>', rep, d)
        data = d.encode()
    out.writestr(info, data)
out.close(); print('bookmarks', n[0])
