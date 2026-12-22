#!/usr/bin/env python3
"""PreToolUse hook: enforce a subagent tool-call budget.

The budget is the `Budget: N tool calls` line in the agent's first message (a /ticket builder
brief carries one). Agents without that line are untouched, and so is the
main loop. Calls are counted from the subagent's own transcript, so no state can go stale.
  < budget-5        allow, silent
  budget-5..budget  allow, with a countdown the model sees
  >= budget         wrap-up window of 8 calls: only git status/diff/log are allowed, to see what
                    changed for the report (a builder does not commit, and its report is its
                    reply); anything else is refused with the stop instruction
  >= budget+8       everything refused
Measured 2026-09-15: the prompt line alone had zero compliance (170/60, 104/60, 150/80).
"""
import json, os, re, sys
try:
    inp = json.load(sys.stdin)
except Exception:
    sys.exit(0)
agent = inp.get('agent_id')
tp = inp.get('transcript_path') or ''
if not agent or not tp.endswith('.jsonl'):
    sys.exit(0)  # main loop, or nothing to count from
sub = os.path.join(tp[:-len('.jsonl')], 'subagents', f'agent-{agent}.jsonl')
if not os.path.isfile(sub):
    sys.exit(0)

def text_of(msg):
    c = msg.get('content')
    if isinstance(c, str): return c
    if isinstance(c, list): return '\n'.join(b.get('text', '') for b in c if b.get('type') == 'text')
    return ''

budget = None; calls = 0
with open(sub) as f:
    for i, line in enumerate(f):
        try: d = json.loads(line)
        except Exception: continue
        if budget is None and d.get('type') == 'user':
            m = re.search(r'budget:?\s*(\d+)\s*tool calls', text_of(d.get('message', {})), re.I)
            if m: budget = int(m.group(1))
            elif i > 3: sys.exit(0)  # no budget in the opening message: not a budgeted agent
        elif d.get('type') == 'assistant':
            for b in d.get('message', {}).get('content', []) or []:
                if isinstance(b, dict) and b.get('type') == 'tool_use': calls += 1
if budget is None:
    sys.exit(0)

def out(decision, reason=None, ctx=None):
    h = {'hookEventName': 'PreToolUse', 'permissionDecision': decision}
    if reason: h['permissionDecisionReason'] = reason
    if ctx: h['additionalContext'] = ctx
    print(json.dumps({'hookSpecificOutput': h})); sys.exit(0)

tool = inp.get('tool_name', ''); ti = inp.get('tool_input', {}) or {}

if tool == 'SubagentHandback':
    sys.exit(0)  # the report itself: a stopped agent must still be able to hand it back

n = calls  # calls already made; the one being decided is not in the transcript yet (verified live 2026-09-15: budget 3 ran 3, refused the 4th)
if n < budget - 5:
    sys.exit(0)
if n < budget:
    out('allow', ctx=f'Budget: {budget - n} tool calls left of {budget}. Finish the part that passes, then reply with your report.')

def wrapup_ok():
    if tool == 'Bash':
        cmd = str(ti.get('command', ''))
        segs = [s.strip() for s in re.split(r'&&|;|\|\||\n', cmd) if s.strip()]
        return bool(segs) and all(re.match(r'^(cd\s+\S+|git\s+(-C\s+\S+\s+)?(status|diff|log|rev-parse)\b)', s) for s in segs)
    return False

stop = (f'BUDGET REACHED: {n} tool calls made, budget {budget}. Stop working and do not commit. Reply now '
        f'with your report: the files you changed, the last lines of the proof if you ran it, and a '
        f'"Remaining" list of what is not done and why. The ticket session makes the rest a new step.')
if n < budget + 8:
    if wrapup_ok():
        out('allow', ctx=f'Budget reached ({n}/{budget}); wrap-up call {n - budget + 1} of 8.')
    out('deny', reason=stop + f' Only git status, diff and log are allowed now ({budget + 8 - n} such calls left).')
out('deny', reason=stop + ' No further tool calls are allowed; reply now.')
