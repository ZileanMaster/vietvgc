#!/usr/bin/env python3
"""Rewrites a replays.jsonl (fetch_replays.py) without player names, so that it can be kept in a CI cache:

    scrub_replays.py replays.jsonl

Each battle keeps its id (a later fetch skips it), time, rating, team sheets and each player's rating, with "p1"
and "p2" for the names. That is all replay_teams.js --anon reads. Running it again changes nothing."""
import json
import os
import re
import sys


def scrub(log):
    names, out = {}, []
    for line in log.split('\n'):
        parts = line.split('|')
        if len(parts) > 3 and parts[1] == 'player' and parts[2] in ('p1', 'p2'):
            if parts[3]:
                names[parts[3]] = parts[2]
                out.append(f"|player|{parts[2]}|{parts[2]}||{parts[5] if len(parts) > 5 else ''}")
        elif line.startswith('|showteam|'):
            out.append(line)
        else:
            m = re.match(r"\|raw\|(.+?)'s rating: (\d+)", line)
            if m and m.group(1) in names:
                out.append(f"|raw|{names[m.group(1)]}'s rating: {m.group(2)}")
    return '\n'.join(out)


def main():
    path = sys.argv[1]
    with open(path) as src, open(path + '.tmp', 'w') as dst:
        for line in src:
            r = json.loads(line)
            dst.write(json.dumps({'id': r['id'], 't': r['t'], 'log': scrub(r['log']), 'rating': r.get('rating')}) + '\n')
    os.replace(path + '.tmp', path)


if __name__ == '__main__':
    main()
