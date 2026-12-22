#!/usr/bin/env python3
"""Active time for a run: wall clock minus the stretches where nothing was happening.

Wall clock was the old measure, and it overstated every run that spanned a closed lid or a pause:
the status line's ETA (elapsed / waves done x waves left) and log-run's working_min both counted a
laptop asleep overnight as run time. Stated 2026-10-07: *"it doesnt understand when i for example
close my laptop, when i cancel something for a sec ... it vastly overestimates the time it took and
overestimates the time left"*.

Idle is any of three kinds; active = wall - their union:
  sleep  the machine was asleep (lid closed). Post-mortem: `pmset -g log` Sleep -> Wake spans (macOS;
         DarkWake maintenance blips inside a sleep stay asleep). Live: CLOCK_UPTIME_RAW stops while
         asleep, so wall delta - uptime delta = time slept, at no cost.
  user   waiting on the user: from a turn end (`turn_duration`) or an interrupt ("[Request
         interrupted by user...]") to the next typed prompt, or an AskUserQuestion from its tool_use
         to its answer, MINUS any stretch where background work
         was still running — an Agent or run_in_background Bash is open from its tool_use until its
         <task-notification>, and a subagent transcript is open from its first entry to its last.
         A turn that ends with agents in flight is the controller waiting on them, not on the user.
  gap    nothing at all (main or subagent transcript) wrote for over GAP_S and no background work was
         open: Claude Code was closed, or the machine slept somewhere pmset cannot see (Linux).

API stalls (a first token minutes late) are NOT idle — the run genuinely waited on them.

Two entry points:
  post  activeclock.py post <session.jsonl> --from <epoch> --to <epoch>
        -> JSON {wall_s, active_s, idle_s, user_s, sleep_s, gap_s}. Used by bust's log-run and by
        execute's timing. Overlapping kinds are attributed once, priority sleep > user > gap.
  live  activeclock.py live --ledger <progress.md> --transcript <session.jsonl> --started <epoch>
        -> "<active seconds> <busy 0|1>". Used by statusline.sh on every render. A heartbeat: each
        call adds the AWAKE seconds since the previous call, but only while the run is busy and only
        up to MAX_TICK_S (a longer silence means Claude Code was not running). State lives in
        ~/.claude/data/clock/, keyed by ledger + started, so it carries across a resumed session.
        The first call for a run seeds itself from `post` over this session's transcript.
"""
import datetime as dt, glob, hashlib, json, os, re, subprocess, sys, time

GAP_S = 30 * 60          # silence with nothing open longer than this is Claude Code not running
MAX_TICK_S = 120         # statusline refreshes every 15s; a longer silence between calls is not run time
SUBAGENT_LIVE_S = 120    # a subagent transcript written this recently counts as running (live)
PENDING_MAX_S = 3 * 3600 # a background task never notified is forgotten after this (live)
STATE_DIR = os.path.expanduser('~/.claude/data/clock')
INTERRUPT = '[Request interrupted by user'
PEER = 'Another Claude session sent a message'   # injected by a peer session: work arriving, not the user


def ts(d):
    t = d.get('timestamp')
    return dt.datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp() if t else None


def load(path):
    out = []
    for l in open(path, errors='replace'):
        l = l.strip()
        if not l: continue
        try: out.append(json.loads(l))
        except Exception: pass
    return out


def first_text(d):
    c = (d.get('message') or {}).get('content')
    if isinstance(c, str): return c
    if isinstance(c, list):
        for b in c:
            if b.get('type') == 'text': return b.get('text') or ''
    return None


def is_prompt(d):
    """A typed prompt or a slash command; not a tool result, a notification, or a skill body."""
    if d.get('type') != 'user': return False
    t = first_text(d)
    if t is None or t.startswith(('Base directory for this skill', INTERRUPT, PEER)): return False
    return '<command-name>' in t or not t.startswith('<')


def notified_id(d):
    """The tool-use id a <task-notification> reports finished ('' for a peer message), else None."""
    if d.get('type') != 'user': return None
    t = first_text(d) or ''
    if t.startswith(PEER): return ''
    if not t.startswith('<task-notification>'): return None
    m = re.search(r'<tool-use-id>([^<]+)</tool-use-id>', t)
    return m.group(1) if m else ''


def background_launches(d):
    """Tool-use ids of Agent / Bash calls this assistant entry sent to the background."""
    if d.get('type') != 'assistant': return []
    out = []
    for b in (d.get('message') or {}).get('content') or []:
        if b.get('type') == 'tool_use' and (b.get('input') or {}).get('run_in_background'):
            out.append(b.get('id'))
    return out


def tool_uses(d):
    if d.get('type') != 'assistant': return []
    return [b for b in (d.get('message') or {}).get('content') or [] if b.get('type') == 'tool_use']


def answers(d, tool_id):
    """True when this user entry carries the tool_result for tool_id."""
    c = (d.get('message') or {}).get('content') if d.get('type') == 'user' else None
    return isinstance(c, list) and any(b.get('type') == 'tool_result' and b.get('tool_use_id') == tool_id for b in c)


