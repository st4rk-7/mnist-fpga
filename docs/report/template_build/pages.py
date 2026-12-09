import json, subprocess, sys, re
pdf, ids, out = sys.argv[1:4]
d = json.load(open(ids))
n = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout).group(1))
texts = [re.sub(r'\s+', '', subprocess.run(['pdftotext', '-f', str(i), '-l', str(i), pdf, '-'], capture_output=True, text=True).stdout).lower() for i in range(1, n + 1)]
norm = lambda s: re.sub(r'\s+', '', s).lower()
# body starts after the list of figures page(s): first page containing the Abstract heading text but not 'tableofcontents'/'listoffigures'
start = next(i for i, t in enumerate(texts) if 'wedesigned,verifiedandbuilt' in t)
res, miss = {}, []
cur = start
for e in d['toc']:
    key = norm(e['body'])
    hit = next((i for i in range(cur, n) if key in texts[i]), None)
    if hit is None: miss.append(e['body'])
    else: res[e['id']] = hit + 1; cur = hit
cur = start
for f in d['figs']:
    key = norm(f['text'])
    hit = next((i for i in range(cur, n) if key in texts[i]), None)
    if hit is None: miss.append(f['text'])
    else: res[f['id']] = hit + 1; cur = hit
json.dump(res, open(out, 'w'), indent=1)
print('pages', n, 'found', len(res), 'missing', miss)
