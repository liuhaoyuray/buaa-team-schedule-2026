"""Build identity links from local, authorized roster evidence. Never publishes source workbooks."""
import argparse
from collections import Counter, defaultdict
import gzip
import json
from pathlib import Path
import unicodedata
from openpyxl import load_workbook

def read(path):
    path = Path(path)
    with (gzip.open(path, 'rt', encoding='utf-8') if path.suffix == '.gz' else path.open(encoding='utf-8-sig')) as file:
        return json.load(file)

def label(value):
    return ''.join(unicodedata.normalize('NFKC', str(value or '')).split()).replace('•', '·').replace('・', '·')

def gender(value):
    raw = label(value).lower()
    return '男' if raw in {'男', 'male', 'm'} else '女' if raw in {'女', 'female', 'f'} else ''

def number(value):
    s = label(value).upper().strip("'")
    return s[:-2] if s.endswith('.0') and s[:-2].isdigit() else s

def age_value(value):
    try:
        age = int(value)
        return age if 10 <= age <= 120 else None
    except (TypeError, ValueError):
        return None

def age_ok(age, student, year, require_age=False):
    if age is None:
        return not require_age
    limits = {'本科生': (16, 21), '硕士生': (19, 44), '博士生': (20, 61)}
    low, high = limits.get(student[4], (16, 61))
    entry_age = age - (year - student[3])
    return low <= entry_age <= high

def school_genders(path):
    votes = defaultdict(set)
    for path in sorted(Path(path).glob('*（无密码）.xlsx')):
        wb = load_workbook(path, read_only=True, data_only=True)
        try:
            for sheet in wb:
                rows = iter(sheet.values)
                headers = {label(v): i for i,v in enumerate(next(rows, ())) if v}
                if not {'学号', '性别'} <= headers.keys():
                    continue
                for row in rows:
                    if len(row) <= max(headers['学号'], headers['性别']):
                        continue
                    value = gender(row[headers['性别']])
                    if value:
                        votes[number(row[headers['学号']])].add(value)
        finally:
            wb.close()
    return {sid: next(iter(values)) for sid, values in votes.items() if len(values) == 1}

