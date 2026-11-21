#!/usr/bin/env python3
"""Light-theme audit: hardcoded colours in a file that will NOT follow the theme.

A colour is fine when it is:
  - inside a custom-property declaration (--x: #123) -> it IS a token (dark value or light value)
  - inside a rule scoped to light ([data-theme="light"] ...)
  - rgba(var(--tint-rgb), a)  (follows the theme already)
  - a meaning/accent colour from the allow-list (orange, status, Bible type colours, pure white #fff on accents)
  - in a shadow (box-shadow/text-shadow/filter): soft dark shadows read fine in both themes
Everything else is printed as file:line  property  colour  (selector).
usage: theme-audit.py <file.css|file.tsx> ...     exit 1 if anything is left
       theme-audit.py --count <files>             one line per file
"""
import re, sys

ALLOW = {  # accents and meaning colours that are the same in both themes
    'f97316', 'ea580c', 'fb923c', 'c2410c', 'ff9030', 'e8722a', 'fdba74', 'f59e0b', 'fbbf24', 'd97706',
    'ef4444', 'f87171', 'dc2626', 'e5484d', '22c55e', '4ade80', '16a34a', '34d399', '10b981', '5fb37a',
    'a78bfa', '8b5cf6', '38bdf8', '0284c7', '3b82f6', '60a5fa', '2dd4bf', 'd2a640', 'e8a84c',
    'fff', 'ffffff', 'transparent',
}
COLOR = re.compile(r'#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\([^)]*\)|hsla?\([^)]*\)')

def accent_rgb(c):
    m = re.match(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)', c)
    if not m: return False
    r, g, b = map(int, m.groups())
    return f'{r:02x}{g:02x}{b:02x}' in ALLOW

def css_findings(path, text):
    out = []
    clean = re.sub(r'/\*.*?\*/', lambda m: re.sub(r'[^\n]', ' ', m.group(0)), text, flags=re.S)
    for m in re.finditer(r'([^{}]*)\{([^{}]*)\}', clean):
        sel = ' '.join(m.group(1).split())
        if re.search(r'data-theme=["\']?(light|dark)', sel) or sel.startswith('@') or re.match(r'^(from|to|\d+%)', sel):
            continue
        body_start = m.start(2)
        for d in re.finditer(r'([\w-]+)\s*:([^;]*)', m.group(2)):
            prop, val = d.group(1), d.group(2)
            if prop.startswith('--') or prop in ('box-shadow', 'text-shadow', 'filter', '-webkit-box-shadow'): continue
            for c in COLOR.finditer(val):
                cs = c.group(0)
                if 'var(--tint-rgb' in cs or 'var(' in cs: continue
                h = cs[1:].lower() if cs.startswith('#') else None
                if (h and h in ALLOW) or accent_rgb(cs): continue
                line = clean.count('\n', 0, body_start + d.start()) + 1
                out.append(f'{path}:{line}  {prop}  {cs}  ({sel[-60:]})')
    return out

def tsx_findings(path, text):
    out = []
    for i, ln in enumerate(text.split('\n'), 1):
        if 'ctx.' in ln or 'fillStyle' in ln or 'strokeStyle' in ln: continue  # canvas: report separately
        for c in re.finditer(r'[\'"`](#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))[\'"`]', ln):
            cs = c.group(1); h = cs[1:].lower() if cs.startswith('#') else None
            if (h and h in ALLOW) or accent_rgb(cs) or 'var(' in cs: continue
            out.append(f'{path}:{i}  inline  {cs}')
    return out

if __name__ == '__main__':
    count = '--count' in sys.argv
    files = [a for a in sys.argv[1:] if not a.startswith('--')]
    total = 0
    for f in files:
        t = open(f, encoding='utf-8', errors='ignore').read()
        rows = css_findings(f, t) if f.endswith('.css') else tsx_findings(f, t)
        total += len(rows)
        if count: print(f'{len(rows):5d}  {f}')
        else: print('\n'.join(rows))
    print(f'TOTAL left: {total}')
    sys.exit(1 if total else 0)
