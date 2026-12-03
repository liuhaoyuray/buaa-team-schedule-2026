"""Build a local audit package from a finished browser checkpoint and the original official roster."""
import argparse
import collections
import csv
from datetime import datetime
import decimal
import gzip
import io
import json
from pathlib import Path
import re
import struct
import unicodedata
import zipfile

from openpyxl import load_workbook

GROUP = '北京航空航天大学志愿者联合会'

def label(value):
    return ''.join(unicodedata.normalize('NFKC', str(value or '')).split())

def id_text(value):
    if isinstance(value, float) and value.is_integer() and abs(value) < 2**53:
        return str(int(value))
    return str(value if value is not None else '').strip()

def value_hours(value):
    try:
        result = decimal.Decimal(str(value))
        return result if result.is_finite() else None
    except decimal.InvalidOperation:
        return None

def csv_cell(value):
    if value is None:
        return ''
    if isinstance(value, str) and re.match(r'^\s*[=+\-@]', value):
        return "'" + value
    return value

def csv_data(rows):
    buf = io.StringIO(newline='')
    writer = csv.writer(buf)
    for row in rows:
        writer.writerow(csv_cell(value) for value in row)
    return buf.getvalue().encode('utf-8-sig')

def read_source(path):
    binary = Path(path).read_bytes()
    if len(binary) < 5:
        raise ValueError('复核源文件为空')
    roster_size, = struct.unpack_from('<I', binary)
    roster = binary[4:4+roster_size]
    snapshot = json.loads(gzip.decompress(binary[4+roster_size:]))
    if snapshot['group'] != GROUP or not roster.startswith(b'PK'):
        raise ValueError('团体或官方成员文件格式错误')
    return roster, snapshot