def associate(snapshot, evidence, school, school_sex):
    current = {row[0]: row for row in school if row[5] == 'current'}
    by_name = defaultdict(list)
    for sid, row in current.items():
        by_name[label(row[1])].append(sid)
    members = {}
    captured = {str(row[0]): row for row in snapshot['members']}
    number_owner = defaultdict(set)
    year = int(snapshot['rosterDate'][:4])
    for values in snapshot['identities']:
        uid, volunteer, sex_code = map(str, values[:3])
        row = captured.get(uid)
        member_name = label(values[3] if len(values)>3 and values[3] else row[1] if row else '')
        age = age_value(values[4] if len(values)>4 else row[2] if row else None)
        members[uid] = (member_name, number(volunteer), label(sex_code), age)
        if volunteer:
            number_owner[number(volunteer)].add(uid)
    papers = defaultdict(list)
    accounts = defaultdict(set)
    for volunteer,sid,name,college,path in evidence:
        n = number(volunteer)
        if len(number_owner[n]) != 1:
            continue
        uid = next(iter(number_owner[n]))
        member_name = members[uid][0]
        if member_name and (not name or label(name) == member_name):
            if path == 'campus-account':
                accounts[uid].add(number(sid))
            else:
                papers[uid].append((number(sid), label(college)))
    direct = {
        uid: {sid for sid,_ in entries if sid in current and label(current[sid][1]) == members[uid][0]}
        for uid,entries in papers.items()
    }
    original_paper_ids = {uid: set(ids) for uid,ids in direct.items()}
    for uid,ids in accounts.items():
        direct.setdefault(uid,set()).update(sid for sid in ids if sid in current and label(current[sid][1]) == members[uid][0])
    # Derive the site's sex-code mapping from independent, exact number/ID links.
    pairs = defaultdict(Counter)
    for uid, ids in direct.items():
        if len(ids) == 1:
            sid = next(iter(ids))
            code = members[uid][2]
            sex = school_sex.get(sid)
            if code and sex:
                pairs[code][sex] += 1
    code_to_sex = {}
    for code, votes in pairs.items():
        sex,n = votes.most_common(1)[0]
        if n >= 30 and n / sum(votes.values()) >= .96:
            code_to_sex[code] = sex
    def sex_ok(uid, sid):
        site = code_to_sex.get(members[uid][2])
        roster = school_sex.get(sid)
        return not (site and roster and site != roster)
    def valid(uid, sid, require_age=False):
        return sex_ok(uid,sid) and age_ok(members[uid][3],current[sid],year,require_age)
    accepted, blocked = {},{}
    claimed = set()
    requests = defaultdict(list)
    for uid,ids in direct.items():
        if len(ids) > 1:
            blocked[uid]='编号对应多学号'
        elif len(ids) == 1:
            sid = next(iter(ids))
            if not valid(uid,sid):
                blocked[uid]='编号证据与年龄或性别冲突'
            else:
                requests[sid].append(uid)
    for sid,uids in requests.items():
        if len(uids)==1:
            uid=uids[0]
            accepted[uid]=(sid,'cup-number' if sid in original_paper_ids.get(uid,set()) else 'campus-account')
            claimed.add(sid)
        else:
            for uid in uids:
                blocked[uid]='同一学号对应多个志愿者'
    def assign_unique(candidates, method):
        owners=defaultdict(set)
        for uid, ids in candidates.items():
            for sid in ids:
                owners[sid].add(uid)
        for uid, ids in candidates.items():
            if len(ids) != 1:
                continue
            sid=next(iter(ids))
            if len(owners[sid])==1:
                accepted[uid]=(sid,method(uid,sid))
                claimed.add(sid)
    peers={}
    for uid,entries in papers.items():
        if uid in accepted or uid in blocked:
            continue
        colleges={college for _,college in entries if college}
        if not colleges:
            continue
        peers[uid]={sid for sid in by_name[members[uid][0]] if sid not in claimed and
            label(current[sid][2]) in colleges and valid(uid,sid,True)}
    assign_unique(peers,lambda uid,sid:'cup-college')
    candidates={}
    for uid,(name,_number,_sex,_age) in members.items():
        if not name or uid in accepted or uid in blocked:
            continue
        ids={sid for sid in by_name[name] if sid not in claimed and valid(uid,sid,True)}
        candidates[uid]=ids
    def identity_method(uid,sid):
        return 'auto-age-sex' if code_to_sex.get(members[uid][2]) and school_sex.get(sid) else 'auto-age'
    assign_unique(candidates,identity_method)
    return {uid: pair for uid,pair in accepted.items() if uid in captured}, blocked

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('snapshot',type=Path)
    parser.add_argument('cup_evidence',type=Path)
    parser.add_argument('published_school_roster',type=Path)
    parser.add_argument('current_school_workbooks',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--supplemental',type=Path,action='append',default=[])
    args=parser.parse_args()
    snapshot=read(args.snapshot)
    evidence=read(args.cup_evidence)
    for path in args.supplemental:
        evidence.extend(read(path))
    directory=read(args.published_school_roster)
    links, blocked=associate(snapshot,evidence,directory['records'], school_genders(args.current_school_workbooks))
    snapshot['links']=[[uid,sid,method] for uid,(sid,method) in links.items()]
    snapshot.pop('identities',None)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with gzip.open(args.output,'wt',encoding='utf-8') as out:
        json.dump(snapshot,out,ensure_ascii=False,separators=(',',':'))
    decision=Counter(method for _,method in links.values())
    examples=[row for row in snapshot['members'] if label(row[1]) == '张翔']
    print(json.dumps({
        'totalMembers':len(snapshot['members']),
        'matched':len(links),'unlinked':len(snapshot['members'])-len(links),
        'methods':decision,'blockedMembers':sum(str(row[0]) in blocked for row in snapshot['members']),
        'exampleMatched':any(str(row[0]) in links for row in examples),
    },ensure_ascii=False))

if __name__ == '__main__':
    main()
