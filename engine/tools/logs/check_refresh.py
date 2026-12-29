#!/usr/bin/env python3
"""Stops a refresh that would be unsafe to offer for review (run from engine/, after refresh_meta.sh):

    check_refresh.py OLD_LADDER.gz

The new ladder file must name no player and must not have lost more than a fifth of the old one's teams (an empty or
cut-off download), and data/usage.json must still read."""
import gzip
import json
import re
import sys

HEADER = re.compile(r'^=== \[[a-z0-9]+\] ladder#\d+( \(\d+\))? ===$')


def headers(path):
    with gzip.open(path, 'rt') as f:
        return [l.rstrip('\n') for l in f if l.startswith('===')]


def main():
    old, new = headers(sys.argv[1]), headers('teams/ladder/regmd-bo3.txt.gz')
    named = sum(not HEADER.match(h) for h in new)
    if named:
        sys.exit(f'{named} team headers are not numbered: refusing')
    if len(new) < 0.8 * len(old):
        sys.exit(f'only {len(new)} teams, was {len(old)}: refusing')
    species = json.load(open('data/usage.json'))['species']
    if not species:
        sys.exit('data/usage.json has no species')
    print(f'{len(old)} -> {len(new)} teams, {len(species)} species in the priors')


if __name__ == '__main__':
    main()
