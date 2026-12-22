#!/usr/bin/env python3
"""Digest a Claude Code session transcript for the workflow retro.

Usage: workflow-retro-digest.py <session.jsonl> [...] > digest.md

A transcript is mostly tool output and screenshots; the evidence a retro weighs is a thin slice of
it. This keeps that slice, deterministically, so the retro reads kilobytes instead of megabytes:
the user's own words (interruptions marked), the assistant's prose (trimmed), one line per tool
call, every tool error, and one line per subagent. Every line starts with its line number in the
.jsonl, so the retro can pull the raw entry with `sed -n '<n>p' <file> | jq` when it needs more.
"""
import json
import os
import sys
from datetime import datetime

USER_MAX, ASSISTANT_MAX, ERROR_MAX = 800, 300, 240


def clip(s, n):
    s = ' '.join(str(s).split())
    return s if len(s) <= n else s[: n - 1] + '…'


def ts(entry):
    t = entry.get('timestamp')
    return t[11:16] if t else '     '


def parse_time(t):
    try:
        return datetime.fromisoformat(t.replace('Z', '+00:00'))
    except (AttributeError, ValueError):
        return None


def tool_line(block):
    name, inp = block.get('name', '?'), block.get('input') or {}
    if name == 'Bash':
        detail = inp.get('description') or inp.get('command', '')
        if inp.get('run_in_background'):
            detail += ' [background]'
    elif name in ('Read', 'Edit', 'Write', 'NotebookEdit'):
        detail = inp.get('file_path', '')
    elif name == 'Agent':
        detail = f"{inp.get('subagent_type', 'general-purpose')} model={inp.get('model', 'inherit')} — {inp.get('description', '')}"
    elif name == 'Skill':
        detail = f"/{inp.get('skill', '')} {inp.get('args', '')}"
    elif name == 'Workflow':
        detail = inp.get('name') or inp.get('scriptPath') or 'inline script'
    else:
        detail = next((str(v) for v in inp.values() if isinstance(v, str)), '')
    return f'{name}: {clip(detail, 160)}'


def user_text(content):
    if isinstance(content, str):
        return content
    return '\n'.join(b.get('text', '') for b in content if b.get('type') == 'text')


def noise(text):
    t = text.lstrip()
    return not t or t.startswith(('<task-notification>', '[Image', '<system-reminder>', '<local-command-stdout>'))


def digest(path):
    out, skills, agents, errors = [], [], 0, 0
    first = last = None
    with open(path, errors='ignore') as fh:
        for n, raw in enumerate(fh, 1):
            try:
                e = json.loads(raw)
            except ValueError:
                continue
            t = parse_time(e.get('timestamp'))
            if t:
                first, last = first or t, t
            kind = e.get('type')
            msg = e.get('message') or {}
            content = msg.get('content')
            if kind == 'user' and content is not None:
                if isinstance(content, list):
                    for b in content:
                        if b.get('type') == 'tool_result' and b.get('is_error'):
                            errors += 1
                            body = b.get('content')
                            body = user_text(body) if isinstance(body, list) else body
                            out.append(f'{n} {ts(e)} ERROR {clip(body, ERROR_MAX)}')
                text = user_text(content)
                if '<command-name>/' in text:
                    skills.append(text.split('<command-name>', 1)[1].split('</command-name>', 1)[0])
                if e.get('isMeta') or noise(text):
                    continue
                tag = 'USER(interrupt)' if '[Request interrupted' in text else 'USER'
                out.append(f'{n} {ts(e)} {tag} {clip(text, USER_MAX)}')
            elif kind == 'assistant' and isinstance(content, list):
                for b in content:
                    if b.get('type') == 'text' and b.get('text', '').strip():
                        out.append(f'{n} {ts(e)} ASSISTANT {clip(b["text"], ASSISTANT_MAX)}')
                    elif b.get('type') == 'tool_use':
                        line = tool_line(b)
                        if b.get('name') == 'Skill' and line[7:].split():
                            skills.append(line[7:].split()[0])
                        if b.get('name') == 'Agent':
                            agents += 1
                        out.append(f'{n} {ts(e)}   {line}')

    sub_dir = os.path.join(path[: -len('.jsonl')], 'subagents')
    subs = []
    if os.path.isdir(sub_dir):
        for f in sorted(os.listdir(sub_dir)):
            if not f.endswith('.jsonl'):
                continue
            meta = {}
            try:
                meta = json.load(open(os.path.join(sub_dir, f[:-6] + '.meta.json')))
            except (OSError, ValueError):
                pass
            times = []
            with open(os.path.join(sub_dir, f), errors='ignore') as fh:
                for raw in fh:
                    i = raw.find('"timestamp":"')
                    if i >= 0:
                        times.append(parse_time(raw[i + 13 : i + 37].split('"')[0]))
            times = [x for x in times if x]
            mins = round((times[-1] - times[0]).total_seconds() / 60, 1) if len(times) > 1 else 0
            label = meta.get('description') or meta.get('agentType') or ''
            subs.append(f'- {f} {mins} min {clip(label, 120)}')

    wall = round((last - first).total_seconds() / 60) if first and last else '?'
    head = [
        f'## {os.path.basename(path)}',
        f'path: {path}',
        f'wall: {wall} min ({first:%Y-%m-%d %H:%M} → {last:%H:%M} UTC)' if first and last else 'wall: ?',
        f'skills invoked: {", ".join(dict.fromkeys(skills)) or "none"} · agent dispatches: {agents} · tool errors: {errors}',
        '',
        'line time kind text  (raw entry: sed -n \'<line>p\' <path> | jq)',
    ]
    tail = ['', f'subagents ({len(subs)}):'] + subs if subs else []
    return '\n'.join(head + out + tail) + '\n'


if __name__ == '__main__':
    for p in sys.argv[1:]:
        sys.stdout.write(digest(p) + '\n')
