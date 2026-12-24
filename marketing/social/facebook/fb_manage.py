#!/usr/bin/env python3
"""Manage the Starticks Facebook Page from a Claude Code session.

The Page access token is never stored here: the session's network proxy adds it to every
request to graph.facebook.com. Run from anywhere:

  python3 fb_manage.py schedule [--dry-run]   schedule calendar posts that fall inside Facebook's
                                               window (10 min to ~28 days ahead) and aren't queued yet
  python3 fb_manage.py queue                   list scheduled and recently published posts
  python3 fb_manage.py comments [--days N]     comments from other people, and whether the Page replied
  python3 fb_manage.py reply COMMENT_ID TEXT   reply to a comment as the Page
  python3 fb_manage.py report [--days N]       reach, engagement and follows, plus per-post numbers
"""
import datetime as dt
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

G = 'https://graph.facebook.com/v21.0/'
PAGE = '1509846118886622'
NY = ZoneInfo('America/New_York')
HERE = os.path.dirname(os.path.abspath(__file__))
MAX_AHEAD = dt.timedelta(days=28)  # Facebook refused ~29.8 days; stay safely inside
MIN_AHEAD = dt.timedelta(minutes=20)


def get(path, **q):
    url = G + path + ('?' + urllib.parse.urlencode(q) if q else '')
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        return json.load(e)


def get_all(path, **q):
    out, d = [], get(path, **q)
    while True:
        if 'error' in d:
            raise SystemExit(f"Graph error on {path}: {d['error'].get('message')}")
        out += d.get('data', [])
        nxt = d.get('paging', {}).get('next')
        if not nxt:
            return out
        with urllib.request.urlopen(nxt, timeout=60) as r:
            d = json.load(r)


def post(path, fields, files=()):
    args = ['curl', '-s', '-X', 'POST', G + path]
    for k, v in fields.items():
        args += ['--form-string', f'{k}={v}']
    for k, f in files:
        args += ['-F', f'{k}=@{f}']
    out = subprocess.run(args, capture_output=True, text=True, timeout=900).stdout
    try:
        return json.loads(out)
    except ValueError:
        return {'raw': out[:500]}


def calendar():
    js = ("const posts=require(process.argv[1]);const path=require('path');"
          "const nbsp=s=>s.replace(/ ([?!:;»])/g,'\\u00a0$1').replace(/« /g,'«\\u00a0');"
          "console.log(JSON.stringify(posts.map(p=>({id:p.id,date:p.date,time:p.time,type:p.type,"
          "media:p.media.map(m=>path.resolve(path.dirname(process.argv[1]),m)),"
          "caption:p.en+'\\n\\n🇫🇷 '+nbsp(p.fr)+'\\n\\n'+p.tags}))))")
    out = subprocess.run(['node', '-e', js, os.path.join(HERE, 'posts.cjs')], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def when(p):
    return dt.datetime.fromisoformat(f"{p['date']}T{p['time']}").replace(tzinfo=NY)


def key(msg):
    return ' '.join((msg or '').split())[:60]


def on_page():
    sched = get_all(PAGE + '/scheduled_posts', fields='id,message,scheduled_publish_time', limit=100)
    since = int((dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=120)).timestamp())
    pub = get_all(PAGE + '/published_posts', fields='id,message,created_time', since=since, limit=100)
    return sched, pub


def schedule(dry):
    sched, pub = on_page()
    have = {key(p.get('message')) for p in sched + pub}
    now = dt.datetime.now(dt.timezone.utc)
    for p in calendar():
        t = when(p)
        if key(p['caption']) in have:
            continue
        if t < now + MIN_AHEAD:
            print(f"#{p['id']} {p['date']} MISSED (time passed, never scheduled)")
            continue
        if t > now + MAX_AHEAD:
            continue
        missing = [m for m in p['media'] if not os.path.exists(m)]
        if missing:
            print(f"#{p['id']} {p['date']} SKIPPED, media missing: {missing}")
            continue
        if dry:
            print(f"#{p['id']} {p['date']} {p['time']} would schedule ({p['type']})")
            continue
        ts = str(int(t.timestamp()))
        if p['type'] == 'reel':
            r = post(PAGE + '/videos', {'description': p['caption'], 'published': 'false', 'scheduled_publish_time': ts}, [('source', p['media'][0])])
        else:
            ids = []
            for f in p['media']:
                u = post(PAGE + '/photos', {'published': 'false', 'temporary': 'true'}, [('source', f)])
                if 'id' not in u:
                    r = {'error': u}
                    break
                ids.append(u['id'])
            else:
                fields = {'message': p['caption'], 'published': 'false', 'scheduled_publish_time': ts}
                for i, mid in enumerate(ids):
                    fields[f'attached_media[{i}]'] = json.dumps({'media_fbid': mid})
                r = post(PAGE + '/feed', fields)
        print(f"#{p['id']} {p['date']} {p['time']} {'SCHEDULED ' + str(r.get('id')) if 'id' in r else 'FAILED ' + json.dumps(r)[:300]}")


