from pathlib import Path
import re,json
root=Path(__file__).resolve().parents[1]
out=root.parent/'report-output/database-simplification'
branch=(out/'branch-merge-schema.txt').read_text(encoding='utf-8')
other=(root/'report-output/database-simplification/preference-policy-schema.txt').read_text(encoding='utf-8')
fields={
 'Branch':re.findall(r'^  (\w+ .+@map\(.+)$',branch,re.M),
 'CustomerProfile':re.findall(r'^  (marketing\w+ .+@map\(.+)$',other,re.M),
 'Business':re.findall(r'^  (cancellationPolicy\w+ .+@map\(.+)$',other,re.M),
}
assert [len(fields[k]) for k in ['Branch','CustomerProfile','Business']]==[23,7,9]
p=root/'prisma/schema.prisma';s=p.read_text(encoding='utf-8')
for name in ['BranchOnboardingProgress','BranchBookingPolicy','MarketingPreference','CancellationPolicy']:
 s=re.sub(r'^model '+name+r' \{.*?^\}\s*\n','',s,flags=re.M|re.S)
 s=re.sub(r'^[ \t]+\w+[ \t]+'+name+r'(?:\[\]|\?)?[^\n]*\n','',s,flags=re.M)
for model,lines in fields.items():
 assert lines[0].split()[0] not in s
 s=s.replace('model '+model+' {','model '+model+' {\n'+'\n'.join('  '+line for line in lines)+'\n')
p.write_text(s,encoding='utf-8')
assert len(re.findall(r'^model ',s,re.M))==110
pieces=[]
for file in [out/'retired-contact.sql',out/'branch-merge.sql',root/'report-output/database-simplification/preference-policy.sql']:
 sql=file.read_text(encoding='utf-8')
 sql=re.sub(r'^(BEGIN|COMMIT);\s*$','',sql,flags=re.M)
 pieces.append(sql)
# One transaction encloses all drops/backfills, with a short lock timeout.
sql='BEGIN;\nSET LOCAL lock_timeout=\'5s\';\nSET LOCAL statement_timeout=\'90s\';\n'+ '\n'.join(pieces)
for model,lines in fields.items():
 table={'Branch':'branches','Business':'businesses','CustomerProfile':'customer_profiles'}[model]
 for prefix in (['onboarding','bookingPolicy'] if model=='Branch' else ['marketing'] if model=='CustomerProfile' else ['cancellationPolicy']):
  subset=[line for line in lines if line.startswith(prefix)]
  col={line.split()[0]:re.search(r'@map\("([^"]+)"\)',line).group(1) for line in subset}
  required=[col[prefix+'Id'],col[prefix+'CreatedAt'],col[prefix+'UpdatedAt']]
  if prefix=='onboarding':required += [col['onboardingCurrentStep'],col['onboardingCompletedSteps']]
  if prefix=='bookingPolicy':required += [re.search(r'@map\("([^"]+)"\)',l).group(1) for l in subset if l.split()[0] not in [prefix+'Id',prefix+'CreatedAt',prefix+'UpdatedAt',prefix+'NoShowHandling',prefix+'DepositPolicy',prefix+'ConfirmedAt']]
  all_null=' AND '.join('"'+c+'" IS NULL' for c in required)
  all_present=' AND '.join('"'+c+'" IS NOT NULL' for c in required)
  sql+=f'\nALTER TABLE "{table}" ADD CONSTRAINT "{table}_{prefix}_presence_check" CHECK (({all_null}) OR ({all_present}));\n'
sql+='\nCOMMIT;\n'
dest=root/'prisma/migrations/20261015_simplify_retired_and_one_to_one_tables';dest.mkdir(exist_ok=True)
(dest/'migration.sql').write_text(sql,encoding='utf-8')
keys=[line.split()[0] for lines in fields.values() for line in lines]+['guestContactId','guestContactFullName','guestContactPhone','guestContactEmail','guestContactCreatedAt']
(out/'internal-field-names.json').write_text(json.dumps(keys,indent=2),encoding='utf-8')
print('Integrated 110 models, single transactional migration, and 44 internal scalar field names.')