def official_rows(content):
    book = load_workbook(io.BytesIO(content),read_only=True,data_only=True)
    try:
        rows = iter(book.worksheets[0].values)
        headings = [label(x) for x in next(rows)]
        if not {'志愿者编号','姓名','用户总时长'} <= set(headings):
            raise ValueError('官方成员表缺少姓名、志愿者编号或用户总时长')
        official = {}
        for row in rows:
            item = dict(zip(headings,row))
            number = id_text(item.get('志愿者编号'))
            if not number:
                continue
            if number in official:
                raise ValueError('官方表志愿者编号重复，不能直接合并')
            official[number] = item
        return official
    finally:
        book.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('zip_output', type=Path)
    parser.add_argument('--school-roster',type=Path)
    parser.add_argument('--monitor-input',type=Path)
    args = parser.parse_args()
    official, snapshot = read_source(args.source)
    roster = official_rows(official)
    members = snapshot['members']
    details = {item['uid']:item for item in snapshot['details']}
    ids = {item['uid'] for item in members}
    numbers = {id_text(item['number']) for item in members}
    if len(ids) != len(members) or len(numbers) != len(members) or ids != details.keys():
        raise ValueError('已采集成员不完整或成员标识重复')
    if numbers != roster.keys():
        raise ValueError('官方名单与完成采集的团体名单存在编号差异')
    masked = re.compile(r'[＊*×•]')
    no_full_name = []
    member_rows = [['志愿者编号','姓名','平台用户名','性别','年龄','联系方式','手机号','电子邮箱',
      '区域','加入申请时间','团体角色代码','本团体总时长','本团体本年时长','平台用户总时长',
      '已采明细合计','平台总时长减明细合计','个人明细条数','采集时间','来源成员ID']]
    detail_rows = [['志愿者编号','姓名','活动名称','参与日期','活动时长（小时）','备注','成员明细序号','来源成员ID']]
    fields = collections.Counter()
    mismatches = empty = 0
    share = []
    names = set()
    school_path = args.school_roster
    if args.monitor_input:
        if not school_path:
            raise ValueError('生成看板输入时需指定校内名册')
        school = json.loads(school_path.read_text('utf-8'))
        names = {label(row[1]) for row in school['records'] if row[5]=='current'}
    hits = 0
    identities = []
    for member in members:
        number = id_text(member['number'])
        raw = roster[number]
        uid = member['uid']
        detail = details[uid]
        name = str(raw.get('姓名') or '').strip()
        if not name or masked.search(name):
            no_full_name.append(number)
        held = detail['records']
        totals = []
        for pos, record in enumerate(held,1):
            hours = value_hours(record.get('hours'))
            if hours is None:
                raise ValueError('已采集明细存在无效小时数')
            totals.append(hours)
            fields.update(key for key,value in record.items() if value not in (None,''))
            detail_rows.append([number,name,record.get('name'),record.get('date'),
                                hours,record.get('notes'),pos,uid])
        empty += (not held)
        hours_detail = sum(totals,decimal.Decimal(0))
        hours_official = value_hours(raw.get('用户总时长'))
        diff = hours_official-hours_detail if hours_official is not None else None
        mismatches += diff is not None and diff != 0
        member_rows.append([number,name,raw.get('用户名'),raw.get('性别'),raw.get('年龄'),raw.get('电话'),
            raw.get('手机'),raw.get('邮件'),member.get('region'),member.get('joinedAt'),member.get('role'),
            raw.get('本团体时长'),member.get('groupYearHours'),hours_official,hours_detail,diff,len(held),
            detail.get('checkedAt'),uid])
        if args.monitor_input:
            identities.append([uid,number,member.get('gender'),name,member.get('age')])
            if label(name) not in names:
                continue
            hits += 1
            # Keep contacts, usernames, and comments out of the shared view.
            age = value_hours(member.get('age'))
            age = int(age) if age and 10 <= age <= 120 and age == int(age) else None
            entries = [[r['name'],r['date'],r['hours'],r.get('group') or '',r.get('activityId') or ''] for r in held]
            share.append([uid,name,age,detail['checkedAt'],entries,[]])
    audit = {
        '团体': GROUP, '采集开始时间':snapshot['startedAt'], '复核包制作时间':snapshot['createdAt'],
        '官方成员数':len(roster), '已采集个人明细人数':len(members),
        '个人明细记录数':len(detail_rows)-1, '无明细人数':empty,
        '官方姓名仍为空或打码人数':len(no_full_name),
        '平台用户总时长和已采明细合计不同人数':mismatches,
        '已有明细字段非空计数':fields,
        '日期语义':'参与日期，现有响应中没有逐条实际录入时间。',
        '来源团体':'个人明细接口未提供可直接对应的发布或录入团体。',
        '待补采':'个人资料及个人详情汇总字段，未包含在本次完成的个人明细批次。',
    }
    note = """成员与时长复核包

官方正式成员表.xlsx 保存平台原始导出，其中有完整姓名、平台用户名及联系方式。
正式成员复核.csv 将官方成员表与本次个人明细按志愿者编号一对一关联，并提供平台用户总时长与本次明细合计的差额。差额只用于核对统计口径。
个人时长明细.csv 保存本轮已采齐的每条个人活动时长。参与日期并非录入日期。
采集核验.json 记录人数、条数、姓名补齐情况和字段覆盖。

在 Excel 中导入 CSV 时，把志愿者编号和来源成员 ID 设置为文本。
本包包含正式成员表及个人服务时长明细的已采数据。个人资料页还有教育经历、服务意愿、技能及平台个人汇总等字段，需另行补采。
"""
    args.zip_output.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(args.zip_output,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as out:
        out.writestr('官方正式成员表.xlsx',official,compress_type=zipfile.ZIP_STORED)
        out.writestr('正式成员复核.csv',csv_data(member_rows))
        out.writestr('个人时长明细.csv',csv_data(detail_rows))
        out.writestr('采集核验.json',json.dumps(audit,ensure_ascii=False,indent=2))
        out.writestr('使用说明.txt',note.encode('utf-8'))
    if args.monitor_input:
        source={'version':1,'group':GROUP,'createdAt':snapshot['createdAt'],
                'latest':max(detail['checkedAt'] for detail in details.values()),
                'rosterDate':school['date'],'groupSize':len(members),'completedGroup':len(details),
                'schoolNameCandidates':hits,'members':share,'identities':identities}
        with gzip.open(args.monitor_input,'wt',encoding='utf-8') as out:
            json.dump(source,out,ensure_ascii=False)
    print(json.dumps(audit,ensure_ascii=False))

if __name__ == '__main__':
    main()