def queue():
    sched, pub = on_page()
    for p in sorted(sched, key=lambda x: x['scheduled_publish_time']):
        print('SCHEDULED', dt.datetime.fromtimestamp(p['scheduled_publish_time'], NY).strftime('%a %b %d %H:%M'), key(p.get('message')))
    for p in sorted(pub, key=lambda x: x['created_time']):
        print('PUBLISHED', p['created_time'][:16], key(p.get('message')))


def comments(days):
    since = int((dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).timestamp())
    posts = get_all(PAGE + '/published_posts', fields='id,message,created_time', since=int((dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=60)).timestamp()), limit=100)
    found = 0
    for p in posts:
        for c in get_all(p['id'] + '/comments', fields='id,from{id,name},message,created_time,comments{from{id}}', filter='toplevel', limit=100):
            if c.get('from', {}).get('id') == PAGE or dt.datetime.fromisoformat(c['created_time'].replace('+0000', '+00:00')).timestamp() < since:
                continue
            replied = any(r.get('from', {}).get('id') == PAGE for r in c.get('comments', {}).get('data', []))
            found += 1
            print(json.dumps({'comment_id': c['id'], 'post': key(p.get('message'))[:40], 'from': c.get('from', {}).get('name', '(hidden)'),
                              'at': c['created_time'][:16], 'replied': replied, 'message': c.get('message', '')}, ensure_ascii=False))
    print(f'{found} comments from others in the last {days} days')


def reply(cid, text):
    r = post(cid + '/comments', {'message': text})
    print('REPLIED ' + r['id'] if 'id' in r else 'FAILED ' + json.dumps(r)[:400])


def report(days):
    until = dt.datetime.now(dt.timezone.utc)
    since = until - dt.timedelta(days=days)
    q = dict(period='day', since=int(since.timestamp()), until=int(until.timestamp()))
    print(f'Page report, last {days} days')
    for m, label in [('page_total_media_view_unique', 'People reached (unique viewers)'), ('page_media_view', 'Content views'),
                     ('page_post_engagements', 'Engagements'), ('page_daily_follows_unique', 'New follows')]:
        d = get(PAGE + '/insights', metric=m, **q)
        vals = [v.get('value', 0) for s in d.get('data', []) for v in s.get('values', []) if isinstance(v.get('value'), (int, float))]
        print(f"  {label}: {sum(vals) if 'data' in d else 'n/a (' + d['error']['message'][:60] + ')'}")
    page = get(PAGE, fields='followers_count,fan_count')
    print(f"  Followers now: {page.get('followers_count')}")
    posts = get_all(PAGE + '/published_posts', fields='id,message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)', since=int(since.timestamp()), limit=100)
    for p in posts:
        r = p.get('reactions', {}).get('summary', {}).get('total_count', 0)
        c = p.get('comments', {}).get('summary', {}).get('total_count', 0)
        s = p.get('shares', {}).get('count', 0)
        print(f"  {p['created_time'][:10]}  reactions {r}  comments {c}  shares {s}  | {key(p.get('message'))[:50]}")


if __name__ == '__main__':
    a = sys.argv[1:] or ['queue']
    days = int(a[a.index('--days') + 1]) if '--days' in a else 7
    if a[0] == 'schedule':
        schedule('--dry-run' in a)
    elif a[0] == 'queue':
        queue()
    elif a[0] == 'comments':
        comments(days)
    elif a[0] == 'reply' and len(a) >= 3:
        reply(a[1], ' '.join(a[2:]))
    elif a[0] == 'report':
        report(days)
    else:
        print(__doc__)