class MainState:
    """Waiting-on-user + open background tasks, fed one main-transcript entry at a time."""
    def __init__(self, waiting=None, pending=None, ask=None):
        self.waiting = waiting          # epoch the current wait began, or None
        self.pending = dict(pending or {})  # tool-use id -> launch epoch
        self.ask = ask                  # tool-use id of an unanswered AskUserQuestion, or None

    def feed(self, d, on_wait=None):
        t = ts(d)
        if t is None: return
        for i in background_launches(d): self.pending[i] = t
        nid = notified_id(d)
        if nid is not None:
            self.pending.pop(nid, None)
            self.waiting = None          # work resumed on a notification: that wait was not the user's
            return
        if self.ask and answers(d, self.ask):   # the user answered the question: that wait was theirs
            if self.waiting is not None and on_wait: on_wait(self.waiting, t)
            self.waiting = self.ask = None
        elif d.get('type') == 'system' and d.get('subtype') == 'turn_duration':
            if self.waiting is None: self.waiting = t
        elif d.get('type') == 'user' and (first_text(d) or '').startswith(INTERRUPT):
            if self.waiting is None: self.waiting = t
        elif is_prompt(d):
            if self.waiting is not None and on_wait: on_wait(self.waiting, t)
            self.waiting = None
        elif tool_uses(d):
            self.waiting = self.ask = None
            ask = next((b.get('id') for b in tool_uses(d) if b.get('name') == 'AskUserQuestion'), None)
            if ask: self.waiting, self.ask = t, ask


# --- interval helpers --------------------------------------------------------

def union(spans):
    out = []
    for s, e in sorted(x for x in spans if x[1] > x[0]):
        if out and s <= out[-1][1]: out[-1][1] = max(out[-1][1], e)
        else: out.append([s, e])
    return [tuple(x) for x in out]


def subtract(spans, holes):
    holes = union(holes); out = []
    for s, e in union(spans):
        cur = s
        for hs, he in holes:
            if he <= cur or hs >= e: continue
            if hs > cur: out.append((cur, hs))
            cur = max(cur, he)
        if cur < e: out.append((cur, e))
    return out


def clip(spans, lo, hi):
    return [(max(s, lo), min(e, hi)) for s, e in spans if min(e, hi) > max(s, lo)]


def total(spans):
    return sum(e - s for s, e in union(spans))


# --- sleep -------------------------------------------------------------------

PMSET_LINE = re.compile(r'^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d{4}) (Sleep|Wake|DarkWake)\s*\t')


def pmset_sleep(lo, hi):
    """Sleep -> full Wake spans from the macOS power log, clipped to [lo, hi]. Empty off macOS."""
    try: out = subprocess.run(['pmset', '-g', 'log'], capture_output=True, text=True, timeout=20).stdout
    except Exception: return []
    spans = []; asleep = None
    for line in out.splitlines():
        m = PMSET_LINE.match(line)
        if not m: continue
        t = dt.datetime.strptime(m.group(1), '%Y-%m-%d %H:%M:%S %z').timestamp()
        if m.group(2) == 'Sleep':
            if asleep is None: asleep = t
        elif m.group(2) == 'Wake' and asleep is not None:
            spans.append((asleep, t)); asleep = None
    if asleep is not None: spans.append((asleep, time.time()))
    return clip(spans, lo, hi)


# --- post-mortem -------------------------------------------------------------

def post(main_path, lo, hi, sleep=True):
    """Seconds of wall, active and each idle kind for one session transcript over [lo, hi]."""
    main = load(main_path)
    waits = []
    st = MainState()
    launches, notified = {}, {}
    for d in main:
        t = ts(d)
        if t is None: continue
        for i in background_launches(d): launches[i] = t
        nid = notified_id(d)
        if nid: notified[nid] = t
        st.feed(d, on_wait=lambda s, e: waits.append((s, e)))
    if st.waiting is not None: waits.append((st.waiting, hi))   # still waiting at the window's end

    # background work: launched -> notified (never notified: unknown end, so not counted), plus
    # every subagent transcript's first..last entry
    busy = [(s, notified[i]) for i, s in launches.items() if i in notified]
    stamps = [t for t in (ts(d) for d in main) if t]
    for f in glob.glob(os.path.join(main_path[:-len('.jsonl')], 'subagents', 'agent-*.jsonl')):
        at = [t for t in (ts(d) for d in load(f)) if t]
        if at:
            busy.append((at[0], at[-1])); stamps += at

    user = subtract(waits, busy)
    stamps = sorted(t for t in stamps if lo <= t <= hi)
    edges = [lo] + stamps + [hi]
    gaps = subtract([(a, b) for a, b in zip(edges, edges[1:]) if b - a > GAP_S], busy)
    slept = pmset_sleep(lo, hi) if sleep else []

    sleep_u = union(clip(slept, lo, hi))
    user_u = subtract(clip(user, lo, hi), sleep_u)
    gap_u = subtract(clip(gaps, lo, hi), sleep_u + user_u)
    wall = hi - lo
    idle = total(sleep_u) + total(user_u) + total(gap_u)
    return {'wall_s': round(wall), 'active_s': round(wall - idle), 'idle_s': round(idle),
            'user_s': round(total(user_u)), 'sleep_s': round(total(sleep_u)), 'gap_s': round(total(gap_u)),
            'idle_spans': sorted([(s, e, 'sleep') for s, e in sleep_u] + [(s, e, 'user') for s, e in user_u]
                                 + [(s, e, 'gap') for s, e in gap_u])}


# --- live heartbeat ----------------------------------------------------------

def clocks():
    """(wall now, awake seconds since boot, boot epoch). Uptime-raw does not advance while asleep."""
    now = time.time()
    try: up = time.clock_gettime(time.CLOCK_UPTIME_RAW)            # macOS
    except AttributeError: up = time.clock_gettime(time.CLOCK_MONOTONIC)  # Linux: excludes suspend
    # boot epoch from a clock that DOES count sleep: CLOCK_MONOTONIC on macOS, CLOCK_BOOTTIME on Linux
    try: boot = now - time.clock_gettime(time.CLOCK_MONOTONIC if sys.platform == 'darwin' else time.CLOCK_BOOTTIME)
    except AttributeError: boot = now - up
    return now, up, boot


def live(ledger, transcript, started):
    now, up, boot = clocks()
    key = hashlib.sha1(f'{os.path.realpath(ledger)}|{started}'.encode()).hexdigest()[:16]
    path = os.path.join(STATE_DIR, key + '.json')
    try: s = json.load(open(path))
    except Exception: s = None

    if s is None or s.get('transcript') != transcript:
        if s is None:   # first sight of this run: seed from the transcript (pmset only if sleep was possible)
            active = post(transcript, started, now, sleep=now - started > 300)['active_s'] if os.path.exists(transcript) else 0
        else:           # a resumed session writes a new transcript; keep the active total, restart parsing
            active = s['active']
        s = {'started': started, 'active': active, 'transcript': transcript, 'offset': 0,
             'waiting': None, 'pending': {}, 'ask': None, 'wall': now, 'up': up, 'boot': boot}
        # fast-forward the parser to the end of the transcript, so only new entries are fed from now on
        st = MainState()
        if os.path.exists(transcript):
            with open(transcript, 'rb') as fh:
                for line in fh:
                    try: st.feed(json.loads(line))
                    except Exception: pass
                s['offset'] = fh.tell()
        s['waiting'], s['pending'], s['ask'] = st.waiting, st.pending, st.ask

    # feed whatever the main transcript gained since the last call
    st = MainState(s.get('waiting'), s.get('pending'), s.get('ask'))
    try:
        with open(transcript, 'rb') as fh:
            fh.seek(s.get('offset', 0))
            while True:
                line = fh.readline()
                if not line or not line.endswith(b'\n'): break   # a half-written line waits for the next call
                try: st.feed(json.loads(line))
                except Exception: pass
                s['offset'] = fh.tell()
    except OSError: pass
    st.pending = {i: t for i, t in st.pending.items() if now - t < PENDING_MAX_S}

    sub_live = False
    try:
        for e in os.scandir(transcript[:-len('.jsonl')] + '/subagents'):
            if e.name.endswith('.jsonl') and now - e.stat().st_mtime < SUBAGENT_LIVE_S:
                sub_live = True; break
    except OSError: pass
    busy = st.waiting is None or bool(st.pending) or sub_live

    same_boot = abs(boot - s['boot']) < 60     # the derived boot epoch jitters; a reboot moves it by hours
    awake = min(up - s['up'], now - s['wall']) if same_boot else 0
    if busy and 0 < awake <= MAX_TICK_S: s['active'] += awake

    s.update(wall=now, up=up, boot=boot, waiting=st.waiting, pending=st.pending, ask=st.ask)
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = path + '.tmp'
    json.dump(s, open(tmp, 'w')); os.replace(tmp, path)
    return int(s['active']), busy


if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser()
    sp = p.add_subparsers(dest='cmd', required=True)
    a = sp.add_parser('post'); a.add_argument('transcript'); a.add_argument('--from', dest='lo', type=float, required=True)
    a.add_argument('--to', dest='hi', type=float, required=True); a.add_argument('--no-sleep', action='store_true')
    b = sp.add_parser('live'); b.add_argument('--ledger', required=True); b.add_argument('--transcript', required=True)
    b.add_argument('--started', type=float, required=True)
    o = p.parse_args()
    if o.cmd == 'post':
        r = post(o.transcript, o.lo, o.hi, sleep=not o.no_sleep); r.pop('idle_spans')
        print(json.dumps(r))
    else:
        act, busy = live(o.ledger, o.transcript, o.started)
        print(act, int(busy))
